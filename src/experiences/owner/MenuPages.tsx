// S-OWN-15…21: menu categories & items (bilingual, images, availability, order, archive), templates with live preview, QR.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown, ArrowUp, Archive, ArrowCounterClockwise, Camera, CheckCircle, CopySimple, DownloadSimple, Eye, EyeSlash, ForkKnife,
  LinkSimple, PaintBrush, PencilSimple, Plus, Printer, QrCode, ShareNetwork, Trash, ArrowSquareOut,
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
  BottomActionBar, Button, Card, ConfirmDialog, cx, EmptyState, ErrorState, Field, ListRow, LoadingList, Money, MoneyInput, Page,
  SectionTitle, SelectInput, Sheet, Spinner, Switch, TextArea, TextInput, TopBar,
} from '@/components/ui';
import { toast } from '@/components/toast';
import type { MenuCategory, MenuItem } from '@/types/domain';

function useMenuMutations() {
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
      : await run(() => supabase.from('menu_categories').insert({ ...payload, restaurant_id: r.id, sort_order: Date.now() % 1_000_000 }));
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

async function swapOrder<T extends { id: string; sort_order: number }>(table: 'menu_categories' | 'menu_items', a: T, b: T) {
  const aOrder = a.sort_order === b.sort_order ? b.sort_order - 1 : b.sort_order;
  const r1 = await supabase.from(table).update({ sort_order: aOrder }).eq('id', a.id);
  if (r1.error) return r1;
  return supabase.from(table).update({ sort_order: a.sort_order }).eq('id', b.id);
}

export function MenuPage() {
  const r = useRestaurant();
  const navigate = useNavigate();
  const { digits, pick, s } = useI18n();
  const { data, isLoading, error, refetch } = useMenu(r.id);
  const { run, busy } = useMenuMutations();
  const [sheet, setSheet] = useState<MenuCategory | 'new' | null>(null);
  const cats = data?.categories ?? [];
  const count = (id: string) => (data?.items ?? []).filter((i) => i.category_id === id).length;
  return (
    <>
      <TopBar title="menu_title" right={<Button icon={Plus} label="add_category" className="min-h-11 px-3" onClick={() => setSheet('new')} />} />
      <Page>
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Button variant="neutral" icon={PaintBrush} label="menu_design" onClick={() => navigate('/owner/menu/templates')} />
          <Button variant="neutral" icon={Eye} label="preview_public_menu" onClick={() => r.menu_code && window.open(publicMenuUrl(r.menu_code), '_blank', 'noopener')} />
          <Button variant="neutral" icon={QrCode} label="nav_qr" onClick={() => navigate('/owner/qr')} />
          <Button variant="neutral" icon={Archive} label="archived_items" onClick={() => navigate('/owner/menu/archived')} />
        </div>
        {isLoading ? <LoadingList /> : error ? <ErrorState error={error} onRetry={refetch} /> : !cats.length ? (
          <EmptyState icon={ForkKnife} title="no_categories" action={<Button size="lg" icon={Plus} label="add_category" onClick={() => setSheet('new')} />} />
        ) : (
          <Card className="py-1">
            {cats.map((c, i) => (
              <div key={c.id} className="flex items-center gap-2 border-b border-line py-2 last:border-0">
                <button className="flex min-w-0 flex-1 flex-col text-left" onClick={() => navigate(`/owner/menu/categories/${c.id}`)}>
                  <span className="truncate text-[18px] font-semibold">{pick(c.name_bn, c.name_en).primary}</span>
                  <span className="text-[13px] text-ink-2"><L k="item_count" vars={{ n: digits(String(count(c.id))) }} inline />{!c.is_visible && <> · <span className="font-semibold text-warn"><L k="hidden" inline /></span></>}</span>
                </button>
                <Button variant="neutral" className="h-12 w-12 p-0" icon={ArrowUp} aria-label={s('move_up')} disabled={i === 0 || busy} onClick={() => void run(() => swapOrder('menu_categories', c, cats[i - 1]), null)} />
                <Button variant="neutral" className="h-12 w-12 p-0" icon={ArrowDown} aria-label={s('move_down')} disabled={i === cats.length - 1 || busy} onClick={() => void run(() => swapOrder('menu_categories', c, cats[i + 1]), null)} />
              </div>
            ))}
          </Card>
        )}
      </Page>
      <CategorySheet open={!!sheet} onClose={() => setSheet(null)} category={sheet === 'new' ? null : sheet} />
    </>
  );
}

export function CategoryPage() {
  const r = useRestaurant();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { pick, s } = useI18n();
  const { data, isLoading, error, refetch } = useMenu(r.id);
  const { run, busy } = useMenuMutations();
  const [edit, setEdit] = useState(false);
  const [archiveQ, setArchiveQ] = useState(false);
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
      <TopBar back="/owner/menu" titleNode={pick(cat.name_bn, cat.name_en).primary}
        right={<Button variant="neutral" icon={PencilSimple} label="edit" className="min-h-11 px-3" onClick={() => setEdit(true)} />} />
      <Page>
        <div className="mb-4 flex flex-wrap gap-2">
          <Button variant="neutral" icon={cat.is_visible ? EyeSlash : Eye} label={cat.is_visible ? 'hide_category' : 'show_category'} disabled={busy}
            onClick={() => void run(() => supabase.from('menu_categories').update({ is_visible: !cat.is_visible }).eq('id', cat.id))} />
          <Button variant="danger" icon={Archive} label="archive" onClick={() => setArchiveQ(true)} />
        </div>
        {!items.length ? <EmptyState icon={ForkKnife} title="no_items" /> : (
          <div className="flex flex-col gap-2">
            {items.map((i, idx) => (
              <div key={i.id} className="frost flex items-center gap-3 p-2.5">
                <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => navigate(`/owner/menu/items/${i.id}`)}>
                  {i.image_thumb_path ? <img src={publicImageUrl(i.image_thumb_path)!} alt="" loading="lazy" className="h-14 w-14 rounded-xl object-cover" /> : <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-surface-2 text-ink-3"><ForkKnife size={24} aria-hidden /></span>}
                  <span className="min-w-0 flex-1"><DataName bn={i.name_bn} en={i.name_en} className="font-semibold" /><Money value={i.price} className="block text-[15px] font-bold" /></span>
                </button>
                <div className="flex flex-col gap-1">
                  <Button variant="neutral" className="h-10 w-10 min-h-10 p-0" icon={ArrowUp} aria-label={s('move_up')} disabled={idx === 0 || busy} onClick={() => void run(() => swapOrder('menu_items', i, items[idx - 1]), null)} />
                  <Button variant="neutral" className="h-10 w-10 min-h-10 p-0" icon={ArrowDown} aria-label={s('move_down')} disabled={idx === items.length - 1 || busy} onClick={() => void run(() => swapOrder('menu_items', i, items[idx + 1]), null)} />
                </div>
                <button role="switch" aria-checked={i.is_available} onClick={() => void toggleAvailable(i)}
                  className={cx('min-h-12 min-w-[84px] rounded-2xl px-2 text-[14px] font-bold', i.is_available ? 'bg-ok-tint text-ok-ink' : 'bg-mute-tint text-mute-ink')}>
                  <L k={i.is_available ? 'is_available' : 'is_unavailable'} />
                </button>
              </div>
            ))}
          </div>
        )}
      </Page>
      <BottomActionBar><Button size="lg" block icon={Plus} label="add_item" onClick={() => navigate(`/owner/menu/items/new?category=${id}`)} /></BottomActionBar>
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
  const navigate = useNavigate();
  const { pick } = useI18n();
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
      : await run(() => supabase.from('menu_items').insert({ ...payload, id, restaurant_id: r.id, sort_order: Date.now() % 1_000_000 }));
    if (ok) {
      if (existing && existing.image_path && existing.image_path !== img.full) void removePublic([existing.image_path, existing.image_thumb_path]);   // best-effort cleanup
      navigate(`/owner/menu/categories/${f.category_id}`, { replace: true });
    }
  };
  if (itemId && isLoading) return <><TopBar back title="add_item" /><Page><LoadingList /></Page></>;
  const imageUrl = publicImageUrl(img.full);
  return (
    <>
      <TopBar back title={existing ? 'edit' : 'add_item'} />
      <Page>
        <Card className="mb-4">
          <p className="field-label"><L k="photo" inline /></p>
          <div className="relative overflow-hidden rounded-2xl bg-surface-2" style={{ aspectRatio: '4 / 3' }}>
            {imageUrl ? <img src={imageUrl} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-ink-3"><ForkKnife size={56} aria-hidden /></div>}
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
                right={<Button variant="neutral" icon={ArrowCounterClockwise} label="restore" inline disabled={busy} onClick={() => void run(() => supabase.from('menu_categories').update({ archived_at: null }).eq('id', c.id))} />} />)}
            </Card></>)}
            {items.length > 0 && (<><SectionTitle k="items" /><Card className="py-1">
              {items.map((i) => <ListRow key={i.id} title={<DataName bn={i.name_bn} en={i.name_en} />} subtitle={<Money value={i.price} />}
                right={<Button variant="neutral" icon={ArrowCounterClockwise} label="restore" inline disabled={busy} onClick={() => void run(() => supabase.from('menu_items').update({ archived_at: null }).eq('id', i.id))} />} />)}
            </Card></>)}
          </>
        )}
      </Page>
    </>
  );
}

const TEMPLATES: Array<{ key: string; swatch: string[]; font: string }> = [
  { key: 'classic', swatch: ['#FBF8F1', '#7A1F2B', '#B08D57', '#1F1A17'], font: 'serif' },
  { key: 'modern_cards', swatch: ['#F5F6F8', '#F97316', '#FFFFFF', '#111827'], font: 'sans-serif' },
  { key: 'minimal', swatch: ['#FFFFFF', '#2563EB', '#F3F4F6', '#111111'], font: 'sans-serif' },
  { key: 'premium_dark', swatch: ['#0E0E10', '#C9A45C', '#1A1A1E', '#F3EEE3'], font: 'serif' },
  { key: 'bengali_heritage', swatch: ['#FAF3E3', '#B5502F', '#1F5135', '#D9A21B'], font: 'serif' },
];
const TEMPLATE_NAMES: Record<string, [string, string]> = {
  classic: ['ক্লাসিক রেস্টুরেন্ট', 'Classic Restaurant'], modern_cards: ['মডার্ন কার্ড', 'Modern Cards'], minimal: ['মিনিমাল মেনু', 'Minimal Menu'],
  premium_dark: ['প্রিমিয়াম ডার্ক', 'Premium Dark'], bengali_heritage: ['বাংলা ঐতিহ্য', 'Bengali Heritage'],
};

function TemplateThumb({ t }: { t: (typeof TEMPLATES)[number] }) {
  const [bg, accent, card, ink] = t.swatch;
  return (
    <div className="overflow-hidden rounded-2xl border border-line" style={{ background: bg, aspectRatio: '3 / 4' }} aria-hidden>
      <div className="h-[22%]" style={{ background: t.key === 'premium_dark' ? `linear-gradient(180deg, #2a2a30, ${bg})` : accent, opacity: t.key === 'minimal' ? 0.15 : 1 }} />
      <div className="flex flex-col gap-1.5 p-2">
        <div className="h-2.5 w-2/3 rounded" style={{ background: ink, opacity: 0.85, fontFamily: t.font }} />
        {t.key === 'modern_cards' ? (
          <div className="grid grid-cols-2 gap-1.5">{[0, 1, 2, 3].map((i) => <div key={i} className="h-10 rounded-lg" style={{ background: card, boxShadow: '0 1px 2px rgba(0,0,0,.12)' }} />)}</div>
        ) : [0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-1.5">
            {t.key !== 'minimal' && <div className="h-5 w-5 rounded-full" style={{ background: accent, opacity: 0.6 }} />}
            <div className="h-2 flex-1 rounded" style={{ background: ink, opacity: 0.35 }} />
            <div className="h-2 w-6 rounded" style={{ background: accent }} />
          </div>
        ))}
        {t.key === 'bengali_heritage' && <div className="mt-1 h-1 rounded" style={{ background: `repeating-linear-gradient(90deg, ${accent} 0 6px, transparent 6px 10px)` }} />}
      </div>
    </div>
  );
}

export function TemplatesPage() {
  const r = useRestaurant();
  const navigate = useNavigate();
  const { mode } = useI18n();
  const settings = useSettings(r.id);
  const current = settings.data?.menu_template_key;
  return (
    <>
      <TopBar back="/owner/menu" title="menu_design" />
      <Page wide>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          {TEMPLATES.map((t) => (
            <button key={t.key} className={cx('frost p-2 text-left', current === t.key && 'ring-2 ring-brand')} onClick={() => navigate(`/owner/menu/templates/${t.key}`)}>
              <TemplateThumb t={t} />
              <div className="mt-2 px-1">
                <div className="font-bold">{mode === 'en' ? TEMPLATE_NAMES[t.key][1] : TEMPLATE_NAMES[t.key][0]}</div>
                {mode === 'bn_en' && <div className="text-[13px] text-ink-2">{TEMPLATE_NAMES[t.key][1]}</div>}
                {current === t.key && <span className="badge mt-1 bg-ok-tint text-ok-ink"><CheckCircle size={14} weight="fill" aria-hidden /><L k="current_design" inline /></span>}
              </div>
            </button>
          ))}
        </div>
      </Page>
    </>
  );
}

export function TemplatePreviewPage() {
  const r = useRestaurant();
  const { key = 'modern_cards' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const settings = useSettings(r.id);
  const { mode } = useI18n();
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
      <TopBar back="/owner/menu/templates" titleNode={<><L k="preview" inline /> · {mode === 'en' ? TEMPLATE_NAMES[key]?.[1] : TEMPLATE_NAMES[key]?.[0]}</>} />
      <p className="bg-info-tint px-4 py-2 text-center text-[14px] font-medium text-info-ink"><L k="preview_explain" inline /></p>
      {url ? <iframe title="menu preview" src={url} className="w-full flex-1 border-0 bg-white" /> : <ErrorState error={toAppError({ message: 'FORBIDDEN' })} />}
      <div className="glass p-3 pb-[calc(12px+var(--safe-bottom))]">
        <div className="mx-auto max-w-3xl">
          <Button size="lg" block icon={CheckCircle} label={settings.data?.menu_template_key === key ? 'current_design' : 'use_this_design'} disabled={settings.data?.menu_template_key === key} loading={busy} onClick={() => void apply()} />
        </div>
      </div>
    </div>
  );
}

const QR_COLORS = ['#0B1220', '#1D4ED8', '#7A1F2B', '#1F5135', '#B5502F'];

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
          <h2 className="text-[22px] font-extrabold">{title}</h2>
          {dataUrl ? <img src={dataUrl} alt={url} width={300} height={300} className="my-3 aspect-square h-auto w-full max-w-[300px]" /> : <div className="my-3 flex h-[300px] items-center justify-center"><Spinner /></div>}
          <p className="font-semibold">{subtitle}</p>
          <p className="mt-1 break-all text-[13px] text-ink-2">{url.replace(/^https?:\/\//, '')}</p>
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

