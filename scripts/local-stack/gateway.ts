// LOCAL DEVELOPMENT / E2E HARNESS ONLY. A tiny Supabase-compatible gateway for machines without Docker:
//   /rest/v1/*       → real PostgREST (RLS, RPC) — production behaviour
//   /auth/v1/*       → emulated GoTrue subset (password grant, refresh, user, logout, admin users)
//   /storage/v1/*    → emulated Storage (RLS enforced through storage.objects policies, files on disk)
//   /functions/v1/*  → the real Edge Function handlers (supabase/functions/_shared/handlers.ts) in-process
//   /realtime/v1/*   → not emulated (the app falls back to refetch-on-focus + 20 s polling, by design)
// The supported path when Docker is available is `supabase start`.
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import type pg from 'pg';
import { bearer, signJwt, verifyJwt } from './jwt.ts';

export type GatewayConfig = {
  port: number; postgrestPort: number; jwtSecret: string; storageDir: string; pool: pg.Pool;
  serviceKey: string; anonKey: string; publicUrl: string;
};

const ACCESS_TTL = 3600;

function cors(req: IncomingMessage) {
  return {
    'Access-Control-Allow-Origin': (req.headers.origin as string) || '*',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-upsert, prefer, range, accept-profile, content-profile, x-supabase-api-version, cache-control',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD',
    'Access-Control-Expose-Headers': 'content-range, content-location, x-supabase-api-version',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function send(req: IncomingMessage, res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const payload = body === undefined || body === null ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...cors(req), ...headers });
  res.end(payload);
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage): Promise<any> {
  const b = await readBody(req);
  if (!b.length) return {};
  try {
    return JSON.parse(b.toString('utf8'));
  } catch {
    return {};
  }
}

export function startGateway(cfg: GatewayConfig) {
  const { pool, jwtSecret } = cfg;

  // ───────────── Auth (GoTrue subset) ─────────────
  type UserRow = { id: string; email: string; encrypted_password: string; email_confirmed_at: string | null; raw_app_meta_data: any; raw_user_meta_data: any; banned_until: string | null; created_at: string; updated_at: string; last_sign_in_at: string | null };
  const userJson = (u: UserRow) => ({
    id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.email_confirmed_at, phone: '',
    confirmed_at: u.email_confirmed_at, last_sign_in_at: u.last_sign_in_at, app_metadata: u.raw_app_meta_data ?? {}, user_metadata: u.raw_user_meta_data ?? {},
    identities: [], created_at: u.created_at, updated_at: u.updated_at, is_anonymous: false,
  });
  const authError = (req: IncomingMessage, res: ServerResponse, status: number, code: string, message: string) =>
    send(req, res, status, { code, error_code: code, msg: message, message, error: code, error_description: message });

  async function issueSession(u: UserRow, sessionId?: string, parent?: string) {
    const sid = sessionId ?? randomUUID();
    if (!sessionId) await pool.query('insert into auth.sessions (id, user_id) values ($1, $2)', [sid, u.id]);
    const refresh = randomBytes(24).toString('base64url');
    await pool.query('insert into auth.refresh_tokens (token, user_id, session_id, parent) values ($1, $2, $3, $4)', [refresh, u.id, sid, parent ?? null]);
    const now = Math.floor(Date.now() / 1000);
    const access = signJwt({
      aud: 'authenticated', exp: now + ACCESS_TTL, iat: now, iss: `${cfg.publicUrl}/auth/v1`, sub: u.id, email: u.email, phone: '',
      app_metadata: u.raw_app_meta_data ?? {}, user_metadata: u.raw_user_meta_data ?? {}, role: 'authenticated', aal: 'aal1',
      amr: [{ method: 'password', timestamp: now }], session_id: sid, is_anonymous: false,
    }, jwtSecret);
    return { access_token: access, token_type: 'bearer', expires_in: ACCESS_TTL, expires_at: now + ACCESS_TTL, refresh_token: refresh, user: userJson(u) };
  }

  async function userFromToken(req: IncomingMessage): Promise<{ user: UserRow; claims: any } | null> {
    const claims = verifyJwt(bearer(req.headers.authorization), jwtSecret);
    if (!claims?.sub || claims.role !== 'authenticated') return null;
    if (claims.session_id) {
      const s = await pool.query('select 1 from auth.sessions where id = $1', [claims.session_id]);
      if (!s.rowCount) return null;
    }
    const r = await pool.query<UserRow>('select * from auth.users where id = $1 and deleted_at is null', [claims.sub]);
    return r.rows[0] ? { user: r.rows[0], claims } : null;
  }

  const isService = (req: IncomingMessage) => verifyJwt(bearer(req.headers.authorization), jwtSecret)?.role === 'service_role';

  async function handleAuth(req: IncomingMessage, res: ServerResponse, path: string, url: URL) {
    if (path === '/token' && req.method === 'POST') {
      const body = await readJson(req);
      const grant = url.searchParams.get('grant_type');
      if (grant === 'password') {
        const r = await pool.query<UserRow & { ok: boolean }>(
          `select u.*, (u.encrypted_password = extensions.crypt($2, u.encrypted_password)) as ok from auth.users u where lower(u.email) = lower($1) and u.deleted_at is null`,
          [String(body.email ?? ''), String(body.password ?? '')]);
        const u = r.rows[0];
        if (!u || !u.ok || (u.banned_until && new Date(u.banned_until) > new Date())) return authError(req, res, 400, 'invalid_credentials', 'Invalid login credentials');
        await pool.query('update auth.users set last_sign_in_at = now() where id = $1', [u.id]);
        return send(req, res, 200, await issueSession(u));
      }
      if (grant === 'refresh_token') {
        const r = await pool.query('select * from auth.refresh_tokens where token = $1 and revoked = false', [String(body.refresh_token ?? '')]);
        const t = r.rows[0];
        if (!t) return authError(req, res, 400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
        const s = await pool.query('select 1 from auth.sessions where id = $1', [t.session_id]);
        if (!s.rowCount) return authError(req, res, 400, 'session_not_found', 'Session not found');
        await pool.query('update auth.refresh_tokens set revoked = true, updated_at = now() where id = $1', [t.id]);
        const u = (await pool.query<UserRow>('select * from auth.users where id = $1', [t.user_id])).rows[0];
        return send(req, res, 200, await issueSession(u, t.session_id, t.token));
      }
      return authError(req, res, 400, 'unsupported_grant_type', 'Unsupported grant type');
    }
    if (path === '/user' && req.method === 'GET') {
      const who = await userFromToken(req);
      if (!who) return authError(req, res, 401, 'bad_jwt', 'Invalid JWT');
      return send(req, res, 200, userJson(who.user));
    }
    if (path === '/user' && req.method === 'PUT') {
      const who = await userFromToken(req);
      if (!who) return authError(req, res, 401, 'bad_jwt', 'Invalid JWT');
      const body = await readJson(req);
      if (typeof body.password === 'string') {
        if (body.password.length < 6) return authError(req, res, 422, 'weak_password', 'Password should be at least 6 characters.');
        await pool.query(`update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 10)), updated_at = now() where id = $1`, [who.user.id, body.password]);
      }
      const u = (await pool.query<UserRow>('select * from auth.users where id = $1', [who.user.id])).rows[0];
      return send(req, res, 200, userJson(u));
    }
    if (path === '/logout' && req.method === 'POST') {
      const claims = verifyJwt(bearer(req.headers.authorization), jwtSecret);
      if (claims?.session_id) await pool.query('delete from auth.sessions where id = $1', [claims.session_id]);
      res.writeHead(204, cors(req));
      return res.end();
    }
    // ── admin (service role only) ──
    if (path.startsWith('/admin/users')) {
      if (!isService(req)) return authError(req, res, 403, 'not_admin', 'User not allowed');
      const id = path.split('/')[3];
      if (!id && req.method === 'POST') {
        const body = await readJson(req);
        const email = String(body.email ?? '').toLowerCase();
        if (!email) return authError(req, res, 422, 'validation_failed', 'email required');
        const exists = await pool.query('select 1 from auth.users where lower(email) = $1', [email]);
        if (exists.rowCount) return authError(req, res, 422, 'email_exists', 'A user with this email address has already been registered');
        const uid = randomUUID();
        const r = await pool.query<UserRow>(
          `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
           values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2,
                   case when $3::text is null then null else extensions.crypt($3, extensions.gen_salt('bf', 10)) end,
                   case when $4 then now() end, '{"provider":"email","providers":["email"]}', $5) returning *`,
          [uid, email, body.password ?? null, !!body.email_confirm, JSON.stringify(body.user_metadata ?? {})]);
        return send(req, res, 200, userJson(r.rows[0]));
      }
      if (id && req.method === 'GET') {
        const r = await pool.query<UserRow>('select * from auth.users where id = $1', [id]);
        return r.rows[0] ? send(req, res, 200, userJson(r.rows[0])) : authError(req, res, 404, 'user_not_found', 'User not found');
      }
      if (id && req.method === 'PUT') {
        const body = await readJson(req);
        if (typeof body.email === 'string') {
          const clash = await pool.query('select 1 from auth.users where lower(email) = lower($1) and id <> $2', [body.email, id]);
          if (clash.rowCount) return authError(req, res, 422, 'email_exists', 'A user with this email address has already been registered');
          await pool.query('update auth.users set email = lower($2), email_confirmed_at = now(), updated_at = now() where id = $1', [id, body.email]);
        }
        if (typeof body.password === 'string') {
          await pool.query(`update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 10)), updated_at = now() where id = $1`, [id, body.password]);
        }
        const r = await pool.query<UserRow>('select * from auth.users where id = $1', [id]);
        return r.rows[0] ? send(req, res, 200, userJson(r.rows[0])) : authError(req, res, 404, 'user_not_found', 'User not found');
      }
      if (id && req.method === 'DELETE') {
        await pool.query('delete from auth.users where id = $1', [id]);
        return send(req, res, 200, {});
      }
    }
    if (path === '/health' || path === '/settings') return send(req, res, 200, { external: { email: true }, disable_signup: true });
    return authError(req, res, 404, 'not_found', 'Not found');
  }

  // ───────────── Storage (RLS enforced through storage.objects) ─────────────
  async function asCaller<T>(req: IncomingMessage, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const token = bearer(req.headers.authorization) ?? (req.headers.apikey as string | undefined) ?? null;
    const claims = verifyJwt(token, jwtSecret) ?? { role: 'anon' };
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
      await c.query(`set local role ${claims.role === 'service_role' ? 'service_role' : claims.role === 'authenticated' ? 'authenticated' : 'anon'}`);
      const out = await fn(c);
      await c.query('commit');
      return out;
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
  const safePath = (bucket: string, name: string) => {
    const p = normalize(join(cfg.storageDir, bucket, name));
    if (!p.startsWith(normalize(join(cfg.storageDir, bucket)))) throw new Error('bad path');
    return p;
  };
  const storageError = (req: IncomingMessage, res: ServerResponse, status: number, error: string, message: string) =>
    send(req, res, status, { statusCode: String(status), error, message });

  function serveFile(req: IncomingMessage, res: ServerResponse, bucket: string, name: string, cacheControl?: string) {
    const file = safePath(bucket, name);
    if (!existsSync(file)) return storageError(req, res, 404, 'not_found', 'Object not found');
    const meta = existsSync(file + '.meta.json') ? JSON.parse(readFileSync(file + '.meta.json', 'utf8')) : {};
    res.writeHead(200, { 'Content-Type': meta.contentType ?? 'application/octet-stream', 'Cache-Control': cacheControl ?? `max-age=${meta.cacheControl ?? 3600}`, ...cors(req) });
    res.end(readFileSync(file));
  }

  async function handleStorage(req: IncomingMessage, res: ServerResponse, path: string, url: URL) {
    const m = /^\/object\/(public|sign|authenticated)?\/?([^/]+)\/(.+)$/.exec(path);
    if (req.method === 'GET' && m && m[1] === 'public') {
      const b = await pool.query('select public from storage.buckets where id = $1', [m[2]]);
      if (!b.rows[0]?.public) return storageError(req, res, 400, 'not_public', 'Bucket not public');
      return serveFile(req, res, m[2], decodeURIComponent(m[3]), 'public, max-age=31536000, immutable');
    }
    if (req.method === 'GET' && m && m[1] === 'sign') {
      const claims = verifyJwt(url.searchParams.get('token'), jwtSecret);
      if (!claims || claims.url !== `${m[2]}/${decodeURIComponent(m[3])}`) return storageError(req, res, 400, 'invalid_signature', 'Invalid signature');
      return serveFile(req, res, m[2], decodeURIComponent(m[3]));
    }
    if (req.method === 'POST' && m && m[1] === 'sign') {
      const bucket = m[2];
      const name = decodeURIComponent(m[3]);
      const body = await readJson(req);
      const visible = await asCaller(req, (c) => c.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, name]));
      if (!visible.rowCount) return storageError(req, res, 404, 'not_found', 'Object not found');
      const token = signJwt({ url: `${bucket}/${name}`, exp: Math.floor(Date.now() / 1000) + Number(body.expiresIn ?? 3600) }, jwtSecret);
      return send(req, res, 200, { signedURL: `/object/sign/${bucket}/${encodeURIComponent(name).replace(/%2F/g, '/')}?token=${token}` });
    }
    const up = /^\/object\/([^/]+)\/(.+)$/.exec(path);
    if ((req.method === 'POST' || req.method === 'PUT') && up) {
      const bucket = up[1];
      const name = decodeURIComponent(up[2]);
      const raw = await readBody(req);
      let file: Buffer = raw;
      let contentType = (req.headers['content-type'] as string) ?? 'application/octet-stream';
      let cacheControl = (req.headers['cache-control'] as string) ?? '3600';
      if (contentType.startsWith('multipart/form-data')) {
        const form = await new Request('http://x', { method: 'POST', headers: { 'content-type': contentType }, body: new Uint8Array(raw) }).formData();
        for (const [k, v] of form.entries()) {
          if (typeof v === 'string') { if (k === 'cacheControl') cacheControl = v; continue; }
          file = Buffer.from(await v.arrayBuffer());
          contentType = v.type || 'application/octet-stream';
        }
      }
      const bucketRow = (await pool.query('select * from storage.buckets where id = $1', [bucket])).rows[0];
      if (!bucketRow) return storageError(req, res, 404, 'bucket_not_found', 'Bucket not found');
      if (bucketRow.allowed_mime_types && !bucketRow.allowed_mime_types.includes(contentType.split(';')[0])) return storageError(req, res, 415, 'invalid_mime_type', `mime type ${contentType} is not supported`);
      if (bucketRow.file_size_limit && file.length > Number(bucketRow.file_size_limit)) return storageError(req, res, 413, 'payload_too_large', 'The object exceeded the maximum allowed size');
      const upsert = req.headers['x-upsert'] === 'true' || req.method === 'PUT';
      try {
        const claims = verifyJwt(bearer(req.headers.authorization), jwtSecret);
        await asCaller(req, (c) => c.query(
          upsert
            ? `insert into storage.objects (bucket_id, name, owner, metadata) values ($1, $2, $3, $4) on conflict (bucket_id, name) do update set metadata = excluded.metadata, updated_at = now()`
            : `insert into storage.objects (bucket_id, name, owner, metadata) values ($1, $2, $3, $4)`,
          [bucket, name, claims?.sub ?? null, JSON.stringify({ mimetype: contentType, size: file.length, cacheControl })]));
      } catch (e) {
        const msg = (e as Error).message;
        if (/duplicate key/.test(msg)) return storageError(req, res, 409, 'Duplicate', 'The resource already exists');
        return storageError(req, res, 403, 'Unauthorized', msg);
      }
      const target = safePath(bucket, name);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, file);
      writeFileSync(target + '.meta.json', JSON.stringify({ contentType, cacheControl }));
      return send(req, res, 200, { Key: `${bucket}/${name}`, Id: randomUUID() });
    }
    const del = /^\/object\/([^/]+)$/.exec(path);
    if (req.method === 'DELETE' && del) {
      const bucket = del[1];
      const body = await readJson(req);
      const names: string[] = Array.isArray(body.prefixes) ? body.prefixes : [];
      const r = await asCaller(req, (c) => c.query<{ name: string }>('delete from storage.objects where bucket_id = $1 and name = any($2) returning name', [bucket, names]));
      for (const row of r.rows) {
        const f = safePath(bucket, row.name);
        rmSync(f, { force: true });
        rmSync(f + '.meta.json', { force: true });
      }
      return send(req, res, 200, r.rows.map((x) => ({ name: x.name, bucket_id: bucket })));
    }
    return storageError(req, res, 404, 'not_found', 'Not found');
  }

  // ───────────── Edge Functions (real handlers, in-process) ─────────────
  let handlersPromise: Promise<Record<string, (r: Request) => Promise<Response>>> | null = null;
  async function loadHandlers() {
    process.env.SUPABASE_URL = cfg.publicUrl;
    process.env.SUPABASE_SERVICE_ROLE_KEY = cfg.serviceKey;
    process.env.ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS ?? '*';
    process.env.AUTH_IDENTIFIER_DOMAIN = process.env.AUTH_IDENTIFIER_DOMAIN ?? 'auth.restaurant-os.local';
    const core = await import('../../supabase/functions/_shared/core.ts');
    const h = await import('../../supabase/functions/_shared/handlers.ts');
    return Object.fromEntries(Object.entries(h.handlers).map(([k, fn]) => [k, core.serve(fn)]));
  }
  async function handleFunction(req: IncomingMessage, res: ServerResponse, name: string) {
    handlersPromise ??= loadHandlers();
    const handlers = await handlersPromise;
    const fn = handlers[name];
    if (!fn) return send(req, res, 404, { error: { code: 'NOT_FOUND' } });
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    const response = await fn(new Request(`${cfg.publicUrl}/functions/v1/${name}`, { method: req.method, headers, body: body ? new Uint8Array(body) : undefined }));
    const out: Record<string, string> = {};
    response.headers.forEach((v, k) => { out[k] = v; });
    res.writeHead(response.status, { ...out, ...cors(req) });
    res.end(Buffer.from(await response.arrayBuffer()));
  }

  // ───────────── PostgREST proxy ─────────────
  function proxyRest(req: IncomingMessage, res: ServerResponse, path: string) {
    const headers: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && k !== 'host' && k !== 'origin') headers[k] = v as string;
    if (!headers.authorization && req.headers.apikey) headers.authorization = `Bearer ${req.headers.apikey}`;
    const p = httpRequest({ host: '127.0.0.1', port: cfg.postgrestPort, method: req.method, path, headers }, (pr) => {
      const h: Record<string, string | string[]> = { ...cors(req) };
      for (const [k, v] of Object.entries(pr.headers)) if (v !== undefined && !k.startsWith('access-control')) h[k] = v as string;
      res.writeHead(pr.statusCode ?? 502, h);
      pr.pipe(res);
    });
    p.on('error', () => send(req, res, 502, { message: 'PostgREST unavailable' }));
    req.pipe(p);
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'OPTIONS') {
        res.writeHead(204, cors(req));
        return res.end();
      }
      if (url.pathname.startsWith('/rest/v1')) return proxyRest(req, res, url.pathname.slice('/rest/v1'.length) + url.search);
      if (url.pathname.startsWith('/auth/v1')) return await handleAuth(req, res, url.pathname.slice('/auth/v1'.length), url);
      if (url.pathname.startsWith('/storage/v1')) return await handleStorage(req, res, url.pathname.slice('/storage/v1'.length), url);
      if (url.pathname.startsWith('/functions/v1/')) return await handleFunction(req, res, url.pathname.slice('/functions/v1/'.length).split('/')[0]);
      if (url.pathname.startsWith('/realtime/v1')) return send(req, res, 404, { message: 'Realtime is not emulated locally; the app polls and refetches on focus.' });
      return send(req, res, 404, { message: 'not found' });
    } catch (e) {
      console.error('[gateway]', (e as Error).message);
      if (!res.headersSent) send(req, res, 500, { message: 'gateway error' });
    }
  });
  server.listen(cfg.port, '127.0.0.1');   // localhost only
  return server;
}
