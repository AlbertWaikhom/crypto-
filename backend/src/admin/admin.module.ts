import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import type { Request, Response } from 'express';
import { InterestCalculationModel, UserRole as PrismaUserRole } from '@navrix/database';
import { UserRole } from '@navrix/types';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import { DepositsModule } from '../deposits/deposits.module';
import { AdminService } from './admin.service';

export class RejectReasonDto {
  @ApiProperty({ example: 'On-chain transfer recipient did not match platform vault.' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}

export class CreateInterestDto {
  @ApiProperty({ enum: InterestCalculationModel })
  @IsEnum(InterestCalculationModel)
  calculationModel!: InterestCalculationModel;

  @ApiProperty({ example: 5 })
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  rateOrAmount!: number;

  @ApiProperty({ example: '2026-11-CYCLE-2' })
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  periodKey!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowPolicyOverride?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  overrideReason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;
}

export class CompleteWithdrawalDto {
  @ApiProperty({
    example: '0x8888888888888888888888888888888888888888888888888888888888888801',
  })
  @IsString()
  transactionHash!: string;
}

export class UpdateSettingDto {
  @ApiProperty({ example: 'MIN_DEPOSIT' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  key!: string;

  @ApiProperty({ example: '25' })
  @IsString()
  @MaxLength(2000)
  value!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class CircuitBreakerDto {
  @ApiProperty({
    enum: ['DEPOSITS_ENABLED', 'WITHDRAWALS_ENABLED', 'MAINTENANCE_MODE'],
  })
  @IsString()
  key!: 'DEPOSITS_ENABLED' | 'WITHDRAWALS_ENABLED' | 'MAINTENANCE_MODE';

  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;
}

export class UpsertPlanDto {
  @ApiPropertyOptional({ example: 'NAVRIX-VLT-0001' })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiProperty({ example: 'Core Yield Vault (30 Days)' })
  @IsString()
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: InterestCalculationModel })
  @IsOptional()
  @IsEnum(InterestCalculationModel)
  interestModel?: InterestCalculationModel;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  interestRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  indicativeMinRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  indicativeMaxRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  maxCumulativeYieldRate?: number;

  @ApiPropertyOptional({ example: 'ADMIN_MANUAL' })
  @IsOptional()
  @IsString()
  calculationFrequency?: string;

  @ApiProperty({ example: 30 })
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  durationDays!: number;

  @ApiProperty({ example: 50 })
  @Type(() => Number)
  @IsNumber()
  minAmount!: number;

  @ApiProperty({ example: 50000 })
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  maxAmount!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  supportedAssets?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) =>
    Array.isArray(value)
      ? value
          .map((item) => String(item).trim())
          .filter(Boolean)
          .join(', ')
      : value,
  )
  @IsString()
  supportedNetworks?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  yieldCreditPolicy?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  minProfitWithdrawal?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  termsText?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPaused?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isArchived?: boolean;
}

@ApiTags('Admin & Master Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MASTER_ADMIN)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly auditService: AuditService,
  ) {}

  private buildMeta(user: AuthenticatedUser, req: Request) {
    const rawId = (req as unknown as { id?: unknown }).id;
    return {
      adminId: user.id,
      adminRole: user.role,
      actorEmail: user.email,
      ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
      userAgent: req.headers['user-agent'],
      requestId: rawId ? String(rawId) : undefined,
    };
  }

  @Get('dashboard')
  @ApiOperation({ summary: 'Admin dashboard real-time operational statistics' })
  async getDashboard() {
    return this.adminService.getDashboardStats();
  }

  @Get('master/overview')
  @Roles(UserRole.SUPER_ADMIN, UserRole.MASTER_ADMIN)
  @ApiOperation({
    summary:
      'Master Admin Command Center: Solvency reconciliation, live vault telemetry & circuit breakers',
  })
  async getMasterOverview(@CurrentUser() user: AuthenticatedUser) {
    return this.adminService.getMasterAdminOverview(user.email);
  }

  @Post('master/circuit-breaker')
  @Roles(UserRole.SUPER_ADMIN, UserRole.MASTER_ADMIN)
  @ApiOperation({ summary: 'Toggle Master Admin platform emergency circuit breakers' })
  async toggleCircuitBreaker(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CircuitBreakerDto,
    @Req() req: Request,
  ) {
    return this.adminService.toggleCircuitBreaker(dto, this.buildMeta(user, req));
  }

  @Get('users')
  @ApiOperation({
    summary: 'List all platform users and wallet summaries (paginated + PDF export)',
  })
  async getUsers(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.adminService.listUsers(
      false,
      req.query as Record<string, unknown>,
      res,
      user.email,
    );
  }

  @Get('admin-users')
  @Roles(UserRole.SUPER_ADMIN, UserRole.MASTER_ADMIN)
  @ApiOperation({ summary: 'List all administrative staff accounts' })
  async getAdminUsers(@CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.adminService.listUsers(
      true,
      req.query as Record<string, unknown>,
      undefined,
      user.email,
    );
  }

  @Patch('users/:uid/status')
  @ApiOperation({ summary: 'Suspend or activate a user account' })
  async updateUserStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('uid') uid: string,
    @Body() body: { status: 'ACTIVE' | 'SUSPENDED' },
    @Req() req: Request,
  ) {
    return this.adminService.updateUserStatus(uid, body.status, this.buildMeta(user, req));
  }

  @Patch('users/:uid/role')
  @Roles(UserRole.MASTER_ADMIN)
  @ApiOperation({ summary: 'Master Admin only: Update user/staff role assignment' })
  async updateUserRole(
    @CurrentUser() user: AuthenticatedUser,
    @Param('uid') uid: string,
    @Body() body: { role: PrismaUserRole },
    @Req() req: Request,
  ) {
    return this.adminService.updateUserRole(uid, body.role, this.buildMeta(user, req));
  }

  @Get('deposits')
  @ApiOperation({
    summary: 'List all deposits across users for admin queue (paginated + PDF export)',
  })
  async getDeposits(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.adminService.listDeposits(req.query as Record<string, unknown>, res);
  }

  @Get('deposits/:id')
  @ApiOperation({
    summary:
      'Get full deposit verification detail (requested vs on-chain amount, hashes, confirmations)',
  })
  async getDeposit(@Param('id') id: string) {
    return this.adminService.getDepositDetail(id);
  }

  @Post('deposits/:id/verify')
  @ApiOperation({ summary: 'Run live server-side BEP-20 blockchain verification' })
  async verifyDeposit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.adminService.verifyDeposit(id, this.buildMeta(user, req));
  }

  @Post('deposits/:id/approve')
  @ApiOperation({
    summary:
      'Re-verify on-chain tx, approve deposit, post immutable DEPOSIT ledger entry & activate Investment',
  })
  async approveDeposit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.adminService.approveDeposit(id, this.buildMeta(user, req));
  }

  @Post('deposits/:id/reject')
  @ApiOperation({ summary: 'Reject deposit request with audit trail & notification' })
  async rejectDeposit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RejectReasonDto,
    @Req() req: Request,
  ) {
    return this.adminService.rejectDeposit(id, dto.reason, this.buildMeta(user, req));
  }

  @Get('investments/plan-overview')
  @ApiOperation({
    summary: 'Dynamic vault plan tabs, counts & overview metrics for Yield Management',
  })
  async getYieldPlanOverview(@Req() req: Request) {
    return this.adminService.getYieldPlanOverview(req.query as Record<string, unknown>);
  }

  @Get('yield/overview')
  @ApiOperation({
    summary: 'Automated yield overview, liability coverage, schedule calendar & execution health',
  })
  async getAutomatedYieldOverview() {
    return this.adminService.getAutomatedYieldOverview();
  }

  @Post('yield/backfill-schedules')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Backfill missing schedules & normalize pending times to 12:00 PM IST' })
  async backfillYieldSchedules() {
    return this.adminService.backfillYieldSchedules();
  }

  @Post('yield/reconcile-migration')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Dry-run or execute idempotent legacy investment migration & Historical Yield Reconciliation',
  })
  async reconcileMigration(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { dryRun?: boolean },
    @Req() req: Request,
  ) {
    return this.adminService.reconcileLegacyYieldMigration(
      body?.dryRun !== false,
      this.buildMeta(user, req),
    );
  }

  @Get('investments/:id/schedule')
  @ApiOperation({
    summary: 'Retrieve complete calendar-day-by-calendar-day yield schedule for an investment',
  })
  async getInvestmentSchedule(@Param('id') id: string, @Req() req: Request) {
    const q = req.query as Record<string, unknown>;
    return this.adminService.getInvestmentCompleteSchedule(id, {
      status: q.status ? String(q.status) : undefined,
      dateFrom: q.dateFrom ? String(q.dateFrom) : undefined,
      dateTo: q.dateTo ? String(q.dateTo) : undefined,
    });
  }

  @Get('investments')
  @ApiOperation({ summary: 'List all customer investment records (paginated + PDF export)' })
  async getInvestments(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.adminService.listInvestments(req.query as Record<string, unknown>, res);
  }

  @Get('interest-records')
  @ApiOperation({
    summary: 'List platform-wide yield distribution history (paginated + PDF export)',
  })
  async getInterestRecords(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.adminService.listInterestRecords(req.query as Record<string, unknown>, res);
  }

  @Get('investment-plans/next-code')
  @ApiOperation({ summary: 'Preview next auto-generated NAVRIX-VLT-XXXX vault code' })
  async previewNextVaultCode() {
    return this.adminService.previewNextVaultCode();
  }

  @Get('investment-plans/wallet-assets')
  @ApiOperation({ summary: 'List active receiving wallet assets & networks for vault creation' })
  async getVaultWalletAssets() {
    return this.adminService.getVaultWalletAssets();
  }

  @Get('investment-plans')
  @ApiOperation({
    summary: 'List configurable investment vault plans with live allocation telemetry',
  })
  async listPlans(@Query('includeArchived') includeArchived?: string) {
    return this.adminService.listInvestmentPlans(includeArchived === 'true');
  }

  @Post('investment-plans')
  @ApiOperation({ summary: 'Create a configurable investment vault plan' })
  async upsertPlan(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertPlanDto,
    @Req() req: Request,
  ) {
    return this.adminService.createOrUpsertInvestmentPlan(dto, this.buildMeta(user, req));
  }

  @Put('investment-plans/:code')
  @ApiOperation({ summary: 'Update an existing vault plan (code remains immutable)' })
  async updatePlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body() dto: UpsertPlanDto,
    @Req() req: Request,
  ) {
    return this.adminService.updateInvestmentPlan(code, dto, this.buildMeta(user, req));
  }

  @Patch('investment-plans/:code/status')
  @ApiOperation({ summary: 'Toggle vault plan active/paused/archived status' })
  async updatePlanStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body() body: { isActive?: boolean; isPaused?: boolean; isArchived?: boolean },
    @Req() req: Request,
  ) {
    return this.adminService.updateInvestmentPlanStatus(code, body, this.buildMeta(user, req));
  }

  @Delete('investment-plans/:code')
  @ApiOperation({ summary: 'Archive or remove an unused vault plan' })
  async deletePlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Query('hard') hard: string | undefined,
    @Req() req: Request,
  ) {
    return this.adminService.archiveOrDeletePlan(code, hard === 'true', this.buildMeta(user, req));
  }

  @Post('investments/process-maturities')
  @ApiOperation({ summary: 'Process matured investments and optional auto-releases' })
  async processMaturities() {
    return this.adminService.processDueInvestmentMaturities();
  }

  @Post('investments/:id/release-principal')
  @ApiOperation({ summary: 'Release matured principal back to user available balance' })
  async releasePrincipal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @Req() req: Request,
  ) {
    return this.adminService.releaseInvestmentPrincipal(
      id,
      this.buildMeta(user, req),
      body?.reason,
    );
  }

  @Post('investments/:id/cancel')
  @ApiOperation({ summary: 'Cancel investment and unlock principal back to available balance' })
  async cancelInvestment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RejectReasonDto,
    @Req() req: Request,
  ) {
    return this.adminService.cancelInvestment(id, dto.reason, this.buildMeta(user, req));
  }

  @Post('investments/:id/interest')
  @ApiOperation({
    summary:
      'Calculate and credit interest for a specific period (creates distinct INTEREST ledger entry)',
  })
  async creditInterest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateInterestDto,
    @Req() req: Request,
  ) {
    return this.adminService.creditInvestmentInterest(id, dto, this.buildMeta(user, req));
  }

  @Get('withdrawals/summary')
  @ApiOperation({ summary: 'Real-time database summary counts and USDT totals for withdrawals' })
  async getWithdrawalsSummary() {
    return this.adminService.getWithdrawalsSummary();
  }

  @Get('withdrawals')
  @ApiOperation({ summary: 'List all withdrawal requests (paginated + PDF export)' })
  async getWithdrawals(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.adminService.listWithdrawals(req.query as Record<string, unknown>, res);
  }

  @Post('withdrawals/:id/approve')
  @ApiOperation({ summary: 'Approve pending withdrawal for outbound settlement' })
  async approveWithdrawal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.adminService.approveWithdrawal(id, this.buildMeta(user, req));
  }

  @Post('withdrawals/:id/reject')
  @ApiOperation({
    summary: 'Reject withdrawal and atomically unlock funds back to available balance',
  })
  async rejectWithdrawal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RejectReasonDto,
    @Req() req: Request,
  ) {
    return this.adminService.rejectWithdrawal(id, dto.reason, this.buildMeta(user, req));
  }

  @Post('withdrawals/:id/processing')
  @ApiOperation({ summary: 'Mark approved withdrawal as PROCESSING (broadcast in progress)' })
  async processingWithdrawal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.adminService.markWithdrawalProcessing(id, this.buildMeta(user, req));
  }

  @Post('withdrawals/:id/fail')
  @ApiOperation({
    summary: 'Mark withdrawal FAILED after checking chain/ledger and atomically refund escrow',
  })
  async failWithdrawal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RejectReasonDto,
    @Req() req: Request,
  ) {
    return this.adminService.failWithdrawal(id, dto.reason, this.buildMeta(user, req));
  }

  @Post('withdrawals/:id/complete')
  @ApiOperation({
    summary: 'Record outbound BSC tx hash and create final immutable WITHDRAWAL ledger debit',
  })
  async completeWithdrawal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CompleteWithdrawalDto,
    @Req() req: Request,
  ) {
    return this.adminService.completeWithdrawal(id, dto.transactionHash, this.buildMeta(user, req));
  }

  @Get('ledger')
  @ApiOperation({
    summary: 'Explore full platform immutable double-entry ledger (paginated + PDF export)',
  })
  async getLedger(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.adminService.listAllLedger(req.query as Record<string, unknown>, res, user.email);
  }

  @Get('blockchain-transactions')
  @ApiOperation({
    summary: 'List verified inbound & outbound blockchain transactions (paginated + PDF export)',
  })
  async getBlockchainTxs(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.adminService.listBlockchainTransactions(req.query as Record<string, unknown>, res);
  }

  @Get('audit-logs')
  @ApiOperation({
    summary: 'List immutable administrative audit trail records (paginated + PDF export)',
  })
  async getAuditLogs(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.adminService.listAuditLogs(req.query as Record<string, unknown>, res, user.email);
  }

  @Get('settings')
  @Roles(UserRole.SUPER_ADMIN, UserRole.MASTER_ADMIN)
  @ApiOperation({ summary: 'List configurable system settings' })
  async getSettings() {
    return this.adminService.listSettings();
  }

  @Put('settings')
  @Roles(UserRole.SUPER_ADMIN, UserRole.MASTER_ADMIN)
  @ApiOperation({ summary: 'Update a system setting with immutable audit trail' })
  async updateSetting(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateSettingDto,
    @Req() req: Request,
  ) {
    return this.adminService.updateSetting(dto, this.buildMeta(user, req));
  }

  @Get('wallets')
  @ApiOperation({ summary: 'List configured multi-network platform payment & payout wallets' })
  async getWallets() {
    return this.adminService.listWallets();
  }

  @Post('wallets')
  @ApiOperation({ summary: 'Create a configured platform payment & payout network wallet' })
  async createWallet(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
  ) {
    return this.adminService.createWallet(body, this.buildMeta(user, req));
  }

  @Put('wallets/:id')
  @ApiOperation({ summary: 'Update platform network wallet limits, fees, address, or status' })
  async updateWallet(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
  ) {
    return this.adminService.updateWallet(id, body, this.buildMeta(user, req));
  }

  @Delete('wallets/:id')
  @ApiOperation({ summary: 'Remove a configured platform network wallet' })
  async deleteWallet(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.adminService.deleteWallet(id, this.buildMeta(user, req));
  }
}

@Module({
  imports: [DepositsModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
