// Public menu building blocks shared by all five templates (UI_UX §9). Plain React, no supabase-js, no router.
import { useEffect, useRef, useState, type ReactNode } from 'react';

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
export const imgUrl = (path: string | null | undefined) =>
  path ? `${SUPABASE_URL}/storage/v1/object/public/menu-images/${path.split('/').map(encodeURIComponent).join('/')}` : null;

const BN = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const fmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
export function price(v: number, lang: Lang, style: 'latin' | 'bangla') {
  const s = `৳ ${fmt.format(Number(v))}`;
  return lang === 'bn' && style === 'bangla' ? s.replace(/[0-9]/g, (d) => BN[Number(d)]) : s;
}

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

export function Header({ menu, lang, setLang, variant }: TemplateProps & { variant?: 'hero' | 'plain' }) {
  const r = menu.restaurant;
  const title = names(r.display_name_bn, r.display_name_en || r.name, lang);
  const tagline = lang === 'en' ? r.tagline_en || r.tagline_bn : r.tagline_bn || r.tagline_en;
  const cover = imgUrl(r.cover_path);
  const logo = imgUrl(r.logo_path);
  return (
    <header className={`pm-header ${variant === 'hero' ? 'pm-hero' : ''}`} style={variant === 'hero' && cover ? { backgroundImage: `url(${cover})` } : undefined}>
      {variant !== 'hero' && cover && <img className="pm-cover" src={cover} alt="" width={1280} height={720} decoding="async" />}
      <div className="pm-header-inner">
        <div className="pm-brand">
          {logo && <img className="pm-logo" src={logo} alt="" width={64} height={64} />}
          <div>
            <h1 className="pm-title" lang={lang}>{title.primary}</h1>
            {title.secondary && <p className="pm-subtitle">{title.secondary}</p>}
            {tagline && <p className="pm-tagline">{tagline}</p>}
          </div>
        </div>
        <LangToggle lang={lang} setLang={setLang} />
      </div>
      <div className="pm-contact">
        <a href={`https://maps.google.com/?q=${encodeURIComponent(r.address)}`} target="_blank" rel="noopener noreferrer">📍 {r.address}</a>
        <a href={`tel:${r.contact_phone}`}>☎ {r.contact_phone} · {T.call[lang]}</a>
      </div>
    </header>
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
    navRef.current?.querySelector(`[data-id="${active}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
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

export function PriceTag({ item, menu, lang, className }: { item: PubItem; menu: PublicMenu; lang: Lang; className?: string }) {
  return <span className={`pm-price ${className ?? ''}`} aria-label={`${T.price[lang]} ${item.price} ${T.taka[lang]}`}>{price(item.price, lang, menu.settings.numeral_style)}</span>;
}

export function Unavailable({ lang }: { lang: Lang }) {
  return <span className="pm-unavail">{T.unavailable[lang]}</span>;
}

export function ItemSheet({ item, menu, lang, onClose }: { item: PubItem | null; menu: PublicMenu; lang: Lang; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (item && !d.open) d.showModal();
    if (!item && d.open) d.close();
  }, [item]);
  return (
    <dialog ref={ref} className="pm-sheet" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      aria-label={item ? names(item.name_bn, item.name_en, lang).primary : undefined}>
      {item && (
        <div className="pm-sheet-body">
          {item.image && <img className="pm-sheet-img" src={imgUrl(item.image.full)!} alt="" width={960} height={720} />}
          <div className="pm-sheet-text">
            <ItemName item={item} lang={lang} className="pm-sheet-name" />
            <PriceTag item={item} menu={menu} lang={lang} className="pm-sheet-price" />
            {!item.available && <Unavailable lang={lang} />}
            {describe(item, lang) && <p className="pm-sheet-desc">{describe(item, lang)}</p>}
            <button className="pm-close" onClick={onClose}>{T.close[lang]}</button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export function Footer({ lang }: { lang: Lang }) {
  return <footer className="pm-footer">{T.powered[lang]}</footer>;
}

export function Section({ category, lang, children, className }: { category: PubCategory; lang: Lang; children: ReactNode; className?: string }) {
  const n = names(category.name_bn, category.name_en, lang);
  return (
    <section id={`cat-${category.id}`} className={`pm-section ${className ?? ''}`}>
      <h2 className="pm-cat-title"><span lang={lang}>{n.primary}</span>{n.secondary && <small>{n.secondary}</small>}</h2>
      {children}
    </section>
  );
}
