// Non-blocking "Update available" chip (FR-PWA-03). Never reloads during an order, bill or payment flow.
import { useEffect, useState } from 'react';
import { ArrowsClockwise } from '@phosphor-icons/react';
import { L } from '@/i18n/i18n';
import { useBusyFlow } from '@/app/stores';

type Register = (opts: { onNeedRefresh: () => void; onRegisteredSW?: (url: string, r?: ServiceWorkerRegistration) => void }) => (reload?: boolean) => Promise<void>;

let updateFn: ((reload?: boolean) => Promise<void>) | null = null;
let needRefresh = false;
const listeners = new Set<() => void>();

export async function ensureRegistered() {
  if (updateFn || !('serviceWorker' in navigator) || import.meta.env.DEV) return;
  try {
    const mod = (await import('virtual:pwa-register')) as { registerSW: Register };
    updateFn = mod.registerSW({
      onNeedRefresh: () => {
        needRefresh = true;
        listeners.forEach((l) => l());
      },
      onRegisteredSW: (_url, r) => {
        if (r) setInterval(() => void r.update(), 30 * 60_000);   // check hourly-ish for new versions
      },
    });
  } catch {
    /* PWA unavailable (dev, unsupported browser) */
  }
}

export function UpdatePrompt() {
  const [show, setShow] = useState(needRefresh);
  const busy = useBusyFlow((s) => s.busy);
  useEffect(() => {
    void ensureRegistered();
    const l = () => setShow(true);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  if (!show) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(72px+var(--safe-top))] z-50 flex justify-center no-print">
      <button disabled={busy > 0} onClick={() => void updateFn?.(true)}
        className="toast-in pointer-events-auto flex min-h-12 items-center gap-2 rounded-full bg-brand-deep px-5 py-2 text-[15px] font-semibold text-white shadow-[var(--shadow-e3)] disabled:opacity-60">
        <ArrowsClockwise size={20} weight="bold" className="text-lime" aria-hidden />
        <L k="update_available" inline /> · <L k="update_now" inline />
      </button>
    </div>
  );
}
