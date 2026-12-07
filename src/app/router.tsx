import { createBrowserRouter } from 'react-router';
import { AppShell } from './AppShell';
import { HomeRedirect, PublicOnly, RequireAuth, RequireRole } from './guards';
import { NotFound } from './placeholders';
import { LoginPage } from '@/features/auth/LoginPage';
import { ChangePasscodePage } from '@/features/auth/ChangePasscodePage';
import { RouteError } from './RouteError';

// Lazy route modules: shop users never download admin screens.
const profile = async () => ({ Component: (await import('@/features/profile/ProfilePage')).ProfilePage });
const users = async () => ({ Component: (await import('@/features/users/UsersPage')).UsersPage });
const outlets = async () => ({ Component: (await import('@/features/admin/OutletsPage')).OutletsPage });
const categories = async () => ({ Component: (await import('@/features/admin/CategoriesPage')).CategoriesPage });
const dashboard = async () => ({ Component: (await import('@/features/dashboard/DashboardPage')).DashboardPage });
const upload = async () => ({ Component: (await import('@/features/designs/UploadPage')).UploadPage });
const allDesigns = async () => ({ Component: (await import('@/features/designs/AllDesignsPage')).AllDesignsPage });
const myDesigns = async () => ({ Component: (await import('@/features/designs/MyDesignsPage')).MyDesignsPage });
const designDetail = async () => ({ Component: (await import('@/features/designs/DesignDetailPage')).DesignDetailPage });
const deletedDesigns = async () => ({ Component: (await import('@/features/admin/DeletedDesignsPage')).DeletedDesignsPage });
const createPdf = async () => ({ Component: (await import('@/features/pdf/CreatePdfPage')).CreatePdfPage });
const reports = async () => ({ Component: (await import('@/features/reports/ReportsPage')).ReportsPage });
const requests = async () => ({ Component: (await import('@/features/transfers/RequestsPage')).RequestsPage });
const transfers = async () => ({ Component: (await import('@/features/transfers/TransfersPage')).TransfersPage });
const imageCorrections = async () => ({
  Component: (await import('@/features/corrections/ImageCorrectionsPage')).ImageCorrectionsPage,
});
const notifications = async () => ({
  Component: (await import('@/features/notifications/NotificationsPage')).NotificationsPage,
});
const settings = async () => ({ Component: (await import('@/features/admin/SettingsPage')).SettingsPage });
const auditLog = async () => ({ Component: (await import('@/features/admin/AuditLogPage')).AuditLogPage });

const STAFF = ['super_admin', 'head_office'] as const;

export const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    children: [
      {
        element: <PublicOnly />,
        children: [{ path: '/login', element: <LoginPage /> }],
      },
      {
        element: <RequireAuth />,
        children: [
          { path: '/change-passcode', element: <ChangePasscodePage /> },
          {
            element: <AppShell />,
            children: [
              { index: true, element: <HomeRedirect /> },
              { path: '/profile', lazy: profile },

              // Core catalogue & shared modules (all signed-in roles)
              { path: '/designs', lazy: allDesigns },
              { path: '/designs/:id', lazy: designDetail },
              { path: '/my-designs', lazy: myDesigns },
              { path: '/create-pdf', lazy: createPdf },
              { path: '/upload', lazy: upload },
              { path: '/notifications', lazy: notifications },
              { path: '/reports', lazy: reports },

              // Shop user transfers
              {
                element: <RequireRole roles={['shop_user']} />,
                children: [{ path: '/requests', lazy: requests }],
              },

              // Head Office & Super Admin operations
              {
                element: <RequireRole roles={[...STAFF]} />,
                children: [
                  { path: '/dashboard', lazy: dashboard },
                  { path: '/transfers', lazy: transfers },
                  { path: '/image-corrections', lazy: imageCorrections },
                  { path: '/admin/categories', lazy: categories },
                ],
              },

              // Super Admin management
              {
                element: <RequireRole roles={['super_admin']} />,
                children: [
                  { path: '/admin/users', lazy: users },
                  { path: '/admin/outlets', lazy: outlets },
                  { path: '/admin/settings', lazy: settings },
                  { path: '/admin/audit', lazy: auditLog },
                  { path: '/admin/deleted', lazy: deletedDesigns },
                ],
              },
              { path: '*', element: <NotFound /> },
            ],
          },
        ],
      },
    ],
  },
]);
