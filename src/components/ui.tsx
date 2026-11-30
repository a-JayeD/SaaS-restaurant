// Design-system primitives (UI_UX_DESIGN_SYSTEM §4). Every important action = icon + Bangla + English helper.
import {
  createContext, forwardRef, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { useNavigate } from 'react-router';
import {
  ArrowLeft, Backspace, CaretRight, CheckCircle, Eye, EyeSlash, Minus, Plus, SpinnerGap, Trash, WifiSlash, WarningCircle,
  type Icon as PhIcon,
} from '@phosphor-icons/react';
import { L, useI18n, type Vars } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { formatLocalInput } from '@/lib/phone';
import { haptic, useOnline } from '@/lib/device';
import { AppError, toAppError } from '@/lib/errors';

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');
export { cx };

// ───────────── Button ─────────────
type Variant = 'primary' | 'success' | 'warning' | 'danger' | 'danger-solid' | 'neutral' | 'ghost';
type Size = 'md' | 'lg' | 'xl';
export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  variant?: Variant;
  size?: Size;
  icon?: PhIcon;
  label?: MessageKey;
  vars?: Vars;
  loading?: boolean;
  block?: boolean;
  inline?: boolean;
  disabledReason?: MessageKey;
  children?: ReactNode;
};
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', icon: Icon, label, vars, loading, block, inline, disabledReason, className, children, disabled, onClick, ...rest },
  ref,
) {
  const iconSize = size === 'xl' ? 32 : size === 'lg' ? 28 : 24;
  const btn = (
    <button
      ref={ref}
      className={cx('btn', `btn-${variant}`, size !== 'md' && `btn-${size}`, block && 'btn-block', className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={(e) => {
        haptic.tap();
        onClick?.(e);
      }}
      {...rest}
    >
      {loading ? <SpinnerGap size={iconSize} className="animate-spin" aria-hidden /> : Icon ? <Icon size={iconSize} weight="fill" aria-hidden /> : null}
      {label ? <L k={label} vars={vars} inline={inline} /> : children}
    </button>
  );
  if (disabled && disabledReason) {
    return (
      <div className={cx(block && 'w-full')}>
        {btn}
        <p className="mt-1 flex items-center gap-1 text-[13px] text-ink-2"><WarningCircle size={16} aria-hidden /><L k={disabledReason} inline /></p>
      </div>
    );
  }
  return btn;
});

// ───────────── Layout chrome ─────────────
export function TopBar({ title, titleNode, subtitle, back, right }: {
  title?: MessageKey; titleNode?: ReactNode; subtitle?: ReactNode; back?: string | true | (() => void); right?: ReactNode;
}) {
  const navigate = useNavigate();
  const online = useOnline();
  const { s } = useI18n();
  return (
    <header className="glass topbar no-print">
      <div className="mx-auto flex min-h-14 max-w-5xl items-center gap-2 px-3 py-1.5">
        {back && (
          <button className="btn btn-ghost -ml-2 min-h-12 min-w-12 px-2" aria-label={s('back')} onClick={() => (back === true ? navigate(-1) : typeof back === 'function' ? back() : navigate(back))}>
            <ArrowLeft size={26} weight="bold" aria-hidden />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[19px] font-bold leading-tight">{titleNode ?? (title ? <L k={title} /> : null)}</h1>
          {subtitle && <div className="truncate text-[13px] text-ink-2">{subtitle}</div>}
        </div>
        {!online && <span className="badge bg-warn-tint text-warn-ink"><WifiSlash size={16} aria-hidden /><L k="err_NETWORK" inline /></span>}
        {right}
      </div>
    </header>
  );
}

export function BottomActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="glass bottombar no-print">
      <div className={cx('mx-auto flex max-w-3xl gap-3 px-4 pt-3', className)}>{children}</div>
    </div>
  );
}

export function Page({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return <main className={cx('mx-auto w-full px-4 pt-4 page-pad-bottom', wide ? 'max-w-6xl' : 'max-w-3xl', className)}>{children}</main>;
}

export function Card({ children, className, onClick, as = 'div' }: { children: ReactNode; className?: string; onClick?: () => void; as?: 'div' | 'button' | 'section' }) {
  const Tag = onClick ? 'button' : as;
  return (
    <Tag onClick={onClick} className={cx('frost block w-full p-4 text-left', onClick && 'transition-transform active:scale-[0.99]', className)}>
      {children}
    </Tag>
  );
}

export function SectionTitle({ k, vars, right }: { k: MessageKey; vars?: Vars; right?: ReactNode }) {
  return (
    <div className="mb-2 mt-6 flex items-end justify-between gap-2">
      <h2 className="text-[19px] font-semibold"><L k={k} vars={vars} /></h2>
      {right}
    </div>
  );
}

export function ListRow({ title, subtitle, right, onClick, leading }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode; onClick?: () => void; leading?: ReactNode }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={cx('list-cv flex w-full items-center gap-3 border-b border-line px-1 py-3 text-left last:border-0', onClick && 'active:bg-surface-2')}>
      {leading}
      <div className="min-w-0 flex-1">
        <div className="font-semibold leading-snug">{title}</div>
        {subtitle && <div className="text-[14px] text-ink-2">{subtitle}</div>}
      </div>
      {right}
      {onClick && <CaretRight size={20} className="shrink-0 text-ink-3" aria-hidden />}
    </Tag>
  );
}

// ───────────── Form fields ─────────────
// Field gives its control an id (label association) and aria-describedby (hint/error) through context, so every
// input inside a Field has an accessible name without each call site wiring ids by hand.
type FieldIds = { id: string; describedBy?: string; invalid?: boolean };
const FieldContext = createContext<FieldIds | null>(null);
export function useFieldIds(explicitId?: string): { id?: string; 'aria-describedby'?: string } {
  const ctx = useContext(FieldContext);
  return { id: explicitId ?? ctx?.id, 'aria-describedby': ctx?.describedBy };
}

export function Field({ label, hint, error, children, htmlFor, optional, vars }: { label: MessageKey; hint?: MessageKey; error?: MessageKey | null; children: ReactNode; htmlFor?: string; optional?: boolean; vars?: Vars }) {
  const autoId = useId();
  const id = htmlFor ?? autoId;
  const msgId = `${id}-msg`;
  return (
    <div className="mb-4">
      <label className="field-label" htmlFor={id}>
        <L k={label} inline />
        {optional && <span className="ml-1 text-[13px] font-medium text-ink-3">(<L k="optional" inline />)</span>}
      </label>
      <FieldContext.Provider value={{ id, describedBy: error || hint ? msgId : undefined, invalid: !!error }}>{children}</FieldContext.Provider>
      {error ? (
        <p id={msgId} className="mt-1 flex items-center gap-1 text-[14px] font-medium text-bad" role="alert"><WarningCircle size={18} aria-hidden /><L k={error} vars={vars} inline /></p>
      ) : hint ? (
        <p id={msgId} className="mt-1 text-[13px] text-ink-2"><L k={hint} vars={vars} inline /></p>
      ) : null}
    </div>
  );
}

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function TextInput({ invalid, className, id, ...rest }, ref) {
  const ids = useFieldIds(id);
  return <input ref={ref} className={cx('input', className)} aria-invalid={invalid || undefined} {...ids} {...rest} />;
});

export function TextArea({ invalid, className, id, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  const ids = useFieldIds(id);
  return <textarea className={cx('input', className)} aria-invalid={invalid || undefined} {...ids} {...rest} />;
}

export function SelectInput({ className, id, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const ids = useFieldIds(id);
  return <select className={cx('input', className)} {...ids} {...rest}>{children}</select>;
}

export function PhoneInput({ value, onChange, invalid, id: explicitId, autoFocus }: { value: string; onChange: (v: string) => void; invalid?: boolean; id?: string; autoFocus?: boolean }) {
  const { id, 'aria-describedby': describedBy } = useFieldIds(explicitId);
  return (
    <div className={cx('input flex items-center gap-2 p-0 pl-4', invalid && 'border-bad')} aria-invalid={invalid || undefined}>
      <span className="select-none font-semibold text-ink-2" aria-hidden>+880</span>
      <input
        id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} autoFocus={autoFocus} className="min-h-14 min-w-0 flex-1 bg-transparent pr-4 text-[19px] tracking-wide outline-none" inputMode="numeric"
        autoComplete="tel-national" placeholder="1712-345678" value={value} onChange={(e) => onChange(formatLocalInput(e.target.value))}
      />
    </div>
  );
}

export function PasswordInput({ value, onChange, invalid, id: explicitId, autoComplete = 'current-password', placeholder }: { value: string; onChange: (v: string) => void; invalid?: boolean; id?: string; autoComplete?: string; placeholder?: string }) {
  const { id, 'aria-describedby': describedBy } = useFieldIds(explicitId);
  const [show, setShow] = useState(false);
  const [numeric, setNumeric] = useState(false);
  return (
    <div className={cx('input flex items-center gap-1 p-0 pl-4', invalid && 'border-bad')}>
      <input id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} type={show ? 'text' : 'password'} inputMode={numeric ? 'numeric' : 'text'} autoComplete={autoComplete} placeholder={placeholder}
        className="min-h-14 min-w-0 flex-1 bg-transparent text-[18px] outline-none" value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="btn btn-ghost min-h-12 min-w-12 px-2 text-[14px]" onClick={() => setNumeric((v) => !v)} aria-pressed={numeric}>123</button>
      <button type="button" className="btn btn-ghost min-h-12 min-w-12 px-3 text-[14px]" onClick={() => setShow((v) => !v)} aria-pressed={show}>
        {show ? <EyeSlash size={22} aria-hidden /> : <Eye size={22} aria-hidden />}
        <L k={show ? 'hide' : 'show'} inline />
      </button>
    </div>
  );
}

export function MoneyInput({ value, onChange, invalid, id: explicitId, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; invalid?: boolean; id?: string; placeholder?: string; autoFocus?: boolean }) {
  const { id, 'aria-describedby': describedBy } = useFieldIds(explicitId);
  return (
    <div className={cx('input flex items-center gap-2 p-0 pl-4', invalid && 'border-bad')}>
      <span className="text-[20px] font-bold text-ink-2" aria-hidden>৳</span>
      <input id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} autoFocus={autoFocus} inputMode="decimal" className="money min-h-14 min-w-0 flex-1 bg-transparent pr-4 text-[22px] font-bold outline-none"
        placeholder={placeholder ?? '0'} value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, '').slice(0, 10))} />
    </div>
  );
}

// ───────────── Chips, segmented control, switch ─────────────
export function Chip({ selected, onClick, children, className, icon: Icon }: { selected?: boolean; onClick?: () => void; children: ReactNode; className?: string; icon?: PhIcon }) {
  return (
    <button type="button" className={cx('chip', className)} aria-pressed={selected} onClick={() => { haptic.tap(); onClick?.(); }}>
      {selected ? <CheckCircle size={18} weight="fill" aria-hidden /> : Icon ? <Icon size={18} aria-hidden /> : null}
      {children}
    </button>
  );
}

export function ChipGroup<T extends string>({ options, value, onChange, multi, wrap = true }: {
  options: { value: T; label: MessageKey | ReactNode }[]; value: T | T[] | null; onChange: (v: T | T[]) => void; multi?: boolean; wrap?: boolean;
}) {
  const sel = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <div className={cx('flex gap-2', wrap ? 'flex-wrap' : 'no-scrollbar overflow-x-auto pb-1')} role="group">
      {options.map((o) => (
        <Chip key={o.value} selected={sel(o.value)} onClick={() => {
          if (multi) {
            const arr = Array.isArray(value) ? value : [];
            onChange(arr.includes(o.value) ? arr.filter((x) => x !== o.value) : [...arr, o.value]);
          } else onChange(o.value);
        }}>
          {typeof o.label === 'string' ? <L k={o.label as MessageKey} inline /> : o.label}
        </Chip>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: MessageKey }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-2xl border border-line bg-surface p-1" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={cx('min-h-12 flex-1 rounded-xl px-2 text-[15px] font-semibold transition-colors', value === o.value ? 'bg-brand text-white' : 'text-ink-2')}>
          <L k={o.label} inline />
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: MessageKey; disabled?: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-h-14 cursor-pointer items-center justify-between gap-4">
      <span className="font-medium"><L k={label} /></span>
      <button id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx('relative h-8 w-14 shrink-0 rounded-full transition-colors', checked ? 'bg-ok' : 'bg-line')}>
        <span className={cx('absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-7' : 'translate-x-1')} />
      </button>
    </label>
  );
}

// ───────────── Quantity stepper, keypad, PIN pad ─────────────
export function QuantityStepper({ value, onChange, min = 0, max = 99, trashAtMin, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; trashAtMin?: boolean; label?: string }) {
  const { s, digits } = useI18n();
  const atMin = value <= Math.max(min, 1) && trashAtMin;
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      <button type="button" className="btn btn-neutral h-12 w-12 min-h-12 rounded-xl p-0" disabled={value <= min && !trashAtMin}
        aria-label={`${label ?? ''} ${s('remove')}`} onClick={() => { haptic.tap(); onChange(value - 1); }}>
        {atMin ? <Trash size={22} className="text-bad" aria-hidden /> : <Minus size={22} weight="bold" aria-hidden />}
      </button>
      <span className="money w-9 text-center text-[20px] font-bold" aria-live="polite">{digits(String(value))}</span>
      <button type="button" className="btn btn-primary h-12 w-12 min-h-12 rounded-xl p-0" disabled={value >= max}
        aria-label={`${label ?? ''} ${s('add')}`} onClick={() => { haptic.tap(); onChange(value + 1); }}>
        <Plus size={22} weight="bold" aria-hidden />
      </button>
    </div>
  );
}

export function NumericKeypad({ onKey, showDot }: { onKey: (k: string) => void; showDot?: boolean }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', showDot ? '.' : '00', '0', 'del'];
  const { digits, s } = useI18n();
  return (
    <div className="grid grid-cols-3 gap-2" role="group">
      {keys.map((k) => (
        <button key={k} type="button" className="btn btn-neutral h-16 text-[28px] font-semibold" aria-label={k === 'del' ? s('remove') : k}
          onClick={() => { haptic.tap(); onKey(k); }}>
          {k === 'del' ? <Backspace size={28} aria-hidden /> : digits(k)}
        </button>
      ))}
    </div>
  );
}

export function PinPad({ length = 4, maxLength = 6, onSubmit, error, busy, title = 'owner_pin' }: { length?: number; maxLength?: number; onSubmit: (pin: string) => void; error?: ReactNode; busy?: boolean; title?: MessageKey }) {
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);
  const prevError = useRef(error);
  useEffect(() => {
    if (error && error !== prevError.current) {
      setShake(true);
      setPin('');
      setTimeout(() => setShake(false), 400);
    }
    prevError.current = error;
  }, [error]);
  return (
    <div className="mx-auto w-full max-w-xs">
      <p className="mb-3 text-center text-[17px] font-semibold"><L k={title} /></p>
      <div className={cx('mb-3 flex justify-center gap-3', shake && 'shake')} aria-live="polite">
        {Array.from({ length: Math.max(length, pin.length) }).map((_, i) => (
          <span key={i} className={cx('h-4 w-4 rounded-full border-2 border-ink-2', i < pin.length && 'bg-ink')} />
        ))}
      </div>
      {error && <div className="mb-3 text-center text-[15px] font-semibold text-bad">{error}</div>}
      <NumericKeypad onKey={(k) => {
        if (k === 'del') setPin((p) => p.slice(0, -1));
        else if (k !== '00') setPin((p) => (p + k).slice(0, maxLength));
      }} />
      <Button className="mt-3" block size="lg" variant="primary" label="confirm" loading={busy} disabled={pin.length < length} onClick={() => onSubmit(pin)} />
    </div>
  );
}

// ───────────── Sheet & dialogs (native <dialog>: focus trap, Esc, inert background) ─────────────
export function Sheet({ open, onClose, children, title, center, labelledBy }: { open: boolean; onClose: () => void; children: ReactNode; title?: MessageKey; center?: boolean; labelledBy?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      document.documentElement.classList.add('sheet-open');
    }
    if (!open && d.open) d.close();
    return () => document.documentElement.classList.remove('sheet-open');
  }, [open]);
  return (
    <dialog ref={ref} className="sheet glass" data-center={center || undefined} aria-labelledby={labelledBy ?? (title ? titleId : undefined)}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      onClose={() => document.documentElement.classList.remove('sheet-open')}>
      {open && (
        <div className="max-h-[90dvh] overflow-y-auto px-5 pb-[calc(20px+var(--safe-bottom))] pt-3">
          {!center && <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-line" aria-hidden />}
          {title && <h2 id={titleId} className="mb-4 text-[20px] font-bold"><L k={title} /></h2>}
          {children}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, titleVars, explain, confirmLabel = 'yes', variant = 'primary', busy, reasons, requireReason, children }: {
  open: boolean; onClose: () => void; onConfirm: (reason: string) => void; title: MessageKey; titleVars?: Vars; explain?: MessageKey;
  confirmLabel?: MessageKey; variant?: Variant; busy?: boolean; reasons?: MessageKey[]; requireReason?: boolean; children?: ReactNode;
}) {
  const [chip, setChip] = useState<MessageKey | null>(null);
  const [note, setNote] = useState('');
  const { p } = useI18n();
  useEffect(() => {
    if (open) {
      setChip(null);
      setNote('');
    }
  }, [open]);
  const isOther = chip === 'rsn_other' || chip === 'due_other';
  const reasonText = chip && !isOther ? `${p(chip).bn} / ${p(chip).en}${note.trim() ? ` — ${note.trim()}` : ''}` : note.trim();
  const valid = !requireReason || reasonText.length >= 3;
  return (
    <Sheet open={open} onClose={onClose} center>
      <h2 className="mb-2 text-[20px] font-bold"><L k={title} vars={titleVars} /></h2>
      {explain && <p className="mb-4 text-ink-2"><L k={explain} /></p>}
      {children}
      {(reasons || requireReason) && (
        <div className="mb-4">
          {reasons && <div className="mb-3"><ChipGroup options={reasons.map((r) => ({ value: r, label: r }))} value={chip} onChange={(v) => setChip(v as MessageKey)} /></div>}
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={180} placeholder={p(isOther || !reasons ? 'reason' : 'note').bn} aria-label={p('reason').bn} />
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Button size="lg" block variant={variant === 'danger' ? 'danger-solid' : variant} label={confirmLabel} loading={busy} disabled={!valid} onClick={() => onConfirm(reasonText)} />
        <Button size="lg" block variant="neutral" label="no" onClick={onClose} disabled={busy} />
      </div>
    </Sheet>
  );
}

// ───────────── States ─────────────
export function Skeleton({ className }: { className?: string }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), 300);   // avoid flashes on fast loads
    return () => clearTimeout(t);
  }, []);
  return visible ? <div className={cx('skeleton', className ?? 'h-20 w-full')} aria-hidden /> : <div className={className ?? 'h-20'} aria-hidden />;
}

export function LoadingList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, hint, action }: { icon: PhIcon; title: MessageKey; hint?: MessageKey; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-brand-tint text-brand"><Icon size={44} weight="duotone" aria-hidden /></div>
      <p className="text-[19px] font-semibold"><L k={title} /></p>
      {hint && <p className="mt-1 max-w-sm text-ink-2"><L k={hint} /></p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const err = error instanceof AppError ? error : toAppError(error);
  const key = (`err_${err.code}` as MessageKey);
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center" role="alert">
      <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-bad-tint text-bad">
        {err.isNetwork ? <WifiSlash size={36} aria-hidden /> : <WarningCircle size={36} aria-hidden />}
      </div>
      <p className="text-[18px] font-semibold"><L k={key} /></p>
      {onRetry && <Button className="mt-4" variant="neutral" size="lg" label="try_again" onClick={onRetry} />}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <SpinnerGap size={28} className={cx('animate-spin text-brand', className)} role="progressbar" aria-busy="true" />;
}

export function SuccessCheck({ size = 96 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 52 52" className="check-draw text-ok" aria-hidden>
      <circle cx="26" cy="26" r="24" fill="currentColor" opacity="0.14" />
      <circle cx="26" cy="26" r="24" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <path d="M15 27 l7 7 l15 -16" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Money({ value, className, strike }: { value: number | string | null | undefined; className?: string; strike?: boolean }) {
  const { money } = useI18n();
  return <span className={cx('money whitespace-nowrap', strike && 'line-through opacity-60', className)}>{money(value)}</span>;
}

export function KpiCard({ label, value, icon: Icon, tone = 'brand', onClick, sub }: { label: MessageKey; value: ReactNode; icon: PhIcon; tone?: 'brand' | 'ok' | 'due' | 'warn' | 'bad' | 'info'; onClick?: () => void; sub?: ReactNode }) {
  const toneCls = { brand: 'bg-brand-tint text-brand', ok: 'bg-ok-tint text-ok', due: 'bg-due-tint text-due', warn: 'bg-warn-tint text-warn', bad: 'bg-bad-tint text-bad', info: 'bg-info-tint text-info' }[tone];
  return (
    <Card onClick={onClick} className="min-h-[124px]">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[15px] font-semibold text-ink-2"><L k={label} /></span>
        <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', toneCls)}><Icon size={24} weight="fill" aria-hidden /></span>
      </div>
      <div className="money mt-2 text-[28px] font-bold leading-tight sm:text-[32px]">{value}</div>
      {sub && <div className="mt-0.5 text-[13px] text-ink-2">{sub}</div>}
    </Card>
  );
}

export function OfflineNotice() {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="glass sticky top-[56px] z-20 mx-auto flex max-w-3xl items-center gap-2 rounded-none bg-warn-tint px-4 py-2 text-warn-ink no-print" role="status">
      <WifiSlash size={20} aria-hidden /><L k="offline_banner" inline />
    </div>
  );
}
