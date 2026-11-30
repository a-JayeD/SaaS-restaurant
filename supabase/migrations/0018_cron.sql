-- 0018 · Scheduled maintenance (pg_cron). Skipped automatically where pg_cron is unavailable (local tests).
create or replace function app.run_daily_maintenance() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_fees integer;
  v_idem integer;
  v_notif integer;
  v_grants integer;
begin
  -- Fee records for the current month (Asia/Dhaka). Idempotent: unique (restaurant_id, period_month).
  v_fees := app.generate_subscription_records(date_trunc('month', now() at time zone 'Asia/Dhaka')::date, false, null);
  delete from public.idempotency_keys where created_at < now() - interval '7 days';
  get diagnostics v_idem = row_count;
  delete from public.notifications where created_at < now() - interval '30 days';
  get diagnostics v_notif = row_count;
  -- Only unused grants are purged: used grants are referenced by adjustments for audit.
  delete from public.approval_grants where used_at is null and expires_at < now() - interval '1 day';
  get diagnostics v_grants = row_count;
  return jsonb_build_object('fee_records', v_fees, 'idempotency_keys', v_idem, 'notifications', v_notif, 'grants', v_grants);
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    -- 18:10 UTC = 00:10 Asia/Dhaka
    perform cron.schedule('restaurant-os-daily-maintenance', '10 18 * * *', 'select app.run_daily_maintenance()');
  else
    raise notice 'pg_cron not available: run app.run_daily_maintenance() from an external scheduler';
  end if;
end $$;
