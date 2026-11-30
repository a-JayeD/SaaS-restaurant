// Public menu entry (S-PUB-01…03): no login, no supabase-js, one data request, stale-while-revalidate cache,
// lazy template chunk, language toggle, preview ribbon (?template=key). Only public data is ever returned (D-39).
import { lazy, StrictMode, Suspense, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import './experiences/public-menu/menu.css';
import { ItemSheet, T, type Lang, type PubItem, type PublicMenu, type TemplateProps } from './experiences/public-menu/shared';
import { fetchWithTimeout } from './lib/net';

const TEMPLATES: Record<string, () => Promise<{ default: ComponentType<TemplateProps> }>> = {
  classic: () => import('./experiences/public-menu/templates/classic'),
  modern_cards: () => import('./experiences/public-menu/templates/modern_cards'),
  minimal: () => import('./experiences/public-menu/templates/minimal'),
  premium_dark: () => import('./experiences/public-menu/templates/premium_dark'),
  bengali_heritage: () => import('./experiences/public-menu/templates/bengali_heritage'),
};
const lazyCache = new Map<string, ComponentType<TemplateProps>>();
function templateFor(key: string) {
  const k = TEMPLATES[key] ? key : 'modern_cards';
  if (!lazyCache.has(k)) lazyCache.set(k, lazy(TEMPLATES[k]));
  return lazyCache.get(k)!;
}

const URL_BASE = ((import.meta.env.VITE_SUPABASE_URL as string) ?? '').replace(/\/$/, '');
const KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string) ?? '';
const code = (window.location.pathname.match(/^\/(?:m|menu)\/([a-z0-9]{4,12})/i)?.[1] ?? '').toLowerCase();
const params = new URLSearchParams(window.location.search);
const previewTemplate = params.get('template');

type State = { kind: 'loading' } | { kind: 'ok'; menu: PublicMenu } | { kind: 'unavailable' } | { kind: 'error' };

async function fetchMenu(): Promise<PublicMenu | { status: 'unavailable' }> {
  // GET (PostgREST allows it for STABLE functions) so the service worker can cache it — the Cache API cannot store POSTs.
  const res = await fetchWithTimeout(`${URL_BASE}/rest/v1/rpc/get_public_menu?p_menu_code=${encodeURIComponent(code)}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  }, 15_000);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

function initialLang(menu?: PublicMenu): Lang {
  const saved = localStorage.getItem('ros-menu-lang');
  if (saved === 'bn' || saved === 'en') return saved;
  return menu?.settings.default_language === 'en' ? 'en' : 'bn';
}

function App() {
  const cacheKey = `ros-menu:${code}`;
  const [state, setState] = useState<State>(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) ?? 'null') as PublicMenu | null;
      return cached?.status === 'ok' ? { kind: 'ok', menu: cached } : { kind: 'loading' };
    } catch {
      return { kind: 'loading' };
    }
  });
  const [lang, setLangState] = useState<Lang>(() => initialLang(state.kind === 'ok' ? state.menu : undefined));
  const [open, setOpen] = useState<PubItem | null>(null);
  const setLang = (l: Lang) => {
    localStorage.setItem('ros-menu-lang', l);
    setLangState(l);
  };

  useEffect(() => {
    if (!code) {
      setState({ kind: 'unavailable' });
      return;
    }
    let cancelled = false;
    fetchMenu().then((data) => {
      if (cancelled) return;
      if (data.status !== 'ok') {
        localStorage.removeItem(cacheKey);
        setState({ kind: 'unavailable' });
        return;
      }
      const menu = data as PublicMenu;
      try {
        localStorage.setItem(cacheKey, JSON.stringify(menu));
      } catch { /* quota */ }
      setState((prev) => (prev.kind === 'ok' && prev.menu.menu_version === menu.menu_version ? prev : { kind: 'ok', menu }));
      if (!localStorage.getItem('ros-menu-lang')) setLangState(initialLang(menu));
    }).catch(() => !cancelled && setState((prev) => (prev.kind === 'ok' ? prev : { kind: 'error' })));
    return () => {
      cancelled = true;
    };
  }, [cacheKey]);

  useEffect(() => {
    document.documentElement.lang = lang;
    if (state.kind === 'ok') {
      const r = state.menu.restaurant;
      document.title = `${(lang === 'en' ? r.display_name_en || r.name : r.display_name_bn || r.display_name_en || r.name)} · Menu`;
    }
  }, [lang, state]);

  if (state.kind === 'loading') {
    return <div className="pm-state" aria-busy="true"><div className="pm-skel" /><div className="pm-skel" /><div className="pm-skel" /></div>;
  }
  if (state.kind === 'unavailable' || state.kind === 'error') {
    return (
      <main className="pm-state" role="status">
        <div style={{ fontSize: 48 }} aria-hidden>🍽</div>
        <h1 lang="bn">মেনু এখন পাওয়া যাচ্ছে না</h1>
        <p lang="en">Menu not available right now</p>
        {state.kind === 'error' && <button className="pm-close" style={{ padding: '0 20px' }} onClick={() => window.location.reload()}>আবার চেষ্টা করুন · Try again</button>}
      </main>
    );
  }
  const key = previewTemplate && TEMPLATES[previewTemplate] ? previewTemplate : state.menu.template.key;
  const Template = templateFor(key);
  return (
    <>
      {previewTemplate && <div className="pm-ribbon" role="status">{T.preview.bn} · {T.preview.en}</div>}
      <Suspense fallback={<div className="pm-state" aria-busy="true"><div className="pm-skel" /></div>}>
        <Template menu={state.menu} lang={lang} setLang={setLang} onOpen={setOpen} />
      </Suspense>
      <ItemSheet item={open} menu={state.menu} lang={lang} onClose={() => setOpen(null)} />
    </>
  );
}

createRoot(document.getElementById('menu-root')!).render(<StrictMode><App /></StrictMode>);
