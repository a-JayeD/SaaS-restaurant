// Runtime-agnostic helpers shared by all Edge Functions.
// Runs on Supabase Edge (Deno) and, for the local emulator and tests, on Node (tsx). No Deno-only APIs here.
import { createClient } from '@supabase/supabase-js';

/** The subset of the Supabase client the handlers use (SupabaseClient satisfies it; tests inject a fake). */
export type AdminLike = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: any; error: any }>;
  auth: {
    getUser(jwt: string): Promise<{ data: { user: { id: string } | null }; error: any }>;
    admin: {
      createUser(attrs: { email: string; password: string; email_confirm: boolean; user_metadata?: Record<string, unknown> }): Promise<{ data: { user: { id: string } | null }; error: any }>;
      updateUserById(id: string, attrs: { password?: string; email?: string; email_confirm?: boolean }): Promise<{ data: unknown; error: any }>;
      deleteUser(id: string): Promise<{ data: unknown; error: any }>;
    };
  };
};

type Env = Record<string, string | undefined>;
declare const Deno: { env: { get(name: string): string | undefined } } | undefined;

export function env(name: string): string | undefined {
  if (typeof Deno !== 'undefined' && Deno?.env) return Deno.env.get(name);
  const proc = (globalThis as unknown as { process?: { env: Env } }).process;
  return proc?.env[name];
}

export function requireEnv(name: string): string {
  const v = env(name);
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

// ───────────── HTTP ─────────────
export class HttpError extends Error {
  constructor(public status: number, public code: string, public detail?: unknown) {
    super(code);
  }
}

function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  const list = (env('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes('*') || list.includes(origin)) return origin;
  return null;
}

export function corsHeaders(req: Request): Record<string, string> {
  const origin = allowedOrigin(req.headers.get('origin'));
  return {
    ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders(req) },
  });
}

export type Handler = (req: Request, ctx: { admin: AdminLike; callerId: string; body: Record<string, unknown> }) => Promise<Response>;

/** Wraps a handler with CORS, method check, caller verification and coded error responses. */
export function serve(handler: Handler, deps: { admin?: () => AdminLike } = {}) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'METHOD_NOT_ALLOWED');
      const origin = req.headers.get('origin');
      if (origin && !allowedOrigin(origin)) throw new HttpError(403, 'ORIGIN_NOT_ALLOWED');
      const admin = (deps.admin ?? adminClient)();
      const callerId = await verifyCaller(req, admin);
      let body: Record<string, unknown>;
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        throw new HttpError(400, 'VALIDATION_FAILED', { field: 'body' });
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'VALIDATION_FAILED', { field: 'body' });
      return await handler(req, { admin, callerId, body });
    } catch (e) {
      if (e instanceof HttpError) return json(req, { error: { code: e.code, detail: e.detail ?? null } }, e.status);
      const pgCode = dbErrorCode(e);
      if (pgCode) return json(req, { error: { code: pgCode.code, detail: pgCode.detail } }, pgCode.status);
      console.error('edge function error', e instanceof Error ? e.message : 'unknown');   // never log secrets/phones
      return json(req, { error: { code: 'INTERNAL', detail: null } }, 500);
    }
  };
}

const KNOWN_DB_CODES: Record<string, number> = {
  FORBIDDEN: 403, CANNOT_MANAGE_SHARED_ACCOUNT: 403, PHONE_ALREADY_MEMBER: 409, PHONE_ALREADY_REGISTERED: 409,
  PHONE_INVALID: 400, VALIDATION_FAILED: 400, LAST_OWNER: 409, RESTAURANT_NOT_FOUND: 404, USER_NOT_FOUND: 404,
  RESTAURANT_INACTIVE: 403,
};

export function dbErrorCode(e: unknown): { code: string; status: number; detail: unknown } | null {
  const msg = (e as { message?: string })?.message;
  if (msg && KNOWN_DB_CODES[msg]) {
    let detail: unknown;
    try {
      detail = JSON.parse((e as { details?: string }).details ?? 'null');
    } catch {
      detail = null;
    }
    return { code: msg, status: KNOWN_DB_CODES[msg], detail };
  }
  return null;
}

/** Throws a PostgREST error object (supabase-js `error`) so `serve` can map it. */
export function check<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data;
}

// ───────────── Supabase ─────────────
/**
 * The server-side key, read only inside Edge Functions. Supabase injects it automatically:
 *  - new API keys: SUPABASE_SECRET_KEYS = JSON object of named secret keys (we use "default", else the first one);
 *  - legacy JWT keys: SUPABASE_SERVICE_ROLE_KEY.
 * SUPABASE_SECRET_KEY is accepted for the local emulator. Never exposed to the browser.
 */
export function serverKey(): string | null {
  const keys = env('SUPABASE_SECRET_KEYS');
  if (keys) {
    try {
      const parsed = JSON.parse(keys) as Record<string, unknown>;
      const value = parsed.default ?? Object.values(parsed)[0];
      if (typeof value === 'string' && value) return value;
    } catch {
      /* malformed: fall through to the other variables */
    }
  }
  return env('SUPABASE_SECRET_KEY') || env('SUPABASE_SERVICE_ROLE_KEY') || null;
}

export function adminClient(): AdminLike {
  const key = serverKey();
  if (!key) throw new Error('Missing service key');
  return createClient(requireEnv('SUPABASE_URL'), key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function verifyCaller(req: Request, admin: AdminLike): Promise<string> {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  if (!token) throw new HttpError(401, 'AUTH_REQUIRED');
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, 'AUTH_REQUIRED');
  return data.user.id;
}

export type CallerContext = { caller_is_admin: boolean; caller_is_owner: boolean; target_phone: string | null; target_role: string | null };

/** One RPC: is the verified caller a platform admin / active owner of the restaurant, and who is the target? */
export async function callerContext(admin: AdminLike, callerId: string, restaurantId: string | null, targetId: string | null = null): Promise<CallerContext> {
  const { data, error } = await admin.rpc('edge_caller_context', { p_caller: callerId, p_restaurant_id: restaurantId, p_target: targetId });
  if (error) throw error;
  return data as CallerContext;
}

// ───────────── Identity (D-01) ─────────────
/** Normalize a Bangladeshi mobile number to E.164 (+8801XXXXXXXXX), or null. Mirrors src/lib/phone.ts. */
export function normalizeBdMobile(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const d = input.replace(/[^0-9]/g, '');
  if (/^8801[3-9][0-9]{8}$/.test(d)) return '+' + d;
  if (/^01[3-9][0-9]{8}$/.test(d)) return '+88' + d;
  if (/^1[3-9][0-9]{8}$/.test(d)) return '+880' + d;
  return null;
}

/** Contact numbers may be landlines: +880 followed by 6–11 digits. */
export function normalizeBdContact(input: unknown): string | null {
  const mobile = normalizeBdMobile(input);
  if (mobile) return mobile;
  if (typeof input !== 'string') return null;
  let d = input.replace(/[^0-9]/g, '');
  if (d.startsWith('880')) d = d.slice(3);
  else if (d.startsWith('0')) d = d.slice(1);
  return /^[0-9]{6,11}$/.test(d) ? '+880' + d : null;
}

export function identifierFor(e164: string): string {
  const domain = requireEnv('AUTH_IDENTIFIER_DOMAIN');
  return `${e164.replace(/^\+/, '')}@${domain}`;
}

// ───────────── Passwords (CSPRNG) ─────────────
export function randomDigits(n: number): string {
  const out: string[] = [];
  const buf = new Uint8Array(1);
  while (out.length < n) {
    crypto.getRandomValues(buf);
    if (buf[0] < 250) out.push(String(buf[0] % 10));
  }
  return out.join('');
}

export function randomPassword(length = 8): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const out: string[] = [];
  const buf = new Uint8Array(1);
  while (out.length < length) {
    crypto.getRandomValues(buf);
    if (buf[0] < 216) out.push(alphabet[buf[0] % alphabet.length]);   // 216 = 54 * 4
  }
  return out.join('');
}

// ───────────── Validation ─────────────
export const v = {
  uuid(x: unknown, field: string): string {
    if (typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)) return x;
    throw new HttpError(400, 'VALIDATION_FAILED', { field });
  },
  text(x: unknown, field: string, min: number, max: number): string {
    if (typeof x !== 'string') throw new HttpError(400, 'VALIDATION_FAILED', { field });
    const t = x.trim();
    if (t.length < min || t.length > max) throw new HttpError(400, 'VALIDATION_FAILED', { field });
    return t;
  },
  optText(x: unknown, field: string, max: number): string | null {
    if (x === undefined || x === null || x === '') return null;
    return v.text(x, field, 0, max) || null;
  },
  password(x: unknown, field: string, min: number): string | null {
    if (x === undefined || x === null || x === '') return null;
    if (typeof x !== 'string' || x.length < min || x.length > 72) throw new HttpError(400, 'VALIDATION_FAILED', { field, min });
    return x;
  },
  mobile(x: unknown, field: string): string {
    const p = normalizeBdMobile(x);
    if (!p) throw new HttpError(400, 'PHONE_INVALID', { field });
    return p;
  },
};
