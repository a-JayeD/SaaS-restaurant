// Template 4 · Premium Dark: evening dining, full-bleed cover hero, gold hairlines, generous spacing.
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/noto-serif-bengali/bengali-500.css';
import './premium_dark.css';
import { CategoryNav, describe, Footer, Header, ItemName, PriceTag, Section, Unavailable, Img, type TemplateProps } from '../shared';

export default function PremiumDark(props: TemplateProps) {
  const { menu, lang, onOpen } = props;
  return (
    <div className="t-premium">
      <Header {...props} variant="hero" />
      <CategoryNav categories={menu.categories} lang={lang} />
      <main className="pm-main">
        {menu.categories.map((c) => (
          <Section key={c.id} category={c} lang={lang}>
            <ul className="pd-list">
              {c.items.map((i) => (
                <li key={i.id}>
                  <button className={`pd-row ${i.available ? '' : 'pm-off'}`} onClick={() => onOpen(i)}>
                    {i.image && <Img image={i.image} alt="" className="pd-thumb" sizes="64px" aspect="1 / 1" />}
                    <span className="pd-body"><ItemName item={i} lang={lang} className="pd-name" />{describe(i, lang) && <span className="pd-desc">{describe(i, lang)}</span>}{!i.available && <Unavailable lang={lang} />}</span>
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
