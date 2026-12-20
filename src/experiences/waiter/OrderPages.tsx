// S-WTR-03…06: menu picker with customizations, review & confirm (idempotent), success, order adjustment.
import { useNav } from '@/lib/nav';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight, CheckCircle, ForkKnife, MagnifyingGlass, PlusCircle, Receipt, Table as TableIcon, Trash, Warning, NotePencil,
} from '@phosphor-icons/react';
import { DataName, L, useI18n } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { useBusyFlow, useCart, type CartLine } from '@/app/stores';
import { qk, useMenu, useOpenSessionForTable, useSessionDetail, useSettings } from '@/modules/api';
import {
  BottomActionBar, Button, Chip, cx, EmptyState, ErrorState, Field, IconButton, LoadingList, Money, Page, QuantityStepper, Sheet, SuccessCheck,
  TextArea, TextInput, TopBar,
} from '@/components/ui';
import { ItemLines, OrderStatusBadge } from '@/components/domain';
import { AdjustSheet, PinApprovalSheet, stageOf, StageBadge, type DraftAdjustment } from '@/components/adjust';
import { toast } from '@/components/toast';
import { rpc } from '@/lib/rpc';
import { AppError } from '@/lib/errors';
import { useIdempotencyKey } from '@/lib/idempotency';
import { mulMoney, sumMoney } from '@/lib/money';
import { publicImageUrl } from '@/lib/storage';
import { supabase } from '@/lib/supabase';
import type { Customization, MenuItem, OrderItem } from '@/types/domain';

function useCartFor(rid: string, tableId: string) {
  const key = `${rid}:${tableId}`;
  const cart = useCart((s) => s.carts[key]);
  const api = useCart();
  const lines = cart?.lines ?? [];
  const total = sumMoney(lines.map((l) => mulMoney(l.price, l.qty)));
  const count = lines.reduce((a, l) => a + l.qty, 0);
  return { key, lines, note: cart?.note ?? '', total, count, api };
}

function Thumb({ path, size = 56 }: { path: string | null; size?: number }) {
  const url = publicImageUrl(path);
  return url ? (
    <img src={url} alt="" loading="lazy" decoding="async" width={size} height={size} className="shrink-0 rounded-2xl object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-2xl bg-food-tint text-food" style={{ width: size, height: size }}><ForkKnife size={size * 0.42} weight="duotone" aria-hidden /></span>
  );
}

function Customize({ item, presets, onAdd }: { item: MenuItem; presets: Customization[]; onAdd: (keys: string[], note: string, qty: number) => void }) {
  const [keys, setKeys] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [qty, setQty] = useState(1);
  const { s } = useI18n();
  const photo = publicImageUrl(item.image_path);
  return (
    <>
      {photo && <img src={photo} alt="" width={960} height={720} className="img-in mb-4 aspect-[16/9] h-auto w-full rounded-[24px] object-cover" />}
      <div className="mb-5 flex items-start justify-between gap-3">
        <DataName bn={item.name_bn} en={item.name_en} className="text-[23px] font-bold" />
        <Money value={item.price} className="text-[23px] font-bold text-brand" />
      </div>
      {presets.length > 0 && (
        <>
          <p className="mb-2 font-semibold"><L k="customize" /></p>
          <div className="mb-5 flex flex-wrap gap-2">
            {presets.map((p) => (
              <Chip key={p.key} selected={keys.includes(p.key)} onClick={() => setKeys((k) => (k.includes(p.key) ? k.filter((x) => x !== p.key) : [...k, p.key]))}>
                <DataName bn={p.bn} en={p.en} secondaryClassName="hidden" />
              </Chip>
            ))}
          </div>
        </>
      )}
      <Field label="item_note" optional><TextInput value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} placeholder={s('note_placeholder')} /></Field>
      <div className="flex items-center gap-3">
        <QuantityStepper value={qty} onChange={(v) => setQty(Math.max(1, v))} min={1} label={s('quantity')} />
        <Button size="lg" className="min-w-0 flex-1 justify-center px-3" onClick={() => onAdd(keys, note.trim(), qty)}><span className="flex items-center gap-2"><L k="add_to_order" inline /> · <Money value={mulMoney(item.price, qty)} /></span></Button>
      </div>
    </>
  );
}

export function MenuPicker() {
  const r = useRestaurant();
  const { tableId = '' } = useParams();
  const navigate = useNav();
  const { s, pick } = useI18n();
  const menu = useMenu(r.id);
  const settings = useSettings(r.id);
  const table = useOpenSessionForTable(r.id, tableId);
  const cart = useCartFor(r.id, tableId);
  const [cat, setCat] = useState<string | 'all'>('all');
  const [q, setQ] = useState('');
  const [custom, setCustom] = useState<MenuItem | null>(null);
  const restoredRef = useRef(false);
  useEffect(() => {
    if (!restoredRef.current && cart.lines.length) toast.info('draft_restored');
    restoredRef.current = true;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const visibleCats = useMemo(() => (menu.data?.categories ?? []).filter((c) => c.is_visible), [menu.data]);
  const visibleCatIds = new Set(visibleCats.map((c) => c.id));
  const items = useMemo(() => {
    const all = (menu.data?.items ?? []).filter((i) => visibleCatIds.has(i.category_id));
    const term = q.trim().toLowerCase();
    return all.filter((i) => (cat === 'all' || i.category_id === cat) && (!term || `${i.name_bn ?? ''} ${i.name_en ?? ''}`.toLowerCase().includes(term)));
  }, [menu.data, cat, q]); // eslint-disable-line react-hooks/exhaustive-deps

  const plainQty = (id: string) => cart.lines.filter((l) => l.menuItemId === id && !l.keys.length && !l.note).reduce((a, l) => a + l.qty, 0);
  const addPlain = (i: MenuItem, delta: number) => {
    const plain = cart.lines.find((l) => l.menuItemId === i.id && !l.keys.length && !l.note);
    if (delta < 0 && plain) cart.api.setQty(cart.key, plain.lineId, plain.qty - 1);
    else if (delta > 0) cart.api.add(cart.key, { menuItemId: i.id, nameBn: i.name_bn, nameEn: i.name_en, price: Number(i.price), keys: [], note: '' });
  };

  return (
    <>
      <TopBar back={table.data?.session_id ? `/waiter/tables/${tableId}` : '/waiter'} titleNode={<L k="table_label_x" vars={{ label: table.data?.label ?? '' }} inline />} subtitle={<L k="new_order" inline />} />
      <div className="sticky top-[calc(64px+var(--safe-top))] z-20 border-b border-line bg-base/95 pb-2.5 pt-3">
        <div className="mx-auto max-w-3xl">
          <div className="input mx-4 mb-2.5 flex w-auto items-center gap-2 py-0">
            <MagnifyingGlass size={22} weight="bold" className="shrink-0 text-ink-3" aria-hidden />
            <input className="min-h-12 min-w-0 flex-1 bg-transparent outline-none" placeholder={s('menu_search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={s('menu_search')} />
          </div>
          <div className="no-scrollbar flex gap-2 overflow-x-auto px-4">
            <Chip selected={cat === 'all'} onClick={() => setCat('all')}><L k="all" inline /></Chip>
            {visibleCats.map((c) => <Chip key={c.id} selected={cat === c.id} onClick={() => setCat(c.id)}>{pick(c.name_bn, c.name_en).primary}</Chip>)}
          </div>
        </div>
      </div>
      <Page>
        {menu.isLoading ? <LoadingList rows={6} /> : menu.error ? <ErrorState error={menu.error} onRetry={menu.refetch} /> : !items.length ? (
          <EmptyState icon={ForkKnife} title="empty_list" />
        ) : (
          <ul key={cat} className="stagger flex flex-col gap-2.5">
            {items.map((i) => {
              const qty = plainQty(i.id);
              const customQty = cart.lines.filter((l) => l.menuItemId === i.id && (l.keys.length || l.note)).reduce((a, l) => a + l.qty, 0);
              return (
                <li key={i.id} className={cx('frost flex min-h-[88px] items-center gap-2 p-2.5 transition-colors duration-300', !i.is_available && 'opacity-50', qty + customQty > 0 && 'border-brand-bright bg-[#f6fdf9]')}>
                  <button className="flex min-w-0 flex-1 items-center gap-3 text-left" disabled={!i.is_available} onClick={() => setCustom(i)} aria-label={`${s('customize')}: ${pick(i.name_bn, i.name_en).primary}`}>
                    <Thumb path={i.image_thumb_path} size={68} />
                    <span className="min-w-0 flex-1">
                      <DataName bn={i.name_bn} en={i.name_en} className="font-semibold" />
                      <span className="mt-0.5 flex items-center gap-2"><Money value={i.price} className="text-[17px] font-bold text-brand" />
                        {!i.is_available && <span className="badge bg-mute-tint text-mute-ink"><L k="unavailable" inline /></span>}
                        {customQty > 0 && <span key={customQty} className="badge pop bg-custom text-custom-ink"><NotePencil size={14} aria-hidden />+{customQty}</span>}
                      </span>
                    </span>
                  </button>
                  {i.is_available && <QuantityStepper collapse value={qty} onChange={(v) => addPlain(i, v > qty ? 1 : -1)} label={pick(i.name_bn, i.name_en).primary} />}
                </li>
              );
            })}
          </ul>
        )}
      </Page>
      <Sheet open={!!custom} onClose={() => setCustom(null)}>
        {custom && <Customize key={custom.id} item={custom} presets={settings.data?.customization_presets ?? []} onAdd={(keys, note, qty) => {
          cart.api.add(cart.key, { menuItemId: custom.id, nameBn: custom.name_bn, nameEn: custom.name_en, price: Number(custom.price), keys, note, qty });
          setCustom(null);
        }} />}
      </Sheet>
      {cart.count > 0 && (
        <BottomActionBar>
          <Button size="lg" block variant="primary" onClick={() => navigate(`/waiter/tables/${tableId}/order/review`)}>
            <span className="flex w-full items-center justify-between gap-3">
              <span className="flex items-center gap-2.5"><span key={cart.count} className="pop flex h-8 min-w-8 items-center justify-center rounded-full bg-lime px-2 text-[17px] text-brand-deep">{cart.count}</span><Money value={cart.total} className="text-[20px]" /></span>
              <span className="inline-flex items-center gap-1"><L k="review" inline /><ArrowRight size={22} weight="bold" aria-hidden /></span>
            </span>
          </Button>
        </BottomActionBar>
      )}
    </>
  );
}

export function OrderReview() {
  const r = useRestaurant();
  const { tableId = '' } = useParams();
  const navigate = useNav();
  const qc = useQueryClient();
  const { s, pick } = useI18n();
  const settings = useSettings(r.id);
  const table = useOpenSessionForTable(r.id, tableId);
  const cart = useCartFor(r.id, tableId);
  const idem = useIdempotencyKey();
  const busyFlow = useBusyFlow();
  const [busy, setBusy] = useState(false);
  const [unavailable, setUnavailable] = useState<string[] | null>(null);
  useEffect(() => {
    busyFlow.enter();
    return () => busyFlow.leave();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const presetLabel = (k: string) => settings.data?.customization_presets.find((p) => p.key === k);

  const confirm = async () => {
    setBusy(true);
    try {
      const res = await rpc<{ order_id: string; order_no: number; session_id: string; table_label: string }>('place_order', {
        p_restaurant_id: r.id,
        p_table_id: tableId,
        p_items: cart.lines.map((l) => ({ menu_item_id: l.menuItemId, quantity: l.qty, customization_keys: l.keys, note: l.note || null })),
        p_note: cart.note.trim() || null,
        p_idempotency_key: idem.key,
      });
      cart.api.clear(cart.key);
      idem.renew();
      void qc.invalidateQueries({ queryKey: ['r', r.id] });
      navigate(`/waiter/tables/${tableId}/order/sent`, { replace: true, state: res });
    } catch (e) {
      if (e instanceof AppError && (e.code === 'ITEM_UNAVAILABLE' || e.code === 'ITEM_NOT_FOUND')) {
        setUnavailable(((e.detail?.ids as string[]) ?? []));
        void qc.invalidateQueries({ queryKey: qk.menu(r.id) });
      } else if (e instanceof AppError && e.isNetwork) {
        toast.error(e, { label: 'try_again', run: () => void confirm() });   // same idempotency key → no duplicate order
      } else toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  if (!cart.lines.length) {
    return (
      <>
        <TopBar back={`/waiter/tables/${tableId}/order`} title="review_order" />
        <Page><EmptyState icon={ForkKnife} title="cart_empty" action={<Button size="lg" label="back" onClick={() => navigate(`/waiter/tables/${tableId}/order`)} />} /></Page>
      </>
    );
  }
  return (
    <>
      <TopBar back={`/waiter/tables/${tableId}/order`} title="review_order" right={<IconButton variant="danger" icon={Trash} label="clear_cart" onClick={() => cart.api.clear(cart.key)} />} />
      <Page>
        <div className="hero rise mb-4 flex items-center justify-center gap-3 p-4">
          <TableIcon size={34} weight="duotone" className="text-lime" aria-hidden /><span className="text-[32px] font-bold leading-tight"><L k="table_label_x" vars={{ label: table.data?.label ?? '' }} inline /></span>
        </div>
        <ul className="stagger flex flex-col gap-2.5">
          {cart.lines.map((l: CartLine) => (
            <li key={l.lineId} className="frost flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <DataName bn={l.nameBn} en={l.nameEn} className="font-semibold" />
                {(l.keys.length > 0 || l.note) && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {l.keys.map((k) => <span key={k} className="chip-custom">{pick(presetLabel(k)?.bn, presetLabel(k)?.en).primary || k}</span>)}
                    {l.note && <span className="chip-custom">✎ {l.note}</span>}
                  </div>
                )}
                <Money value={mulMoney(l.price, l.qty)} className="mt-1 block font-bold" />
              </div>
              <QuantityStepper value={l.qty} trashAtMin onChange={(v) => cart.api.setQty(cart.key, l.lineId, v)} label={pick(l.nameBn, l.nameEn).primary} />
            </li>
          ))}
        </ul>
        <div className="mt-4"><Field label="order_note" optional><TextArea value={cart.note} maxLength={300} onChange={(e) => cart.api.setNote(cart.key, e.target.value)} placeholder={s('note_placeholder')} /></Field></div>
        <div className="frost flex items-center justify-between p-4">
          <span className="font-semibold"><L k="total" /> · <L k="cart_items" vars={{ n: String(cart.count) }} inline /></span>
          <Money value={cart.total} className="text-[26px] font-bold" />
        </div>
      </Page>
      <BottomActionBar>
        <Button size="xl" block className="justify-center" variant="success" icon={CheckCircle} label="confirm_order" loading={busy} onClick={() => void confirm()} />
      </BottomActionBar>
      <Sheet open={!!unavailable} onClose={() => setUnavailable(null)}>
        <div className="mb-3 flex items-center gap-2 text-bad"><Warning size={28} weight="fill" aria-hidden /><span className="text-[19px] font-bold"><L k="err_ITEM_UNAVAILABLE" /></span></div>
        <ul className="mb-4 list-disc pl-6">
          {cart.lines.filter((l) => unavailable?.includes(l.menuItemId)).map((l) => <li key={l.lineId}><DataName bn={l.nameBn} en={l.nameEn} /></li>)}
        </ul>
        <Button size="lg" block variant="danger-solid" icon={Trash} label="remove_unavailable" onClick={() => { cart.api.removeItems(cart.key, unavailable ?? []); setUnavailable(null); }} />
      </Sheet>
    </>
  );
}

export function OrderSent() {
  const { tableId = '' } = useParams();
  const navigate = useNav();
  const loc = useLocation();
  const res = loc.state as { order_no?: number } | null;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <SuccessCheck size={128} />
      <h1 className="rise mt-6 text-[24px] font-bold"><L k="order_sent" vars={{ no: String(res?.order_no ?? '') }} /></h1>
      <div className="stagger mt-8 flex w-full flex-col gap-3">
        <Button size="xl" block icon={PlusCircle} label="take_more_order" onClick={() => navigate(`/waiter/tables/${tableId}/order`, { replace: true })} />
        <Button size="xl" block variant="neutral" icon={Receipt} label="make_bill" onClick={() => navigate(`/waiter/tables/${tableId}/bill`, { replace: true })} />
        <Button size="lg" block variant="ghost" icon={TableIcon} label="back_to_tables" onClick={() => navigate('/waiter', { replace: true })} />
      </div>
    </main>
  );
}

/** S-WTR-06: reduce/remove lines of one unbilled order (customer changed their mind). */
export function AdjustOrder() {
  const r = useRestaurant();
  const { orderId = '' } = useParams();
  const navigate = useNav();
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  const ref = useQuery({
    queryKey: ['r', r.id, 'order-ref', orderId],
    queryFn: async () => {
      const { data, error } = await supabase.from('orders').select('session_id, table_id').eq('id', orderId).single();
      if (error) throw new AppError('ORDER_NOT_FOUND');
      return data as { session_id: string; table_id: string };
    },
  });
  const detail = useSessionDetail(r.id, ref.data?.session_id);
  const order = detail.data?.orders.find((o) => o.id === orderId);
  const [drafts, setDrafts] = useState<Record<string, DraftAdjustment>>({});
  const [editing, setEditing] = useState<OrderItem | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const policy = r.settings.served_correction_policy;
  const list = Object.values(drafts);
  const back = ref.data ? `/waiter/tables/${ref.data.table_id}` : '/waiter';

  const save = async (grantId: string | null) => {
    setBusy(true);
    try {
      await rpc('adjust_order_items', {
        p_order_id: orderId,
        p_adjustments: list.map(({ order_item_id, new_quantity, reason, note }) => ({ order_item_id, new_quantity, reason, note: note ?? null })),
        p_approval_grant_id: grantId,
        p_idempotency_key: idem.key,
      });
      idem.renew();
      toast.success('changes_saved');
      void qc.invalidateQueries({ queryKey: ['r', r.id] });
      navigate(back, { replace: true });
    } catch (e) {
      if (e instanceof AppError && (e.code === 'APPROVAL_REQUIRED' || e.code === 'APPROVAL_INVALID')) setPinOpen(true);
      else {
        toast.error(e);
        void detail.refetch();
      }
    } finally {
      setBusy(false);
    }
  };
  const onSave = () => {
    const needsPin = policy === 'owner_pin' && list.some((d) => d.stage === 'served');
    if (needsPin) setPinOpen(true);
    else void save(null);
  };

  if (ref.isLoading || detail.isLoading) return <><TopBar back={back} title="adjust_title" /><Page><LoadingList /></Page></>;
  if (ref.error || detail.error || !order) return <><TopBar back={back} title="adjust_title" /><ErrorState error={ref.error ?? detail.error ?? new AppError('ORDER_NOT_FOUND')} /></>;
  if (order.bill_id || order.status === 'cancelled') return <><TopBar back={back} title="adjust_title" /><ErrorState error={new AppError(order.bill_id ? 'ORDER_ALREADY_BILLED' : 'ORDER_CANCELLED')} /></>;
  const stage = stageOf(order.status);
  const shown = order.items.map((it) => (drafts[it.id] ? { ...it, quantity: drafts[it.id].new_quantity } : it));
  return (
    <>
      <TopBar back={back} titleNode={<><L k="adjust_title" inline /> · #{order.order_no}</>} />
      <Page>
        <div className="mb-3 flex flex-wrap items-center gap-2"><OrderStatusBadge status={order.status} /><StageBadge stage={stage} /></div>
        <p className="mb-3 text-ink-2"><L k="adjust_explain" /></p>
        <div className="flex flex-col gap-2">
          {order.items.filter((i) => i.quantity > 0).map((it) => (
            <button key={it.id} className={cx('frost flex items-center justify-between gap-3 p-4 text-left', drafts[it.id] && 'ring-2 ring-warn')} onClick={() => setEditing(it)}>
              <DataName bn={it.item_name_bn} en={it.item_name_en} className="font-semibold" />
              <span className="money text-[20px] font-bold">{drafts[it.id] ? <><s className="opacity-60">{it.quantity}</s> → {drafts[it.id].new_quantity}</> : `× ${it.quantity}`}</span>
            </button>
          ))}
        </div>
        {list.length > 0 && <div className="mt-4 frost p-4"><ItemLines items={shown} showPrices /></div>}
      </Page>
      <BottomActionBar>
        <Button size="xl" block label="save" loading={busy} disabled={!list.length} onClick={onSave} />
      </BottomActionBar>
      <AdjustSheet open={!!editing} item={editing} orderStatus={order.status} existing={editing ? drafts[editing.id] : undefined} policy={policy}
        onClose={() => setEditing(null)}
        onSave={(a) => {
          setDrafts((d) => {
            const next = { ...d };
            if (a && editing) next[editing.id] = a;
            else if (editing) delete next[editing.id];
            return next;
          });
          setEditing(null);
        }} />
      <PinApprovalSheet open={pinOpen} restaurantId={r.id} onClose={() => setPinOpen(false)} onGranted={(g) => { setPinOpen(false); void save(g); }} />
    </>
  );
}
