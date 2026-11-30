-- 0017 · Realtime publication (D-29: events are invalidation signals; RLS applies per subscriber)
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;

alter publication supabase_realtime add table
  public.orders, public.order_items, public.table_sessions, public.bills, public.payments, public.notifications;
