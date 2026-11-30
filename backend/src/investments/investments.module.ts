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
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsPositive, IsString } from 'class-validator';
import { Type } from 'class-transformer';
import { InvestmentStatus, nextReadableUid, Prisma } from '@navrix/database';
import { NotificationEventType } from '@navrix/types';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../common/prisma.service';
import { AppException } from '../common/errors/app.exception';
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
  buildCompleteInvestmentScheduleView,
  getUserInvestmentPortfolioSummary,
} from '../common/yield-engine';

export class AllocateVaultDto {
  @ApiProperty({ example: 'NAVRIX-CORE-30D' })
  @IsString()
  planCode!: string;

  @ApiProperty({ example: 100 })
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  amount!: number;
}

@Injectable()
export class InvestmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledgerService: LedgerService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async listPlans() {
    return this.prisma.investmentPlan.findMany({
      where: { isActive: true, isArchived: false },
      orderBy: [{ durationDays: 'asc' }, { minAmount: 'asc' }],
    });
  }

  async allocateFromWalletBalance(userId: string, dto: { planCode: string; amount: number }) {
    const planCode = String(dto.planCode || '')
      .trim()
      .toUpperCase();
    const amount = Number(dto.amount);

    if (!planCode || !Number.isFinite(amount) || amount <= 0) {
      throw new AppException(
        'VALIDATION_ERROR',
        'Valid vault plan code and positive allocation amount are required.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const plan = await this.prisma.investmentPlan.findUnique({
      where: { code: planCode },
    });
    if (!plan || !plan.isActive || plan.isPaused || plan.isArchived) {
      throw new AppException(
        'VAULT_PLAN_UNAVAILABLE',
        'Selected investment vault is paused, archived, or inactive.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const amountDec = new Prisma.Decimal(amount.toFixed(8));
    if (amountDec.lt(plan.minAmount)) {
      throw new AppException(
        'AMOUNT_BELOW_PLAN_MINIMUM',
        `Minimum allocation for ${plan.name} is ${plan.minAmount.toFixed(2)} USDT.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (plan.maxAmount.gt(0) && amountDec.gt(plan.maxAmount)) {
      throw new AppException(
        'AMOUNT_ABOVE_PLAN_MAXIMUM',
        `Maximum allocation for ${plan.name} is ${plan.maxAmount.toFixed(2)} USDT.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const maturityDate = new Date(now.getTime() + plan.durationDays * 86400_000);
      const investmentUid = await nextReadableUid(tx, 'INV', true);

      await this.ledgerService.allocateFromWalletToVault(tx, {
        userId,
        amount: amountDec,
        investmentUid,
        planCode: plan.code,
        idempotencyBase: `vault:allocate:${investmentUid}`,
      });

      const termsSnapshot = {
        code: plan.code,
        name: plan.name,
        durationDays: plan.durationDays,
        interestModel: plan.interestModel,
        interestRate: plan.interestRate.toString(),
        indicativeMinRate: plan.indicativeMinRate?.toString() ?? null,
        indicativeMaxRate: plan.indicativeMaxRate?.toString() ?? null,
        maxCumulativeYieldRate: plan.maxCumulativeYieldRate?.toString() ?? null,
        yieldCreditPolicy: plan.yieldCreditPolicy,
        minProfitWithdrawal: plan.minProfitWithdrawal?.toString() ?? '10.00000000',
        termsText: plan.termsText || null,
      };

      const investment = await tx.investment.create({
        data: {
          investmentUid,
          userId,
          depositId: null,
          planId: plan.id,
          principalAmount: amountDec,
          asset: 'USDT',
          startDate: now,
          maturityDate,
          interestModel: plan.interestModel,
          interestRate: plan.interestRate,
          interestAmount: new Prisma.Decimal(0),
          termsSnapshot: termsSnapshot as Prisma.InputJsonValue,
          status: InvestmentStatus.ACTIVE,
        },
        include: { plan: true },
      });

      await this.notificationsService.notifyUser(
        {
          userId,
          eventType: NotificationEventType.INVESTMENT_ACTIVATED,
          title: 'Vault Allocation Locked',
          message: `${amountDec.toFixed(2)} USDT has been locked into ${plan.name} (${investmentUid}) until ${maturityDate.toISOString().slice(0, 10)}.`,
          metadata: { investmentUid, planCode: plan.code },
        },
        tx,
      );

      return investment;
    });
  }

  async listUserInvestments(
    userId: string,
    rawQuery: Record<string, unknown> = {},
    res?: Response,
  ) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'principalAmount', 'maturityDate', 'status'],
    });
    const where: Prisma.InvestmentWhereInput = { userId };
    if (pq.status && Object.values(InvestmentStatus).includes(pq.status as InvestmentStatus)) {
      where.status = pq.status as InvestmentStatus;
    }
    const startRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (startRange) {
      where.startDate = startRange;
    }
    if (pq.q) {
      where.OR = [
        { investmentUid: { contains: pq.q } },
        { plan: { is: { code: { contains: pq.q } } } },
        { plan: { is: { name: { contains: pq.q } } } },
      ];
    }

    if (!pq.isPaginated && !pq.isPdfExport) {
      return this.prisma.investment.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        include: {
          plan: true,
          deposit: { select: { depositUid: true, requestedAmount: true, verifiedAmount: true } },
          interestRecords: { orderBy: { creditedAt: 'desc' } },
        },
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
      include: {
        plan: true,
        deposit: { select: { depositUid: true, requestedAmount: true, verifiedAmount: true } },
        interestRecords: { orderBy: { creditedAt: 'desc' } },
      },
    });

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Investment Positions Report',
        subtitle: 'Personal Vault Locks & Maturity Schedule',
        reportType: 'USER_INVESTMENTS_REPORT',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: pq.status ? [`Status=${pq.status}`] : [],
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: 'navrix-investments-report',
        columns: [
          { header: 'Investment ID', width: 105, value: (r) => r.investmentUid },
          { header: 'Vault Plan', width: 140, value: (r) => r.plan?.name || 'Vault Allocation' },
          {
            header: 'Principal',
            width: 95,
            align: 'right',
            value: (r) => formatPdfAmount(r.principalAmount, r.asset || 'USDT'),
          },
          {
            header: 'Yield',
            width: 95,
            align: 'right',
            value: (r) => `+${formatPdfAmount(r.interestAmount, 'USDT')}`,
          },
          { header: 'Maturity', width: 95, value: (r) => formatPdfTimestampUtc(r.maturityDate) },
          { header: 'Status', width: 75, value: (r) => r.status },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-investments-report');
      return { __rawStream: true };
    }

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }

  async getUserInvestmentSchedule(
    userId: string,
    uidOrId: string,
    filters?: { status?: string; dateFrom?: string; dateTo?: string },
  ) {
    const owned = await this.prisma.investment.findFirst({
      where: {
        userId,
        OR: [{ investmentUid: uidOrId }, { id: uidOrId }],
      },
      select: { id: true },
    });
    if (!owned) {
      throw new AppException(
        'INVESTMENT_NOT_FOUND',
        'Investment record was not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    const detail = await buildCompleteInvestmentScheduleView(this.prisma, owned.id, filters);
    if (!detail) {
      throw new AppException(
        'INVESTMENT_NOT_FOUND',
        'Investment record was not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    return detail;
  }

  async getUserInvestment(userId: string, uidOrId: string) {
    const inv = await this.prisma.investment.findFirst({
      where: {
        userId,
        OR: [{ investmentUid: uidOrId }, { id: uidOrId }],
      },
      include: {
        plan: true,
        deposit: true,
        interestRecords: {
          orderBy: { creditedAt: 'desc' },
        },
        dailySchedules: {
          orderBy: { dayNumber: 'asc' },
        },
      },
    });

    if (!inv) {
      throw new AppException(
        'INVESTMENT_NOT_FOUND',
        'Investment record was not found.',
        HttpStatus.NOT_FOUND,
      );
    }

    const transactions = await this.prisma.ledgerEntry.findMany({
      where: {
        userId,
        OR: [
          { referenceId: inv.investmentUid },
          ...(inv.deposit?.depositUid ? [{ referenceId: inv.deposit.depositUid }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        ledgerUid: true,
        transactionType: true,
        direction: true,
        amount: true,
        asset: true,
        balanceAfter: true,
        description: true,
        createdAt: true,
      },
    });

    return { ...inv, transactions };
  }

  async downloadStatementPdf(userId: string, uidOrId: string, res: Response) {
    const inv = await this.prisma.investment.findFirst({
      where: {
        userId,
        OR: [{ investmentUid: uidOrId }, { id: uidOrId }],
      },
      include: {
        plan: true,
        dailySchedules: { orderBy: { dayNumber: 'asc' } },
      },
    });
    if (!inv) {
      throw new AppException(
        'INVESTMENT_NOT_FOUND',
        'Investment record was not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    const rows = inv.dailySchedules || [];
    const pdf = await generateNavrixPdfBuffer({
      title: `Investment Statement — ${inv.investmentUid}`,
      subtitle: `${inv.plan?.name || (inv.termsSnapshot as any)?.name || 'Investment Plan'} · Principal ${formatPdfAmount(inv.principalAmount, inv.asset || 'USDT')}`,
      reportType: 'INVESTMENT_POSITION_STATEMENT',
      scopeLabel: `Status: ${inv.status} · Return Target: ${Number(inv.totalReturnRate || inv.interestRate || 0).toFixed(2)}%`,
      appliedFilters: [`Investment=${inv.investmentUid}`],
      totalMatchedRecords: rows.length,
      rows,
      filenamePrefix: `navrix-statement-${inv.investmentUid}`,
      columns: [
        { header: 'Day', width: 45, value: (r) => `Day ${r.dayNumber}` },
        {
          header: 'Scheduled Date',
          width: 115,
          value: (r) => formatPdfTimestampUtc(r.scheduledDate),
        },
        { header: 'Entry Type', width: 130, value: (r) => r.entryType },
        {
          header: 'Rate',
          width: 70,
          align: 'right',
          value: (r) => `${Number(r.scheduledRate).toFixed(2)}%`,
        },
        {
          header: 'Scheduled Yield',
          width: 105,
          align: 'right',
          value: (r) =>
            `${Number(r.scheduledAmount) >= 0 ? '+' : ''}${formatPdfAmount(r.scheduledAmount, 'USDT')}`,
        },
        { header: 'Status', width: 85, value: (r) => r.status },
        { header: 'Settled At', width: 120, value: (r) => formatPdfTimestampUtc(r.settledAt) },
      ],
    });
    sendPdfResponse(res, pdf, `navrix-statement-${inv.investmentUid}`);
    return { __rawStream: true };
  }

  async getPortfolioSummary(
    userId: string,
    opts?: { range?: string; dateFrom?: string; dateTo?: string },
  ) {
    return getUserInvestmentPortfolioSummary(this.prisma, userId, opts);
  }

  async listUserInterestHistory(
    userId: string,
    rawQuery: Record<string, unknown> = {},
    res?: Response,
  ) {
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'creditedAt',
      allowedSortFields: ['creditedAt', 'amount', 'periodKey'],
    });
    const where: Prisma.InterestRecordWhereInput = { userId };
    if (pq.q) {
      where.OR = [
        { interestUid: { contains: pq.q } },
        { periodKey: { contains: pq.q } },
        { investment: { is: { investmentUid: { contains: pq.q } } } },
      ];
    }
    const createdRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (createdRange) where.creditedAt = createdRange;

    if (!pq.isPaginated && !pq.isPdfExport) {
      return this.prisma.interestRecord.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        include: {
          investment: {
            select: {
              investmentUid: true,
              principalAmount: true,
              interestModel: true,
              interestRate: true,
            },
          },
        },
      });
    }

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
        investment: {
          select: {
            investmentUid: true,
            principalAmount: true,
            interestModel: true,
            interestRate: true,
          },
        },
      },
    });

    if (pq.isPdfExport && res) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Yield Credit History Report',
        subtitle: 'Personal Vault Profit Distributions',
        reportType: 'USER_YIELD_HISTORY',
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: pq.q ? [`Search="${pq.q}"`] : [],
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: 'navrix-yield-history',
        columns: [
          { header: 'Interest ID', width: 105, value: (r) => r.interestUid },
          { header: 'Investment ID', width: 105, value: (r) => r.investment?.investmentUid || '—' },
          { header: 'Period Key', width: 95, value: (r) => r.periodKey },
          {
            header: 'Principal',
            width: 90,
            align: 'right',
            value: (r) => formatPdfAmount(r.principalSnapshot, 'USDT'),
          },
          {
            header: 'Rate',
            width: 70,
            align: 'right',
            value: (r) => `${Number(r.rateApplied).toFixed(2)}%`,
          },
          {
            header: 'Credited Yield',
            width: 95,
            align: 'right',
            value: (r) => `+${formatPdfAmount(r.amount, 'USDT')}`,
          },
          { header: 'Credited At', width: 110, value: (r) => formatPdfTimestampUtc(r.creditedAt) },
        ],
      });
      sendPdfResponse(res, pdf, 'navrix-yield-history');
      return { __rawStream: true };
    }

    return { items, total, page: pagination.page, limit: pagination.limit, pagination };
  }
}

@ApiTags('Investments & Yield')
@Controller('investments')
export class InvestmentsController {
  constructor(private readonly investmentsService: InvestmentsService) {}

  @Get('plans')
  @ApiOperation({ summary: 'List active configurable investment plans' })
  async getPlans() {
    return this.investmentsService.listPlans();
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Lock available wallet balance into an active investment vault' })
  async allocateVault(@CurrentUser() user: AuthenticatedUser, @Body() dto: AllocateVaultDto) {
    return this.investmentsService.allocateFromWalletBalance(user.id, dto);
  }

  @Get('portfolio-summary')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get user investment portfolio summary & trajectory series' })
  async getPortfolioSummary(@CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    const q = req.query as Record<string, unknown>;
    return this.investmentsService.getPortfolioSummary(user.id, {
      range: q?.range ? String(q.range) : undefined,
      dateFrom: q?.dateFrom ? String(q.dateFrom) : undefined,
      dateTo: q?.dateTo ? String(q.dateTo) : undefined,
    });
  }

  @Get('interest-history')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'List credited interest/profit history for user (paginated + PDF export)',
  })
  async getInterestHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.investmentsService.listUserInterestHistory(
      user.id,
      req.query as Record<string, unknown>,
      res,
    );
  }

  @Get()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'List all investments for authenticated user (paginated + PDF export)' })
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.investmentsService.listUserInvestments(
      user.id,
      req.query as Record<string, unknown>,
      res,
    );
  }

  @Get(':id/schedule')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Get complete calendar-day-by-day IST yield schedule for user investment',
  })
  async getSchedule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    const q = req.query as Record<string, unknown>;
    return this.investmentsService.getUserInvestmentSchedule(user.id, id, {
      status: q?.status ? String(q.status) : undefined,
      dateFrom: q?.dateFrom ? String(q.dateFrom) : undefined,
      dateTo: q?.dateTo ? String(q.dateTo) : undefined,
    });
  }

  @Get(':id/statement')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Download PDF statement for an investment position' })
  async downloadStatement(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.investmentsService.downloadStatementPdf(user.id, id, res);
  }

  @Get(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get investment details and interest accruals' })
  async getOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.investmentsService.getUserInvestment(user.id, id);
  }
}

@Module({
  controllers: [InvestmentsController],
  providers: [InvestmentsService],
  exports: [InvestmentsService],
})
export class InvestmentsModule {}
