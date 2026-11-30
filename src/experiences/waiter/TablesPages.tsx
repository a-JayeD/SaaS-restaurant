// S-WTR-01 tables, S-WTR-02 session, S-WTR-12 ready, S-WTR-13 active orders.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle, HandPalm, ListChecks, PlusCircle, Receipt, Table as TableIcon, Timer, PencilSimple } from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { useActiveOrders, useOpenSessionForTable, useSessionDetail, useTableOverview, qk } from '@/modules/api';
import {
  Button, BottomActionBar, Card, EmptyState, ErrorState, ListRow, LoadingList, Money, Page, SectionTitle, Segmented, TopBar,
} from '@/components/ui';
import { BillStatusBadge, ItemLines, OrderCard, RealtimeDot, TableTile } from '@/components/domain';
import { CloseTableSection } from '@/components/close-table';
import { toast } from '@/components/toast';
import { rpc } from '@/lib/rpc';
import { AppError } from '@/lib/errors';
import { minutesSince } from '@/lib/time';
import { play } from '@/lib/audio';
import { haptic } from '@/lib/device';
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
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useTableOverview(r.id);
  const [filter, setFilter] = useState<'all' | 'available' | 'occupied'>('all');
  const now = useNow();
  const list = (data ?? []).filter((t) => filter === 'all' || (filter === 'occupied' ? !!t.session : !t.session));
  return (
    <>
      <TopBar titleNode={<L k="wtr_tables" />} subtitle={r.display_name_bn || r.name} right={<RealtimeDot />} />
      <Page wide>
        <div className="mb-4"><Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'wtr_filter_all' }, { value: 'available', label: 'wtr_filter_available' }, { value: 'occupied', label: 'wtr_filter_occupied' }]} /></div>
        {isLoading ? <LoadingList rows={6} /> : error ? <ErrorState error={error} onRetry={refetch} /> : !data?.length ? (
          <EmptyState icon={TableIcon} title="no_tables" />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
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
  const navigate = useNavigate();
  const now = useNow();
  const { digits } = useI18n();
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
        subtitle={<span className="inline-flex items-center gap-1"><Timer size={14} aria-hidden /><L k="session_open_since" vars={{ n: digits(String(minutesSince(detail.session.opened_at, now))) }} inline /> · {detail.session.opened_by_name}</span>} />
      <Page>
        <Card className="mb-4 flex items-center justify-between">
          <span className="font-semibold"><L k="running_total" /></span>
          <Money value={running} className="text-[26px] font-extrabold" />
        </Card>
        <SectionTitle k="orders_on_table" />
        <div className="flex flex-col gap-3">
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
                <ListRow key={b.id} leading={<Receipt size={24} className="text-brand" aria-hidden />}
                  title={<>#{digits(String(b.bill_no))} · <Money value={b.total_amount} /></>}
                  subtitle={Number(b.due_amount) > 0 && b.status !== 'open' ? <><L k="due_amount" inline />: <Money value={b.due_amount} /></> : b.created_by_name}
                  right={<BillStatusBadge status={b.status} />} onClick={() => navigate(`/waiter/bills/${b.id}`)} />
              ))}
            </Card>
          </>
        )}
        <CloseTableSection rid={r.id} detail={detail} base="waiter" onClosed={() => navigate('/waiter', { replace: true })} />
      </Page>
      <BottomActionBar>
        <Button className="flex-[1.2]" size="lg" variant="primary" icon={PlusCircle} label="take_more_order" onClick={() => navigate(`/waiter/tables/${tableId}/order`)} />
        <Button className="flex-1" size="lg" variant="neutral" icon={Receipt} label="make_bill" disabled={!unbilled.length} onClick={() => navigate(`/waiter/tables/${tableId}/bill`)} />
      </BottomActionBar>
    </>
  );
}

function ReadyCard({ order, now, onPick, busy }: { order: Order; now: number; onPick: () => void; busy: boolean }) {
  const { digits } = useI18n();
  return (
    <article className="fade-in rounded-[22px] border-2 border-ok bg-ok-tint p-4 text-ok-ink">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="text-[24px] font-extrabold">#{digits(String(order.order_no))}</span>
        <span className="text-[24px] font-extrabold"><L k="table_label_x" vars={{ label: order.table_label }} inline /></span>
      </div>
      <div className="text-ink"><ItemLines items={order.items.filter((i) => i.quantity > 0)} /></div>
      <div className="mt-2 flex flex-wrap justify-between gap-2 text-[14px] font-semibold">
        <span><L k="original_waiter" inline />: {order.created_by_name}</span>
        <span><L k="ready_since" vars={{ n: digits(String(minutesSince(order.ready_at, now))) }} inline /></span>
      </div>
      <Button className="mt-3" size="xl" block variant="success" icon={HandPalm} label="picked_up_btn" loading={busy} onClick={onPick} />
    </article>
  );
}

export function ReadyScreen() {
  const r = useRestaurant();
  const qc = useQueryClient();
  const now = useNow(15_000);
  const { data, isLoading, error, refetch } = useActiveOrders(r.id);
  const [busyId, setBusyId] = useState<string | null>(null);
  const ready = (data?.orders ?? []).filter((o) => o.status === 'ready');
  const pick = async (o: Order) => {
    setBusyId(o.id);
    try {
      await rpc('mark_order_picked_up', { p_order_id: o.id });
      play('success');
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
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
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
  const navigate = useNavigate();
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
            <div className="grid gap-3 md:grid-cols-2">
              {g.orders.map((o) => <OrderCard key={o.id} order={o} now={now} onClick={() => navigate(`/waiter/tables/${o.table_id}`)} />)}
            </div>
          </section>
        ))}
      </Page>
    </>
  );
}
