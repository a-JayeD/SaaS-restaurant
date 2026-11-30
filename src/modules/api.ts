// Data layer: TanStack Query hooks over RLS reads and catalogued RPCs. Query keys are scoped by restaurant:
// ['r', rid, …] (API_AND_REALTIME_DESIGN §11). Money mutations are never optimistic.
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { rpc, unwrap } from '@/lib/rpc';
import { AppError } from '@/lib/errors';
import type {
  BillDetail, MenuCategory, MenuItem, Order, RestaurantTable, SalesSummary, SessionDetail, Settings, TableOverview,
} from '@/types/domain';

export const qk = {
  tables: (rid: string) => ['r', rid, 'tables'] as const,
  session: (rid: string, sid: string) => ['r', rid, 'session', sid] as const,
  tableSession: (rid: string, tid: string) => ['r', rid, 'table-session', tid] as const,
  bill: (rid: string, bid: string) => ['r', rid, 'bill', bid] as const,
  kitchen: (rid: string) => ['r', rid, 'kitchen'] as const,
  orders: (rid: string) => ['r', rid, 'orders'] as const,
  menu: (rid: string) => ['r', rid, 'menu'] as const,
  settings: (rid: string) => ['r', rid, 'settings'] as const,
  manageTables: (rid: string) => ['r', rid, 'manage-tables'] as const,
  notifications: (rid: string) => ['r', rid, 'notifications'] as const,
  directory: (rid: string) => ['r', rid, 'directory'] as const,
  dashboard: (rid: string, ...rest: unknown[]) => ['r', rid, 'dashboard', ...rest] as const,
  report: (rid: string, name: string, params: unknown) => ['r', rid, 'report', name, params] as const,
  staff: (rid: string) => ['r', rid, 'staff'] as const,
  dues: (rid: string, status: string) => ['r', rid, 'dues', status] as const,
  openBills: (rid: string) => ['r', rid, 'open-bills'] as const,
};

export const isNetworkError = (e: unknown) => e instanceof AppError && e.isNetwork;

export function useTableOverview(rid: string) {
  return useQuery({ queryKey: qk.tables(rid), queryFn: () => rpc<TableOverview[]>('get_table_overview', { p_restaurant_id: rid }), refetchInterval: 30_000 });
}

export function useSessionDetail(rid: string, sessionId: string | null | undefined) {
  return useQuery({
    queryKey: qk.session(rid, sessionId ?? 'none'),
    enabled: !!sessionId,
    queryFn: () => rpc<SessionDetail>('get_session_detail', { p_session_id: sessionId }),
  });
}

export function useOpenSessionForTable(rid: string, tableId: string) {
  return useQuery({
    queryKey: qk.tableSession(rid, tableId),
    queryFn: () => rpc<{ table_id: string; label: string; is_active: boolean; session_id: string | null }>('get_open_session_for_table', { p_table_id: tableId }),
  });
}

export function useBillDetail(rid: string, billId: string | undefined) {
  return useQuery({ queryKey: qk.bill(rid, billId ?? 'none'), enabled: !!billId, staleTime: 15_000, queryFn: () => rpc<BillDetail>('get_bill_detail', { p_bill_id: billId }) });
}

export function useKitchenBoard(rid: string) {
  return useQuery({
    queryKey: qk.kitchen(rid),
    refetchInterval: 20_000,      // safety net (§7.1.4): correctness never depends on realtime delivery
    queryFn: () => rpc<{ server_now: string; late_minutes: number; orders: Order[] }>('get_kitchen_board', { p_restaurant_id: rid }),
  });
}

export function useActiveOrders(rid: string) {
  return useQuery({
    queryKey: qk.orders(rid),
    refetchInterval: 20_000,
    queryFn: () => rpc<{ server_now: string; orders: Order[] }>('get_active_orders', { p_restaurant_id: rid }),
  });
}

/** Menu for ordering/owner screens. `includeArchived` only for the owner's archive view. */
export function useMenu(rid: string, includeArchived = false) {
  return useQuery({
    queryKey: [...qk.menu(rid), includeArchived],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      let cq = supabase.from('menu_categories').select('id, restaurant_id, name_bn, name_en, sort_order, is_visible, archived_at').eq('restaurant_id', rid);
      let iq = supabase.from('menu_items').select('id, restaurant_id, category_id, name_bn, name_en, description_bn, description_en, price, image_path, image_thumb_path, is_available, sort_order, archived_at').eq('restaurant_id', rid);
      if (!includeArchived) {
        cq = cq.is('archived_at', null);
        iq = iq.is('archived_at', null);
      }
      const [c, i] = await Promise.all([cq.order('sort_order').order('created_at'), iq.order('sort_order').order('created_at')]);
      return { categories: unwrap(c) as MenuCategory[], items: unwrap(i) as MenuItem[] };
    },
  });
}

export function useSettings(rid: string) {
  return useQuery({
    queryKey: qk.settings(rid),
    staleTime: 60_000,
    queryFn: async () => unwrap(await supabase.from('restaurant_settings').select('*').eq('restaurant_id', rid).single()) as Settings,
  });
}

export function useRestaurantRow(rid: string) {
  return useQuery({
    queryKey: ['r', rid, 'restaurant'],
    staleTime: 5 * 60_000,
    queryFn: async () => unwrap(await supabase.from('restaurants').select('id, name, address, contact_phone, menu_code, status, timezone').eq('id', rid).single()) as {
      id: string; name: string; address: string; contact_phone: string; menu_code: string; status: string; timezone: string;
    },
  });
}

export function useManageTables(rid: string) {
  return useQuery({
    queryKey: qk.manageTables(rid),
    queryFn: async () => unwrap(await supabase.from('restaurant_tables').select('id, restaurant_id, label, sort_order, is_active').eq('restaurant_id', rid).order('sort_order').order('created_at')) as RestaurantTable[],
  });
}

export type NotificationRow = { id: string; type: string; order_id: string | null; bill_id: string | null; payload: Record<string, any>; created_at: string; read_at: string | null; resolved_at: string | null };
export function useNotifications(rid: string, uid: string | undefined, types?: string[]) {
  return useQuery({
    queryKey: [...qk.notifications(rid), types?.join(',') ?? 'all'],
    enabled: !!uid,
    refetchInterval: 30_000,
    queryFn: async () => {
      let q = supabase.from('notifications').select('id, type, order_id, bill_id, payload, created_at, read_at, resolved_at')
        .eq('restaurant_id', rid).eq('recipient_id', uid!).is('resolved_at', null).is('read_at', null).order('created_at', { ascending: false }).limit(50);
      if (types) q = q.in('type', types);
      return unwrap(await q) as NotificationRow[];
    },
  });
}

export async function markNotificationsRead(ids: string[]) {
  if (!ids.length) return;
  await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
}

export function useDirectory(rid: string) {
  return useQuery({
    queryKey: qk.directory(rid),
    staleTime: 10 * 60_000,
    queryFn: () => rpc<Array<{ user_id: string; full_name: string; avatar_path: string | null; role: string; status: string }>>('get_member_directory', { p_restaurant_id: rid }),
  });
}

export function useSalesSummary(rid: string, from: string | null, to: string | null, opts?: { refetchInterval?: number }) {
  return useQuery({
    queryKey: qk.dashboard(rid, from, to),
    staleTime: 15_000,
    refetchInterval: opts?.refetchInterval,
    queryFn: () => rpc<SalesSummary>('report_sales_summary', { p_restaurant_id: rid, p_from: from, p_to: to }),
  });
}

/** RPC mutation with safe network retries (same idempotency key travels in the variables). */
export function useRpc<TVars extends Record<string, unknown>, TResult = any>(fn: string, opts?: {
  invalidate?: (vars: TVars, result: TResult) => QueryKey[];
  retryNetwork?: boolean;
}) {
  const qc = useQueryClient();
  return useMutation<TResult, AppError, TVars>({
    mutationFn: (vars) => rpc<TResult>(fn, vars),
    retry: (count, e) => (opts?.retryNetwork ?? true) && isNetworkError(e) && count < 2,
    retryDelay: (n) => 800 * (n + 1),
    onSuccess: (result, vars) => {
      for (const key of opts?.invalidate?.(vars, result) ?? []) void qc.invalidateQueries({ queryKey: key });
    },
  });
}
