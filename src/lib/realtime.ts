// One realtime channel per device per workspace (API_AND_REALTIME_DESIGN §7). Events are invalidation signals only:
// screens refetch through normal queries (throttled). Reconnect, focus and `online` refetch everything (FR-NOT-04).
import { useEffect } from 'react';
import { create } from 'zustand';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Role } from '@/app/session';

export type RealtimeStatus = 'idle' | 'connecting' | 'live' | 'degraded';
type Listener = (table: string, payload: RealtimePostgresChangesPayload<Record<string, any>>) => void;

export const useRealtimeStatus = create<{ status: RealtimeStatus; set: (s: RealtimeStatus) => void }>((set) => ({
  status: 'idle',
  set: (status) => set({ status }),
}));

const listeners = new Set<Listener>();
/** Subscribe to raw events for side effects (sounds, toasts). Never use payloads as data. */
export function useRealtimeEvent(fn: Listener) {
  useEffect(() => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, [fn]);
}

function throttledInvalidator(qc: QueryClient, waitMs: number) {
  const last = new Map<string, number>();
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  return (key: readonly unknown[]) => {
    const id = JSON.stringify(key);
    const now = Date.now();
    const since = now - (last.get(id) ?? 0);
    const run = () => {
      last.set(id, Date.now());
      pending.delete(id);
      void qc.invalidateQueries({ queryKey: key });
    };
    if (since >= waitMs) run();
    else if (!pending.has(id)) pending.set(id, setTimeout(run, waitMs - since));
  };
}

type Binding = { table: string; filter: string; keys: (row: Record<string, any>) => Array<readonly unknown[]> };

function bindingsFor(role: Role, rid: string, uid: string): Binding[] {
  const r = (...k: unknown[]) => ['r', rid, ...k] as const;
  const byRestaurant = `restaurant_id=eq.${rid}`;
  const mine = `recipient_id=eq.${uid}`;
  if (role === 'chef') {
    return [
      { table: 'orders', filter: byRestaurant, keys: () => [r('kitchen')] },
      { table: 'order_items', filter: byRestaurant, keys: () => [r('kitchen')] },
      { table: 'notifications', filter: mine, keys: () => [r('kitchen')] },
    ];
  }
  const common: Binding[] = [
    { table: 'table_sessions', filter: byRestaurant, keys: (row) => [r('tables'), r('table-session'), r('session', row.id)] },
    { table: 'orders', filter: byRestaurant, keys: (row) => [r('tables'), r('orders'), r('session', row.session_id), r('table-session')] },
    { table: 'order_items', filter: byRestaurant, keys: () => [r('orders'), r('session')] },
    { table: 'bills', filter: byRestaurant, keys: (row) => [r('session', row.session_id), r('bill', row.id), r('tables'), r('open-bills')] },
    { table: 'notifications', filter: mine, keys: () => [r('notifications'), r('orders')] },
  ];
  if (role === 'owner') {
    common.push(
      { table: 'payments', filter: byRestaurant, keys: (row) => [r('dashboard'), r('bill', row.bill_id), r('report'), r('dues')] },
      { table: 'bills', filter: byRestaurant, keys: () => [r('dashboard'), r('report')] },
      { table: 'orders', filter: byRestaurant, keys: () => [r('dashboard')] },
      { table: 'table_sessions', filter: byRestaurant, keys: () => [r('dashboard')] },
    );
  }
  return common;
}

/** Mount once per restaurant workspace (in the role layout). */
export function useWorkspaceRealtime(rid: string | null, role: Role | null, uid: string | undefined) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!rid || !role || !uid) return;
    const invalidate = throttledInvalidator(qc, role === 'owner' ? 2000 : 1200);
    const invalidateAll = () => void qc.invalidateQueries({ queryKey: ['r', rid] });
    const setStatus = useRealtimeStatus.getState().set;
    let wasLive = false;
    setStatus('connecting');
    const channel = supabase.channel(`ws:${rid}:${role}`);
    // Group bindings by table+filter so each subscription is registered once.
    const grouped = new Map<string, Binding[]>();
    for (const b of bindingsFor(role, rid, uid)) {
      const id = `${b.table}|${b.filter}`;
      grouped.set(id, [...(grouped.get(id) ?? []), b]);
    }
    for (const [id, list] of grouped) {
      const [table, filter] = id.split('|');
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter }, (payload) => {
        const row = (payload.new && Object.keys(payload.new).length ? payload.new : payload.old) as Record<string, any>;
        for (const b of list) for (const key of b.keys(row)) invalidate(key.filter((k) => k !== undefined));
        listeners.forEach((l) => l(table, payload));
      });
    }
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        setStatus('live');
        if (wasLive) invalidateAll();    // missed events while disconnected → refetch everything
        wasLive = true;
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        setStatus('degraded');
      }
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') invalidateAll();
    };
    const onOnline = () => invalidateAll();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      void supabase.removeChannel(channel);
      setStatus('idle');
    };
  }, [rid, role, uid, qc]);
}
