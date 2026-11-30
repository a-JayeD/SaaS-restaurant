// Template 2 · Modern Cards (default): vibrant, photo-led 2-column card grid with price pills.
import './modern_cards.css';
import { CategoryNav, describe, Footer, Header, ItemName, PriceTag, Section, Unavailable, Img, type TemplateProps } from '../shared';

export default function ModernCards(props: TemplateProps) {
  const { menu, lang, onOpen } = props;
  let n = 0;
  return (
    <div className="t-modern">
      <Header {...props} />
      <CategoryNav categories={menu.categories} lang={lang} />
      <main className="pm-main">
        {menu.categories.map((c) => (
          <Section key={c.id} category={c} lang={lang}>
            <div className="mc-grid">
              {c.items.map((i) => (
                <button key={i.id} className={`mc-card ${i.available ? '' : 'pm-off'}`} onClick={() => onOpen(i)}>
                  {i.image ? <Img image={i.image} alt="" className="mc-img" eager={n++ < 2} /> : <span className="mc-img mc-placeholder" aria-hidden>🍽</span>}
                  <span className="mc-body">
                    <ItemName item={i} lang={lang} className="mc-name" />
                    {describe(i, lang) && <span className="mc-desc">{describe(i, lang)}</span>}
                    <span className="mc-foot"><PriceTag item={i} menu={menu} lang={lang} />{!i.available && <Unavailable lang={lang} />}</span>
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
