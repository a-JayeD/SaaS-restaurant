// Prompt 3 resilience: requests time out instead of hanging, and the failure maps to a retryable, honest message.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWithTimeout, REQUEST_TIMEOUT_MS, timeoutFor, UPLOAD_TIMEOUT_MS } from '@/lib/net';
import { AppError, toAppError } from '@/lib/errors';
import { messages } from '@/i18n/messages';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  vi.useRealTimers();
});

/** A fetch that never answers, but rejects with the signal's reason when aborted (like browsers do). */
function hangingFetch() {
  return vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  }));
}

describe('fetchWithTimeout', () => {
  it('uses 30 s for API calls and 120 s for storage uploads', () => {
    expect(timeoutFor('https://x.supabase.co/rest/v1/rpc/place_order', 'POST')).toBe(REQUEST_TIMEOUT_MS);
    expect(timeoutFor('https://x.supabase.co/storage/v1/object/menu-images/a.webp', 'POST')).toBe(UPLOAD_TIMEOUT_MS);
    expect(timeoutFor('https://x.supabase.co/storage/v1/object/public/menu-images/a.webp', 'GET')).toBe(REQUEST_TIMEOUT_MS);
    expect(REQUEST_TIMEOUT_MS).toBe(30_000);
  });

  it('aborts a stalled request with a TimeoutError that maps to a retryable TIMEOUT AppError', async () => {
    vi.useFakeTimers();
    globalThis.fetch = hangingFetch() as unknown as typeof fetch;
    const p = fetchWithTimeout('https://x.supabase.co/rest/v1/rpc/place_order', { method: 'POST' });
    const caught = p.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 1);
    const err = await caught;
    expect((err as DOMException).name).toBe('TimeoutError');
    const app = toAppError(err);
    expect(app.code).toBe('TIMEOUT');
    expect(app.isNetwork).toBe(true);                 // → "Try again" action, same idempotency key
    expect(messages.err_TIMEOUT[0]).toMatch(/আবার চেষ্টা/);
  });

  it('maps supabase-js wrapped fetch failures (message strings) too', () => {
    expect(toAppError({ message: 'TimeoutError: Request timed out', details: '', code: '' }).code).toBe('TIMEOUT');
    expect(toAppError({ message: 'TypeError: Failed to fetch', details: '', code: '' }).code).toBe('NETWORK');
    expect(toAppError(new AppError('PAYMENT_EXCEEDS_DUE')).code).toBe('PAYMENT_EXCEEDS_DUE');
  });

  it("forwards the caller's own abort signal and clears the timer on success", async () => {
    globalThis.fetch = hangingFetch() as unknown as typeof fetch;
    const ctrl = new AbortController();
    const p = fetchWithTimeout('https://x/rest/v1/x', { signal: ctrl.signal });
    ctrl.abort(new DOMException('cancelled', 'AbortError'));
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });

    const clear = vi.spyOn(globalThis, 'clearTimeout');
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    const res = await fetchWithTimeout('https://x/rest/v1/x');
    expect(res.status).toBe(200);
    expect(clear).toHaveBeenCalled();
  });
});
