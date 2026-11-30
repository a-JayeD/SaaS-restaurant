import { useEffect, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthListener, useMe } from './session';
import { usePrefs } from './stores';
import { detectLowEnd } from '@/lib/device';
import { setSoundEnabled, unlockAudio } from '@/lib/audio';
import { AppError } from '@/lib/errors';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, e) => (e instanceof AppError ? e.isNetwork && count < 3 : count < 2),
      retryDelay: (n) => Math.min(1000 * 2 ** n, 8000),
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      networkMode: 'online',
    },
    mutations: { networkMode: 'always' },   // always attempt, so offline shows "No internet" instead of silently queueing
  },
});

/** Applies theme, Lite mode and lang attributes to <html> (UI_UX §2.2, §3). */
function DocumentPrefs() {
  const prefs = usePrefs();
  const { data: me } = useMe();
  useEffect(() => {
    const root = document.documentElement;
    const theme = prefs.theme !== 'system' ? prefs.theme : (me?.profile?.theme as string) && me?.profile?.theme !== 'system' ? me!.profile!.theme : null;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const forcedDark = root.dataset.forceTheme === 'dark';
      root.dataset.theme = forcedDark ? 'dark' : theme ?? (media.matches ? 'dark' : 'light');
    };
    apply();
    media.addEventListener('change', apply);
    const lite = prefs.lite === 'on' || (prefs.lite === 'auto' && detectLowEnd());
    root.dataset.lite = String(lite);
    root.lang = prefs.lang === 'en' ? 'en' : 'bn';
    setSoundEnabled(prefs.sound);
    return () => media.removeEventListener('change', apply);
  }, [prefs.theme, prefs.lite, prefs.lang, prefs.sound, me]);
  return null;
}

function AuthBridge({ children }: { children: ReactNode }) {
  useAuthListener();
  return <>{children}</>;
}

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: false, passive: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <AuthBridge>
        <DocumentPrefs />
        {children}
      </AuthBridge>
    </QueryClientProvider>
  );
}
