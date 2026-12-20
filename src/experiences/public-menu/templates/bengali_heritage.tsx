// Theme 3 · Nokshi Bangla: rickshaw-panel header over a nakshi kantha cloth. Painted flowers, running stitch, ribbon headings.
import '@fontsource/galada/bengali-400.css';
import '@fontsource/galada/latin-400.css';
import '@fontsource-variable/anek-bangla/wght.css';
import './bengali_heritage.css';
import { CategoryNav, Contact, describe, Footer, Img, ItemName, LangToggle, PriceTag, Section, Unavailable, useBrand, type TemplateProps } from '../shared';

const turn = (n: number) => Array.from({ length: n }, (_, i) => (360 / n) * i);

/** Rickshaw-art flower: rings of outlined petals, biggest at the back. */
function Flower({ className, size = 100 }: { className?: string; size?: number }) {
  return (
    <svg className={className} width={size} height={size} viewBox="-60 -60 120 120" aria-hidden>
      <g stroke="#2a0a12" strokeWidth="1.2">
        {turn(12).map((a) => <path key={a} d="M0 0C-13-24-11-46 0-57 11-46 13-24 0 0Z" fill="#f7a81b" transform={`rotate(${a})`} />)}
        {turn(12).map((a) => <path key={a} d="M0 0C-8-18-7-34 0-44 7-34 8-18 0 0Z" fill="#fff3d6" transform={`rotate(${a})`} />)}
        {turn(10).map((a) => <path key={a} d="M0 0C-11-15-9-28 0-35 9-28 11-15 0 0Z" fill="#e0245e" transform={`rotate(${a + 18})`} />)}
        {turn(8).map((a) => <path key={a} d="M0 0C-8-9-7-18 0-23 7-18 8-9 0 0Z" fill="#1f9d5b" transform={`rotate(${a})`} />)}
        <circle r="9" fill="#ffd23f" /><circle r="3.6" fill="#c8102e" />
      </g>
    </svg>
  );
}

/** Open lotus with leaves, the centrepiece under the name. */
function Lotus() {
  return (
    <svg className="nb-lotus" width="260" height="104" viewBox="-130 -92 260 104" aria-hidden>
      <g stroke="#2a0a12" strokeWidth="1.4" strokeLinejoin="round">
        {[1, -1].map((s) => (
          <g key={s} transform={`scale(${s} 1)`}>
            <path d="M20 4C50-30 92-34 126-10 96 10 54 14 20 4Z" fill="#128a4c" />
            <path d="M28 3C58-12 90-16 118-9" fill="none" stroke="#ffd23f" />
            <path d="M10 6C30-4 62 0 84 10 58 16 30 16 10 6Z" fill="#1fb866" />
          </g>
        ))}
        {[-74, 74, -52, 52].map((a) => <path key={a} d="M0 4C-18-22-15-58 0-78 15-58 18-22 0 4Z" fill="#ff7aa8" transform={`rotate(${a})`} />)}
        {[-30, 30].map((a) => <path key={a} d="M0 4C-18-24-15-62 0-84 15-62 18-24 0 4Z" fill="#f4407f" transform={`rotate(${a})`} />)}
        {[-62, 62, -14, 14].map((a) => <path key={a} d="M0 4C-12-18-10-44 0-62 10-44 12-18 0 4Z" fill="#ffd1e0" transform={`rotate(${a})`} />)}
        <path d="M0 4C-17-24-15-64 0-88 15-64 17-24 0 4Z" fill="#fff3d6" />
        <path d="M0 4C-9-16-8-40 0-56 8-40 9-16 0 4Z" fill="#f7a81b" />
      </g>
    </svg>
  );
}

export default function NokshiBangla({ menu, lang, setLang, onOpen }: TemplateProps) {
  const b = useBrand(menu, lang);
  return (
    <div className="nb">
      <header className="nb-head">
        <div className="nb-rays" aria-hidden />
        <Flower className="nb-f nb-f1" size={190} />
        <Flower className="nb-f nb-f2" size={190} />
        <LangToggle lang={lang} setLang={setLang} className="nb-lang" />
        {b.logo && <img className="nb-logo" src={b.logo} alt="" width={84} height={84} />}
        <h1>{b.title}</h1>
        {b.alt && <p className="nb-alt">{b.alt}</p>}
        {b.tagline && <p className="nb-tagline">{b.tagline}</p>}
        <Lotus />
      </header>
      <div className="nb-scallop" aria-hidden />
      <Contact menu={menu} lang={lang} className="nb-contact" />
      <CategoryNav categories={menu.categories} lang={lang} />
      <main className="pm-main">
        {menu.categories.map((c) => (
          <Section key={c.id} category={c} lang={lang} className="nb-cloth">
            <ul className="pm-reveal">
              {c.items.map((i) => (
                <li key={i.id}>
                  <button className={`nb-row ${i.available ? '' : 'nb-none'}`} onClick={() => onOpen(i)}>
                    {i.image ? <span className="nb-plate"><Img image={i.image} alt="" sizes="120px" aspect="1 / 1" /></span> : <span className="nb-bud"><Flower size={44} /></span>}
                    <span className="nb-text">
                      <ItemName item={i} lang={lang} className="nb-name" />
                      {describe(i, lang) && <span className="nb-desc">{describe(i, lang)}</span>}
                      <span className="nb-foot"><PriceTag item={i} lang={lang} />{!i.available && <Unavailable lang={lang} />}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        ))}
      </main>
      <Footer menu={menu} lang={lang} />
    </div>
  );
}
