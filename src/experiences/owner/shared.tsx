// Owner-side shared pieces: date range filter, full bill detail (FR-OWN-RPT-05), CSV export.
import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarBlank, DotsThreeVertical, Printer, XCircle } from '@phosphor-icons/react';
import { DataName, L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { addDays, rangeFor, type RangeKey } from '@/lib/time';
import type { BillDetail, TimelineEvent } from '@/types/domain';
import { Button, Card, Chip, ConfirmDialog, cx, Money, SectionTitle, Sheet, TextInput } from '@/components/ui';
import { BillStatusBadge, MethodLabel, ReceiptView } from '@/components/domain';
import { StageBadge } from '@/components/adjust';
import { toast } from '@/components/toast';
import { rpc } from '@/lib/rpc';
import { useIdempotencyKey } from '@/lib/idempotency';

export type Range = { key: RangeKey; from: string; to: string };

export function useRange(today: string, initial: RangeKey = 'today'): [Range, (r: Range) => void] {
  const [range, setRange] = useState<Range>(() => ({ key: initial, ...rangeFor(initial, today) }));
  return [range, setRange];
}

export function DateRangeBar({ today, value, onChange }: { today: string; value: Range; onChange: (r: Range) => void }) {
  const [custom, setCustom] = useState(false);
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  const { date } = useI18n();
  const opts: Array<{ k: RangeKey; label: MessageKey }> = [
    { k: 'today', label: 'today' }, { k: 'yesterday', label: 'yesterday' }, { k: 'last7', label: 'last7' }, { k: 'month', label: 'this_month' }, { k: 'custom', label: 'custom_range' },
  ];
  return (
    <div className="mb-4">
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {opts.map((o) => (
          <Chip key={o.k} selected={value.key === o.k} icon={o.k === 'custom' ? CalendarBlank : undefined}
            onClick={() => (o.k === 'custom' ? setCustom(true) : onChange({ key: o.k, ...rangeFor(o.k, today) }))}>
            <L k={o.label} inline />
          </Chip>
        ))}
      </div>
      <p className="mt-1 text-[13px] text-ink-2">{value.from === value.to ? date(value.from) : `${date(value.from)} – ${date(value.to)}`}</p>
      <Sheet open={custom} onClose={() => setCustom(false)} title="custom_range">
        <label className="field-label"><L k="from" inline /></label>
        <TextInput type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
        <label className="field-label mt-3"><L k="to" inline /></label>
        <TextInput type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
        <Button className="mt-4" size="lg" block label="apply" disabled={!from || !to || to < from || to > addDays(from, 366)}
          onClick={() => { onChange({ key: 'custom', from, to }); setCustom(false); }} />
      </Sheet>
    </div>
  );
}

export function downloadCsv(filename: string, header: string[], rows: Array<Array<string | number | null | undefined>>) {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [header, ...rows].map((r) => r.map(esc).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const TL_KEY: Record<string, MessageKey> = {
  order_created: 'tl_order_created', order_status: 'tl_order_status', adjustment: 'tl_adjustment', bill_created: 'tl_bill_created',
  payment: 'tl_payment', payment_void: 'tl_payment_void', due_created: 'tl_due_created', due_written_off: 'tl_due_written_off',
  bill_voided: 'tl_bill_voided', session_closed: 'tl_session_closed',
};

function TimelineRow({ e }: { e: TimelineEvent }) {
  const { time, s, pick, digits } = useI18n();
  const to = e.to ? s(`st_${e.to}` as MessageKey) : '';
  const vars = { no: digits(String(e.order_no ?? e.bill_no ?? '')), to, amount: String(e.amount ?? ''), from: String(e.from ?? ''), item: pick(e.item_name_bn as string, e.item_name_en as string).primary };
  return (
    <li className="relative border-l-2 border-line pb-3 pl-4">
      <span className="absolute -left-[7px] top-1.5 h-3 w-3 rounded-full bg-brand" aria-hidden />
      <div className="text-[13px] text-ink-3">{time(e.at)}</div>
      <div className="font-medium">
        <L k={TL_KEY[e.type] ?? 'details'} vars={vars} inline /> {e.is_undo ? <L k="undo_mark" inline /> : null}
        {typeof e.actor_name === 'string' && <span className="text-ink-2"> <L k="by_x" vars={{ name: e.actor_name }} inline /></span>}
      </div>
      {typeof e.reason === 'string' && <div className="text-[14px] text-ink-2">{s('reason')}: {e.reason}</div>}
    </li>
  );
}

/** Full bill details for the owner, including adjustments, every payment, due, void and timeline. */
export function BillDetailView({ detail, onChanged, actions }: { detail: BillDetail; onChanged: () => void; actions?: ReactNode }) {
  const { dateTime, digits } = useI18n();
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  const [voiding, setVoiding] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const b = detail.bill;
  const voidPayment = async (reason: string) => {
    setBusy(true);
    try {
      await rpc('void_payment', { p_payment_id: voiding, p_reason: reason, p_idempotency_key: idem.key });
      idem.renew();
      toast.success('voided');
      void qc.invalidateQueries({ queryKey: ['r', b.restaurant_id] });
      onChanged();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
      setVoiding(null);
    }
  };
  const row = (label: MessageKey, value: ReactNode, strong?: boolean) => (
    <div className={cx('flex justify-between gap-2 py-1', strong && 'text-[17px] font-bold')}><span className="text-ink-2"><L k={label} inline /></span><span className="text-right">{value}</span></div>
  );
  return (
    <>
      <Card>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[22px] font-extrabold">#{digits(String(b.bill_no))}</span>
          <BillStatusBadge status={b.status} />
        </div>
        {row('table', b.source === 'direct' ? <span className="badge bg-info-tint text-info-ink"><L k="source_direct" inline /></span> : digits(b.table_label_snapshot ?? ''))}
        {row('date', dateTime(b.created_at))}
        {detail.session && row('session_times', `${dateTime(detail.session.opened_at)} → ${detail.session.closed_at ? dateTime(detail.session.closed_at) : '…'}`)}
        {detail.orders.length > 0 && row('order_no', detail.orders.map((o) => `#${digits(String(o.order_no))}`).join(', '))}
        {detail.orders.length > 0 && row('original_waiter', [...new Set(detail.orders.map((o) => o.created_by_name))].join(', '))}
        {detail.orders.some((o) => o.picked_up_by_name) && row('pickup_waiter', [...new Set(detail.orders.map((o) => o.picked_up_by_name).filter(Boolean))].join(', '))}
        {row('collectors', [...new Set(detail.payments.filter((p) => p.status === 'valid').map((p) => p.collected_by_name))].join(', ') || '—')}
        {detail.direct_sale && row('direct_description', detail.direct_sale.description ?? '—')}
        <div className="my-2 border-t border-line" />
        {row('original_total', <Money value={detail.original_total} />)}
        {row('final_total', <Money value={b.total_amount} />, true)}
        {row('amount_received', <Money value={b.paid_amount} />)}
        {Number(b.written_off_amount) > 0 && row('sales_written_off', <Money value={b.written_off_amount} />)}
        {row('due_amount', <Money value={b.due_amount} className={Number(b.due_amount) > 0 ? 'font-bold text-due' : ''} />)}
        {detail.due && row('due_note', `${detail.due.reason}${detail.due.customer_name ? ` · ${detail.due.customer_name}` : ''}`)}
        {b.void_reason && row('reason', b.void_reason)}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="neutral" icon={Printer} label="print" onClick={() => setShowReceipt(true)} />
          {actions}
        </div>
      </Card>

      <SectionTitle k="items" />
      <Card className="py-2">
        <ul>
          {detail.items.map((it) => (
            <li key={it.id} className={cx('flex justify-between gap-2 border-b border-line py-2 last:border-0', it.billed_quantity === 0 && 'opacity-60')}>
              <div className={cx('min-w-0', it.billed_quantity === 0 && 'line-through')}>
                <DataName bn={it.item_name_bn} en={it.item_name_en} className="font-medium" />
                <div className="text-[14px] text-ink-2">
                  {it.order_no ? `#${digits(String(it.order_no))} · ` : ''}
                  {it.billed_quantity !== it.ordered_quantity ? <b>{it.ordered_quantity} → {it.billed_quantity}</b> : it.billed_quantity} × <Money value={it.unit_price} />
                </div>
              </div>
              <Money value={it.line_total} className="font-semibold" />
            </li>
          ))}
        </ul>
      </Card>

      {detail.adjustments.length > 0 && (
        <>
          <SectionTitle k="adjustment_history" />
          <Card className="py-2">
            {detail.adjustments.map((a) => (
              <div key={a.id} className="border-b border-line py-2 last:border-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <DataName bn={a.item_name_bn} en={a.item_name_en} className="font-medium" />
                  <StageBadge stage={a.stage} />
                </div>
                <div className="text-[14px] text-ink-2">
                  <b>{a.previous_quantity} → {a.new_quantity}</b> · <L k={`rsn_${a.reason}` as MessageKey} inline />{a.reason_note ? ` (${a.reason_note})` : ''} · {a.adjusted_by_name} · {dateTime(a.created_at)}
                  {a.approval_method === 'owner_pin' && <> · <span className="font-semibold text-ok"><L k="approval_by_pin" inline /></span></>}
                </div>
              </div>
            ))}
          </Card>
        </>
      )}

      <SectionTitle k="payments" />
      <Card className="py-2">
        {!detail.payments.length && <p className="py-2 text-ink-2"><L k="none" inline /></p>}
        {detail.payments.map((p) => (
          <div key={p.id} className={cx('flex items-center justify-between gap-2 border-b border-line py-2 last:border-0', p.status === 'void' && 'opacity-60')}>
            <div className="min-w-0">
              <div className={cx('font-semibold', p.status === 'void' && 'line-through')}><Money value={p.amount} /> · <MethodLabel method={p.method} />{p.reference ? ` · ${p.reference}` : ''}</div>
              <div className="text-[13px] text-ink-2">{p.collected_by_name} · {dateTime(p.collected_at)}{p.kind === 'due_collection' ? ' · ' : ''}{p.kind === 'due_collection' && <L k="sales_due_collections" inline />}</div>
              {p.status === 'void' && <div className="text-[13px] font-semibold text-bad"><L k="voided" inline />: {p.void_reason} · {p.voided_by_name}</div>}
            </div>
            {p.status === 'valid' && (
              <button className="btn btn-ghost min-h-11 px-2 text-bad" onClick={() => setVoiding(p.id)}>
                <DotsThreeVertical size={22} aria-hidden /><L k="void_payment" inline />
              </button>
            )}
          </div>
        ))}
      </Card>

      <SectionTitle k="timeline" />
      <Card><ol className="pl-1">{detail.timeline.map((e, i) => <TimelineRow key={i} e={e} />)}</ol></Card>

      <ConfirmDialog open={!!voiding} onClose={() => setVoiding(null)} onConfirm={(r) => void voidPayment(r)} busy={busy}
        title="void_payment_q" explain="void_payment_explain" confirmLabel="void_payment" variant="danger" requireReason />
      <Sheet open={showReceipt} onClose={() => setShowReceipt(false)} title="receipt">
        <ReceiptView detail={detail} />
        <div className="mt-4 flex gap-2 no-print">
          <Button className="flex-1" size="lg" icon={Printer} label="print" onClick={() => window.print()} />
          <Button className="flex-1" size="lg" variant="neutral" icon={XCircle} label="close" onClick={() => setShowReceipt(false)} />
        </div>
      </Sheet>
    </>
  );
}
