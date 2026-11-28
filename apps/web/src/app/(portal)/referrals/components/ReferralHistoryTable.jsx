'use client';

import * as React from 'react';
import { ReceiptText, RotateCcw, Search } from 'lucide-react';
import { formatUsdt, StatusBadge } from '@navrix/ui';
import { PaginationBar, PdfExportButton } from '../../../../components/TableControls';
import styles from '../referrals.module.css';

export function ReferralHistoryTable({
  items = [],
  pagination = { totalRecords: 0, totalPages: 1, page: 1, limit: 10 },
  loading = false,
  filters,
  queryParams,
  onUpdateFilter,
  onResetFilters,
  onPageChange,
  onLimitChange,
}) {
  return (
    <section className={`${styles.card} p-5`} aria-label="Referral Rewards and Payout History">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 border border-amber-400/25 text-amber-400">
            <ReceiptText className="h-3.5 w-3.5" />
          </span>
          <h2 className="text-sm sm:text-base font-semibold text-slate-100">
            Referral Rewards &amp; Payout History
          </h2>
        </div>

        <PdfExportButton
          endpoint="/referrals/history"
          queryParams={queryParams}
          filenameBase="navrix-referral-rewards"
          label="Download PDF"
        />
      </div>

      {/* Filters Row */}
      <div className="mb-4 flex flex-col gap-2.5 lg:flex-row lg:items-center">
        <div className={`${styles.inputSurface} relative flex flex-1 items-center min-w-0`}>
          <Search className="pointer-events-none ml-3 h-3.5 w-3.5 shrink-0 text-slate-500" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => onUpdateFilter('search', e.target.value)}
            placeholder="Search by Commission UID or User..."
            aria-label="Search referral commissions"
            className="w-full bg-transparent px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
          />
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <select
            value={filters.level}
            onChange={(e) => onUpdateFilter('level', e.target.value)}
            aria-label="Filter by referral tier"
            className={`${styles.inputSurface} px-3 py-2 text-xs text-slate-200 outline-none cursor-pointer`}
          >
            <option value="">All Tiers (L1 – L10)</option>
            <option value="1">Level 1 (8%)</option>
            <option value="2">Level 2 (4%)</option>
            <option value="3">Level 3 (2%)</option>
            <option value="4">Level 4 (2%)</option>
            <option value="5">Level 5 (2%)</option>
            <option value="6">Level 6 (1%)</option>
            <option value="7">Level 7 (1%)</option>
            <option value="8">Level 8 (1%)</option>
            <option value="9">Level 9 (1%)</option>
            <option value="10">Level 10 (1%)</option>
          </select>

          <select
            value={filters.status}
            onChange={(e) => onUpdateFilter('status', e.target.value)}
            aria-label="Filter by commission status"
            className={`${styles.inputSurface} px-3 py-2 text-xs text-slate-200 outline-none cursor-pointer`}
          >
            <option value="">All Status</option>
            <option value="CREDITED">CREDITED</option>
            <option value="PENDING">PENDING</option>
          </select>

          <button
            type="button"
            onClick={onResetFilters}
            className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#07080b] px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-white/20 hover:text-slate-100 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-y border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <th className="py-3 pr-3">Commission UID</th>
              <th className="py-3 pr-3">Affiliate User</th>
              <th className="py-3 pr-3">Level</th>
              <th className="py-3 pr-3">Rate</th>
              <th className="py-3 pr-3">Investment Principal</th>
              <th className="py-3 pr-3">Reward Credited</th>
              <th className="py-3 pr-3">Status</th>
              <th className="py-3 text-right">Date</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-white/[0.05]">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-xs text-slate-400">
                  Loading referral rewards...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-14 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center gap-2">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-[#07080b] text-slate-400">
                      <ReceiptText className="h-5 w-5" />
                    </span>
                    <p className="text-sm font-semibold text-slate-200">
                      No referral rewards found
                    </p>
                    <p className="text-xs text-slate-400">
                      Your referral commission will appear here once your network starts investing.
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr key={row.commissionUid || row.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 pr-3 font-mono font-semibold text-amber-300">
                    {row.commissionUid}
                  </td>
                  <td className="py-3 pr-3">
                    <div className="font-semibold text-slate-100">
                      {row.investor?.name ||
                        row.sourceUserName ||
                        row.sourceUser?.fullName ||
                        'Investor'}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {row.investor?.publicUid ||
                        row.sourceUserUid ||
                        row.sourceUser?.publicUid ||
                        '—'}
                    </div>
                  </td>
                  <td className="py-3 pr-3">
                    <span className="inline-flex rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-300">
                      Level {row.level}
                    </span>
                  </td>
                  <td className="py-3 pr-3 font-mono text-slate-300">
                    {Number(row.ratePercent ?? row.commissionRate ?? 0).toFixed(1)}%
                  </td>
                  <td className="py-3 pr-3 font-mono text-slate-200">
                    ${formatUsdt(row.investmentAmount)} USDT
                  </td>
                  <td className="py-3 pr-3 font-mono font-bold text-emerald-400">
                    +${formatUsdt(row.commissionAmount)} USDT
                  </td>
                  <td className="py-3 pr-3">
                    <StatusBadge status={row.status} />
                  </td>
                  <td className="py-3 text-right text-slate-400 whitespace-nowrap">
                    {new Date(row.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden space-y-2.5">
        {loading ? (
          <div className="py-10 text-center text-xs text-slate-400">
            Loading referral rewards...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-white/[0.07] bg-[#07080b] py-10 px-4 text-center">
            <ReceiptText className="mx-auto mb-2 h-6 w-6 text-slate-500" />
            <p className="text-sm font-semibold text-slate-200">No referral rewards found</p>
            <p className="mt-1 text-xs text-slate-400">
              Your referral commission will appear here once your network starts investing.
            </p>
          </div>
        ) : (
          items.map((row) => (
            <div
              key={row.commissionUid || row.id}
              className="rounded-xl border border-white/[0.08] bg-[#07080b] p-3.5 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-xs font-semibold text-amber-300">
                    {row.commissionUid}
                  </div>
                  <div className="text-xs font-semibold text-slate-100 mt-0.5">
                    {row.investor?.name ||
                      row.sourceUserName ||
                      row.sourceUser?.fullName ||
                      'Investor'}{' '}
                    (
                    {row.investor?.publicUid ||
                      row.sourceUserUid ||
                      row.sourceUser?.publicUid ||
                      '—'}
                    )
                  </div>
                </div>
                <StatusBadge status={row.status} />
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-2 text-xs">
                <div>
                  <span className="text-slate-400">Tier / Rate:</span>{' '}
                  <span className="font-semibold text-slate-200">
                    L{row.level} ({Number(row.ratePercent ?? row.commissionRate ?? 0).toFixed(1)}%)
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-slate-400">Reward:</span>{' '}
                  <span className="font-mono font-bold text-emerald-400">
                    +${formatUsdt(row.commissionAmount)} USDT
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Principal:</span>{' '}
                  <span className="font-mono text-slate-200">
                    ${formatUsdt(row.investmentAmount)}
                  </span>
                </div>
                <div className="text-right text-slate-400">
                  {new Date(row.createdAt).toLocaleDateString()}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {items.length > 0 || pagination.totalRecords > 0 ? (
        <div className="mt-4">
          <PaginationBar
            page={pagination.page ?? pagination.currentPage ?? 1}
            totalPages={pagination.totalPages}
            totalRecords={pagination.totalRecords}
            limit={pagination.limit}
            onPageChange={onPageChange}
            onLimitChange={onLimitChange}
            loading={loading}
            itemLabel="commissions"
          />
        </div>
      ) : null}
    </section>
  );
}
