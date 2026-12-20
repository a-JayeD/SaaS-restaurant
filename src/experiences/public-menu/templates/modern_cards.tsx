// Theme 1 · Food App: what delivery apps look like. Big cover, photo strip, sticky tabs, text left and photo right.
import '@fontsource-variable/baloo-da-2/wght.css';
import './modern_cards.css';
import { CategoryNav, Contact, describe, Footer, Img, imgUrl, ItemName, LangToggle, names, PriceTag, Section, T, Unavailable, useBrand, type TemplateProps } from '../shared';

export default function FoodApp({ menu, lang, setLang, onOpen }: TemplateProps) {
  const b = useBrand(menu, lang);
  return (
    <div className="fa">
      <header>
        <div className="fa-hero">
          {b.cover && <img className="fa-cover" src={b.cover} alt="" width={960} height={720} fetchPriority="high" />}
          <LangToggle lang={lang} setLang={setLang} className="fa-lang" />
        </div>
        <div className="fa-brand">
          {b.logo && <img className="fa-logo" src={b.logo} alt="" width={76} height={76} />}
          <h1>{b.title}</h1>
          {b.alt && <p className="fa-alt">{b.alt}</p>}
          {b.tagline && <p className="fa-tagline">{b.tagline}</p>}
          <Contact menu={menu} lang={lang} className="fa-contact" />
        </div>
      </header>
      {b.photos.length > 2 && (
        <section className="fa-glance" aria-label={T.glance[lang]}>
          {b.photos.slice(0, 8).map((i) => (
            <button key={i.id} onClick={() => onOpen(i)}>
              <img src={imgUrl(i.image!.thumb)!} alt="" loading="lazy" decoding="async" width={320} height={240} />
              <span>{names(i.name_bn, i.name_en, lang).primary}</span>
            </button>
          ))}
        </section>
      )}
      <CategoryNav categories={menu.categories} lang={lang} />
      <main className="pm-main">
        {menu.categories.map((c) => (
          <Section key={c.id} category={c} lang={lang}>
            <ul className="fa-list pm-reveal">
              {c.items.map((i) => (
                <li key={i.id}>
                  <button className={`fa-row ${i.available ? '' : 'fa-none'}`} onClick={() => onOpen(i)}>
                    <span className="fa-text">
                      <ItemName item={i} lang={lang} className="fa-name" />
                      {describe(i, lang) && <span className="fa-desc">{describe(i, lang)}</span>}
                      <span className="fa-foot"><PriceTag item={i} lang={lang} />{!i.available && <Unavailable lang={lang} />}</span>
                    </span>
                    {i.image && <Img image={i.image} alt="" className="fa-photo" sizes="120px" aspect="1 / 1" />}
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
