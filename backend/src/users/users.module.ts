import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
  Put,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { Request, Response } from 'express';
import * as fsPromises from 'fs/promises';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../common/prisma.service';
import { AppException } from '../common/errors/app.exception';
import { SettingsService } from '../settings/settings.service';
import {
  buildUnifiedMePayload,
  decodeBase64Avatar,
  deleteLocalAvatarIfOwned,
  normalizePreferencesInput,
  normalizeProfileUpdateInput,
  resolveSafeAvatarReadPath,
  saveUserAvatarBuffer,
} from '../common/account-settings';
import {
  deleteUserPayoutWalletRecord,
  getPlatformConfiguredWallets,
  listUserPayoutWalletsNormalized,
  resolveWithdrawalNetworksFromWallets,
  setDefaultUserPayoutWalletRecord,
  upsertUserPayoutWalletRecord,
} from '../common/withdrawal-service';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;
}

export class UpdatePreferencesDto {
  @IsOptional()
  @IsString()
  @MaxLength(24)
  preferredLanguage?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @IsOptional()
  @IsBoolean()
  emailNotificationsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  investmentNotificationsEnabled?: boolean;
}

export class UpdateComplianceDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  taxResidency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  taxIdNumber?: string;

  @IsOptional()
  @IsBoolean()
  acceptTerms?: boolean;

  @IsOptional()
  @IsBoolean()
  acceptPrivacyPolicy?: boolean;

  @IsOptional()
  @IsBoolean()
  acceptRiskDisclosure?: boolean;

  @IsOptional()
  @IsBoolean()
  acceptInvestmentAgreement?: boolean;
}

@Injectable()
export class UsersService {
  private readonly payoutWalletLockHours = Math.max(
    0,
    Number(process.env.PAYOUT_WALLET_CHANGE_LOCK_HOURS ?? 0),
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly settingsService: SettingsService,
  ) {}

  async listPayoutWallets(userId: string) {
    const [runtime, walletsConfig] = await Promise.all([
      this.settingsService.getRuntimeSettings(),
      getPlatformConfiguredWallets(this.prisma),
    ]);
    const supportedNetworks = resolveWithdrawalNetworksFromWallets(walletsConfig, runtime);
    const wallets = await listUserPayoutWalletsNormalized(this.prisma, userId);
    return { wallets, supportedNetworks };
  }

  async upsertPayoutWallet(userId: string, body: Record<string, unknown>) {
    const runtime = await this.settingsService.getRuntimeSettings();
    const res = await upsertUserPayoutWalletRecord(
      this.prisma,
      userId,
      {
        walletId: typeof body.walletId === 'string' ? body.walletId : undefined,
        address: typeof body.address === 'string' ? body.address : undefined,
        confirmAddress: typeof body.confirmAddress === 'string' ? body.confirmAddress : undefined,
        network: typeof body.network === 'string' ? body.network : undefined,
        asset: typeof body.asset === 'string' ? body.asset : undefined,
        label: typeof body.label === 'string' ? body.label : undefined,
        isDefault:
          body.setDefault !== undefined
            ? Boolean(body.setDefault)
            : body.isDefault !== undefined
              ? Boolean(body.isDefault)
              : undefined,
        password: typeof body.password === 'string' ? body.password : undefined,
        otp: typeof body.otp === 'string' ? body.otp : undefined,
      },
      runtime,
      this.payoutWalletLockHours,
    );
    if (!res.ok) {
      throw new AppException(res.code, res.message, res.status);
    }
    return this.getMe(userId);
  }

  async setDefaultPayoutWallet(userId: string, walletId: string) {
    const res = await setDefaultUserPayoutWalletRecord(this.prisma, userId, walletId);
    if (!res.ok) {
      throw new AppException(res.code, res.message, res.status);
    }
    return this.getMe(userId);
  }

  async deletePayoutWallet(userId: string, walletId: string) {
    const res = await deleteUserPayoutWalletRecord(this.prisma, userId, walletId);
    if (!res.ok) {
      throw new AppException(res.code, res.message, res.status);
    }
    return this.getMe(userId);
  }

  async getMe(userId: string) {
    return buildUnifiedMePayload(this.prisma, userId);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const parsed = normalizeProfileUpdateInput(dto as unknown as Record<string, unknown>);
    if (!parsed.ok) {
      throw new AppException(parsed.code, parsed.message, HttpStatus.BAD_REQUEST);
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: parsed.data,
    });
    return this.getMe(userId);
  }

  async updatePreferences(userId: string, dto: UpdatePreferencesDto) {
    const parsed = normalizePreferencesInput(dto as unknown as Record<string, unknown>);
    if (!parsed.ok) {
      throw new AppException(parsed.code, parsed.message, HttpStatus.BAD_REQUEST);
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: parsed.data,
    });
    return this.getMe(userId);
  }

  async uploadAvatar(userId: string, file?: { buffer?: Buffer }, imageBase64?: unknown) {
    const buffer = file?.buffer || decodeBase64Avatar(imageBase64);
    if (!buffer) {
      throw new AppException(
        'AVATAR_IMAGE_REQUIRED',
        'Upload a valid PNG, JPEG, or WebP profile image (up to 2 MB).',
        HttpStatus.BAD_REQUEST,
      );
    }

    const existing = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { avatarUrl: true },
    });

    try {
      const stored = await saveUserAvatarBuffer(buffer);
      await this.prisma.user.update({
        where: { id: userId },
        data: { avatarUrl: stored.avatarUrl },
      });
      await deleteLocalAvatarIfOwned(existing.avatarUrl);
      return this.getMe(userId);
    } catch (err: any) {
      throw new AppException(
        err?.code || 'INVALID_AVATAR_FORMAT',
        err?.message || 'Unable to process profile picture.',
        err?.status || HttpStatus.BAD_REQUEST,
      );
    }
  }

  async removeAvatar(userId: string) {
    const existing = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { avatarUrl: true },
    });
    await this.prisma.user.update({
      where: { id: userId },
      data: { avatarUrl: null },
    });
    await deleteLocalAvatarIfOwned(existing.avatarUrl);
    return this.getMe(userId);
  }

  async updateCompliance(userId: string, dto: UpdateComplianceDto) {
    const now = new Date();
    const maskedTax = dto.taxIdNumber ? `***-${dto.taxIdNumber.trim().slice(-4)}` : undefined;

    await this.prisma.complianceProfile.upsert({
      where: { userId },
      update: {
        ...(dto.country !== undefined ? { country: dto.country.trim() || null } : {}),
        ...(dto.taxResidency !== undefined
          ? { taxResidency: dto.taxResidency.trim() || null }
          : {}),
        ...(maskedTax !== undefined ? { taxIdMasked: maskedTax } : {}),
        ...(dto.acceptTerms ? { termsAcceptedAt: now } : {}),
        ...(dto.acceptPrivacyPolicy ? { privacyAcceptedAt: now } : {}),
        ...(dto.acceptRiskDisclosure ? { riskDisclosureAcceptedAt: now } : {}),
        ...(dto.acceptInvestmentAgreement ? { investmentAgreementAcceptedAt: now } : {}),
      },
      create: {
        userId,
        country: dto.country?.trim() || null,
        taxResidency: dto.taxResidency?.trim() || null,
        taxIdMasked: maskedTax || null,
        termsAcceptedAt: dto.acceptTerms ? now : null,
        privacyAcceptedAt: dto.acceptPrivacyPolicy ? now : null,
        riskDisclosureAcceptedAt: dto.acceptRiskDisclosure ? now : null,
        investmentAgreementAcceptedAt: dto.acceptInvestmentAgreement ? now : null,
      },
    });

    return this.getMe(userId);
  }
}

@ApiTags('Users & Account Settings')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get authenticated user profile, preferences and payout info' })
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getMe(user.id);
  }

  @Patch('me')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Update authenticated user profile fields (name, phone, country)' })
  async updateMe(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(user.id, dto);
  }

  @Patch('me/preferences')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Update language, timezone and notification preferences' })
  async updatePreferences(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePreferencesDto,
  ) {
    return this.usersService.updatePreferences(user.id, dto);
  }

  @Post('me/avatar')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('avatar'))
  @ApiOperation({ summary: 'Upload or replace profile picture' })
  async uploadAvatar(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
  ) {
    return this.usersService.uploadAvatar(user.id, file, (req.body as any)?.imageBase64);
  }

  @Delete('me/avatar')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Remove custom profile picture' })
  async removeAvatar(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.removeAvatar(user.id);
  }

  @Get('avatars/:filename')
  @ApiOperation({ summary: 'Serve uploaded user avatar image' })
  async serveAvatar(@Param('filename') filename: string, @Res() res: Response) {
    const resolved = resolveSafeAvatarReadPath(filename);
    if (!resolved) {
      throw new AppException('AVATAR_NOT_FOUND', 'Avatar not found.', HttpStatus.NOT_FOUND);
    }
    try {
      const buf = await fsPromises.readFile(resolved.filePath);
      res.setHeader('Content-Type', resolved.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      throw new AppException('AVATAR_NOT_FOUND', 'Avatar not found.', HttpStatus.NOT_FOUND);
    }
  }

  @Put('me/compliance')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Update configurable compliance placeholders (Country, Tax Residency, Disclosures)',
  })
  async updateCompliance(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateComplianceDto) {
    return this.usersService.updateCompliance(user.id, dto);
  }

  @Get('me/payout-wallets')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'List user saved multi-network payout wallets and active admin networks',
  })
  async listPayoutWallets(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.listPayoutWallets(user.id);
  }

  @Post('me/payout-wallets')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Add a verified multi-network payout wallet' })
  async addPayoutWallet(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: Record<string, unknown>,
  ) {
    return this.usersService.upsertPayoutWallet(user.id, body);
  }

  @Patch('me/payout-wallets/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Update or set default on a saved payout wallet' })
  async updatePayoutWalletById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    if (
      body.setDefault === true &&
      body.address === undefined &&
      body.network === undefined &&
      body.label === undefined
    ) {
      return this.usersService.setDefaultPayoutWallet(user.id, id);
    }
    return this.usersService.upsertPayoutWallet(user.id, { ...body, walletId: id });
  }

  @Delete('me/payout-wallets/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Delete a saved payout wallet' })
  async deletePayoutWalletById(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.usersService.deletePayoutWallet(user.id, id);
  }

  @Put('me/payout-wallet')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Legacy/single-endpoint payout wallet save/update (multi-network aware)',
  })
  async updatePayoutWallet(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: Record<string, unknown>,
  ) {
    return this.usersService.upsertPayoutWallet(user.id, {
      ...body,
      network: typeof body.network === 'string' ? body.network : 'BEP20',
      isDefault: body.isDefault !== undefined ? Boolean(body.isDefault) : true,
    });
  }
}

@Module({
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
