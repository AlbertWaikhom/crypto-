'use client';

import * as React from 'react';
import { CheckCircle2, Clock, Layers, ShieldCheck, XCircle } from 'lucide-react';
import { cn, CountUp, formatUsdt } from '@navrix/ui';
import type { WithdrawalsSummaryResponse } from '../types';
import styles from '../withdrawals.module.css';

interface WithdrawalSummaryCardsProps {
  summary?: WithdrawalsSummaryResponse;
  isLoading: boolean;
  activeStatus: string;
  onSelectStatus: (status: string) => void;
}

export function WithdrawalSummaryCards({
  summary,
  isLoading,
  activeStatus,
  onSelectStatus,
}: WithdrawalSummaryCardsProps) {
  const cards = [
    {
      key: 'PENDING_REVIEW',
      label: 'Pending Requests',
      count: summary?.pendingCount ?? 0,
      amount: summary?.pendingAmountUsdt ?? '0',
      icon: Clock,
      iconBg: 'rgba(245, 158, 11, 0.14)',
      iconColor: '#fbbf24',
      subLabel: 'awaiting review',
    },
    {
      key: 'APPROVED',
      label: 'Approved Requests',
      count: (summary?.approvedCount ?? 0) + (summary?.processingCount ?? 0),
      amount: String(
        Number(summary?.approvedAmountUsdt ?? 0) + Number(summary?.processingAmountUsdt ?? 0),
      ),
      icon: ShieldCheck,
      iconBg: 'rgba(56, 189, 248, 0.14)',
      iconColor: '#38bdf8',
      subLabel: 'ready for payment',
    },
    {
      key: 'COMPLETED',
      label: 'Completed Payments',
      count: summary?.paidCount ?? 0,
      amount: summary?.paidAmountUsdt ?? '0',
      icon: CheckCircle2,
      iconBg: 'rgba(16, 185, 129, 0.14)',
      iconColor: '#34d399',
      subLabel: 'paid volume',
    },
    {
      key: 'REJECTED',
      label: 'Rejected Requests',
      count: summary?.rejectedCount ?? 0,
      amount: summary?.rejectedAmountUsdt ?? '0',
      icon: XCircle,
      iconBg: 'rgba(244, 63, 94, 0.14)',
      iconColor: '#fb7185',
      subLabel: 'funds unlocked',
    },
    {
      key: '',
      label: 'Total Withdrawals',
      count: summary?.totalCount ?? 0,
      amount: summary?.totalNetAmountUsdt ?? '0',
      icon: Layers,
      iconBg: 'rgba(245, 184, 46, 0.14)',
      iconColor: '#f5b82e',
      subLabel: 'net volume',
    },
  ];

  return (
    <section className={styles.summaryGrid} aria-label="Withdrawal Summary Metrics">
      {cards.map((card) => {
        const Icon = card.icon;
        const isActive = activeStatus === card.key;
        return (
          <button
            key={card.key || 'ALL'}
            type="button"
            onClick={() => onSelectStatus(card.key && isActive ? '' : card.key)}
            aria-pressed={isActive}
            className={cn(styles.summaryCard, isActive && styles.summaryCardActive)}
          >
            <div className={styles.summaryCardTop}>
              <span className={styles.summaryLabel}>{card.label}</span>
              <span
                className={styles.summaryIconWrap}
                style={{ backgroundColor: card.iconBg, color: card.iconColor }}
              >
                <Icon className="h-4 w-4" />
              </span>
            </div>

            <div className={styles.summaryValue}>
              {isLoading ? (
                <span className="inline-block h-6 w-12 animate-pulse rounded bg-white/10" />
              ) : (
                <CountUp value={card.count} decimals={0} />
              )}
            </div>

            <div className={styles.summaryMeta}>
              {isLoading ? (
                <span className="inline-block h-3 w-20 animate-pulse rounded bg-white/10" />
              ) : (
                `${formatUsdt(card.amount)} USDT · ${card.subLabel}`
              )}
            </div>
          </button>
        );
      })}
    </section>
  );
}
