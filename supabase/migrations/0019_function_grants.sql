-- 0019 · Function EXECUTE grants: deny everything, then grant exactly the RPC catalog
-- (API_AND_REALTIME_DESIGN §4). Re-run safe.
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema app    from public, anon, authenticated;

-- RLS helpers called from policies (run as the querying role).
grant execute on function app.is_platform_admin(), app.member_role(uuid), app.has_role(uuid, public.membership_role[]),
  app.session_alive(), app.try_uuid(text), app.current_business_date(uuid), app.business_date(uuid, timestamptz)
  to authenticated;

-- Public menu: the only function anon may call (D-39).
grant execute on function public.get_public_menu(text) to anon, authenticated;

-- Authenticated RPC catalog (each function authorizes internally).
grant execute on function
  public.get_my_context(),
  public.clear_must_change_password(),
  public.get_member_directory(uuid),
  public.get_table_overview(uuid),
  public.get_session_detail(uuid),
  public.get_open_session_for_table(uuid),
  public.get_bill_detail(uuid),
  public.get_kitchen_board(uuid),
  public.get_active_orders(uuid),
  public.get_approval_pin_status(uuid),
  public.place_order(uuid, uuid, jsonb, text, uuid),
  public.adjust_order_items(uuid, jsonb, uuid, uuid),
  public.verify_approval_pin(uuid, text),
  public.start_order_preparation(uuid),
  public.mark_order_ready(uuid),
  public.mark_order_picked_up(uuid),
  public.revert_order_status(uuid),
  public.create_bill(uuid, uuid[], jsonb, uuid, uuid),
  public.void_bill(uuid, text, uuid),
  public.settle_bill(uuid, jsonb, jsonb, uuid),
  public.collect_due_payment(uuid, numeric, public.payment_method, text, uuid, numeric),
  public.write_off_due(uuid, text, uuid),
  public.void_payment(uuid, text, uuid),
  public.close_table_session(uuid, uuid),
  public.record_direct_sale(uuid, jsonb, text, text, timestamptz, jsonb, jsonb, uuid),
  public.set_approval_pin(uuid, text),
  public.set_membership_status(uuid, public.membership_status, text),
  public.report_sales_summary(uuid, date, date),
  public.report_daily_summary(uuid, date),
  public.report_collections_by_collector(uuid, date, date),
  public.report_orders_by_creator(uuid, date, date, uuid),
  public.report_bills(uuid, date, date, uuid, public.bill_status, public.bill_source, uuid, uuid, integer, text),
  public.report_payments(uuid, date, date, uuid, integer, text),
  public.report_corrections(uuid, date, date),
  public.report_dues(uuid, public.due_status, text),
  public.report_recent_activity(uuid, integer),
  public.export_restaurant_data(uuid, date, date),
  public.admin_platform_summary(),
  public.admin_list_restaurants(text, public.restaurant_status, public.subscription_status, integer, integer),
  public.admin_restaurant_status(uuid),
  public.admin_set_restaurant_status(uuid, public.restaurant_status, text),
  public.admin_set_user_active(uuid, boolean, text),
  public.admin_generate_subscription_records(date, boolean),
  public.admin_record_subscription_payment(uuid, numeric, date, public.payment_method, text, boolean),
  public.admin_list_fees(date)
  to authenticated;

-- Service-role-only (Edge Functions). service_role bypasses RLS but still needs EXECUTE.
grant execute on function
  public.admin_provision_restaurant(uuid, jsonb, uuid, jsonb),
  public.link_or_create_membership(uuid, uuid, uuid, public.membership_role, text, jsonb),
  public.can_manage_account(uuid, uuid, uuid),
  public.finish_password_reset(uuid, uuid, uuid, boolean),
  public.apply_identity_update(uuid, uuid, uuid, text, text, text, boolean),
  public.lookup_phone_identity(text, uuid),
  public.edge_caller_context(uuid, uuid, uuid)
  to service_role;
grant execute on all functions in schema public to service_role;
grant execute on all functions in schema app to service_role;
