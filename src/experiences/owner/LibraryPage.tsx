// S-OWN-31: food library. Pick a common dish, type the price, done. Every detail can be changed before or after adding.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CaretDown, Check, MagnifyingGlass, PencilSimpleLine, Plus, X } from '@phosphor-icons/react';
import { useNav } from '@/lib/nav';
import { DataName, L, useI18n } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { useMenu } from '@/modules/api';
import { supabase } from '@/lib/supabase';
import { haptic } from '@/lib/device';
import { libraryImagePath } from '@/lib/image-url';
import { publicImageUrl } from '@/lib/storage';
import { parseAmount } from '@/lib/money';
import { Button, Chip, cx, EmptyState, Field, Money, MoneyInput, Page, SelectInput, Sheet, TextArea, TextInput, TopBar } from '@/components/ui';
import { FOOD_LIBRARY, LIBRARY_CATEGORIES, type LibraryCategory, type LibraryFood } from '@/data/food-library';
import type { MenuCategory, MenuItem } from '@/types/domain';
import { nextOrder, useMenuMutations } from './MenuPages';

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[\s&/,·-]+|and|ও/g, '');
const photo = (f: LibraryFood, w: 960 | 320) => publicImageUrl(libraryImagePath(f.slug, w))!;

/** The owner's menu item made from this library food, if there is one. */
function findAdded(f: LibraryFood, items: MenuItem[]): MenuItem | undefined {
  return items.find((i) => i.image_path === libraryImagePath(f.slug, 960) || (norm(i.name_en) && norm(i.name_en) === norm(f.en)) || (norm(i.name_bn) && norm(i.name_bn) === norm(f.bn)));
}
/** Best matching category of the owner for a library group: same name first, else where they put similar food before. */
function findCategory(group: LibraryCategory, cats: MenuCategory[], items: MenuItem[]): string | null {
  const named = cats.find((c) => norm(c.name_bn) === norm(group.bn) || norm(c.name_en) === norm(group.en));
  if (named) return named.id;
  const paths = new Set(FOOD_LIBRARY.filter((f) => f.category === group.key).map((f) => libraryImagePath(f.slug, 960)));
  return items.find((i) => i.image_path && paths.has(i.image_path) && cats.some((c) => c.id === i.category_id))?.category_id ?? null;
}

const NEW = 'new';

function AddSheet({ food, onClose, preferred }: { food: LibraryFood; onClose: () => void; preferred: string | null }) {
  const r = useRestaurant();
  const { pick } = useI18n();
  const { data } = useMenu(r.id);
  const { run, busy } = useMenuMutations();
  const group = LIBRARY_CATEGORIES.find((c) => c.key === food.category)!;
  const cats = data?.categories ?? [];
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState(() => (preferred && cats.some((c) => c.id === preferred) ? preferred : findCategory(group, cats, data?.items ?? []) ?? NEW));
  const [more, setMore] = useState(false);
  const [f, setF] = useState({ name_bn: food.bn, name_en: food.en, description_bn: food.about_bn, description_en: food.about_en });
  const [touched, setTouched] = useState(false);
  const amount = parseAmount(price);
  const priceOk = amount !== null && amount > 0 && amount < 1_000_000;
  const nameOk = !!(f.name_bn.trim() || f.name_en.trim());

  const add = async () => {
    setTouched(true);
    if (!priceOk || !nameOk || busy) return;
    const ok = await run(async () => {
      let categoryId = category;
      if (category === NEW) {
        const made = await supabase.from('menu_categories').insert({ restaurant_id: r.id, name_bn: group.bn, name_en: group.en, sort_order: nextOrder(cats) }).select('id').single();
        if (made.error) return made;
        categoryId = made.data.id as string;
        setCategory(categoryId);   // a retry after a failed item insert must not create the category twice
      }
      return supabase.from('menu_items').insert({
        restaurant_id: r.id, category_id: categoryId, price: amount, is_available: true, sort_order: nextOrder(data?.items),
        name_bn: f.name_bn.trim() || null, name_en: f.name_en.trim() || null, description_bn: f.description_bn.trim() || null, description_en: f.description_en.trim() || null,
        image_path: libraryImagePath(food.slug, 960), image_thumb_path: libraryImagePath(food.slug, 320),
      });
    }, 'library_added');
    if (ok) {
      haptic.ready();
      onClose();
    }
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <div className="mb-4 flex items-center gap-4">
        <img src={photo(food, 320)} alt="" width={104} height={78} className="img-in h-[78px] w-[104px] shrink-0 rounded-[20px] object-cover" />
        <DataName bn={f.name_bn} en={f.name_en} className="min-w-0 text-[21px] font-bold" />
      </div>
      <Field label="price" error={touched && !priceOk ? 'price_invalid' : null}>
        <MoneyInput value={price} onChange={setPrice} invalid={touched && !priceOk} autoFocus />
      </Field>
      <Button type="submit" size="lg" block icon={Plus} label="add_to_menu" loading={busy} />
      <div className="mt-5">
        <Field label="category">
          <SelectInput value={category} onChange={(e) => setCategory(e.target.value)}>
            {cats.map((c) => <option key={c.id} value={c.id}>{pick(c.name_bn, c.name_en).primary}</option>)}
            {(category === NEW || !findCategory(group, cats, [])) && <option value={NEW}>+ {pick(group.bn, group.en).primary}</option>}
          </SelectInput>
        </Field>
      </div>
      {!more ? <Button type="button" variant="ghost" block className="justify-center" icon={CaretDown} label="edit_details" onClick={() => setMore(true)} /> : (
        <div className="rise">
          <Field label="item_name_bn" error={touched && !nameOk ? 'name_required_one' : null}><TextInput lang="bn" value={f.name_bn} maxLength={80} onChange={(e) => setF({ ...f, name_bn: e.target.value })} /></Field>
          <Field label="item_name_en"><TextInput lang="en" value={f.name_en} maxLength={80} onChange={(e) => setF({ ...f, name_en: e.target.value })} /></Field>
          <Field label="description_bn"><TextArea lang="bn" value={f.description_bn} maxLength={500} onChange={(e) => setF({ ...f, description_bn: e.target.value })} /></Field>
          <Field label="description_en"><TextArea lang="en" value={f.description_en} maxLength={500} onChange={(e) => setF({ ...f, description_en: e.target.value })} /></Field>
        </div>
      )}
    </form>
  );
}

export function LibraryPage() {
  const r = useRestaurant();
  const [params] = useSearchParams();
  const preferred = params.get('category');
  const navigate = useNav();
  const { pick, s } = useI18n();
  const { data } = useMenu(r.id);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const [food, setFood] = useState<LibraryFood | null>(null);
  const items = useMemo(() => data?.items ?? [], [data]);
  const shown = useMemo(() => {
    const n = norm(q);
    return FOOD_LIBRARY.filter((f) => (!group || f.category === group) && (!n || norm(f.bn).includes(n) || norm(f.en).includes(n)));
  }, [q, group]);
  const back = preferred ? `/owner/menu/categories/${preferred}` : '/owner/menu';
  return (
    <>
      <TopBar back={back} title="library_title" />
      <div className="sticky top-[calc(64px+var(--safe-top))] z-20 border-b border-line bg-base/95 pb-2.5 pt-3">
        <div className="mx-auto max-w-6xl px-4">
          <label className="input flex items-center gap-2 p-0 pl-4">
            <MagnifyingGlass size={22} weight="bold" className="shrink-0 text-ink-3" aria-hidden />
            <input className="min-h-12 min-w-0 flex-1 bg-transparent outline-none" value={q} onChange={(e) => setQ(e.target.value)} placeholder={s('menu_search')} aria-label={s('menu_search')} />
            {q && <button type="button" className="btn btn-icon pop" aria-label={s('remove')} onClick={() => setQ('')}><X size={19} weight="bold" aria-hidden /></button>}
          </label>
        </div>
        <div className="no-scrollbar mx-auto mt-2.5 flex max-w-6xl gap-2 overflow-x-auto px-4">
          <Chip selected={!group} onClick={() => setGroup(null)}><L k="all" inline /></Chip>
          {LIBRARY_CATEGORIES.map((c) => <Chip key={c.key} selected={group === c.key} onClick={() => setGroup(group === c.key ? null : c.key)}>{pick(c.bn, c.en).primary}</Chip>)}
        </div>
      </div>
      <Page wide>
        <p className="mb-3 text-ink-2"><L k="library_hint" /></p>
        {!shown.length ? <EmptyState icon={MagnifyingGlass} title="library_none" hint="library_none_hint" action={<Button size="lg" icon={PencilSimpleLine} label="add_own_item" onClick={() => navigate(`/owner/menu/items/new${preferred ? `?category=${preferred}` : ''}`)} />} /> : (
          <ul key={group ?? 'all'} className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {shown.map((f) => {
              const added = findAdded(f, items);
              return (
                <li key={f.slug} style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 220px' }}>
                  <button className="frost press group flex h-full w-full flex-col overflow-hidden text-left" aria-label={`${pick(f.bn, f.en).primary}${added ? `, ${s('library_in_menu')}` : ''}`}
                    onClick={() => { haptic.tap(); if (added) navigate(`/owner/menu/items/${added.id}`); else setFood(f); }}>
                    <span className="relative block w-full overflow-hidden bg-food-tint" style={{ aspectRatio: '4 / 3' }}>
                      <img src={photo(f, 320)} alt="" width={320} height={240} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      <span className={cx('absolute bottom-2 right-2 flex h-11 w-11 items-center justify-center rounded-2xl shadow-[var(--shadow-e2)]', added ? 'pop bg-brand text-white' : 'bg-white text-brand')}>
                        {added ? <Check size={22} weight="bold" aria-hidden /> : <Plus size={22} weight="bold" aria-hidden />}
                      </span>
                    </span>
                    <span className="flex flex-1 flex-col justify-between gap-1 p-3">
                      <DataName bn={f.bn} en={f.en} className="font-bold" />
                      {added && <span className="text-[14px] font-semibold text-brand"><L k="library_in_menu" inline /> · <Money value={added.price} /></span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-6 flex flex-col items-center gap-1 text-center">
          <Button variant="soft" size="lg" icon={PencilSimpleLine} label="add_own_item" onClick={() => navigate(`/owner/menu/items/new${preferred ? `?category=${preferred}` : ''}`)} />
          <a href="/photo-credits.html" target="_blank" rel="noopener" className="inline-flex min-h-12 items-center text-[14px] text-ink-2 underline"><L k="photo_credits" inline /></a>
        </div>
      </Page>
      <Sheet open={!!food} onClose={() => setFood(null)}>
        {food && <AddSheet key={food.slug} food={food} onClose={() => setFood(null)} preferred={preferred} />}
      </Sheet>
    </>
  );
}
