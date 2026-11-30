-- 0001 · Extensions, internal schema and default privileges
-- Supabase already installs pgcrypto in the `extensions` schema; this is a no-op there.
create extension if not exists pgcrypto with schema extensions;

-- `app` holds RLS helpers, internal procedures and trigger functions. It is NOT exposed by the Data API.
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- Least privilege by default (SECURITY_MODEL §4.1): API roles get nothing unless granted explicitly.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges in schema app    revoke execute on functions from anon, authenticated;
-- PostgreSQL grants EXECUTE to PUBLIC globally; per-schema revokes cannot remove that, so revoke it globally.
alter default privileges revoke execute on functions from public;

-- Small pure helpers needed by table defaults and checks.
create or replace function app.try_uuid(p text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

create or replace function app.normalize_bd_phone(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare d text;
begin
  if p is null then return null; end if;
  d := regexp_replace(p, '[^0-9]', '', 'g');
  if d ~ '^8801[3-9][0-9]{8}$' then return '+' || d; end if;
  if d ~ '^01[3-9][0-9]{8}$'   then return '+88' || d; end if;
  if d ~ '^1[3-9][0-9]{8}$'    then return '+880' || d; end if;
  return null;
end $$;

create or replace function app.raise_error(p_code text, p_detail jsonb default null) returns void
language plpgsql set search_path = '' as $$
declare v_state text;
begin
  -- PostgREST maps SQLSTATE PTxxx to HTTP status xxx. The client switches on the message (the code).
  v_state := case
    when p_code = 'AUTH_REQUIRED' then 'PT401'
    when p_code in ('FORBIDDEN', 'RESTAURANT_INACTIVE', 'APPROVAL_REQUIRED', 'APPROVAL_INVALID',
                    'CANNOT_MANAGE_SHARED_ACCOUNT') then 'PT403'
    when p_code like '%\_NOT\_FOUND' then 'PT404'
    when p_code in ('VALIDATION_FAILED', 'PHONE_INVALID', 'INVALID_QUANTITY', 'BILL_EMPTY',
                    'PAYMENT_EXCEEDS_DUE', 'DUE_REASON_REQUIRED', 'DUE_NOT_ALLOWED', 'ADJUSTMENT_INVALID',
                    'ADJUSTMENT_REASON_REQUIRED', 'PIN_TOO_WEAK', 'REASON_REQUIRED', 'FEE_EXCEEDS_DUE') then 'PT400'
    else 'PT409'
  end;
  raise exception using message = p_code, detail = coalesce(p_detail::text, ''), errcode = v_state;
end $$;
