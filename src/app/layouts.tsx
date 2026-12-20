// Role layouts: floating bottom navigation on phones, side rail on desktop, realtime per workspace,
// ready banner + alerts for waiters, served-correction/due alerts for owners.
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useMatches } from 'react-router';
import {
  Bell, BellRinging, CaretRight, ChartBar, ForkKnife, Gear, House, ListChecks, Money as MoneyIcon, Storefront, Table as TableIcon, type Icon as PhIcon,
} from '@phosphor-icons/react';
import { directionTo, useNav } from '@/lib/nav';
import { L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useActiveWorkspace, useMe } from './session';
import { useWorkspaceRealtime, useRealtimeEvent } from '@/lib/realtime';
import { useActiveOrders, useNotifications } from '@/modules/api';
import { cx, OfflineNotice } from '@/components/ui';
import { toast } from '@/components/toast';
import { haptic } from '@/lib/device';
import { preloadScreens } from './screens';
import { UpdatePrompt } from '@/pwa/UpdatePrompt';
import { env } from '@/lib/env';

type NavItem = { to: string; icon: PhIcon; label: MessageKey; end?: boolean; badge?: number };

const isActive = (it: NavItem, path: string) => path === it.to || (!it.end && path.startsWith(`${it.to}/`));

function Nav({ items }: { items: NavItem[] }) {
  const { s } = useI18n();
  const path = useLocation().pathname;
  const go = (it: NavItem) => {
    haptic.tap();
    document.documentElement.dataset.nav = directionTo(it.to, path);
  };
  const at = items.findIndex((i) => isActive(i, path));
  return (
    <>
      <nav className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-1 border-r border-line bg-surface p-3 pt-[calc(18px+var(--safe-top))] lg:flex no-print" aria-label={s('nav_main')}>
        <div className="mb-4 flex items-center gap-2.5 px-2 text-[19px] font-bold">
          <img src="/favicon.svg" alt="" width={34} height={34} />Restaurant OS
        </div>
        {items.map((it) => {
          const on = isActive(it, path);
          return (
            <NavLink key={it.to} to={it.to} end={it.end} viewTransition onClick={() => go(it)}
              className={cx('flex min-h-12 items-center gap-3 rounded-2xl px-3 py-2 text-[16px] font-semibold transition-colors duration-300', on ? 'bg-brand-tint text-brand' : 'text-ink-2 hover:bg-surface-2')}>
              <it.icon size={24} weight={on ? 'fill' : 'regular'} aria-hidden /><L k={it.label} inline />
              {!!it.badge && <span key={it.badge} className="badge pop ml-auto bg-food text-white">{it.badge}</span>}
            </NavLink>
          );
        })}
      </nav>
      <nav className="glass bottomnav lg:hidden no-print" aria-label={s('nav_main')}>
        <div className="bottomnav-track" style={{ '--n': items.length, '--i': Math.max(at, 0) } as React.CSSProperties}>
          <span className="bottomnav-pill" style={{ opacity: at < 0 ? 0 : 1 }} aria-hidden />
          {items.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end} viewTransition onClick={() => go(it)}>
              <span className="ico"><it.icon size={25} weight={isActive(it, path) ? 'fill' : 'regular'} aria-hidden /></span>
              <L k={it.label} className="items-center" />
              {!!it.badge && <span key={it.badge} className="badge pop absolute left-[calc(50%+8px)] -top-1 bg-food px-2 text-white">{it.badge}</span>}
            </NavLink>
          ))}
        </div>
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
    <div className={cx('app-shell min-h-dvh', !hideNav && 'has-nav lg:pl-60')}>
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
  useEffect(() => preloadScreens('admin'), []);
  const items: NavItem[] = [
    { to: '/admin', icon: ChartBar, label: 'nav_dashboard', end: true },
    { to: '/admin/restaurants', icon: Storefront, label: 'nav_restaurants' },
    { to: '/admin/fees', icon: MoneyIcon, label: 'nav_fees' },
    { to: '/admin/settings', icon: Gear, label: 'nav_settings' },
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
    toast.show(key as MessageKey, 'warning', { no: n.payload?.order_no ?? n.payload?.bill_no, amount: n.payload?.amount });
  }, []);
  useRealtimeEvent(onEvent as never);
  void rid; void uid;
  return null;
}

export function OwnerLayout() {
  useEffect(() => preloadScreens('owner'), []);
  const ws = useActiveWorkspace();
  const { data: me } = useMe();
  const rid = ws?.kind === 'restaurant' ? ws.id : null;
  useWorkspaceRealtime(rid, 'owner', me?.profile?.id);
  const items: NavItem[] = [
    { to: '/owner', icon: House, label: 'nav_home', end: true },
    { to: '/owner/sales', icon: ChartBar, label: 'nav_sales' },
    { to: '/owner/tables', icon: TableIcon, label: 'nav_tables' },
    { to: '/owner/menu', icon: ForkKnife, label: 'nav_menu' },
    { to: '/owner/settings', icon: Gear, label: 'nav_settings' },
  ];
  return <Shell items={items}>{rid && me?.profile && <OwnerAlerts rid={rid} uid={me.profile.id} />}</Shell>;
}

// ───────────── Waiter: ready banner + alerts (FR-WTR-02, FR-NOT-01/02) ─────────────
function ReadyBanner({ rid }: { rid: string }) {
  const { data } = useActiveOrders(rid);
  const navigate = useNav();
  const ready = (data?.orders ?? []).filter((o) => o.status === 'ready');
  const matches = useMatches();
  const onReadyScreen = matches.some((m) => m.pathname === '/waiter/ready');
  if (!ready.length || onReadyScreen) return null;
  return (
    <button onClick={() => navigate('/waiter/ready')} className="rise flex min-h-14 w-full items-center gap-3 bg-brand px-4 py-2.5 text-left text-white no-print">
      <BellRinging size={26} weight="fill" className="bell" aria-hidden />
      <span className="flex-1 text-[17px] font-bold leading-tight">
        {ready.length === 1 ? <L k="ready_single" vars={{ no: ready[0].order_no, table: ready[0].table_label }} inline /> : <L k="ready_banner" vars={{ n: ready.length }} inline />}
      </span>
      <CaretRight size={20} weight="bold" aria-hidden />
    </button>
  );
}

function WaiterAlerts({ uid }: { uid: string }) {
  const seen = useRef(new Set<string>());
  const onEvent = useCallback((table: string, payload: { eventType: string; new: Record<string, any>; old: Record<string, any> }) => {
    if (table !== 'notifications') return;
    const n = payload.new;
    if (!n || n.recipient_id !== uid || n.type !== 'order_ready') return;
    if (payload.eventType === 'INSERT' && !seen.current.has(n.id)) {
      seen.current.add(n.id);
      haptic.ready();
    }
    if (payload.eventType === 'UPDATE' && n.resolved_at && n.payload?.picked_up_by && n.payload.picked_up_by !== uid && n.payload?.resolution === 'picked_up') {
      toast.info('picked_up_by_toast', { name: n.payload.picked_up_by_name });
    }
  }, [uid]);
  useRealtimeEvent(onEvent as never);
  return null;
}

export function WaiterLayout() {
  useEffect(() => preloadScreens('waiter'), []);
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
      haptic.ready();
    }
    lastInbox.current = n;
  }, [inbox?.length]);
  const items: NavItem[] = [
    { to: '/waiter', icon: TableIcon, label: 'nav_tables', end: true },
    { to: '/waiter/ready', icon: Bell, label: 'nav_ready', badge: readyCount },
    { to: '/waiter/orders', icon: ListChecks, label: 'nav_orders' },
    { to: '/waiter/settings', icon: Gear, label: 'nav_settings' },
  ];
  return (
    <Shell items={items}>
      {rid && <ReadyBanner rid={rid} />}
      {me?.profile && <WaiterAlerts uid={me.profile.id} />}
    </Shell>
  );
}

export function KitchenLayout() {
  return (
    <div className="app-shell min-h-dvh">
      <Banners />
      <Outlet />
      <UpdatePrompt />
    </div>
  );
}
