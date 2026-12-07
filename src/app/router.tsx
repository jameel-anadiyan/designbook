import { createBrowserRouter } from 'react-router';
import { AppShell } from './AppShell';
import { HomeRedirect, PublicOnly, RequireAuth, RequireRole } from './guards';
import { ComingSoon, NotFound } from './placeholders';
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

              // Phase 3–5
              { path: '/designs', lazy: allDesigns },
              { path: '/designs/:id', lazy: designDetail },
              { path: '/my-designs', lazy: myDesigns },
              { path: '/create-pdf', lazy: createPdf },
              { path: '/upload', lazy: upload },
              { path: '/notifications', element: <ComingSoon phase={9} title="Notifications" description="Requests, decisions, dispatches, image corrections and holds expiring — live." /> },
              { path: '/reports', lazy: reports },

              {
                element: <RequireRole roles={['shop_user']} />,
                children: [
                  { path: '/requests', element: <ComingSoon phase={6} title="Requests" description="Incoming and outgoing transfer requests with their live status." /> },
                ],
              },
              {
                element: <RequireRole roles={[...STAFF]} />,
                children: [
                  { path: '/dashboard', lazy: dashboard },
                  { path: '/transfers', element: <ComingSoon phase={6} title="Transfers inbox" description="Sent to HO · At HO · In transit — receive, forward to requester or return to origin." /> },
                  { path: '/image-corrections', element: <ComingSoon phase={7} title="Image corrections" description="Open and resolved correction requests, plus every design with image-not-clear votes." /> },
                  { path: '/admin/categories', lazy: categories },
                ],
              },
              {
                element: <RequireRole roles={['super_admin']} />,
                children: [
                  { path: '/admin/users', lazy: users },
                  { path: '/admin/outlets', lazy: outlets },
                  { path: '/admin/settings', element: <ComingSoon phase={7} title="Settings" description="Age-band thresholds and other business settings." /> },
                  { path: '/admin/audit', element: <ComingSoon phase={8} title="Audit log" description="Every status change across all outlets, from design_events." /> },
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
