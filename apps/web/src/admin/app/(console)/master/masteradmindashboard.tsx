'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi } from '../../../lib/api';
import { useToast } from '../../../../components/ToastProvider';
import type { AdminDashboardData } from '../dashboard/admindashboard';
import { MasterOpsHero } from './components/MasterOpsHero';
import { MasterOpsKpiGrid } from './components/MasterOpsKpiGrid';
import { TreasuryOpsSection } from './components/TreasuryOpsSection';
import { SovereignControlSection, type BreakerKey } from './components/SovereignControlSection';
import styles from './master.module.css';

export interface MasterOverviewResponse {
  reconciliation: {
    isReconciled: boolean;
    walletCount: number;
    sumAvailable: string;
    sumLocked: string;
    sumInvested: string;
    totalWalletEquity: string;
    totalLedgerCredits: string;
    totalLedgerDebits: string;
    netLedgerBalance: string;
    discrepancy: string;
    checkedAt: string;
  };
  vaultTelemetry: {
    mode: string;
    walletAddress: string;
    usdtBalance: string | null;
    bnbBalance: string | null;
    rpcHealthy: boolean;
  };
  runtime: {
    blockchainMode: string;
    chainId: number;
    usdtContractAddress: string;
    receivingWalletAddress: string;
    requiredConfirmations: number;
    depositsEnabled: boolean;
    withdrawalsEnabled: boolean;
    maintenanceMode: boolean;
  };
  roleBreakdown: Array<{ role: string; _count: { _all: number } }>;
  activeSessions: number;
  recentAudits: Array<{
    id: string;
    action: string;
    targetType: string;
    targetId: string;
    ipAddress: string | null;
    createdAt: string;
    admin?: { publicUid: string; name: string; role: string } | null;
  }>;
}

export default function MasterAdminPage() {
  const queryClient = useQueryClient();
  const toast = useToast() as {
    success: (title: string, desc?: string) => void;
    error: (title: string, desc?: string) => void;
  };
  const [togglingKey, setTogglingKey] = React.useState<BreakerKey | null>(null);

  const {
    data: masterData,
    isLoading: masterLoading,
    isFetching: masterFetching,
    refetch: refetchMaster,
  } = useQuery({
    queryKey: ['master-overview'],
    queryFn: () => adminApi<MasterOverviewResponse>('/admin/master/overview'),
  });

  const {
    data: opsData,
    isLoading: opsLoading,
    isFetching: opsFetching,
    refetch: refetchOps,
  } = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: () => adminApi<AdminDashboardData>('/admin/dashboard'),
  });

  const handleRefreshAll = React.useCallback(() => {
    void refetchMaster();
    void refetchOps();
  }, [refetchMaster, refetchOps]);

  const handleToggleBreaker = async (key: BreakerKey, enabled: boolean) => {
    setTogglingKey(key);
    try {
      await adminApi('/admin/master/circuit-breaker', {
        method: 'POST',
        body: JSON.stringify({ key, enabled }),
      });
      await queryClient.invalidateQueries({ queryKey: ['master-overview'] });
      toast.success(
        'Circuit Breaker Updated',
        `${key} set to ${enabled ? 'ENABLED' : 'DISABLED'}.`,
      );
    } catch (err) {
      toast.error(
        'Circuit Breaker Failed',
        err instanceof Error ? err.message : 'Unable to update circuit breaker.',
      );
    } finally {
      setTogglingKey(null);
    }
  };

  if (masterLoading || opsLoading || !masterData) {
    return (
      <div className={styles.loadingWrap}>
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
        <p className="text-xs font-medium">
          Synchronizing Master Ops Command Telemetry &amp; Solvency Proof...
        </p>
      </div>
    );
  }

  const rec = masterData.reconciliation;
  const totalDeposited = Number(opsData?.totalDeposited ?? 0);
  const totalWithdrawn = Number(opsData?.totalWithdrawn ?? 0);
  const totalInterestCredited = Number(opsData?.totalInterestCredited ?? 0);
  const netRetainedFlow = Math.max(0, totalDeposited - totalWithdrawn);
  const pendingDeposits = opsData?.pendingDeposits ?? 0;
  const approvedDeposits = opsData?.approvedDeposits ?? 0;
  const pendingWithdrawals = opsData?.pendingWithdrawals ?? 0;
  const overdueReviews = opsData?.overdueReviews ?? 0;
  const totalUsers = opsData?.totalUsers ?? 0;

  return (
    <div className={styles.pageContainer}>
      <MasterOpsHero
        isReconciled={rec.isReconciled}
        discrepancy={rec.discrepancy}
        totalWalletEquity={rec.totalWalletEquity}
        netRetainedFlow={netRetainedFlow}
        checkedAt={rec.checkedAt}
        pendingDeposits={pendingDeposits}
        pendingWithdrawals={pendingWithdrawals}
        overdueReviews={overdueReviews}
        isFetching={masterFetching || opsFetching}
        onRefresh={handleRefreshAll}
      />

      <MasterOpsKpiGrid
        totalWalletEquity={rec.totalWalletEquity}
        netLedgerBalance={rec.netLedgerBalance}
        walletCount={rec.walletCount}
        activeSessions={masterData.activeSessions}
        totalDeposited={totalDeposited}
        totalWithdrawn={totalWithdrawn}
        totalInterestCredited={totalInterestCredited}
        totalUsers={totalUsers}
        pendingDeposits={pendingDeposits}
        pendingWithdrawals={pendingWithdrawals}
        overdueReviews={overdueReviews}
      />

      <TreasuryOpsSection
        totalDeposited={totalDeposited}
        totalInterestCredited={totalInterestCredited}
        totalWithdrawn={totalWithdrawn}
        pendingDeposits={pendingDeposits}
        approvedDeposits={approvedDeposits}
        pendingWithdrawals={pendingWithdrawals}
        overdueReviews={overdueReviews}
        recentDeposits={opsData?.recentDeposits ?? []}
        recentWithdrawals={opsData?.recentWithdrawals ?? []}
      />

      <SovereignControlSection
        reconciliation={rec}
        vaultTelemetry={masterData.vaultTelemetry}
        runtime={masterData.runtime}
        roleBreakdown={masterData.roleBreakdown}
        recentAudits={masterData.recentAudits}
        togglingKey={togglingKey}
        onToggleBreaker={handleToggleBreaker}
      />
    </div>
  );
}
