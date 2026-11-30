// Storage helpers: public menu images (immutable, content-hashed) and private staff avatars (signed URLs).
import { useQuery } from '@tanstack/react-query';
import { env } from './env';
import { supabase } from './supabase';
import { toAppError } from './errors';

export function publicImageUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return `${env.supabaseUrl}/storage/v1/object/public/menu-images/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export async function uploadPublic(path: string, blob: Blob): Promise<string> {
  const { error } = await supabase.storage.from('menu-images').upload(path, blob, {
    cacheControl: '31536000',
    upsert: false,
    contentType: blob.type,
  });
  if (error && !/exists|Duplicate/i.test(error.message)) throw toAppError(error);
  return path;
}

export async function removePublic(paths: Array<string | null | undefined>) {
  const list = paths.filter(Boolean) as string[];
  if (!list.length) return;
  await supabase.storage.from('menu-images').remove(list).catch(() => undefined);   // best effort
}

export async function uploadAvatar(path: string, blob: Blob): Promise<string> {
  const { error } = await supabase.storage.from('staff-avatars').upload(path, blob, { upsert: false, contentType: blob.type, cacheControl: '3600' });
  if (error && !/exists|Duplicate/i.test(error.message)) throw toAppError(error);
  return path;
}

export function useAvatarUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ['avatar', path],
    enabled: !!path,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('staff-avatars').createSignedUrl(path!, 3600);
      if (error) return null;
      return data.signedUrl;
    },
  });
}
