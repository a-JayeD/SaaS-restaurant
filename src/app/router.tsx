// Route tree (SCREEN_MAP.md). Each experience is lazy-loaded; task-flow screens hide the bottom nav (handle.hideNav).
import { Suspense, type ComponentType } from 'react';
import { createBrowserRouter, Navigate, Outlet, type RouteObject } from 'react-router';
import { RequireAuth, RequireWorkspace, RootRedirect, FullScreenSpinner } from './guards';
import { ToastHost } from '@/components/toast';
import {
  account, admin, adminRestaurant, auth, kitchen, layouts, ownerBills, ownerHome, ownerLibrary, ownerMenu, ownerSales, ownerSettings, ownerStaff, ownerTables, page,
  waiterBill, waiterOrder, waiterTables,
} from './screens';

const S = (C: ComponentType<any>) => (
  <Suspense fallback={<FullScreenSpinner />}><C /></Suspense>
);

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
          { path: 'more', element: <Navigate to="/admin/settings" replace /> },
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
          { path: 'dues/:dueId', element: S(page(ownerBills, 'DueDetailPage')), handle: hide },
          { path: 'corrections', element: S(page(ownerSales, 'CorrectionsPage')) },
          { path: 'tables', element: S(page(ownerTables, 'OwnerTables')) },
          { path: 'tables/manage', element: S(page(ownerTables, 'ManageTables')) },
          { path: 'tables/:tableId', element: S(page(ownerTables, 'OwnerSession')) },
          { path: 'menu', element: S(page(ownerMenu, 'MenuPage')) },
          { path: 'menu/library', element: S(page(ownerLibrary, 'LibraryPage')), handle: hide },
          { path: 'menu/categories/:id', element: S(page(ownerMenu, 'CategoryPage')), handle: hide },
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
          { path: 'settings/presets', element: S(page(ownerSettings, 'PresetsPage')), handle: hide },
          { path: 'settings/branding', element: S(page(ownerSettings, 'BrandingPage')), handle: hide },
          { path: 'more', element: <Navigate to="/owner/settings" replace /> },
        ],
      },

      {
        path: '/waiter',
        element: <RequireWorkspace kind="restaurant" roles={['waiter']}>{S(WaiterLayout)}</RequireWorkspace>,
        children: [
          { index: true, element: S(page(waiterTables, 'WaiterTables')) },
          { path: 'tables/:tableId', element: S(page(waiterTables, 'SessionScreen')), handle: hide },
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
          { path: 'settings', element: S(page(account, 'AccountPage')) },
          { path: 'more', element: <Navigate to="/waiter/settings" replace /> },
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
