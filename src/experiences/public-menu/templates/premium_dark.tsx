// Theme 4 · Black & Gold: art-deco fine dining. Sunburst frame, spaced capitals, arched photographs.
import '@fontsource/marcellus/latin-400.css';
import '@fontsource/tiro-bangla/bengali-400.css';
import '@fontsource/tiro-bangla/latin-400.css';
import './premium_dark.css';
import { CategoryNav, Contact, describe, Footer, Img, ItemName, LangToggle, PriceTag, Section, Unavailable, useBrand, type TemplateProps } from '../shared';

const RAYS = Array.from({ length: 25 }, (_, i) => Math.PI * (i / 24));

/** Half sunburst with stepped arcs. */
function Sunburst() {
  return (
    <svg className="bg-sun" viewBox="-200 -200 400 204" width="400" height="204" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
      {RAYS.map((a, i) => {
        const long = i % 2 === 0 ? 196 : 158;
        return <path key={i} pathLength={1} d={`M${(-Math.cos(a) * 62).toFixed(1)} ${(-Math.sin(a) * 62).toFixed(1)}L${(-Math.cos(a) * long).toFixed(1)} ${(-Math.sin(a) * long).toFixed(1)}`} />;
      })}
      <path d="M-62 0a62 62 0 0 1 124 0M-54 0a54 54 0 0 1 108 0M-30 0a30 30 0 0 1 60 0" />
    </svg>
  );
}

const Rule = () => <span className="bg-rule" aria-hidden><i /></span>;

export default function BlackGold({ menu, lang, setLang, onOpen }: TemplateProps) {
  const b = useBrand(menu, lang);
  return (
    <div className="bg">
      <header className="bg-head">
        {[0, 1, 2, 3].map((i) => <svg key={i} className="bg-corner" width="24" height="24" fill="none" stroke="currentColor" aria-hidden><path d="M18.5 0v18.5H0M23.5 4.5v19h-19" /></svg>)}
        {b.cover && <img className="bg-cover" src={b.cover} alt="" width={960} height={720} fetchPriority="high" />}
        <LangToggle lang={lang} setLang={setLang} className="bg-lang" />
        <Sunburst />
        {b.logo && <img className="bg-logo" src={b.logo} alt="" width={76} height={76} />}
        <h1>{b.title}</h1>
        {b.alt && <p className="bg-alt" lang={lang === 'en' ? 'bn' : 'en'}>{b.alt}</p>}
        <Rule />
        {b.tagline && <p className="bg-tagline">{b.tagline}</p>}
        <Contact menu={menu} lang={lang} className="bg-contact" />
      </header>
      <CategoryNav categories={menu.categories} lang={lang} />
      <main className="pm-main">
        {menu.categories.map((c) => {
          const star = c.items.find((i) => i.image && i.available);
          return (
            <Section key={c.id} category={c} lang={lang} after={<Rule />}>
              <ul className="pm-reveal">
                {[...(star ? [star] : []), ...c.items.filter((i) => i !== star)].map((i) => (
                  <li key={i.id}>
                    <button className={`${i === star ? 'bg-star' : 'bg-row'} ${i.available ? '' : 'bg-none'}`} onClick={() => onOpen(i)}>
                      {i.image && <span className="bg-arch"><Img image={i.image} alt="" sizes={i === star ? '300px' : '90px'} aspect="4 / 5" /></span>}
                      <span className="bg-text">
                        <ItemName item={i} lang={lang} className="bg-name" />
                        {describe(i, lang) && <span className="bg-desc">{describe(i, lang)}</span>}
                        {!i.available && <Unavailable lang={lang} />}
                      </span>
                      <PriceTag item={i} lang={lang} />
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
  );
}
