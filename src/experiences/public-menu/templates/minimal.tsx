// Template 3 · Minimal Menu: fast, text-first, compact rows, search on top, images on tap only.
import { useMemo, useState } from 'react';
import './minimal.css';
import { CategoryNav, describe, Footer, Header, ItemName, PriceTag, Section, T, Unavailable, type TemplateProps } from '../shared';

export default function Minimal(props: TemplateProps) {
  const { menu, lang, onOpen } = props;
  const [q, setQ] = useState('');
  const cats = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return menu.categories;
    return menu.categories.map((c) => ({ ...c, items: c.items.filter((i) => `${i.name_bn ?? ''} ${i.name_en ?? ''}`.toLowerCase().includes(term)) })).filter((c) => c.items.length);
  }, [q, menu.categories]);
  return (
    <div className="t-minimal">
      <Header {...props} />
      <div className="mn-search"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={T.search[lang]} aria-label={T.search[lang]} /></div>
      <CategoryNav categories={cats} lang={lang} />
      <main className="pm-main">
        {cats.map((c) => (
          <Section key={c.id} category={c} lang={lang}>
            <ul className="mn-list">
              {c.items.map((i) => (
                <li key={i.id}>
                  <button className={`mn-row ${i.available ? '' : 'pm-off'}`} onClick={() => onOpen(i)}>
                    <span className="mn-left"><ItemName item={i} lang={lang} />{describe(i, lang) && <span className="mn-desc">{describe(i, lang)}</span>}{!i.available && <Unavailable lang={lang} />}</span>
                    <PriceTag item={i} menu={menu} lang={lang} />
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        ))}
      </main>
      <Footer lang={lang} />
    </div>
  );
}
