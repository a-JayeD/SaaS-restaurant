// S-OWN-01: money-first dashboard for the current business day (FR-OWN-RPT-01), alerts, setup checklist, activity.
import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell, CheckCircle, Circle, ClipboardText, ForkKnife, Hamburger, HandCoins, Hourglass, QrCode, Receipt, Storefront, UsersThree, Wrench,
} from '@phosphor-icons/react';
import { useNav } from '@/lib/nav';
import { L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useMe, useRestaurant } from '@/app/session';
import { markNotificationsRead, qk, useManageTables, useMenu, useNotifications, useSalesSummary, useSettings } from '@/modules/api';
import { Button, Card, CountUp, ErrorState, IconTile, KpiCard, ListRow, Money, Page, QuickTile, SectionTitle, Skeleton, TopBar } from '@/components/ui';
import { RealtimeDot } from '@/components/domain';
import { rpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';

type Activity = { type: string; at: string; order_no?: number; bill_no?: number; table_label?: string; amount?: number; actor_name?: string; bill_id?: string; method?: string; source?: string };

export function OwnerHome() {
  const r = useRestaurant();
  const { data: me } = useMe();
  const navigate = useNav();
  const qc = useQueryClient();
  const { date, time, money } = useI18n();
  const summary = useSalesSummary(r.id, null, null, { refetchInterval: 60_000 });
  const activity = useQuery({ queryKey: ['r', r.id, 'dashboard', 'activity'], queryFn: () => rpc<Activity[]>('report_recent_activity', { p_restaurant_id: r.id, p_limit: 12 }) });
  const alerts = useNotifications(r.id, me?.profile?.id, ['served_correction', 'due_created', 'bill_voided']);
  const s = summary.data;

  // Setup checklist (W-20)
  const tables = useManageTables(r.id);
  const menu = useMenu(r.id);
  const settings = useSettings(r.id);
  const pin = useQuery({ queryKey: ['r', r.id, 'pin-status'], queryFn: () => rpc<{ is_set: boolean }>('get_approval_pin_status', { p_restaurant_id: r.id }) });
  const staff = useQuery({
    queryKey: qk.staff(r.id),
    queryFn: async () => (await supabase.from('restaurant_memberships').select('id, role, status').eq('restaurant_id', r.id)).data ?? [],
  });
  const steps = useMemo(() => {
    const roles = new Set((staff.data ?? []).filter((m) => m.status === 'active').map((m) => m.role));
    const list: Array<{ k: MessageKey; done: boolean; to: string }> = [
      { k: 'own_setup_tables', done: (tables.data ?? []).length > 0, to: '/owner/tables/manage' },
      { k: 'own_setup_categories', done: (menu.data?.categories ?? []).length > 0, to: '/owner/menu' },
      { k: 'own_setup_items', done: (menu.data?.items ?? []).length >= 3, to: '/owner/menu' },
      { k: 'own_setup_staff', done: roles.has('waiter') && roles.has('chef'), to: '/owner/staff' },
      { k: 'own_setup_template', done: localStorage.getItem(`ros-template-chosen:${r.id}`) === '1' || (settings.data?.menu_template_key ?? 'modern_cards') !== 'modern_cards', to: '/owner/menu/templates' },
      { k: 'own_setup_pin', done: !!pin.data?.is_set, to: '/owner/settings/pin' },
      { k: 'own_setup_qr', done: localStorage.getItem(`ros-qr-done:${r.id}`) === '1', to: '/owner/qr' },
    ];
    return list;
  }, [tables.data, menu.data, staff.data, settings.data, pin.data, r.id]);
  const setupDone = steps.every((x) => x.done);
  const loadingSetup = tables.isLoading || menu.isLoading || staff.isLoading || pin.isLoading;

  const doneSteps = steps.filter((x) => x.done).length;
  const collectedPct = s && Number(s.billed_sales) > 0 ? Math.min(100, Math.round((Number(s.collected) / Number(s.billed_sales)) * 100)) : 0;

  return (
    <>
      <TopBar titleNode={r.display_name_bn || r.name} subtitle={s ? date(s.current_business_date) : undefined} right={<RealtimeDot />} />
      <Page wide className="stagger">
        {summary.error ? <ErrorState error={summary.error} onRetry={summary.refetch} /> : (
          <>
            <button onClick={() => navigate('/owner/sales')} className="hero press block w-full p-5 text-left sm:p-7">
              <span className="text-[17px] font-semibold text-white/85"><L k="own_today_sales" inline /></span>
              <span className="money mt-1 block text-[46px] font-bold leading-none sm:text-[60px]">{s ? <CountUp value={Number(s.billed_sales)} format={money} /> : '৳ …'}</span>
              <span className="mt-5 block h-2.5 overflow-hidden rounded-full bg-white/20" aria-hidden>
                {s && <span className="bar-fill block h-full rounded-full bg-lime" style={{ width: `${collectedPct}%` }} />}
              </span>
              <span className="mt-2.5 flex items-center justify-between gap-3 text-[16px] font-semibold">
                <span><L k="own_today_collected" inline /></span>
                <span className="money text-lime">{s ? money(s.collected) : ''}</span>
              </span>
            </button>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
              <KpiCard label="own_occupied" icon={ForkKnife} tone="bad" onClick={() => navigate('/owner/tables')}
                value={s ? <><CountUp value={s.occupied_tables} format={String} /><span className="text-[19px] text-ink-3"> / {s.total_tables}</span></> : <Skeleton className="h-7 w-16" />} />
              <KpiCard label="own_orders_today" icon={ClipboardText} tone="info" onClick={() => navigate('/owner/sales?tab=creator')} value={s ? <CountUp value={s.orders} format={String} /> : <Skeleton className="h-7 w-14" />} />
              <KpiCard label="nav_open_bills" icon={Receipt} tone="warn" onClick={() => navigate('/owner/bills/open')}
                value={s ? money(s.open_bills_amount) : <Skeleton className="h-7 w-24" />} sub={s && s.open_bills > 0 ? <L k="bills_count" vars={{ n: s.open_bills }} inline /> : null} />
              <KpiCard label="own_outstanding_dues" icon={Hourglass} tone="due" onClick={() => navigate('/owner/dues')}
                value={s ? money(s.outstanding_dues) : <Skeleton className="h-7 w-24" />} sub={s && s.open_dues_count > 0 ? <L k="open_dues_n" vars={{ n: s.open_dues_count }} inline /> : null} />
            </div>
          </>
        )}

        <SectionTitle k="own_quick_actions" />
        <div className="grid grid-cols-4 gap-2.5">
          <QuickTile icon={Hamburger} tone="food" label="qa_add_food" onClick={() => navigate('/owner/menu/library')} />
          <QuickTile icon={UsersThree} tone="info" label="nav_staff" onClick={() => navigate('/owner/staff')} />
          <QuickTile icon={QrCode} tone="brand" label="nav_qr" onClick={() => navigate('/owner/qr')} />
          <QuickTile icon={Wrench} tone="warn" label="nav_corrections" onClick={() => navigate('/owner/corrections')} />
        </div>

        {(alerts.data?.length ?? 0) > 0 && (
          <>
            <SectionTitle k="own_alerts" right={<Button variant="ghost" label="mark_read" onClick={async () => { await markNotificationsRead(alerts.data!.map((a) => a.id)); void qc.invalidateQueries({ queryKey: qk.notifications(r.id) }); }} />} />
            <Card className="py-1">
              {alerts.data!.map((a) => {
                const key = a.type === 'served_correction' ? 'ntf_served_correction' : a.type === 'due_created' ? 'ntf_due_created' : 'ntf_bill_voided';
                return (
                  <ListRow key={a.id} leading={a.type === 'served_correction' ? <IconTile icon={Wrench} tone="warn" /> : a.type === 'due_created' ? <IconTile icon={Hourglass} tone="due" /> : <IconTile icon={Bell} tone="bad" />}
                    title={<L k={key} vars={{ no: String(a.payload.order_no ?? a.payload.bill_no ?? ''), amount: String(a.payload.amount ?? '') }} inline />}
                    subtitle={<>{a.payload.adjusted_by_name ?? a.payload.created_by_name ?? a.payload.voided_by_name ?? ''} · {time(a.created_at)}{a.payload.reason ? ` · ${a.payload.reason}` : ''}</>}
                    onClick={async () => {
                      await markNotificationsRead([a.id]);
                      void qc.invalidateQueries({ queryKey: qk.notifications(r.id) });
                      navigate(a.bill_id ? `/owner/bills/${a.bill_id}` : '/owner/corrections');
                    }} />
                );
              })}
            </Card>
          </>
        )}

        {!loadingSetup && !setupDone && (
          <>
            <SectionTitle k="own_setup" right={<span className="badge bg-brand-tint text-brand">{doneSteps} / {steps.length}</span>} />
            <Card className="pb-1 pt-4">
              <span className="block h-2 overflow-hidden rounded-full bg-mute-tint" aria-hidden><span className="bar-fill block h-full rounded-full bg-brand-bright" style={{ width: `${(doneSteps / steps.length) * 100}%` }} /></span>
              {steps.map((st) => (
                <ListRow key={st.k} leading={st.done ? <CheckCircle size={27} weight="fill" className="text-brand-bright" aria-hidden /> : <Circle size={27} className="text-ink-3" aria-hidden />}
                  title={<span className={st.done ? 'text-ink-2 line-through' : ''}><L k={st.k} /></span>} onClick={() => navigate(st.to)} />
              ))}
            </Card>
          </>
        )}

        <SectionTitle k="own_recent_activity" />
        <Card className="py-1">
          {activity.isLoading && <Skeleton className="my-2 h-16 w-full" />}
          {activity.data?.length === 0 && <p className="py-3 text-ink-2"><L k="empty_list" inline /></p>}
          {activity.data?.map((a, i) => {
            const title = a.type === 'order' ? <L k="act_order" vars={{ no: String(a.order_no), table: a.table_label }} inline />
              : a.type === 'bill' ? <L k="act_bill" vars={{ no: String(a.bill_no) }} inline />
                : a.type === 'payment' ? <L k="act_payment" vars={{ no: String(a.bill_no) }} inline />
                  : <L k="act_table_closed" vars={{ table: a.table_label }} inline />;
            const Icon = a.type === 'order' ? ClipboardText : a.type === 'bill' ? Receipt : a.type === 'payment' ? HandCoins : Storefront;
            const tone = a.type === 'order' ? 'info' : a.type === 'bill' ? 'warn' : a.type === 'payment' ? 'ok' : 'mute';
            return (
              <ListRow key={i} leading={<IconTile icon={Icon} tone={tone} size={40} />} title={title}
                subtitle={<>{a.actor_name} · {time(a.at)}</>}
                right={a.amount !== undefined && a.amount !== null ? <Money value={a.amount} className="font-semibold" /> : undefined}
                onClick={a.bill_id ? () => navigate(`/owner/bills/${a.bill_id}`) : undefined} />
            );
          })}
        </Card>
      </Page>
    </>
  );
}
