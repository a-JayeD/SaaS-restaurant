// S-KIT-01/02: kitchen board. Big high-contrast tickets, exactly one primary action each, 15-second undo,
// a moving banner + highlighted ticket + vibration for new orders, changed/cancelled visuals, late indicator, wake lock.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BellRinging, CheckCircle, CookingPot, Fire, Gear, PencilCircle, Sun, Timer, XCircle } from '@phosphor-icons/react';
import { DataName, L, useI18n } from '@/i18n/i18n';
import { useMe, useRestaurant } from '@/app/session';
import { qk, useKitchenBoard } from '@/modules/api';
import { useRealtimeEvent, useWorkspaceRealtime } from '@/lib/realtime';
import { haptic, useMediaQuery, useWakeLock, vibrate } from '@/lib/device';
import { useListMotion } from '@/lib/motion';
import { rpc } from '@/lib/rpc';
import { Button, cx, EmptyState, ErrorState, IconButton, IconTile, LoadingList, Segmented, Sheet } from '@/components/ui';
import { LanguageToggle } from '@/components/language-toggle';
import { RealtimeDot } from '@/components/domain';
import { toast } from '@/components/toast';
import { AccountCard } from '@/experiences/shared/AccountPage';
import type { Order, OrderStatus } from '@/types/domain';

function useServerClock(serverNow: string | undefined) {
  const offset = useRef(0);
  useEffect(() => {
    if (serverNow) offset.current = new Date(serverNow).getTime() - Date.now();
  }, [serverNow]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  return now + offset.current;
}

const LOOK = {
  new: { head: 'bg-info-tint text-info-ink', edge: 'border-info' },
  preparing: { head: 'bg-warn-tint text-warn-ink', edge: 'border-warn' },
  ready: { head: 'bg-ok-tint text-ok-ink', edge: 'border-ok' },
  cancelled: { head: 'bg-mute-tint text-mute-ink', edge: 'border-mute' },
  picked_up: { head: 'bg-mute-tint text-mute-ink', edge: 'border-mute' },
} as const;

function Ticket({ order, now, lateMinutes, onAction, busy, fresh }: { order: Order; now: number; lateMinutes: number; onAction: (o: Order) => void; busy: boolean; fresh: boolean }) {
  const { pick, s } = useI18n();
  const mins = Math.max(0, Math.floor((now - new Date(order.created_at).getTime()) / 60000));
  const late = order.status !== 'ready' && order.status !== 'cancelled' && mins >= lateMinutes;
  const cancelled = order.status === 'cancelled';
  const look = LOOK[order.status];
  return (
    <article className={cx('rise relative flex flex-col overflow-hidden rounded-[24px] border-2 bg-surface shadow-[var(--shadow-e1)]', look.edge, late ? 'late-pulse' : fresh && 'ring-new')}
      data-key={order.id} aria-label={`#${order.order_no}`}>
      <header className={cx('flex items-center justify-between gap-2 px-4 py-3', look.head)}>
        <div className="flex items-center gap-3">
          <span className="text-[46px] font-bold leading-[0.9]">{order.table_label}</span>
          <span className="whitespace-nowrap text-[16px] font-semibold leading-tight"><L k="table" inline /><span className="block text-[18px] font-bold">#{order.order_no}</span></span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5 whitespace-nowrap">
          {order.kitchen_changed_at && !cancelled && <span className="badge pop bg-custom text-custom-ink"><PencilCircle size={17} weight="fill" aria-hidden />{s('kit_changed')}</span>}
          <span className={cx('badge text-[17px]', late ? 'bg-bad text-white' : 'bg-white/80')}><Timer size={18} weight="bold" aria-hidden />{mins}′{late && ` ${s('kit_late')}`}</span>
        </div>
      </header>
      <ul className="flex flex-col gap-3 px-4 pt-4">
        {order.items.map((it) => {
          const changed = it.quantity !== it.ordered_quantity;
          return (
            <li key={it.id} className={cx('flex items-start gap-3', it.quantity === 0 && 'line-through opacity-50')}>
              <span className={cx('money flex h-11 min-w-12 shrink-0 items-center justify-center gap-1 rounded-2xl px-2 text-[23px] font-bold', changed ? 'bg-custom text-custom-ink' : 'bg-surface-2')}>
                {changed && <s className="text-[16px] opacity-60">{it.ordered_quantity}</s>}{it.quantity}
              </span>
              <span className="min-w-0 flex-1 pt-1">
                <DataName bn={it.item_name_bn} en={it.item_name_en} className="text-[22px] font-bold" secondaryClassName="text-[15px] font-medium text-ink-2" />
                {(it.customizations.length > 0 || it.note) && (
                  <span className="mt-1.5 flex flex-wrap gap-1.5">
                    {it.customizations.map((c) => <span key={c.key} className="chip-custom text-[17px]">{[pick(c.bn, c.en).primary, pick(c.bn, c.en).secondary].filter(Boolean).join(' · ')}</span>)}
                    {it.note && <span className="chip-custom text-[17px]">✎ {it.note}</span>}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {order.note && <p className="mx-4 mt-3 rounded-2xl bg-custom px-3 py-2 text-[18px] font-semibold text-custom-ink">✎ {order.note}</p>}
      <div className="mt-auto p-4">
        {order.status === 'new' && <Button size="xl" block className="justify-center" variant="warning" icon={Fire} label="start_preparing" loading={busy} onClick={() => onAction(order)} />}
        {order.status === 'preparing' && <Button size="xl" block className="justify-center" variant="success" icon={CheckCircle} label="mark_ready" loading={busy} onClick={() => onAction(order)} />}
        {order.status === 'ready' && <p className="text-center text-[16px] font-semibold text-ok"><L k="kit_waiting_pickup" inline /> · {order.created_by_name}</p>}
      </div>
      {cancelled && (
        <div className="absolute inset-0 flex items-center justify-center bg-brand-deep/60">
          <span className="pop flex items-center gap-2 rounded-[22px] bg-bad px-6 py-4 text-[26px] font-bold text-white"><XCircle size={32} weight="fill" aria-hidden /><L k="kit_cancelled" inline /></span>
        </div>
      )}
    </article>
  );
}

function Tickets({ children }: { children: ReactNode }) {
  const ref = useListMotion<HTMLDivElement>();
  return <div ref={ref} className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">{children}</div>;
}

const ALERT_MS = 20_000;

export function KitchenBoard() {
  const r = useRestaurant();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const { s } = useI18n();
  useWorkspaceRealtime(r.id, 'chef', me?.profile?.id);
  const wake = useWakeLock(true);
  const { data, isLoading, error, refetch } = useKitchenBoard(r.id);
  const now = useServerClock(data?.server_now);
  const [tab, setTab] = useState<'new' | 'preparing'>('new');
  const wide = useMediaQuery('(min-width: 1024px)');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [fresh, setFresh] = useState<Order[]>([]);   // orders that arrived while this screen is open
  const [hiddenCancelled, setHiddenCancelled] = useState<Set<string>>(new Set());
  const seen = useRef<Set<string> | null>(null);

  // A new order shows a moving banner, a ringing ticket and a vibration (deduped by id; the first load is quiet).
  useEffect(() => {
    if (!data) return;
    const incoming = data.orders.filter((o) => o.status === 'new');
    const arrived = seen.current ? incoming.filter((o) => !seen.current!.has(o.id)) : [];
    if (arrived.length) {
      setFresh((f) => [...f, ...arrived]);
      setTab('new');
      vibrate([200, 90, 200, 90, 320]);
      setTimeout(() => setFresh((f) => f.filter((x) => !arrived.some((y) => y.id === x.id))), ALERT_MS);
    }
    seen.current = new Set([...(seen.current ?? []), ...incoming.map((o) => o.id)]);
    // Cancelled overlays disappear after 5 s.
    for (const o of data.orders.filter((x) => x.status === 'cancelled' && !hiddenCancelled.has(x.id))) {
      setTimeout(() => setHiddenCancelled((h) => new Set(h).add(o.id)), 5000);
    }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const onEvent = useCallback((table: string, payload: { eventType: string; new: Record<string, any> }) => {
    if (table === 'notifications' && payload.eventType === 'INSERT' && ['order_changed', 'order_cancelled'].includes(payload.new.type)) vibrate([120, 60, 120]);
  }, []);
  useRealtimeEvent(onEvent as never);

  const move = async (o: Order) => {
    const to: OrderStatus = o.status === 'new' ? 'preparing' : 'ready';
    const fn = o.status === 'new' ? 'start_order_preparation' : 'mark_order_ready';
    const key = qk.kitchen(r.id);
    const prev = qc.getQueryData<typeof data>(key);
    setBusyId(o.id);
    haptic.tap();
    setFresh((f) => f.filter((x) => x.id !== o.id));
    qc.setQueryData<typeof data>(key, (d) => d && { ...d, orders: d.orders.map((x) => (x.id === o.id ? { ...x, status: to } : x)) });   // optimistic (kitchen only)
    try {
      await rpc(fn, { p_order_id: o.id });
      toast.show(to === 'preparing' ? 'kit_moved_preparing' : 'kit_moved_ready', 'success', { no: o.order_no }, {
        label: 'undo',
        run: async () => {
          try {
            await rpc('revert_order_status', { p_order_id: o.id });
          } catch (e) {
            toast.error(e);
          } finally {
            void qc.invalidateQueries({ queryKey: key });
          }
        },
      });
    } catch (e) {
      qc.setQueryData(key, prev);
      toast.error(e);
    } finally {
      setBusyId(null);
      void qc.invalidateQueries({ queryKey: key });
    }
  };

  const orders = (data?.orders ?? []).filter((o) => !(o.status === 'cancelled' && hiddenCancelled.has(o.id)));
  const byStatus = useMemo(() => ({
    new: orders.filter((o) => o.status === 'new' || (o.status === 'cancelled' && !o.preparing_at)),
    preparing: orders.filter((o) => o.status === 'preparing' || (o.status === 'cancelled' && !!o.preparing_at)),
    ready: orders.filter((o) => o.status === 'ready'),
  }), [orders]);
  const late = data?.late_minutes ?? 15;

  const column = (list: Order[]) => list.length ? (
    <Tickets>{list.map((o) => <Ticket key={o.id} order={o} now={now} lateMinutes={late} busy={busyId === o.id} fresh={fresh.some((f) => f.id === o.id)} onAction={(x) => void move(x)} />)}</Tickets>
  ) : <EmptyState icon={CookingPot} title="kit_no_orders" />;

  return (
    <div className="min-h-dvh pb-8">
      <header className="glass topbar">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center gap-2 px-4 py-1.5">
          <span className="max-sm:hidden"><IconTile icon={CookingPot} tone="food" /></span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[21px] font-bold leading-tight"><L k="kit_title" /></h1>
            <div className="truncate text-[14px] leading-tight text-ink-2">{r.display_name_bn || r.name}</div>
          </div>
          <RealtimeDot />
          {wake && <span className="badge hidden shrink-0 whitespace-nowrap bg-surface-2 xl:inline-flex"><Sun size={16} aria-hidden /><L k="kit_screen_on" inline /></span>}
          <LanguageToggle />
          <IconButton icon={Gear} label="nav_settings" onClick={() => setSettings(true)} />
        </div>
      </header>
      {fresh.length > 0 && (
        <button className="toast-in sticky top-[calc(64px+var(--safe-top))] z-20 flex min-h-16 w-full items-center justify-center gap-3 bg-food px-4 py-3 text-[22px] font-bold text-white shadow-[var(--shadow-e2)]" role="alert"
          onClick={() => { setTab('new'); setFresh([]); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
          <BellRinging size={32} weight="fill" className="bell shrink-0" aria-hidden />
          {fresh.length === 1 ? <L k="kit_new_order_one" vars={{ table: fresh[0].table_label }} inline /> : <L k="kit_new_orders" vars={{ n: fresh.length }} inline />}
        </button>
      )}
      {byStatus.ready.length > 0 && (
        <div className="no-scrollbar mx-auto flex max-w-7xl items-center gap-2 overflow-x-auto px-4 pt-3" aria-label={s('kit_waiting_pickup')}>
          <span className="badge shrink-0 bg-brand text-white"><CheckCircle size={17} weight="fill" aria-hidden /><L k="kit_waiting_pickup" inline /></span>
          {byStatus.ready.map((o) => (
            <span key={o.id} className="pop shrink-0 rounded-2xl bg-ok-tint px-3.5 py-1.5 text-[17px] font-bold text-ok-ink">#{o.order_no} · <L k="table_label_x" vars={{ label: o.table_label }} inline /></span>
          ))}
        </div>
      )}
      <main className="mx-auto max-w-7xl px-4 pt-4">
        {isLoading ? <LoadingList rows={3} /> : error ? <ErrorState error={error} onRetry={refetch} /> : (
          <>
            {!wide ? (
              <>
                <div className="mb-4"><Segmented value={tab} onChange={setTab} options={[{ value: 'new', label: 'kit_new', count: byStatus.new.length }, { value: 'preparing', label: 'kit_preparing', count: byStatus.preparing.length }]} /></div>
                {column(tab === 'new' ? byStatus.new : byStatus.preparing)}
              </>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <section><h2 className="mb-3 flex items-center gap-2 text-[22px] font-bold text-info-ink"><L k="kit_new" inline /><span className="badge bg-info-tint text-[17px]">{byStatus.new.length}</span></h2>{column(byStatus.new)}</section>
                <section><h2 className="mb-3 flex items-center gap-2 text-[22px] font-bold text-warn-ink"><L k="kit_preparing" inline /><span className="badge bg-warn-tint text-[17px]">{byStatus.preparing.length}</span></h2>{column(byStatus.preparing)}</section>
              </div>
            )}
          </>
        )}
      </main>
      <Sheet open={settings} onClose={() => setSettings(false)} title="nav_settings">
        <AccountCard />
      </Sheet>
    </div>
  );
}
