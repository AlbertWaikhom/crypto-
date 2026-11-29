'use client';

import * as React from 'react';
import { ArrowRight, CreditCard, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  Button,
  cn,
  CopyButton,
  EmptyState,
  formatUsdt,
  shortenHex,
  WithdrawalStatusBadge,
} from '@navrix/ui';
import { PaginationBar, TableToolbar } from '../../../../../components/TableControls';
import {
  formatAdminDateTime,
  WITHDRAWAL_SORT_OPTIONS,
  WITHDRAWAL_STATUS_OPTIONS,
  type WithdrawalRow,
} from '../types';
import styles from '../withdrawals.module.css';

interface WithdrawalsTableProps {
  rows: WithdrawalRow[];
  selectedUid: string | null;
  onSelectRow: (row: WithdrawalRow, startInPaymentMode?: boolean) => void;
  isLoading: boolean;
  isFetching: boolean;
  page: number;
  limit: number;
  totalPages: number;
  totalRecords: number;
  search: string;
  statusFilter: string;
  dateFrom: string;
  dateTo: string;
  sort: string;
  onSearchChange: (val: string) => void;
  onStatusChange: (val: string) => void;
  onDateFromChange: (val: string) => void;
  onDateToChange: (val: string) => void;
  onSortChange: (val: string) => void;
  onPageChange: (nextPage: number) => void;
  onLimitChange: (nextLimit: number) => void;
  onResetFilters: () => void;
  pdfQueryParams: Record<string, string | number | undefined>;
}

export function WithdrawalsTable({
  rows,
  selectedUid,
  onSelectRow,
  isLoading,
  isFetching,
  page,
  limit,
  totalPages,
  totalRecords,
  search,
  statusFilter,
  dateFrom,
  dateTo,
  sort,
  onSearchChange,
  onStatusChange,
  onDateFromChange,
  onDateToChange,
  onSortChange,
  onPageChange,
  onLimitChange,
  onResetFilters,
  pdfQueryParams,
}: WithdrawalsTableProps) {
  const renderActionCell = (row: WithdrawalRow) => {
    if (row.status === 'PENDING_REVIEW') {
      return (
        <Button
          size="sm"
          variant="gold"
          className="whitespace-nowrap px-2.5 text-xs"
          onClick={(e) => {
            e.stopPropagation();
            onSelectRow(row, false);
          }}
        >
          Review
          <ArrowRight className="ml-1 h-3 w-3" />
        </Button>
      );
    }

    if (row.status === 'APPROVED' || row.status === 'PROCESSING') {
      return (
        <Button
          size="sm"
          variant="outline"
          className="whitespace-nowrap !px-2 text-[11px]"
          onClick={(e) => {
            e.stopPropagation();
            onSelectRow(row, true);
          }}
        >
          <CreditCard className="mr-1 h-3 w-3 shrink-0" />
          Process Payment
        </Button>
      );
    }

    return <span className="text-xs opacity-40">—</span>;
  };

  const renderWalletBadge = (row: WithdrawalRow) => {
    if (!row.user.payoutWalletAddress) return null;
    if (row.walletVerified) {
      return (
        <span
          className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-400"
          title="Matches customer saved payout wallet"
        >
          <ShieldCheck className="h-3 w-3" />
          Verified
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-300"
        title="Differs from customer saved payout wallet"
      >
        <ShieldAlert className="h-3 w-3" />
        Mismatch
      </span>
    );
  };

  return (
    <div className={styles.tablePanel}>
      <TableToolbar
        searchValue={search}
        onSearchChange={onSearchChange}
        searchPlaceholder="Search ID, customer, UID, wallet, or hash..."
        statusValue={statusFilter}
        onStatusChange={onStatusChange}
        statusOptions={WITHDRAWAL_STATUS_OPTIONS}
        sortValue={sort}
        onSortChange={onSortChange}
        sortOptions={WITHDRAWAL_SORT_OPTIONS}
        extraFilters={
          <div className={styles.dateFiltersRow}>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => onDateFromChange(e.target.value)}
              aria-label="From date"
              title="From date"
              className={styles.dateInput}
            />
            <span className="text-xs opacity-45">to</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => onDateToChange(e.target.value)}
              aria-label="To date"
              title="To date"
              className={styles.dateInput}
            />
          </div>
        }
        onReset={onResetFilters}
        pdfConfig={{
          endpoint: '/admin/withdrawals',
          queryParams: pdfQueryParams,
          mode: 'admin',
          filenameBase: 'navrix-admin-withdrawals',
        }}
      />

      {isLoading ? (
        <div className="space-y-2.5 py-4" aria-label="Loading withdrawals">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-12 animate-pulse rounded-lg bg-white/5" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="py-8">
          <EmptyState
            title="No withdrawal requests found"
            description="Adjust your filters or check back when customers submit new payout requests."
          />
        </div>
      ) : (
        <>
          {/* Desktop 7-Column Simplified Table */}
          <div className={styles.desktopTableWrap}>
            <table className={styles.table}>
              <thead>
                <tr className={styles.tableHeadRow}>
                  <th className={styles.tableHeadCell}>Withdrawal ID</th>
                  <th className={styles.tableHeadCell}>Customer</th>
                  <th className={styles.tableHeadCell}>Amount</th>
                  <th className={styles.tableHeadCell}>Wallet Address</th>
                  <th className={styles.tableHeadCell}>Requested Date</th>
                  <th className={styles.tableHeadCell}>Status</th>
                  <th className={cn(styles.tableHeadCell, 'pr-2 text-right')}>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const selected = selectedUid === row.withdrawalUid;
                  const dt = formatAdminDateTime(row.createdAt);
                  const hasFee = Number(row.feeAmount || 0) > 0;
                  return (
                    <tr
                      key={row.withdrawalUid}
                      onClick={() =>
                        onSelectRow(row, row.status === 'APPROVED' || row.status === 'PROCESSING')
                      }
                      className={cn(styles.tableRow, selected && styles.tableRowSelected)}
                    >
                      <td className={styles.tableCell}>
                        <div className={styles.uidText}>{row.withdrawalUid}</div>
                      </td>

                      <td className={styles.tableCell}>
                        <div className="max-w-[112px] truncate font-semibold text-[var(--nv-text)]">
                          {row.user.name}
                        </div>
                        <div className="text-[11px] opacity-60">{row.user.publicUid}</div>
                      </td>

                      <td className={styles.tableCell}>
                        <div
                          className="whitespace-nowrap font-bold text-[var(--nv-text)] tabular-nums"
                          title={
                            hasFee
                              ? `Requested: ${formatUsdt(row.amount)} USDT · Fee: ${formatUsdt(row.feeAmount)} USDT · Net: ${formatUsdt(row.netAmount)} USDT`
                              : `${formatUsdt(row.netAmount)} USDT`
                          }
                        >
                          {formatUsdt(row.netAmount)} USDT
                        </div>
                        {hasFee ? (
                          <div className="text-[11px] opacity-55">
                            Req {formatUsdt(row.amount)} · Fee {formatUsdt(row.feeAmount)}
                          </div>
                        ) : null}
                      </td>

                      <td className={styles.tableCell}>
                        <div className="flex items-center gap-1">
                          <span className="font-mono text-xs opacity-90 whitespace-nowrap">
                            {shortenHex(row.destinationAddress, 5, 4)}
                          </span>
                          <CopyButton
                            value={row.destinationAddress}
                            label=""
                            className="!h-6 !min-h-0 !w-6 shrink-0 justify-center !border-white/15 !bg-white/[0.04] !p-0 text-white/80 hover:!border-amber-400/45 hover:text-amber-300"
                          />
                        </div>
                        <div className="mt-0.5">{renderWalletBadge(row)}</div>
                      </td>

                      <td className={styles.tableCell}>
                        <div className="whitespace-nowrap text-xs font-medium">{dt.date}</div>
                        <div className="text-[11px] opacity-55">{dt.time}</div>
                      </td>

                      <td className={styles.tableCell}>
                        <WithdrawalStatusBadge status={row.status} />
                      </td>

                      <td className={cn(styles.tableCell, 'text-right')}>
                        {renderActionCell(row)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Responsive Cards (< 768px) */}
          <div className={styles.mobileCardsList}>
            {rows.map((row) => {
              const selected = selectedUid === row.withdrawalUid;
              const dt = formatAdminDateTime(row.createdAt);
              return (
                <div
                  key={row.withdrawalUid}
                  onClick={() =>
                    onSelectRow(row, row.status === 'APPROVED' || row.status === 'PROCESSING')
                  }
                  className={cn(styles.mobileCard, selected && styles.mobileCardSelected)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className={styles.uidText}>{row.withdrawalUid}</div>
                      <div className="mt-0.5 text-sm font-bold">{row.user.name}</div>
                      <div className="text-[11px] opacity-60">{row.user.publicUid}</div>
                    </div>
                    <WithdrawalStatusBadge status={row.status} />
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="opacity-65">Payable Amount</span>
                    <span className="font-bold tabular-nums">{formatUsdt(row.netAmount)} USDT</span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono opacity-80">
                      {shortenHex(row.destinationAddress, 8, 6)}
                    </span>
                    <CopyButton value={row.destinationAddress} label="Copy" />
                  </div>

                  <div className="flex items-center justify-between border-t border-white/10 pt-2">
                    <span className="text-[11px] opacity-60">
                      {dt.date} · {dt.time}
                    </span>
                    {renderActionCell(row)}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <PaginationBar
        page={page}
        totalPages={totalPages}
        totalRecords={totalRecords}
        limit={limit}
        loading={isLoading || isFetching}
        itemLabel="withdrawals"
        pageSizeOptions={[10, 25, 50]}
        onPageChange={onPageChange}
        onLimitChange={onLimitChange}
      />
    </div>
  );
}
