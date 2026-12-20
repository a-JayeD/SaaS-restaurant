import { useEffect, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthListener } from './session';
import { useI18n } from '@/i18n/i18n';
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

/** Keeps <html lang> in step with the chosen language. */
function DocumentLang() {
  const { mode } = useI18n();
  useEffect(() => {
    document.documentElement.lang = mode === 'en' ? 'en' : 'bn';
  }, [mode]);
  return null;
}

function AuthBridge({ children }: { children: ReactNode }) {
  useAuthListener();
  return <>{children}</>;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthBridge>
        <DocumentLang />
        {children}
      </AuthBridge>
    </QueryClientProvider>
  );
}
