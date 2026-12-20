// ONE-TIME: create the first platform admin in a Supabase project (staging or production). Runs on YOUR computer.
//
//   1. cp .env.bootstrap.example .env.bootstrap.local     (git-ignored — never commit it)
//   2. fill in the values (secret key from Supabase → Project Settings → API Keys)
//   3. npm run bootstrap:admin
//   4. DELETE .env.bootstrap.local afterwards.
//
// Safety:
// - No credentials are hard-coded; everything comes from the environment / the local env file.
// - Self-disabling: the database function public.bootstrap_platform_admin refuses once any platform admin exists,
//   and this script checks that first, so running it again does nothing.
// - The secret key is used only for this run, in this process. It is never printed, stored or sent anywhere except
//   to your own Supabase project URL.
// Alternative without Node: see docs/HOSTING_GUIDE_FULL_BN_EN.txt chapter 5 (dashboard "Add user" + one SQL statement).
import { existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const ENV_FILE = process.env.BOOTSTRAP_ENV_FILE ?? '.env.bootstrap.local';
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) {
    console.error(`Missing ${name}. Put it in ${ENV_FILE} (see .env.bootstrap.example).`);
    process.exit(1);
  }
  return v;
}

function normalize(input: string): string | null {
  const d = input.replace(/[^0-9]/g, '');
  if (/^8801[3-9][0-9]{8}$/.test(d)) return '+' + d;
  if (/^01[3-9][0-9]{8}$/.test(d)) return '+88' + d;
  return null;
}

async function main() {
  const url = need('SUPABASE_URL');
  const key = process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key) {
    console.error(`Missing SUPABASE_SECRET_KEY (or legacy SUPABASE_SERVICE_ROLE_KEY) in ${ENV_FILE}.`);
    process.exit(1);
  }
  if (key.startsWith('sb_publishable_')) throw new Error('That is the PUBLISHABLE key. This one-time script needs the SECRET key.');
  const domain = need('AUTH_IDENTIFIER_DOMAIN').toLowerCase();
  const phone = normalize(need('BOOTSTRAP_ADMIN_PHONE'));
  const name = need('BOOTSTRAP_ADMIN_NAME');
  const password = need('BOOTSTRAP_ADMIN_PASSWORD');
  if (!phone) throw new Error('BOOTSTRAP_ADMIN_PHONE is not a valid Bangladeshi mobile number (01XXXXXXXXX).');
  if (password.length < 12) throw new Error('Use at least 12 characters for the platform admin password.');
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain)) throw new Error('AUTH_IDENTIFIER_DOMAIN is not a valid domain name.');
  const hosted = !/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(url);
  if (hosted && /\.(local|test|example|invalid|localhost)$/.test(domain)) {
    throw new Error(`AUTH_IDENTIFIER_DOMAIN "${domain}" is a reserved test domain. Hosted Supabase Auth may reject it. Use a subdomain you own (see the hosting guide, chapter 4).`);
  }

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });

  const needed = await db.rpc('bootstrap_platform_admin_needed');
  if (needed.error) throw new Error(`Cannot reach the database function (did you run the migrations?): ${needed.error.message}`);
  if (needed.data !== true) {
    console.log('A platform admin already exists. Bootstrap is disabled — nothing was changed.');
    console.log('To add another admin later, follow docs/ADMIN_GUIDE_BN_EN.txt ("Adding a second platform admin").');
    process.exit(2);
  }

  const identifier = `${phone.slice(1)}@${domain}`;
  const created = await db.auth.admin.createUser({ email: identifier, password, email_confirm: true, user_metadata: { full_name: name } });
  let reused = false;
  if (created.error) {
    // A previous run may have created the Auth user and then stopped. Reuse it (the password is reset below).
    if (!/already|exists|registered/i.test(created.error.message)) throw new Error(`createUser failed: ${created.error.message}`);
    reused = true;
  }

  const linked = await db.rpc('bootstrap_platform_admin', { p_identifier: identifier, p_full_name: name, p_phone: phone });
  if (linked.error) throw new Error(`bootstrap_platform_admin failed: ${linked.error.message}`);
  const userId = linked.data as string;
  if (reused) {
    const upd = await db.auth.admin.updateUserById(userId, { password, email_confirm: true });
    if (upd.error) throw new Error(`Admin linked, but setting the password failed: ${upd.error.message}. Reset it in the dashboard.`);
  }

  console.log(`Platform admin created for ${phone.slice(0, 7)}****${phone.slice(-2)}.`);
  console.log('Next: 1) delete', ENV_FILE, ' 2) log in to the app with this phone number and password  3) verify with the SQL in the hosting guide, chapter 5.');
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
