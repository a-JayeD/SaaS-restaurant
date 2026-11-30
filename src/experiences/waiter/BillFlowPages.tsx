// S-WTR-07…11: make bill (select orders + adjust), bill preview, payment, receipt + table empty.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CheckSquare, HandCoins, Printer, Receipt, Square, Table as TableIcon, XCircle, Hourglass } from '@phosphor-icons/react';
import { DataName, L, useI18n } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { useBusyFlow, usePrefs } from '@/app/stores';
import { useBillDetail, useOpenSessionForTable, useSessionDetail, useSettings } from '@/modules/api';
import {
  BottomActionBar, Button, Chip, ConfirmDialog, cx, EmptyState, ErrorState, LoadingList, Money, Page, TopBar,
} from '@/components/ui';
import { OrderStatusBadge, ReceiptView } from '@/components/domain';
import { AdjustSheet, PinApprovalSheet, StageBadge, type DraftAdjustment } from '@/components/adjust';
import { CollectDueSheet, PaymentForm, type SettlementPayload } from '@/components/payment';
import { CloseTableSection } from '@/components/close-table';
import { toast } from '@/components/toast';
import { rpc } from '@/lib/rpc';
import { AppError } from '@/lib/errors';
import { useIdempotencyKey } from '@/lib/idempotency';
import { mulMoney, previewBillTotals, sumMoney } from '@/lib/money';
import { play } from '@/lib/audio';
import type { MessageKey } from '@/i18n/messages';
import type { OrderItem, OrderStatus } from '@/types/domain';

function useBusyGuard() {
  const busy = useBusyFlow();
  useEffect(() => {
    busy.enter();
    return () => busy.leave();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

export function MakeBill() {
  const r = useRestaurant();
  const { tableId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { digits } = useI18n();
  useBusyGuard();
  const table = useOpenSessionForTable(r.id, tableId);
  const detail = useSessionDetail(r.id, table.data?.session_id);
  const idem = useIdempotencyKey();
  const unbilled = useMemo(() => (detail.data?.orders ?? []).filter((o) => !o.bill_id && o.status !== 'cancelled'), [detail.data]);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftAdjustment>>({});
  const [editing, setEditing] = useState<{ item: OrderItem; status: OrderStatus } | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const sel = selected ?? new Set(unbilled.map((o) => o.id));
  // Fresh settings (VAT/service charge may change mid-shift); the login context is only the fallback.
  // The server computes the authoritative totals either way.
  const settings = useSettings(r.id).data ?? r.settings;
  const policy = settings.served_correction_policy;

  const chosen = unbilled.filter((o) => sel.has(o.id));
  const effective = (it: OrderItem) => drafts[it.id]?.new_quantity ?? it.quantity;
  const subtotal = sumMoney(chosen.flatMap((o) => o.items.map((it) => mulMoney(it.unit_price ?? 0, effective(it)))));
  const preview = previewBillTotals(subtotal, Number(settings.vat_percent), Number(settings.service_charge_percent));
  const relevantDrafts = Object.values(drafts).filter((d) => chosen.some((o) => o.items.some((i) => i.id === d.order_item_id)));

  const generate = async (grantId: string | null) => {
    setBusy(true);
    try {
      const res = await rpc<{ bill_id: string }>('create_bill', {
        p_session_id: table.data!.session_id,
        p_order_ids: chosen.map((o) => o.id),
        p_adjustments: relevantDrafts.map(({ order_item_id, new_quantity, reason, note }) => ({ order_item_id, new_quantity, reason, note: note ?? null })),
        p_approval_grant_id: grantId,
        p_idempotency_key: idem.key,
      });
      idem.renew();
      play('success');
      void qc.invalidateQueries({ queryKey: ['r', r.id] });
      navigate(`/waiter/bills/${res.bill_id}`, { replace: true });
    } catch (e) {
      if (e instanceof AppError && (e.code === 'APPROVAL_REQUIRED' || e.code === 'APPROVAL_INVALID')) setPinOpen(true);
      else if (e instanceof AppError && e.code === 'ORDER_ALREADY_BILLED' && e.detail?.bill_id) {
        toast.error(e);
        navigate(`/waiter/bills/${e.detail.bill_id}`, { replace: true });
      } else {
        toast.error(e, e instanceof AppError && e.isNetwork ? { label: 'try_again', run: () => void generate(grantId) } : undefined);
        void detail.refetch();
      }
    } finally {
      setBusy(false);
    }
  };
  const onGenerate = () => {
    if (policy === 'owner_pin' && relevantDrafts.some((d) => d.stage === 'served')) setPinOpen(true);
    else void generate(null);
  };

  const back = `/waiter/tables/${tableId}`;
  if (table.isLoading || detail.isLoading) return <><TopBar back={back} title="make_bill" /><Page><LoadingList /></Page></>;
  if (table.error || detail.error) return <><TopBar back={back} title="make_bill" /><ErrorState error={table.error ?? detail.error} /></>;
  if (!unbilled.length) return <><TopBar back={back} title="make_bill" /><Page><EmptyState icon={Receipt} title="no_unbilled" action={<Button size="lg" label="back_to_table" onClick={() => navigate(back)} />} /></Page></>;

  return (
    <>
      <TopBar back={back} titleNode={<><L k="make_bill" inline /> · <L k="table_label_x" vars={{ label: table.data?.label ?? '' }} inline /></>} />
      <Page>
        <p className="mb-1 font-semibold"><L k="select_orders" /></p>
        <p className="mb-3 text-[14px] text-ink-2"><L k="tap_line_to_adjust" /></p>
        <div className="flex flex-col gap-3">
          {unbilled.map((o) => {
            const on = sel.has(o.id);
            return (
              <section key={o.id} className={cx('frost p-3', !on && 'opacity-60')}>
                <button className="mb-2 flex w-full items-center gap-3 text-left" onClick={() => {
                  const next = new Set(sel);
                  if (on) next.delete(o.id); else next.add(o.id);
                  setSelected(next);
                }} aria-pressed={on}>
                  {on ? <CheckSquare size={30} weight="fill" className="text-brand" aria-hidden /> : <Square size={30} className="text-ink-3" aria-hidden />}
                  <span className="flex-1 text-[18px] font-bold">#{digits(String(o.order_no))} <span className="text-[14px] font-medium text-ink-2">· {o.created_by_name}</span></span>
                  <OrderStatusBadge status={o.status} />
                </button>
                <ul className="flex flex-col">
                  {o.items.filter((i) => i.quantity > 0).map((it) => {
                    const d = drafts[it.id];
                    const q = effective(it);
                    return (
                      <li key={it.id}>
                        <button disabled={!on} onClick={() => setEditing({ item: it, status: o.status })}
                          className={cx('flex w-full items-center justify-between gap-2 rounded-xl px-2 py-2 text-left active:bg-surface-2', d && 'bg-warn-tint')}>
                          <span className={cx('min-w-0', q === 0 && 'line-through opacity-60')}>
                            <DataName bn={it.item_name_bn} en={it.item_name_en} className="font-medium" />
                            <span className="block text-[14px] text-ink-2">{d ? <>{it.quantity} → <b>{q}</b></> : q} × <Money value={it.unit_price} /></span>
                          </span>
                          <span className="flex flex-col items-end gap-1">
                            <Money value={mulMoney(it.unit_price ?? 0, q)} className="font-bold" strike={q === 0} />
                            {d && <StageBadge stage={d.stage} />}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
        <div className="frost mt-4 p-4">
          {(preview.vat > 0 || preview.serviceCharge > 0) && (
            <>
              <div className="flex justify-between"><L k="subtotal" inline /><Money value={preview.subtotal} /></div>
              {preview.vat > 0 && <div className="flex justify-between"><L k="vat" inline /><Money value={preview.vat} /></div>}
              {preview.serviceCharge > 0 && <div className="flex justify-between"><L k="service_charge" inline /><Money value={preview.serviceCharge} /></div>}
            </>
          )}
          <div className="flex items-baseline justify-between"><span className="font-semibold"><L k="total" /></span><Money value={preview.total} className="text-[28px] font-extrabold" /></div>
          <p className="mt-1 text-[12px] text-ink-3"><L k="bill_preview_note" inline /></p>
        </div>
      </Page>
      <BottomActionBar>
        <Button size="xl" block icon={Receipt} label="generate_bill" loading={busy} disabled={!chosen.length} onClick={onGenerate} />
      </BottomActionBar>
      <AdjustSheet open={!!editing} item={editing?.item ?? null} orderStatus={editing?.status ?? 'new'} existing={editing ? drafts[editing.item.id] : undefined} policy={policy}
        onClose={() => setEditing(null)}
        onSave={(a) => {
          if (editing) setDrafts((d) => {
            const next = { ...d };
            if (a) next[editing.item.id] = a; else delete next[editing.item.id];
            return next;
          });
          setEditing(null);
        }} />
      <PinApprovalSheet open={pinOpen} restaurantId={r.id} onClose={() => setPinOpen(false)} onGranted={(g) => { setPinOpen(false); void generate(g); }} />
    </>
  );
}

const VOID_REASONS: MessageKey[] = ['rsn_wrong_bill', 'rsn_more_orders', 'rsn_other'];

export function WaiterBill() {
  const r = useRestaurant();
  const { billId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useBillDetail(r.id, billId);
  const idem = useIdempotencyKey();
  const collectIdem = useIdempotencyKey();
  const [voidOpen, setVoidOpen] = useState(false);
  const [collectOpen, setCollectOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (isLoading) return <><TopBar back title="bill" /><Page><LoadingList /></Page></>;
  if (error || !data) return <><TopBar back title="bill" /><ErrorState error={error} onRetry={refetch} /></>;
  const b = data.bill;
  const back = b.table_id ? `/waiter/tables/${b.table_id}` : '/waiter';
  const sessionOpen = data.session?.status === 'open';
  const doVoid = async (reason: string) => {
    setBusy(true);
    try {
      await rpc('void_bill', { p_bill_id: b.id, p_reason: reason, p_idempotency_key: idem.key });
      idem.renew();
      toast.success('bill_cancelled');
      void qc.invalidateQueries({ queryKey: ['r', r.id] });
      navigate(back, { replace: true });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
      setVoidOpen(false);
    }
  };
  const collect = async (v: { amount: number; method: string; reference: string | null; amount_tendered: number | null }) => {
    setBusy(true);
    try {
      await rpc('collect_due_payment', { p_due_id: data.due!.id, p_amount: v.amount, p_method: v.method, p_reference: v.reference, p_amount_tendered: v.amount_tendered, p_idempotency_key: collectIdem.key });
      collectIdem.renew();
      play('success');
      toast.success('collected_ok');
      setCollectOpen(false);
      void qc.invalidateQueries({ queryKey: ['r', r.id] });
      navigate(`/waiter/bills/${b.id}/receipt`, { replace: true });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <TopBar back={back} titleNode={<><L k="bill" inline /> #{b.bill_no}</>} right={<Button variant="ghost" icon={Printer} label="print" onClick={() => window.print()} />} />
      <Page>
        <ReceiptView detail={data} showStamp={b.status !== 'open'} />
        {b.status === 'open' && (
          <Button className="mt-4" variant="danger" size="lg" block icon={XCircle} label="cancel_bill" onClick={() => setVoidOpen(true)} disabled={Number(b.paid_amount) > 0} disabledReason={Number(b.paid_amount) > 0 ? 'err_BILL_HAS_PAYMENTS' : undefined} />
        )}
      </Page>
      <BottomActionBar>
        {b.status === 'open' ? (
          <Button size="xl" block variant="success" icon={HandCoins} label="receive_payment" onClick={() => navigate(`/waiter/bills/${b.id}/pay`)} />
        ) : data.due?.status === 'open' && sessionOpen ? (
          <Button size="xl" block variant="primary" icon={Hourglass} label="collect_due_now" onClick={() => setCollectOpen(true)} />
        ) : (
          <Button size="xl" block variant="neutral" icon={TableIcon} label="back_to_table" onClick={() => navigate(back)} />
        )}
      </BottomActionBar>
      <ConfirmDialog open={voidOpen} onClose={() => setVoidOpen(false)} onConfirm={(reason) => void doVoid(reason)} busy={busy}
        title="cancel_bill_q" explain="cancel_bill_explain" confirmLabel="cancel_bill" variant="danger" reasons={VOID_REASONS} requireReason />
      {data.due && <CollectDueSheet open={collectOpen} onClose={() => setCollectOpen(false)} outstanding={Number(data.due.outstanding_amount)} busy={busy} onSubmit={(v) => void collect(v)} />}
    </>
  );
}

export function WaiterPay() {
  const r = useRestaurant();
  const { billId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  useBusyGuard();
  const { data, isLoading, error, refetch } = useBillDetail(r.id, billId);
  const idem = useIdempotencyKey();
  const [busy, setBusy] = useState(false);
  const submit = async (p: SettlementPayload) => {
    setBusy(true);
    try {
      await rpc('settle_bill', { p_bill_id: billId, p_payments: p.payments, p_due: p.due, p_idempotency_key: idem.key });
      idem.renew();
      play('success');
      toast.success('payment_saved');
      void qc.invalidateQueries({ queryKey: ['r', r.id] });
      navigate(`/waiter/bills/${billId}/receipt`, { replace: true });
    } catch (e) {
      if (e instanceof AppError && e.code === 'BILL_NOT_OPEN') {
        toast.error(e);
        navigate(`/waiter/bills/${billId}/receipt`, { replace: true });
      } else toast.error(e, e instanceof AppError && e.isNetwork ? { label: 'try_again', run: () => void submit(p) } : undefined);
    } finally {
      setBusy(false);
    }
  };
  if (isLoading) return <><TopBar back title="pay_title" /><Page><LoadingList /></Page></>;
  if (error || !data) return <><TopBar back title="pay_title" /><ErrorState error={error} onRetry={refetch} /></>;
  return (
    <>
      <TopBar back={`/waiter/bills/${billId}`} titleNode={<><L k="pay_title" inline /> · #{data.bill.bill_no}</>} subtitle={data.bill.table_label_snapshot ? <L k="table_label_x" vars={{ label: data.bill.table_label_snapshot }} inline /> : undefined} />
      <Page>
        {data.bill.status !== 'open' ? <ErrorState error={new AppError('BILL_NOT_OPEN')} /> : (
          <PaymentForm totalDue={Number(data.bill.due_amount)} busy={busy} onSubmit={(p) => void submit(p)} />
        )}
      </Page>
    </>
  );
}

export function WaiterReceipt() {
  const r = useRestaurant();
  const { billId = '' } = useParams();
  const navigate = useNavigate();
  const prefs = usePrefs();
  const { data, isLoading, error, refetch } = useBillDetail(r.id, billId);
  const session = useSessionDetail(r.id, data?.session?.status === 'open' ? data.session.id : null);
  if (isLoading) return <><TopBar back title="receipt" /><Page><LoadingList /></Page></>;
  if (error || !data) return <><TopBar back title="receipt" /><ErrorState error={error} onRetry={refetch} /></>;
  const back = data.bill.table_id ? `/waiter/tables/${data.bill.table_id}` : '/waiter';
  return (
    <>
      <TopBar back={back} titleNode={<><L k="receipt" inline /> #{data.bill.bill_no}</>} />
      <Page>
        <div className="no-print mb-3 flex items-center justify-between gap-2">
          <span className="text-[14px] font-semibold text-ink-2"><L k="receipt_width" inline /></span>
          <div className="flex gap-2">
            {([58, 80] as const).map((w) => <Chip key={w} selected={prefs.receiptWidth === w} onClick={() => prefs.set({ receiptWidth: w })}>{w} mm</Chip>)}
          </div>
        </div>
        <ReceiptView detail={data} />
        <div className="no-print mt-4 flex flex-col gap-2">
          <Button size="lg" block variant="neutral" icon={Printer} label="print" onClick={() => window.print()} />
          <Button size="lg" block variant="ghost" icon={TableIcon} label="back_to_table" onClick={() => navigate(back)} />
        </div>
        {session.data && <div className="no-print"><CloseTableSection rid={r.id} detail={session.data} base="waiter" onClosed={() => navigate('/waiter', { replace: true })} /></div>}
      </Page>
    </>
  );
}

