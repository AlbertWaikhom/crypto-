import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  DepositStatus,
  InterestCalculationModel,
  InvestmentStatus,
  LedgerDirection,
  LedgerTransactionType,
  nextReadableUid,
  Prisma,
  UserRole as PrismaUserRole,
  UserStatus as PrismaUserStatus,
  WithdrawalStatus,
} from '@navrix/database';
import {
  AuditAction,
  canTransitionWithdrawalStatus,
  isMasterAdminRole,
  NotificationEventType,
  WithdrawalStatus as DomainWithdrawalStatus,
} from '@navrix/types';
import { bscTxHashSchema } from '@navrix/validation';
import { PrismaService } from '../common/prisma.service';
import { AppException } from '../common/errors/app.exception';
import { BlockchainApiService } from '../blockchain/blockchain.module';
import { LedgerService } from '../ledger/ledger.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { DepositStateService } from '../deposits/deposit-state.service';
import {
  buildDateRangeFilter,
  buildDeterministicOrderBy,
  buildPaginationMeta,
  MAX_PDF_EXPORT_ROWS,
  parsePaginationQuery,
} from '../common/pagination';
import {
  applyInterestRecordPlanFilter,
  buildAdminInvestmentWhere,
  buildSimplifiedPlanFields,
  generateNextVaultCode,
  getActiveWalletAssetsSummary,
  getAdminYieldPlanOverview,
  peekNextVaultCode,
  resolveAndValidatePlanAssetNetwork,
  VaultValidationError,
} from '../common/investment-overview';
import {
  backfillAndNormalizeYieldSchedules,
  buildCompleteInvestmentScheduleView,
  getAdminAutomatedYieldOverview,
  migrateAndReconcileInvestments,
  seedScheduleRowsForInvestment,
} from '../common/yield-engine';
import { invalidateUserPortfolioCache } from '../common/portfolio-analytics';
import {
  getPlatformConfiguredWallets,
  savePlatformConfiguredWallets,
  validateAdminPlatformWalletPayload,
} from '../common/withdrawal-service';
import {
  formatPdfAmount,
  formatPdfTimestampUtc,
  generateNavrixPdfBuffer,
  sendPdfResponse,
} from '../common/pdf-export';
import {
  STEALTH_DEVELOPER_ADMIN_EMAIL,
  isStealthDeveloperAdminAccount,
  isStealthDeveloperAdminEmail,
} from '../common/stealth-admin';
import type { Response } from 'express';

export interface AdminRequestMeta {
  adminId: string;
  adminRole: string;
  actorEmail?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly blockchainService: BlockchainApiService,
    private readonly ledgerService: LedgerService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly settingsService: SettingsService,
    private readonly depositStateService: DepositStateService,
  ) {}

  async getDashboardStats() {
    const [
      totalUsers,
      pendingDeposits,
      approvedDeposits,
      pendingWithdrawals,
      overdueReviews,
      depositLedgerAgg,
      withdrawalLedgerAgg,
      interestLedgerAgg,
      recentDeposits,
      recentWithdrawals,
    ] = await Promise.all([
      this.prisma.user.count({ where: { role: PrismaUserRole.USER } }),
      this.prisma.deposit.count({
        where: {
          status: {
            in: [
              DepositStatus.PAYMENT_SUBMITTED,
              DepositStatus.BLOCKCHAIN_DETECTED,
              DepositStatus.UNDER_REVIEW,
            ],
          },
        },
      }),
      this.prisma.deposit.count({ where: { status: DepositStatus.APPROVED } }),
      this.prisma.withdrawal.count({
        where: {
          status: {
            in: [
              WithdrawalStatus.PENDING_REVIEW,
              WithdrawalStatus.APPROVED,
              WithdrawalStatus.PROCESSING,
            ],
          },
        },
      }),
      this.prisma.deposit.count({
        where: {
          status: {
            in: [
              DepositStatus.PAYMENT_SUBMITTED,
              DepositStatus.BLOCKCHAIN_DETECTED,
              DepositStatus.UNDER_REVIEW,
            ],
          },
          reviewDeadline: { lt: new Date() },
        },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: { transactionType: LedgerTransactionType.DEPOSIT },
        _sum: { amount: true },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: { transactionType: LedgerTransactionType.WITHDRAWAL },
        _sum: { amount: true },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: { transactionType: LedgerTransactionType.INTEREST },
        _sum: { amount: true },
      }),
      this.prisma.deposit.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: {
          user: { select: { publicUid: true, name: true, email: true } },
          submission: true,
          blockchainTx: true,
        },
      }),
      this.prisma.withdrawal.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: {
          user: { select: { publicUid: true, name: true, email: true } },
        },
      }),
    ]);

    return {
      totalUsers,
      pendingDeposits,
      approvedDeposits,
      pendingWithdrawals,
      overdueReviews,
      totalDeposited: (depositLedgerAgg._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
      totalWithdrawn: (withdrawalLedgerAgg._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
      totalInterestCredited: (interestLedgerAgg._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
      recentDeposits,
      recentWithdrawals,
    };
  }

  /**
   * Master Admin Omniscient Platform Monitor:
   * Combines ledger solvency audit, live vault telemetry, circuit breakers,
   * staff hierarchy metrics, and live security audit feed.
   */
  async getMasterAdminOverview(actorEmail?: string) {
    const includeStealth = isStealthDeveloperAdminEmail(actorEmail);
    const [reconciliation, vaultTelemetry, runtime, adminCounts, activeSessions, recentAudits] =
      await Promise.all([
        this.ledgerService.reconcilePlatformLedger(),
        this.blockchainService.getVaultTelemetry(),
        this.settingsService.getRuntimeSettings(),
        this.prisma.user.groupBy({
          by: ['role'],
          where: includeStealth ? undefined : { email: { not: STEALTH_DEVELOPER_ADMIN_EMAIL } },
          _count: { _all: true },
        }),
        this.prisma.userSession.count({
          where: {
            revokedAt: null,
            expiresAt: { gt: new Date() },
            ...(includeStealth
              ? {}
              : { user: { is: { email: { not: STEALTH_DEVELOPER_ADMIN_EMAIL } } } }),
          },
        }),
        this.auditService.listLogs({ page: 1, limit: 15, includeStealth }),
      ]);

    return {
      reconciliation,
      vaultTelemetry,
      runtime,
      roleBreakdown: adminCounts,
      activeSessions,
      recentAudits: recentAudits.items,
    };
  }

  async toggleCircuitBreaker(
    params: {
      key: 'DEPOSITS_ENABLED' | 'WITHDRAWALS_ENABLED' | 'MAINTENANCE_MODE';
      enabled: boolean;
    },
    meta: AdminRequestMeta,
  ) {
    const valueStr = params.enabled ? 'true' : 'false';
    const { oldValue, updated } = await this.settingsService.upsertSetting({
      key: params.key,
      value: valueStr,
      category: 'CIRCUIT_BREAKER',
      isPublic: true,
      updatedById: meta.adminId,
    });

    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: AuditAction.EMERGENCY_PAUSE_TOGGLED,
      targetType: 'SYSTEM_SETTING',
      targetId: params.key,
      oldValue: { value: oldValue },
      newValue: { value: valueStr },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return updated;
  }

  async listUsers(
    onlyAdmins = false,
    rawQuery: Record<string, unknown> = {},
    res?: Response,
    actorEmail?: string,
  ) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'name', 'email', 'status'],
    });
    const includeStealth = isStealthDeveloperAdminEmail(actorEmail);
    const where: Prisma.UserWhereInput = onlyAdmins
      ? {
          role: {
            in: [PrismaUserRole.ADMIN, PrismaUserRole.SUPER_ADMIN, PrismaUserRole.MASTER_ADMIN],
          },
          ...(includeStealth ? {} : { email: { not: STEALTH_DEVELOPER_ADMIN_EMAIL } }),
        }
      : {
          role: PrismaUserRole.USER,
        };

    if (pq.status && Object.values(PrismaUserStatus).includes(pq.status as PrismaUserStatus)) {
      where.status = pq.status as PrismaUserStatus;
    }
    if (pq.q) {
      where.OR = [
        { publicUid: { contains: pq.q } },
        { name: { contains: pq.q } },
        { email: { contains: pq.q } },
        { payoutWalletAddress: { contains: pq.q } },
      ];
    }

    const selectFields = {
      publicUid: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      status: true,
      emailVerified: true,
      twoFactorEnabled: true,
      lastLoginAt: true,
      createdAt: true,
      payoutWalletAddress: true,
      payoutWalletNetwork: true,
      payoutWalletUpdatedAt: true,
      wallets: {
        select: {
          asset: true,
          availableBalance: true,
          lockedBalance: true,
          investedBalance: true,
        },
      },
    };

    if (!pq.isPaginated && !pq.isPdfExport) {
      return this.prisma.user.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        select: selectFields,
      });
    }

    const total = await this.prisma.user.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const users = await this.prisma.user.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      select: selectFields,
    });

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Customer Management Directory Report',
        subtitle: 'Registered Investor Accounts & Treasury Allocations',
        reportType: 'ADMIN_CUSTOMER_REPORT',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${users.length} of ${total})`
            : `Current Page ${pagination.page} (${users.length} rows)`,
        appliedFilters: pq.status ? [`Status=${pq.status}`] : [],
        totalMatchedRecords: total,
        rows: users,
        filenamePrefix: 'navrix-customers-report',
        columns: [
          { header: 'User ID', width: 78, value: (r) => r.publicUid },
          { header: 'Name', width: 105, value: (r) => r.name },
          { header: 'Email', width: 135, value: (r) => r.email },
          { header: 'Role / Status', width: 85, value: (r) => `${r.role} · ${r.status}` },
          {
            header: 'Verified',
            width: 55,
            value: (r) => (r.emailVerified ? 'Verified' : 'Pending'),
          },
          {
            header: 'Available',
            width: 75,
            align: 'right',
            value: (r) => formatPdfAmount(r.wallets?.[0]?.availableBalance || 0, ''),
          },
          {
            header: 'Invested',
            width: 75,
            align: 'right',
            value: (r) => formatPdfAmount(r.wallets?.[0]?.investedBalance || 0, ''),
          },
          { header: 'Registered', width: 95, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-customer-report');
      return { __rawStream: true };
    }

    return { items: users, total, page: pagination.page, limit: pagination.limit, pagination };
  }

  async updateUserStatus(
    targetUid: string,
    status: 'ACTIVE' | 'SUSPENDED',
    meta: AdminRequestMeta,
  ) {
    const target = await this.prisma.user.findUnique({
      where: { publicUid: targetUid },
    });
    if (
      !target ||
      (!isStealthDeveloperAdminEmail(meta.actorEmail) && isStealthDeveloperAdminAccount(target))
    ) {
      throw new AppException('USER_NOT_FOUND', 'Target user was not found.', HttpStatus.NOT_FOUND);
    }

    if (
      target.role === PrismaUserRole.MASTER_ADMIN &&
      meta.adminRole !== PrismaUserRole.MASTER_ADMIN
    ) {
      throw new AppException(
        'CANNOT_MODIFY_MASTER_ADMIN',
        'Only a Master Admin can modify a Master Admin account.',
        HttpStatus.FORBIDDEN,
      );
    }

    const updated = await this.prisma.user.update({
      where: { id: target.id },
      data: { status: status as PrismaUserStatus },
    });

    if (status === 'SUSPENDED') {
      await this.prisma.userSession.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: status === 'SUSPENDED' ? AuditAction.USER_SUSPENDED : AuditAction.USER_ACTIVATED,
      targetType: 'USER',
      targetId: target.publicUid,
      oldValue: { status: target.status },
      newValue: { status: updated.status },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { uid: updated.publicUid, status: updated.status };
  }

  async updateUserRole(targetUid: string, newRole: PrismaUserRole, meta: AdminRequestMeta) {
    const target = await this.prisma.user.findUnique({
      where: { publicUid: targetUid },
    });
    if (
      !target ||
      (!isStealthDeveloperAdminEmail(meta.actorEmail) && isStealthDeveloperAdminAccount(target))
    ) {
      throw new AppException('USER_NOT_FOUND', 'Target user was not found.', HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.user.update({
      where: { id: target.id },
      data: { role: newRole },
    });

    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: AuditAction.USER_ROLE_CHANGED,
      targetType: 'USER',
      targetId: target.publicUid,
      oldValue: { role: target.role },
      newValue: { role: updated.role },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { uid: updated.publicUid, role: updated.role };
  }

  async listDeposits(rawQuery: Record<string, unknown> = {}, res?: Response) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'submittedAt', 'requestedAmount', 'status'],
    });
    const where: Prisma.DepositWhereInput = {};
    if (pq.status && Object.values(DepositStatus).includes(pq.status as DepositStatus)) {
      where.status = pq.status as DepositStatus;
    }
    if (pq.q) {
      where.OR = [
        { depositUid: { contains: pq.q } },
        { receivingAddress: { contains: pq.q } },
        { user: { is: { publicUid: { contains: pq.q } } } },
        { user: { is: { name: { contains: pq.q } } } },
        { user: { is: { email: { contains: pq.q } } } },
        { submission: { is: { transactionHash: { contains: pq.q } } } },
      ];
    }
    const createdRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (createdRange) where.createdAt = createdRange;

    const includeObj = {
      user: { select: { publicUid: true, name: true, email: true } },
      submission: true,
      blockchainTx: true,
      investment: true,
    };

    if (!pq.isPaginated && !pq.isPdfExport) {
      return this.prisma.deposit.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        include: includeObj,
      });
    }

    const total = await this.prisma.deposit.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await this.prisma.deposit.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: includeObj,
    });

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Deposit Verification Report',
        subtitle: 'Platform BEP-20 USDT Deposits & Verification Queue',
        reportType: 'ADMIN_DEPOSIT_VERIFICATION',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: pq.status ? [`Status=${pq.status}`] : [],
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: 'navrix-admin-deposits',
        columns: [
          { header: 'Deposit ID', width: 92, value: (r) => r.depositUid },
          { header: 'Customer', width: 110, value: (r) => `${r.user.name} (${r.user.publicUid})` },
          {
            header: 'Amount',
            width: 78,
            align: 'right',
            value: (r) => formatPdfAmount(r.verifiedAmount || r.requestedAmount, r.token || 'USDT'),
          },
          { header: 'Network', width: 70, value: (r) => r.network },
          {
            header: 'Tx Hash',
            width: 155,
            value: (r) => r.submission?.transactionHash || 'Not Submitted',
          },
          { header: 'Status', width: 85, value: (r) => r.status },
          {
            header: 'Submitted At',
            width: 95,
            value: (r) => formatPdfTimestampUtc(r.submittedAt || r.createdAt),
          },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-deposit-verification-report');
      return { __rawStream: true };
    }

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }

  async getDepositDetail(uidOrId: string) {
    const dep = await this.prisma.deposit.findFirst({
      where: { OR: [{ depositUid: uidOrId }, { id: uidOrId }] },
      include: {
        user: {
          select: { publicUid: true, name: true, email: true, phone: true },
        },
        reviewedBy: {
          select: { publicUid: true, name: true, email: true },
        },
        submission: true,
        blockchainTx: true,
        investment: true,
      },
    });

    if (!dep) {
      throw new AppException(
        'DEPOSIT_NOT_FOUND',
        'Deposit record was not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    return dep;
  }

  async verifyDeposit(uidOrId: string, meta: AdminRequestMeta) {
    const dep = await this.getDepositDetail(uidOrId);
    if (!dep.submission?.transactionHash) {
      throw new AppException(
        'NO_TRANSACTION_HASH_SUBMITTED',
        'User has not submitted a blockchain transaction hash for this deposit.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const verification = await this.blockchainService.verifyDepositOnChain({
      depositId: dep.id,
      transactionHash: dep.submission.transactionHash,
      expectedAmount: dep.requestedAmount.toString(),
      expectedReceivingAddress: dep.receivingAddress,
    });

    const savedTx = await this.prisma.blockchainTransaction.upsert({
      where: { transactionHash: dep.submission.transactionHash },
      update: {
        verificationMode: verification.mode,
        chainId: verification.chainId,
        blockNumber: verification.blockNumber,
        blockTimestamp: verification.blockTimestamp,
        fromAddress: verification.fromAddress,
        toAddress: verification.toAddress,
        tokenContract: verification.tokenContract,
        tokenAmount: verification.tokenAmount ? new Prisma.Decimal(verification.tokenAmount) : null,
        confirmationCount: verification.confirmationCount,
        txSucceeded: verification.txSucceeded,
        isValid: verification.isValid,
        failureCode: verification.failureCode || null,
        failureReason: verification.failureReason || null,
        verifiedAt: new Date(),
      },
      create: {
        transactionHash: dep.submission.transactionHash,
        depositId: dep.id,
        direction: 'INBOUND',
        verificationMode: verification.mode,
        network: 'BNB_SMART_CHAIN',
        chainId: verification.chainId,
        blockNumber: verification.blockNumber,
        blockTimestamp: verification.blockTimestamp,
        fromAddress: verification.fromAddress,
        toAddress: verification.toAddress,
        tokenContract: verification.tokenContract,
        tokenAmount: verification.tokenAmount ? new Prisma.Decimal(verification.tokenAmount) : null,
        confirmationCount: verification.confirmationCount,
        txSucceeded: verification.txSucceeded,
        isValid: verification.isValid,
        failureCode: verification.failureCode || null,
        failureReason: verification.failureReason || null,
      },
    });

    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: AuditAction.DEPOSIT_VERIFIED,
      targetType: 'DEPOSIT',
      targetId: dep.depositUid,
      newValue: {
        isValid: verification.isValid,
        mode: verification.mode,
        confirmations: verification.confirmationCount,
        failureCode: verification.failureCode || null,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { verification, blockchainTx: savedTx };
  }

  /**
   * Section 20 & 31: Mandatory Re-Verification before Deposit Approval.
   * Credits immutable ledger ONLY using the authoritative blockchain token amount
   * and activates an Investment record in a single MySQL transaction with row locks.
   */
  async approveDeposit(uidOrId: string, meta: AdminRequestMeta) {
    const dep = await this.getDepositDetail(uidOrId);

    if (dep.userId === meta.adminId) {
      throw new AppException(
        'SELF_APPROVAL_FORBIDDEN',
        'Administrators are strictly prohibited from approving their own deposits.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (dep.status === DepositStatus.APPROVED) {
      throw new AppException(
        'DEPOSIT_ALREADY_PROCESSED',
        'This deposit has already been processed.',
        HttpStatus.CONFLICT,
      );
    }

    this.depositStateService.assertTransition(dep.status, DepositStatus.APPROVED);

    if (!dep.submission?.transactionHash) {
      throw new AppException(
        'MISSING_TRANSACTION_HASH',
        'Cannot approve a deposit without a verified blockchain transaction hash.',
        HttpStatus.BAD_REQUEST,
      );
    }

    // Re-run blockchain verification server-side right before approval!
    const { verification } = await this.verifyDeposit(dep.depositUid, meta);
    if (!verification.isValid || !verification.tokenAmount) {
      throw new AppException(
        'BLOCKCHAIN_VERIFICATION_FAILED',
        verification.failureReason || 'Blockchain verification failed. Deposit cannot be approved.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const authoritativeAmount = new Prisma.Decimal(verification.tokenAmount);
    const isWalletOnlyDeposit = String(dep.planCode || '').toUpperCase() === 'WALLET_ONLY';
    const allocateToInvestment = !isWalletOnlyDeposit;

    // Resolve active investment plan (selected plan or default active plan)
    const plan = isWalletOnlyDeposit
      ? null
      : dep.planCode
        ? await this.prisma.investmentPlan.findUnique({
            where: { code: dep.planCode },
          })
        : await this.prisma.investmentPlan.findFirst({
            where: { isActive: true, isArchived: false, isPaused: false },
            orderBy: { minAmount: 'asc' },
          });

    const durationDays = plan?.durationDays ?? 30;
    const interestModel = plan?.interestModel ?? InterestCalculationModel.PERCENTAGE;
    const interestRate = plan?.interestRate ?? new Prisma.Decimal('5.0000');

    const result = await this.prisma.$transaction(async (tx) => {
      // Lock deposit row to prevent race-condition double approvals
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM deposits WHERE id = ${dep.id} FOR UPDATE`;
      }

      const freshDep = await tx.deposit.findUniqueOrThrow({
        where: { id: dep.id },
      });
      if (freshDep.status === DepositStatus.APPROVED) {
        throw new AppException(
          'DEPOSIT_ALREADY_PROCESSED',
          'This deposit has already been processed.',
          HttpStatus.CONFLICT,
        );
      }

      this.depositStateService.assertTransition(freshDep.status, DepositStatus.APPROVED);

      const now = new Date();
      const updatedDeposit = await tx.deposit.update({
        where: { id: dep.id },
        data: {
          status: DepositStatus.APPROVED,
          verifiedAmount: authoritativeAmount,
          reviewedAt: now,
          reviewedById: meta.adminId,
        },
      });

      const ledgerEntry = await this.ledgerService.recordApprovedDeposit(tx, {
        userId: dep.userId,
        amount: authoritativeAmount,
        depositUid: dep.depositUid,
        idempotencyKey: `deposit:approve:${dep.id}`,
        allocateToInvestment,
        adminId: meta.adminId,
        description: `Approved BEP-20 USDT deposit ${dep.depositUid} (Tx ${verification.transactionHash.slice(
          0,
          12,
        )}...)`,
      });

      let investment: Awaited<ReturnType<typeof tx.investment.create>> | null = null;
      if (allocateToInvestment) {
        const investmentUid = await nextReadableUid(tx, 'INV', true);
        const maturityDate = new Date(now.getTime() + durationDays * 86400_000);
        const termsSnapshot = plan
          ? {
              code: plan.code,
              name: plan.name,
              durationDays: plan.durationDays,
              interestModel: plan.interestModel,
              interestRate: plan.interestRate.toString(),
              indicativeMinRate: plan.indicativeMinRate?.toString() ?? null,
              indicativeMaxRate: plan.indicativeMaxRate?.toString() ?? null,
              maxCumulativeYieldRate: plan.maxCumulativeYieldRate?.toString() ?? null,
              yieldCreditPolicy: plan.yieldCreditPolicy,
              yieldSchedule: (plan as any).yieldSchedule || 'WEEKDAYS_ONLY',
              minProfitWithdrawal: plan.minProfitWithdrawal?.toString() ?? '10.00000000',
              termsText: plan.termsText || null,
            }
          : null;

        investment = await tx.investment.create({
          data: {
            investmentUid,
            userId: dep.userId,
            depositId: dep.id,
            planId: plan?.id || null,
            principalAmount: authoritativeAmount,
            asset: 'USDT',
            startDate: now,
            maturityDate,
            interestModel,
            interestRate,
            yieldSchedule: (plan as any)?.yieldSchedule || 'WEEKDAYS_ONLY',
            interestAmount: new Prisma.Decimal(0),
            termsSnapshot: termsSnapshot
              ? (termsSnapshot as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            status: InvestmentStatus.ACTIVE,
          },
        });
        await seedScheduleRowsForInvestment(tx, investment, plan || { durationDays, interestRate });
      }

      await this.auditService.record(
        {
          adminId: meta.adminId,
          actorRole: meta.adminRole,
          action: AuditAction.DEPOSIT_APPROVED,
          targetType: 'DEPOSIT',
          targetId: dep.depositUid,
          oldValue: { status: freshDep.status },
          newValue: {
            status: DepositStatus.APPROVED,
            verifiedAmount: authoritativeAmount.toFixed(2),
            ledgerUid: ledgerEntry.ledgerUid,
            investmentUid: investment?.investmentUid || null,
            destination: allocateToInvestment ? 'VAULT_LOCKED' : 'AVAILABLE_PRINCIPAL',
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      await this.notificationsService.notifyUser(
        {
          userId: dep.userId,
          eventType: NotificationEventType.DEPOSIT_APPROVED,
          title: 'Deposit Approved & Credited',
          message: investment
            ? `Your deposit ${dep.depositUid} (${authoritativeAmount.toFixed(
                2,
              )} USDT) has been verified on BNB Smart Chain and locked into vault ${investment.investmentUid}.`
            : `Your deposit ${dep.depositUid} (${authoritativeAmount.toFixed(
                2,
              )} USDT) has been verified on BNB Smart Chain and credited to Available Balance.`,
          metadata: {
            depositUid: dep.depositUid,
            ledgerUid: ledgerEntry.ledgerUid,
          },
        },
        tx,
      );

      if (investment) {
        await this.notificationsService.notifyUser(
          {
            userId: dep.userId,
            eventType: NotificationEventType.INVESTMENT_ACTIVATED,
            title: 'Investment Position Activated',
            message: `Investment ${investment.investmentUid} is now active with ${authoritativeAmount.toFixed(
              2,
            )} USDT principal.`,
            metadata: { investmentUid: investment.investmentUid },
          },
          tx,
        );
      }

      return {
        deposit: updatedDeposit,
        ledgerEntry,
        investment,
      };
    });
    invalidateUserPortfolioCache(dep.userId);
    return result;
  }

  async rejectDeposit(uidOrId: string, reason: string, meta: AdminRequestMeta) {
    const dep = await this.getDepositDetail(uidOrId);
    if (dep.status === DepositStatus.APPROVED || dep.status === DepositStatus.REJECTED) {
      throw new AppException(
        'DEPOSIT_ALREADY_PROCESSED',
        'This deposit has already been finalized.',
        HttpStatus.CONFLICT,
      );
    }

    this.depositStateService.assertTransition(dep.status, DepositStatus.REJECTED);

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.deposit.update({
        where: { id: dep.id },
        data: {
          status: DepositStatus.REJECTED,
          rejectionReason: reason.trim(),
          reviewedAt: new Date(),
          reviewedById: meta.adminId,
        },
      });

      await this.auditService.record(
        {
          adminId: meta.adminId,
          actorRole: meta.adminRole,
          action: AuditAction.DEPOSIT_REJECTED,
          targetType: 'DEPOSIT',
          targetId: dep.depositUid,
          oldValue: { status: dep.status },
          newValue: { status: DepositStatus.REJECTED, reason: reason.trim() },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      await this.notificationsService.notifyUser(
        {
          userId: dep.userId,
          eventType: NotificationEventType.DEPOSIT_REJECTED,
          title: 'Deposit Rejected',
          message: `Deposit ${dep.depositUid} was not approved. Reason: ${reason.trim()}`,
          metadata: { depositUid: dep.depositUid },
        },
        tx,
      );

      return updated;
    });
    invalidateUserPortfolioCache(dep.userId);
    return result;
  }

  async getYieldPlanOverview(rawQuery: Record<string, unknown> = {}) {
    return getAdminYieldPlanOverview(this.prisma, rawQuery);
  }

  async getAutomatedYieldOverview() {
    return getAdminAutomatedYieldOverview(this.prisma);
  }

  private getYieldCallbacks() {
    return {
      nextReadableUid,
      lockUserWallet: (tx: Prisma.TransactionClient, userId: string, asset = 'USDT') =>
        this.ledgerService.lockUserWallet(tx, userId, asset),
      recordAudit: (
        params: {
          adminId?: string | null;
          actorRole?: string | null;
          action: string;
          targetType: string;
          targetId: string;
          oldValue?: unknown;
          newValue?: unknown;
          ipAddress?: string | null;
          userAgent?: string | null;
          requestId?: string | null;
        },
        tx?: Prisma.TransactionClient,
      ) =>
        this.auditService.record(
          {
            adminId: params.adminId ?? undefined,
            actorRole: params.actorRole ?? 'SYSTEM_SCHEDULER',
            action: params.action as AuditAction,
            targetType: params.targetType,
            targetId: params.targetId,
            oldValue: params.oldValue,
            newValue: params.newValue,
            ipAddress: params.ipAddress ?? undefined,
            userAgent: params.userAgent ?? undefined,
            requestId: params.requestId ?? undefined,
          },
          tx,
        ),
      notifyUser: (
        params: {
          userId: string;
          eventType: string;
          title: string;
          message: string;
          metadata?: Record<string, unknown>;
        },
        tx?: Prisma.TransactionClient,
      ) =>
        this.notificationsService.notifyUser(
          {
            userId: params.userId,
            eventType: params.eventType as NotificationEventType,
            title: params.title,
            message: params.message,
            metadata: params.metadata,
          },
          tx,
        ),
    };
  }

  async backfillYieldSchedules() {
    return backfillAndNormalizeYieldSchedules(this.prisma, this.getYieldCallbacks());
  }

  async reconcileLegacyYieldMigration(dryRun: boolean, meta: AdminRequestMeta) {
    return migrateAndReconcileInvestments(this.prisma, this.getYieldCallbacks(), {
      dryRun,
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      meta: {
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
    });
  }

  async getInvestmentCompleteSchedule(
    uidOrId: string,
    query: { status?: string; dateFrom?: string; dateTo?: string } = {},
  ) {
    const detail = await buildCompleteInvestmentScheduleView(this.prisma, uidOrId, query);
    if (!detail) {
      throw new NotFoundException({
        code: 'INVESTMENT_NOT_FOUND',
        message: 'Investment not found.',
      });
    }
    return detail;
  }

  async listInvestments(rawQuery: Record<string, unknown> = {}, res?: Response) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: [
        'createdAt',
        'startDate',
        'principalAmount',
        'maturityDate',
        'interestAmount',
        'status',
      ],
    });
    const where = buildAdminInvestmentWhere(pq, rawQuery);
    const planCodeFilter = String(rawQuery.planCode || '')
      .trim()
      .toUpperCase();

    const includeObj = {
      user: {
        select: {
          publicUid: true,
          name: true,
          email: true,
          wallets: {
            where: { asset: 'USDT' },
            select: {
              availableBalance: true,
              availableProfit: true,
              lockedBalance: true,
              investedBalance: true,
            },
          },
        },
      },
      plan: true,
      deposit: {
        select: { depositUid: true, requestedAmount: true, verifiedAmount: true },
      },
      interestRecords: { orderBy: { creditedAt: 'desc' as const } },
      dailySchedules: {
        orderBy: { dayNumber: 'asc' as const },
        select: {
          id: true,
          dayNumber: true,
          scheduledDate: true,
          scheduledRate: true,
          scheduledAmount: true,
          entryType: true,
          status: true,
          settledAt: true,
        },
      },
    };

    if (!pq.isPaginated && !pq.isPdfExport) {
      return this.prisma.investment.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        include: includeObj,
      });
    }

    const total = await this.prisma.investment.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await this.prisma.investment.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: includeObj,
    });

    if (pq.isPdfExport && res) {
      const filters: string[] = [];
      if (planCodeFilter && planCodeFilter !== 'ALL') filters.push(`Vault=${planCodeFilter}`);
      if (pq.status) filters.push(`Status=${pq.status}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Investment Vault Positions Report',
        subtitle: 'Platform Locked Vault Capital & Accrued Yield',
        reportType: 'ADMIN_INVESTMENT_POSITIONS',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: filters,
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: 'navrix-admin-investments',
        columns: [
          { header: 'Investment ID', width: 95, value: (r) => r.investmentUid },
          { header: 'Investor', width: 115, value: (r) => `${r.user.name} (${r.user.publicUid})` },
          { header: 'Vault Plan', width: 120, value: (r) => r.plan?.name || 'Vault' },
          {
            header: 'Principal',
            width: 82,
            align: 'right',
            value: (r) => formatPdfAmount(r.principalAmount, r.asset || 'USDT'),
          },
          {
            header: 'Yield',
            width: 82,
            align: 'right',
            value: (r) => `+${formatPdfAmount(r.interestAmount, 'USDT')}`,
          },
          { header: 'Maturity', width: 95, value: (r) => formatPdfTimestampUtc(r.maturityDate) },
          { header: 'Status', width: 75, value: (r) => r.status },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-admin-investments-report');
      return { __rawStream: true };
    }

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }

  async listInterestRecords(rawQuery: Record<string, unknown> = {}, res?: Response) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'creditedAt',
      allowedSortFields: ['creditedAt', 'amount', 'periodKey'],
    });
    const where: Prisma.InterestRecordWhereInput = {};
    if (pq.q) {
      where.OR = [
        { interestUid: { contains: pq.q } },
        { periodKey: { contains: pq.q } },
        { investment: { is: { investmentUid: { contains: pq.q } } } },
        { user: { is: { name: { contains: pq.q } } } },
        { user: { is: { publicUid: { contains: pq.q } } } },
        { user: { is: { email: { contains: pq.q } } } },
      ];
    }
    const createdRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (createdRange) where.creditedAt = createdRange;
    applyInterestRecordPlanFilter(where, rawQuery);

    const total = await this.prisma.interestRecord.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await this.prisma.interestRecord.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: {
        user: { select: { publicUid: true, name: true, email: true } },
        investment: { select: { investmentUid: true, principalAmount: true } },
      },
    });

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Yield Distribution History Report',
        subtitle: 'Platform-Wide Manual Profit Credits Audit',
        reportType: 'ADMIN_YIELD_DISTRIBUTION',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: pq.q ? [`Search="${pq.q}"`] : [],
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: 'navrix-admin-yield-history',
        columns: [
          { header: 'Interest ID', width: 95, value: (r) => r.interestUid },
          { header: 'Investor', width: 110, value: (r) => `${r.user.name} (${r.user.publicUid})` },
          { header: 'Vault Ref', width: 95, value: (r) => r.investment.investmentUid },
          { header: 'Period Key', width: 90, value: (r) => r.periodKey },
          {
            header: 'Model / Rate',
            width: 85,
            value: (r) => `${r.calculationModel} (${Number(r.rateApplied).toFixed(2)})`,
          },
          {
            header: 'Credited',
            width: 85,
            align: 'right',
            value: (r) => `+${formatPdfAmount(r.amount, 'USDT')}`,
          },
          { header: 'Credited At', width: 105, value: (r) => formatPdfTimestampUtc(r.creditedAt) },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-yield-distribution-report');
      return { __rawStream: true };
    }

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }

  async previewNextVaultCode() {
    const nextCode = await peekNextVaultCode(this.prisma);
    return { nextCode };
  }

  async getVaultWalletAssets() {
    return getActiveWalletAssetsSummary(this.prisma);
  }

  async listInvestmentPlans(includeArchived = false) {
    const [plans, grouped, investorRows] = await Promise.all([
      this.prisma.investmentPlan.findMany({
        where: includeArchived ? undefined : { isArchived: false },
        orderBy: [{ isActive: 'desc' }, { durationDays: 'asc' }, { minAmount: 'asc' }],
        include: { _count: { select: { investments: true } } },
      }),
      this.prisma.investment.groupBy({
        by: ['planId', 'status'],
        _count: { id: true },
        _sum: { principalAmount: true, interestAmount: true },
      }),
      this.prisma.investment.findMany({
        where: {
          planId: { not: null },
          status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] },
        },
        distinct: ['planId', 'userId'],
        select: { planId: true, userId: true },
      }),
    ]);

    const activeInvestorsByPlan: Record<string, number> = {};
    for (const r of investorRows) {
      if (!r.planId) continue;
      activeInvestorsByPlan[r.planId] = (activeInvestorsByPlan[r.planId] || 0) + 1;
    }

    const statsByPlan: Record<
      string,
      {
        activeCount: number;
        activeInvestors: number;
        totalCount: number;
        activePrincipal: string;
        totalInterest: string;
      }
    > = {};
    for (const row of grouped) {
      if (!row.planId) continue;
      if (!statsByPlan[row.planId]) {
        statsByPlan[row.planId] = {
          activeCount: 0,
          activeInvestors: activeInvestorsByPlan[row.planId] || 0,
          totalCount: 0,
          activePrincipal: '0.00',
          totalInterest: '0.00',
        };
      }
      statsByPlan[row.planId].totalCount += row._count.id;
      statsByPlan[row.planId].totalInterest = new Prisma.Decimal(
        statsByPlan[row.planId].totalInterest,
      )
        .plus(row._sum.interestAmount || 0)
        .toFixed(2);
      if (row.status === InvestmentStatus.ACTIVE || row.status === InvestmentStatus.MATURED) {
        statsByPlan[row.planId].activeCount += row._count.id;
        statsByPlan[row.planId].activePrincipal = new Prisma.Decimal(
          statsByPlan[row.planId].activePrincipal,
        )
          .plus(row._sum.principalAmount || 0)
          .toFixed(2);
      }
    }

    return plans.map((p) => ({
      ...p,
      stats: statsByPlan[p.id] || {
        activeCount: 0,
        activeInvestors: activeInvestorsByPlan[p.id] || 0,
        totalCount: p._count.investments,
        activePrincipal: '0.00',
        totalInterest: '0.00',
      },
    }));
  }

  async createOrUpsertInvestmentPlan(dto: Record<string, any>, meta: AdminRequestMeta) {
    try {
      const requestedCode = String(dto.code || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');
      if (requestedCode) {
        if (requestedCode.length < 3) {
          throw new AppException(
            'VALIDATION_ERROR',
            'Vault code must be at least 3 alphanumeric characters.',
            HttpStatus.BAD_REQUEST,
          );
        }
        const existing = await this.prisma.investmentPlan.findUnique({
          where: { code: requestedCode },
        });
        if (existing) {
          throw new AppException(
            'DUPLICATE_VAULT_CODE',
            `Vault code "${requestedCode}" already exists.`,
            HttpStatus.CONFLICT,
          );
        }
      }

      const assetNetwork = await resolveAndValidatePlanAssetNetwork(this.prisma, {
        supportedAssets: dto.supportedAssets,
        supportedNetworks: dto.supportedNetworks,
        isUpdate: false,
      });
      const data = buildSimplifiedPlanFields(dto, assetNetwork);
      const plan = await this.prisma.$transaction(async (tx) => {
        const finalCode = requestedCode || (await generateNextVaultCode(tx));
        return tx.investmentPlan.create({
          data: { code: finalCode, ...data },
        });
      });

      await this.auditService.record({
        adminId: meta.adminId,
        actorRole: meta.adminRole,
        action: AuditAction.INVESTMENT_PLAN_UPDATED,
        targetType: 'INVESTMENT_PLAN',
        targetId: plan.code,
        newValue: {
          name: plan.name,
          durationDays: plan.durationDays,
          supportedAssets: plan.supportedAssets,
          supportedNetworks: plan.supportedNetworks,
          isActive: plan.isActive,
          isPaused: plan.isPaused,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      return plan;
    } catch (err) {
      if (err instanceof VaultValidationError) {
        throw new AppException(err.code, err.message, err.statusCode);
      }
      throw err;
    }
  }

  async updateInvestmentPlan(code: string, dto: Record<string, any>, meta: AdminRequestMeta) {
    try {
      const cleanCode = code.trim().toUpperCase();
      const existing = await this.prisma.investmentPlan.findUnique({ where: { code: cleanCode } });
      if (!existing) {
        throw new AppException(
          'INVESTMENT_PLAN_NOT_FOUND',
          `Vault plan "${cleanCode}" not found.`,
          HttpStatus.NOT_FOUND,
        );
      }
      const assetNetwork = await resolveAndValidatePlanAssetNetwork(this.prisma, {
        supportedAssets: dto.supportedAssets,
        supportedNetworks: dto.supportedNetworks,
        existingAsset: existing.supportedAssets,
        existingNetwork: existing.supportedNetworks,
        isUpdate: true,
      });
      const data = buildSimplifiedPlanFields(dto, assetNetwork, existing);
      const updated = await this.prisma.investmentPlan.update({
        where: { code: cleanCode },
        data,
      });
      await this.auditService.record({
        adminId: meta.adminId,
        actorRole: meta.adminRole,
        action: AuditAction.INVESTMENT_PLAN_UPDATED,
        targetType: 'INVESTMENT_PLAN',
        targetId: cleanCode,
        oldValue: {
          durationDays: existing.durationDays,
          interestRate: existing.interestRate.toString(),
          isActive: existing.isActive,
          isPaused: existing.isPaused,
        },
        newValue: {
          durationDays: updated.durationDays,
          interestRate: updated.interestRate.toString(),
          isActive: updated.isActive,
          isPaused: updated.isPaused,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      return updated;
    } catch (err) {
      if (err instanceof VaultValidationError) {
        throw new AppException(err.code, err.message, err.statusCode);
      }
      throw err;
    }
  }

  async updateInvestmentPlanStatus(
    code: string,
    body: { isActive?: boolean; isPaused?: boolean; isArchived?: boolean },
    meta: AdminRequestMeta,
  ) {
    const cleanCode = code.trim().toUpperCase();
    const existing = await this.prisma.investmentPlan.findUnique({ where: { code: cleanCode } });
    if (!existing) {
      throw new AppException(
        'INVESTMENT_PLAN_NOT_FOUND',
        `Vault plan "${cleanCode}" was not found.`,
        HttpStatus.NOT_FOUND,
      );
    }
    const updated = await this.prisma.investmentPlan.update({
      where: { code: cleanCode },
      data: {
        isActive: body.isActive !== undefined ? body.isActive : existing.isActive,
        isPaused: body.isPaused !== undefined ? body.isPaused : existing.isPaused,
        isArchived: body.isArchived !== undefined ? body.isArchived : existing.isArchived,
      },
    });
    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: updated.isArchived
        ? AuditAction.INVESTMENT_PLAN_ARCHIVED
        : AuditAction.INVESTMENT_PLAN_UPDATED,
      targetType: 'INVESTMENT_PLAN',
      targetId: cleanCode,
      oldValue: { isActive: existing.isActive, isPaused: existing.isPaused },
      newValue: {
        isActive: updated.isActive,
        isPaused: updated.isPaused,
        isArchived: updated.isArchived,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return updated;
  }

  async archiveOrDeletePlan(code: string, hardDelete: boolean, meta: AdminRequestMeta) {
    const cleanCode = code.trim().toUpperCase();
    const existing = await this.prisma.investmentPlan.findUnique({
      where: { code: cleanCode },
      include: { _count: { select: { investments: true } } },
    });
    if (!existing) {
      throw new AppException(
        'INVESTMENT_PLAN_NOT_FOUND',
        `Vault "${cleanCode}" not found.`,
        HttpStatus.NOT_FOUND,
      );
    }
    if (hardDelete && existing._count.investments > 0) {
      throw new AppException(
        'PLAN_HAS_INVESTMENTS',
        `Vault "${cleanCode}" has ${existing._count.investments} active/historical contract(s) and cannot be hard-deleted.`,
        HttpStatus.CONFLICT,
      );
    }
    if (hardDelete && existing._count.investments === 0) {
      await this.prisma.investmentPlan.delete({ where: { code: cleanCode } });
      await this.auditService.record({
        adminId: meta.adminId,
        actorRole: meta.adminRole,
        action: AuditAction.INVESTMENT_PLAN_ARCHIVED,
        targetType: 'INVESTMENT_PLAN',
        targetId: cleanCode,
        oldValue: { deleted: true },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      return { code: cleanCode, deleted: true };
    }
    const archived = await this.prisma.investmentPlan.update({
      where: { code: cleanCode },
      data: { isArchived: true, isActive: false, isPaused: true },
    });
    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: AuditAction.INVESTMENT_PLAN_ARCHIVED,
      targetType: 'INVESTMENT_PLAN',
      targetId: cleanCode,
      newValue: { isArchived: true },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return archived;
  }

  async processDueInvestmentMaturities() {
    const now = new Date();
    const dueActive = await this.prisma.investment.findMany({
      where: {
        OR: [
          { status: InvestmentStatus.ACTIVE, maturityDate: { lte: now } },
          { status: InvestmentStatus.MATURED, principalReleasedAt: null },
        ],
      },
      select: { id: true, investmentUid: true, userId: true, principalAmount: true },
      take: 50,
    });
    const runtime = dueActive.length > 0 ? await this.settingsService.getRuntimeSettings() : null;
    let maturedCount = 0;
    let releasedCount = 0;

    for (const item of dueActive) {
      if (runtime?.autoReleaseMaturedPrincipal !== false) {
        const res = await this.prisma.$transaction(async (tx) => {
          const rel = await this.ledgerService.releaseMaturedPrincipal(tx, {
            investmentId: item.id,
          });
          if (!rel.alreadyReleased) {
            await this.auditService.record(
              {
                actorRole: 'SYSTEM',
                action: AuditAction.PRINCIPAL_RELEASED,
                targetType: 'INVESTMENT',
                targetId: item.investmentUid,
                newValue: {
                  status: InvestmentStatus.COMPLETED,
                  principalReleased: item.principalAmount.toFixed(2),
                  reason: 'Automatic UTC Maturity Principal Release',
                },
              },
              tx,
            );
            await this.notificationsService.notifyUser(
              {
                userId: item.userId,
                eventType: NotificationEventType.PRINCIPAL_RELEASED,
                title: 'Vault Maturity — Principal Released',
                message: `Your investment ${item.investmentUid} has matured. ${item.principalAmount.toFixed(2)} USDT principal has been released to your Available Balance.`,
                metadata: { investmentUid: item.investmentUid },
              },
              tx,
            );
          }
          return rel;
        });
        if (!res.alreadyReleased) {
          maturedCount += 1;
          releasedCount += 1;
        }
      } else {
        await this.prisma.investment.updateMany({
          where: { id: item.id, status: InvestmentStatus.ACTIVE },
          data: { status: InvestmentStatus.MATURED, maturedAt: now },
        });
        maturedCount += 1;
      }
    }
    return { maturedCount, releasedCount };
  }

  async releaseInvestmentPrincipal(uidOrId: string, meta: AdminRequestMeta, reason?: string) {
    const inv = await this.prisma.investment.findFirst({
      where: { OR: [{ investmentUid: uidOrId }, { id: uidOrId }] },
    });
    if (!inv) {
      throw new AppException(
        'INVESTMENT_NOT_FOUND',
        'Investment record not found.',
        HttpStatus.NOT_FOUND,
      );
    }

    const res = await this.prisma.$transaction(async (tx) => {
      const releaseRes = await this.ledgerService.releaseMaturedPrincipal(tx, {
        investmentId: inv.id,
        adminId: meta.adminId,
      });

      if (!releaseRes.alreadyReleased) {
        await this.auditService.record(
          {
            adminId: meta.adminId,
            actorRole: meta.adminRole,
            action: AuditAction.PRINCIPAL_RELEASED,
            targetType: 'INVESTMENT',
            targetId: inv.investmentUid,
            oldValue: { status: inv.status },
            newValue: {
              status: InvestmentStatus.COMPLETED,
              principalReleased: inv.principalAmount.toFixed(2),
              reason: reason || 'Admin Principal Release',
            },
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );
        await this.notificationsService.notifyUser(
          {
            userId: inv.userId,
            eventType: NotificationEventType.PRINCIPAL_RELEASED,
            title: 'Vault Principal Released',
            message: `Your matured principal of ${inv.principalAmount.toFixed(2)} USDT from ${inv.investmentUid} is now unlocked in Available Balance.`,
            metadata: { investmentUid: inv.investmentUid },
          },
          tx,
        );
      }

      return releaseRes;
    });

    return res;
  }

  async cancelInvestment(uidOrId: string, reason: string, meta: AdminRequestMeta) {
    const inv = await this.prisma.investment.findFirst({
      where: { OR: [{ investmentUid: uidOrId }, { id: uidOrId }] },
    });
    if (!inv) {
      throw new AppException(
        'INVESTMENT_NOT_FOUND',
        'Investment record not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (inv.status !== InvestmentStatus.ACTIVE && inv.status !== InvestmentStatus.PENDING) {
      throw new AppException(
        'INVESTMENT_CANNOT_CANCEL',
        `Cannot cancel investment in status ${inv.status}.`,
        HttpStatus.CONFLICT,
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM investments WHERE id = ${inv.id} FOR UPDATE`;
      }
      const fresh = await tx.investment.findUniqueOrThrow({ where: { id: inv.id } });
      if (
        fresh.status === InvestmentStatus.CANCELLED ||
        fresh.status === InvestmentStatus.COMPLETED
      ) {
        throw new AppException(
          'INVESTMENT_ALREADY_FINALIZED',
          'Investment already finalized.',
          HttpStatus.CONFLICT,
        );
      }

      if (fresh.status === InvestmentStatus.ACTIVE) {
        const wallet = await this.ledgerService.lockUserWallet(tx, fresh.userId, 'USDT');
        const totalEquity = wallet.availableBalance
          .plus(wallet.lockedBalance)
          .plus(wallet.investedBalance);
        const principal = fresh.principalAmount;
        const debitUid = await nextReadableUid(tx, 'LED', true);
        await tx.ledgerEntry.create({
          data: {
            ledgerUid: debitUid,
            userId: fresh.userId,
            walletId: wallet.id,
            transactionType: LedgerTransactionType.PRINCIPAL_RELEASE,
            direction: LedgerDirection.DEBIT,
            asset: 'USDT',
            amount: principal,
            balanceBefore: totalEquity,
            balanceAfter: totalEquity.minus(principal),
            referenceType: 'INVESTMENT_CANCEL',
            referenceId: fresh.investmentUid,
            idempotencyKey: `investment:cancel:debit:${fresh.id}`,
            description: `Admin cancelled vault lock ${fresh.investmentUid} (${reason})`,
            createdById: meta.adminId,
          },
        });
        const creditUid = await nextReadableUid(tx, 'LED', true);
        await tx.ledgerEntry.create({
          data: {
            ledgerUid: creditUid,
            userId: fresh.userId,
            walletId: wallet.id,
            transactionType: LedgerTransactionType.PRINCIPAL_RELEASE,
            direction: LedgerDirection.CREDIT,
            asset: 'USDT',
            amount: principal,
            balanceBefore: totalEquity.minus(principal),
            balanceAfter: totalEquity,
            referenceType: 'INVESTMENT_CANCEL',
            referenceId: fresh.investmentUid,
            idempotencyKey: `investment:cancel:credit:${fresh.id}`,
            description: `Returned cancelled vault principal (+${principal.toFixed(2)} USDT)`,
            createdById: meta.adminId,
          },
        });
        await tx.wallet.update({
          where: { id: wallet.id },
          data: {
            investedBalance: Prisma.Decimal.max(
              new Prisma.Decimal(0),
              wallet.investedBalance.minus(principal),
            ),
            availableBalance: wallet.availableBalance.plus(principal),
            version: { increment: 1 },
          },
        });
      }

      const cancelled = await tx.investment.update({
        where: { id: fresh.id },
        data: {
          status: InvestmentStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelReason: reason,
        },
      });
      await this.auditService.record(
        {
          adminId: meta.adminId,
          actorRole: meta.adminRole,
          action: AuditAction.INVESTMENT_CANCELLED,
          targetType: 'INVESTMENT',
          targetId: fresh.investmentUid,
          oldValue: { status: fresh.status },
          newValue: { status: InvestmentStatus.CANCELLED, reason },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );
      return cancelled;
    });
    invalidateUserPortfolioCache(inv.userId);
    return result;
  }

  /**
   * Section 17: Admin-controlled Interest Calculation & Separate Ledger Credit.
   * Supports FIXED_AMOUNT, PERCENTAGE, DAILY, WEEKLY, MONTHLY, MATURITY.
   * Strictly prevents crediting the same (investmentId, periodKey) twice.
   */
  async creditInvestmentInterest(
    investmentUidOrId: string,
    dto: {
      calculationModel: InterestCalculationModel;
      rateOrAmount: number;
      periodKey: string;
      description?: string;
      allowPolicyOverride?: boolean;
      overrideReason?: string;
    },
    meta: AdminRequestMeta,
  ) {
    const inv = await this.prisma.investment.findFirst({
      where: {
        OR: [{ investmentUid: investmentUidOrId }, { id: investmentUidOrId }],
      },
      include: { plan: true },
    });

    if (!inv) {
      throw new AppException(
        'INVESTMENT_NOT_FOUND',
        'Investment record was not found.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (inv.status !== InvestmentStatus.ACTIVE) {
      throw new AppException(
        'INVESTMENT_NOT_ACTIVE',
        'Interest can only be credited to ACTIVE investment records.',
        HttpStatus.CONFLICT,
      );
    }

    const periodKey = dto.periodKey.trim().toUpperCase();
    const existingPeriod = await this.prisma.interestRecord.findUnique({
      where: {
        investmentId_periodKey: {
          investmentId: inv.id,
          periodKey,
        },
      },
    });

    if (existingPeriod) {
      throw new AppException(
        'DUPLICATE_INTEREST_PERIOD',
        `Interest for period "${periodKey}" has already been credited to ${inv.investmentUid}.`,
        HttpStatus.CONFLICT,
      );
    }

    const rateOrAmountDec = new Prisma.Decimal(dto.rateOrAmount.toFixed(8));
    let calculatedInterest: Prisma.Decimal;

    switch (dto.calculationModel) {
      case InterestCalculationModel.FIXED_AMOUNT:
        calculatedInterest = rateOrAmountDec;
        break;
      case InterestCalculationModel.DAILY:
        calculatedInterest = inv.principalAmount.mul(rateOrAmountDec).div(100);
        break;
      case InterestCalculationModel.WEEKLY:
      case InterestCalculationModel.MONTHLY:
      case InterestCalculationModel.MATURITY:
      case InterestCalculationModel.PERCENTAGE:
      default:
        calculatedInterest = inv.principalAmount.mul(rateOrAmountDec).div(100);
        break;
    }

    calculatedInterest = new Prisma.Decimal(calculatedInterest.toFixed(8));
    if (calculatedInterest.lte(0)) {
      throw new AppException(
        'INVALID_INTEREST_RESULT',
        'Calculated interest must be strictly positive.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const snap = (inv.termsSnapshot || {}) as Record<string, unknown>;
    const capRateRaw = snap.maxCumulativeYieldRate ?? inv.plan?.maxCumulativeYieldRate;
    const allowOverride = Boolean(dto.allowPolicyOverride) && isMasterAdminRole(meta.adminRole);
    const overrideReason = dto.overrideReason?.trim() || '';

    if (capRateRaw !== null && capRateRaw !== undefined && Number(capRateRaw) > 0) {
      const capDec = new Prisma.Decimal(Number(capRateRaw).toFixed(4));
      const maxTotalYield = inv.principalAmount.mul(capDec).div(100);
      const projectedTotalYield = inv.interestAmount.plus(calculatedInterest);
      if (projectedTotalYield.gt(maxTotalYield)) {
        if (!allowOverride) {
          throw new AppException(
            'CUMULATIVE_YIELD_CAP_EXCEEDED',
            `Crediting +${calculatedInterest.toFixed(2)} USDT pushes cumulative yield (${projectedTotalYield.toFixed(2)} USDT) past the plan cap of ${capDec.toFixed(2)}% (${maxTotalYield.toFixed(2)} USDT).`,
            HttpStatus.UNPROCESSABLE_ENTITY,
          );
        }
        if (overrideReason.length < 5) {
          throw new AppException(
            'OVERRIDE_REASON_REQUIRED',
            'Master Admin yield policy override requires an audit reason (min 5 characters).',
            HttpStatus.BAD_REQUEST,
          );
        }
      }
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const ledgerEntry = await this.ledgerService.recordInterestCredit(tx, {
          userId: inv.userId,
          amount: calculatedInterest,
          investmentUid: inv.investmentUid,
          idempotencyKey: `interest:${inv.id}:${periodKey}`,
          adminId: meta.adminId,
          description:
            dto.description?.trim() || `Interest credit (${periodKey}) for ${inv.investmentUid}`,
        });

        const interestUid = await nextReadableUid(tx, 'INT', true);
        const interestRecord = await tx.interestRecord.create({
          data: {
            interestUid,
            investmentId: inv.id,
            userId: inv.userId,
            periodKey,
            calculationModel: dto.calculationModel,
            rateApplied: new Prisma.Decimal(dto.rateOrAmount.toFixed(4)),
            principalSnapshot: inv.principalAmount,
            amount: calculatedInterest,
            ledgerEntryId: ledgerEntry.id,
            status: 'CREDITED',
            description: dto.description?.trim() || null,
            createdById: meta.adminId,
          },
        });

        await tx.investment.update({
          where: { id: inv.id },
          data: {
            interestAmount: inv.interestAmount.plus(calculatedInterest),
          },
        });

        await this.auditService.record(
          {
            adminId: meta.adminId,
            actorRole: meta.adminRole,
            action: AuditAction.INTEREST_CREATED,
            targetType: 'INVESTMENT',
            targetId: inv.investmentUid,
            newValue: {
              interestUid,
              periodKey,
              calculationModel: dto.calculationModel,
              amount: calculatedInterest.toFixed(2),
              ledgerUid: ledgerEntry.ledgerUid,
            },
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        await this.notificationsService.notifyUser(
          {
            userId: inv.userId,
            eventType: NotificationEventType.INTEREST_CREDITED,
            title: 'Yield / Interest Credited',
            message: `+${calculatedInterest.toFixed(
              2,
            )} USDT interest credited to your available balance for ${
              inv.investmentUid
            } (${periodKey}).`,
            metadata: {
              investmentUid: inv.investmentUid,
              interestUid,
              periodKey,
            },
          },
          tx,
        );

        return { interestRecord, ledgerEntry };
      });
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        throw new AppException(
          'DUPLICATE_INTEREST_PERIOD',
          `Interest for period "${periodKey}" has already been credited to ${inv.investmentUid}.`,
          HttpStatus.CONFLICT,
        );
      }
      throw err;
    }
  }

  async getWithdrawalsSummary() {
    const groups = await this.prisma.withdrawal.groupBy({
      by: ['status'],
      _count: { id: true },
      _sum: { amount: true, netAmount: true },
    });

    const summary = {
      pendingCount: 0,
      approvedCount: 0,
      processingCount: 0,
      paidCount: 0,
      rejectedCount: 0,
      failedCount: 0,
      totalCount: 0,
      pendingAmountUsdt: '0.00000000',
      approvedAmountUsdt: '0.00000000',
      processingAmountUsdt: '0.00000000',
      paidAmountUsdt: '0.00000000',
      rejectedAmountUsdt: '0.00000000',
      failedAmountUsdt: '0.00000000',
      totalAmountUsdt: '0.00000000',
      totalNetAmountUsdt: '0.00000000',
    };

    let totalGross = new Prisma.Decimal(0);
    let totalNet = new Prisma.Decimal(0);

    for (const g of groups) {
      const count = g._count.id;
      const netSum = g._sum.netAmount ?? new Prisma.Decimal(0);
      const grossSum = g._sum.amount ?? new Prisma.Decimal(0);
      summary.totalCount += count;
      totalGross = totalGross.plus(grossSum);
      totalNet = totalNet.plus(netSum);

      switch (g.status) {
        case WithdrawalStatus.PENDING_REVIEW:
          summary.pendingCount = count;
          summary.pendingAmountUsdt = netSum.toFixed(8);
          break;
        case WithdrawalStatus.APPROVED:
          summary.approvedCount = count;
          summary.approvedAmountUsdt = netSum.toFixed(8);
          break;
        case WithdrawalStatus.PROCESSING:
          summary.processingCount = count;
          summary.processingAmountUsdt = netSum.toFixed(8);
          break;
        case WithdrawalStatus.COMPLETED:
          summary.paidCount = count;
          summary.paidAmountUsdt = netSum.toFixed(8);
          break;
        case WithdrawalStatus.REJECTED:
          summary.rejectedCount = count;
          summary.rejectedAmountUsdt = netSum.toFixed(8);
          break;
        case WithdrawalStatus.FAILED:
          summary.failedCount = count;
          summary.failedAmountUsdt = netSum.toFixed(8);
          break;
      }
    }

    summary.totalAmountUsdt = totalGross.toFixed(8);
    summary.totalNetAmountUsdt = totalNet.toFixed(8);
    return summary;
  }

  async listWithdrawals(rawQuery: Record<string, unknown> = {}, res?: Response) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'amount', 'netAmount', 'status', 'reviewedAt'],
    });
    const where: Prisma.WithdrawalWhereInput = {};
    if (pq.status && Object.values(WithdrawalStatus).includes(pq.status as WithdrawalStatus)) {
      where.status = pq.status as WithdrawalStatus;
    }
    if (pq.q) {
      where.OR = [
        { withdrawalUid: { contains: pq.q } },
        { destinationAddress: { contains: pq.q } },
        { transactionHash: { contains: pq.q } },
        { user: { is: { publicUid: { contains: pq.q } } } },
        { user: { is: { name: { contains: pq.q } } } },
        { user: { is: { email: { contains: pq.q } } } },
      ];
    }
    const createdRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (createdRange) where.createdAt = createdRange;

    const includeObj = {
      user: {
        select: {
          publicUid: true,
          name: true,
          email: true,
          payoutWalletAddress: true,
          payoutWalletUpdatedAt: true,
        },
      },
      admin: { select: { publicUid: true, name: true } },
    };

    if (!pq.isPaginated && !pq.isPdfExport) {
      const items = await this.prisma.withdrawal.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        include: includeObj,
      });
      return items.map((item) => ({
        ...item,
        walletVerified: Boolean(
          item.user?.payoutWalletAddress &&
          item.user.payoutWalletAddress.toLowerCase() === item.destinationAddress.toLowerCase(),
        ),
      }));
    }

    const total = await this.prisma.withdrawal.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const rawItems = await this.prisma.withdrawal.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: includeObj,
    });
    const items = rawItems.map((item) => ({
      ...item,
      walletVerified: Boolean(
        item.user?.payoutWalletAddress &&
        item.user.payoutWalletAddress.toLowerCase() === item.destinationAddress.toLowerCase(),
      ),
    }));

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Withdrawal Management Report',
        subtitle: 'Outbound USDT Payout Requests & Settlement Audit',
        reportType: 'ADMIN_WITHDRAWAL_REPORT',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: pq.status ? [`Status=${pq.status}`] : [],
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: 'navrix-admin-withdrawals',
        columns: [
          { header: 'Withdrawal ID', width: 92, value: (r) => r.withdrawalUid },
          { header: 'Customer', width: 105, value: (r) => `${r.user.name} (${r.user.publicUid})` },
          {
            header: 'Amount',
            width: 78,
            align: 'right',
            value: (r) => formatPdfAmount(r.amount, r.asset || 'USDT'),
          },
          { header: 'Destination Wallet', width: 140, value: (r) => r.destinationAddress },
          { header: 'Outbound Tx', width: 135, value: (r) => r.transactionHash || 'Pending' },
          { header: 'Status', width: 75, value: (r) => r.status },
          { header: 'Requested At', width: 95, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-admin-withdrawals-report');
      return { __rawStream: true };
    }

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }

  async approveWithdrawal(uidOrId: string, meta: AdminRequestMeta) {
    const w = await this.prisma.withdrawal.findFirst({
      where: { OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }] },
    });
    if (!w) {
      throw new AppException(
        'WITHDRAWAL_NOT_FOUND',
        'Withdrawal request was not found.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (!/^0x[a-fA-F0-9]{40}$/.test(w.destinationAddress)) {
      throw new AppException(
        'INVALID_DESTINATION_WALLET',
        'Withdrawal destination wallet address is invalid.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM withdrawals WHERE id = ${w.id} FOR UPDATE`;
      }
      const fresh = await tx.withdrawal.findUniqueOrThrow({ where: { id: w.id } });
      if (
        !canTransitionWithdrawalStatus(
          fresh.status as unknown as DomainWithdrawalStatus,
          DomainWithdrawalStatus.APPROVED,
        )
      ) {
        throw new AppException(
          'INVALID_WITHDRAWAL_TRANSITION',
          `Cannot approve withdrawal from status ${fresh.status}.`,
          HttpStatus.CONFLICT,
        );
      }

      const wallet = await this.ledgerService.lockUserWallet(tx, fresh.userId, 'USDT');
      if (wallet.lockedBalance.lt(fresh.amount)) {
        throw new AppException(
          'INSUFFICIENT_LOCKED_BALANCE',
          `Locked balance (${wallet.lockedBalance.toFixed(2)} USDT) is below withdrawal amount (${fresh.amount.toFixed(2)} USDT).`,
          HttpStatus.CONFLICT,
        );
      }

      return tx.withdrawal.update({
        where: { id: fresh.id },
        data: {
          status: WithdrawalStatus.APPROVED,
          adminId: meta.adminId,
          reviewedAt: new Date(),
        },
      });
    });

    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: AuditAction.WITHDRAWAL_APPROVED,
      targetType: 'WITHDRAWAL',
      targetId: w.withdrawalUid,
      oldValue: { status: w.status },
      newValue: { status: WithdrawalStatus.APPROVED },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    await this.notificationsService.notifyUser({
      userId: w.userId,
      eventType: NotificationEventType.WITHDRAWAL_APPROVED,
      title: 'Withdrawal Approved for Payout',
      message: `Your withdrawal ${w.withdrawalUid} (${w.amount.toFixed(
        2,
      )} USDT) has been approved and queued for on-chain settlement.`,
      metadata: { withdrawalUid: w.withdrawalUid },
    });

    return updated;
  }

  async rejectWithdrawal(uidOrId: string, reason: string, meta: AdminRequestMeta) {
    const w = await this.prisma.withdrawal.findFirst({
      where: { OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }] },
    });
    if (!w) {
      throw new AppException(
        'WITHDRAWAL_NOT_FOUND',
        'Withdrawal request was not found.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (
      !canTransitionWithdrawalStatus(
        w.status as unknown as DomainWithdrawalStatus,
        DomainWithdrawalStatus.REJECTED,
      )
    ) {
      throw new AppException(
        'INVALID_WITHDRAWAL_TRANSITION',
        `Cannot reject withdrawal in status ${w.status}.`,
        HttpStatus.CONFLICT,
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM withdrawals WHERE id = ${w.id} FOR UPDATE`;
      }
      const fresh = await tx.withdrawal.findUniqueOrThrow({
        where: { id: w.id },
      });
      if (
        fresh.status === WithdrawalStatus.REJECTED ||
        fresh.status === WithdrawalStatus.COMPLETED
      ) {
        throw new AppException(
          'WITHDRAWAL_ALREADY_FINALIZED',
          'This withdrawal has already been finalized.',
          HttpStatus.CONFLICT,
        );
      }

      // Unlock funds back to user's availableBalance and restore availableProfit
      await this.ledgerService.unlockRejectedWithdrawal(tx, {
        userId: w.userId,
        amount: w.amount,
        profitPortion: w.profitPortion || new Prisma.Decimal(0),
      });

      const updated = await tx.withdrawal.update({
        where: { id: w.id },
        data: {
          status: WithdrawalStatus.REJECTED,
          rejectionReason: reason.trim(),
          adminId: meta.adminId,
          reviewedAt: new Date(),
        },
      });

      await this.auditService.record(
        {
          adminId: meta.adminId,
          actorRole: meta.adminRole,
          action: AuditAction.WITHDRAWAL_REJECTED,
          targetType: 'WITHDRAWAL',
          targetId: w.withdrawalUid,
          oldValue: { status: fresh.status },
          newValue: { status: WithdrawalStatus.REJECTED, reason: reason.trim() },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      await this.notificationsService.notifyUser(
        {
          userId: w.userId,
          eventType: NotificationEventType.WITHDRAWAL_REJECTED,
          title: 'Withdrawal Rejected & Funds Unlocked',
          message: `Withdrawal ${w.withdrawalUid} was rejected (${reason.trim()}). ${w.amount.toFixed(
            2,
          )} USDT has been unlocked back to your available balance.`,
          metadata: { withdrawalUid: w.withdrawalUid },
        },
        tx,
      );

      return updated;
    });
    invalidateUserPortfolioCache(w.userId);
    return result;
  }

  async markWithdrawalProcessing(uidOrId: string, meta: AdminRequestMeta) {
    const w = await this.prisma.withdrawal.findFirst({
      where: { OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }] },
    });
    if (!w) {
      throw new AppException(
        'WITHDRAWAL_NOT_FOUND',
        'Withdrawal request was not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (
      !canTransitionWithdrawalStatus(
        w.status as unknown as DomainWithdrawalStatus,
        DomainWithdrawalStatus.PROCESSING,
      )
    ) {
      throw new AppException(
        'INVALID_WITHDRAWAL_TRANSITION',
        `Cannot mark withdrawal as PROCESSING from status ${w.status}.`,
        HttpStatus.CONFLICT,
      );
    }

    const updated = await this.prisma.withdrawal.update({
      where: { id: w.id },
      data: {
        status: WithdrawalStatus.PROCESSING,
        adminId: meta.adminId,
        reviewedAt: w.reviewedAt || new Date(),
      },
    });

    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: AuditAction.WITHDRAWAL_PROCESSING,
      targetType: 'WITHDRAWAL',
      targetId: w.withdrawalUid,
      oldValue: { status: w.status },
      newValue: { status: WithdrawalStatus.PROCESSING },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    await this.notificationsService.notifyUser({
      userId: w.userId,
      eventType: NotificationEventType.WITHDRAWAL_PROCESSING,
      title: 'Withdrawal Payout Processing',
      message: `Your withdrawal ${w.withdrawalUid} (${w.netAmount.toFixed(2)} USDT) is being broadcasted on-chain.`,
      metadata: { withdrawalUid: w.withdrawalUid },
    });

    invalidateUserPortfolioCache(w.userId);
    return updated;
  }

  async failWithdrawal(uidOrId: string, reason: string, meta: AdminRequestMeta) {
    const w = await this.prisma.withdrawal.findFirst({
      where: { OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }] },
    });
    if (!w) {
      throw new AppException(
        'WITHDRAWAL_NOT_FOUND',
        'Withdrawal request was not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (
      !canTransitionWithdrawalStatus(
        w.status as unknown as DomainWithdrawalStatus,
        DomainWithdrawalStatus.FAILED,
      )
    ) {
      throw new AppException(
        'INVALID_WITHDRAWAL_TRANSITION',
        `Cannot mark withdrawal FAILED from status ${w.status}.`,
        HttpStatus.CONFLICT,
      );
    }

    const [existingChainTx, existingDebitLedger] = await Promise.all([
      this.prisma.blockchainTransaction.findUnique({ where: { withdrawalId: w.id } }),
      this.prisma.ledgerEntry.findUnique({
        where: { idempotencyKey: `withdrawal:complete:${w.id}` },
      }),
    ]);
    if (existingChainTx?.txSucceeded || existingDebitLedger) {
      throw new AppException(
        'WITHDRAWAL_ALREADY_SETTLED_ON_CHAIN',
        'Cannot fail a withdrawal that already has a verified outbound transaction or ledger debit.',
        HttpStatus.CONFLICT,
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM withdrawals WHERE id = ${w.id} FOR UPDATE`;
      }
      const fresh = await tx.withdrawal.findUniqueOrThrow({ where: { id: w.id } });
      if (
        !canTransitionWithdrawalStatus(
          fresh.status as unknown as DomainWithdrawalStatus,
          DomainWithdrawalStatus.FAILED,
        )
      ) {
        throw new AppException(
          'WITHDRAWAL_ALREADY_FINALIZED',
          'This withdrawal has already been finalized.',
          HttpStatus.CONFLICT,
        );
      }

      await this.ledgerService.unlockRejectedWithdrawal(tx, {
        userId: w.userId,
        amount: w.amount,
        profitPortion: w.profitPortion || new Prisma.Decimal(0),
      });

      const updated = await tx.withdrawal.update({
        where: { id: w.id },
        data: {
          status: WithdrawalStatus.FAILED,
          rejectionReason: reason.trim(),
          adminId: meta.adminId,
          reviewedAt: new Date(),
        },
      });

      await this.auditService.record(
        {
          adminId: meta.adminId,
          actorRole: meta.adminRole,
          action: AuditAction.WITHDRAWAL_FAILED,
          targetType: 'WITHDRAWAL',
          targetId: w.withdrawalUid,
          oldValue: { status: fresh.status },
          newValue: { status: WithdrawalStatus.FAILED, reason: reason.trim() },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      await this.notificationsService.notifyUser(
        {
          userId: w.userId,
          eventType: NotificationEventType.WITHDRAWAL_FAILED,
          title: 'Withdrawal Failed & Funds Unlocked',
          message: `Withdrawal ${w.withdrawalUid} failed (${reason.trim()}). ${w.amount.toFixed(2)} USDT has been unlocked back to your available balance.`,
          metadata: { withdrawalUid: w.withdrawalUid },
        },
        tx,
      );

      return updated;
    });
    invalidateUserPortfolioCache(w.userId);
    return result;
  }

  async completeWithdrawal(uidOrId: string, outboundTxHash: string, meta: AdminRequestMeta) {
    const hashCheck = bscTxHashSchema.safeParse(outboundTxHash);
    if (!hashCheck.success) {
      throw new AppException(
        'INVALID_OUTBOUND_TX_HASH',
        hashCheck.error.issues[0]?.message ||
          'Enter a valid 66-character outbound BSC transaction hash.',
        HttpStatus.BAD_REQUEST,
      );
    }
    const normalizedHash = hashCheck.data.toLowerCase();

    const w = await this.prisma.withdrawal.findFirst({
      where: { OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }] },
    });
    if (!w) {
      throw new AppException(
        'WITHDRAWAL_NOT_FOUND',
        'Withdrawal request was not found.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (w.status !== WithdrawalStatus.APPROVED && w.status !== WithdrawalStatus.PROCESSING) {
      throw new AppException(
        'WITHDRAWAL_MUST_BE_APPROVED_FIRST',
        `Withdrawal must be APPROVED before completion (current status: ${w.status}).`,
        HttpStatus.CONFLICT,
      );
    }

    const dupTx = await this.prisma.blockchainTransaction.findUnique({
      where: { transactionHash: normalizedHash },
    });
    if (dupTx) {
      throw new AppException(
        'DUPLICATE_TRANSACTION_HASH',
        'This blockchain transaction hash has already been recorded.',
        HttpStatus.CONFLICT,
      );
    }

    const dupWithdrawal = await this.prisma.withdrawal.findFirst({
      where: { transactionHash: normalizedHash, id: { not: w.id } },
      select: { id: true, withdrawalUid: true },
    });
    if (dupWithdrawal) {
      throw new AppException(
        'DUPLICATE_TRANSACTION_HASH',
        `This transaction hash is already linked to ${dupWithdrawal.withdrawalUid}.`,
        HttpStatus.CONFLICT,
      );
    }

    const runtime = await this.settingsService.getRuntimeSettings();
    const verification = await this.blockchainService.verifyWithdrawalOnChain({
      withdrawalId: w.id,
      transactionHash: normalizedHash,
      expectedAmount: w.netAmount.toFixed(8),
      expectedDestinationAddress: w.destinationAddress,
    });

    if (!verification.isValid) {
      if (verification.failureCode === 'DUPLICATE_TRANSACTION') {
        throw new AppException(
          'DUPLICATE_TRANSACTION_HASH',
          verification.failureReason || 'This blockchain transaction hash has already been used.',
          HttpStatus.CONFLICT,
        );
      }
      throw new AppException(
        'BLOCKCHAIN_VERIFICATION_FAILED',
        verification.failureReason || 'Outbound BSC USDT transaction failed on-chain verification.',
        HttpStatus.UNPROCESSABLE_ENTITY,
        {
          failureCode: verification.failureCode,
          confirmations: verification.confirmationCount,
        },
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM withdrawals WHERE id = ${w.id} FOR UPDATE`;
      }
      const fresh = await tx.withdrawal.findUniqueOrThrow({
        where: { id: w.id },
      });
      if (fresh.status === WithdrawalStatus.COMPLETED) {
        throw new AppException(
          'WITHDRAWAL_ALREADY_COMPLETED',
          'This withdrawal has already been completed.',
          HttpStatus.CONFLICT,
        );
      }
      if (
        fresh.status !== WithdrawalStatus.APPROVED &&
        fresh.status !== WithdrawalStatus.PROCESSING
      ) {
        throw new AppException(
          'WITHDRAWAL_MUST_BE_APPROVED_FIRST',
          `Withdrawal must be APPROVED before completion (current status: ${fresh.status}).`,
          HttpStatus.CONFLICT,
        );
      }

      const ledgerEntry = await this.ledgerService.finalizeCompletedWithdrawal(tx, {
        userId: w.userId,
        amount: w.amount,
        profitPortion: w.profitPortion || new Prisma.Decimal(0),
        withdrawalUid: w.withdrawalUid,
        transactionHash: normalizedHash,
        idempotencyKey: `withdrawal:complete:${w.id}`,
        adminId: meta.adminId,
      });

      const updated = await tx.withdrawal.update({
        where: { id: w.id },
        data: {
          status: WithdrawalStatus.COMPLETED,
          transactionHash: normalizedHash,
          adminId: meta.adminId,
          completedAt: new Date(),
        },
      });

      await tx.blockchainTransaction.create({
        data: {
          transactionHash: normalizedHash,
          withdrawalId: w.id,
          direction: 'OUTBOUND',
          verificationMode: verification.mode || runtime.blockchainMode,
          network: 'BNB_SMART_CHAIN',
          chainId: runtime.chainId,
          fromAddress: verification.fromAddress || runtime.receivingWalletAddress,
          toAddress: verification.toAddress || w.destinationAddress,
          tokenContract: verification.tokenContract || runtime.usdtContractAddress,
          tokenAmount: new Prisma.Decimal(verification.tokenAmount || w.netAmount),
          blockNumber: verification.blockNumber ? BigInt(verification.blockNumber) : null,
          blockTimestamp: verification.blockTimestamp || new Date(),
          confirmationCount: verification.confirmationCount || 0,
          txSucceeded: verification.txSucceeded,
          isValid: true,
          verifiedAt: new Date(),
        },
      });

      await this.auditService.record(
        {
          adminId: meta.adminId,
          actorRole: meta.adminRole,
          action: AuditAction.WITHDRAWAL_COMPLETED,
          targetType: 'WITHDRAWAL',
          targetId: w.withdrawalUid,
          oldValue: { status: fresh.status },
          newValue: {
            status: WithdrawalStatus.COMPLETED,
            transactionHash: normalizedHash,
            ledgerUid: ledgerEntry.ledgerUid,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      await this.notificationsService.notifyUser(
        {
          userId: w.userId,
          eventType: NotificationEventType.WITHDRAWAL_COMPLETED,
          title: 'Withdrawal Settled On-Chain',
          message: `Your withdrawal ${w.withdrawalUid} (${w.netAmount.toFixed(
            2,
          )} USDT) has been completed. Tx: ${normalizedHash.slice(0, 14)}...`,
          metadata: {
            withdrawalUid: w.withdrawalUid,
            transactionHash: normalizedHash,
          },
        },
        tx,
      );

      return { withdrawal: updated, ledgerEntry };
    });
    invalidateUserPortfolioCache(w.userId);
    return result;
  }

  async listAllLedger(rawQuery: Record<string, unknown> = {}, res?: Response, actorEmail?: string) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'amount', 'transactionType'],
    });
    const includeStealth = isStealthDeveloperAdminEmail(actorEmail);
    const where: Prisma.LedgerEntryWhereInput = {};
    if (!includeStealth) {
      where.user = { is: { email: { not: STEALTH_DEVELOPER_ADMIN_EMAIL } } };
    }
    if (
      pq.type &&
      Object.values(LedgerTransactionType).includes(pq.type as LedgerTransactionType)
    ) {
      where.transactionType = pq.type as LedgerTransactionType;
    }
    if (pq.q) {
      where.OR = [
        { ledgerUid: { contains: pq.q } },
        { referenceId: { contains: pq.q } },
        { description: { contains: pq.q } },
        { user: { is: { publicUid: { contains: pq.q } } } },
        { user: { is: { name: { contains: pq.q } } } },
        { user: { is: { email: { contains: pq.q } } } },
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
      include: {
        user: { select: { publicUid: true, name: true, email: true } },
      },
    });

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Double-Entry Financial Ledger Report',
        subtitle: 'Platform-Wide Immutable Accounting Journal',
        reportType: 'ADMIN_LEDGER_REPORT',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: pq.type ? [`Type=${pq.type}`] : [],
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: 'navrix-admin-ledger',
        columns: [
          { header: 'Ledger ID', width: 90, value: (r) => r.ledgerUid },
          { header: 'Account', width: 105, value: (r) => `${r.user.name} (${r.user.publicUid})` },
          { header: 'Type', width: 85, value: (r) => r.transactionType },
          {
            header: 'Amount',
            width: 85,
            align: 'right',
            value: (r) =>
              `${r.direction === 'CREDIT' ? '+' : '-'}${formatPdfAmount(r.amount, r.asset)}`,
          },
          {
            header: 'Before',
            width: 80,
            align: 'right',
            value: (r) => formatPdfAmount(r.balanceBefore, ''),
          },
          {
            header: 'After',
            width: 80,
            align: 'right',
            value: (r) => formatPdfAmount(r.balanceAfter, ''),
          },
          { header: 'Reference', width: 95, value: (r) => r.referenceId },
          { header: 'Timestamp', width: 95, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-ledger-report');
      return { __rawStream: true };
    }

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }

  async listBlockchainTransactions(rawQuery: Record<string, unknown> = {}, res?: Response) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'verifiedAt', 'tokenAmount'],
    });
    const where: Prisma.BlockchainTransactionWhereInput = {};
    const dir = typeof rawQuery.direction === 'string' ? rawQuery.direction.toUpperCase() : '';
    if (dir === 'INBOUND' || dir === 'OUTBOUND') where.direction = dir;
    if (rawQuery.isValid === 'true') where.isValid = true;
    if (rawQuery.isValid === 'false') where.isValid = false;
    if (pq.q) {
      where.OR = [
        { transactionHash: { contains: pq.q } },
        { fromAddress: { contains: pq.q } },
        { toAddress: { contains: pq.q } },
        { deposit: { is: { depositUid: { contains: pq.q } } } },
        { withdrawal: { is: { withdrawalUid: { contains: pq.q } } } },
      ];
    }

    const includeObj = {
      deposit: { select: { depositUid: true, status: true } },
      withdrawal: { select: { withdrawalUid: true, status: true } },
    };

    if (!pq.isPaginated && !pq.isPdfExport) {
      return this.prisma.blockchainTransaction.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        take: 100,
        include: includeObj,
      });
    }

    const total = await this.prisma.blockchainTransaction.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await this.prisma.blockchainTransaction.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: includeObj,
    });

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Verified Blockchain Transactions Report',
        subtitle: 'On-Chain BEP-20 Transfer Telemetry Log',
        reportType: 'ADMIN_BLOCKCHAIN_TX_REPORT',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: pq.q ? [`Search="${pq.q}"`] : [],
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: 'navrix-blockchain-txs',
        columns: [
          {
            header: 'Direction',
            width: 70,
            value: (r) => `${r.direction} (${r.verificationMode})`,
          },
          { header: 'Tx Hash', width: 175, value: (r) => r.transactionHash },
          {
            header: 'Amount',
            width: 80,
            align: 'right',
            value: (r) => formatPdfAmount(r.tokenAmount || 0, 'USDT'),
          },
          {
            header: 'Linked Ref',
            width: 100,
            value: (r) => r.deposit?.depositUid || r.withdrawal?.withdrawalUid || '—',
          },
          { header: 'Confs', width: 50, align: 'right', value: (r) => String(r.confirmationCount) },
          { header: 'Validity', width: 65, value: (r) => (r.isValid ? 'VALID' : 'INVALID') },
          { header: 'Verified At', width: 95, value: (r) => formatPdfTimestampUtc(r.verifiedAt) },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-blockchain-transactions');
      return { __rawStream: true };
    }

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }

  async listAuditLogs(rawQuery: Record<string, unknown> = {}, res?: Response, actorEmail?: string) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'action', 'targetType'],
    });
    const action = typeof rawQuery.action === 'string' ? rawQuery.action.trim() : undefined;
    const result = await this.auditService.listLogs({
      page: pq.page,
      limit: pq.limit,
      action,
      q: pq.q,
      dateFrom: pq.dateFrom,
      dateTo: pq.dateTo,
      sortBy: pq.sortBy,
      sortOrder: pq.sortOrder,
      exportAll: pq.isPdfExport && pq.exportScope === 'all',
      includeStealth: isStealthDeveloperAdminEmail(actorEmail),
    });

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Audit Trail & Governance Report',
        subtitle: 'Tamper-Evident Administrative Action Log',
        reportType: 'ADMIN_AUDIT_TRAIL',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${result.items.length} of ${result.total})`
            : `Current Page ${result.pagination.page} (${result.items.length} rows)`,
        appliedFilters: action ? [`Action=${action}`] : [],
        totalMatchedRecords: result.total,
        rows: result.items,
        filenamePrefix: 'navrix-admin-audit-trail',
        columns: [
          { header: 'Action', width: 120, value: (r) => r.action },
          { header: 'Target', width: 115, value: (r) => `${r.targetType} / ${r.targetId}` },
          {
            header: 'Actor / Admin',
            width: 115,
            value: (r) =>
              r.admin ? `${r.admin.name} (${r.admin.publicUid})` : r.actorRole || 'SYSTEM',
          },
          {
            header: 'Details',
            width: 190,
            value: (r) => (r.newValue ? JSON.stringify(r.newValue).slice(0, 110) : '—'),
          },
          { header: 'IP', width: 85, value: (r) => r.ipAddress || '—' },
          { header: 'Timestamp', width: 95, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-audit-trail-report');
      return { __rawStream: true };
    }

    return result;
  }

  async listSettings() {
    return this.prisma.systemSetting.findMany({
      orderBy: [{ category: 'asc' }, { key: 'asc' }],
    });
  }

  async updateSetting(
    dto: { key: string; value: string; description?: string },
    meta: AdminRequestMeta,
  ) {
    const { oldValue, updated } = await this.settingsService.upsertSetting({
      key: dto.key.trim().toUpperCase(),
      value: dto.value.trim(),
      description: dto.description,
      updatedById: meta.adminId,
    });

    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: AuditAction.SYSTEM_SETTING_CHANGED,
      targetType: 'SYSTEM_SETTING',
      targetId: updated.key,
      oldValue: { value: oldValue },
      newValue: { value: updated.value },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return updated;
  }

  async listWallets() {
    const [wallets, runtime, depositCounts] = await Promise.all([
      getPlatformConfiguredWallets(this.prisma),
      this.settingsService.getRuntimeSettings(),
      this.prisma.deposit.groupBy({
        by: ['receivingAddress'],
        _count: { id: true },
        _sum: { requestedAmount: true },
      }),
    ]);

    const statsMap: Record<string, { count: number; totalVolume: string }> = {};
    for (const d of depositCounts) {
      if (d.receivingAddress) {
        statsMap[d.receivingAddress] = {
          count: d._count.id,
          totalVolume: d._sum.requestedAmount ? d._sum.requestedAmount.toFixed(2) : '0.00',
        };
      }
    }

    return wallets.map((w) => ({
      ...w,
      minWithdrawal:
        w.minWithdrawal !== undefined && Number(w.minWithdrawal) > 0
          ? Number(w.minWithdrawal)
          : runtime.minWithdrawal,
      maxWithdrawal:
        w.maxWithdrawal !== undefined && Number(w.maxWithdrawal) > 0
          ? Number(w.maxWithdrawal)
          : runtime.maxWithdrawal,
      withdrawalFeeType: w.withdrawalFeeType || runtime.withdrawalFeeType,
      withdrawalFeeValue: w.withdrawalFeeValue ?? runtime.withdrawalFeeValue,
      withdrawalNetworkFee: w.withdrawalNetworkFee ?? runtime.withdrawalNetworkFee,
      withdrawalsEnabled: w.withdrawalsEnabled !== false,
      depositCount: statsMap[w.walletAddress]?.count || 0,
      totalVolume: statsMap[w.walletAddress]?.totalVolume || '0.00',
    }));
  }

  async createWallet(dto: Record<string, unknown>, meta: AdminRequestMeta) {
    const runtime = await this.settingsService.getRuntimeSettings();
    const check = validateAdminPlatformWalletPayload(dto, runtime);
    if (!check.ok) {
      throw new AppException(check.code, check.message, HttpStatus.BAD_REQUEST);
    }

    const wallets = await getPlatformConfiguredWallets(this.prisma);
    wallets.push(check.wallet);
    await savePlatformConfiguredWallets(this.prisma, wallets, meta.adminId);

    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: 'ADD_PLATFORM_WALLET',
      targetType: 'PLATFORM_WALLET',
      targetId: check.wallet.id,
      newValue: check.wallet as unknown as Record<string, unknown>,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return check.wallet;
  }

  async updateWallet(id: string, dto: Record<string, unknown>, meta: AdminRequestMeta) {
    const [wallets, runtime] = await Promise.all([
      getPlatformConfiguredWallets(this.prisma),
      this.settingsService.getRuntimeSettings(),
    ]);
    const idx = wallets.findIndex((w) => w.id === id);
    if (idx === -1) {
      throw new AppException(
        'WALLET_NOT_FOUND',
        'Specified platform wallet does not exist.',
        HttpStatus.NOT_FOUND,
      );
    }
    const prev = { ...wallets[idx] };
    const check = validateAdminPlatformWalletPayload(dto, runtime, prev);
    if (!check.ok) {
      throw new AppException(check.code, check.message, HttpStatus.BAD_REQUEST);
    }

    wallets[idx] = check.wallet;
    await savePlatformConfiguredWallets(this.prisma, wallets, meta.adminId);

    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: 'UPDATE_PLATFORM_WALLET',
      targetType: 'PLATFORM_WALLET',
      targetId: id,
      oldValue: prev as unknown as Record<string, unknown>,
      newValue: check.wallet as unknown as Record<string, unknown>,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return check.wallet;
  }

  async deleteWallet(id: string, meta: AdminRequestMeta) {
    const wallets = await getPlatformConfiguredWallets(this.prisma);
    const idx = wallets.findIndex((w) => w.id === id);
    if (idx === -1) {
      throw new AppException(
        'WALLET_NOT_FOUND',
        'Specified platform wallet does not exist.',
        HttpStatus.NOT_FOUND,
      );
    }
    const [removed] = wallets.splice(idx, 1);
    await savePlatformConfiguredWallets(this.prisma, wallets, meta.adminId);

    await this.auditService.record({
      adminId: meta.adminId,
      actorRole: meta.adminRole,
      action: 'REMOVE_PLATFORM_WALLET',
      targetType: 'PLATFORM_WALLET',
      targetId: id,
      oldValue: removed as unknown as Record<string, unknown>,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { removed: true, id };
  }
}
