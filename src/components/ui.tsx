// Design-system primitives (UI_UX_DESIGN_SYSTEM §4). Every important action = icon + Bangla + English helper.
import {
  createContext, forwardRef, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import {
  ArrowLeft, Backspace, CaretDown, CaretRight, CaretUp, Check, Eye, EyeSlash, Minus, Plus, SpinnerGap, Trash, WifiSlash, WarningCircle,
  type Icon as PhIcon,
} from '@phosphor-icons/react';
import { L, useI18n, type Vars } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { formatLocalInput } from '@/lib/phone';
import { haptic, useOnline } from '@/lib/device';
import { useNav } from '@/lib/nav';
import { LanguageToggle } from './language-toggle';
import { AppError, toAppError } from '@/lib/errors';

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');
export { cx };

// ───────────── Button ─────────────
type Variant = 'primary' | 'success' | 'warning' | 'danger' | 'danger-solid' | 'neutral' | 'soft' | 'ghost';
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
  const iconSize = size === 'xl' ? 28 : size === 'lg' ? 25 : 22;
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
      {loading ? <SpinnerGap size={iconSize} className="animate-spin" aria-hidden /> : Icon ? <Icon size={iconSize} weight="bold" className="shrink-0" aria-hidden /> : null}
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

/** Square button holding one icon; `label` is its accessible name. */
export function IconButton({ icon, label, variant = 'neutral', className, ...rest }: Omit<ButtonProps, 'label' | 'children'> & { icon: PhIcon; label: MessageKey }) {
  const { s } = useI18n();
  return <Button icon={icon} variant={variant} className={cx('btn-icon', className)} aria-label={s(label)} {...rest} />;
}

/** Up/down pair used while a list is in "arrange" mode. */
export function MoveButtons({ first, last, busy, onMove }: { first: boolean; last: boolean; busy?: boolean; onMove: (dir: -1 | 1) => void }) {
  return (
    <div className="flex shrink-0 gap-1">
      <IconButton variant="soft" icon={CaretUp} label="move_up" disabled={first || busy} onClick={() => onMove(-1)} />
      <IconButton variant="soft" icon={CaretDown} label="move_down" disabled={last || busy} onClick={() => onMove(1)} />
    </div>
  );
}

// ───────────── Layout chrome ─────────────
/** Every screen's header. The language toggle is always on main screens; on phones, sub-screens give its space to the title. */
export function TopBar({ title, titleNode, subtitle, back, right }: {
  title?: MessageKey; titleNode?: ReactNode; subtitle?: ReactNode; back?: string | true | (() => void); right?: ReactNode;
}) {
  const navigate = useNav();
  const online = useOnline();
  const { s } = useI18n();
  return (
    <header className="glass topbar no-print">
      <div className="mx-auto flex min-h-16 max-w-6xl items-center gap-2 px-4 py-1.5">
        {back && (
          <button className="btn btn-icon -ml-1 bg-surface-2" aria-label={s('back')} onClick={() => (back === true ? navigate(-1) : typeof back === 'function' ? back() : navigate(back))}>
            <ArrowLeft size={23} weight="bold" aria-hidden />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[21px] font-bold leading-tight">{titleNode ?? (title ? <L k={title} /> : null)}</h1>
          {subtitle && <div className="truncate text-[14px] leading-tight text-ink-2">{subtitle}</div>}
        </div>
        {!online && <span className="badge bg-warn-tint text-warn-ink"><WifiSlash size={16} aria-hidden /><span className="hidden sm:inline"><L k="err_NETWORK" inline /></span></span>}
        {right}
        <LanguageToggle className={cx(back && 'max-sm:hidden')} />
      </div>
    </header>
  );
}

export function BottomActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="glass actionbar no-print">
      <div className={cx('mx-auto flex max-w-3xl gap-3 px-4', className)}>{children}</div>
    </div>
  );
}

export function Page({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return <main className={cx('mx-auto w-full px-4 pt-4 page-pad-bottom', wide ? 'max-w-6xl' : 'max-w-3xl', className)}>{children}</main>;
}

export function Card({ children, className, onClick, as = 'div' }: { children: ReactNode; className?: string; onClick?: () => void; as?: 'div' | 'button' | 'section' }) {
  const Tag = onClick ? 'button' : as;
  return <Tag onClick={onClick} className={cx('frost block w-full p-4 text-left', onClick && 'press', className)}>{children}</Tag>;
}

export function SectionTitle({ k, vars, right }: { k: MessageKey; vars?: Vars; right?: ReactNode }) {
  return (
    <div className="mb-2.5 mt-7 flex items-center justify-between gap-2">
      <h2 className="text-[20px] font-bold leading-tight"><L k={k} vars={vars} /></h2>
      {right}
    </div>
  );
}

/** One line in a card. `right` is plain content; `action` is for a button of its own, kept outside the row's button. */
/** `action` sits beside the row; on phones it takes its own line below when `stack` is set (two-line buttons need the width). */
export function ListRow({ title, subtitle, right, action, onClick, leading, stack }: { stack?: boolean; title: ReactNode; subtitle?: ReactNode; right?: ReactNode; action?: ReactNode; onClick?: () => void; leading?: ReactNode }) {
  const body = (
    <>
      {leading}
      <div className="min-w-0 flex-1">
        <div className="font-semibold leading-snug">{title}</div>
        {subtitle && <div className="text-[15px] leading-snug text-ink-2">{subtitle}</div>}
      </div>
      {right}
    </>
  );
  const row = 'flex min-h-14 w-full min-w-0 items-center gap-3 py-3 text-left';
  return (
    <div className={cx('flex items-center gap-2 border-b border-line px-1 last:border-0', stack && !!action && 'max-sm:flex-col max-sm:items-stretch max-sm:gap-0 max-sm:pb-3')}>
      {onClick ? (
        <button onClick={onClick} className={cx(row, 'rounded-xl transition-colors duration-200 active:bg-surface-2')}>
          {body}
          <CaretRight size={18} weight="bold" className="shrink-0 text-ink-3" aria-hidden />
        </button>
      ) : <div className={row}>{body}</div>}
      {action}
    </div>
  );
}

/** Coloured square holding an icon (list rows, quick actions, KPI cards). */
export type Tone = 'brand' | 'ok' | 'due' | 'warn' | 'bad' | 'info' | 'food' | 'mute';
const TONE: Record<Tone, string> = {
  brand: 'bg-brand-tint text-brand', ok: 'bg-ok-tint text-ok', due: 'bg-due-tint text-due', warn: 'bg-warn-tint text-warn', bad: 'bg-bad-tint text-bad',
  info: 'bg-info-tint text-info', food: 'bg-food-tint text-food', mute: 'bg-mute-tint text-mute',
};
export function IconTile({ icon: Icon, tone = 'brand', size = 44 }: { icon: PhIcon; tone?: Tone; size?: number }) {
  return <span className={cx('flex shrink-0 items-center justify-center rounded-2xl', TONE[tone])} style={{ width: size, height: size }}><Icon size={size * 0.52} weight="duotone" aria-hidden /></span>;
}

/** Quick action: icon above a label, four across on a phone's grid. */
export function QuickTile({ icon, label, tone, onClick, badge }: { icon: PhIcon; label: MessageKey; tone?: Tone; onClick: () => void; badge?: ReactNode }) {
  return (
    <button onClick={() => { haptic.tap(); onClick(); }} className="frost press relative flex min-h-[112px] flex-col items-center justify-start gap-2 px-1.5 py-3 text-center text-[15px] font-semibold leading-tight">
      <IconTile icon={icon} tone={tone} size={46} />
      <L k={label} />
      {badge && <span className="badge pop absolute -right-1 -top-2 bg-food text-white shadow">{badge}</span>}
    </button>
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
  const { s } = useI18n();
  return (
    <div className={cx('input flex items-center gap-1 p-0 pl-4', invalid && 'border-bad')}>
      <input id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} type={show ? 'text' : 'password'} inputMode={numeric ? 'numeric' : 'text'} autoComplete={autoComplete} placeholder={placeholder}
        className="min-h-14 min-w-0 flex-1 bg-transparent text-[18px] outline-none" value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="press min-h-12 px-1" onClick={() => setNumeric((v) => !v)} aria-pressed={numeric} aria-label={s('number_keys')}>
        <span className={cx('flex h-9 items-center rounded-xl px-2.5 text-[15px] font-bold', numeric ? 'bg-brand text-white' : 'bg-surface-2 text-ink-2')}>123</span>
      </button>
      <button type="button" className="btn btn-icon mr-1 text-ink-2" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-label={s(show ? 'hide' : 'show')}>
        {show ? <EyeSlash size={24} aria-hidden /> : <Eye size={24} aria-hidden />}
      </button>
    </div>
  );
}

export function MoneyInput({ value, onChange, invalid, id: explicitId, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; invalid?: boolean; id?: string; placeholder?: string; autoFocus?: boolean }) {
  const { id, 'aria-describedby': describedBy } = useFieldIds(explicitId);
  return (
    <div className={cx('input flex items-center gap-2 p-0 pl-4', invalid && 'border-bad')}>
      <span className="text-[20px] font-bold text-ink-2" aria-hidden>৳</span>
      <input id={id} aria-describedby={describedBy} aria-invalid={invalid || undefined} data-autofocus={autoFocus || undefined} autoFocus={autoFocus} inputMode="decimal" className="money min-h-14 min-w-0 flex-1 bg-transparent pr-4 text-[22px] font-bold outline-none"
        placeholder={placeholder ?? '0'} value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, '').slice(0, 10))} />
    </div>
  );
}

// ───────────── Chips, segmented control, switch ─────────────
export function Chip({ selected, onClick, children, className, icon: Icon }: { selected?: boolean; onClick?: () => void; children: ReactNode; className?: string; icon?: PhIcon }) {
  return (
    <button type="button" className={cx('chip', className)} aria-pressed={selected} onClick={() => { haptic.tap(); onClick?.(); }}>
      {selected ? <Check size={17} weight="bold" aria-hidden /> : Icon ? <Icon size={18} aria-hidden /> : null}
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

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: MessageKey; count?: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  const i = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className="seg" role="tablist" style={{ '--n': options.length, '--i': i } as React.CSSProperties}>
      <span className="seg-thumb" aria-hidden />
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} onClick={() => { haptic.tap(); onChange(o.value); }}>
          <span className="inline-flex items-center gap-1.5"><L k={o.label} />{o.count !== undefined && <span className="badge bg-surface-2 px-2 text-ink">{o.count}</span>}</span>
        </button>
      ))}
    </div>
  );
}

export function SwitchButton({ checked, onChange, disabled, ...rest }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; id?: string; 'aria-label'?: string }) {
  return <button type="button" role="switch" className="switch" aria-checked={checked} disabled={disabled} onClick={() => { haptic.tap(); onChange(!checked); }} {...rest}><span /></button>;
}
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: MessageKey; disabled?: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-h-14 cursor-pointer items-center justify-between gap-4">
      <span className="font-medium"><L k={label} /></span>
      <SwitchButton id={id} checked={checked} onChange={onChange} disabled={disabled} />
    </label>
  );
}

// ───────────── Quantity stepper, keypad, PIN pad ─────────────
/** A number that rolls up or down when it changes. */
export function Roll({ value }: { value: number }) {
  const [last, setLast] = useState({ value, dir: 'up' });
  if (last.value !== value) setLast({ value, dir: value < last.value ? 'down' : 'up' });
  return <span key={value} className="roll" data-dir={last.dir}>{value}</span>;
}

/** Minus · number · plus. With `collapse`, shows a single + until the first one is added. */
export function QuantityStepper({ value, onChange, min = 0, max = 99, trashAtMin, label, collapse }: { value: number; onChange: (v: number) => void; min?: number; max?: number; trashAtMin?: boolean; label?: string; collapse?: boolean }) {
  const { s } = useI18n();
  const atMin = value <= Math.max(min, 1) && trashAtMin;
  const hidden = collapse && value <= min;
  return (
    <div className={cx('flex shrink-0 items-center rounded-[18px] transition-colors duration-300', !hidden && 'bg-surface-2')} role="group" aria-label={label}>
      {!hidden && (
        <>
          <button type="button" className={cx('btn btn-icon text-ink', collapse && 'pop')} disabled={value <= min && !trashAtMin} style={{ background: 'transparent' }}
            aria-label={`${label ?? ''} ${s('remove')}`} onClick={() => { haptic.tap(); onChange(value - 1); }}>
            {atMin ? <Trash size={21} weight="bold" className="text-bad" aria-hidden /> : <Minus size={20} weight="bold" aria-hidden />}
          </button>
          <span className="money min-w-7 overflow-hidden text-center text-[20px] font-bold" aria-live="polite"><Roll value={value} /></span>
        </>
      )}
      <button type="button" className={cx('btn btn-icon', hidden ? 'btn-soft' : 'btn-primary')} disabled={value >= max}
        aria-label={`${label ?? ''} ${s('add')}`} onClick={() => { haptic.tap(); onChange(value + 1); }}>
        <Plus size={21} weight="bold" aria-hidden />
      </button>
    </div>
  );
}

export function NumericKeypad({ onKey, showDot }: { onKey: (k: string) => void; showDot?: boolean }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', showDot ? '.' : '00', '0', 'del'];
  const { s } = useI18n();
  return (
    <div className="grid grid-cols-3 gap-2" role="group">
      {keys.map((k) => (
        <button key={k} type="button" className="btn btn-neutral h-16 px-0 text-[28px] font-semibold" aria-label={k === 'del' ? s('remove') : k}
          onClick={() => { haptic.tap(); onKey(k); }}>
          {k === 'del' ? <Backspace size={28} aria-hidden /> : k}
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
          <span key={i} className={cx('h-4 w-4 rounded-full border-2 transition-all duration-200', i < pin.length ? 'scale-125 border-brand bg-brand' : 'border-ink-3')} />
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
const CLOSE_MS = 220;
export function Sheet({ open, onClose, children, title, center, labelledBy }: { open: boolean; onClose: () => void; children: ReactNode; title?: MessageKey; center?: boolean; labelledBy?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // While the sheet slides away it keeps showing what it last showed, even if the caller already cleared its data.
  const [shown, setShown] = useState<ReactNode>(null);
  const [mounted, setMounted] = useState(open);
  if (open && shown !== children) setShown(children);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      delete d.dataset.closing;
      d.style.removeProperty('--drag');
      if (!d.open) d.showModal();
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
      return;
    }
    if (!d.open) return;
    d.dataset.closing = 'true';
    const t = setTimeout(() => {
      d.close();
      delete d.dataset.closing;
      setMounted(false);
      setShown(null);
    }, CLOSE_MS);
    return () => clearTimeout(t);
  }, [open]);
  // Drag the handle down to dismiss.
  const drag = useRef<number | null>(null);
  const dragTo = (y: number) => ref.current?.style.setProperty('--drag', `${Math.max(0, y - (drag.current ?? y))}px`);
  const endDrag = (y: number) => {
    if (drag.current === null) return;
    const far = y - drag.current > 90;
    drag.current = null;
    if (far) onClose();
    else ref.current?.style.removeProperty('--drag');
  };
  return (
    <dialog ref={ref} className="sheet" data-center={center || undefined} aria-labelledby={labelledBy ?? (title ? titleId : undefined)}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {(open || mounted) && (
        <div className={cx('flex max-h-[92dvh] flex-col', !open && 'pointer-events-none')}>
          {!center && (
            <div className="flex h-8 shrink-0 cursor-grab touch-none items-center justify-center" aria-hidden
              onPointerDown={(e) => { drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
              onPointerMove={(e) => { if (drag.current !== null) dragTo(e.clientY); }}
              onPointerUp={(e) => endDrag(e.clientY)} onPointerCancel={(e) => endDrag(e.clientY)}>
              <span className="h-1.5 w-12 rounded-full bg-line" />
            </div>
          )}
          <div className={cx('min-h-0 overflow-y-auto overscroll-contain px-5 pb-[calc(20px+var(--safe-bottom))]', center && 'pt-5')}>
            {title && <h2 id={titleId} className="mb-4 text-[22px] font-bold"><L k={title} /></h2>}
            {open ? children : shown}
          </div>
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
      <h2 className="mb-2 text-[22px] font-bold"><L k={title} vars={titleVars} /></h2>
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
    <div className="stagger flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-4 flex h-24 w-24 items-center justify-center rounded-[32px] bg-brand-tint text-brand"><Icon size={50} weight="duotone" aria-hidden /></div>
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
    <svg width={size} height={size} viewBox="0 0 52 52" className="check-draw overflow-visible text-brand-bright" aria-hidden>
      <circle className="burst" cx="26" cy="26" r="24" fill="currentColor" />
      <circle cx="26" cy="26" r="24" fill="currentColor" />
      <path d="M15 27 l7 7 l15 -16" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Money({ value, className, strike }: { value: number | string | null | undefined; className?: string; strike?: boolean }) {
  const { money } = useI18n();
  return <span className={cx('money whitespace-nowrap', strike && 'line-through opacity-60', className)}>{money(value)}</span>;
}

/** Counts up (or down) to a value. `format` turns the running number into text. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || start === value) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 800);
      const now = p === 1 ? value : Math.round(start + (value - start) * (1 - (1 - p) ** 4));
      from.current = now;
      setShown(now);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(shown)}</>;
}

export function KpiCard({ label, value, icon, tone = 'brand', onClick, sub }: { label: MessageKey; value: ReactNode; icon: PhIcon; tone?: Tone; onClick?: () => void; sub?: ReactNode }) {
  return (
    <Card onClick={onClick} className="!flex min-h-[132px] flex-col items-start">
      <IconTile icon={icon} tone={tone} size={40} />
      <div className="money mt-3 text-[27px] font-bold leading-none">{value}</div>
      <div className="mt-1.5 text-[15px] font-semibold leading-tight text-ink-2"><L k={label} /></div>
      {sub && <div className="mt-1 text-[14px] leading-tight text-ink-2">{sub}</div>}
    </Card>
  );
}

export function OfflineNotice() {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="rise sticky top-[calc(64px+var(--safe-top))] z-20 flex items-center justify-center gap-2 bg-warn-tint px-4 py-2 font-semibold text-warn-ink no-print" role="status">
      <WifiSlash size={20} aria-hidden /><L k="offline_banner" inline />
    </div>
  );
}
