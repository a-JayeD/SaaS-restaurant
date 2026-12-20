// Lazy-loaded screens and their chunk loaders, one chunk per experience.
import { lazy, useState, type ComponentType } from 'react';

export const auth = () => import('@/experiences/auth/AuthPages');
export const account = () => import('@/experiences/shared/AccountPage');
export const admin = () => import('@/experiences/admin/AdminPages');
export const adminRestaurant = () => import('@/experiences/admin/RestaurantPages');
export const ownerHome = () => import('@/experiences/owner/OwnerHome');
export const ownerSales = () => import('@/experiences/owner/SalesPages');
export const ownerBills = () => import('@/experiences/owner/BillPages');
export const ownerTables = () => import('@/experiences/owner/TablePages');
export const ownerMenu = () => import('@/experiences/owner/MenuPages');
export const ownerLibrary = () => import('@/experiences/owner/LibraryPage');
export const ownerStaff = () => import('@/experiences/owner/StaffPages');
export const ownerSettings = () => import('@/experiences/owner/SettingsPages');
export const waiterTables = () => import('@/experiences/waiter/TablesPages');
export const waiterOrder = () => import('@/experiences/waiter/OrderPages');
export const waiterBill = () => import('@/experiences/waiter/BillFlowPages');
export const kitchen = () => import('@/experiences/kitchen/KitchenBoard');
export const layouts = () => import('./layouts');

/** Screens are code-split per experience. Once a chunk is loaded (see preload) it renders synchronously, so moving
 *  between screens never flashes a spinner in the middle of a page transition. */
export function page<T>(loader: () => Promise<T>, name: keyof T): ComponentType<any> {
  let Loaded: ComponentType<any> | null = null;
  const load = () => loader().then((m) => {
    Loaded = m[name] as unknown as ComponentType<any>;
    return { default: Loaded };
  });
  const Lazy = lazy(load);
  loads.push([loader, load]);
  return function Screen(props: object) {
    const [C] = useState(() => Loaded ?? Lazy);
    return <C {...props} />;
  };
}
const loads: Array<[unknown, () => Promise<unknown>]> = [];

/** Fetch the screens a role will use, when the phone is idle. */
export function preloadScreens(kind: 'admin' | 'owner' | 'waiter') {
  const want: unknown[] = { admin: [admin, adminRestaurant, account], owner: [ownerHome, ownerSales, ownerBills, ownerTables, ownerMenu, ownerLibrary, ownerStaff, ownerSettings], waiter: [waiterTables, waiterOrder, waiterBill, account] }[kind];
  const run = () => loads.filter(([l]) => want.includes(l)).forEach(([, load]) => void load().catch(() => {}));
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 1200);
}
