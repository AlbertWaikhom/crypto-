import React from 'react';
import { Routes, Route, Navigate, useParams } from 'react-router-dom';

import { PortalShell } from './components/PortalShell';
import { AdminShell } from './admin/components/AdminShell';

// Primary fast-path Customer Dashboard & Auth
import DashboardPage from './app/(portal)/dashboard/dashboard';
import LoginPage from './app/auth/login/login';
import RegisterPage from './app/auth/register/register';

// Route-level code-split Public Pages
const HomePage = React.lazy(() => import('./app/landingpage/landingpage'));
const AboutPage = React.lazy(() => import('./app/about/about'));
const ContactPage = React.lazy(() => import('./app/contact/contact'));
const TermsConditionsPage = React.lazy(() => import('./app/terms-conditions/terms-conditions'));
const RiskDisclosurePage = React.lazy(() => import('./app/risk-disclosure/risk-disclosure'));

// Secondary Auth Pages
const ForgotPasswordPage = React.lazy(() => import('./app/auth/forgot-password/forgot-password'));
const AuthCallbackPage = React.lazy(() => import('./app/auth/callback/callback'));
const GoogleSelectAccountPage = React.lazy(
  () => import('./app/auth/google/select-account/select-account'),
);
const AccountDeletionPendingPage = React.lazy(
  () => import('./app/account-deletion-pending/AccountDeletionPendingPage'),
);

// Route-level code-split Customer Portal Pages
const InvestmentPlansPage = React.lazy(() => import('./app/(portal)/plans/plans'));
const DepositPage = React.lazy(() => import('./app/(portal)/deposit/deposit'));
const DepositDetailPage = React.lazy(() => import('./app/(portal)/deposit/[id]/deposit-detail'));
const WithdrawPage = React.lazy(() => import('./app/(portal)/withdraw/withdraw'));
const InvestmentsPage = React.lazy(() => import('./app/(portal)/investments/investments'));
const InvestmentDetailPage = React.lazy(
  () => import('./app/(portal)/investments/[id]/investment-detail'),
);
const InterestHistoryPage = React.lazy(
  () => import('./app/(portal)/interest-history/interest-history'),
);
const TransactionsPage = React.lazy(() => import('./app/(portal)/transactions/transactions'));
const AccountStatementsPage = React.lazy(() => import('./app/(portal)/statements/statements'));
const MarketOverviewPage = React.lazy(() => import('./app/(portal)/markets/markets'));
const NotificationsPage = React.lazy(() => import('./app/(portal)/notifications/notifications'));
const ProfilePage = React.lazy(() => import('./app/(portal)/profile/profile'));
const SecurityPage = React.lazy(() => import('./app/(portal)/security/security'));
const ReferralsPage = React.lazy(() => import('./app/(portal)/referrals/referrals'));

// Route-level code-split Admin Console Pages
const MasterAdminDashboardPage = React.lazy(
  () => import('./admin/app/(console)/master/masteradmindashboard'),
);
const AdminDashboardPage = React.lazy(
  () => import('./admin/app/(console)/dashboard/admindashboard'),
);
const AdminDepositsPage = React.lazy(() => import('./admin/app/(console)/deposits/admindeposits'));
const AdminDepositReviewPage = React.lazy(
  () => import('./admin/app/(console)/deposits/[id]/admindepositreview'),
);
const AdminWithdrawalsPage = React.lazy(
  () => import('./admin/app/(console)/withdrawals/adminwithdrawals'),
);
const AdminUsersPage = React.lazy(() => import('./admin/app/(console)/users/adminuserslist'));
const AdminReferralsPage = React.lazy(
  () => import('./admin/app/(console)/referrals/adminreferrals'),
);
const AdminInvestmentsPage = React.lazy(
  () => import('./admin/app/(console)/investments/admininvestments'),
);
const AdminLedgerPage = React.lazy(() => import('./admin/app/(console)/ledger/adminledger'));
const AuditLogsPage = React.lazy(() => import('./admin/app/(console)/audit-logs/auditlogs'));
const BlockchainTransactionsPage = React.lazy(
  () => import('./admin/app/(console)/blockchain-transactions/blockchaintransactions'),
);
const AdminSettingsPage = React.lazy(() => import('./admin/app/(console)/settings/adminsettings'));
const AdminInterestPage = React.lazy(() => import('./admin/app/(console)/interest/admininterest'));
const AdminAccountDeletionsPage = React.lazy(
  () => import('./admin/app/(console)/account-deletions/adminaccountdeletions'),
);
const AdminTerminationsPage = React.lazy(
  () => import('./admin/app/(console)/terminations/adminterminations'),
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[320px] w-full items-center justify-center p-8">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
    </div>
  );
}

function PortalLayout({ children }) {
  return (
    <PortalShell>
      <React.Suspense fallback={<RouteLoadingFallback />}>{children}</React.Suspense>
    </PortalShell>
  );
}

function AdminConsoleLayout({ children }) {
  return (
    <AdminShell>
      <React.Suspense fallback={<RouteLoadingFallback />}>{children}</React.Suspense>
    </AdminShell>
  );
}

function RefRedirect() {
  const { code } = useParams();
  return <Navigate to={`/register?ref=${code || ''}`} replace />;
}

export default function App() {
  return (
    <React.Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        {/* Public Pages */}
        <Route path="/" element={<HomePage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/terms-conditions" element={<TermsConditionsPage />} />
        <Route path="/risk-disclosure" element={<RiskDisclosurePage />} />

        {/* Unified Auth Suite */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/ref/:code" element={<RefRedirect />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/auth/login" element={<LoginPage />} />
        <Route path="/auth/register" element={<RegisterPage />} />
        <Route path="/auth/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/auth/google/callback" element={<AuthCallbackPage />} />
        <Route path="/auth/google/select-account" element={<GoogleSelectAccountPage />} />
        <Route path="/account-deletion-pending" element={<AccountDeletionPendingPage />} />

        {/* Customer Portal Pages */}
        <Route
          path="/dashboard"
          element={
            <PortalLayout>
              <DashboardPage />
            </PortalLayout>
          }
        />
        <Route
          path="/plans"
          element={
            <PortalLayout>
              <InvestmentPlansPage />
            </PortalLayout>
          }
        />
        <Route
          path="/deposit"
          element={
            <PortalLayout>
              <DepositPage />
            </PortalLayout>
          }
        />
        <Route
          path="/deposit/:id"
          element={
            <PortalLayout>
              <DepositDetailPage />
            </PortalLayout>
          }
        />
        <Route
          path="/withdraw"
          element={
            <PortalLayout>
              <WithdrawPage />
            </PortalLayout>
          }
        />
        <Route
          path="/investments"
          element={
            <PortalLayout>
              <InvestmentsPage />
            </PortalLayout>
          }
        />
        <Route
          path="/investments/:id"
          element={
            <PortalLayout>
              <InvestmentDetailPage />
            </PortalLayout>
          }
        />
        <Route
          path="/interest-history"
          element={
            <PortalLayout>
              <InterestHistoryPage />
            </PortalLayout>
          }
        />
        <Route
          path="/transactions"
          element={
            <PortalLayout>
              <TransactionsPage />
            </PortalLayout>
          }
        />
        <Route
          path="/statements"
          element={
            <PortalLayout>
              <AccountStatementsPage />
            </PortalLayout>
          }
        />
        <Route
          path="/markets"
          element={
            <PortalLayout>
              <MarketOverviewPage />
            </PortalLayout>
          }
        />
        <Route
          path="/notifications"
          element={
            <PortalLayout>
              <NotificationsPage />
            </PortalLayout>
          }
        />
        <Route
          path="/profile"
          element={
            <PortalLayout>
              <ProfilePage />
            </PortalLayout>
          }
        />
        <Route
          path="/settings"
          element={
            <PortalLayout>
              <ProfilePage />
            </PortalLayout>
          }
        />
        <Route
          path="/security"
          element={
            <PortalLayout>
              <SecurityPage />
            </PortalLayout>
          }
        />
        <Route
          path="/referrals"
          element={
            <PortalLayout>
              <ReferralsPage />
            </PortalLayout>
          }
        />

        {/* Unified Admin & Master Command Console (/admin/*) */}
        <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
        <Route path="/admin/login" element={<Navigate to="/login?portal=admin" replace />} />
        <Route
          path="/admin/master"
          element={
            <AdminConsoleLayout>
              <MasterAdminDashboardPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/dashboard"
          element={
            <AdminConsoleLayout>
              <AdminDashboardPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/deposits"
          element={
            <AdminConsoleLayout>
              <AdminDepositsPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/deposits/:id"
          element={
            <AdminConsoleLayout>
              <AdminDepositReviewPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/withdrawals"
          element={
            <AdminConsoleLayout>
              <AdminWithdrawalsPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/users"
          element={
            <AdminConsoleLayout>
              <AdminUsersPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/referrals"
          element={
            <AdminConsoleLayout>
              <AdminReferralsPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/investments"
          element={
            <AdminConsoleLayout>
              <AdminInvestmentsPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/vaults"
          element={<Navigate to="/admin/settings?tab=vaults" replace />}
        />
        <Route
          path="/admin/interest"
          element={
            <AdminConsoleLayout>
              <AdminInterestPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/ledger"
          element={
            <AdminConsoleLayout>
              <AdminLedgerPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/admin-users"
          element={<Navigate to="/admin/settings?tab=admin-assignment" replace />}
        />
        <Route
          path="/admin/audit-logs"
          element={
            <AdminConsoleLayout>
              <AuditLogsPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/blockchain-transactions"
          element={
            <AdminConsoleLayout>
              <BlockchainTransactionsPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/settings"
          element={
            <AdminConsoleLayout>
              <AdminSettingsPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/wallets"
          element={<Navigate to="/admin/settings?tab=wallets" replace />}
        />
        <Route
          path="/admin/account-deletions"
          element={
            <AdminConsoleLayout>
              <AdminAccountDeletionsPage />
            </AdminConsoleLayout>
          }
        />
        <Route
          path="/admin/terminations"
          element={
            <AdminConsoleLayout>
              <AdminTerminationsPage />
            </AdminConsoleLayout>
          }
        />

        {/* Catch-all redirect */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </React.Suspense>
  );
}
