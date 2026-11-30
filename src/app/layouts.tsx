// Role layouts: glass bottom navigation on phones, side rail on tablets/desktop, realtime per workspace,
// ready banner + alerts for waiters, served-correction/due alerts for owners.
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { NavLink, Outlet, useMatches, useNavigate } from 'react-router';
import {
  Bell, ChartBar, ChefHat, CheckCircle, DotsThreeCircle, ForkKnife, Gear, House, ListChecks, Money as MoneyIcon, Receipt,
  Storefront, Table as TableIcon, UsersThree, CaretRight, Hourglass, QrCode, type Icon as PhIcon,
} from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useActiveWorkspace, useMe } from './session';
import { useWorkspaceRealtime, useRealtimeEvent } from '@/lib/realtime';
import { useActiveOrders, useNotifications } from '@/modules/api';
import { cx, OfflineNotice } from '@/components/ui';
import { toast } from '@/components/toast';
import { play, speak } from '@/lib/audio';
import { haptic } from '@/lib/device';
import { usePrefs } from './stores';
import { UpdatePrompt } from '@/pwa/UpdatePrompt';
import { env } from '@/lib/env';

type NavItem = { to: string; icon: PhIcon; label: MessageKey; end?: boolean; badge?: number; railOnly?: boolean };

function Nav({ items }: { items: NavItem[] }) {
  const { digits, s } = useI18n();
  const phoneItems = items.filter((i) => !i.railOnly);
  const link = (it: NavItem, rail: boolean) => (
    <NavLink key={it.to} to={it.to} end={it.end}
      className={({ isActive }) => cx(
        'relative flex items-center gap-1 rounded-2xl font-semibold transition-colors',
        rail ? 'min-h-12 flex-row px-3 py-2 text-[15px]' : 'min-h-14 flex-1 flex-col justify-center px-1 py-1 text-[12px]',
        isActive ? 'text-brand' : 'text-ink-2', rail && isActive && 'bg-brand-tint')}>
      {({ isActive }) => (
        <>
          <it.icon size={rail ? 24 : 26} weight={isActive ? 'fill' : 'regular'} aria-hidden />
          <span className={cx('leading-tight', !rail && 'text-center')}><L k={it.label} inline={rail} /></span>
          {!!it.badge && (
            <span className={cx('badge bg-ok text-white', rail ? 'ml-auto' : 'absolute right-[calc(50%-26px)] top-0')}>{digits(String(it.badge))}</span>
          )}
        </>
      )}
    </NavLink>
  );
  return (
    <>
      <nav className="glass fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-1 rounded-none border-y-0 border-l-0 p-3 pt-[calc(16px+var(--safe-top))] lg:flex no-print" aria-label={s('nav_main')}>
        <div className="mb-3 px-2 text-[17px] font-extrabold text-brand"><L k="app_name" inline /></div>
        {items.map((i) => link(i, true))}
      </nav>
      <nav className="glass bottombar flex lg:hidden no-print" aria-label={s('nav_main')}>
        <div className="mx-auto flex w-full max-w-xl gap-1 px-2 pt-1">{phoneItems.map((i) => link(i, false))}</div>
      </nav>
    </>
  );
}

function Banners() {
  const { data: me } = useMe();
  const banner = me?.system?.maintenance_banner;
  return (
    <>
      {env.isDemo && <div className="bg-warn px-3 py-1 text-center text-[13px] font-bold text-white no-print"><L k="demo_ribbon" inline /></div>}
      {banner && <div className="bg-info-tint px-3 py-2 text-center text-[14px] font-semibold text-info-ink no-print" role="status">{banner}</div>}
    </>
  );
}

function Shell({ items, children }: { items: NavItem[]; children?: ReactNode }) {
  const matches = useMatches();
  const hideNav = matches.some((m) => (m.handle as { hideNav?: boolean } | undefined)?.hideNav);
  return (
    <div className={cx('min-h-dvh', !hideNav && 'lg:pl-60')}>
      <Banners />
      {children}
      <OfflineNotice />
      <Outlet />
      {!hideNav && <Nav items={items} />}
      <UpdatePrompt />
    </div>
  );
}

export function AdminLayout() {
  const items: NavItem[] = [
    { to: '/admin', icon: ChartBar, label: 'nav_dashboard', end: true },
    { to: '/admin/restaurants', icon: Storefront, label: 'nav_restaurants' },
    { to: '/admin/fees', icon: MoneyIcon, label: 'nav_fees' },
    { to: '/admin/settings', icon: Gear, label: 'nav_settings', railOnly: true },
    { to: '/admin/more', icon: DotsThreeCircle, label: 'nav_more' },
  ];
  return <Shell items={items} />;
}

// ───────────── Owner ─────────────
function OwnerAlerts({ rid, uid }: { rid: string; uid: string }) {
  const onEvent = useCallback((table: string, payload: { eventType: string; new: Record<string, any> }) => {
    if (table !== 'notifications' || payload.eventType !== 'INSERT') return;
    const n = payload.new;
    const key = n.type === 'served_correction' ? 'ntf_served_correction' : n.type === 'due_created' ? 'ntf_due_created' : n.type === 'bill_voided' ? 'ntf_bill_voided' : null;
    if (!key) return;
    play('changed');
    toast.show(key as MessageKey, 'warning', { no: n.payload?.order_no ?? n.payload?.bill_no, amount: n.payload?.amount });
  }, []);
  useRealtimeEvent(onEvent as never);
  void rid; void uid;
  return null;
}

export function OwnerLayout() {
  const ws = useActiveWorkspace();
  const { data: me } = useMe();
  const rid = ws?.kind === 'restaurant' ? ws.id : null;
  useWorkspaceRealtime(rid, 'owner', me?.profile?.id);
  const items: NavItem[] = [
    { to: '/owner', icon: House, label: 'nav_home', end: true },
    { to: '/owner/sales', icon: ChartBar, label: 'nav_sales' },
    { to: '/owner/tables', icon: TableIcon, label: 'nav_tables' },
    { to: '/owner/menu', icon: ForkKnife, label: 'nav_menu' },
    { to: '/owner/staff', icon: UsersThree, label: 'nav_staff', railOnly: true },
    { to: '/owner/direct-sale/new', icon: Receipt, label: 'nav_direct_sale', railOnly: true },
    { to: '/owner/dues', icon: Hourglass, label: 'nav_dues', railOnly: true },
    { to: '/owner/qr', icon: QrCode, label: 'nav_qr', railOnly: true },
    { to: '/owner/settings', icon: Gear, label: 'nav_settings', railOnly: true },
    { to: '/owner/more', icon: DotsThreeCircle, label: 'nav_more' },
  ];
  return <Shell items={items}>{rid && me?.profile && <OwnerAlerts rid={rid} uid={me.profile.id} />}</Shell>;
}

// ───────────── Waiter: ready banner + alerts (FR-WTR-02, FR-NOT-01/02) ─────────────
function ReadyBanner({ rid }: { rid: string }) {
  const { data } = useActiveOrders(rid);
  const navigate = useNavigate();
  const ready = (data?.orders ?? []).filter((o) => o.status === 'ready');
  const matches = useMatches();
  const onReadyScreen = matches.some((m) => m.pathname === '/waiter/ready');
  if (!ready.length || onReadyScreen) return null;
  return (
    <button onClick={() => navigate('/waiter/ready')} className="glass fade-in sticky top-0 z-40 flex w-full items-center gap-3 rounded-none border-x-0 bg-ok-tint px-4 py-3 text-left text-ok-ink no-print">
      <CheckCircle size={28} weight="fill" className="text-ok" aria-hidden />
      <span className="flex-1 text-[17px] font-bold">
        {ready.length === 1 ? <L k="ready_single" vars={{ no: ready[0].order_no, table: ready[0].table_label }} inline /> : <L k="ready_banner" vars={{ n: ready.length }} inline />}
      </span>
      <CaretRight size={24} aria-hidden />
    </button>
  );
}

function WaiterAlerts({ uid }: { uid: string }) {
  const voice = usePrefs((s) => s.voice);
  const seen = useRef(new Set<string>());
  const onEvent = useCallback((table: string, payload: { eventType: string; new: Record<string, any>; old: Record<string, any> }) => {
    if (table !== 'notifications') return;
    const n = payload.new;
    if (!n || n.recipient_id !== uid || n.type !== 'order_ready') return;
    if (payload.eventType === 'INSERT' && !seen.current.has(n.id)) {
      seen.current.add(n.id);
      play('ready');
      haptic.ready();
      if (voice) speak(`অর্ডার ${n.payload?.order_no} তৈরি, টেবিল ${n.payload?.table_label}`, `Order ${n.payload?.order_no} ready, table ${n.payload?.table_label}`);
    }
    if (payload.eventType === 'UPDATE' && n.resolved_at && n.payload?.picked_up_by && n.payload.picked_up_by !== uid && n.payload?.resolution === 'picked_up') {
      toast.info('picked_up_by_toast', { name: n.payload.picked_up_by_name });
    }
  }, [uid, voice]);
  useRealtimeEvent(onEvent as never);
  return null;
}

export function WaiterLayout() {
  const ws = useActiveWorkspace();
  const { data: me } = useMe();
  const rid = ws?.kind === 'restaurant' ? ws.id : '';
  useWorkspaceRealtime(rid || null, 'waiter', me?.profile?.id);
  const { data: orders } = useActiveOrders(rid);
  const { data: inbox } = useNotifications(rid, me?.profile?.id, ['order_ready']);
  const readyCount = useMemo(() => (orders?.orders ?? []).filter((o) => o.status === 'ready').length, [orders]);
  // Fallback alert when realtime is down: a new ready notification appears via polling.
  const lastInbox = useRef<number | null>(null);
  useEffect(() => {
    const n = inbox?.length ?? 0;
    if (lastInbox.current !== null && n > lastInbox.current) {
      play('ready');
      haptic.ready();
    }
    lastInbox.current = n;
  }, [inbox?.length]);
  const items: NavItem[] = [
    { to: '/waiter', icon: TableIcon, label: 'nav_tables', end: true },
    { to: '/waiter/ready', icon: Bell, label: 'nav_ready', badge: readyCount },
    { to: '/waiter/orders', icon: ListChecks, label: 'nav_orders' },
    { to: '/waiter/more', icon: DotsThreeCircle, label: 'nav_more' },
  ];
  return (
    <Shell items={items}>
      {rid && <ReadyBanner rid={rid} />}
      {me?.profile && <WaiterAlerts uid={me.profile.id} />}
    </Shell>
  );
}

export function KitchenLayout() {
  useEffect(() => {
    const root = document.documentElement;
    const prefs = usePrefs.getState();
    if (prefs.theme === 'system') {
      root.dataset.forceTheme = 'dark';
      root.dataset.theme = 'dark';
    }
    return () => {
      delete root.dataset.forceTheme;
    };
  }, []);
  return (
    <div className="min-h-dvh">
      <Banners />
      <Outlet />
      <UpdatePrompt />
    </div>
  );
}

export { ChefHat };
