// Auth session + server context (get_my_context) + active workspace resolution (SECURITY_MODEL §2).
import { useEffect } from 'react';
import { create } from 'zustand';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { rpc } from '@/lib/rpc';
import { useWorkspaceStore, type UiLanguage } from './stores';

export type Role = 'owner' | 'waiter' | 'chef';
export type Workspace = {
  membership_id: string;
  restaurant_id: string;
  name: string;
  display_name_bn: string | null;
  display_name_en: string | null;
  logo_path: string | null;
  role: Role;
  restaurant_status: 'active' | 'suspended' | 'archived';
  membership_status: 'active' | 'inactive';
  accessible: boolean;
  menu_code: string | null;
  timezone: string;
  current_business_date: string;
  settings: {
    default_ui_language: UiLanguage;
    numeral_style: 'latin' | 'bangla';
    business_day_start_hour: number;
    served_correction_policy: 'owner_pin' | 'reason_only';
    kitchen_late_minutes: number;
    vat_percent: number;
    service_charge_percent: number;
  };
};
export type MyContext = {
  profile: null | {
    id: string; full_name: string; phone: string; avatar_path: string | null; ui_language: UiLanguage | null;
    numeral_style: 'latin' | 'bangla' | null; theme: string; lite_mode: string; audio_assist: boolean;
    must_change_password: boolean; is_active: boolean;
  };
  is_platform_admin: boolean;
  session_revoked: boolean;
  workspaces: Workspace[];
  system: { support_phone?: string; maintenance_banner?: string | null; min_app_version?: string };
  server_now: string;
};

type AuthState = { session: Session | null; ready: boolean; set: (s: Session | null) => void };
export const useAuth = create<AuthState>((set) => ({ session: null, ready: false, set: (session) => set({ session, ready: true }) }));

/** Subscribe once (in providers) to Supabase auth changes. */
export function useAuthListener() {
  const qc = useQueryClient();
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => useAuth.getState().set(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      useAuth.getState().set(session);
      if (event === 'SIGNED_OUT') qc.clear();
      if (event === 'TOKEN_REFRESHED' && session) supabase.realtime.setAuth(session.access_token);
    });
    return () => data.subscription.unsubscribe();
  }, [qc]);
}

export function useMe() {
  const session = useAuth((s) => s.session);
  return useQuery({
    queryKey: ['me', session?.user.id],
    enabled: !!session,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: true,
    queryFn: () => rpc<MyContext>('get_my_context'),
  });
}

export type ActiveWorkspace =
  | { kind: 'admin'; id: 'admin' }
  | ({ kind: 'restaurant'; id: string } & Workspace);

export function accessibleWorkspaces(me: MyContext | undefined): ActiveWorkspace[] {
  if (!me?.profile?.is_active) return [];
  const list: ActiveWorkspace[] = me.workspaces.filter((w) => w.accessible).map((w) => ({ kind: 'restaurant', id: w.restaurant_id, ...w }));
  if (me.is_platform_admin) list.unshift({ kind: 'admin', id: 'admin' });
  return list;
}

export function useActiveWorkspace(): ActiveWorkspace | null {
  const { data: me } = useMe();
  const activeId = useWorkspaceStore((s) => s.activeId);
  return accessibleWorkspaces(me).find((w) => w.id === activeId) ?? null;
}

/** The active restaurant workspace (throws if used outside a restaurant route). */
export function useRestaurant(): Extract<ActiveWorkspace, { kind: 'restaurant' }> {
  const ws = useActiveWorkspace();
  if (!ws || ws.kind !== 'restaurant') throw new Error('No active restaurant workspace');
  return ws;
}

export function landingPath(ws: ActiveWorkspace): string {
  if (ws.kind === 'admin') return '/admin';
  return ws.role === 'owner' ? '/owner' : ws.role === 'waiter' ? '/waiter' : '/kitchen';
}

export async function signOut() {
  try {
    await supabase.removeAllChannels();
    await supabase.auth.signOut({ scope: 'local' });
  } finally {
    useWorkspaceStore.getState().setActive(null);
    localStorage.removeItem('ros-carts');
  }
}
