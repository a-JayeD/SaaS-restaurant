// S-WTR-03…06: menu picker with customizations, review & confirm (idempotent), success, order adjustment.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight, CheckCircle, ForkKnife, MagnifyingGlass, PlusCircle, Receipt, Table as TableIcon, Trash, Warning, NotePencil,
} from '@phosphor-icons/react';
import { DataName, L, useI18n } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { useBusyFlow, useCart, usePrefs, type CartLine } from '@/app/stores';
import { qk, useMenu, useOpenSessionForTable, useSessionDetail, useSettings } from '@/modules/api';
import {
  BottomActionBar, Button, Chip, cx, EmptyState, ErrorState, Field, LoadingList, Money, Page, QuantityStepper, Sheet, SuccessCheck,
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
import { play, speak } from '@/lib/audio';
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
    <img src={url} alt="" loading="lazy" decoding="async" width={size} height={size} className="shrink-0 rounded-xl object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-3" style={{ width: size, height: size }}><ForkKnife size={size * 0.45} aria-hidden /></span>
  );
}

function CustomizeSheet({ item, presets, open, onClose, onAdd }: { item: MenuItem | null; presets: Customization[]; open: boolean; onClose: () => void; onAdd: (keys: string[], note: string, qty: number) => void }) {
  const [keys, setKeys] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [qty, setQty] = useState(1);
  const { s } = useI18n();
  useEffect(() => {
    if (open) {
      setKeys([]);
      setNote('');
      setQty(1);
    }
  }, [open]);
  if (!item) return null;
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="mb-4 flex items-center gap-3">
        <Thumb path={item.image_thumb_path} size={64} />
        <div className="min-w-0 flex-1"><DataName bn={item.name_bn} en={item.name_en} className="text-[19px] font-bold" /></div>
        <Money value={item.price} className="text-[19px] font-bold" />
      </div>
      <p className="mb-2 font-semibold"><L k="customize" /></p>
      <div className="mb-4 flex flex-wrap gap-2">
        {presets.map((p) => (
          <Chip key={p.key} selected={keys.includes(p.key)} onClick={() => setKeys((k) => (k.includes(p.key) ? k.filter((x) => x !== p.key) : [...k, p.key]))}>
            <DataName bn={p.bn} en={p.en} secondaryClassName="hidden" />
          </Chip>
        ))}
      </div>
      <Field label="item_note" optional><TextInput value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} placeholder={s('note_placeholder')} /></Field>
      <div className="mb-4 flex items-center justify-between"><span className="font-semibold"><L k="quantity" /></span><QuantityStepper value={qty} onChange={(v) => setQty(Math.max(1, v))} min={1} label={s('quantity')} /></div>
      <Button size="lg" block icon={PlusCircle} label="add_to_order" onClick={() => onAdd(keys, note.trim(), qty)} />
    </Sheet>
  );
}

export function MenuPicker() {
  const r = useRestaurant();
  const { tableId = '' } = useParams();
  const navigate = useNavigate();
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
      <TopBar back={table.data?.session_id ? `/waiter/tables/${tableId}` : '/waiter'} titleNode={<><L k="new_order" inline /> · <L k="table_label_x" vars={{ label: table.data?.label ?? '' }} inline /></>} />
      <div className="sticky top-[56px] z-20 bg-bg/95 px-4 pb-2 pt-3 backdrop-blur-sm">
        <div className="mx-auto max-w-3xl">
          <div className="input mb-2 flex items-center gap-2 py-0">
            <MagnifyingGlass size={22} className="text-ink-3" aria-hidden />
            <input className="min-h-12 flex-1 bg-transparent outline-none" placeholder={s('menu_search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={s('menu_search')} />
          </div>
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            <Chip selected={cat === 'all'} onClick={() => setCat('all')}><L k="all" inline /></Chip>
            {visibleCats.map((c) => <Chip key={c.id} selected={cat === c.id} onClick={() => setCat(c.id)}>{pick(c.name_bn, c.name_en).primary}</Chip>)}
          </div>
        </div>
      </div>
      <Page>
        {menu.isLoading ? <LoadingList rows={6} /> : menu.error ? <ErrorState error={menu.error} onRetry={menu.refetch} /> : !items.length ? (
          <EmptyState icon={ForkKnife} title="empty_list" />
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((i) => {
              const qty = plainQty(i.id);
              const customQty = cart.lines.filter((l) => l.menuItemId === i.id && (l.keys.length || l.note)).reduce((a, l) => a + l.qty, 0);
              return (
                <li key={i.id} className={cx('frost list-cv flex min-h-[80px] items-center gap-3 p-2.5', !i.is_available && 'opacity-50')}>
                  <button className="flex min-w-0 flex-1 items-center gap-3 text-left" disabled={!i.is_available} onClick={() => setCustom(i)} aria-label={`${s('customize')}: ${pick(i.name_bn, i.name_en).primary}`}>
                    <Thumb path={i.image_thumb_path} />
                    <span className="min-w-0 flex-1">
                      <DataName bn={i.name_bn} en={i.name_en} className="font-semibold" />
                      <span className="mt-0.5 flex items-center gap-2"><Money value={i.price} className="font-bold" />
                        {!i.is_available && <span className="badge bg-mute-tint text-mute-ink"><L k="unavailable" inline /></span>}
                        {customQty > 0 && <span className="badge bg-custom text-custom-ink"><NotePencil size={14} aria-hidden />+{customQty}</span>}
                      </span>
                    </span>
                  </button>
                  {i.is_available && <QuantityStepper value={qty} onChange={(v) => addPlain(i, v > qty ? 1 : -1)} label={pick(i.name_bn, i.name_en).primary} />}
                </li>
              );
            })}
          </ul>
        )}
      </Page>
      <CustomizeSheet item={custom} presets={settings.data?.customization_presets ?? []} open={!!custom} onClose={() => setCustom(null)}
        onAdd={(keys, note, qty) => {
          if (custom) cart.api.add(cart.key, { menuItemId: custom.id, nameBn: custom.name_bn, nameEn: custom.name_en, price: Number(custom.price), keys, note, qty });
          setCustom(null);
        }} />
      {cart.count > 0 && (
        <BottomActionBar>
          <Button size="lg" block variant="primary" onClick={() => navigate(`/waiter/tables/${tableId}/order/review`)}>
            <span className="flex w-full items-center justify-between gap-3">
              <span><L k="cart_items" vars={{ n: cart.count }} inline /> · <Money value={cart.total} /></span>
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
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { s, digits, pick } = useI18n();
  const settings = useSettings(r.id);
  const table = useOpenSessionForTable(r.id, tableId);
  const cart = useCartFor(r.id, tableId);
  const idem = useIdempotencyKey();
  const busyFlow = useBusyFlow();
  const voice = usePrefs((st) => st.voice);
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
      play('success');
      if (voice) speak('অর্ডার পাঠানো হয়েছে', 'Order sent');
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
      <TopBar back={`/waiter/tables/${tableId}/order`} title="review_order" right={<Button variant="ghost" icon={Trash} label="clear_cart" onClick={() => cart.api.clear(cart.key)} />} />
      <Page>
        <div className="mb-4 flex items-center justify-center gap-3 rounded-[22px] bg-brand-tint p-4 text-brand">
          <TableIcon size={34} weight="fill" aria-hidden /><span className="text-[30px] font-extrabold"><L k="table_label_x" vars={{ label: table.data?.label ?? '' }} inline /></span>
        </div>
        <ul className="flex flex-col gap-2">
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
          <span className="font-semibold"><L k="total" /> · <L k="cart_items" vars={{ n: digits(String(cart.count)) }} inline /></span>
          <Money value={cart.total} className="text-[26px] font-extrabold" />
        </div>
      </Page>
      <BottomActionBar>
        <Button size="xl" block variant="success" icon={CheckCircle} label="confirm_order" loading={busy} onClick={() => void confirm()} />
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
  const navigate = useNavigate();
  const loc = useLocation();
  const res = loc.state as { order_no?: number } | null;
  const { digits } = useI18n();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <SuccessCheck size={120} />
      <h1 className="mt-4 text-[24px] font-bold"><L k="order_sent" vars={{ no: digits(String(res?.order_no ?? '')) }} /></h1>
      <div className="mt-8 flex w-full flex-col gap-3">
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
  const navigate = useNavigate();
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
      play('success');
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
