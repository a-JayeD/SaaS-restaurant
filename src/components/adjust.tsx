// Adjustment sheet (FR-BILL-02/03) and owner-PIN approval (D-08).
import { useEffect, useState } from 'react';
import { ShieldCheck, Warning } from '@phosphor-icons/react';
import { DataName, L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import type { AdjustmentReason, OrderItem, OrderStatus, Stage } from '@/types/domain';
import { rpc } from '@/lib/rpc';
import { toAppError } from '@/lib/errors';
import { Button, Chip, cx, Money, PinPad, QuantityStepper, Sheet, TextInput } from './ui';
import { toast } from './toast';
import { play } from '@/lib/audio';

export const REASONS: AdjustmentReason[] = ['not_consumed', 'wrong_entry', 'customer_cancelled', 'out_of_stock', 'quality_issue', 'other'];
export const stageOf = (s: OrderStatus): Stage => (s === 'new' ? 'before_kitchen' : s === 'preparing' ? 'in_kitchen' : 'served');
const STAGE_KEY: Record<Stage, MessageKey> = { before_kitchen: 'stage_before_kitchen', in_kitchen: 'stage_in_kitchen', served: 'stage_served' };

export type DraftAdjustment = { order_item_id: string; new_quantity: number; reason: AdjustmentReason; note?: string; stage: Stage };

export function StageBadge({ stage }: { stage: Stage }) {
  const cls = stage === 'served' ? 'bg-bad-tint text-bad-ink' : stage === 'in_kitchen' ? 'bg-warn-tint text-warn-ink' : 'bg-info-tint text-info-ink';
  return <span className={cx('badge', cls)}><L k={STAGE_KEY[stage]} inline /></span>;
}

export function AdjustSheet({ open, onClose, item, orderStatus, existing, policy, onSave }: {
  open: boolean; onClose: () => void; item: OrderItem | null; orderStatus: OrderStatus; existing?: DraftAdjustment;
  policy: 'owner_pin' | 'reason_only'; onSave: (a: DraftAdjustment | null) => void;
}) {
  const { s } = useI18n();
  const [qty, setQty] = useState(0);
  const [reason, setReason] = useState<AdjustmentReason | null>(null);
  const [note, setNote] = useState('');
  const stage = stageOf(orderStatus);
  useEffect(() => {
    if (open && item) {
      setQty(existing?.new_quantity ?? item.quantity);
      setReason(existing?.reason ?? (stage === 'served' ? 'not_consumed' : null));
      setNote(existing?.note ?? '');
    }
  }, [open, item, existing, stage]);
  if (!item) return null;
  const changed = qty < item.quantity;
  const noteNeeded = reason === 'other' && note.trim().length < 3;
  return (
    <Sheet open={open} onClose={onClose} title="adjust_title">
      <div className="mb-3 flex items-start justify-between gap-3">
        <DataName bn={item.item_name_bn} en={item.item_name_en} className="text-[19px] font-bold" />
        <StageBadge stage={stage} />
      </div>
      {stage === 'served' && (
        <p className="mb-3 flex gap-2 rounded-2xl bg-bad-tint p-3 text-[15px] font-medium text-bad-ink" role="alert">
          <Warning size={22} weight="fill" className="shrink-0" aria-hidden /><L k={policy === 'owner_pin' ? 'served_warning' : 'served_warning_reason'} />
        </p>
      )}
      <p className="mb-3 text-[14px] text-ink-2"><L k="adjust_explain" /></p>
      <div className="mb-4 flex items-center justify-between rounded-2xl bg-surface-2 p-3">
        <span className="money text-[22px] font-bold">{item.quantity} → {qty}</span>
        <QuantityStepper value={qty} onChange={(v) => setQty(Math.max(0, Math.min(item.quantity, v)))} max={item.quantity} label={s('quantity')} />
      </div>
      {item.unit_price !== null && changed && (
        <p className="mb-3 text-right text-[15px]"><Money value={Number(item.unit_price) * item.quantity} strike /> → <b><Money value={Number(item.unit_price) * qty} /></b></p>
      )}
      <p className="mb-2 font-semibold"><L k="reason" /></p>
      <div className="mb-3 flex flex-wrap gap-2">
        {REASONS.map((r) => <Chip key={r} selected={reason === r} onClick={() => setReason(r)}><L k={`rsn_${r}` as MessageKey} inline /></Chip>)}
      </div>
      <TextInput value={note} maxLength={180} onChange={(e) => setNote(e.target.value)} placeholder={s(reason === 'other' ? 'reason_note_required' : 'note_placeholder')} invalid={noteNeeded} />
      <div className="mt-5 flex flex-col gap-2">
        <Button size="lg" block label="done" disabled={!changed || !reason || noteNeeded}
          onClick={() => onSave({ order_item_id: item.id, new_quantity: qty, reason: reason!, note: note.trim() || undefined, stage })} />
        {existing && <Button size="lg" block variant="neutral" label="cancel" onClick={() => onSave(null)} />}
      </div>
    </Sheet>
  );
}

/** Owner types the approval PIN on the waiter's device → single-use 10-minute grant bound to this waiter. */
export function PinApprovalSheet({ open, restaurantId, onClose, onGranted }: { open: boolean; restaurantId: string; onClose: () => void; onGranted: (grantId: string) => void }) {
  const { p, time } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) setError(null);
  }, [open]);
  const submit = async (pin: string) => {
    setBusy(true);
    try {
      const r = await rpc<{ ok: boolean; grant_id?: string; reason?: string; attempts_left?: number; locked_until?: string }>('verify_approval_pin', { p_restaurant_id: restaurantId, p_pin: pin });
      if (r.ok && r.grant_id) {
        play('success');
        toast.success('approved');
        onGranted(r.grant_id);
        return;
      }
      const msg = r.reason === 'LOCKED' ? p('pin_locked', { t: time(r.locked_until ?? null) }) : r.reason === 'PIN_NOT_SET' ? p('pin_not_set') : p('pin_wrong', { n: r.attempts_left ?? 0 });
      setError(`${msg.bn} · ${msg.en}`);
    } catch (e) {
      toast.error(toAppError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="mb-4 flex items-center gap-3 rounded-2xl bg-warn-tint p-3 text-warn-ink">
        <ShieldCheck size={30} weight="fill" aria-hidden /><span className="font-semibold"><L k="owner_approval_needed" /></span>
      </div>
      <PinPad onSubmit={submit} error={error} busy={busy} />
    </Sheet>
  );
}
