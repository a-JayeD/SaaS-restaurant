// Where a menu photo lives. Owner uploads are in the `menu-images` bucket; photos from the built-in food library are
// static files shipped with the app, stored in the database as `library/<slug>-960.webp`. Used by the staff app and the
// public menu bundle, so it must stay dependency-free.
const LIBRARY = 'library/';
export const isLibraryImage = (path: string | null | undefined): boolean => !!path?.startsWith(LIBRARY);
export const libraryImagePath = (slug: string, width: 960 | 320): string => `${LIBRARY}${slug}-${width}.webp`;

export function menuImageUrl(supabaseUrl: string, path: string | null | undefined): string | null {
  if (!path) return null;
  const safe = path.split('/').map(encodeURIComponent).join('/');
  return isLibraryImage(path) ? `/food/${safe.slice(LIBRARY.length)}` : `${supabaseUrl}/storage/v1/object/public/menu-images/${safe}`;
}
