import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Module,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsNumber, IsOptional, IsPositive, IsString } from 'class-validator';
import { Type } from 'class-transformer';
import { nextReadableUid, Prisma, WithdrawalStatus } from '@navrix/database';
import { NotificationEventType } from '@navrix/types';
import { evmAddressSchema } from '@navrix/validation';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../common/prisma.service';
import { AppException } from '../common/errors/app.exception';
import { SettingsService } from '../settings/settings.service';
import { LedgerService } from '../ledger/ledger.service';
import { NotificationsService } from '../notifications/notifications.service';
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
import {
  buildWithdrawalsCsv,
  buildWithdrawalSummary,
  buildWithdrawalTimeline,
  checkWithdrawalRateLimit,
  computeWithdrawalFeeBreakdown,
  formatNetworkLabel,
  formatSourceLabel,
  normalizeSourceBucket,
  verifyWithdrawalSecurityChallenge,
} from '../common/withdrawal-service';

export class CreateWithdrawalDto {
  @ApiProperty({ example: 50 })
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  amount!: number;

  @ApiPropertyOptional({ example: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F' })
  @IsOptional()
  @IsString()
  destinationAddress?: string;

  @ApiPropertyOptional({ example: 'BNB_SMART_CHAIN' })
  @IsOptional()
  @IsString()
  network?: string;

  @ApiPropertyOptional({ enum: ['PROFIT', 'PRINCIPAL', 'AUTO'], example: 'PROFIT' })
  @IsOptional()
  @IsString()
  sourceBucket?: 'PROFIT' | 'PRINCIPAL' | 'AUTO';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  totpCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  securityPassword?: string;
}

@Injectable()
export class WithdrawalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settingsService: SettingsService,
    private readonly ledgerService: LedgerService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async getWithdrawalSummary(userId: string) {
    const runtime = await this.settingsService.getRuntimeSettings();
    return buildWithdrawalSummary(this.prisma, userId, runtime);
  }

  async createWithdrawal(userId: string, dto: CreateWithdrawalDto, idempotencyKeyHeader?: string) {
    const rate = checkWithdrawalRateLimit(userId);
    if (!rate.allowed) {
      throw new AppException(
        'RATE_LIMITED',
        `Too many withdrawal requests. Please wait ${rate.retryAfterSeconds}s before trying again.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const rawIdemKey = String(idempotencyKeyHeader || '').trim();
    const scopedIdemKey = rawIdemKey ? `wdr:${userId}:${rawIdemKey.slice(0, 110)}` : '';
    if (scopedIdemKey) {
      const existingIdem = await this.prisma.idempotencyRecord.findUnique({
        where: { key: scopedIdemKey },
      });
      if (existingIdem && existingIdem.expiresAt > new Date()) {
        const body = existingIdem.responseBody as { data?: unknown } | null;
        return body?.data ?? body;
      }
    }

    const runtime = await this.settingsService.getRuntimeSettings();
    if (runtime.maintenanceMode || !runtime.withdrawalsEnabled) {
      throw new AppException(
        'WITHDRAWALS_TEMPORARILY_PAUSED',
        'Withdrawal requests are temporarily paused by platform administration.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const network = String(dto.network || 'BNB_SMART_CHAIN')
      .trim()
      .toUpperCase();
    if (network !== 'BNB_SMART_CHAIN') {
      throw new AppException(
        'UNSUPPORTED_NETWORK',
        'Only BNB Smart Chain (BEP-20) is supported for USDT withdrawals.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const userRecord = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        payoutWalletAddress: true,
        payoutWalletLockUntil: true,
        twoFactorEnabled: true,
        twoFactorSecretEnc: true,
        passwordHash: true,
      },
    });
    const rawDest = dto.destinationAddress || userRecord?.payoutWalletAddress || '';
    const addrCheck = evmAddressSchema.safeParse(rawDest);
    if (!addrCheck.success) {
      throw new AppException(
        'INVALID_WALLET_ADDRESS',
        addrCheck.error.issues[0]?.message || 'Enter a valid BEP-20 destination wallet address.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (
      !dto.destinationAddress &&
      userRecord?.payoutWalletLockUntil &&
      userRecord.payoutWalletLockUntil > new Date()
    ) {
      throw new AppException(
        'PAYOUT_WALLET_SECURITY_HOLD',
        'Withdrawals are temporarily locked following a recent wallet update.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const secCheck = await verifyWithdrawalSecurityChallenge({
      twoFactorEnabled: Boolean(userRecord?.twoFactorEnabled),
      twoFactorSecretEnc: userRecord?.twoFactorSecretEnc || null,
      passwordHash: userRecord?.passwordHash || null,
      totpCode: dto.totpCode,
      securityPassword: dto.securityPassword,
    });
    if (!secCheck.ok) {
      throw new AppException(secCheck.code, secCheck.message, secCheck.status);
    }

    const sourceBucket = normalizeSourceBucket(dto.sourceBucket);

    if (dto.amount < runtime.minWithdrawal || dto.amount > runtime.maxWithdrawal) {
      throw new AppException(
        'WITHDRAWAL_AMOUNT_OUT_OF_RANGE',
        `Withdrawal amount must be between ${runtime.minWithdrawal} USDT and ${runtime.maxWithdrawal} USDT.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const amountDecimal = new Prisma.Decimal(dto.amount.toFixed(8));
    const feeBreakdown = computeWithdrawalFeeBreakdown(amountDecimal, runtime);
    if (feeBreakdown.netAmount.lte(0)) {
      throw new AppException(
        'WITHDRAWAL_NET_TOO_LOW',
        `Withdrawal amount must exceed transaction fees (${feeBreakdown.feeAmount.toFixed(2)} USDT).`,
        HttpStatus.BAD_REQUEST,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Lock wallet row and move available -> locked atomically (preserving profit separation)
      const { profitPortion } = await this.ledgerService.lockFundsForWithdrawal(tx, {
        userId,
        amount: amountDecimal,
        sourceBucket,
      });

      const withdrawalUid = await nextReadableUid(tx, 'WDR', true);
      const created = await tx.withdrawal.create({
        data: {
          withdrawalUid,
          userId,
          amount: amountDecimal,
          profitPortion,
          sourceBucket,
          feeAmount: feeBreakdown.feeAmount,
          networkFee: feeBreakdown.networkFee,
          netAmount: feeBreakdown.netAmount,
          asset: 'USDT',
          network: 'BNB_SMART_CHAIN',
          destinationAddress: addrCheck.data,
          status: WithdrawalStatus.PENDING_REVIEW,
        },
      });

      await this.notificationsService.notifyUser(
        {
          userId,
          eventType: NotificationEventType.WITHDRAWAL_REQUESTED,
          title: 'Withdrawal Request Submitted',
          message: `Your withdrawal request ${withdrawalUid} for ${amountDecimal.toFixed(
            2,
          )} USDT (Net: ${feeBreakdown.netAmount.toFixed(2)} USDT) has been locked for review.`,
          metadata: { withdrawalUid, sourceBucket },
        },
        tx,
      );

      if (scopedIdemKey) {
        const responseBody = JSON.parse(
          JSON.stringify({ success: true, data: created, timestamp: new Date().toISOString() }),
        );
        await tx.idempotencyRecord
          .upsert({
            where: { key: scopedIdemKey },
            update: {
              statusCode: 201,
              responseBody,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
            create: {
              key: scopedIdemKey,
              userId,
              route: 'POST /api/v1/withdrawals',
              statusCode: 201,
              responseBody,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          })
          .catch(() => undefined);
      }

      return created;
    });
  }

  async listUserWithdrawals(
    userId: string,
    rawQuery: Record<string, unknown> = {},
    res?: Response,
  ) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 5,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'amount', 'netAmount', 'status'],
    });
    const exportType = String(rawQuery?.export || '')
      .trim()
      .toLowerCase();
    const isCsvExport = exportType === 'csv';
    const rawSource = String(rawQuery?.sourceBucket || '')
      .trim()
      .toUpperCase();

    const where: Prisma.WithdrawalWhereInput = { userId };
    if (pq.status && Object.values(WithdrawalStatus).includes(pq.status as WithdrawalStatus)) {
      where.status = pq.status as WithdrawalStatus;
    }
    if (['PROFIT', 'PRINCIPAL', 'AUTO'].includes(rawSource)) {
      where.sourceBucket = rawSource;
    }
    if (pq.q) {
      where.OR = [
        { withdrawalUid: { contains: pq.q } },
        { destinationAddress: { contains: pq.q } },
        { transactionHash: { contains: pq.q } },
      ];
    }
    const createdRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (createdRange) where.createdAt = createdRange;

    if (!pq.isPaginated && !pq.isPdfExport && !isCsvExport) {
      return this.prisma.withdrawal.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      });
    }

    const total = await this.prisma.withdrawal.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const isAllExport = (pq.isPdfExport || isCsvExport) && pq.exportScope === 'all';
    const take = isAllExport ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip = isAllExport ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await this.prisma.withdrawal.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
    });

    if (isCsvExport && res) {
      const csv = buildWithdrawalsCsv(items);
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="navrix-withdrawals-${stamp}.csv"`,
      );
      res.send(csv);
      return { __rawStream: true };
    }

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Withdrawal History Report',
        subtitle: 'Personal USDT Payout Requests, Fees & Settlement Hashes',
        reportType: 'USER_WITHDRAWAL_HISTORY',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: pq.status ? [`Status=${pq.status}`] : [],
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: 'navrix-withdrawals-report',
        columns: [
          { header: 'Withdrawal ID', width: 92, value: (r) => r.withdrawalUid },
          {
            header: 'Gross',
            width: 72,
            align: 'right',
            value: (r) => formatPdfAmount(r.amount, 'USDT'),
          },
          {
            header: 'Fee',
            width: 58,
            align: 'right',
            value: (r) => formatPdfAmount(r.feeAmount, 'USDT'),
          },
          {
            header: 'Net',
            width: 72,
            align: 'right',
            value: (r) => formatPdfAmount(r.netAmount, 'USDT'),
          },
          {
            header: 'Source',
            width: 65,
            value: (r) => formatSourceLabel(r.sourceBucket),
          },
          { header: 'Destination Wallet', width: 120, value: (r) => r.destinationAddress },
          { header: 'Outbound Tx Hash', width: 115, value: (r) => r.transactionHash || 'Pending' },
          { header: 'Status', width: 72, value: (r) => r.status },
          { header: 'Requested At', width: 88, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-withdrawals-report');
      return { __rawStream: true };
    }

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }

  async getUserWithdrawal(userId: string, uidOrId: string) {
    const [w, runtime] = await Promise.all([
      this.prisma.withdrawal.findFirst({
        where: {
          userId,
          OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }],
        },
      }),
      this.settingsService.getRuntimeSettings(),
    ]);

    if (!w) {
      throw new AppException(
        'WITHDRAWAL_NOT_FOUND',
        'Withdrawal request was not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    const { steps, explorerUrl } = buildWithdrawalTimeline(w, runtime.reviewSlaHours);
    return {
      ...w,
      sourceLabel: formatSourceLabel(w.sourceBucket),
      networkLabel: formatNetworkLabel(w.network),
      timeline: steps,
      explorerUrl,
    };
  }
}

@ApiTags('Withdrawals')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('withdrawals')
export class WithdrawalsController {
  constructor(private readonly withdrawalsService: WithdrawalsService) {}

  @Post()
  @ApiOperation({
    summary: 'Request a BEP-20 USDT withdrawal and atomically lock available balance',
  })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateWithdrawalDto,
    @Req() req: Request,
  ) {
    const idemHeader = req.headers['idempotency-key'];
    const idempotencyKey = Array.isArray(idemHeader) ? idemHeader[0] : idemHeader;
    return this.withdrawalsService.createWithdrawal(user.id, dto, idempotencyKey);
  }

  @Get('summary')
  @ApiOperation({
    summary:
      'Consolidated withdrawal eligibility summary, fee configuration & payout security status',
  })
  async getSummary(@CurrentUser() user: AuthenticatedUser) {
    return this.withdrawalsService.getWithdrawalSummary(user.id);
  }

  @Get()
  @ApiOperation({
    summary: 'List withdrawal requests for authenticated user (paginated + CSV/PDF export)',
  })
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.withdrawalsService.listUserWithdrawals(
      user.id,
      req.query as Record<string, unknown>,
      res,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get withdrawal request details & timeline' })
  async getOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.withdrawalsService.getUserWithdrawal(user.id, id);
  }
}

@Module({
  controllers: [WithdrawalsController],
  providers: [WithdrawalsService],
  exports: [WithdrawalsService],
})
export class WithdrawalsModule {}
