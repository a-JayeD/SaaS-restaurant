// S-OWN-05…11: bill detail, open bills, counter settlement (D-24), receipt, dues (collect / write off).
import { useNav } from '@/lib/nav';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, HandCoins, Hourglass, MagnifyingGlass, Printer, Receipt, XCircle } from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { useBusyFlow } from '@/app/stores';
import { qk, useBillDetail } from '@/modules/api';
import { rpc } from '@/lib/rpc';
import { AppError } from '@/lib/errors';
import { useIdempotencyKey } from '@/lib/idempotency';
import { supabase } from '@/lib/supabase';
import {
  BottomActionBar, Button, Card, ConfirmDialog, EmptyState, ErrorState, IconTile, ListRow, LoadingList, Money, Page, SectionTitle, Segmented, TopBar,
} from '@/components/ui';
import { BillStatusBadge, MethodLabel, ReceiptView } from '@/components/domain';
import { CollectDueSheet, PaymentForm, type SettlementPayload } from '@/components/payment';
import { toast } from '@/components/toast';
import { BillDetailView } from './shared';
import type { BillStatus, DueRecord, Payment } from '@/types/domain';

export function OwnerBillDetail() {
  const r = useRestaurant();
  const { billId = '' } = useParams();
  const navigate = useNav();
  const { data, isLoading, error, refetch } = useBillDetail(r.id, billId);
  return (
    <>
      <TopBar back titleNode={<><L k="bill" inline /> {data ? `#${data.bill.bill_no}` : ''}</>} />
      <Page>
        {isLoading ? <LoadingList /> : error || !data ? <ErrorState error={error} onRetry={refetch} /> : (
          <BillDetailView detail={data} onChanged={() => void refetch()} actions={<>
            {data.bill.status === 'open' && <Button variant="success" icon={HandCoins} label="receive_payment" onClick={() => navigate(`/owner/bills/${billId}/pay`)} />}
            {data.due?.status === 'open' && <Button variant="primary" icon={Hourglass} label="collect" onClick={() => navigate(`/owner/dues/${data.due!.id}`)} />}
          </>} />
        )}
      </Page>
    </>
  );
}

type OpenBill = { id: string; bill_no: number; table_label_snapshot: string | null; total_amount: number; due_amount: number; created_at: string; source: string };

export function OpenBillsPage() {
  const r = useRestaurant();
  const navigate = useNav();
  const { time } = useI18n();
  const q = useQuery({
    queryKey: qk.openBills(r.id),
    queryFn: async () => {
      const { data, error } = await supabase.from('bills').select('id, bill_no, table_label_snapshot, total_amount, due_amount, created_at, source')
        .eq('restaurant_id', r.id).eq('status', 'open').order('created_at', { ascending: false }).limit(200);
      if (error) throw error;
      return data as OpenBill[];
    },
  });
  return (
    <>
      <TopBar back="/owner" title="open_bills_title" />
      <Page>
        {q.isLoading ? <LoadingList /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !q.data?.length ? <EmptyState icon={CheckCircle} title="no_open_bills" /> : (
          <Card className="py-1">
            {q.data.map((b) => (
              <ListRow key={b.id} leading={<IconTile icon={Receipt} tone="warn" />}
                title={<>#{b.bill_no} · {b.table_label_snapshot ? <L k="table_label_x" vars={{ label: b.table_label_snapshot }} inline /> : <L k="source_direct" inline />}</>}
                subtitle={time(b.created_at)} right={<Money value={b.due_amount} className="text-[18px] font-bold" />}
                onClick={() => navigate(`/owner/bills/${b.id}/pay`)} />
            ))}
          </Card>
        )}
      </Page>
    </>
  );
}

export function OwnerSettlePage() {
  const r = useRestaurant();
  const { billId = '' } = useParams();
  const navigate = useNav();
  const qc = useQueryClient();
  const busyFlow = useBusyFlow();
  const { data, isLoading, error, refetch } = useBillDetail(r.id, billId);
  const idem = useIdempotencyKey();
  const [busy, setBusy] = useState(false);
  const submit = async (p: SettlementPayload) => {
    setBusy(true);
    busyFlow.enter();
    try {
      await rpc('settle_bill', { p_bill_id: billId, p_payments: p.payments, p_due: p.due, p_idempotency_key: idem.key });
      idem.renew();
      toast.success('payment_saved');
      void qc.invalidateQueries({ queryKey: ['r', r.id] });
      navigate(`/owner/receipts/${billId}`, { replace: true });
    } catch (e) {
      toast.error(e, e instanceof AppError && e.isNetwork ? { label: 'try_again', run: () => void submit(p) } : undefined);
    } finally {
      setBusy(false);
      busyFlow.leave();
    }
  };
  return (
    <>
      <TopBar back={`/owner/bills/${billId}`} titleNode={<><L k="pay_title" inline /> {data ? `· #${data.bill.bill_no}` : ''}</>} />
      <Page>
        {isLoading ? <LoadingList /> : error || !data ? <ErrorState error={error} onRetry={refetch} /> : data.bill.status !== 'open' ? <ErrorState error={new AppError('BILL_NOT_OPEN')} /> : (
          <PaymentForm totalDue={Number(data.bill.due_amount)} busy={busy} onSubmit={(p) => void submit(p)} />
        )}
      </Page>
    </>
  );
}

export function OwnerReceiptPage() {
  const r = useRestaurant();
  const { billId = '' } = useParams();
  const navigate = useNav();
  const { data, isLoading, error, refetch } = useBillDetail(r.id, billId);
  return (
    <>
      <TopBar back="/owner" title="receipt" />
      <Page>
        {isLoading ? <LoadingList /> : error || !data ? <ErrorState error={error} onRetry={refetch} /> : (
          <>
            <ReceiptView detail={data} />
            <div className="no-print mt-4 flex flex-col gap-2">
              <Button size="lg" block icon={Printer} label="print" onClick={() => window.print()} />
              <Button size="lg" block variant="neutral" label="details" onClick={() => navigate(`/owner/bills/${billId}`)} />
              <Button size="lg" block variant="ghost" label="go_home" onClick={() => navigate('/owner')} />
            </div>
          </>
        )}
      </Page>
    </>
  );
}

type DueRow = { due_id: string; bill_id: string; bill_no: number; source: string; table_label: string | null; original_amount: number; outstanding_amount: number; reason: string; customer_name: string | null; customer_phone: string | null; status: string; created_at: string; created_by_name: string };

export function DuesPage() {
  const r = useRestaurant();
  const navigate = useNav();
  const { date, s } = useI18n();
  const [status, setStatus] = useState<'open' | 'settled' | 'written_off'>('open');
  const [search, setSearch] = useState('');
  const q = useQuery({
    queryKey: [...qk.dues(r.id, status), search],
    queryFn: () => rpc<DueRow[]>('report_dues', { p_restaurant_id: r.id, p_status: status, p_search: search || null }),
  });
  const total = (q.data ?? []).reduce((a, d) => a + Number(d.outstanding_amount), 0);
  return (
    <>
      <TopBar back="/owner" title="dues_title" />
      <Page>
        <Segmented value={status} onChange={setStatus} options={[{ value: 'open', label: 'due_open' }, { value: 'settled', label: 'due_settled' }, { value: 'written_off', label: 'due_written_off' }]} />
        <div className="input my-3 flex items-center gap-2 py-0">
          <MagnifyingGlass size={22} weight="bold" className="shrink-0 text-ink-3" aria-hidden />
          <input className="min-h-12 min-w-0 flex-1 bg-transparent outline-none" placeholder={s('search_placeholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {status === 'open' && <Card className="rise mb-3 flex items-center justify-between"><span className="font-semibold"><L k="own_outstanding_dues" /></span><Money value={total} className="text-[28px] font-bold text-due" /></Card>}
        {q.isLoading ? <LoadingList /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !q.data?.length ? <EmptyState icon={Hourglass} title="no_dues" /> : (
          <Card className="py-1">
            {q.data.map((d) => (
              <ListRow key={d.due_id} leading={<IconTile icon={Hourglass} tone={status === 'open' ? 'due' : 'mute'} />}
                title={<>{d.customer_name || <L k="due" inline />} · #{d.bill_no}</>}
                subtitle={<>{d.reason} · <L k="due_since" vars={{ date: date(d.created_at) }} inline /> · {d.created_by_name}</>}
                right={<Money value={status === 'open' ? d.outstanding_amount : d.original_amount} className="text-[18px] font-bold" />}
                onClick={() => navigate(`/owner/dues/${d.due_id}`)} />
            ))}
          </Card>
        )}
      </Page>
    </>
  );
}

export function DueDetailPage() {
  const r = useRestaurant();
  const { dueId = '' } = useParams();
  const navigate = useNav();
  const qc = useQueryClient();
  const { dateTime } = useI18n();
  const collectIdem = useIdempotencyKey();
  const writeIdem = useIdempotencyKey();
  const [collectOpen, setCollectOpen] = useState(false);
  const [writeOpen, setWriteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const due = useQuery({
    queryKey: ['r', r.id, 'due', dueId],
    queryFn: async () => {
      const { data, error } = await supabase.from('due_records').select('*').eq('id', dueId).single();
      if (error) throw new AppError('DUE_NOT_FOUND');
      return data as DueRecord & { bill_id: string };
    },
  });
  const bill = useBillDetail(r.id, due.data?.bill_id);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['r', r.id] });
  };
  const collect = async (v: { amount: number; method: string; reference: string | null; amount_tendered: number | null }) => {
    setBusy(true);
    try {
      await rpc('collect_due_payment', { p_due_id: dueId, p_amount: v.amount, p_method: v.method, p_reference: v.reference, p_amount_tendered: v.amount_tendered, p_idempotency_key: collectIdem.key });
      collectIdem.renew();
      toast.success('collected_ok');
      setCollectOpen(false);
      refresh();
      navigate(`/owner/receipts/${due.data!.bill_id}`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const writeOff = async (reason: string) => {
    setBusy(true);
    try {
      await rpc('write_off_due', { p_due_id: dueId, p_reason: reason, p_idempotency_key: writeIdem.key });
      writeIdem.renew();
      toast.success('written_off_ok');
      setWriteOpen(false);
      refresh();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  if (due.isLoading) return <><TopBar back title="due" /><Page><LoadingList /></Page></>;
  if (due.error || !due.data) return <><TopBar back title="due" /><ErrorState error={due.error} onRetry={due.refetch} /></>;
  const d = due.data;
  const collections = (bill.data?.payments ?? []).filter((p: Payment) => p.kind === 'due_collection');
  return (
    <>
      <TopBar back="/owner/dues" titleNode={<><L k="due" inline /> · #{bill.data ? bill.data.bill.bill_no : ''}</>} />
      <Page>
        <Card>
          <div className="mb-2 flex items-center justify-between"><span className="text-[19px] font-bold">{d.customer_name || '—'}</span>{bill.data && <BillStatusBadge status={bill.data.bill.status as BillStatus} />}</div>
          {d.customer_phone && <a href={`tel:${d.customer_phone}`} className="font-semibold text-brand">{d.customer_phone}</a>}
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div><div className="text-[14px] text-ink-2"><L k="original" inline /></div><Money value={d.original_amount} className="text-[20px] font-bold" /></div>
            <div><div className="text-[14px] text-ink-2"><L k="outstanding" inline /></div><Money value={d.outstanding_amount} className="text-[20px] font-bold text-due" /></div>
          </div>
          <p className="mt-3"><L k="due_note" inline />: {d.reason}{d.note ? ` · ${d.note}` : ''}</p>
          <p className="text-[14px] text-ink-2">{dateTime(d.created_at)}</p>
          {d.status === 'written_off' && <p className="mt-2 font-semibold text-ink-2"><L k="due_written_off" inline />: {d.write_off_reason}</p>}
          <Button className="mt-3" variant="ghost" icon={Receipt} label="details" onClick={() => navigate(`/owner/bills/${d.bill_id}`)} />
        </Card>
        {collections.length > 0 && (
          <>
            <SectionTitle k="payments" />
            <Card className="py-1">
              {collections.map((p) => (
                <ListRow key={p.id} title={<span className={p.status === 'void' ? 'line-through opacity-60' : ''}><Money value={p.amount} /> · <MethodLabel method={p.method} /></span>} subtitle={<>{p.collected_by_name} · {dateTime(p.collected_at)}</>} />
              ))}
            </Card>
          </>
        )}
        {d.status === 'open' && <Button className="mt-6" variant="danger" size="lg" block icon={XCircle} label="write_off" onClick={() => setWriteOpen(true)} />}
      </Page>
      {d.status === 'open' && (
        <BottomActionBar><Button size="xl" block variant="success" icon={HandCoins} className="justify-center" label="collect" onClick={() => setCollectOpen(true)} /></BottomActionBar>
      )}
      <CollectDueSheet open={collectOpen} onClose={() => setCollectOpen(false)} outstanding={Number(d.outstanding_amount)} busy={busy} onSubmit={(v) => void collect(v)} />
      <ConfirmDialog open={writeOpen} onClose={() => setWriteOpen(false)} onConfirm={(reason) => void writeOff(reason)} busy={busy}
        title="write_off_q" explain="write_off_explain" confirmLabel="write_off" variant="danger" requireReason />
    </>
  );
}
