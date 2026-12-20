// The built-in food library, its photo files and the credits page must stay in step (the licences require the credit).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FOOD_LIBRARY, LIBRARY_CATEGORIES } from '@/data/food-library';
import { isLibraryImage, libraryImagePath, menuImageUrl } from '@/lib/image-url';

const credits = readFileSync('public/photo-credits.html', 'utf8');

describe('food library', () => {
  it('has unique dishes, each complete and in a known category', () => {
    expect(new Set(FOOD_LIBRARY.map((f) => f.slug)).size).toBe(FOOD_LIBRARY.length);
    const keys = new Set(LIBRARY_CATEGORIES.map((c) => c.key));
    for (const f of FOOD_LIBRARY) {
      expect(keys.has(f.category), f.slug).toBe(true);
      for (const text of [f.bn, f.en, f.about_bn, f.about_en]) expect(text?.trim(), f.slug).toBeTruthy();
    }
  });

  it('ships both photo sizes and a licence credit for every dish, and nothing extra', () => {
    for (const { slug } of FOOD_LIBRARY) {
      for (const w of [960, 320] as const) expect(existsSync(`public${menuImageUrl('https://x.supabase.co', libraryImagePath(slug, w))}`), `${slug} ${w}`).toBe(true);
      expect(credits, slug).toMatch(new RegExp(`<li id="${slug}">.*commons\\.wikimedia\\.org.*(CC BY|CC0)`));
    }
    expect(readdirSync('public/food').length).toBe(FOOD_LIBRARY.length * 2);
  });

  it('only treats library paths as built-in photos', () => {
    expect(isLibraryImage('library/naan-320.webp')).toBe(true);
    expect(isLibraryImage('a1b2/items/i1/abc-320.webp')).toBe(false);
    expect(isLibraryImage(null)).toBe(false);
    expect(menuImageUrl('https://x.supabase.co', 'a1b2/items/i1/abc-320.webp')).toContain('https://x.supabase.co/storage/');
  });
});
