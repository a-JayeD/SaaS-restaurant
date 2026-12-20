// S-WTR-01 tables, S-WTR-02 session, S-WTR-12 ready, S-WTR-13 active orders.
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle, HandPalm, ListChecks, PlusCircle, Receipt, Table as TableIcon, Timer, PencilSimple } from '@phosphor-icons/react';
import { useNav } from '@/lib/nav';
import { L, useI18n } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { useActiveOrders, useOpenSessionForTable, useSessionDetail, useTableOverview, qk } from '@/modules/api';
import {
  Button, BottomActionBar, Card, CountUp, EmptyState, IconTile, ErrorState, ListRow, LoadingList, Money, Page, SectionTitle, Segmented, TopBar,
} from '@/components/ui';
import { BillStatusBadge, ItemLines, OrderCard, RealtimeDot, TableTile } from '@/components/domain';
import { CloseTableSection } from '@/components/close-table';
import { toast } from '@/components/toast';
import { rpc } from '@/lib/rpc';
import { AppError } from '@/lib/errors';
import { minutesSince } from '@/lib/time';
import { haptic } from '@/lib/device';
import { useListMotion } from '@/lib/motion';
import type { Order, OrderStatus } from '@/types/domain';

export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function WaiterTables() {
  const r = useRestaurant();
  const navigate = useNav();
  const { data, isLoading, error, refetch } = useTableOverview(r.id);
  const [filter, setFilter] = useState<'all' | 'available' | 'occupied'>('all');
  const now = useNow();
  const busyCount = (data ?? []).filter((t) => t.session).length;
  const list = (data ?? []).filter((t) => filter === 'all' || (filter === 'occupied' ? !!t.session : !t.session));
  return (
    <>
      <TopBar titleNode={<L k="wtr_tables" />} subtitle={r.display_name_bn || r.name} right={<RealtimeDot />} />
      <Page wide>
        <div className="mb-4"><Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'wtr_filter_all' }, { value: 'available', label: 'wtr_filter_available', count: data && data.length - busyCount }, { value: 'occupied', label: 'wtr_filter_occupied', count: data && busyCount }]} /></div>
        {isLoading ? <LoadingList rows={6} /> : error ? <ErrorState error={error} onRetry={refetch} /> : !data?.length ? (
          <EmptyState icon={TableIcon} title="no_tables" />
        ) : (
          <div key={filter} className="stagger grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3 lg:grid-cols-5">
            {list.map((t) => (
              <TableTile key={t.table_id} t={t} now={now} onClick={() => navigate(t.session ? `/waiter/tables/${t.table_id}` : `/waiter/tables/${t.table_id}/order`)} />
            ))}
          </div>
        )}
      </Page>
    </>
  );
}

export function SessionScreen() {
  const r = useRestaurant();
  const { tableId = '' } = useParams();
  const navigate = useNav();
  const now = useNow();
  const { money } = useI18n();
  const t = useOpenSessionForTable(r.id, tableId);
  const sid = t.data?.session_id;
  const d = useSessionDetail(r.id, sid);
  if (t.isLoading || (sid && d.isLoading)) return <><TopBar back="/waiter" title="table" /><Page><LoadingList /></Page></>;
  if (t.error) return <><TopBar back="/waiter" title="table" /><ErrorState error={t.error} onRetry={t.refetch} /></>;
  const label = t.data?.label ?? '';
  if (!sid) {
    return (
      <>
        <TopBar back="/waiter" titleNode={<L k="table_label_x" vars={{ label }} />} />
        <Page>
          <EmptyState icon={CheckCircle} title="no_session" action={<Button size="lg" icon={PlusCircle} label="new_order" onClick={() => navigate(`/waiter/tables/${tableId}/order`)} />} />
        </Page>
      </>
    );
  }
  if (d.error) return <><TopBar back="/waiter" title="table" /><ErrorState error={d.error} onRetry={d.refetch} /></>;
  const detail = d.data!;
  const live = detail.orders.filter((o) => o.status !== 'cancelled');
  const unbilled = live.filter((o) => !o.bill_id);
  const running = live.reduce((a, o) => a + Number(o.subtotal ?? 0), 0);
  return (
    <>
      <TopBar back="/waiter" titleNode={<L k="table_label_x" vars={{ label }} />}
        subtitle={<span className="inline-flex items-center gap-1"><Timer size={14} aria-hidden /><L k="session_open_since" vars={{ n: String(minutesSince(detail.session.opened_at, now)) }} inline /> · {detail.session.opened_by_name}</span>} />
      <Page>
        <div className="hero rise flex items-center justify-between gap-3 px-5 py-4">
          <span className="text-[17px] font-semibold text-white/85"><L k="running_total" /></span>
          <span className="money text-[34px] font-bold leading-none"><CountUp value={running} format={money} /></span>
        </div>
        <SectionTitle k="orders_on_table" />
        <div className="stagger flex flex-col gap-3">
          {detail.orders.map((o) => (
            <OrderCard key={o.id} order={o} now={now} showPrices footer={!o.bill_id && o.status !== 'cancelled' ? (
              <Button variant="neutral" icon={PencilSimple} label="change_order" onClick={() => navigate(`/waiter/orders/${o.id}/adjust`)} />
            ) : undefined} />
          ))}
        </div>
        {detail.bills.length > 0 && (
          <>
            <SectionTitle k="bills_on_table" />
            <Card className="py-1">
              {detail.bills.map((b) => (
                <ListRow key={b.id} leading={<IconTile icon={Receipt} tone="warn" />}
                  title={<>#{String(b.bill_no)} · <Money value={b.total_amount} /></>}
                  subtitle={Number(b.due_amount) > 0 && b.status !== 'open' ? <><L k="due_amount" inline />: <Money value={b.due_amount} /></> : b.created_by_name}
                  right={<BillStatusBadge status={b.status} />} onClick={() => navigate(`/waiter/bills/${b.id}`)} />
              ))}
            </Card>
          </>
        )}
        <CloseTableSection rid={r.id} detail={detail} base="waiter" onClosed={() => navigate('/waiter', { replace: true })} />
      </Page>
      <BottomActionBar>
        <Button className="flex-[1.2] px-3" size="lg" variant="primary" icon={PlusCircle} label="take_more_order" onClick={() => navigate(`/waiter/tables/${tableId}/order`)} />
        <Button className="flex-1 px-3" size="lg" variant="neutral" icon={Receipt} label="make_bill" disabled={!unbilled.length} onClick={() => navigate(`/waiter/tables/${tableId}/bill`)} />
      </BottomActionBar>
    </>
  );
}

function ReadyCard({ order, now, onPick, busy }: { order: Order; now: number; onPick: () => void; busy: boolean }) {
  return (
    <article className="overflow-hidden rounded-[24px] border-2 border-ok bg-surface shadow-[var(--shadow-e1)]" data-key={order.id}>
      <div className="flex items-center justify-between gap-2 bg-ok-tint px-4 py-3 text-ok-ink">
        <span className="text-[25px] font-bold leading-none"><L k="table_label_x" vars={{ label: order.table_label }} inline /></span>
        <span className="text-[18px] font-bold">#{order.order_no}</span>
      </div>
      <div className="p-4">
      <ItemLines items={order.items.filter((i) => i.quantity > 0)} />
      <div className="mt-3 flex flex-wrap justify-between gap-2 text-[15px] text-ink-2">
        <span><L k="original_waiter" inline />: <b className="text-ink">{order.created_by_name}</b></span>
        <span><L k="ready_since" vars={{ n: minutesSince(order.ready_at, now) }} inline /></span>
      </div>
      <Button className="mt-4 justify-center" size="xl" block variant="success" icon={HandPalm} label="picked_up_btn" loading={busy} onClick={onPick} />
      </div>
    </article>
  );
}

export function ReadyScreen() {
  const r = useRestaurant();
  const qc = useQueryClient();
  const now = useNow(15_000);
  const { data, isLoading, error, refetch } = useActiveOrders(r.id);
  const [busyId, setBusyId] = useState<string | null>(null);
  const listRef = useListMotion<HTMLDivElement>();
  const ready = (data?.orders ?? []).filter((o) => o.status === 'ready');
  const pick = async (o: Order) => {
    setBusyId(o.id);
    try {
      await rpc('mark_order_picked_up', { p_order_id: o.id });
      haptic.tap();
    } catch (e) {
      if (e instanceof AppError && e.code === 'ORDER_ALREADY_PICKED_UP') toast.info('picked_up_by_toast', { name: String(e.detail?.name ?? '') });
      else toast.error(e);
    } finally {
      setBusyId(null);
      void qc.invalidateQueries({ queryKey: qk.orders(r.id) });
      void qc.invalidateQueries({ queryKey: qk.tables(r.id) });
      void qc.invalidateQueries({ queryKey: qk.notifications(r.id) });
    }
  };
  return (
    <>
      <TopBar title="ready_screen" right={<RealtimeDot />} />
      <Page wide>
        {isLoading ? <LoadingList /> : error ? <ErrorState error={error} onRetry={refetch} /> : !ready.length ? (
          <EmptyState icon={CheckCircle} title="no_ready" />
        ) : (
          <div ref={listRef} className="stagger grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {ready.map((o) => <ReadyCard key={o.id} order={o} now={now} busy={busyId === o.id} onPick={() => void pick(o)} />)}
          </div>
        )}
      </Page>
    </>
  );
}

const GROUPS: Array<{ status: OrderStatus; label: 'st_ready' | 'st_preparing' | 'st_new' | 'st_picked_up' }> = [
  { status: 'ready', label: 'st_ready' }, { status: 'preparing', label: 'st_preparing' }, { status: 'new', label: 'st_new' }, { status: 'picked_up', label: 'st_picked_up' },
];

export function ActiveOrders() {
  const r = useRestaurant();
  const navigate = useNav();
  const now = useNow();
  const { data, isLoading, error, refetch } = useActiveOrders(r.id);
  const groups = useMemo(() => GROUPS.map((g) => ({ ...g, orders: (data?.orders ?? []).filter((o) => o.status === g.status) })).filter((g) => g.orders.length), [data]);
  return (
    <>
      <TopBar title="active_orders" right={<RealtimeDot />} />
      <Page wide>
        {isLoading ? <LoadingList /> : error ? <ErrorState error={error} onRetry={refetch} /> : !groups.length ? (
          <EmptyState icon={ListChecks} title="no_active_orders" />
        ) : groups.map((g) => (
          <section key={g.status}>
            <SectionTitle k={g.label} right={<span className="badge bg-surface-2">{g.orders.length}</span>} />
            <div className="stagger grid gap-3 md:grid-cols-2">
              {g.orders.map((o) => <OrderCard key={o.id} order={o} now={now} onClick={() => navigate(`/waiter/tables/${o.table_id}`)} />)}
            </div>
          </section>
        ))}
      </Page>
    </>
  );
}
