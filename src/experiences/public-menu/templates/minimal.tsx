// Theme 5 · Café: a colour-blocked board. Big type, one colour per category, quick search, photos a tap away.
import { useState } from 'react';
import '@fontsource-variable/anek-bangla/wght.css';
import './minimal.css';
import { CategoryNav, Contact, describe, Footer, Icon, imgUrl, ItemName, LangToggle, PriceTag, Section, T, Unavailable, useBrand, type TemplateProps } from '../shared';

export default function Cafe({ menu, lang, setLang, onOpen }: TemplateProps) {
  const b = useBrand(menu, lang);
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const shown = needle
    ? menu.categories.map((c) => ({ ...c, items: c.items.filter((i) => `${i.name_bn ?? ''} ${i.name_en ?? ''}`.toLowerCase().includes(needle)) })).filter((c) => c.items.length)
    : menu.categories;
  return (
    <div className="cf">
      <header className="cf-head">
        <div className="cf-top">
          {b.logo ? <img className="cf-logo" src={b.logo} alt="" width={52} height={52} /> : <span />}
          <LangToggle lang={lang} setLang={setLang} className="cf-lang" />
        </div>
        <h1>{b.title}</h1>
        {b.alt && <p className="cf-alt">{b.alt}</p>}
        {b.tagline && <p className="cf-tagline">{b.tagline}</p>}
        <Contact menu={menu} lang={lang} className="cf-contact" />
        <label className="cf-search"><Icon name="search" size={22} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={T.search[lang]} aria-label={T.search[lang]} />
        </label>
      </header>
      {!needle && <CategoryNav categories={menu.categories} lang={lang} />}
      <main className="cf-main">
        {shown.map((c) => {
          const photos = c.items.filter((i) => i.image).slice(0, 3);
          return (
            <Section key={c.id} category={c} lang={lang} className={`cf-block cf-${menu.categories.findIndex((x) => x.id === c.id) % 6}`}
              after={photos.length > 0 && <span className="cf-pics" aria-hidden>{photos.map((i) => <img key={i.id} src={imgUrl(i.image!.thumb)!} alt="" loading="lazy" decoding="async" width={64} height={64} />)}</span>}>
              <ul className="pm-reveal">
                {c.items.map((i) => (
                  <li key={i.id}>
                    <button className={`cf-row ${i.available ? '' : 'cf-none'}`} onClick={() => onOpen(i)}>
                      <span className="cf-line"><ItemName item={i} lang={lang} className="cf-name" /><PriceTag item={i} lang={lang} /></span>
                      {describe(i, lang) && <span className="cf-desc">{describe(i, lang)}</span>}
                      {!i.available && <Unavailable lang={lang} />}
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          );
        })}
        {shown.length === 0 && <p className="cf-empty">{T.none[lang]}</p>}
      </main>
      <Footer menu={menu} lang={lang} />
    </div>
  );
}
