// Maps RPC / Edge Function / network failures to coded AppErrors (API_AND_REALTIME_DESIGN §3).
export class AppError extends Error {
  constructor(public code: string, public detail: Record<string, unknown> | null = null, public status?: number) {
    super(code);
  }
  get isNetwork() {
    return this.code === 'NETWORK' || this.code === 'TIMEOUT';
  }
}

const KNOWN = /^[A-Z][A-Z_]+$/;

function parseDetail(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  try {
    const v = JSON.parse(String(raw));
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const err = e as { message?: string; details?: string; code?: string; status?: number; name?: string } | null;
  const msg = err?.message ?? '';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return new AppError('NETWORK');
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError' || /TimeoutError|AbortError|timed out/i.test(msg)) return new AppError('TIMEOUT');
  if (err?.name === 'TypeError' || /Failed to fetch|NetworkError|Load failed|fetch failed|network/i.test(msg)) return new AppError('NETWORK');
  if (KNOWN.test(msg)) return new AppError(msg, parseDetail(err?.details), err?.status);
  if (err?.code === '23505') {
    if (msg.includes('ux_tables_active_label')) return new AppError('TABLE_LABEL_TAKEN');
    return new AppError('DUPLICATE');
  }
  if (err?.code === '42501' || /row-level security|permission denied/i.test(msg)) return new AppError('FORBIDDEN');
  if (err?.code === 'PGRST301' || /JWT/i.test(msg)) return new AppError('AUTH_REQUIRED');
  if (err?.code === '23503') return new AppError('VALIDATION_FAILED');
  return new AppError('UNKNOWN', { message: msg.slice(0, 200) });
}
