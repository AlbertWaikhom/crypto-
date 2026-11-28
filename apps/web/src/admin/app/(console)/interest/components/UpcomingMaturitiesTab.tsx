'use client';

import * as React from 'react';
import { CalendarCheck2, Search, Unlock } from 'lucide-react';
import { Button, EmptyState, StatusBadge, formatUsdt } from '@navrix/ui';
import { PaginationBar, PdfExportButton } from '../../../../../components/TableControls';
import type { UpcomingMaturityRow } from '../types';
import styles from '../interest.module.css';

interface UpcomingMaturitiesTabProps {
  items: UpcomingMaturityRow[];
  totalRecords: number;
  page: number;
  totalPages: number;
  limit: number;
  loading: boolean;
  windowFilter: string;
  statusFilter: string;
  searchQuery: string;
  releasingUid: string | null;
  onWindowChange: (w: string) => void;
  onStatusChange: (s: string) => void;
  onSearchChange: (q: string) => void;
  onPageChange: (p: number) => void;
  onLimitChange: (l: number) => void;
  onReleasePrincipal: (uid: string) => void;
  onOpenSchedule: (uid: string) => void;
}

export function UpcomingMaturitiesTab({
  items,
  totalRecords,
  page,
  totalPages,
  limit,
  loading,
  windowFilter,
  statusFilter,
  searchQuery,
  releasingUid,
  onWindowChange,
  onStatusChange,
  onSearchChange,
  onPageChange,
  onLimitChange,
  onReleasePrincipal,
  onOpenSchedule,
}: UpcomingMaturitiesTabProps) {
  const quickModes = [
    { id: 'all-upcoming', label: 'All Positions', w: 'all', s: '' },
    { id: 'today', label: 'Maturing Today', w: 'today', s: '' },
    { id: '7d', label: 'Within 7 Days', w: '7d', s: '' },
    { id: '30d', label: 'Within 30 Days', w: '30d', s: '' },
    { id: 'pending', label: 'Settlement Pending', w: 'all', s: 'PENDING' },
    { id: 'completed', label: 'Completed Settlements', w: 'all', s: 'COMPLETED' },
  ];

  const activePreset =
    statusFilter === 'PENDING'
      ? 'pending'
      : statusFilter === 'COMPLETED'
        ? 'completed'
        : windowFilter === 'today'
          ? 'today'
          : windowFilter === '7d'
            ? '7d'
            : windowFilter === '30d'
              ? '30d'
              : 'all-upcoming';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={styles.planStrip}>
          {quickModes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onWindowChange(m.w);
                onStatusChange(m.s);
              }}
              className={`${styles.planPill} ${activePreset === m.id ? styles.planPillActive : ''}`}
            >
              <CalendarCheck2 className="h-3.5 w-3.5" />
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        <PdfExportButton
          endpoint="/admin/yield/maturities"
          mode="admin"
          queryParams={{
            window: windowFilter,
            status: statusFilter || undefined,
            q: searchQuery || undefined,
            page,
            limit,
          }}
          filenameBase="navrix-maturities"
          label="Download PDF"
        />
      </div>

      <div className={styles.panel}>
        <div className="mb-3">
          <div className={`${styles.innerSurface} relative flex items-center max-w-md`}>
            <Search className="pointer-events-none ml-3 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search investor name, USR-UID, INV-ID, or plan..."
              className="w-full bg-transparent px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
            />
          </div>
        </div>

        <div className={`hidden lg:block ${styles.tableWrap}`}>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className={`${styles.stickyTh} py-2.5 pr-3`}>Investor</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3`}>Investment ID &amp; Plan</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>Principal</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>
                  Settled / Rem. Yield
                </th>
                <th className={`${styles.stickyTh} py-2.5 pr-3`}>Maturity &amp; Days</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3`}>Funding</th>
                <th className={`${styles.stickyTh} py-2.5 pr-3`}>Settlement Status</th>
                <th className={`${styles.stickyTh} py-2.5 text-right`}>Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Loading maturities...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10">
                    <EmptyState
                      compact
                      title="No Maturity Records Found"
                      description="Upcoming and pending maturity settlements matching your filter appear here."
                    />
                  </td>
                </tr>
              ) : (
                items.map((m) => (
                  <tr key={m.investmentUid} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-100">{m.investorName}</div>
                      <div className="font-mono text-[11px] text-slate-400">{m.investorUid}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => onOpenSchedule(m.investmentUid)}
                        className="font-mono font-bold text-amber-300 hover:underline cursor-pointer"
                      >
                        {m.investmentUid}
                      </button>
                      <div className="text-[11px] text-slate-400">{m.planName}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-slate-100 whitespace-nowrap">
                      {formatUsdt(m.principalAmount)} USDT
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono whitespace-nowrap">
                      <div className="font-bold text-emerald-400">
                        +{formatUsdt(m.settledEarnings)} USDT
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Rem: {formatUsdt(m.remainingScheduledEarnings)} USDT
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <div className="font-mono text-slate-200">
                        {new Date(m.maturityDate).toLocaleDateString()}
                      </div>
                      <div className="text-[11px] text-sky-300">
                        {m.remainingDays === 0 ? 'Due' : `${m.remainingDays}d left`}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          m.hasSufficientFunding
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {m.hasSufficientFunding ? 'Funded' : 'Low Funding'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge status={m.settlementStatus} />
                      {m.settlementReference ? (
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                          {m.settlementReference}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      {m.settlementStatus === 'SETTLEMENT_PENDING' ? (
                        <Button
                          type="button"
                          variant="gold"
                          size="sm"
                          isLoading={releasingUid === m.investmentUid}
                          onClick={() => onReleasePrincipal(m.investmentUid)}
                        >
                          <Unlock className="h-3 w-3" />
                          Release
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenSchedule(m.investmentUid)}
                        >
                          Schedule
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="lg:hidden space-y-2.5">
          {items.length === 0 ? (
            <EmptyState
              compact
              title="No Maturity Records Found"
              description="No maturity records matched this filter."
            />
          ) : (
            items.map((m) => (
              <div key={m.investmentUid} className={`${styles.innerSurface} p-3 text-xs space-y-2`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-amber-300">{m.investmentUid}</span>
                  <StatusBadge status={m.settlementStatus} />
                </div>
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-100">
                    {m.investorName} ({m.investorUid})
                  </span>
                  <span className="font-mono font-bold">{formatUsdt(m.principalAmount)} USDT</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Maturity: {new Date(m.maturityDate).toLocaleDateString()}</span>
                  {m.settlementStatus === 'SETTLEMENT_PENDING' ? (
                    <Button
                      type="button"
                      variant="gold"
                      size="sm"
                      isLoading={releasingUid === m.investmentUid}
                      onClick={() => onReleasePrincipal(m.investmentUid)}
                    >
                      Release Principal
                    </Button>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="mt-4">
          <PaginationBar
            page={page}
            totalPages={totalPages}
            totalRecords={totalRecords}
            limit={limit}
            onPageChange={onPageChange}
            onLimitChange={onLimitChange}
            loading={loading}
            itemLabel="maturities"
          />
        </div>
      </div>
    </div>
  );
}
