import {
  All,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { UserRole } from '@navrix/types';
import { PrismaService } from '../common/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { AppException } from '../common/errors/app.exception';
import { sendPdfResponse } from '../common/pdf-export';
import {
  AccountDeletionHttpError,
  adminTerminateActiveUser,
  getAccountDeletionRequestDetail,
  getFinancialObligationsSnapshot,
  getPendingDeletionStatus,
  listAccountDeletionRequests,
  listAdminTerminations,
  restorePendingDeletionAccount,
  sendDeletionVerificationOtp,
  submitUserDeletionRequest,
} from '../common/account-deletion';
import { AuthModule } from '../auth/auth.module';
import { AuthService } from '../auth/auth.service';

const REFRESH_COOKIE = 'navrix_refresh_token';

function rethrowDeletionError(err: unknown): never {
  if (err instanceof AccountDeletionHttpError) {
    throw new AppException(err.code, err.message, err.statusCode, err.details);
  }
  throw err;
}

function extractMeta(req: Request) {
  const rawId = (req as unknown as { id?: unknown }).id;
  return {
    ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
    userAgent: req.headers['user-agent'],
    requestId: rawId ? String(rawId) : undefined,
  };
}

function setRefreshCookie(res: Response, refreshToken: string) {
  const isSecure = process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
  const days = Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 7);
  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: days * 86400_000,
  });
}

@ApiTags('Account Deletion & Recovery')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('account-deletion')
export class AccountDeletionController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
  ) {}

  @Get('summary')
  async getSummary(@CurrentUser() user: AuthenticatedUser) {
    const dbUser = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    const snapshot = await getFinancialObligationsSnapshot(this.prisma, user.id);
    return {
      userUid: dbUser.publicUid,
      userName: dbUser.name,
      userEmail: dbUser.email,
      hasPassword: Boolean(dbUser.passwordHash),
      twoFactorEnabled: Boolean(dbUser.twoFactorEnabled),
      ...snapshot,
    };
  }

  @Post('send-otp')
  async sendOtp(@CurrentUser() user: AuthenticatedUser) {
    try {
      return await sendDeletionVerificationOtp(this.prisma, user.id);
    } catch (err) {
      rethrowDeletionError(err);
    }
  }

  @Post('request')
  async requestDeletion(
    @CurrentUser() user: AuthenticatedUser,
    @Body()
    body: {
      password?: string;
      otpCode?: string;
      confirmGoogleSession?: boolean;
      acknowledged?: boolean;
    },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      const meta = extractMeta(req);
      const result = await submitUserDeletionRequest(this.prisma, {
        userId: user.id,
        password: body?.password,
        otpCode: body?.otpCode,
        confirmGoogleSession: Boolean(body?.confirmGoogleSession),
        acknowledged: Boolean(body?.acknowledged),
        ...meta,
      });
      const updatedUser = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      const recTokens = await this.authService.issueSessionTokens(
        updatedUser,
        meta,
        undefined,
        'RECOVERY_ONLY',
      );
      setRefreshCookie(res, recTokens.refreshToken);
      const delStatus = await getPendingDeletionStatus(this.prisma, user.id);
      return {
        ...result,
        accessToken: recTokens.accessToken,
        user: {
          uid: updatedUser.publicUid,
          name: updatedUser.name,
          email: updatedUser.email,
          role: updatedUser.role,
          status: delStatus.accountStatus,
        },
        accountDeletion: delStatus,
      };
    } catch (err) {
      rethrowDeletionError(err);
    }
  }

  @Get('status')
  async getStatus(@CurrentUser() user: AuthenticatedUser) {
    try {
      return await getPendingDeletionStatus(this.prisma, user.id);
    } catch (err) {
      rethrowDeletionError(err);
    }
  }

  @Post('restore')
  @HttpCode(HttpStatus.OK)
  async restoreAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      const meta = extractMeta(req);
      const restored = await restorePendingDeletionAccount(this.prisma, {
        userId: user.id,
        ...meta,
      });
      const tokens = await this.authService.issueSessionTokens(
        restored.user,
        meta,
        undefined,
        'FULL',
      );
      setRefreshCookie(res, tokens.refreshToken);
      return {
        restored: true,
        requestUid: restored.requestUid,
        restoredAt: restored.restoredAt,
        accessToken: tokens.accessToken,
        user: {
          uid: restored.user.publicUid,
          name: restored.user.name,
          email: restored.user.email,
          role: restored.user.role,
          status: restored.user.status,
        },
      };
    } catch (err) {
      rethrowDeletionError(err);
    }
  }
}

@ApiTags('Admin Account Deletion & Termination')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MASTER_ADMIN)
@Controller('admin')
export class AdminAccountDeletionController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('account-deletions')
  async listDeletions(
    @CurrentUser() admin: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await listAccountDeletionRequests(
      this.prisma,
      req.query as Record<string, unknown>,
      `${admin.name} (${admin.publicUid})`,
    );
    if (result.isPdf) {
      sendPdfResponse(res, result.pdfBuffer, 'navrix-account-deletion-requests');
      return { __rawStream: true };
    }
    return result.data;
  }

  @Get('account-deletions/:uid')
  async getDeletionDetail(@Param('uid') uid: string) {
    try {
      return await getAccountDeletionRequestDetail(this.prisma, uid);
    } catch (err) {
      rethrowDeletionError(err);
    }
  }

  @All('account-deletions/:uid/:action')
  forbidOverride() {
    throw new AppException(
      'ADMIN_OVERRIDE_FORBIDDEN',
      'User-initiated account deletion requests operate automatically under the 24-hour recovery policy and are view-only for administrators.',
      HttpStatus.FORBIDDEN,
    );
  }

  @Post('users/:uid/terminate')
  async terminateActiveUser(
    @Param('uid') uid: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Body()
    body: {
      reasonCategory: string;
      reasonDescription: string;
      confirmationText: string;
      adminPassword?: string;
    },
    @Req() req: Request,
  ) {
    try {
      return await adminTerminateActiveUser(this.prisma, {
        targetUid: uid,
        adminUserId: admin.id,
        reasonCategory: body?.reasonCategory,
        reasonDescription: body?.reasonDescription,
        confirmationText: body?.confirmationText,
        adminPassword: body?.adminPassword,
        ...extractMeta(req),
      });
    } catch (err) {
      rethrowDeletionError(err);
    }
  }

  @Get('terminations')
  async listTerminations(
    @CurrentUser() admin: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await listAdminTerminations(
      this.prisma,
      req.query as Record<string, unknown>,
      `${admin.name} (${admin.publicUid})`,
    );
    if (result.isPdf) {
      sendPdfResponse(res, result.pdfBuffer, 'navrix-admin-terminations');
      return { __rawStream: true };
    }
    return result.data;
  }
}

@Module({
  imports: [AuthModule],
  controllers: [AccountDeletionController, AdminAccountDeletionController],
})
export class AccountDeletionModule {}
