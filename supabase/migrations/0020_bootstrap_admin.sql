-- 0020 · One-time platform-admin bootstrap (Prompt 3, D-62).
-- There is NO public way to become a platform admin. The first admin is created once, by the operator:
--   1. an Auth user is created with the synthetic identifier <8801XXXXXXXXX>@<AUTH_IDENTIFIER_DOMAIN>
--      (Supabase dashboard → Authentication → Add user, or scripts/bootstrap-platform-admin.ts), then
--   2. this function links it: profile + platform_admins row, atomically.
-- The function refuses to run once ANY platform admin exists (self-disabling one-time lock), and it can be executed only
-- by service_role or the database owner (SQL editor). anon/authenticated have no EXECUTE.

create or replace function public.bootstrap_platform_admin_needed() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.platform_admins);
$$;

create or replace function public.bootstrap_platform_admin(p_identifier text, p_full_name text, p_phone text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_phone text := app.normalize_bd_phone(p_phone);
  v_name  text := btrim(coalesce(p_full_name, ''));
  v_user  uuid;
  v_profile public.user_profiles;
begin
  -- Serialize concurrent attempts; the check below is then race-free.
  lock table public.platform_admins in exclusive mode;
  if exists (select 1 from public.platform_admins) then
    perform app.raise_error('BOOTSTRAP_ALREADY_DONE');
  end if;
  if v_phone is null then perform app.raise_error('PHONE_INVALID'); end if;
  if char_length(v_name) not between 2 and 80 then perform app.raise_error('VALIDATION_FAILED', '{"field":"full_name"}'); end if;

  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_identifier));
  if v_user is null then perform app.raise_error('USER_NOT_FOUND'); end if;
  -- D-01: the login identifier must be exactly <phone digits>@<domain>, or the phone login would not find this account.
  if split_part(lower(btrim(p_identifier)), '@', 1) <> ltrim(v_phone, '+') then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"identifier","reason":"local part must equal the phone digits"}');
  end if;

  select * into v_profile from public.user_profiles where id = v_user;
  if found then
    if v_profile.phone <> v_phone then perform app.raise_error('VALIDATION_FAILED', '{"field":"phone"}'); end if;
  else
    if exists (select 1 from public.user_profiles where phone = v_phone) then perform app.raise_error('PHONE_ALREADY_REGISTERED'); end if;
    insert into public.user_profiles (id, full_name, phone) values (v_user, v_name, v_phone);
  end if;

  insert into public.platform_admins (user_id, note, created_by) values (v_user, 'bootstrap', v_user);
  perform app.audit('platform_admin.bootstrap', null, 'platform', 'platform_admins', v_user, null,
                    jsonb_build_object('user_id', v_user), null, v_user);
  return v_user;
end $$;

revoke execute on function public.bootstrap_platform_admin_needed(), public.bootstrap_platform_admin(text, text, text)
  from public, anon, authenticated;
grant execute on function public.bootstrap_platform_admin_needed(), public.bootstrap_platform_admin(text, text, text)
  to service_role;
