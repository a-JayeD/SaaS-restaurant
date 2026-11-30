// S-OWN-01: money-first dashboard for the current business day (FR-OWN-RPT-01), alerts, setup checklist, activity.
import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell, CheckCircle, Circle, ClipboardText, CurrencyCircleDollar, HandCoins, Hourglass, QrCode, Receipt, Storefront, UsersThree,
  Table as TableIcon, Wrench, CaretRight,
} from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useMe, useRestaurant } from '@/app/session';
import { markNotificationsRead, qk, useManageTables, useMenu, useNotifications, useSalesSummary, useSettings } from '@/modules/api';
import { Button, Card, ErrorState, KpiCard, ListRow, Money, Page, SectionTitle, Skeleton, TopBar } from '@/components/ui';
import { RealtimeDot } from '@/components/domain';
import { rpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';

type Activity = { type: string; at: string; order_no?: number; bill_no?: number; table_label?: string; amount?: number; actor_name?: string; bill_id?: string; method?: string; source?: string };

export function OwnerHome() {
  const r = useRestaurant();
  const { data: me } = useMe();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { digits, date, time, money } = useI18n();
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

  return (
    <>
      <TopBar titleNode={r.display_name_bn || r.name} subtitle={s ? <><L k="today" inline /> · {date(s.current_business_date)}</> : undefined} right={<RealtimeDot />} />
      <Page wide>
        {summary.error ? <ErrorState error={summary.error} onRetry={summary.refetch} /> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            <KpiCard label="own_today_sales" icon={CurrencyCircleDollar} tone="brand" onClick={() => navigate('/owner/sales')}
              value={s ? money(s.billed_sales) : <Skeleton className="h-9 w-24" />}
              sub={s ? <><L k="sales_direct" inline />: {money(s.direct_sales)}</> : null} />
            <KpiCard label="own_today_collected" icon={HandCoins} tone="ok" onClick={() => navigate('/owner/sales')} value={s ? money(s.collected) : <Skeleton className="h-9 w-24" />} />
            <KpiCard label="own_outstanding_dues" icon={Hourglass} tone="due" onClick={() => navigate('/owner/dues')}
              value={s ? money(s.outstanding_dues) : <Skeleton className="h-9 w-24" />} sub={s ? <L k="open_dues_n" vars={{ n: digits(String(s.open_dues_count)) }} inline /> : null} />
            <KpiCard label="own_orders_today" icon={ClipboardText} tone="info" onClick={() => navigate('/owner/sales?tab=creator')} value={s ? digits(String(s.orders)) : <Skeleton className="h-9 w-16" />} />
            <KpiCard label="own_occupied" icon={TableIcon} tone="bad" onClick={() => navigate('/owner/tables')}
              value={s ? <>{digits(String(s.occupied_tables))}<span className="text-[18px] text-ink-2"> / {digits(String(s.total_tables))}</span></> : <Skeleton className="h-9 w-16" />} />
          </div>
        )}

        <SectionTitle k="own_quick_actions" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Button size="lg" variant="primary" icon={Receipt} label="nav_direct_sale" onClick={() => navigate('/owner/direct-sale/new')} />
          <Button size="lg" variant="neutral" icon={Hourglass} onClick={() => navigate('/owner/bills/open')}>
            <span className="flex flex-1 items-center justify-between gap-2"><L k="nav_open_bills" />{s && s.open_bills > 0 && <span className="badge bg-warn-tint text-warn-ink">{digits(String(s.open_bills))} · <Money value={s.open_bills_amount} /></span>}</span>
          </Button>
          <Button size="lg" variant="neutral" icon={UsersThree} label="nav_staff" onClick={() => navigate('/owner/staff')} />
          <Button size="lg" variant="neutral" icon={QrCode} label="nav_qr" onClick={() => navigate('/owner/qr')} />
        </div>

        {(alerts.data?.length ?? 0) > 0 && (
          <>
            <SectionTitle k="own_alerts" right={<Button variant="ghost" label="mark_read" onClick={async () => { await markNotificationsRead(alerts.data!.map((a) => a.id)); void qc.invalidateQueries({ queryKey: qk.notifications(r.id) }); }} />} />
            <Card className="py-1">
              {alerts.data!.map((a) => {
                const key = a.type === 'served_correction' ? 'ntf_served_correction' : a.type === 'due_created' ? 'ntf_due_created' : 'ntf_bill_voided';
                return (
                  <ListRow key={a.id} leading={a.type === 'served_correction' ? <Wrench size={24} className="text-warn" aria-hidden /> : a.type === 'due_created' ? <Hourglass size={24} className="text-due" aria-hidden /> : <Bell size={24} className="text-bad" aria-hidden />}
                    title={<L k={key} vars={{ no: digits(String(a.payload.order_no ?? a.payload.bill_no ?? '')), amount: digits(String(a.payload.amount ?? '')) }} inline />}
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
            <SectionTitle k="own_setup" />
            <Card className="py-1">
              {steps.map((st) => (
                <ListRow key={st.k} leading={st.done ? <CheckCircle size={26} weight="fill" className="text-ok" aria-hidden /> : <Circle size={26} className="text-ink-3" aria-hidden />}
                  title={<span className={st.done ? 'text-ink-2 line-through' : ''}><L k={st.k} inline /></span>} onClick={() => navigate(st.to)} />
              ))}
            </Card>
          </>
        )}

        <SectionTitle k="own_recent_activity" />
        <Card className="py-1">
          {activity.isLoading && <Skeleton className="my-2 h-16 w-full" />}
          {activity.data?.length === 0 && <p className="py-3 text-ink-2"><L k="empty_list" inline /></p>}
          {activity.data?.map((a, i) => {
            const title = a.type === 'order' ? <L k="act_order" vars={{ no: digits(String(a.order_no)), table: a.table_label }} inline />
              : a.type === 'bill' ? <L k="act_bill" vars={{ no: digits(String(a.bill_no)) }} inline />
                : a.type === 'payment' ? <L k="act_payment" vars={{ no: digits(String(a.bill_no)) }} inline />
                  : <L k="act_table_closed" vars={{ table: a.table_label }} inline />;
            const Icon = a.type === 'order' ? ClipboardText : a.type === 'bill' ? Receipt : a.type === 'payment' ? HandCoins : Storefront;
            return (
              <ListRow key={i} leading={<Icon size={22} className="text-brand" aria-hidden />} title={title}
                subtitle={<>{a.actor_name} · {time(a.at)}</>}
                right={a.amount !== undefined && a.amount !== null ? <Money value={a.amount} className="font-semibold" /> : undefined}
                onClick={a.bill_id ? () => navigate(`/owner/bills/${a.bill_id}`) : undefined} />
            );
          })}
        </Card>
        <Button className="mt-4" variant="ghost" icon={CaretRight} label="corrections_title" onClick={() => navigate('/owner/corrections')} />
      </Page>
    </>
  );
}
