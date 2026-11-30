-- 0016 · Storage buckets and policies (SECURITY_MODEL §7, D-31)
-- menu-images: public read (content-hashed immutable names); only owners of the restaurant prefix may write.
-- staff-avatars: private; members of the restaurant read via signed URLs; owners write.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-images', 'menu-images', true, 1048576, array['image/webp', 'image/jpeg', 'image/png']),
       ('staff-avatars', 'staff-avatars', false, 524288, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy menu_images_owner_select on storage.objects for select to authenticated
  using (bucket_id = 'menu-images' and app.has_role(app.try_uuid((storage.foldername(name))[1]), '{owner}'));
create policy menu_images_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-images' and app.has_role(app.try_uuid((storage.foldername(name))[1]), '{owner}'));
create policy menu_images_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'menu-images' and app.has_role(app.try_uuid((storage.foldername(name))[1]), '{owner}'));
create policy menu_images_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'menu-images' and app.has_role(app.try_uuid((storage.foldername(name))[1]), '{owner}'));

create policy avatars_member_select on storage.objects for select to authenticated
  using (bucket_id = 'staff-avatars' and app.has_role(app.try_uuid((storage.foldername(name))[1]), '{owner,waiter,chef}'));
create policy avatars_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'staff-avatars' and app.has_role(app.try_uuid((storage.foldername(name))[1]), '{owner}'));
create policy avatars_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'staff-avatars' and app.has_role(app.try_uuid((storage.foldername(name))[1]), '{owner}'));
create policy avatars_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'staff-avatars' and app.has_role(app.try_uuid((storage.foldername(name))[1]), '{owner}'));
