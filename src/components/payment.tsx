// Shared settlement form (FR-PAY-01…06, W-36): used by waiter settle and owner counter settle.
import { useMemo, useState } from 'react';
import { CheckCircle, CircleHalf, Hourglass, Plus, Trash, type Icon as PhIcon } from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { PAYMENT_METHODS, type PaymentMethod } from '@/types/domain';
import { fromPaisa, parseAmount, toPaisa } from '@/lib/money';
import { normalizeBdMobile, formatLocalInput } from '@/lib/phone';
import { Button, Chip, cx, Field, Money, MoneyInput, PhoneInput, Sheet, TextInput } from './ui';
import { MethodLabel } from './domain';

export type SettlementPayload = {
  payments: Array<{ amount: number; method: PaymentMethod; amount_tendered?: number; reference?: string }>;
  due: null | { reason: string; note?: string; customer_name?: string; customer_phone?: string };
};

type Mode = 'full' | 'partial' | 'due';
type Line = { amount: string; method: PaymentMethod; tendered: string; reference: string };
const MOBILE: PaymentMethod[] = ['bkash', 'nagad', 'rocket'];
const DUE_REASONS: MessageKey[] = ['due_regular', 'due_later', 'due_short', 'due_other'];

function OptionCard({ icon: Icon, title, hint, selected, onClick, tone }: { icon: PhIcon; title: MessageKey; hint: MessageKey; selected: boolean; onClick: () => void; tone: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected}
      className={cx('frost press flex min-h-[84px] w-full items-center gap-3 p-4 text-left', selected && 'border-brand-bright bg-[#f3fcf7] ring-2 ring-brand-bright')}>
      <span className={cx('flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl', tone)}><Icon size={27} weight="duotone" aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[18px] font-bold"><L k={title} /></span>
        <span className="block text-[14px] text-ink-2"><L k={hint} inline /></span>
      </span>
      {selected && <CheckCircle size={28} weight="fill" className="pop text-brand-bright" aria-hidden />}
    </button>
  );
}

function MethodPicker({ value, onChange }: { value: PaymentMethod; onChange: (m: PaymentMethod) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup">
      {PAYMENT_METHODS.map((m) => <Chip key={m} selected={value === m} onClick={() => onChange(m)}><MethodLabel method={m} /></Chip>)}
    </div>
  );
}

function CashHelper({ amountPaisa, tendered, setTendered }: { amountPaisa: number; tendered: string; setTendered: (v: string) => void }) {
  const t = parseAmount(tendered);
  const change = t !== null ? toPaisa(t) - amountPaisa : null;
  return (
    <div className="mt-3 rounded-2xl bg-surface-2 p-3">
      <Field label="amount_given" optional><MoneyInput value={tendered} onChange={setTendered} /></Field>
      {change !== null && change >= 0 && (
        <div className="pop flex items-baseline justify-between">
          <span className="font-semibold"><L k="give_change" /></span>
          <span className="money text-[34px] font-bold text-ok"><Money value={fromPaisa(change)} /></span>
        </div>
      )}
      {change !== null && change < 0 && <p className="text-[14px] font-semibold text-bad"><L k="err_PAYMENT_EXCEEDS_DUE" inline /></p>}
    </div>
  );
}

export function PaymentForm({ totalDue, busy, onSubmit, submitLabel = 'confirm_payment', error }: {
  totalDue: number; busy?: boolean; onSubmit: (p: SettlementPayload) => void; submitLabel?: MessageKey; error?: React.ReactNode;
}) {
  const { p, s } = useI18n();
  const duePaisa = toPaisa(totalDue);
  const [mode, setMode] = useState<Mode>(duePaisa === 0 ? 'full' : 'full');
  const [lines, setLines] = useState<Line[]>([{ amount: String(totalDue), method: 'cash', tendered: '', reference: '' }]);
  const [partial, setPartial] = useState<Line>({ amount: '', method: 'cash', tendered: '', reference: '' });
  const [reasonChip, setReasonChip] = useState<MessageKey | null>(null);
  const [reasonNote, setReasonNote] = useState('');
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [touched, setTouched] = useState(false);

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const split = lines.length > 1;

  const calc = useMemo(() => {
    if (mode === 'full') {
      const amounts = lines.map((l) => (split ? parseAmount(l.amount) : totalDue));
      const sum = amounts.reduce<number>((a, v) => a + toPaisa(v ?? 0), 0);
      return { received: sum, remaining: duePaisa - sum, valid: amounts.every((a) => a !== null && toPaisa(a) > 0 || duePaisa === 0) && sum === duePaisa };
    }
    if (mode === 'partial') {
      const a = parseAmount(partial.amount);
      const pa = a === null ? 0 : toPaisa(a);
      return { received: pa, remaining: duePaisa - pa, valid: pa > 0 && pa < duePaisa };
    }
    return { received: 0, remaining: duePaisa, valid: true };
  }, [mode, lines, partial, split, totalDue, duePaisa]);

  const needsDue = calc.remaining > 0 && mode !== 'full';
  const isOther = reasonChip === 'due_other';
  const reasonText = reasonChip && !isOther ? `${p(reasonChip).bn} / ${p(reasonChip).en}${reasonNote.trim() ? ` — ${reasonNote.trim()}` : ''}` : reasonNote.trim();
  const reasonValid = !needsDue || reasonText.length >= 3;
  const phoneValid = !custPhone || !!normalizeBdMobile(custPhone);
  const tenderedValid = (l: Line, amountPaisa: number) => !l.tendered || (parseAmount(l.tendered) !== null && toPaisa(parseAmount(l.tendered)!) >= amountPaisa);
  const canSubmit = calc.valid && reasonValid && phoneValid
    && (mode !== 'full' || lines.every((l, i) => tenderedValid(l, split ? toPaisa(parseAmount(lines[i].amount) ?? 0) : duePaisa)))
    && (mode !== 'partial' || tenderedValid(partial, calc.received));

  const submit = () => {
    setTouched(true);
    if (!canSubmit) return;
    const toPay = (l: Line, amount: number) => ({
      amount,
      method: l.method,
      ...(l.method === 'cash' && parseAmount(l.tendered) !== null ? { amount_tendered: parseAmount(l.tendered)! } : {}),
      ...(l.reference.trim() ? { reference: l.reference.trim() } : {}),
    });
    const payments = mode === 'full'
      ? duePaisa === 0 ? [] : lines.map((l) => toPay(l, split ? parseAmount(l.amount)! : totalDue))
      : mode === 'partial' ? [toPay(partial, fromPaisa(calc.received))] : [];
    const due = needsDue || mode === 'due'
      ? { reason: reasonText, ...(custName.trim() ? { customer_name: custName.trim() } : {}), ...(custPhone ? { customer_phone: normalizeBdMobile(custPhone)! } : {}) }
      : null;
    onSubmit({ payments, due });
  };

  const lineEditor = (l: Line, i: number | null, amountPaisa: number) => (
    <div className="flex flex-col gap-3">
      <MethodPicker value={l.method} onChange={(m) => (i === null ? setPartial({ ...partial, method: m }) : setLine(i, { method: m }))} />
      {l.method === 'cash' && (
        <CashHelper amountPaisa={amountPaisa} tendered={l.tendered} setTendered={(v) => (i === null ? setPartial({ ...partial, tendered: v }) : setLine(i, { tendered: v }))} />
      )}
      {MOBILE.includes(l.method) && (
        <Field label="trx_id" optional>
          <TextInput value={l.reference} maxLength={40} onChange={(e) => (i === null ? setPartial({ ...partial, reference: e.target.value }) : setLine(i, { reference: e.target.value }))} />
        </Field>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="hero rise flex items-center justify-between gap-3 px-5 py-4">
        <span className="text-[17px] font-semibold text-white/85"><L k="pay_total_due" /></span>
        <span className="money text-[38px] font-bold leading-none"><Money value={totalDue} /></span>
      </div>

      <OptionCard icon={CheckCircle} title="fully_paid" hint="fully_paid_hint" selected={mode === 'full'} onClick={() => setMode('full')} tone="bg-ok-tint text-ok" />
      {duePaisa > 0 && <OptionCard icon={CircleHalf} title="partially_paid" hint="partially_paid_hint" selected={mode === 'partial'} onClick={() => setMode('partial')} tone="bg-warn-tint text-warn" />}
      {duePaisa > 0 && <OptionCard icon={Hourglass} title="due" hint="due_hint" selected={mode === 'due'} onClick={() => setMode('due')} tone="bg-due-tint text-due" />}

      {mode === 'full' && duePaisa > 0 && (
        <section className="frost rise p-4">
          <h3 className="mb-3 font-semibold"><L k="payment_method" /></h3>
          {lines.map((l, i) => (
            <div key={i} className={cx(i > 0 && 'mt-4 border-t border-line pt-4')}>
              {split && (
                <div className="mb-3 flex items-end gap-2">
                  <div className="flex-1"><Field label="amount"><MoneyInput value={l.amount} onChange={(v) => setLine(i, { amount: v })} /></Field></div>
                  <Button variant="danger" className="btn-icon mb-4" icon={Trash} aria-label={s('remove_line')} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} />
                </div>
              )}
              {lineEditor(l, i, split ? toPaisa(parseAmount(l.amount) ?? 0) : duePaisa)}
            </div>
          ))}
          {lines.length < 4 && (
            <Button className="mt-3" variant="ghost" icon={Plus} label="split_payment" onClick={() => {
              const first = lines.length === 1 ? [{ ...lines[0], amount: String(totalDue) }] : lines;
              setLines([...first, { amount: '', method: 'bkash', tendered: '', reference: '' }]);
            }} />
          )}
          {split && calc.remaining !== 0 && (
            <p className="mt-2 text-[14px] font-semibold text-bad"><L k="lines_must_sum" inline /> (<Money value={fromPaisa(calc.remaining)} />)</p>
          )}
        </section>
      )}

      {mode === 'partial' && (
        <section className="frost rise p-4">
          <Field label="received_now" error={touched && !calc.valid ? 'err_VALIDATION_FAILED' : null}>
            <MoneyInput value={partial.amount} onChange={(v) => setPartial({ ...partial, amount: v })} autoFocus />
          </Field>
          {lineEditor(partial, null, calc.received)}
        </section>
      )}

      {(mode === 'partial' || mode === 'due') && (
        <section className="frost rise p-4">
          <div className="mb-3 flex items-baseline justify-between rounded-2xl bg-due-tint px-3 py-2 text-due-ink">
            <span className="font-semibold"><L k="remaining_due" /></span>
            <span className="money text-[26px] font-bold"><Money value={fromPaisa(Math.max(calc.remaining, 0))} /></span>
          </div>
          <Field label="due_reason" error={touched && !reasonValid ? 'err_DUE_REASON_REQUIRED' : null}>
            <div className="mb-2 flex flex-wrap gap-2">
              {DUE_REASONS.map((r) => <Chip key={r} selected={reasonChip === r} onClick={() => setReasonChip(r)}><L k={r} inline /></Chip>)}
            </div>
            <TextInput value={reasonNote} maxLength={150} onChange={(e) => setReasonNote(e.target.value)} placeholder={s(isOther || !reasonChip ? 'reason' : 'note')} />
          </Field>
          <Field label="customer_name" optional><TextInput value={custName} maxLength={80} onChange={(e) => setCustName(e.target.value)} /></Field>
          <Field label="customer_phone" optional error={custPhone && !phoneValid ? 'phone_invalid' : null}>
            <PhoneInput value={formatLocalInput(custPhone)} onChange={setCustPhone} invalid={!!custPhone && !phoneValid} />
          </Field>
        </section>
      )}

      {error}
      <Button size="xl" block variant={mode === 'full' ? 'success' : 'primary'} icon={CheckCircle} label={submitLabel} loading={busy} disabled={busy} onClick={submit} />
    </div>
  );
}

/** Collect (part of) an open due: owner any time; waiter only while the table session is open (D-45). */
export function CollectDueSheet({ open, onClose, outstanding, busy, onSubmit }: {
  open: boolean; onClose: () => void; outstanding: number; busy?: boolean;
  onSubmit: (v: { amount: number; method: PaymentMethod; reference: string | null; amount_tendered: number | null }) => void;
}) {
  const { s } = useI18n();
  const [amount, setAmount] = useState(String(outstanding));
  const [line, setLine] = useState<Line>({ amount: '', method: 'cash', tendered: '', reference: '' });
  const parsed = parseAmount(amount);
  const amountPaisa = parsed === null ? 0 : toPaisa(parsed);
  const valid = amountPaisa > 0 && amountPaisa <= toPaisa(outstanding)
    && (!line.tendered || (parseAmount(line.tendered) !== null && toPaisa(parseAmount(line.tendered)!) >= amountPaisa));
  return (
    <Sheet open={open} onClose={onClose} title="collect">
      <div className="mb-3 flex items-baseline justify-between rounded-2xl bg-due-tint px-3 py-2 text-due-ink">
        <span className="font-semibold"><L k="outstanding" /></span><Money value={outstanding} className="text-[24px] font-bold" />
      </div>
      <Field label="amount" error={amount && !valid ? 'err_PAYMENT_EXCEEDS_DUE' : null}><MoneyInput value={amount} onChange={setAmount} /></Field>
      <MethodPicker value={line.method} onChange={(m) => setLine({ ...line, method: m })} />
      {line.method === 'cash' && <CashHelper amountPaisa={amountPaisa} tendered={line.tendered} setTendered={(v) => setLine({ ...line, tendered: v })} />}
      {MOBILE.includes(line.method) && (
        <div className="mt-3"><Field label="trx_id" optional><TextInput value={line.reference} maxLength={40} onChange={(e) => setLine({ ...line, reference: e.target.value })} placeholder={s('trx_id')} /></Field></div>
      )}
      <Button className="mt-4" size="xl" block variant="success" icon={CheckCircle} label="confirm_payment" loading={busy} disabled={!valid}
        onClick={() => onSubmit({ amount: fromPaisa(amountPaisa), method: line.method, reference: line.reference.trim() || null, amount_tendered: line.method === 'cash' && parseAmount(line.tendered) !== null ? parseAmount(line.tendered) : null })} />
    </Sheet>
  );
}
