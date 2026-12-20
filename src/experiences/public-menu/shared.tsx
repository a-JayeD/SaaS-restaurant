// Public menu building blocks shared by all five templates (UI_UX §9). Plain React, no supabase-js, no router.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isLibraryImage, menuImageUrl } from '@/lib/image-url';

export type PubItem = {
  id: string; name_bn: string | null; name_en: string | null; description_bn: string | null; description_en: string | null;
  price: number; image: { thumb: string; full: string } | null; available: boolean;
};
export type PubCategory = { id: string; name_bn: string | null; name_en: string | null; items: PubItem[] };
export type PublicMenu = {
  status: 'ok'; menu_version: string;
  restaurant: { name: string; display_name_bn: string | null; display_name_en: string | null; tagline_bn: string | null; tagline_en: string | null; logo_path: string | null; cover_path: string | null; address: string; contact_phone: string };
  template: { key: string; config: Record<string, unknown> };
  settings: { show_unavailable: boolean; default_language: 'bn' | 'en' | 'bn_en'; numeral_style: 'latin' | 'bangla' };
  categories: PubCategory[];
};
export type Lang = 'bn' | 'en';

const SUPABASE_URL = ((import.meta.env.VITE_SUPABASE_URL as string) ?? '').replace(/\/$/, '');
export const imgUrl = (path: string | null | undefined) => menuImageUrl(SUPABASE_URL, path);

const fmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
export const price = (v: number) => `৳ ${fmt.format(Number(v))}`;

export function names(bn: string | null, en: string | null, lang: Lang): { primary: string; secondary: string | null } {
  const b = (bn ?? '').trim();
  const e = (en ?? '').trim();
  if (lang === 'en') return { primary: e || b, secondary: e && b && e !== b ? b : null };
  return { primary: b || e, secondary: b && e && b !== e ? e : null };
}

export const T = {
  unavailable: { bn: 'এখন নেই', en: 'Not available' },
  call: { bn: 'কল করুন', en: 'Call' },
  directions: { bn: 'ঠিকানা', en: 'Directions' },
  preview: { bn: 'প্রিভিউ', en: 'Preview' },
  close: { bn: 'বন্ধ', en: 'Close' },
  powered: { bn: 'Restaurant OS দ্বারা চালিত', en: 'Powered by Restaurant OS' },
  search: { bn: 'খাবার খুঁজুন', en: 'Search dishes' },
  price: { bn: 'দাম', en: 'Price' },
  taka: { bn: 'টাকা', en: 'taka' },
  categories: { bn: 'ক্যাটাগরি', en: 'Categories' },
  language: { bn: 'ভাষা', en: 'Language' },
  menu: { bn: 'খাবারের তালিকা', en: 'Menu' },
  glance: { bn: 'এক নজরে', en: 'At a glance' },
  none: { bn: 'এই নামে কিছু পাওয়া যায়নি', en: 'Nothing found with that name' },
  credits: { bn: 'ছবির কৃতজ্ঞতা', en: 'Photo credits' },
};

export type TemplateProps = {
  menu: PublicMenu;
  lang: Lang;
  setLang: (l: Lang) => void;
  onOpen: (item: PubItem) => void;
};

/** Responsive, lazy WebP image with fixed aspect ratio (no layout shift). First images load eagerly for LCP. */
export function Img({ image, alt, className, eager, sizes = '(max-width: 600px) 50vw, 320px', aspect = '4 / 3' }: { image: PubItem['image']; alt: string; className?: string; eager?: boolean; sizes?: string; aspect?: string }) {
  if (!image) return null;
  return (
    <img className={className} style={{ aspectRatio: aspect }} alt={alt} src={imgUrl(image.thumb)!} srcSet={`${imgUrl(image.thumb)} 320w, ${imgUrl(image.full)} 960w`}
      sizes={sizes} loading={eager ? 'eager' : 'lazy'} decoding="async" width={320} height={240} />
  );
}

export function LangToggle({ lang, setLang, className }: { lang: Lang; setLang: (l: Lang) => void; className?: string }) {
  return (
    <div className={`pm-lang ${className ?? ''}`} role="group" aria-label={T.language[lang]}>
      <button aria-pressed={lang === 'bn'} onClick={() => setLang('bn')} lang="bn">বাংলা</button>
      <button aria-pressed={lang === 'en'} onClick={() => setLang('en')} lang="en">EN</button>
    </div>
  );
}

/** Everything a theme's header needs. Without a cover photo the first dish photo stands in for it. */
export function useBrand(menu: PublicMenu, lang: Lang) {
  return useMemo(() => {
    const r = menu.restaurant;
    const title = names(r.display_name_bn, r.display_name_en || r.name, lang);
    const photos = menu.categories.map((c) => c.items.find((i) => i.image && i.available)).filter((i): i is PubItem => !!i);
    return {
      title: title.primary, alt: title.secondary, tagline: lang === 'en' ? r.tagline_en || r.tagline_bn : r.tagline_bn || r.tagline_en,
      logo: imgUrl(r.logo_path), cover: imgUrl(r.cover_path ?? photos[0]?.image?.full), photos: r.cover_path ? photos : photos.slice(1),
    };
  }, [menu, lang]);
}

const ICONS = {
  pin: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  phone: 'M6.5 3.5h3l1.5 4-2 1.5a12 12 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2Z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4.5 4.5',
  close: 'M6 6l12 12M18 6 6 18',
};
export function Icon({ name, size = 20 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ICONS[name]} /></svg>;
}

export function Contact({ menu, lang, className }: { menu: PublicMenu; lang: Lang; className?: string }) {
  const r = menu.restaurant;
  return (
    <div className={`pm-contact ${className ?? ''}`}>
      <a href={`tel:${r.contact_phone}`} aria-label={`${T.call[lang]} ${r.contact_phone}`}><Icon name="phone" />{r.contact_phone.replace(/^\+88/, '')}</a>
      <a href={`https://maps.google.com/?q=${encodeURIComponent(r.address)}`} target="_blank" rel="noopener noreferrer"><Icon name="pin" />{r.address}</a>
    </div>
  );
}

/** Sticky category chips with scroll-spy. */
export function CategoryNav({ categories, lang, className }: { categories: PubCategory[]; lang: Lang; className?: string }) {
  const [active, setActive] = useState(categories[0]?.id);
  const navRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const obs = new IntersectionObserver((entries) => {
      const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActive(visible.target.id.replace('cat-', ''));
    }, { rootMargin: '-90px 0px -60% 0px' });
    categories.forEach((c) => {
      const el = document.getElementById(`cat-${c.id}`);
      if (el) obs.observe(el);
    });
    return () => obs.disconnect();
  }, [categories]);
  useEffect(() => {
    const nav = navRef.current;
    const tab = nav?.querySelector<HTMLElement>(`[data-id="${active}"]`);
    if (nav && tab) nav.scrollTo({ left: tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' });
  }, [active]);
  if (categories.length < 2) return null;
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return (
    <nav className={`pm-catnav ${className ?? ''}`} ref={navRef} aria-label={T.categories[lang]}>
      {categories.map((c) => (
        <a key={c.id} data-id={c.id} href={`#cat-${c.id}`} aria-current={active === c.id ? 'true' : undefined}
          onClick={(e) => { e.preventDefault(); document.getElementById(`cat-${c.id}`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); }}>
          {names(c.name_bn, c.name_en, lang).primary}
        </a>
      ))}
    </nav>
  );
}

export function ItemName({ item, lang, className }: { item: PubItem; lang: Lang; className?: string }) {
  const n = names(item.name_bn, item.name_en, lang);
  return (
    <span className={className}>
      <span className="pm-item-name" lang={lang}>{n.primary}</span>
      {n.secondary && <span className="pm-item-alt">{n.secondary}</span>}
    </span>
  );
}

export function describe(item: PubItem, lang: Lang) {
  return lang === 'en' ? item.description_en || item.description_bn : item.description_bn || item.description_en;
}

export function PriceTag({ item, lang, className }: { item: PubItem; lang: Lang; className?: string }) {
  return <span className={`pm-price ${className ?? ''}`} aria-label={`${T.price[lang]} ${item.price} ${T.taka[lang]}`}>{price(item.price)}</span>;
}

export function Unavailable({ lang }: { lang: Lang }) {
  return <span className="pm-unavail">{T.unavailable[lang]}</span>;
}

const CLOSE_MS = 200;
export function ItemSheet({ item, lang, onClose }: { item: PubItem | null; lang: Lang; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState<PubItem | null>(null);   // keeps the dish visible while the sheet slides away
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (item) {
      setShown(item);
      delete d.dataset.closing;
      if (!d.open) d.showModal();
      return;
    }
    if (!d.open) return;
    d.dataset.closing = 'true';
    const t = setTimeout(() => {
      d.close();
      delete d.dataset.closing;
    }, CLOSE_MS);
    return () => clearTimeout(t);
  }, [item]);
  const dish = item ?? shown;
  const about = dish && describe(dish, lang);
  return (
    <dialog ref={ref} className="pm-sheet" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      aria-label={dish ? names(dish.name_bn, dish.name_en, lang).primary : undefined}>
      {dish && (
        <div className="pm-sheet-body">
          {dish.image && <img className="pm-sheet-img" src={imgUrl(dish.image.full)!} alt="" width={960} height={720} />}
          <div className="pm-sheet-text">
            <div className="pm-sheet-top"><ItemName item={dish} lang={lang} className="pm-sheet-name" /><PriceTag item={dish} lang={lang} className="pm-sheet-price" /></div>
            {!dish.available && <Unavailable lang={lang} />}
            {about && <p className="pm-sheet-desc">{about}</p>}
            <button className="pm-close" onClick={onClose}>{T.close[lang]}</button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export function Footer({ menu, lang }: { menu: PublicMenu; lang: Lang }) {
  const library = menu.categories.some((c) => c.items.some((i) => isLibraryImage(i.image?.thumb)));
  return (
    <footer className="pm-footer">
      <Contact menu={menu} lang={lang} />
      <p>{T.powered[lang]}{library && <> · <a href="/photo-credits.html" target="_blank" rel="noopener">{T.credits[lang]}</a></>}</p>
    </footer>
  );
}

/** One category. Themes pass their own heading decoration through `before` / `after`. */
export function Section({ category, lang, children, className, before, after }: { category: PubCategory; lang: Lang; children: ReactNode; className?: string; before?: ReactNode; after?: ReactNode }) {
  const n = names(category.name_bn, category.name_en, lang);
  return (
    <section id={`cat-${category.id}`} className={`pm-section ${className ?? ''}`}>
      {before}
      <h2 className="pm-cat-title"><span lang={lang}>{n.primary}</span>{n.secondary && <small>{n.secondary}</small>}</h2>
      {after}
      {children}
    </section>
  );
}
