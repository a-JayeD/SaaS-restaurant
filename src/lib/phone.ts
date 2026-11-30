// Bangladeshi phone handling (FR-AUTH-02, D-01). Mirrors supabase/functions/_shared/core.ts and app.normalize_bd_phone().

/** Normalize to E.164 `+8801[3-9]XXXXXXXX`, or null when invalid. Accepts 01…, 8801…, +8801…, 1… (11/13/10 digits). */
export function normalizeBdMobile(input: string | null | undefined): string | null {
  if (!input) return null;
  const d = input.replace(/[^0-9]/g, '');
  if (/^8801[3-9][0-9]{8}$/.test(d)) return '+' + d;
  if (/^01[3-9][0-9]{8}$/.test(d)) return '+88' + d;
  if (/^1[3-9][0-9]{8}$/.test(d)) return '+880' + d;
  return null;
}

/** Contact numbers may be landlines: +880 followed by 6–11 digits. */
export function normalizeBdContact(input: string | null | undefined): string | null {
  const m = normalizeBdMobile(input);
  if (m) return m;
  if (!input) return null;
  let d = input.replace(/[^0-9]/g, '');
  if (d.startsWith('880')) d = d.slice(3);
  else if (d.startsWith('0')) d = d.slice(1);
  return /^[0-9]{6,11}$/.test(d) ? '+880' + d : null;
}

/** Digits typed after the fixed +880 prefix, formatted live as `1712-345678`. */
export function formatLocalInput(raw: string): string {
  let d = raw.replace(/[^0-9]/g, '');
  if (d.startsWith('880')) d = d.slice(3);
  if (d.startsWith('0')) d = d.slice(1);
  d = d.slice(0, 10);
  return d.length > 4 ? `${d.slice(0, 4)}-${d.slice(4)}` : d;
}

/** +8801712345678 → 01712-345678 (how people in Bangladesh write numbers). */
export function displayPhone(e164: string | null | undefined): string {
  if (!e164) return '';
  const m = /^\+880(\d{4})(\d+)$/.exec(e164);
  return m ? `0${m[1]}-${m[2]}` : e164;
}

/** Synthetic Supabase Auth login identifier (D-01). The domain must never change after launch. */
export function identifierFor(e164: string, domain: string): string {
  return `${e164.replace(/^\+/, '')}@${domain}`;
}
