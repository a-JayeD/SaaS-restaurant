// Domain components shared by owner, waiter and kitchen screens.
import type { ReactNode } from 'react';
import {
  Bell, CheckCircle, CookingPot, Hourglass, HandCoins, Receipt as ReceiptIcon, UsersThree, XCircle, PencilCircle, Timer, User,
  WifiHigh, WifiSlash, type Icon as PhIcon, Armchair,
} from '@phosphor-icons/react';
import { DataName, L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import type { BillDetail, BillStatus, Order, OrderItem, OrderStatus, PaymentMethod, TableOverview } from '@/types/domain';
import { cx, Money } from './ui';
import { minutesSince } from '@/lib/time';
import { useRealtimeStatus } from '@/lib/realtime';
import { useAvatarUrl } from '@/lib/storage';
import { usePrefs } from '@/app/stores';

// ───────────── Status badges (never colour alone: icon + text) ─────────────
const ORDER_STYLE: Record<OrderStatus, { icon: PhIcon; cls: string; label: MessageKey }> = {
  new: { icon: Bell, cls: 'bg-info-tint text-info-ink', label: 'st_new' },
  preparing: { icon: CookingPot, cls: 'bg-warn-tint text-warn-ink', label: 'st_preparing' },
  ready: { icon: CheckCircle, cls: 'bg-ok-tint text-ok-ink', label: 'st_ready' },
  picked_up: { icon: HandCoins, cls: 'bg-mute-tint text-mute-ink', label: 'st_picked_up' },
  cancelled: { icon: XCircle, cls: 'bg-mute-tint text-mute-ink line-through', label: 'st_cancelled' },
};
export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const s = ORDER_STYLE[status];
  return <span className={cx('badge', s.cls)}><s.icon size={16} weight="fill" aria-hidden /><L k={s.label} inline /></span>;
}

const BILL_STYLE: Record<BillStatus, { icon: PhIcon; cls: string; label: MessageKey }> = {
  open: { icon: ReceiptIcon, cls: 'bg-warn-tint text-warn-ink', label: 'bill_open' },
  paid: { icon: CheckCircle, cls: 'bg-ok-tint text-ok-ink', label: 'bill_paid' },
  partially_paid: { icon: Hourglass, cls: 'bg-due-tint text-due-ink', label: 'bill_partially_paid' },
  due: { icon: Hourglass, cls: 'bg-due-tint text-due-ink', label: 'bill_due' },
  written_off: { icon: XCircle, cls: 'bg-mute-tint text-mute-ink', label: 'bill_written_off' },
  void: { icon: XCircle, cls: 'bg-mute-tint text-mute-ink', label: 'bill_void' },
};
export function BillStatusBadge({ status }: { status: BillStatus }) {
  const s = BILL_STYLE[status];
  return <span className={cx('badge', s.cls)}><s.icon size={16} weight="fill" aria-hidden /><L k={s.label} inline /></span>;
}

export const methodKey = (m: PaymentMethod) => `pm_${m}` as MessageKey;
export function MethodLabel({ method }: { method: PaymentMethod }) {
  return <L k={methodKey(method)} inline />;
}

export function RealtimeDot() {
  const status = useRealtimeStatus((s) => s.status);
  if (status === 'idle') return null;
  const live = status === 'live';
  return (
    <span className={cx('badge', live ? 'bg-ok-tint text-ok-ink' : 'bg-warn-tint text-warn-ink')} title={live ? 'live' : 'reconnecting'}>
      {live ? <WifiHigh size={16} aria-hidden /> : <WifiSlash size={16} aria-hidden />}
      <span className="hidden sm:inline"><L k={live ? 'live' : 'realtime_degraded'} inline /></span>
    </span>
  );
}

export function Avatar({ path, name, size = 40 }: { path: string | null | undefined; name: string; size?: number }) {
  const { data: url } = useAvatarUrl(path);
  const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return url ? (
    <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-brand-tint font-bold text-brand" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials || <User size={size * 0.5} aria-hidden />}
    </span>
  );
}

// ───────────── Table tile (FR-WTR-01, FR-OWN-TBL-03) ─────────────
export function TableTile({ t, onClick, now }: { t: TableOverview; onClick: () => void; now: number }) {
  const { digits, s } = useI18n();
  const occ = !!t.session;
  const mins = occ ? minutesSince(t.session!.opened_at, now) : 0;
  const o = t.session?.orders;
  return (
    <button onClick={onClick} aria-label={`${s('table')} ${t.label}, ${s(occ ? 'occupied' : 'available')}`}
      className={cx('relative flex min-h-[124px] flex-col justify-between rounded-[20px] border-2 p-3 text-left transition-colors active:scale-[0.98]',
        occ ? 'border-bad bg-bad-tint text-bad-ink' : 'border-ok bg-surface text-ink')}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[26px] font-extrabold leading-none tracking-tight">{digits(t.label)}</span>
        {occ ? <UsersThree size={28} weight="fill" className="text-bad" aria-hidden /> : <CheckCircle size={28} weight="fill" className="text-ok" aria-hidden />}
      </div>
      <div>
        <div className={cx('text-[15px] font-bold', occ ? 'text-bad-ink' : 'text-ok-ink')}><L k={occ ? 'occupied' : 'available'} inline /></div>
        {occ && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold">
            <span className="inline-flex items-center gap-1"><Timer size={14} aria-hidden />{digits(String(mins))}′</span>
            <span><L k="orders_count" vars={{ n: o!.total }} inline /></span>
            <span className="inline-flex gap-1" aria-hidden>
              {Array.from({ length: Math.min(o!.preparing + o!.new, 6) }).map((_, i) => <span key={`p${i}`} className="h-2.5 w-2.5 rounded-full bg-warn" />)}
              {Array.from({ length: Math.min(o!.ready, 6) }).map((_, i) => <span key={`r${i}`} className="h-2.5 w-2.5 rounded-full bg-ok" />)}
            </span>
          </div>
        )}
      </div>
      {occ && o!.ready > 0 && (
        <span className="pulse-once absolute -right-1 -top-2 badge bg-ok text-white shadow"><CheckCircle size={14} weight="fill" aria-hidden />{digits(String(o!.ready))} <L k="st_ready" inline /></span>
      )}
    </button>
  );
}

// ───────────── Order item lines ─────────────
export function ItemLines({ items, showPrices, large }: { items: OrderItem[]; showPrices?: boolean; large?: boolean }) {
  const { digits } = useI18n();
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((it) => {
        const changed = it.quantity !== it.ordered_quantity;
        const removed = it.quantity === 0;
        return (
          <li key={it.id} className={cx('flex items-start justify-between gap-2', large ? 'text-[21px] font-semibold' : 'text-[16px]')}>
            <div className={cx('min-w-0', removed && 'line-through opacity-60')}>
              <DataName bn={it.item_name_bn} en={it.item_name_en} />
              <span className="ml-1 font-bold">× {changed ? <><s className="opacity-60">{digits(String(it.ordered_quantity))}</s> {digits(String(it.quantity))}</> : digits(String(it.quantity))}</span>
              {(it.customizations.length > 0 || it.note) && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {it.customizations.map((c) => <span key={c.key} className="chip-custom"><DataName bn={c.bn} en={c.en} secondaryClassName="hidden" /></span>)}
                  {it.note && <span className="chip-custom">✎ {it.note}</span>}
                </div>
              )}
            </div>
            {changed && !large && <span className="badge shrink-0 bg-warn-tint text-warn-ink"><PencilCircle size={14} aria-hidden /><L k="kit_changed" inline /></span>}
            {showPrices && it.line_total !== null && <Money value={it.line_total} className="shrink-0 font-semibold" strike={removed} />}
          </li>
        );
      })}
    </ul>
  );
}

export function OrderCard({ order, now, footer, onClick, showPrices }: { order: Order; now: number; footer?: ReactNode; onClick?: () => void; showPrices?: boolean }) {
  const { digits } = useI18n();
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={cx('frost block w-full p-4 text-left', order.status === 'cancelled' && 'opacity-70')}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[19px] font-bold">#{digits(String(order.order_no))}</span>
          <span className="text-[15px] font-semibold text-ink-2"><L k="table_label_x" vars={{ label: order.table_label }} inline /></span>
        </div>
        <OrderStatusBadge status={order.status} />
      </div>
      <ItemLines items={order.items} showPrices={showPrices} />
      {order.note && <p className="mt-2 rounded-xl bg-surface-2 px-3 py-2 text-[15px]">✎ {order.note}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
        <span><L k="original_waiter" inline />: <b className="text-ink">{order.created_by_name}</b></span>
        {order.picked_up_by_name && <span><L k="pickup_waiter" inline />: <b className="text-ink">{order.picked_up_by_name}</b></span>}
        <span className="inline-flex items-center gap-1"><Timer size={14} aria-hidden />{digits(String(minutesSince(order.created_at, now)))}′</span>
        {order.bill_no && <span className="badge bg-surface-2"><ReceiptIcon size={14} aria-hidden />#{digits(String(order.bill_no))}</span>}
        {showPrices && order.subtotal !== null && <Money value={order.subtotal} className="ml-auto font-bold text-ink" />}
      </div>
      {footer && <div className="mt-3">{footer}</div>}
    </Tag>
  );
}

// ───────────── Receipt / bill view (FR-BILL-06, FR-PAY-08) ─────────────
const STAMP: Record<BillStatus, MessageKey> = { open: 'stamp_open', paid: 'stamp_paid', partially_paid: 'stamp_partial', due: 'stamp_due', written_off: 'stamp_paid', void: 'stamp_void' };

export function ReceiptView({ detail, showStamp = true }: { detail: BillDetail; showStamp?: boolean }) {
  const { digits, dateTime, pick } = useI18n();
  const width = usePrefs((s) => s.receiptWidth);
  const b = detail.bill;
  const h = b.header_snapshot;
  const payments = detail.payments.filter((p) => p.status === 'valid');
  const hasCharges = Number(b.vat_amount) > 0 || Number(b.service_charge_amount) > 0 || Number(b.rounding_adjustment) !== 0;
  const row = (label: ReactNode, value: ReactNode, bold?: boolean) => (
    <div className={cx('flex justify-between gap-2', bold && 'text-[17px] font-bold')}><span>{label}</span><span className="money">{value}</span></div>
  );
  return (
    <article className={cx('receipt print-area relative mx-auto w-full max-w-sm p-5 shadow-[var(--shadow-e2)]', width === 58 && 'w58')}>
      {showStamp && (
        <div className={cx('absolute right-4 top-16 rotate-[-12deg] rounded-lg border-4 px-2 py-0.5 text-[18px] font-black uppercase opacity-80',
          b.status === 'paid' ? 'border-green-700 text-green-700' : b.status === 'void' ? 'border-gray-500 text-gray-500' : 'border-violet-700 text-violet-700')}>
          <L k={STAMP[b.status]} inline />
        </div>
      )}
      <header className="text-center">
        <div className="text-[19px] font-extrabold leading-tight">{h.name_bn ? `${h.name_bn}` : h.name}</div>
        {h.name_bn && <div className="text-[14px] font-semibold">{h.name}</div>}
        <div className="text-[13px]">{h.address}</div>
        <div className="text-[13px]">☎ {h.contact_phone}</div>
      </header>
      <div className="rule" />
      <div className="text-[13px]">
        {row(<><L k="bill_no" inline /></>, `#${digits(String(b.bill_no))}`)}
        {b.table_label_snapshot && row(<L k="table" inline />, digits(b.table_label_snapshot))}
        {b.source === 'direct' && row(<L k="source_direct" inline />, '✓')}
        {row(<L k="date" inline />, dateTime(b.created_at))}
        {detail.orders.length > 0 && row(<L k="order_no" inline />, detail.orders.map((o) => `#${digits(String(o.order_no))}`).join(', '))}
      </div>
      <div className="rule" />
      <table className="w-full text-[14px]">
        <tbody>
          {detail.items.map((it) => {
            const n = pick(it.item_name_bn, it.item_name_en);
            const removed = it.billed_quantity === 0;
            const changed = it.billed_quantity !== it.ordered_quantity;
            return (
              <tr key={it.id} className={cx('align-top', removed && 'line-through opacity-60')}>
                <td className="py-0.5 pr-1">
                  {n.primary}
                  <div className="text-[12px] opacity-75">
                    {changed ? <>{digits(String(it.ordered_quantity))} → {digits(String(it.billed_quantity))}</> : digits(String(it.billed_quantity))} × <Money value={it.unit_price} />
                  </div>
                </td>
                <td className="py-0.5 text-right"><Money value={it.line_total} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="rule" />
      <div className="flex flex-col gap-0.5 text-[14px]">
        {hasCharges && row(<L k="subtotal" inline />, <Money value={b.subtotal} />)}
        {Number(b.vat_amount) > 0 && row(<><L k="vat" inline /> {digits(String(Number(b.vat_percent)))}%</>, <Money value={b.vat_amount} />)}
        {Number(b.service_charge_amount) > 0 && row(<><L k="service_charge" inline /> {digits(String(Number(b.service_charge_percent)))}%</>, <Money value={b.service_charge_amount} />)}
        {Number(b.rounding_adjustment) !== 0 && row(<L k="rounding" inline />, <Money value={b.rounding_adjustment} />)}
        {row(<L k="total" inline />, <Money value={b.total_amount} />, true)}
      </div>
      {payments.length > 0 && (
        <>
          <div className="rule" />
          <div className="flex flex-col gap-0.5 text-[13px]">
            {payments.map((p) => (
              <div key={p.id} className="flex justify-between gap-2">
                <span><MethodLabel method={p.method} /> · {p.collected_by_name}{p.reference ? ` · ${p.reference}` : ''}</span>
                <Money value={p.amount} />
              </div>
            ))}
            {payments.some((p) => p.change_given && Number(p.change_given) > 0) && (
              <div className="text-right"><L k="change_x" vars={{ amount: String(payments.reduce((a, p) => a + Number(p.change_given ?? 0), 0)) }} inline /></div>
            )}
          </div>
        </>
      )}
      {Number(b.due_amount) > 0 && (
        <div className="mt-1 flex justify-between text-[15px] font-bold"><span><L k="due_amount" inline /></span><Money value={b.due_amount} /></div>
      )}
      {detail.due && <div className="text-[12px]"><L k="due_note" inline />: {detail.due.reason}{detail.due.customer_name ? ` · ${detail.due.customer_name}` : ''}</div>}
      <div className="rule" />
      <footer className="text-center text-[13px]">
        {h.footer_bn && <div lang="bn">{h.footer_bn}</div>}
        {h.footer_en && <div lang="en">{h.footer_en}</div>}
        {!h.footer_bn && !h.footer_en && <L k="thank_you" />}
      </footer>
    </article>
  );
}

export function TableIcon() {
  return <Armchair size={22} aria-hidden />;
}
