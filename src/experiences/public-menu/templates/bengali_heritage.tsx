// Template 5 · Bengali Heritage: warm cream/terracotta/green palette, nakshi-kantha running-stitch borders, alpona motif.
import '@fontsource/noto-serif-bengali/bengali-600.css';
import './bengali_heritage.css';
import { CategoryNav, describe, Footer, Header, ItemName, PriceTag, Section, Unavailable, Img, type TemplateProps } from '../shared';

const PETALS = [0, 45, 90, 135, 180, 225, 270, 315];

function Alpona() {
  return (
    <svg className="bh-alpona" viewBox="0 0 120 120" aria-hidden>
      <g fill="none" stroke="#B5502F" strokeWidth="2">
        <circle cx="60" cy="60" r="10" />
        <circle cx="60" cy="60" r="22" strokeDasharray="4 5" />
        {PETALS.map((deg) => (
          <path key={deg} transform={'rotate(' + deg + ' 60 60)'} d="M60 38 C 66 26, 66 16, 60 8 C 54 16, 54 26, 60 38 Z" fill="#D9A21B" fillOpacity=".35" />
        ))}
        <circle cx="60" cy="60" r="44" strokeDasharray="2 6" stroke="#1F5135" />
      </g>
    </svg>
  );
}

export default function BengaliHeritage(props: TemplateProps) {
  const { menu, lang, onOpen } = props;
  return (
    <div className="t-heritage">
      <div className="bh-head"><Alpona /><Header {...props} /></div>
      <CategoryNav categories={menu.categories} lang={lang} />
      <main className="pm-main">
        {menu.categories.map((c) => (
          <Section key={c.id} category={c} lang={lang} className="bh-section">
            <div className="bh-grid">
              {c.items.map((i) => (
                <button key={i.id} className={`bh-card ${i.available ? '' : 'pm-off'}`} onClick={() => onOpen(i)}>
                  {i.image && <Img image={i.image} alt="" className="bh-img" />}
                  <span className="bh-body">
                    <ItemName item={i} lang={lang} className="bh-name" />
                    {describe(i, lang) && <span className="bh-desc">{describe(i, lang)}</span>}
                    <span className="bh-foot"><PriceTag item={i} menu={menu} lang={lang} />{!i.available && <Unavailable lang={lang} />}</span>
                  </span>
                </button>
              ))}
            </div>
          </Section>
        ))}
      </main>
      <Footer lang={lang} />
    </div>
  );
}
