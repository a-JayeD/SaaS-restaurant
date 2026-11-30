// Money (D-14): the server is authoritative (numeric(12,2)). The browser previews with integer paisa only,
// never with floating-point sums.

export type NumeralStyle = 'latin' | 'bangla';
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaDigits(s: string): string {
  return s.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

export function toPaisa(v: number | string | null | undefined): number {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export const fromPaisa = (p: number): number => p / 100;

/** Sum money values exactly (in paisa) and return taka. */
export function sumMoney(values: Array<number | string | null | undefined>): number {
  return fromPaisa(values.reduce<number>((acc, v) => acc + toPaisa(v), 0));
}

export function mulMoney(price: number | string, qty: number): number {
  return fromPaisa(toPaisa(price) * qty);
}

const fmtWhole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const fmtFrac = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `৳ 1,25,000` (lakh grouping). Decimals only when not whole. */
export function formatMoney(v: number | string | null | undefined, style: NumeralStyle = 'latin', withSymbol = true): string {
  const p = toPaisa(v);
  const abs = Math.abs(p);
  const body = abs % 100 === 0 ? fmtWhole.format(abs / 100) : fmtFrac.format(abs / 100);
  const s = `${p < 0 ? '−' : ''}${withSymbol ? '৳ ' : ''}${body}`;
  return style === 'bangla' ? toBanglaDigits(s) : s;
}

export function formatNumber(v: number | string, style: NumeralStyle = 'latin'): string {
  const s = new Intl.NumberFormat('en-IN').format(Number(v));
  return style === 'bangla' ? toBanglaDigits(s) : s;
}

/** Parse a user-typed amount ("1,250.5") to a 2-decimal number, or null. */
export function parseAmount(input: string): number | null {
  const cleaned = input.replace(/[,\s৳]/g, '').replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  return fromPaisa(toPaisa(cleaned));
}

/** Bill preview math, mirroring app.compute_bill_totals (DATABASE_DESIGN §10). Display only; the server decides. */
export function previewBillTotals(subtotal: number, vatPercent: number, serviceChargePercent: number) {
  const sub = toPaisa(subtotal);
  const vat = Math.round((sub * vatPercent) / 100);
  const sc = Math.round((sub * serviceChargePercent) / 100);
  const raw = sub + vat + sc;
  const total = Math.round(raw / 100) * 100;
  return { subtotal: fromPaisa(sub), vat: fromPaisa(vat), serviceCharge: fromPaisa(sc), rounding: fromPaisa(total - raw), total: fromPaisa(total) };
}
