// Template 1 · Classic Restaurant: printed-menu feel, centred titles with ornament rules, dotted leaders.
import '@fontsource/noto-serif-bengali/bengali-500.css';
import '@fontsource-variable/playfair-display/wght.css';
import './classic.css';
import { CategoryNav, describe, Footer, Header, ItemName, PriceTag, Section, Unavailable, Img, type TemplateProps } from '../shared';

export default function Classic(props: TemplateProps) {
  const { menu, lang, onOpen } = props;
  return (
    <div className="t-classic">
      <Header {...props} />
      <CategoryNav categories={menu.categories} lang={lang} />
      <main className="pm-main">
        {menu.categories.map((c) => (
          <Section key={c.id} category={c} lang={lang}>
            <ul className="cl-list">
              {c.items.map((i) => (
                <li key={i.id} className={i.available ? '' : 'pm-off'}>
                  <button className="cl-row" onClick={() => onOpen(i)}>
                    {i.image && <Img image={i.image} alt="" className="cl-thumb" sizes="56px" aspect="1 / 1" />}
                    <span className="cl-body">
                      <span className="cl-line"><ItemName item={i} lang={lang} className="cl-name" /><span className="cl-dots" aria-hidden /><PriceTag item={i} menu={menu} lang={lang} /></span>
                      {describe(i, lang) && <span className="cl-desc">{describe(i, lang)}</span>}
                      {!i.available && <Unavailable lang={lang} />}
                    </span>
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
