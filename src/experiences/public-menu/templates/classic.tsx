// Theme 2 · Classic Bistro: a printed menu card. Cream paper, double rule, centred headings, dotted leaders, oval plates.
import '@fontsource/tiro-bangla/bengali-400.css';
import '@fontsource/tiro-bangla/bengali-400-italic.css';
import '@fontsource-variable/playfair-display/wght.css';
import '@fontsource-variable/playfair-display/wght-italic.css';
import './classic.css';
import { CategoryNav, Contact, describe, Footer, Img, ItemName, LangToggle, PriceTag, Section, Unavailable, useBrand, type TemplateProps } from '../shared';

/** Engraver's flourish used above and below headings. */
function Flourish({ flip, wide }: { flip?: boolean; wide?: boolean }) {
  return (
    <svg className={`cb-flourish ${flip ? 'cb-flip' : ''}`} width={wide ? 220 : 150} height={wide ? 26 : 18} viewBox="0 0 220 26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
      <path pathLength={1} d="M110 20C96 4 78 4 70 12s4 13 9 7-3-11-15-9S32 20 4 13" />
      <path pathLength={1} d="M110 20c14-16 32-16 40-8s-4 13-9 7 3-11 15-9 32 10 60 3" />
      <path d="m110 5 4.5 5.5-4.5 5.5-4.5-5.5Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function Corner({ at }: { at: string }) {
  return (
    <svg className={`cb-corner cb-${at}`} width="58" height="58" viewBox="0 0 58 58" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <path d="M2 56V20C2 8 8 2 20 2h36" />
      <path d="M9 44V25C9 14 14 9 25 9h19" />
      <path d="M9 30c10 2 14-2 13-8s-10-6-10 0 8 6 12 2 4-9 2-15" />
      <circle cx="32" cy="32" r="2" fill="currentColor" stroke="none" />
      <path d="M22 22c4 1 7 4 8 8" />
    </svg>
  );
}

export default function ClassicBistro({ menu, lang, setLang, onOpen }: TemplateProps) {
  const b = useBrand(menu, lang);
  return (
    <div className="cb">
      <div className="cb-page">
        {['tl', 'tr', 'bl', 'br'].map((c) => <Corner key={c} at={c} />)}
        <header className="cb-head">
          <LangToggle lang={lang} setLang={setLang} className="cb-lang" />
          {b.logo && <img className="cb-logo" src={b.logo} alt="" width={92} height={92} />}
          <Flourish wide />
          <h1>{b.title}</h1>
          {b.alt && <p className="cb-alt">{b.alt}</p>}
          <Flourish wide flip />
          {b.tagline && <p className="cb-tagline">{b.tagline}</p>}
          <Contact menu={menu} lang={lang} className="cb-contact" />
        </header>
        <CategoryNav categories={menu.categories} lang={lang} />
        <main className="cb-main">
          {menu.categories.map((c) => {
            const plate = c.items.find((i) => i.image && i.available);
            return (
              <Section key={c.id} category={c} lang={lang} after={<Flourish flip />}>
                {plate && (
                  <button className="cb-plate" onClick={() => onOpen(plate)} aria-hidden tabIndex={-1}>
                    <Img image={plate.image} alt="" sizes="260px" aspect="3 / 2" />
                  </button>
                )}
                <ul className="pm-reveal">
                  {c.items.map((i) => (
                    <li key={i.id}>
                      <button className={`cb-row ${i.available ? '' : 'cb-none'}`} onClick={() => onOpen(i)}>
                        <span className="cb-line"><ItemName item={i} lang={lang} className="cb-name" /><span className="cb-dots" aria-hidden /><PriceTag item={i} lang={lang} /></span>
                        {describe(i, lang) && <span className="cb-desc">{describe(i, lang)}</span>}
                        {!i.available && <Unavailable lang={lang} />}
                      </button>
                    </li>
                  ))}
                </ul>
              </Section>
            );
          })}
        </main>
        <Footer menu={menu} lang={lang} />
      </div>
    </div>
  );
}
