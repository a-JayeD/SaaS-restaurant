import { supabase } from './supabase';
import { AppError, toAppError } from './errors';
import { env } from './env';
import { fetchWithTimeout } from './net';

/** Call a catalogued Postgres RPC. Errors are thrown as AppError (code = server message). */
export async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let res;
  try {
    res = await supabase.rpc(fn, args);
  } catch (e) {
    throw toAppError(e);
  }
  if (res.error) throw toAppError(res.error);
  return res.data as T;
}

/** Call an Edge Function with the user's JWT. Errors come back as {error: {code, detail}}. */
export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data: s } = await supabase.auth.getSession();
  const token = s.session?.access_token;
  if (!token) throw new AppError('AUTH_REQUIRED');
  let response: Response;
  try {
    response = await fetchWithTimeout(`${env.supabaseUrl}/functions/v1/${name}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: env.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw toAppError(e);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const err = (payload as { error?: { code?: string; detail?: Record<string, unknown> } } | null)?.error;
    throw new AppError(err?.code ?? (response.status >= 500 ? 'UNKNOWN' : 'VALIDATION_FAILED'), err?.detail ?? null, response.status);
  }
  return payload as T;
}

/** Throw on a PostgREST table write/read error. */
export function unwrap<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw toAppError(res.error);
  return res.data;
}
