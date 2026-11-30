// fetch with a hard timeout (Prompt 3 resilience fix). Without it a stalled mobile connection leaves money flows
// spinning forever. Retrying after a timeout is safe: every write RPC carries an idempotency key (D-07), so the
// server returns the stored result instead of applying the operation twice.
export const REQUEST_TIMEOUT_MS = 30_000;
export const UPLOAD_TIMEOUT_MS = 120_000;

export function timeoutFor(url: string, method = 'GET'): number {
  return /\/storage\/v1\/object\//.test(url) && method.toUpperCase() !== 'GET' ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
}

export function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, ms?: number): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('Request timed out', 'TimeoutError')), ms ?? timeoutFor(url, init.method));
  const outer = init.signal;
  if (outer) {
    if (outer.aborted) ctrl.abort(outer.reason);
    else outer.addEventListener('abort', () => ctrl.abort(outer.reason), { once: true });
  }
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}
