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

  @ApiPropertyOptional({ enum: ['PROFIT', 'AUTO'], example: 'PROFIT' })
  @IsOptional()
  @IsString()
  sourceBucket?: 'PROFIT' | 'AUTO';
}

@Injectable()
export class WithdrawalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settingsService: SettingsService,
    private readonly ledgerService: LedgerService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async createWithdrawal(userId: string, dto: CreateWithdrawalDto) {
    const runtime = await this.settingsService.getRuntimeSettings();
    if (runtime.maintenanceMode || !runtime.withdrawalsEnabled) {
      throw new AppException(
        'WITHDRAWALS_TEMPORARILY_PAUSED',
        'Withdrawal requests are temporarily paused by platform administration.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const network = dto.network || 'BNB_SMART_CHAIN';
    if (network !== 'BNB_SMART_CHAIN') {
      throw new AppException(
        'UNSUPPORTED_NETWORK',
        'Only BNB Smart Chain (BEP-20) is supported for USDT withdrawals.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const userRecord = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { payoutWalletAddress: true, payoutWalletLockUntil: true },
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

    const sourceBucket =
      String(dto.sourceBucket || 'AUTO').toUpperCase() === 'PROFIT' ? 'PROFIT' : 'AUTO';

    if (dto.amount < runtime.minWithdrawal || dto.amount > runtime.maxWithdrawal) {
      throw new AppException(
        'WITHDRAWAL_AMOUNT_OUT_OF_RANGE',
        `Withdrawal amount must be between ${runtime.minWithdrawal} USDT and ${runtime.maxWithdrawal} USDT.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const amountDecimal = new Prisma.Decimal(dto.amount.toFixed(8));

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
          feeAmount: new Prisma.Decimal(0),
          netAmount: amountDecimal,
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
          )} USDT has been locked for admin review.`,
          metadata: { withdrawalUid },
        },
        tx,
      );

      return created;
    });
  }

  async listUserWithdrawals(
    userId: string,
    rawQuery: Record<string, unknown> = {},
    res?: Response,
  ) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'amount', 'status'],
    });
    const where: Prisma.WithdrawalWhereInput = { userId };
    if (pq.status && Object.values(WithdrawalStatus).includes(pq.status as WithdrawalStatus)) {
      where.status = pq.status as WithdrawalStatus;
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

    if (!pq.isPaginated && !pq.isPdfExport) {
      return this.prisma.withdrawal.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      });
    }

    const total = await this.prisma.withdrawal.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await this.prisma.withdrawal.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
    });

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Withdrawal History Report',
        subtitle: 'Personal USDT Payout Requests & Settlement Hashes',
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
          { header: 'Withdrawal ID', width: 100, value: (r) => r.withdrawalUid },
          {
            header: 'Amount',
            width: 85,
            align: 'right',
            value: (r) => formatPdfAmount(r.amount, r.asset || 'USDT'),
          },
          {
            header: 'Source',
            width: 70,
            value: (r) => (r.sourceBucket === 'PROFIT' ? 'Profit' : 'Available'),
          },
          { header: 'Destination Wallet', width: 155, value: (r) => r.destinationAddress },
          { header: 'Outbound Tx Hash', width: 155, value: (r) => r.transactionHash || 'Pending' },
          { header: 'Status', width: 75, value: (r) => r.status },
          { header: 'Requested At', width: 95, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-withdrawals-report');
      return { __rawStream: true };
    }

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }

  async getUserWithdrawal(userId: string, uidOrId: string) {
    const w = await this.prisma.withdrawal.findFirst({
      where: {
        userId,
        OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }],
      },
    });

    if (!w) {
      throw new AppException(
        'WITHDRAWAL_NOT_FOUND',
        'Withdrawal request was not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    return w;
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
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateWithdrawalDto) {
    return this.withdrawalsService.createWithdrawal(user.id, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List withdrawal requests for authenticated user (paginated + PDF export)',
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
  @ApiOperation({ summary: 'Get withdrawal request details' })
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
