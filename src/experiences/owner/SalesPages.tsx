// S-OWN-02…04, S-OWN-25: sales summary, by collector (who received money), by order creator, all bills with
// filters + pagination, drill-down to bill details, corrections report. All figures come from stored rows.
import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { DownloadSimple, Receipt, UserCircle, Wrench, XCircle, Hourglass } from '@phosphor-icons/react';
import { DataName, L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { useRestaurant } from '@/app/session';
import { qk, useDirectory, useManageTables, useSalesSummary } from '@/modules/api';
import { rpc } from '@/lib/rpc';
import { Button, Card, Chip, EmptyState, ErrorState, ListRow, LoadingList, Money, Page, SectionTitle, Segmented, TopBar } from '@/components/ui';
import { BillStatusBadge, MethodLabel, OrderCard } from '@/components/domain';
import { StageBadge } from '@/components/adjust';
import { DateRangeBar, downloadCsv, useRange, type Range } from './shared';
import { PAYMENT_METHODS, type BillStatus, type Order, type PaymentMethod } from '@/types/domain';

type CollectorRow = { user_id: string; full_name: string; role: string | null; payments: number; collected: number; table_collected: number; direct_collected: number; due_collections: number; bills: number; by_method: Partial<Record<PaymentMethod, number>> };
type CreatorRow = { user_id: string; full_name: string; orders: number; gross_value: number; cancelled: number; items: number };
type BillRow = { bill_id: string; bill_no: number; source: 'table' | 'direct'; table_label: string | null; created_at: string; total_amount: number; paid_amount: number; due_amount: number; status: BillStatus; collectors: string[]; creators: string[]; methods: PaymentMethod[] };

function rangeFromParams(params: URLSearchParams): Range | null {
  const from = params.get('from');
  const to = params.get('to');
  return from && to ? { key: 'custom', from, to } : null;
}

export function SalesPage() {
  const r = useRestaurant();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { digits, money } = useI18n();
  const [range, setRange] = useRange(r.current_business_date);
  const tab = (params.get('tab') as 'collector' | 'creator' | 'bills') ?? 'collector';
  const summary = useSalesSummary(r.id, range.from, range.to);
  const s = summary.data;
  const rq = `from=${range.from}&to=${range.to}`;
  const collectors = useQuery({
    queryKey: qk.report(r.id, 'collectors', range), enabled: tab === 'collector', staleTime: 30_000,
    queryFn: () => rpc<CollectorRow[]>('report_collections_by_collector', { p_restaurant_id: r.id, p_from: range.from, p_to: range.to }),
  });
  const creators = useQuery({
    queryKey: qk.report(r.id, 'creators', range), enabled: tab === 'creator', staleTime: 30_000,
    queryFn: () => rpc<CreatorRow[]>('report_orders_by_creator', { p_restaurant_id: r.id, p_from: range.from, p_to: range.to }),
  });
  return (
    <>
      <TopBar title="sales_title" />
      <Page wide>
        <DateRangeBar today={r.current_business_date} value={range} onChange={setRange} />
        {summary.error ? <ErrorState error={summary.error} onRetry={summary.refetch} /> : (
          <Card>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
              {([['sales_billed', s?.billed_sales], ['sales_collected', s?.collected], ['sales_new_dues', s?.new_dues], ['sales_due_collections', s?.due_collections],
                ['sales_table', s?.table_sales], ['sales_direct', s?.direct_sales], ['sales_written_off', s?.written_off], ['own_outstanding_dues', s?.outstanding_dues]] as Array<[MessageKey, number | string | undefined]>).map(([k, v]) => (
                <div key={k}><div className="text-[13px] font-semibold text-ink-2"><L k={k} inline /></div><div className="money text-[22px] font-bold">{v === undefined ? '…' : money(v)}</div></div>
              ))}
              <div><div className="text-[13px] font-semibold text-ink-2"><L k="sales_orders" inline /></div><div className="text-[22px] font-bold">{digits(String(s?.orders ?? '…'))}</div></div>
              <div><div className="text-[13px] font-semibold text-ink-2"><L k="sales_bills" inline /></div><div className="text-[22px] font-bold">{digits(String(s?.bills ?? '…'))}</div></div>
            </div>
            {s && Object.keys(s.collected_by_method).length > 0 && (
              <div className="mt-4 border-t border-line pt-3">
                <p className="mb-2 text-[14px] font-semibold text-ink-2"><L k="sales_methods" inline /></p>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHODS.filter((m) => s.collected_by_method[m]).map((m) => (
                    <span key={m} className="badge bg-surface-2 py-1 text-[14px]"><MethodLabel method={m} />: <Money value={s.collected_by_method[m]} /></span>
                  ))}
                </div>
              </div>
            )}
          </Card>
        )}
        <div className="my-4">
          <Segmented value={tab} onChange={(v) => setParams({ tab: v }, { replace: true })}
            options={[{ value: 'collector', label: 'tab_by_collector' }, { value: 'creator', label: 'tab_by_creator' }, { value: 'bills', label: 'tab_all_bills' }]} />
        </div>
        {tab === 'collector' && (collectors.isLoading ? <LoadingList /> : collectors.error ? <ErrorState error={collectors.error} onRetry={collectors.refetch} /> : !collectors.data?.length ? (
          <EmptyState icon={UserCircle} title="empty_list" />
        ) : (
          <Card className="py-1">
            {collectors.data.map((c) => (
              <ListRow key={c.user_id}
                title={<>{c.full_name} {c.role && <span className="badge ml-1 bg-surface-2"><L k={`role_${c.role}` as MessageKey} inline /></span>}</>}
                subtitle={<>
                  <L k="payments_count" vars={{ n: digits(String(c.payments)) }} inline />
                  {Number(c.direct_collected) > 0 && <> · <L k="owner_direct_sales" inline />: <Money value={c.direct_collected} /></>}
                  {Number(c.due_collections) > 0 && <> · <L k="sales_due_collections" inline />: <Money value={c.due_collections} /></>}
                  <span className="mt-1 flex flex-wrap gap-1">{PAYMENT_METHODS.filter((m) => c.by_method?.[m]).map((m) => <span key={m} className="badge bg-surface-2"><MethodLabel method={m} /> <Money value={c.by_method[m]} /></span>)}</span>
                </>}
                right={<Money value={c.collected} className="text-[19px] font-bold" />}
                onClick={() => navigate(`/owner/sales/collector/${c.user_id}?${rq}&name=${encodeURIComponent(c.full_name)}`)} />
            ))}
          </Card>
        ))}
        {tab === 'creator' && (creators.isLoading ? <LoadingList /> : creators.error ? <ErrorState error={creators.error} onRetry={creators.refetch} /> : !creators.data?.length ? (
          <EmptyState icon={UserCircle} title="empty_list" />
        ) : (
          <Card className="py-1">
            {creators.data.map((c) => (
              <ListRow key={c.user_id} title={c.full_name}
                subtitle={<><L k="orders_count" vars={{ n: digits(String(c.orders)) }} inline />{c.cancelled > 0 && <> · <L k="st_cancelled" inline />: {digits(String(c.cancelled))}</>}</>}
                right={<span className="text-right"><span className="block text-[12px] text-ink-2"><L k="gross_value" inline /></span><Money value={c.gross_value} className="text-[19px] font-bold" /></span>}
                onClick={() => navigate(`/owner/sales/creator/${c.user_id}?${rq}&name=${encodeURIComponent(c.full_name)}`)} />
            ))}
          </Card>
        ))}
        {tab === 'bills' && <BillsList range={range} />}
      </Page>
    </>
  );
}

function BillsList({ range }: { range: Range }) {
  const r = useRestaurant();
  const navigate = useNavigate();
  const { digits, time, date, s } = useI18n();
  const directory = useDirectory(r.id);
  const tables = useManageTables(r.id);
  const [status, setStatus] = useState<BillStatus | null>(null);
  const [source, setSource] = useState<'table' | 'direct' | null>(null);
  const [collector, setCollector] = useState<string | null>(null);
  const [table, setTable] = useState<string | null>(null);
  const filters = { status, source, collector, table };
  const q = useInfiniteQuery({
    queryKey: qk.report(r.id, 'bills', { range, filters }),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => rpc<{ rows: BillRow[]; next_cursor: string | null }>('report_bills', {
      p_restaurant_id: r.id, p_from: range.from, p_to: range.to, p_collector_id: collector, p_status: status, p_source: source,
      p_table_id: table, p_creator_id: null, p_limit: 30, p_cursor: pageParam,
    }),
    getNextPageParam: (last) => last.next_cursor,
  });
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.rows) ?? [], [q.data]);
  const statuses: BillStatus[] = ['open', 'paid', 'partially_paid', 'due', 'written_off', 'void'];
  return (
    <>
      <div className="mb-3 flex flex-col gap-2">
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          <span className="self-center text-[13px] font-semibold text-ink-2"><L k="filter_payment_status" inline />:</span>
          <Chip selected={!status} onClick={() => setStatus(null)}><L k="all" inline /></Chip>
          {statuses.map((st) => <Chip key={st} selected={status === st} onClick={() => setStatus(st)}><L k={`bill_${st}` as MessageKey} inline /></Chip>)}
        </div>
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          <span className="self-center text-[13px] font-semibold text-ink-2"><L k="filter_source" inline />:</span>
          <Chip selected={!source} onClick={() => setSource(null)}><L k="all" inline /></Chip>
          <Chip selected={source === 'table'} onClick={() => setSource('table')}><L k="source_table" inline /></Chip>
          <Chip selected={source === 'direct'} onClick={() => setSource('direct')}><L k="source_direct" inline /></Chip>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select className="input min-h-12" value={collector ?? ''} onChange={(e) => setCollector(e.target.value || null)} aria-label={s('filter_waiter')}>
            <option value="">{s('filter_waiter')}: {s('all')}</option>
            {(directory.data ?? []).map((d) => <option key={d.user_id} value={d.user_id}>{d.full_name}</option>)}
          </select>
          <select className="input min-h-12" value={table ?? ''} onChange={(e) => setTable(e.target.value || null)} aria-label={s('filter_table')}>
            <option value="">{s('filter_table')}: {s('all')}</option>
            {(tables.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </div>
        <div className="flex justify-end">
          <Button variant="ghost" icon={DownloadSimple} label="export_csv" disabled={!rows.length}
            onClick={() => downloadCsv(`bills-${range.from}-${range.to}.csv`, ['bill_no', 'date', 'source', 'table', 'total', 'paid', 'due', 'status', 'collectors', 'order_creators', 'methods'],
              rows.map((b) => [b.bill_no, b.created_at, b.source, b.table_label, b.total_amount, b.paid_amount, b.due_amount, b.status, b.collectors.join('; '), b.creators.join('; '), b.methods.join('; ')]))} />
        </div>
      </div>
      {q.isLoading ? <LoadingList /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !rows.length ? <EmptyState icon={Receipt} title="empty_list" /> : (
        <Card className="py-1">
          {rows.map((b) => (
            <ListRow key={b.bill_id}
              title={<>#{digits(String(b.bill_no))} · {b.source === 'direct' ? <span className="badge bg-info-tint text-info-ink"><L k="source_direct" inline /></span> : <L k="table_label_x" vars={{ label: b.table_label }} inline />}</>}
              subtitle={<>{range.from !== range.to && `${date(b.created_at)} `}{time(b.created_at)}{b.collectors.length ? ` · ${b.collectors.join(', ')}` : ''}</>}
              right={<span className="flex flex-col items-end gap-1"><Money value={b.total_amount} className="font-bold" /><BillStatusBadge status={b.status} /></span>}
              onClick={() => navigate(`/owner/bills/${b.bill_id}`)} />
          ))}
        </Card>
      )}
      {q.hasNextPage && <Button className="mt-3" block variant="neutral" label="load_more" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} />}
    </>
  );
}

type PaymentRow = { payment_id: string; bill_id: string; bill_no: number; source: string; table_label: string | null; kind: string; amount: number; method: PaymentMethod; reference: string | null; status: 'valid' | 'void'; collected_at: string };

export function CollectorDetail() {
  const r = useRestaurant();
  const { userId = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { digits, dateTime } = useI18n();
  const range = rangeFromParams(params) ?? { key: 'today' as const, from: r.current_business_date, to: r.current_business_date };
  const q = useInfiniteQuery({
    queryKey: qk.report(r.id, 'payments', { userId, range }),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => rpc<{ rows: PaymentRow[]; next_cursor: string | null }>('report_payments', { p_restaurant_id: r.id, p_from: range.from, p_to: range.to, p_collector_id: userId, p_limit: 50, p_cursor: pageParam }),
    getNextPageParam: (last) => last.next_cursor,
  });
  const rows = q.data?.pages.flatMap((p) => p.rows) ?? [];
  const total = rows.filter((p) => p.status === 'valid').reduce((a, p) => a + Number(p.amount), 0);
  return (
    <>
      <TopBar back titleNode={<L k="collector_payments" vars={{ name: params.get('name') ?? '' }} inline />} />
      <Page>
        <Card className="mb-3 flex items-center justify-between"><span className="font-semibold"><L k="sales_collected" /></span><Money value={total} className="text-[24px] font-extrabold" /></Card>
        {q.isLoading ? <LoadingList /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !rows.length ? <EmptyState icon={Receipt} title="empty_list" /> : (
          <Card className="py-1">
            {rows.map((p) => (
              <ListRow key={p.payment_id}
                title={<span className={p.status === 'void' ? 'line-through opacity-60' : ''}><Money value={p.amount} /> · <MethodLabel method={p.method} /></span>}
                subtitle={<>{dateTime(p.collected_at)} · <L k="bill_no" inline /> #{digits(String(p.bill_no))}{p.table_label ? <> · <L k="table_label_x" vars={{ label: p.table_label }} inline /></> : <> · <L k="source_direct" inline /></>}{p.kind === 'due_collection' && <> · <L k="sales_due_collections" inline /></>}</>}
                onClick={() => navigate(`/owner/bills/${p.bill_id}`)} />
            ))}
          </Card>
        )}
        {q.hasNextPage && <Button className="mt-3" block variant="neutral" label="load_more" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} />}
      </Page>
    </>
  );
}

export function CreatorDetail() {
  const r = useRestaurant();
  const { userId = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const range = rangeFromParams(params) ?? { key: 'today' as const, from: r.current_business_date, to: r.current_business_date };
  const q = useQuery({
    queryKey: qk.report(r.id, 'creator', { userId, range }),
    queryFn: () => rpc<Order[]>('report_orders_by_creator', { p_restaurant_id: r.id, p_from: range.from, p_to: range.to, p_user_id: userId }),
  });
  return (
    <>
      <TopBar back titleNode={<L k="creator_orders" vars={{ name: params.get('name') ?? '' }} inline />} />
      <Page>
        {q.isLoading ? <LoadingList /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !q.data?.length ? <EmptyState icon={Receipt} title="empty_list" /> : (
          <div className="flex flex-col gap-3">
            {q.data.map((o) => <OrderCard key={o.id} order={o} now={Date.now()} showPrices onClick={o.bill_id ? () => navigate(`/owner/bills/${o.bill_id}`) : undefined} />)}
          </div>
        )}
      </Page>
    </>
  );
}

type Corrections = {
  adjustments: Array<{ id: string; created_at: string; order_no: number; table_label: string; item_name_bn: string | null; item_name_en: string | null; previous_quantity: number; new_quantity: number; amount: number; reason: string; reason_note: string | null; stage: 'before_kitchen' | 'in_kitchen' | 'served'; approval_method: string; adjusted_by_name: string; bill_id: string | null }>;
  voided_bills: Array<{ bill_id: string; bill_no: number; table_label: string | null; total_amount: number; reason: string; voided_at: string; voided_by_name: string }>;
  voided_payments: Array<{ payment_id: string; bill_id: string; bill_no: number; amount: number; method: PaymentMethod; collected_by_name: string; reason: string; voided_at: string; voided_by_name: string }>;
  write_offs: Array<{ due_id: string; bill_id: string; bill_no: number; amount: number; reason: string; customer_name: string | null; written_off_at: string; written_off_by_name: string }>;
};

export function CorrectionsPage() {
  const r = useRestaurant();
  const navigate = useNavigate();
  const { dateTime, digits } = useI18n();
  const [range, setRange] = useRange(r.current_business_date, 'last7');
  const q = useQuery({ queryKey: qk.report(r.id, 'corrections', range), queryFn: () => rpc<Corrections>('report_corrections', { p_restaurant_id: r.id, p_from: range.from, p_to: range.to }) });
  const served = q.data?.adjustments.filter((a) => a.stage === 'served') ?? [];
  const other = q.data?.adjustments.filter((a) => a.stage !== 'served') ?? [];
  const adjRow = (a: Corrections['adjustments'][number]) => (
    <ListRow key={a.id}
      title={<><DataName bn={a.item_name_bn} en={a.item_name_en} /> <b className="ml-1">{a.previous_quantity} → {a.new_quantity}</b></>}
      subtitle={<span className="flex flex-wrap items-center gap-1">#{digits(String(a.order_no))} · <L k="table_label_x" vars={{ label: a.table_label }} inline /> · <L k={`rsn_${a.reason}` as MessageKey} inline />{a.reason_note ? ` (${a.reason_note})` : ''} · {a.adjusted_by_name} · {dateTime(a.created_at)} <StageBadge stage={a.stage} />
        {a.stage === 'served' && <span className="badge bg-surface-2"><L k={a.approval_method === 'owner_pin' ? 'approval_by_pin' : 'approval_none'} inline /></span>}</span>}
      right={<Money value={a.amount} className="font-semibold text-bad" />}
      onClick={a.bill_id ? () => navigate(`/owner/bills/${a.bill_id}`) : undefined} />
  );
  return (
    <>
      <TopBar back title="corrections_title" />
      <Page>
        <DateRangeBar today={r.current_business_date} value={range} onChange={setRange} />
        {q.isLoading ? <LoadingList /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : (
          <>
            <SectionTitle k="served_corrections" right={<span className="badge bg-bad-tint text-bad-ink">{served.length}</span>} />
            <Card className="py-1">{served.length ? served.map(adjRow) : <p className="py-3 text-ink-2"><L k="none" inline /></p>}</Card>
            <SectionTitle k="other_adjustments" right={<span className="badge bg-surface-2">{other.length}</span>} />
            <Card className="py-1">{other.length ? other.map(adjRow) : <p className="py-3 text-ink-2"><L k="none" inline /></p>}</Card>
            <SectionTitle k="voided_bills" />
            <Card className="py-1">
              {q.data!.voided_bills.length ? q.data!.voided_bills.map((b) => (
                <ListRow key={b.bill_id} leading={<XCircle size={22} className="text-bad" aria-hidden />} title={<>#{digits(String(b.bill_no))} · <Money value={b.total_amount} /></>}
                  subtitle={<>{b.reason} · {b.voided_by_name} · {dateTime(b.voided_at)}</>} onClick={() => navigate(`/owner/bills/${b.bill_id}`)} />
              )) : <p className="py-3 text-ink-2"><L k="none" inline /></p>}
            </Card>
            <SectionTitle k="voided_payments" />
            <Card className="py-1">
              {q.data!.voided_payments.length ? q.data!.voided_payments.map((p) => (
                <ListRow key={p.payment_id} leading={<Wrench size={22} className="text-warn" aria-hidden />} title={<><Money value={p.amount} /> · <MethodLabel method={p.method} /> · #{digits(String(p.bill_no))}</>}
                  subtitle={<>{p.reason} · {p.voided_by_name} · {dateTime(p.voided_at)} · <L k="collectors" inline />: {p.collected_by_name}</>} onClick={() => navigate(`/owner/bills/${p.bill_id}`)} />
              )) : <p className="py-3 text-ink-2"><L k="none" inline /></p>}
            </Card>
            <SectionTitle k="write_offs" />
            <Card className="py-1">
              {q.data!.write_offs.length ? q.data!.write_offs.map((w) => (
                <ListRow key={w.due_id} leading={<Hourglass size={22} className="text-due" aria-hidden />} title={<><Money value={w.amount} /> · #{digits(String(w.bill_no))}</>}
                  subtitle={<>{w.reason}{w.customer_name ? ` · ${w.customer_name}` : ''} · {w.written_off_by_name} · {dateTime(w.written_off_at)}</>} onClick={() => navigate(`/owner/bills/${w.bill_id}`)} />
              )) : <p className="py-3 text-ink-2"><L k="none" inline /></p>}
            </Card>
          </>
        )}
      </Page>
    </>
  );
}
