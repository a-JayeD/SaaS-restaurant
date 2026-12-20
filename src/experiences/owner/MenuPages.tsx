// S-OWN-15…21: menu categories & items (bilingual, images, availability, order, archive), templates with live preview, QR.
import { useNav } from '@/lib/nav';
import { useListMotion } from '@/lib/motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Archive, ArrowCounterClockwise, ArrowsDownUp, ArrowSquareOut, Camera, CaretRight, Check, CheckCircle, CopySimple, DownloadSimple, Eye, EyeSlash, ForkKnife,
  LinkSimple, PaintBrushBroad, PencilSimple, PencilSimpleLine, Plus, Printer, QrCode, ShareNetwork, Trash,
} from '@phosphor-icons/react';
import { DataName, L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useRestaurant } from '@/app/session';
import { qk, useMenu, useRestaurantRow, useSettings } from '@/modules/api';
import { supabase } from '@/lib/supabase';
import { toAppError } from '@/lib/errors';
import { prepareMenuImage } from '@/lib/images';
import { publicImageUrl, removePublic, uploadPublic } from '@/lib/storage';
import { parseAmount } from '@/lib/money';
import { publicMenuUrl } from '@/lib/env';
import { defaultQrStyle, downloadBlob, qrCardPng, qrDataUrl, type QrStyle } from '@/lib/qr';
import {
  BottomActionBar, Button, Card, ConfirmDialog, cx, EmptyState, ErrorState, Field, IconButton, ListRow, LoadingList, Money, MoneyInput, MoveButtons, Page,
  QuickTile, SectionTitle, SelectInput, Sheet, Spinner, Switch, SwitchButton, TextArea, TextInput, TopBar,
} from '@/components/ui';
import { toast } from '@/components/toast';
import type { MenuCategory, MenuItem } from '@/types/domain';

export function useMenuMutations() {
  const r = useRestaurant();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => PromiseLike<{ error: unknown }>, successKey: MessageKey | null = 'saved') => {
    setBusy(true);
    try {
      const { error } = await fn();
      if (error) throw toAppError(error);
      if (successKey) toast.success(successKey);
      void qc.invalidateQueries({ queryKey: qk.menu(r.id) });
      return true;
    } catch (e) {
      toast.error(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function CategorySheet({ open, onClose, category }: { open: boolean; onClose: () => void; category: MenuCategory | null }) {
  const r = useRestaurant();
  const menu = useMenu(r.id);
  const { run, busy } = useMenuMutations();
  const [bn, setBn] = useState('');
  const [en, setEn] = useState('');
  useEffect(() => {
    if (open) {
      setBn(category?.name_bn ?? '');
      setEn(category?.name_en ?? '');
    }
  }, [open, category]);
  const valid = !!(bn.trim() || en.trim());
  const save = async () => {
    const payload = { name_bn: bn.trim() || null, name_en: en.trim() || null };
    const ok = category
      ? await run(() => supabase.from('menu_categories').update(payload).eq('id', category.id))
      : await run(() => supabase.from('menu_categories').insert({ ...payload, restaurant_id: r.id, sort_order: nextOrder(menu.data?.categories) }));
    if (ok) onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title={category ? 'edit' : 'add_category'}>
      <Field label="category_name_bn"><TextInput value={bn} maxLength={60} lang="bn" onChange={(e) => setBn(e.target.value)} /></Field>
      <Field label="category_name_en"><TextInput value={en} maxLength={60} lang="en" onChange={(e) => setEn(e.target.value)} /></Field>
      {!valid && <p className="mb-3 text-[14px] text-ink-2"><L k="name_required_one" inline /></p>}
      <Button size="lg" block label="save" loading={busy} disabled={!valid} onClick={() => void save()} />
    </Sheet>
  );
}

/** New rows go to the end of their list. */
export const nextOrder = (rows: Array<{ sort_order: number }> | undefined) => Math.max(0, ...(rows ?? []).map((x) => x.sort_order)) + 1;

async function swapOrder<T extends { id: string; sort_order: number }>(table: 'menu_categories' | 'menu_items', a: T, b: T) {
  const aOrder = a.sort_order === b.sort_order ? b.sort_order - 1 : b.sort_order;
  const r1 = await supabase.from(table).update({ sort_order: aOrder }).eq('id', a.id);
  if (r1.error) return r1;
  return supabase.from(table).update({ sort_order: a.sort_order }).eq('id', b.id);
}

function Thumb({ path, size = 60 }: { path: string | null | undefined; size?: number }) {
  return path ? <img src={publicImageUrl(path)!} alt="" loading="lazy" width={size} height={size} className="img-in shrink-0 rounded-2xl object-cover" style={{ width: size, height: size }} />
    : <span className="flex shrink-0 items-center justify-center rounded-2xl bg-food-tint text-food" style={{ width: size, height: size }}><ForkKnife size={size * 0.42} weight="duotone" aria-hidden /></span>;
}

export function MenuPage() {
  const r = useRestaurant();
  const navigate = useNav();
  const { pick } = useI18n();
  const { data, isLoading, error, refetch } = useMenu(r.id);
  const { run, busy } = useMenuMutations();
  const [sheet, setSheet] = useState(false);
  const [arrange, setArrange] = useState(false);
  const listRef = useListMotion<HTMLDivElement>();
  const cats = data?.categories ?? [];
  const itemsOf = (id: string) => (data?.items ?? []).filter((i) => i.category_id === id);
  return (
    <>
      <TopBar title="menu_title" />
      <Page className="stagger">
        <button onClick={() => navigate('/owner/menu/library')} className="hero press flex w-full items-center gap-4 p-4 text-left">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[22px] bg-lime text-brand-deep"><Plus size={32} weight="bold" aria-hidden /></span>
          <span className="min-w-0 flex-1"><span className="block text-[21px] font-bold leading-tight"><L k="qa_add_food" inline /></span><span className="mt-1 block text-[15px] leading-snug text-white/85"><L k="library_hint" /></span></span>
          <CaretRight size={22} weight="bold" aria-hidden />
        </button>
        <div className="mt-3 grid grid-cols-4 gap-2.5">
          <QuickTile icon={PaintBrushBroad} tone="due" label="menu_design" onClick={() => navigate('/owner/menu/templates')} />
          <QuickTile icon={Eye} tone="info" label="preview_public_menu" onClick={() => r.menu_code && window.open(publicMenuUrl(r.menu_code), '_blank', 'noopener')} />
          <QuickTile icon={QrCode} tone="brand" label="nav_qr" onClick={() => navigate('/owner/qr')} />
          <QuickTile icon={Archive} tone="mute" label="archived_items" onClick={() => navigate('/owner/menu/archived')} />
        </div>
        <SectionTitle k="categories" right={cats.length > 1 && <Button variant={arrange ? 'soft' : 'ghost'} icon={arrange ? Check : ArrowsDownUp} label={arrange ? 'done' : 'arrange'} onClick={() => setArrange(!arrange)} />} />
        {isLoading ? <LoadingList /> : error ? <ErrorState error={error} onRetry={refetch} /> : (
          <div ref={listRef} className="flex flex-col gap-2.5">
            {cats.map((c, i) => {
              const items = itemsOf(c.id);
              const name = pick(c.name_bn, c.name_en);
              return (
                <div key={c.id} className="frost flex items-center gap-2 p-2.5" data-key={c.id}>
                  <button className={cx('flex min-w-0 flex-1 items-center gap-3 text-left transition-opacity', !c.is_visible && 'opacity-60')} onClick={() => navigate(`/owner/menu/categories/${c.id}`)}>
                    <Thumb path={items.find((x) => x.image_thumb_path)?.image_thumb_path} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[18px] font-bold leading-tight">{name.primary}</span>
                      <span className="block truncate text-[15px] text-ink-2"><L k="item_count" vars={{ n: items.length }} inline />{!c.is_visible && <> · <b className="text-warn-ink"><L k="hidden" inline /></b></>}</span>
                    </span>
                    {!arrange && <CaretRight size={18} weight="bold" className="mr-1 shrink-0 text-ink-3" aria-hidden />}
                  </button>
                  {arrange && <MoveButtons first={i === 0} last={i === cats.length - 1} busy={busy} onMove={(d) => void run(() => swapOrder('menu_categories', c, cats[i + d]), null)} />}
                </div>
              );
            })}
            <Button variant="soft" size="lg" block icon={Plus} label="add_category" onClick={() => setSheet(true)} />
          </div>
        )}
      </Page>
      <CategorySheet open={sheet} onClose={() => setSheet(false)} category={null} />
    </>
  );
}

export function CategoryPage() {
  const r = useRestaurant();
  const { id = '' } = useParams();
  const navigate = useNav();
  const qc = useQueryClient();
  const { pick, s } = useI18n();
  const { data, isLoading, error, refetch } = useMenu(r.id);
  const { run, busy } = useMenuMutations();
  const [edit, setEdit] = useState(false);
  const [archiveQ, setArchiveQ] = useState(false);
  const [arrange, setArrange] = useState(false);
  const listRef = useListMotion<HTMLDivElement>();
  const cat = data?.categories.find((c) => c.id === id);
  const items = (data?.items ?? []).filter((i) => i.category_id === id);
  const toggleAvailable = async (i: MenuItem) => {
    // Optimistic availability toggle (allowed by UX §5), rolled back on error.
    const key = [...qk.menu(r.id), false];
    const prev = qc.getQueryData(key);
    qc.setQueryData(key, (d: typeof data) => d && { ...d, items: d.items.map((x) => (x.id === i.id ? { ...x, is_available: !i.is_available } : x)) });
    const ok = await run(() => supabase.from('menu_items').update({ is_available: !i.is_available }).eq('id', i.id), null);
    if (!ok) qc.setQueryData(key, prev);
  };
  if (isLoading) return <><TopBar back="/owner/menu" title="category" /><Page><LoadingList /></Page></>;
  if (error || !cat) return <><TopBar back="/owner/menu" title="category" /><ErrorState error={error} onRetry={refetch} /></>;
  return (
    <>
      <TopBar back="/owner/menu" titleNode={pick(cat.name_bn, cat.name_en).primary} right={<IconButton icon={PencilSimple} label="edit" onClick={() => setEdit(true)} />} />
      <Page>
        <div className="mb-4 flex flex-wrap gap-2">
          {items.length > 1 && <Button variant={arrange ? 'soft' : 'neutral'} icon={arrange ? Check : ArrowsDownUp} label={arrange ? 'done' : 'arrange'} onClick={() => setArrange(!arrange)} />}
          <Button variant="neutral" icon={cat.is_visible ? EyeSlash : Eye} label={cat.is_visible ? 'hide_category' : 'show_category'} disabled={busy}
            onClick={() => void run(() => supabase.from('menu_categories').update({ is_visible: !cat.is_visible }).eq('id', cat.id))} />
          <Button variant="danger" icon={Archive} label="archive" onClick={() => setArchiveQ(true)} />
        </div>
        {!items.length ? <EmptyState icon={ForkKnife} title="no_items" hint="library_hint" /> : (
          <div ref={listRef} className="stagger flex flex-col gap-2.5">
            {items.map((i, idx) => (
              <div key={i.id} data-key={i.id} className="frost flex items-center gap-3 p-2.5">
                <button className={cx('flex min-w-0 flex-1 items-center gap-3 text-left transition-opacity duration-300', !i.is_available && 'opacity-55')} onClick={() => navigate(`/owner/menu/items/${i.id}`)}>
                  <Thumb path={i.image_thumb_path} size={66} />
                  <span className="min-w-0 flex-1"><DataName bn={i.name_bn} en={i.name_en} className="font-semibold" /><Money value={i.price} className="block text-[17px] font-bold text-brand" /></span>
                </button>
                {arrange ? <MoveButtons first={idx === 0} last={idx === items.length - 1} busy={busy} onMove={(d) => void run(() => swapOrder('menu_items', i, items[idx + d]), null)} /> : (
                  <div className="flex w-[62px] shrink-0 flex-col items-center gap-1.5 text-center text-[14px] font-semibold text-ink-2">
                    <SwitchButton checked={i.is_available} aria-label={`${pick(i.name_bn, i.name_en).primary} ${s('availability')}`} onChange={() => void toggleAvailable(i)} />
                    <L k={i.is_available ? 'is_available' : 'is_unavailable'} inline={false} className="items-center" />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Page>
      <BottomActionBar>
        <Button size="lg" className="flex-1 px-3" icon={Plus} label="add_item" onClick={() => navigate(`/owner/menu/library?category=${id}`)} />
        <Button size="lg" variant="neutral" className="px-4" icon={PencilSimpleLine} label="add_own_item" onClick={() => navigate(`/owner/menu/items/new?category=${id}`)} />
      </BottomActionBar>
      <CategorySheet open={edit} onClose={() => setEdit(false)} category={cat} />
      <ConfirmDialog open={archiveQ} onClose={() => setArchiveQ(false)} title="archive_item_q" explain="archive_item_explain" confirmLabel="archive" variant="danger" busy={busy}
        onConfirm={async () => { if (await run(() => supabase.from('menu_categories').update({ archived_at: new Date().toISOString() }).eq('id', cat.id))) navigate('/owner/menu', { replace: true }); }} />
    </>
  );
}

export function ItemFormPage() {
  const r = useRestaurant();
  const { itemId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNav();
  const { pick, s } = useI18n();
  const { data, isLoading } = useMenu(r.id, true);
  const { run, busy } = useMenuMutations();
  const existing = itemId ? data?.items.find((i) => i.id === itemId) : undefined;
  const id = useRef(itemId ?? crypto.randomUUID()).current;
  const [f, setF] = useState({ name_bn: '', name_en: '', description_bn: '', description_en: '', price: '', category_id: params.get('category') ?? '', is_available: true });
  const [img, setImg] = useState<{ full: string | null; thumb: string | null }>({ full: null, thumb: null });
  const [uploading, setUploading] = useState(false);
  const [touched, setTouched] = useState(false);
  const [archiveQ, setArchiveQ] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const loaded = useRef(false);
  useEffect(() => {
    if (existing && !loaded.current) {
      loaded.current = true;
      setF({ name_bn: existing.name_bn ?? '', name_en: existing.name_en ?? '', description_bn: existing.description_bn ?? '', description_en: existing.description_en ?? '',
        price: String(Number(existing.price)), category_id: existing.category_id, is_available: existing.is_available });
      setImg({ full: existing.image_path, thumb: existing.image_thumb_path });
    }
    if (!existing && !f.category_id && data?.categories.length) setF((x) => ({ ...x, category_id: data.categories.find((c) => !c.archived_at)?.id ?? '' }));
  }, [existing, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const price = parseAmount(f.price);
  const nameOk = !!(f.name_bn.trim() || f.name_en.trim());
  const priceOk = price !== null && price >= 0 && price < 1_000_000;
  const valid = nameOk && priceOk && !!f.category_id;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const p = await prepareMenuImage(file);
      const base = `${r.id}/items/${id}/${p.hash}`;
      const full = await uploadPublic(`${base}-960.${p.ext}`, p.full);
      const thumb = await uploadPublic(`${base}-320.${p.ext}`, p.thumb);
      setImg({ full, thumb });
    } catch (e) {
      toast.error((e as Error).message === 'IMAGE_TYPE' ? toAppError({ message: 'IMAGE_TYPE' }) : e);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const save = async () => {
    setTouched(true);
    if (!valid) return;
    const payload = {
      name_bn: f.name_bn.trim() || null, name_en: f.name_en.trim() || null, description_bn: f.description_bn.trim() || null,
      description_en: f.description_en.trim() || null, price, category_id: f.category_id, is_available: f.is_available,
      image_path: img.full, image_thumb_path: img.thumb,
    };
    const ok = existing
      ? await run(() => supabase.from('menu_items').update(payload).eq('id', id))
      : await run(() => supabase.from('menu_items').insert({ ...payload, id, restaurant_id: r.id, sort_order: nextOrder(data?.items) }));
    if (ok) {
      if (existing && existing.image_path && existing.image_path !== img.full) void removePublic([existing.image_path, existing.image_thumb_path]);   // best-effort cleanup
      navigate(`/owner/menu/categories/${f.category_id}`, { replace: true });
    }
  };
  if (itemId && isLoading) return <><TopBar back title="add_item" /><Page><LoadingList /></Page></>;
  const imageUrl = publicImageUrl(img.full);
  return (
    <>
      <TopBar back title={existing ? 'edit' : 'add_own_item'} />
      <Page>
        <Card className="mb-4">
          <p className="field-label"><L k="photo" inline /></p>
          <div className="relative overflow-hidden rounded-2xl bg-surface-2" style={{ aspectRatio: '4 / 3' }}>
            {imageUrl ? <img key={imageUrl} src={imageUrl} alt="" className="img-in h-full w-full object-cover" /> : <button type="button" className="flex h-full w-full items-center justify-center text-ink-3" aria-label={s('add_photo')} onClick={() => fileRef.current?.click()}><Camera size={60} weight="duotone" aria-hidden /></button>}
            {uploading && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/40 text-white"><Spinner className="text-white" /><L k="photo_processing" inline /></div>}
          </div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
          <div className="mt-3 flex gap-2">
            <Button variant="neutral" icon={Camera} label={img.full ? 'change_photo' : 'add_photo'} disabled={uploading} onClick={() => fileRef.current?.click()} />
            {img.full && <Button variant="danger" icon={Trash} label="remove_photo" onClick={() => setImg({ full: null, thumb: null })} />}
          </div>
        </Card>
        <Field label="item_name_bn" error={touched && !nameOk ? 'name_required_one' : null}><TextInput lang="bn" value={f.name_bn} maxLength={80} onChange={(e) => setF({ ...f, name_bn: e.target.value })} /></Field>
        <Field label="item_name_en"><TextInput lang="en" value={f.name_en} maxLength={80} onChange={(e) => setF({ ...f, name_en: e.target.value })} /></Field>
        <Field label="price" error={touched && !priceOk ? 'price_invalid' : null}><MoneyInput value={f.price} onChange={(v) => setF({ ...f, price: v })} invalid={touched && !priceOk} /></Field>
        <Field label="category">
          <SelectInput value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}>
            {(data?.categories ?? []).filter((c) => !c.archived_at).map((c) => <option key={c.id} value={c.id}>{pick(c.name_bn, c.name_en).primary}</option>)}
          </SelectInput>
        </Field>
        <Field label="description_bn" optional><TextArea lang="bn" value={f.description_bn} maxLength={500} onChange={(e) => setF({ ...f, description_bn: e.target.value })} /></Field>
        <Field label="description_en" optional><TextArea lang="en" value={f.description_en} maxLength={500} onChange={(e) => setF({ ...f, description_en: e.target.value })} /></Field>
        <Card><Switch label="availability" checked={f.is_available} onChange={(v) => setF({ ...f, is_available: v })} /></Card>
        {existing && (existing.archived_at ? (
          <Button className="mt-4" variant="neutral" size="lg" block icon={ArrowCounterClockwise} label="restore" loading={busy}
            onClick={async () => { if (await run(() => supabase.from('menu_items').update({ archived_at: null }).eq('id', id))) navigate(-1); }} />
        ) : (
          <Button className="mt-4" variant="danger" size="lg" block icon={Archive} label="archive" onClick={() => setArchiveQ(true)} />
        ))}
      </Page>
      <BottomActionBar><Button size="lg" block label="save" loading={busy} disabled={uploading} onClick={() => void save()} /></BottomActionBar>
      <ConfirmDialog open={archiveQ} onClose={() => setArchiveQ(false)} title="archive_item_q" explain="archive_item_explain" confirmLabel="archive" variant="danger" busy={busy}
        onConfirm={async () => { if (await run(() => supabase.from('menu_items').update({ archived_at: new Date().toISOString() }).eq('id', id))) navigate(`/owner/menu/categories/${f.category_id}`, { replace: true }); }} />
    </>
  );
}

export function ArchivedPage() {
  const r = useRestaurant();
  const { pick } = useI18n();
  const { data, isLoading, error, refetch } = useMenu(r.id, true);
  const { run, busy } = useMenuMutations();
  const cats = (data?.categories ?? []).filter((c) => c.archived_at);
  const items = (data?.items ?? []).filter((i) => i.archived_at);
  return (
    <>
      <TopBar back="/owner/menu" title="archived_items" />
      <Page>
        {isLoading ? <LoadingList /> : error ? <ErrorState error={error} onRetry={refetch} /> : !cats.length && !items.length ? <EmptyState icon={Archive} title="empty_list" /> : (
          <>
            {cats.length > 0 && (<><SectionTitle k="category" /><Card className="py-1">
              {cats.map((c) => <ListRow key={c.id} title={pick(c.name_bn, c.name_en).primary}
                action={<Button variant="soft" icon={ArrowCounterClockwise} label="restore" disabled={busy} onClick={() => void run(() => supabase.from('menu_categories').update({ archived_at: null }).eq('id', c.id))} />} />)}
            </Card></>)}
            {items.length > 0 && (<><SectionTitle k="items" /><Card className="py-1">
              {items.map((i) => <ListRow key={i.id} title={<DataName bn={i.name_bn} en={i.name_en} />} subtitle={<Money value={i.price} />}
                action={<Button variant="soft" icon={ArrowCounterClockwise} label="restore" disabled={busy} onClick={() => void run(() => supabase.from('menu_items').update({ archived_at: null }).eq('id', i.id))} />} />)}
            </Card></>)}
          </>
        )}
      </Page>
    </>
  );
}

/** The five public menu themes: name, and what it feels like. Thumbnails are real screenshots (npm run menu:previews). */
const TEMPLATES: Record<string, { name: [string, string]; note: [string, string] }> = {
  modern_cards: { name: ['ফুড অ্যাপ', 'Food App'], note: ['বড় ছবি, ডেলিভারি অ্যাপের মতো', 'Big photos, like a delivery app'] },
  classic: { name: ['ক্লাসিক বিস্ত্রো', 'Classic Bistro'], note: ['ছাপানো মেনু কার্ডের মতো', 'Like a printed menu card'] },
  bengali_heritage: { name: ['নকশি বাংলা', 'Nokshi Bangla'], note: ['নকশিকাঁথা আর রিকশা আর্ট', 'Nokshi kantha and rickshaw art'] },
  premium_dark: { name: ['ব্ল্যাক গোল্ড', 'Black & Gold'], note: ['অভিজাত ফাইন ডাইনিং', 'Elegant fine dining'] },
  minimal: { name: ['ক্যাফে', 'Café'], note: ['সাদামাটা, শুধু লেখা', 'Clean and simple, text first'] },
};

export function TemplatesPage() {
  const r = useRestaurant();
  const navigate = useNav();
  const { pick } = useI18n();
  const settings = useSettings(r.id);
  const current = settings.data?.menu_template_key;
  return (
    <>
      <TopBar back="/owner/menu" title="menu_design" />
      <Page wide>
        <div className="stagger grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-3 lg:grid-cols-5">
          {Object.entries(TEMPLATES).map(([key, t]) => {
            const name = pick(...t.name);
            return (
              <button key={key} className="press flex flex-col text-left" onClick={() => navigate(`/owner/menu/templates/${key}`)}>
                <span className={cx('relative block overflow-hidden rounded-[24px] border-[5px] bg-surface shadow-[var(--shadow-e2)]', current === key ? 'border-brand-bright' : 'border-white')}>
                  <img src={`/menu-previews/${key}.webp`} alt="" width={390} height={693} loading="lazy" className="block h-auto w-full" />
                  {current === key && <span className="badge pop absolute inset-x-2 bottom-2 justify-center bg-brand text-white"><CheckCircle size={17} weight="fill" aria-hidden /><L k="in_use" inline /></span>}
                </span>
                <span className="mt-2.5 block px-1">
                  <span className="block text-[18px] font-bold leading-tight">{name.primary}</span>
                  {name.secondary && <span className="block text-[14px] text-ink-2">{name.secondary}</span>}
                  <span className="mt-0.5 block text-[15px] leading-snug text-ink-2">{pick(...t.note).primary}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Page>
    </>
  );
}

export function TemplatePreviewPage() {
  const r = useRestaurant();
  const { key = 'modern_cards' } = useParams();
  const navigate = useNav();
  const qc = useQueryClient();
  const settings = useSettings(r.id);
  const { pick } = useI18n();
  const [busy, setBusy] = useState(false);
  const url = r.menu_code ? `/m/${r.menu_code}?template=${key}` : null;
  const apply = async () => {
    setBusy(true);
    const { error } = await supabase.from('restaurant_settings').update({ menu_template_key: key }).eq('restaurant_id', r.id);
    setBusy(false);
    if (error) return toast.error(toAppError(error));
    localStorage.setItem(`ros-template-chosen:${r.id}`, '1');
    toast.success('design_applied');
    void qc.invalidateQueries({ queryKey: qk.settings(r.id) });
    navigate('/owner/menu/templates', { replace: true });
  };
  return (
    <div className="flex h-dvh flex-col">
      <TopBar back="/owner/menu/templates" titleNode={TEMPLATES[key] ? pick(...TEMPLATES[key].name).primary : key} />
      <p className="bg-brand-tint px-4 py-2 text-center text-[15px] font-medium text-brand"><L k="preview_explain" /></p>
      {url ? <iframe title="menu preview" src={url} className="w-full flex-1 border-0 bg-white" /> : <ErrorState error={toAppError({ message: 'FORBIDDEN' })} />}
      <div className="relative z-10 bg-surface p-3 pb-[calc(12px+var(--safe-bottom))] shadow-[var(--shadow-e2)]">
        <div className="mx-auto max-w-3xl">
          <Button size="lg" block icon={CheckCircle} label={settings.data?.menu_template_key === key ? 'current_design' : 'use_this_design'} disabled={settings.data?.menu_template_key === key} loading={busy} onClick={() => void apply()} />
        </div>
      </div>
    </div>
  );
}

const QR_COLORS = ['#0D1B15', '#0A7A4B', '#1B67CC', '#7A1F2B', '#B5502F'];

export function QrPage() {
  const r = useRestaurant();
  const row = useRestaurantRow(r.id);
  const settings = useSettings(r.id);
  const { p } = useI18n();
  const code = r.menu_code ?? row.data?.menu_code;
  const url = code ? publicMenuUrl(code) : '';
  const [style, setStyle] = useState<QrStyle>(defaultQrStyle);
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const title = settings.data?.display_name_bn || settings.data?.display_name_en || r.name;
  useEffect(() => {
    if (!url) return;
    void qrDataUrl(url, 720, style).then(setDataUrl);
  }, [url, style, version]);
  const markDone = () => localStorage.setItem(`ros-qr-done:${r.id}`, '1');
  const subtitle = useMemo(() => `${p('qr_scan_text').bn} · ${p('qr_scan_text').en}`, [p]);
  if (!code) return <><TopBar back title="qr_title" /><Page><LoadingList /></Page></>;
  return (
    <>
      <TopBar back title="qr_title" />
      <Page>
        <p className="mb-3 text-ink-2"><L k="qr_explain" /></p>
        <div className="print-area frost mx-auto flex max-w-sm flex-col items-center p-6 text-center">
          <h2 className="text-[22px] font-bold">{title}</h2>
          {dataUrl ? <img src={dataUrl} alt={url} width={300} height={300} className="my-3 aspect-square h-auto w-full max-w-[300px]" /> : <div className="my-3 flex h-[300px] items-center justify-center"><Spinner /></div>}
          <p className="font-semibold">{subtitle}</p>
          <p className="mt-1 break-all text-[14px] text-ink-2">{url.replace(/^https?:\/\//, '')}</p>
        </div>
        <div className="no-print">
          <p className="mb-2 mt-5 font-semibold"><L k="qr_color" /></p>
          <div className="mb-4 flex flex-wrap gap-2">
            {QR_COLORS.map((c) => (
              <button key={c} aria-label={c} aria-pressed={style.dark === c} onClick={() => setStyle({ ...style, dark: c })}
                className={cx('h-12 w-12 rounded-full border-4', style.dark === c ? 'border-brand' : 'border-transparent')} style={{ background: c }} />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button size="lg" icon={DownloadSimple} label="qr_download_png" onClick={async () => { const res = await fetch(await qrDataUrl(url, 1024, style)); downloadBlob(await res.blob(), `menu-qr-${code}.png`); markDone(); }} />
            <Button size="lg" variant="neutral" icon={DownloadSimple} label="qr_download_card" onClick={async () => { downloadBlob(await qrCardPng(url, title, subtitle, style), `menu-card-${code}.png`); markDone(); }} />
            <Button size="lg" variant="neutral" icon={Printer} label="qr_print_card" onClick={() => { markDone(); window.print(); }} />
            <Button size="lg" variant="neutral" icon={CopySimple} label="qr_copy_link" onClick={async () => { await navigator.clipboard.writeText(url); toast.success('copied'); }} />
            {'share' in navigator && <Button size="lg" variant="neutral" icon={ShareNetwork} label="share" onClick={() => void navigator.share({ title, url }).catch(() => {})} />}
            <Button size="lg" variant="neutral" icon={ArrowSquareOut} label="qr_open_menu" onClick={() => window.open(url, '_blank', 'noopener')} />
            <Button size="lg" variant="ghost" icon={QrCode} label="qr_regenerate" onClick={() => { setStyle({ ...style, margin: style.margin === 2 ? 3 : 2 }); setVersion((v) => v + 1); }} />
          </div>
          <p className="mt-3 flex items-center gap-2 text-[14px] text-ink-2"><LinkSimple size={18} aria-hidden /><L k="qr_same_link" inline /></p>
        </div>
      </Page>
    </>
  );
}

