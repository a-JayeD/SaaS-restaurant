// Routing decisions after login (SECURITY_MODEL §2) and per-experience guards. UI guards are cosmetic:
// the database enforces every rule; these only send people to the right screen.
import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { accessibleWorkspaces, landingPath, signOut, useActiveWorkspace, useAuth, useMe, type Role } from './session';
import { useWorkspaceStore } from './stores';
import { AppError, toAppError } from '@/lib/errors';
import { L } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';

// Kept dependency-free (no design-system module) so the initial bundle stays small; screens use components/ui.
function Spinner() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" className="animate-spin text-brand" role="progressbar" aria-busy="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const err = error instanceof AppError ? error : toAppError(error);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center" role="alert">
      <p className="text-[18px] font-semibold"><L k={`err_${err.code}` as MessageKey} /></p>
      {onRetry && <button className="btn btn-neutral btn-lg" onClick={onRetry}><L k="try_again" /></button>}
    </div>
  );
}

export function FullScreenSpinner() {
  return <div className="flex min-h-dvh items-center justify-center" aria-busy="true"><Spinner /></div>;
}

/** Where should this user be right now? Used by "/" and after login. */
export function useDestination(): { path: string | null; loading: boolean; error: unknown } {
  const { session, ready } = useAuth();
  const me = useMe();
  const { activeId, explicitPick } = useWorkspaceStore();
  if (!ready) return { path: null, loading: true, error: null };
  if (!session) return { path: '/login', loading: false, error: null };
  if (me.isLoading) return { path: null, loading: true, error: null };
  if (me.error) {
    if (me.error instanceof AppError && me.error.code === 'AUTH_REQUIRED') return { path: '/login', loading: false, error: null };
    return { path: null, loading: false, error: me.error };
  }
  const ctx = me.data!;
  if (ctx.session_revoked) return { path: '/login?revoked=1', loading: false, error: null };
  if (!ctx.profile || !ctx.profile.is_active) return { path: '/blocked', loading: false, error: null };
  if (ctx.profile.must_change_password) return { path: '/change-password', loading: false, error: null };
  const list = accessibleWorkspaces(ctx);
  if (list.length === 0) return { path: '/blocked', loading: false, error: null };
  const current = list.find((w) => w.id === activeId);
  if (list.length === 1) return { path: landingPath(list[0]), loading: false, error: null };
  if (current && !explicitPick) return { path: landingPath(current), loading: false, error: null };
  return { path: '/workspace', loading: false, error: null };
}

export function RootRedirect() {
  const dest = useDestination();
  const me = useMe();
  const setActive = useWorkspaceStore((s) => s.setActive);
  // Single-workspace users: remember it automatically.
  useEffect(() => {
    const list = accessibleWorkspaces(me.data);
    if (list.length === 1) setActive(list[0].id);
  }, [me.data, setActive]);
  useEffect(() => {
    if (dest.path?.startsWith('/login?revoked')) void signOut();
  }, [dest.path]);
  if (dest.error) return <ErrorState error={dest.error} onRetry={() => me.refetch()} />;
  if (dest.loading || !dest.path) return <FullScreenSpinner />;
  return <Navigate to={dest.path} replace />;
}

/** Requires a session; otherwise go to /login. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <FullScreenSpinner />;
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

/** Requires the active workspace to be the Platform Console or a restaurant with one of `roles`. */
export function RequireWorkspace({ kind, roles, children }: { kind: 'admin' | 'restaurant'; roles?: Role[]; children: ReactNode }) {
  const { session, ready } = useAuth();
  const me = useMe();
  const ws = useActiveWorkspace();
  const setActive = useWorkspaceStore((s) => s.setActive);
  const list = accessibleWorkspaces(me.data);
  // If nothing is active yet but exactly one workspace matches, adopt it.
  useEffect(() => {
    if (!ws && me.data) {
      const match = list.filter((w) => (kind === 'admin' ? w.kind === 'admin' : w.kind === 'restaurant' && (!roles || roles.includes(w.role))));
      if (match.length === 1) setActive(match[0].id);
    }
  }, [ws, me.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready || (session && me.isLoading)) return <FullScreenSpinner />;
  if (!session) return <Navigate to="/login" replace />;
  if (me.error) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  if (!me.data?.profile?.is_active || me.data.session_revoked) return <Navigate to="/" replace />;
  if (me.data.profile.must_change_password) return <Navigate to="/change-password" replace />;
  if (!ws) {
    const match = list.filter((w) => (kind === 'admin' ? w.kind === 'admin' : w.kind === 'restaurant' && (!roles || roles.includes(w.role))));
    if (match.length === 1) return <FullScreenSpinner />;   // adopted by the effect above
    return <Navigate to="/" replace />;
  }
  const ok = kind === 'admin' ? ws.kind === 'admin' : ws.kind === 'restaurant' && (!roles || roles.includes(ws.role));
  if (!ok) return <Navigate to={landingPath(ws)} replace />;
  return <>{children}</>;
}
