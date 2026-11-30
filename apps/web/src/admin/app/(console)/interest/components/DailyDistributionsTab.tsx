'use client';

import * as React from 'react';
import { Eye, RotateCcw, Search, X } from 'lucide-react';
import { EmptyState, StatusBadge, formatUsdt } from '@navrix/ui';
import { PaginationBar, PdfExportButton } from '../../../../../components/TableControls';
import { formatIstDateTime, formatYieldEntryLabel, type AdminInterestRecordRow } from '../types';
import styles from '../interest.module.css';

interface DailyDistributionsTabProps {
  items: AdminInterestRecordRow[];
  totalRecords: number;
  page: number;
  totalPages: number;
  limit: number;
  loading: boolean;
  filters: {
    q: string;
    status: string;
    sort: string;
    dateFrom: string;
    dateTo: string;
  };
  pdfQueryParams: Record<string, string | number | boolean | null | undefined>;
  onFilterChange: (key: string, val: string) => void;
  onResetFilters: () => void;
  onPageChange: (p: number) => void;
  onLimitChange: (l: number) => void;
}

export function DailyDistributionsTab({
  items,
  totalRecords,
  page,
  totalPages,
  limit,
  loading,
  filters,
  pdfQueryParams,
  onFilterChange,
  onResetFilters,
  onPageChange,
  onLimitChange,
}: DailyDistributionsTabProps) {
  const [inspectRow, setInspectRow] = React.useState<AdminInterestRecordRow | null>(null);

  return (
    <div className={styles.panel}>
      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className={`${styles.innerSurface} relative flex flex-1 items-center min-w-0`}>
          <Search className="pointer-events-none ml-3 h-3.5 w-3.5 shrink-0 text-slate-500" />
          <input
            type="text"
            value={filters.q}
            onChange={(e) => onFilterChange('q', e.target.value)}
            placeholder="Search INT-UID, Period Key, INV-ID, or Investor..."
            aria-label="Search daily distributions"
            className="w-full bg-transparent px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filters.status}
            onChange={(e) => onFilterChange('status', e.target.value)}
            aria-label="Filter distribution status"
            className={`${styles.innerSurface} px-3 py-2 text-xs text-slate-200 outline-none`}
          >
            <option value="">All Statuses</option>
            <option value="CREDITED">CREDITED</option>
            <option value="ADJUSTED">ADJUSTED</option>
          </select>

          <input
            type="date"
            value={filters.dateFrom}
            onChange={(e) => onFilterChange('dateFrom', e.target.value)}
            aria-label="Distribution from date"
            className={`${styles.innerSurface} px-2.5 py-1.5 text-xs text-slate-200 outline-none`}
          />
          <input
            type="date"
            value={filters.dateTo}
            onChange={(e) => onFilterChange('dateTo', e.target.value)}
            aria-label="Distribution to date"
            className={`${styles.innerSurface} px-2.5 py-1.5 text-xs text-slate-200 outline-none`}
          />

          <select
            value={filters.sort}
            onChange={(e) => onFilterChange('sort', e.target.value)}
            aria-label="Sort distributions"
            className={`${styles.innerSurface} px-3 py-2 text-xs text-slate-200 outline-none`}
          >
            <option value="creditedAt:desc">Newest First</option>
            <option value="creditedAt:asc">Oldest First</option>
            <option value="amount:desc">Highest Amount</option>
          </select>

          <button
            type="button"
            onClick={onResetFilters}
            className={`${styles.innerSurface} inline-flex items-center gap-1 px-3 py-2 text-xs text-slate-300 hover:text-white cursor-pointer`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>

          <PdfExportButton
            endpoint="/admin/interest-records"
            mode="admin"
            queryParams={pdfQueryParams}
            filenameBase="navrix-yield-distributions"
            label="Download PDF"
          />
        </div>
      </div>

      <div className={`hidden lg:block ${styles.tableWrap}`}>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Distribution ID</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Investor</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Investment &amp; Plan</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>Scheduled</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3 text-right`}>Actual Credited</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Period Date</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Status</th>
              <th className={`${styles.stickyTh} py-2.5 pr-3`}>Ledger Ref</th>
              <th className={`${styles.stickyTh} py-2.5 text-right`}>Executed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-12 text-center text-slate-400">
                  Loading yield distributions...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10">
                  <EmptyState
                    compact
                    title="No Yield Distributions Found"
                    description="Automated daily yield distributions and authorized adjustments appear here."
                  />
                </td>
              </tr>
            ) : (
              items.map((r) => {
                const amt = Number(r.amount || 0);
                const schedAmt = r.schedule ? Number(r.schedule.scheduledAmount || 0) : amt;
                return (
                  <tr
                    key={r.interestUid}
                    onClick={() => setInspectRow(r)}
                    className="cursor-pointer hover:bg-white/[0.025]"
                  >
                    <td className="py-2.5 pr-3 font-mono font-bold text-amber-300 whitespace-nowrap">
                      {r.interestUid}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-100">
                        {r.user?.name || 'Investor'}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {r.user?.publicUid || '—'}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-semibold text-slate-200">
                        {r.investment?.investmentUid || '—'}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {r.investment?.plan?.name || r.calculationModel}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-slate-300 whitespace-nowrap tabular-nums">
                      {formatUsdt(schedAmt)} USDT
                    </td>
                    <td
                      className={`py-2.5 pr-3 text-right font-mono font-bold whitespace-nowrap tabular-nums ${
                        amt < 0 ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {amt >= 0 ? '+' : ''}
                      {formatUsdt(amt)} USDT
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-300 whitespace-nowrap">
                      <div>{formatYieldEntryLabel(r.entryType, r.isAutomated)}</div>
                      <div className="text-[10px] opacity-65">{r.periodKey}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge status={r.status || 'CREDITED'} />
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-sky-300 whitespace-nowrap">
                      {r.ledgerEntry?.ledgerUid || '—'}
                    </td>
                    <td className="py-2.5 text-right text-[11px] text-slate-400 whitespace-nowrap">
                      {formatIstDateTime(r.creditedAt)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="lg:hidden space-y-2.5">
        {items.length === 0 ? (
          <EmptyState
            compact
            title="No Yield Distributions Found"
            description="Automated daily yield distributions appear here."
          />
        ) : (
          items.map((r) => {
            const amt = Number(r.amount || 0);
            return (
              <div
                key={r.interestUid}
                onClick={() => setInspectRow(r)}
                className={`${styles.innerSurface} p-3 text-xs space-y-1.5 cursor-pointer`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-amber-300">{r.interestUid}</span>
                  <StatusBadge status={r.status || 'CREDITED'} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-200 font-semibold">
                    {r.user?.name} ({r.user?.publicUid})
                  </span>
                  <span
                    className={`font-mono font-bold ${
                      amt < 0 ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {amt >= 0 ? '+' : ''}
                    {formatUsdt(amt)} USDT
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 flex justify-between">
                  <span>{r.investment?.investmentUid}</span>
                  <span>{new Date(r.creditedAt).toLocaleDateString()}</span>
                </div>
              </div>
            );
          })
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
          itemLabel="distributions"
        />
      </div>

      {inspectRow ? (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectRow(null);
          }}
        >
          <div className={styles.modalCard}>
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  Distribution Transaction Record
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectRow(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {[
                ['Distribution ID', inspectRow.interestUid],
                ['Ledger Reference', inspectRow.ledgerEntry?.ledgerUid || '—'],
                [
                  'Investor',
                  `${inspectRow.user?.name || '—'} (${inspectRow.user?.publicUid || '—'})`,
                ],
                ['Investment ID', inspectRow.investment?.investmentUid || '—'],
                ['Plan / Model', inspectRow.investment?.plan?.name || inspectRow.calculationModel],
                ['Period Key', inspectRow.periodKey],
                ['Principal Snapshot', `${formatUsdt(inspectRow.principalSnapshot)} USDT`],
                ['Credited Amount', `${formatUsdt(inspectRow.amount)} USDT`],
                ['Credited At', new Date(inspectRow.creditedAt).toLocaleString()],
                [
                  'Audit Reason / Notes',
                  inspectRow.adjustmentReason || inspectRow.description || '—',
                ],
              ].map(([k, v]) => (
                <div
                  key={String(k)}
                  className="flex items-start justify-between gap-3 border-b border-white/[0.06] py-1.5"
                >
                  <span className="text-slate-400">{k}</span>
                  <span className="font-mono text-right text-slate-100">{v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
