import { Injectable } from '@nestjs/common';
import {
  DepositStatus,
  InvestmentStatus,
  LedgerTransactionType,
  Prisma,
  WithdrawalStatus,
} from '@navrix/database';
import { PrismaService } from '../common/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import {
  buildDateRangeFilter,
  buildDeterministicOrderBy,
  buildPaginationMeta,
  MAX_PDF_EXPORT_ROWS,
  parsePaginationQuery,
} from '../common/pagination';
import {
  formatPdfAmount,
  formatPdfTimestampUtc,
  generateNavrixPdfBuffer,
  sendPdfResponse,
} from '../common/pdf-export';
import type { Response } from 'express';

@Injectable()
export class WalletService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledgerService: LedgerService,
  ) {}

  async getOverview(userId: string) {
    // Lazily process matured investments for this user before summarizing balances
    const now = new Date();
    const dueActive = await this.prisma.investment.findMany({
      where: { userId, status: InvestmentStatus.ACTIVE, maturityDate: { lte: now } },
      select: { id: true },
    });
    if (dueActive.length > 0) {
      const autoReleaseRow = await this.prisma.systemSetting.findUnique({
        where: { key: 'AUTO_RELEASE_MATURED_PRINCIPAL' },
      });
      const autoRelease = (autoReleaseRow?.value ?? 'false') === 'true';
      for (const item of dueActive) {
        if (autoRelease) {
          await this.prisma
            .$transaction((tx) =>
              this.ledgerService.releaseMaturedPrincipal(tx, { investmentId: item.id }),
            )
            .catch(() => undefined);
        } else {
          await this.prisma.investment.updateMany({
            where: { id: item.id, status: InvestmentStatus.ACTIVE },
            data: { status: InvestmentStatus.MATURED, maturedAt: now },
          });
        }
      }
    }

    const [
      wallet,
      pendingDepositsAgg,
      pendingWithdrawalsAgg,
      interestAgg,
      withdrawnProfitAgg,
      minWithdrawalSetting,
      recentLedger,
    ] = await Promise.all([
      this.prisma.wallet.findUnique({
        where: { userId_asset: { userId, asset: 'USDT' } },
      }),
      this.prisma.deposit.aggregate({
        where: {
          userId,
          status: {
            in: [
              DepositStatus.PENDING_PAYMENT,
              DepositStatus.PAYMENT_SUBMITTED,
              DepositStatus.BLOCKCHAIN_DETECTED,
              DepositStatus.UNDER_REVIEW,
            ],
          },
        },
        _sum: { requestedAmount: true },
      }),
      this.prisma.withdrawal.aggregate({
        where: {
          userId,
          status: {
            in: [
              WithdrawalStatus.PENDING_REVIEW,
              WithdrawalStatus.APPROVED,
              WithdrawalStatus.PROCESSING,
            ],
          },
        },
        _sum: { amount: true },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: {
          userId,
          transactionType: LedgerTransactionType.INTEREST,
        },
        _sum: { amount: true },
      }),
      this.prisma.withdrawal.aggregate({
        where: { userId, status: WithdrawalStatus.COMPLETED },
        _sum: { profitPortion: true },
      }),
      this.prisma.systemSetting.findUnique({ where: { key: 'MIN_WITHDRAWAL' } }),
      this.prisma.ledgerEntry.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        take: 60,
        select: {
          ledgerUid: true,
          transactionType: true,
          direction: true,
          amount: true,
          balanceAfter: true,
          createdAt: true,
        },
      }),
    ]);

    const available = wallet?.availableBalance ?? new Prisma.Decimal(0);
    const availableProfit = Prisma.Decimal.min(
      available,
      wallet?.availableProfit ?? new Prisma.Decimal(0),
    );
    const availablePrincipal = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      available.minus(availableProfit),
    );
    const locked = wallet?.lockedBalance ?? new Prisma.Decimal(0);
    const lockedProfit = wallet?.lockedProfit ?? new Prisma.Decimal(0);
    const invested = wallet?.investedBalance ?? new Prisma.Decimal(0);
    const total = available.plus(locked).plus(invested);
    const totalCreditedProfit = interestAgg._sum.amount ?? new Prisma.Decimal(0);
    const withdrawnProfit = withdrawnProfitAgg._sum.profitPortion ?? new Prisma.Decimal(0);
    const minWithdrawalNum = Number(
      minWithdrawalSetting?.value || process.env.MIN_WITHDRAWAL || 20,
    );

    const chartSeries = recentLedger.map((entry) => ({
      date: entry.createdAt.toISOString(),
      label: entry.createdAt.toISOString().slice(0, 10),
      balance: Number(entry.balanceAfter.toFixed(2)),
      type: entry.transactionType,
      uid: entry.ledgerUid,
    }));

    return {
      asset: 'USDT',
      totalBalance: total.toFixed(2),
      totalAccountedAssets: total.toFixed(2),
      availableBalance: available.toFixed(2),
      availablePrincipal: availablePrincipal.toFixed(2),
      availableProfit: availableProfit.toFixed(2),
      lockedBalance: locked.toFixed(2),
      lockedProfit: lockedProfit.toFixed(2),
      investedBalance: invested.toFixed(2),
      lockedInvestmentCapital: invested.toFixed(2),
      pendingDeposits: (pendingDepositsAgg._sum.requestedAmount ?? new Prisma.Decimal(0)).toFixed(
        2,
      ),
      pendingWithdrawals: (pendingWithdrawalsAgg._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
      totalInterestEarned: totalCreditedProfit.toFixed(2),
      totalCreditedProfit: totalCreditedProfit.toFixed(2),
      withdrawnProfit: withdrawnProfit.toFixed(2),
      minWithdrawal: minWithdrawalNum.toFixed(2),
      minProfitWithdrawal: minWithdrawalNum.toFixed(2),
      chartSeries,
    };
  }

  async getUserLedger(userId: string, rawQuery: Record<string, unknown> = {}, res?: Response) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'amount', 'transactionType', 'balanceAfter'],
    });
    const where: Prisma.LedgerEntryWhereInput = { userId };
    if (pq.type) {
      where.transactionType = pq.type as LedgerTransactionType;
    }
    if (pq.q) {
      where.OR = [
        { ledgerUid: { contains: pq.q } },
        { referenceId: { contains: pq.q } },
        { description: { contains: pq.q } },
      ];
    }
    const createdRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (createdRange) where.createdAt = createdRange;

    const total = await this.prisma.ledgerEntry.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await this.prisma.ledgerEntry.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
    });

    if (pq.isPdfExport && res) {
      const filters: string[] = [];
      if (pq.type) filters.push(`Type=${pq.type}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Immutable Double-Entry Ledger Report',
        subtitle: 'Personal Append-Only Wallet Journal',
        reportType: 'USER_LEDGER_REPORT',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: filters,
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: 'navrix-ledger-report',
        columns: [
          { header: 'Ledger ID', width: 95, value: (r) => r.ledgerUid },
          { header: 'Type', width: 85, value: (r) => r.transactionType },
          {
            header: 'Amount',
            width: 95,
            align: 'right',
            value: (r) =>
              `${r.direction === 'CREDIT' ? '+' : '-'}${formatPdfAmount(r.amount, r.asset)}`,
          },
          {
            header: 'Before',
            width: 85,
            align: 'right',
            value: (r) => formatPdfAmount(r.balanceBefore, r.asset),
          },
          {
            header: 'After',
            width: 85,
            align: 'right',
            value: (r) => formatPdfAmount(r.balanceAfter, r.asset),
          },
          { header: 'Reference', width: 105, value: (r) => r.referenceId },
          { header: 'Timestamp', width: 110, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-ledger-report');
      return { __rawStream: true };
    }

    return {
      items,
      total,
      page: pagination.page,
      limit: pagination.limit,
      pagination,
    };
  }
}
