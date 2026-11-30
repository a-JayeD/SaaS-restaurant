// Route tree (SCREEN_MAP.md). Each experience is lazy-loaded; task-flow screens hide the bottom nav (handle.hideNav).
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { createBrowserRouter, Navigate, Outlet, type RouteObject } from 'react-router';
import { RequireAuth, RequireWorkspace, RootRedirect, FullScreenSpinner } from './guards';
import { ToastHost } from '@/components/toast';

function page<T>(loader: () => Promise<T>, name: keyof T): LazyExoticComponent<ComponentType<any>> {
  return lazy(() => loader().then((m) => ({ default: m[name] as unknown as ComponentType<any> })));
}
const S = (C: LazyExoticComponent<ComponentType<any>>) => (
  <Suspense fallback={<FullScreenSpinner />}><C /></Suspense>
);

const auth = () => import('@/experiences/auth/AuthPages');
const more = () => import('@/experiences/shared/MorePage');
const admin = () => import('@/experiences/admin/AdminPages');
const adminRestaurant = () => import('@/experiences/admin/RestaurantPages');
const ownerHome = () => import('@/experiences/owner/OwnerHome');
const ownerSales = () => import('@/experiences/owner/SalesPages');
const ownerBills = () => import('@/experiences/owner/BillPages');
const ownerTables = () => import('@/experiences/owner/TablePages');
const ownerMenu = () => import('@/experiences/owner/MenuPages');
const ownerStaff = () => import('@/experiences/owner/StaffPages');
const ownerSettings = () => import('@/experiences/owner/SettingsPages');
const waiterTables = () => import('@/experiences/waiter/TablesPages');
const waiterOrder = () => import('@/experiences/waiter/OrderPages');
const waiterBill = () => import('@/experiences/waiter/BillFlowPages');
const kitchen = () => import('@/experiences/kitchen/KitchenBoard');
const layouts = () => import('./layouts');
const NotFound = page(() => import('@/experiences/shared/NotFound'), 'NotFound');
const AdminLayout = page(layouts, 'AdminLayout');
const OwnerLayout = page(layouts, 'OwnerLayout');
const WaiterLayout = page(layouts, 'WaiterLayout');
const KitchenLayout = page(layouts, 'KitchenLayout');

const hide = { hideNav: true };

function Root() {
  return (
    <>
      <Outlet />
      <ToastHost />
    </>
  );
}

const routes: RouteObject[] = [
  {
    element: <Root />,
    children: [
      { path: '/', element: <RootRedirect /> },
      { path: '/login', element: S(page(auth, 'LoginPage')) },
      { path: '/workspace', element: <RequireAuth>{S(page(auth, 'WorkspacePage'))}</RequireAuth> },
      { path: '/change-password', element: <RequireAuth>{S(page(auth, 'ChangePasswordPage'))}</RequireAuth> },
      { path: '/blocked', element: <RequireAuth>{S(page(auth, 'BlockedPage'))}</RequireAuth> },

      {
        path: '/admin',
        element: <RequireWorkspace kind="admin">{S(AdminLayout)}</RequireWorkspace>,
        children: [
          { index: true, element: S(page(admin, 'AdminDashboard')) },
          { path: 'restaurants', element: S(page(admin, 'RestaurantsList')) },
          { path: 'restaurants/new', element: S(page(adminRestaurant, 'RestaurantCreate')), handle: hide },
          { path: 'restaurants/:id', element: S(page(adminRestaurant, 'RestaurantDetail')) },
          { path: 'fees', element: S(page(admin, 'FeesPage')) },
          { path: 'settings', element: S(page(admin, 'AdminSettings')) },
          { path: 'more', element: S(page(more, 'MorePage')) },
        ],
      },

      {
        path: '/owner',
        element: <RequireWorkspace kind="restaurant" roles={['owner']}>{S(OwnerLayout)}</RequireWorkspace>,
        children: [
          { index: true, element: S(page(ownerHome, 'OwnerHome')) },
          { path: 'sales', element: S(page(ownerSales, 'SalesPage')) },
          { path: 'sales/collector/:userId', element: S(page(ownerSales, 'CollectorDetail')) },
          { path: 'sales/creator/:userId', element: S(page(ownerSales, 'CreatorDetail')) },
          { path: 'bills/open', element: S(page(ownerBills, 'OpenBillsPage')) },
          { path: 'bills/:billId', element: S(page(ownerBills, 'OwnerBillDetail')) },
          { path: 'bills/:billId/pay', element: S(page(ownerBills, 'OwnerSettlePage')), handle: hide },
          { path: 'receipts/:billId', element: S(page(ownerBills, 'OwnerReceiptPage')), handle: hide },
          { path: 'dues', element: S(page(ownerBills, 'DuesPage')) },
          { path: 'dues/:dueId', element: S(page(ownerBills, 'DueDetailPage')) },
          { path: 'direct-sale/new', element: S(page(ownerBills, 'DirectSalePage')), handle: hide },
          { path: 'corrections', element: S(page(ownerSales, 'CorrectionsPage')) },
          { path: 'tables', element: S(page(ownerTables, 'OwnerTables')) },
          { path: 'tables/manage', element: S(page(ownerTables, 'ManageTables')) },
          { path: 'tables/:tableId', element: S(page(ownerTables, 'OwnerSession')) },
          { path: 'menu', element: S(page(ownerMenu, 'MenuPage')) },
          { path: 'menu/categories/:id', element: S(page(ownerMenu, 'CategoryPage')) },
          { path: 'menu/items/new', element: S(page(ownerMenu, 'ItemFormPage')), handle: hide },
          { path: 'menu/items/:itemId', element: S(page(ownerMenu, 'ItemFormPage')), handle: hide },
          { path: 'menu/archived', element: S(page(ownerMenu, 'ArchivedPage')) },
          { path: 'menu/templates', element: S(page(ownerMenu, 'TemplatesPage')) },
          { path: 'menu/templates/:key', element: S(page(ownerMenu, 'TemplatePreviewPage')), handle: hide },
          { path: 'qr', element: S(page(ownerMenu, 'QrPage')) },
          { path: 'staff', element: S(page(ownerStaff, 'StaffList')) },
          { path: 'staff/new', element: S(page(ownerStaff, 'StaffNew')), handle: hide },
          { path: 'staff/:membershipId', element: S(page(ownerStaff, 'StaffDetail')) },
          { path: 'settings', element: S(page(ownerSettings, 'SettingsPage')) },
          { path: 'settings/pin', element: S(page(ownerSettings, 'PinPage')) },
          { path: 'settings/presets', element: S(page(ownerSettings, 'PresetsPage')) },
          { path: 'settings/branding', element: S(page(ownerSettings, 'BrandingPage')) },
          { path: 'more', element: S(page(more, 'MorePage')) },
        ],
      },

      {
        path: '/waiter',
        element: <RequireWorkspace kind="restaurant" roles={['waiter']}>{S(WaiterLayout)}</RequireWorkspace>,
        children: [
          { index: true, element: S(page(waiterTables, 'WaiterTables')) },
          { path: 'tables/:tableId', element: S(page(waiterTables, 'SessionScreen')) },
          { path: 'tables/:tableId/order', element: S(page(waiterOrder, 'MenuPicker')), handle: hide },
          { path: 'tables/:tableId/order/review', element: S(page(waiterOrder, 'OrderReview')), handle: hide },
          { path: 'tables/:tableId/order/sent', element: S(page(waiterOrder, 'OrderSent')), handle: hide },
          { path: 'orders/:orderId/adjust', element: S(page(waiterOrder, 'AdjustOrder')), handle: hide },
          { path: 'tables/:tableId/bill', element: S(page(waiterBill, 'MakeBill')), handle: hide },
          { path: 'bills/:billId', element: S(page(waiterBill, 'WaiterBill')), handle: hide },
          { path: 'bills/:billId/pay', element: S(page(waiterBill, 'WaiterPay')), handle: hide },
          { path: 'bills/:billId/receipt', element: S(page(waiterBill, 'WaiterReceipt')), handle: hide },
          { path: 'ready', element: S(page(waiterTables, 'ReadyScreen')) },
          { path: 'orders', element: S(page(waiterTables, 'ActiveOrders')) },
          { path: 'more', element: S(page(more, 'MorePage')) },
        ],
      },

      {
        path: '/kitchen',
        element: <RequireWorkspace kind="restaurant" roles={['chef']}>{S(KitchenLayout)}</RequireWorkspace>,
        children: [{ index: true, element: S(page(kitchen, 'KitchenBoard')) }],
      },

      { path: '/m/*', element: <Navigate to="/" replace /> },
      { path: '*', element: S(NotFound) },
    ],
  },
];

export const router = createBrowserRouter(routes);
