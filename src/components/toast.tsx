// Toasts (§4.2): drop in under the header so they never cover the action bar; 4 s (8 s with an action), announced.
import { create } from 'zustand';
import { CheckCircle, Info, WarningCircle, XCircle } from '@phosphor-icons/react';
import { L, pair, useI18n, type Vars } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { AppError, toAppError } from '@/lib/errors';
import { haptic } from '@/lib/device';

type Tone = 'success' | 'error' | 'info' | 'warning';
type ToastItem = {
  id: number;
  tone: Tone;
  bn: string;
  en: string;
  action?: { label: MessageKey; run: () => void };
  ttl: number;
  leaving?: boolean;
};
type ToastState = { items: ToastItem[]; push: (t: Omit<ToastItem, 'id'>) => number; dismiss: (id: number) => void };

let seq = 0;
const EXIT_MS = 220;
export const useToasts = create<ToastState>((set, get) => ({
  items: [],
  push: (t) => {
    const id = ++seq;
    set((s) => ({ items: [...s.items.slice(-2), { ...t, id }] }));
    setTimeout(() => get().dismiss(id), t.ttl);
    return id;
  },
  dismiss: (id) => {
    set((s) => ({ items: s.items.map((x) => (x.id === id ? { ...x, leaving: true } : x)) }));
    setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), EXIT_MS);
  },
}));

export const toast = {
  show(key: MessageKey, tone: Tone = 'success', vars?: Vars, action?: ToastItem['action']) {
    const p = pair(key, vars);
    return useToasts.getState().push({ tone, bn: p.bn, en: p.en, action, ttl: action ? 8000 : 4000 });
  },
  success: (key: MessageKey, vars?: Vars) => toast.show(key, 'success', vars),
  info: (key: MessageKey, vars?: Vars) => toast.show(key, 'info', vars),
  /** Show a coded error from the catalog (never a raw code). */
  error(e: unknown, action?: ToastItem['action']) {
    const err = e instanceof AppError ? e : toAppError(e);
    const key = (`err_${err.code}` as MessageKey);
    const vars: Vars = { name: String(err.detail?.name ?? ''), n: String(err.detail?.count ?? '') };
    haptic.error();
    const p = pair(key, vars);
    const known = !p.bn.startsWith('err_');
    return useToasts.getState().push({ tone: 'error', bn: known ? p.bn : pair('err_UNKNOWN').bn, en: known ? p.en : pair('err_UNKNOWN').en, action, ttl: action ? 8000 : 5000 });
  },
};

const ICON = { success: CheckCircle, error: XCircle, info: Info, warning: WarningCircle } as const;
const COLOR = { success: 'text-lime', error: 'text-[#ff8a94]', info: 'text-[#8ec5ff]', warning: 'text-[#ffc46b]' } as const;

export function ToastHost() {
  const items = useToasts((s) => s.items);
  const dismiss = useToasts((s) => s.dismiss);
  const { mode } = useI18n();
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(72px+var(--safe-top))] z-[60] flex flex-col items-center gap-2 px-3 no-print">
      {items.map((t) => {
        const Icon = ICON[t.tone];
        return (
          <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} aria-live={t.tone === 'error' ? 'assertive' : 'polite'}
            onClick={() => dismiss(t.id)}
            className={`pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-[20px] bg-brand-deep px-4 py-3 text-white shadow-[var(--shadow-e3)] ${t.leaving ? 'toast-out' : 'toast-in'}`}>
            <Icon size={28} weight="fill" className={`pop shrink-0 ${COLOR[t.tone]}`} aria-hidden />
            <div className="min-w-0 flex-1 leading-tight">
              {mode !== 'en' && <div lang="bn" className="font-semibold">{t.bn}</div>}
              {mode !== 'bn' && <div lang="en" className={mode === 'en' ? 'font-semibold' : 'text-[14px] opacity-80'}>{t.en}</div>}
            </div>
            {t.action && (
              <button className="btn min-h-12 shrink-0 bg-white/15 px-3 text-[15px]" onClick={() => t.action!.run()}>
                <L k={t.action.label} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
