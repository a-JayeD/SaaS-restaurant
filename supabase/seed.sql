-- ════════════════════════════════════════════════════════════════════════════════════════════
-- DEMO / LOCAL DEVELOPMENT DATA ONLY — never run against production.
-- `supabase db reset` (local) and scripts/local-stack run this after the migrations.
-- Known test credentials (login domain must match VITE_AUTH_IDENTIFIER_DOMAIN = auth.restaurant-os.local):
--   Platform admin   01700000001 / admin12345
--   Owner            01700000002 / owner12345
--   Waiter Rahim     01700000003 / 123456
--   Waiter Karim     01700000004 / 123456
--   Chef Selim       01700000005 / 123456
-- ════════════════════════════════════════════════════════════════════════════════════════════
do $$
declare
  v_domain constant text := 'auth.restaurant-os.local';
  v_admin uuid := '00000000-0000-4000-8000-000000000001';
  v_owner uuid := '00000000-0000-4000-8000-000000000002';
  v_w1 uuid := '00000000-0000-4000-8000-000000000003';
  v_w2 uuid := '00000000-0000-4000-8000-000000000004';
  v_chef uuid := '00000000-0000-4000-8000-000000000005';
  v_rid uuid;
  v_code text;
  v_cat uuid;
  r record;
begin
  if exists (select 1 from public.user_profiles where id = v_admin) then
    raise notice 'demo seed already applied';
    return;
  end if;

  for r in select * from (values
      (v_admin, '+8801700000001', 'admin12345', 'Platform Admin'),
      (v_owner, '+8801700000002', 'owner12345', 'Kamal Hossain'),
      (v_w1,    '+8801700000003', '123456',     'Rahim'),
      (v_w2,    '+8801700000004', '123456',     'Karim'),
      (v_chef,  '+8801700000005', '123456',     'Selim')) as t(id, phone, pw, name)
  loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated', substr(r.phone, 2) || '@' || v_domain,
            extensions.crypt(r.pw, extensions.gen_salt('bf', 10)), now(), '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', r.name), now(), now());
    insert into public.user_profiles (id, full_name, phone) values (r.id, r.name, r.phone);
  end loop;
  insert into public.platform_admins (user_id, note) values (v_admin, 'demo admin');

  insert into public.restaurants (name, owner_name, owner_phone, contact_phone, address, monthly_fee, created_by)
  values ('Demo Kitchen', 'Kamal Hossain', '+8801700000002', '+8801711000000', 'Road 10, Mirpur 1, Dhaka', 1500, v_admin)
  returning id, menu_code into v_rid, v_code;
  insert into public.restaurant_settings (restaurant_id, display_name_bn, display_name_en, tagline_bn, tagline_en, receipt_footer_bn, receipt_footer_en)
  values (v_rid, 'ডেমো কিচেন', 'Demo Kitchen', 'ঘরের স্বাদ', 'Taste of home', 'আবার আসবেন', 'Thank you, come again');
  insert into public.restaurant_secrets (restaurant_id, approval_pin_hash, pin_set_at, pin_set_by)
  values (v_rid, extensions.crypt('4826', extensions.gen_salt('bf', 10)), now(), v_owner);
  insert into public.restaurant_memberships (restaurant_id, user_id, role, created_by) values
    (v_rid, v_owner, 'owner', v_admin), (v_rid, v_w1, 'waiter', v_owner), (v_rid, v_w2, 'waiter', v_owner), (v_rid, v_chef, 'chef', v_owner);
  insert into public.subscription_records (restaurant_id, period_month, amount_due, recorded_by)
  values (v_rid, date_trunc('month', now() at time zone 'Asia/Dhaka')::date, 1500, v_admin);

  insert into public.restaurant_tables (restaurant_id, label, sort_order, created_by)
  select v_rid, lpad(g::text, 2, '0'), g, v_owner from generate_series(1, 8) g;

  insert into public.menu_categories (restaurant_id, name_bn, name_en, sort_order, created_by) values (v_rid, 'বার্গার ও স্ন্যাকস', 'Burgers & Snacks', 1, v_owner) returning id into v_cat;
  insert into public.menu_items (restaurant_id, category_id, name_bn, name_en, description_bn, description_en, price, sort_order, created_by) values
    (v_rid, v_cat, 'চিকেন বার্গার', 'Chicken Burger', 'ক্রিস্পি চিকেন, চিজ, সস', 'Crispy chicken, cheese, sauce', 250, 1, v_owner),
    (v_rid, v_cat, 'বিফ বার্গার', 'Beef Burger', 'বিফ প্যাটি, পেঁয়াজ, টমেটো', 'Beef patty, onion, tomato', 320, 2, v_owner),
    (v_rid, v_cat, 'ফ্রেঞ্চ ফ্রাই', 'French Fries', null, null, 120, 3, v_owner),
    (v_rid, v_cat, 'চিকেন উইংস (৬ পিস)', 'Chicken Wings (6 pcs)', 'ঝাল ও মুচমুচে', 'Spicy and crispy', 280, 4, v_owner),
    (v_rid, v_cat, 'মোমো', 'Momo', 'স্টিমড চিকেন মোমো, ৮ পিস', 'Steamed chicken momo, 8 pcs', 180, 5, v_owner);
  insert into public.menu_categories (restaurant_id, name_bn, name_en, sort_order, created_by) values (v_rid, 'ভাত ও তরকারি', 'Rice & Curry', 2, v_owner) returning id into v_cat;
  insert into public.menu_items (restaurant_id, category_id, name_bn, name_en, description_bn, description_en, price, sort_order, created_by) values
    (v_rid, v_cat, 'কাচ্চি বিরিয়ানি', 'Kacchi Biryani', 'খাসির মাংস, আলু, বোরহানি সহ', 'Mutton, potato, with borhani', 380, 1, v_owner),
    (v_rid, v_cat, 'মোরগ পোলাও', 'Morog Polao', null, null, 300, 2, v_owner),
    (v_rid, v_cat, 'ভুনা খিচুড়ি', 'Bhuna Khichuri', 'ডিম ভাজা সহ', 'With fried egg', 220, 3, v_owner),
    (v_rid, v_cat, 'সাদা ভাত', 'Plain Rice', null, null, 40, 4, v_owner),
    (v_rid, v_cat, 'গরুর মাংস ভুনা', 'Beef Bhuna', null, null, 260, 5, v_owner);
  insert into public.menu_categories (restaurant_id, name_bn, name_en, sort_order, created_by) values (v_rid, 'নুডলস ও রামেন', 'Noodles & Ramen', 3, v_owner) returning id into v_cat;
  insert into public.menu_items (restaurant_id, category_id, name_bn, name_en, description_bn, description_en, price, sort_order, created_by) values
    (v_rid, v_cat, 'চিকেন রামেন', 'Chicken Ramen', 'ঝাল স্যুপ, ডিম', 'Spicy broth, egg', 350, 1, v_owner),
    (v_rid, v_cat, 'চাউমিন', 'Chowmein', null, null, 200, 2, v_owner),
    (v_rid, v_cat, 'থাই স্যুপ', 'Thai Soup', null, null, 240, 3, v_owner),
    (v_rid, v_cat, 'ফ্রায়েড রাইস', 'Fried Rice', null, null, 220, 4, v_owner),
    (v_rid, v_cat, 'চিকেন চিলি', 'Chicken Chilli', null, null, 280, 5, v_owner);
  insert into public.menu_categories (restaurant_id, name_bn, name_en, sort_order, created_by) values (v_rid, 'পানীয়', 'Drinks', 4, v_owner) returning id into v_cat;
  insert into public.menu_items (restaurant_id, category_id, name_bn, name_en, description_bn, description_en, price, sort_order, created_by) values
    (v_rid, v_cat, 'পানির বোতল', 'Water Bottle', '৫০০ মিলি', '500 ml', 20, 1, v_owner),
    (v_rid, v_cat, 'কফি', 'Coffee', null, null, 120, 2, v_owner),
    (v_rid, v_cat, 'লেবু চা', 'Lemon Tea', null, null, 30, 3, v_owner),
    (v_rid, v_cat, 'লাচ্ছি', 'Lassi', 'মিষ্টি দই', 'Sweet yogurt', 90, 4, v_owner),
    (v_rid, v_cat, 'কোমল পানীয়', 'Soft Drink', '২৫০ মিলি', '250 ml', 40, 5, v_owner);

  raise notice 'demo seed applied: restaurant % · public menu /m/%', v_rid, v_code;
end $$;
