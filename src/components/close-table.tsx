// "টেবিল খালি / TABLE IS EMPTY NOW" (FR-SES-01…04, W-37) with guard blockers and fix-it shortcuts.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Broom, Hourglass, Receipt, CookingPot } from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import type { SessionDetail } from '@/types/domain';
import { rpc } from '@/lib/rpc';
import { useIdempotencyKey } from '@/lib/idempotency';
import { play, speak } from '@/lib/audio';
import { usePrefs } from '@/app/stores';
import { Button, ConfirmDialog, Money } from './ui';
import { toast } from './toast';

export function CloseTableSection({ rid, detail, base, onClosed }: { rid: string; detail: SessionDetail; base: 'waiter' | 'owner'; onClosed: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { digits } = useI18n();
  const voice = usePrefs((s) => s.voice);
  const idem = useIdempotencyKey();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const guard = detail.close_guard;
  const label = detail.table.label;
  const due = Number(detail.outstanding_due);

  const close = async () => {
    setBusy(true);
    try {
      await rpc('close_table_session', { p_session_id: detail.session.id, p_idempotency_key: idem.key });
      idem.renew();
      play('success');
      if (voice) speak(`টেবিল ${label} খালি হয়েছে`, `Table ${label} is now empty`);
      toast.success('table_emptied', { label });
      void qc.invalidateQueries({ queryKey: ['r', rid] });
      setConfirm(false);
      onClosed();
    } catch (e) {
      toast.error(e);
      void qc.invalidateQueries({ queryKey: ['r', rid, 'session', detail.session.id] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-6">
      {!guard.can_close && (
        <div className="mb-3 flex flex-col gap-2">
          {guard.blockers.map((b) => {
            if (b.code === 'SESSION_HAS_UNBILLED_ORDERS') {
              return (
                <div key={b.code} className="flex items-center justify-between gap-2 rounded-2xl bg-warn-tint p-3 text-warn-ink">
                  <span className="flex items-center gap-2 font-semibold"><Receipt size={22} aria-hidden /><L k="blocker_unbilled" vars={{ n: b.count ?? 0 }} inline /></span>
                  {base === 'waiter' && <Button variant="neutral" label="make_bill" onClick={() => navigate(`/waiter/tables/${detail.table.id}/bill`)} />}
                </div>
              );
            }
            if (b.code === 'SESSION_HAS_OPEN_BILLS') {
              const bill = b.refs?.[0];
              return (
                <div key={b.code} className="flex items-center justify-between gap-2 rounded-2xl bg-warn-tint p-3 text-warn-ink">
                  <span className="flex items-center gap-2 font-semibold"><Hourglass size={22} aria-hidden /><L k="blocker_open_bills" inline /> {bill?.bill_no ? `#${digits(String(bill.bill_no))}` : ''}</span>
                  {bill?.bill_id && <Button variant="neutral" label="receive_payment" onClick={() => navigate(base === 'waiter' ? `/waiter/bills/${bill.bill_id}/pay` : `/owner/bills/${bill.bill_id}/pay`)} />}
                </div>
              );
            }
            return (
              <div key={b.code} className="flex items-center gap-2 rounded-2xl bg-warn-tint p-3 font-semibold text-warn-ink">
                <CookingPot size={22} aria-hidden /><L k="blocker_kitchen" vars={{ nos: (b.refs ?? []).map((r) => digits(String(r.order_no))).join(', #') }} inline />
              </div>
            );
          })}
        </div>
      )}
      {due > 0 && guard.can_close && (
        <p className="mb-2 rounded-2xl bg-due-tint p-3 font-semibold text-due-ink"><L k="dues_remain" vars={{ amount: digits(String(due)) }} inline /> · <Money value={due} /></p>
      )}
      <Button size="xl" block variant="success" icon={Broom} label="table_empty" disabled={!guard.can_close} onClick={() => setConfirm(true)} />
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => void close()} busy={busy}
        title="table_empty_q" titleVars={{ label }} confirmLabel="table_empty_yes" variant="success" />
    </section>
  );
}
