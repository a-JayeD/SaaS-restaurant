// S-KIT-01/02: kitchen board. Big high-contrast tickets, exactly one primary action each, 15-second undo,
// chime + optional Bangla voice for new orders, changed/cancelled visuals, late indicator, wake lock.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle, CookingPot, Fire, Gear, PencilCircle, SignOut, SpeakerHigh, SpeakerSlash, Timer, XCircle, Sun } from '@phosphor-icons/react';
import { DataName, L, useI18n } from '@/i18n/i18n';
import { signOut, useMe, useRestaurant } from '@/app/session';
import { usePrefs } from '@/app/stores';
import { qk, useKitchenBoard } from '@/modules/api';
import { useRealtimeEvent, useWorkspaceRealtime } from '@/lib/realtime';
import { useMediaQuery, useWakeLock } from '@/lib/device';
import { isAudioUnlocked, play, speak, unlockAudio } from '@/lib/audio';
import { rpc } from '@/lib/rpc';
import { AppError } from '@/lib/errors';
import { Button, cx, ErrorState, LoadingList, Segmented, Sheet, Switch } from '@/components/ui';
import { RealtimeDot } from '@/components/domain';
import { toast } from '@/components/toast';
import { PreferencesCard } from '@/experiences/shared/MorePage';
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

function Ticket({ order, now, lateMinutes, onAction, busy }: { order: Order; now: number; lateMinutes: number; onAction: (o: Order) => void; busy: boolean }) {
  const { digits } = useI18n();
  const mins = Math.max(0, Math.floor((now - new Date(order.created_at).getTime()) / 60000));
  const late = order.status !== 'ready' && order.status !== 'cancelled' && mins >= lateMinutes;
  const cancelled = order.status === 'cancelled';
  const border = cancelled ? 'border-mute' : order.status === 'new' ? 'border-info' : order.status === 'preparing' ? 'border-warn' : 'border-ok';
  return (
    <article className={cx('frost relative flex flex-col border-2 p-4 fade-in', border, late && 'late-pulse')} aria-label={`#${order.order_no}`}>
      <header className="mb-3 flex items-start justify-between gap-2">
        <div>
          <div className="text-[18px] font-bold text-ink-2">#{digits(String(order.order_no))} · <L k="table" inline /></div>
          <div className="text-[40px] font-extrabold leading-none tracking-tight">{digits(order.table_label)}</div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={cx('badge text-[15px]', late ? 'bg-warn text-[#1F1300]' : 'bg-surface-2')}><Timer size={16} aria-hidden />{digits(String(mins))}′</span>
          {late && <span className="badge bg-warn-tint text-warn-ink"><L k="kit_late" inline /></span>}
          {order.kitchen_changed_at && !cancelled && <span className="badge bg-warn-tint text-warn-ink"><PencilCircle size={16} aria-hidden /><L k="kit_changed" inline /></span>}
        </div>
      </header>
      <ul className="flex flex-col gap-2">
        {order.items.map((it) => {
          const changed = it.quantity !== it.ordered_quantity;
          return (
            <li key={it.id} className={cx('text-[22px] font-semibold leading-snug', it.quantity === 0 && 'line-through opacity-50')}>
              <DataName bn={it.item_name_bn} en={it.item_name_en} secondaryClassName="block text-[15px] font-medium text-ink-2" />
              <span className="ml-1 text-[24px] font-extrabold">× {changed ? <><s className="opacity-50">{digits(String(it.ordered_quantity))}</s> {digits(String(it.quantity))}</> : digits(String(it.quantity))}</span>
              {(it.customizations.length > 0 || it.note) && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {it.customizations.map((c) => <span key={c.key} className="chip-custom text-[17px]">{c.bn} · {c.en}</span>)}
                  {it.note && <span className="chip-custom text-[17px]">✎ {it.note}</span>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {order.note && <p className="mt-3 rounded-xl bg-custom px-3 py-2 text-[18px] font-semibold text-custom-ink">✎ {order.note}</p>}
      <div className="mt-auto pt-4">
        {order.status === 'new' && <Button size="xl" block variant="warning" icon={Fire} label="start_preparing" loading={busy} onClick={() => onAction(order)} />}
        {order.status === 'preparing' && <Button size="xl" block variant="success" icon={CheckCircle} label="mark_ready" loading={busy} onClick={() => onAction(order)} />}
        {order.status === 'ready' && <p className="text-center text-[15px] font-semibold text-ok"><L k="kit_waiting_pickup" inline /> · {order.created_by_name}</p>}
      </div>
      {cancelled && (
        <div className="absolute inset-0 flex items-center justify-center rounded-[20px] bg-black/60">
          <span className="flex items-center gap-2 rounded-2xl bg-bad px-5 py-3 text-[26px] font-extrabold text-white"><XCircle size={32} weight="fill" aria-hidden /><L k="kit_cancelled" inline /></span>
        </div>
      )}
    </article>
  );
}

export function KitchenBoard() {
  const r = useRestaurant();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const prefs = usePrefs();
  const { p } = useI18n();
  useWorkspaceRealtime(r.id, 'chef', me?.profile?.id);
  const wake = useWakeLock(true);
  const { data, isLoading, error, refetch } = useKitchenBoard(r.id);
  const now = useServerClock(data?.server_now);
  const [tab, setTab] = useState<'new' | 'preparing'>('new');
  const wide = useMediaQuery('(min-width: 1024px)');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [soundReady, setSoundReady] = useState(isAudioUnlocked());
  const [hiddenCancelled, setHiddenCancelled] = useState<Set<string>>(new Set());
  const seen = useRef<Set<string> | null>(null);

  // New-order chime + optional voice (deduped by id; first load is silent).
  useEffect(() => {
    if (!data) return;
    const ids = new Set(data.orders.filter((o) => o.status === 'new').map((o) => o.id));
    if (seen.current) {
      const fresh = data.orders.filter((o) => o.status === 'new' && !seen.current!.has(o.id));
      if (fresh.length) {
        play('newOrder');
        if (prefs.voice) speak(`নতুন অর্ডার, টেবিল ${fresh[0].table_label}`, `New order, table ${fresh[0].table_label}`);
      }
    }
    seen.current = new Set([...(seen.current ?? []), ...ids]);
    // Cancelled overlays disappear after 5 s.
    for (const o of data.orders.filter((x) => x.status === 'cancelled' && !hiddenCancelled.has(x.id))) {
      setTimeout(() => setHiddenCancelled((s) => new Set(s).add(o.id)), 5000);
    }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const onEvent = useCallback((table: string, payload: { eventType: string; new: Record<string, any> }) => {
    if (table === 'notifications' && payload.eventType === 'INSERT') {
      if (payload.new.type === 'order_changed' || payload.new.type === 'order_cancelled') play('changed');
    }
  }, []);
  useRealtimeEvent(onEvent as never);

  const move = async (o: Order) => {
    const to: OrderStatus = o.status === 'new' ? 'preparing' : 'ready';
    const fn = o.status === 'new' ? 'start_order_preparation' : 'mark_order_ready';
    const key = qk.kitchen(r.id);
    const prev = qc.getQueryData<typeof data>(key);
    setBusyId(o.id);
    qc.setQueryData<typeof data>(key, (d) => d && { ...d, orders: d.orders.map((x) => (x.id === o.id ? { ...x, status: to } : x)) });   // optimistic (kitchen only)
    try {
      await rpc(fn, { p_order_id: o.id });
      play('success');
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
      if (!(e instanceof AppError && e.code === 'ORDER_STATUS_CONFLICT')) toast.error(e);
      else toast.error(e);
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
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
      {list.map((o) => <Ticket key={o.id} order={o} now={now} lateMinutes={late} busy={busyId === o.id} onAction={(x) => void move(x)} />)}
    </div>
  ) : <p className="py-10 text-center text-[19px] text-ink-2"><L k="kit_no_orders" /></p>;

  return (
    <div className="min-h-dvh pb-8" onPointerDown={() => { unlockAudio(); setSoundReady(true); }}>
      <header className="glass topbar">
        <div className="mx-auto flex min-h-14 max-w-7xl items-center gap-2 px-3 py-1">
          <CookingPot size={28} weight="fill" className="shrink-0 text-warn" aria-hidden />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[19px] font-bold leading-tight"><L k="kit_title" inline /></h1>
            <div className="truncate text-[13px] text-ink-2">{r.display_name_bn || r.name}</div>
          </div>
          <RealtimeDot />
          {wake && <span className="badge hidden bg-surface-2 sm:inline-flex"><Sun size={16} aria-hidden /><L k="kit_screen_on" inline /></span>}
          <span className={cx('badge', prefs.sound && soundReady ? 'bg-ok-tint text-ok-ink' : 'bg-warn-tint text-warn-ink')} title={p(prefs.sound && soundReady ? 'sound_on' : 'sound_off').en}>
            {prefs.sound && soundReady ? <SpeakerHigh size={18} aria-hidden /> : <SpeakerSlash size={18} aria-hidden />}
            <span className="hidden sm:inline"><L k={prefs.sound && soundReady ? 'sound_on' : 'sound_off'} inline /></span>
          </span>
          <Button variant="neutral" icon={Gear} className="min-h-12 shrink-0 px-3" aria-label={p('kit_settings').bn} onClick={() => setSettings(true)}>
            <span className="hidden text-[15px] sm:inline"><L k="kit_settings" inline /></span>
          </Button>
        </div>
      </header>
      {!soundReady && prefs.sound && (
        <button className="w-full bg-warn px-4 py-3 text-center text-[17px] font-bold text-[#1F1300]" onClick={() => { unlockAudio(); setSoundReady(true); play('success'); }}>
          <L k="kit_tap_sound" inline />
        </button>
      )}
      {byStatus.ready.length > 0 && (
        <div className="no-scrollbar mx-auto flex max-w-7xl gap-2 overflow-x-auto px-3 pt-3" aria-label={p('kit_waiting_pickup').en}>
          <span className="badge shrink-0 self-center bg-ok-tint text-ok-ink"><CheckCircle size={16} aria-hidden /><L k="kit_waiting_pickup" inline /></span>
          {byStatus.ready.map((o) => (
            <span key={o.id} className="shrink-0 rounded-xl border-2 border-ok px-3 py-1 text-[17px] font-bold">#{o.order_no} · <L k="table_label_x" vars={{ label: o.table_label }} inline /></span>
          ))}
        </div>
      )}
      <main className="mx-auto max-w-7xl px-3 pt-3">
        {isLoading ? <LoadingList rows={3} /> : error ? <ErrorState error={error} onRetry={refetch} /> : (
          <>
            {!wide ? (
              <>
                <div className="mb-3">
                  <Segmented value={tab} onChange={setTab} options={[{ value: 'new', label: 'kit_new' }, { value: 'preparing', label: 'kit_preparing' }]} />
                  <p className="mt-1 text-center text-[14px] text-ink-2">{byStatus.new.length} · {byStatus.preparing.length}</p>
                </div>
                {column(tab === 'new' ? byStatus.new : byStatus.preparing)}
              </>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <section><h2 className="mb-2 text-[20px] font-bold text-info"><L k="kit_new" inline /> ({byStatus.new.length})</h2>{column(byStatus.new)}</section>
                <section><h2 className="mb-2 text-[20px] font-bold text-warn"><L k="kit_preparing" inline /> ({byStatus.preparing.length})</h2>{column(byStatus.preparing)}</section>
              </div>
            )}
          </>
        )}
      </main>
      <Sheet open={settings} onClose={() => setSettings(false)} title="kit_settings">
        <Switch label="sound" checked={prefs.sound} onChange={(v) => prefs.set({ sound: v })} />
        <Switch label="voice" checked={prefs.voice} onChange={(v) => prefs.set({ voice: v })} />
        <Button variant="neutral" icon={SpeakerHigh} label="sound_test" onClick={() => { play('newOrder'); if (prefs.voice) speak('নতুন অর্ডার, টেবিল চার', 'New order, table four'); }} />
        <div className="mt-4"><PreferencesCard /></div>
        <Button className="mt-4" variant="danger" size="lg" block icon={SignOut} label="logout" onClick={async () => { await signOut(); navigate('/login', { replace: true }); }} />
      </Sheet>
    </div>
  );
}
