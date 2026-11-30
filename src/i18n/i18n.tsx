// Bilingual rendering (UI_UX_DESIGN_SYSTEM §3): modes bn | en | bn_en (default). Bangla first, English helper second.
import { Fragment, type ReactNode } from 'react';
import { messages, type MessageKey } from './messages';
import { usePrefs, type UiLanguage } from '@/app/stores';
import { useActiveWorkspace, useMe } from '@/app/session';
import { formatMoney, formatNumber, toBanglaDigits, type NumeralStyle } from '@/lib/money';
import { formatDate, formatDateTime, formatTime } from '@/lib/time';

export type Vars = Record<string, string | number | null | undefined>;
export type Pair = { bn: string; en: string };

function interpolate(s: string, vars?: Vars): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined || vars[k] === null ? '' : String(vars[k])));
}

export function pair(key: MessageKey, vars?: Vars): Pair {
  const m = messages[key] as readonly [string, string] | undefined;
  if (!m) {
    if (import.meta.env.DEV) console.warn('missing i18n key', key);
    return { bn: String(key), en: String(key) };
  }
  return { bn: interpolate(m[0], vars), en: interpolate(m[1], vars) };
}

export function useI18n() {
  const prefs = usePrefs();
  const { data: me } = useMe();
  const ws = useActiveWorkspace();
  const restaurantDefaults = ws?.kind === 'restaurant' ? ws.settings : undefined;
  const mode: UiLanguage = prefs.lang ?? me?.profile?.ui_language ?? restaurantDefaults?.default_ui_language ?? 'bn_en';
  const numerals: NumeralStyle = prefs.numerals ?? me?.profile?.numeral_style ?? restaurantDefaults?.numeral_style ?? 'latin';
  const tz = ws?.kind === 'restaurant' ? ws.timezone : 'Asia/Dhaka';
  const fixNum = (s: string) => (numerals === 'bangla' ? toBanglaDigits(s) : s);

  /** Single string in the primary language (placeholders, aria-labels, toasts' first line). */
  const s = (key: MessageKey, vars?: Vars): string => {
    const p = pair(key, vars);
    return fixNum(mode === 'en' ? p.en : p.bn);
  };
  /** Both languages joined for compact places (chips): "নগদ · Cash". */
  const both = (key: MessageKey, vars?: Vars): string => {
    const p = pair(key, vars);
    if (mode === 'bn') return fixNum(p.bn);
    if (mode === 'en') return p.en;
    return p.bn === p.en ? p.bn : `${fixNum(p.bn)} · ${p.en}`;
  };
  return {
    mode, numerals, tz, s, both,
    p: (key: MessageKey, vars?: Vars) => pair(key, vars),
    money: (v: number | string | null | undefined) => formatMoney(v, numerals),
    num: (v: number | string) => formatNumber(v, numerals),
    digits: fixNum,
    time: (ts: string | null | undefined) => formatTime(ts, tz, numerals),
    date: (ts: string | null | undefined) => formatDate(ts, tz, numerals),
    dateTime: (ts: string | null | undefined) => formatDateTime(ts, tz, numerals),
    /** Pick the right language from a {bn, en} data pair (menu item names etc.). */
    pick: (bn: string | null | undefined, en: string | null | undefined): { primary: string; secondary: string | null } => {
      const b = (bn ?? '').trim();
      const e = (en ?? '').trim();
      if (mode === 'en') return { primary: e || b, secondary: null };
      if (mode === 'bn') return { primary: b || e, secondary: null };
      return { primary: b || e, secondary: b && e && b !== e ? e : null };
    },
  };
}

/** Bilingual label: <L k="make_bill" />. `inline` renders "বাংলা · English" on one line. */
export function L({ k, vars, inline, className }: { k: MessageKey; vars?: Vars; inline?: boolean; className?: string }) {
  const { mode, digits } = useI18n();
  const p = pair(k, vars);
  if (mode === 'bn') return <span lang="bn" className={className}>{digits(p.bn)}</span>;
  if (mode === 'en') return <span lang="en" className={className}>{p.en}</span>;
  if (p.bn === p.en) return <span className={className}>{digits(p.bn)}</span>;
  if (inline) {
    return (
      <span className={className}>
        <span lang="bn">{digits(p.bn)}</span>
        <span className="opacity-70"> · </span>
        <span lang="en">{p.en}</span>
      </span>
    );
  }
  return (
    <span className={`inline-flex flex-col leading-tight ${className ?? ''}`}>
      <span lang="bn">{digits(p.bn)}</span>
      <span lang="en" className="helper">{p.en}</span>
    </span>
  );
}

/** Render a data name pair (e.g. menu item) per language mode. */
export function DataName({ bn, en, className, secondaryClassName }: { bn: string | null | undefined; en: string | null | undefined; className?: string; secondaryClassName?: string }) {
  const { pick } = useI18n();
  const n = pick(bn, en);
  return (
    <span className={`inline-flex flex-col leading-tight ${className ?? ''}`}>
      <span>{n.primary}</span>
      {n.secondary && <span lang="en" className={secondaryClassName ?? 'text-[13px] font-medium text-ink-2'}>{n.secondary}</span>}
    </span>
  );
}

export function Join({ items }: { items: ReactNode[] }) {
  return <>{items.map((it, i) => <Fragment key={i}>{i > 0 && ' · '}{it}</Fragment>)}</>;
}
