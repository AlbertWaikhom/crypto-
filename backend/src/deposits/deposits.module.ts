import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsNumber, IsOptional, IsPositive, IsString, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { DepositStateService } from './deposit-state.service';
import { DepositsService } from './deposits.service';

export class CreateDepositDto {
  @ApiProperty({ example: 100 })
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  amount!: number;

  @ApiPropertyOptional({ example: 'BNB_SMART_CHAIN' })
  @IsOptional()
  @IsString()
  network?: string;

  @ApiPropertyOptional({ example: 'NAVRIX-CORE-30D' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  planCode?: string;

  @ApiPropertyOptional({
    example: '0x9999999999999999999999999999999999999999999999999999999999999901',
  })
  @IsOptional()
  @IsString()
  transactionHash?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  submittedTxTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  screenshotBase64?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  screenshotMimeType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  token?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  paymentMethodId?: string;
}

export class SubmitPaymentBodyDto {
  @ApiProperty({
    example: '0x9999999999999999999999999999999999999999999999999999999999999901',
  })
  @IsString()
  transactionHash!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  submittedTxTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  screenshotBase64?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  screenshotMimeType?: string;
}

function decodeBase64File(
  raw?: string,
  mimeType?: string,
): { buffer: Buffer; mimetype: string; size: number } | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const idx = trimmed.indexOf(',');
  const b64 = trimmed.startsWith('data:') && idx > 0 ? trimmed.slice(idx + 1) : trimmed;
  try {
    const buffer = Buffer.from(b64, 'base64');
    if (buffer.length === 0 || buffer.length > 6 * 1024 * 1024) return undefined;
    return { buffer, mimetype: mimeType || 'image/png', size: buffer.length };
  } catch {
    return undefined;
  }
}

@ApiTags('Deposits')
@Controller('deposits')
export class DepositsController {
  constructor(private readonly depositsService: DepositsService) {}

  @Get('config')
  @ApiOperation({
    summary: 'Get active BEP-20 USDT deposit network config, limits, receiving wallet & QR',
  })
  async getConfig() {
    return this.depositsService.getPublicDepositConfig();
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(
    FileInterceptor('screenshot', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  @ApiOperation({
    summary:
      'Create a deposit request (supports one-step submission when transactionHash is supplied)',
  })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateDepositDto,
    @Req() req: Request,
    @UploadedFile()
    file?: { buffer: Buffer; mimetype: string; size: number },
  ) {
    return this.depositsService.createDeposit({
      userId: user.id,
      amount: dto.amount,
      network: dto.network,
      planCode: dto.planCode,
      transactionHash: dto.transactionHash,
      submittedTxTime: dto.submittedTxTime,
      notes: dto.notes,
      screenshotFile: file || decodeBase64File(dto.screenshotBase64, dto.screenshotMimeType),
      ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
    });
  }

  @Get()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'List all deposits for the authenticated user (paginated + PDF export)',
  })
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.depositsService.listUserDeposits(
      user.id,
      req.query as Record<string, unknown>,
      res,
    );
  }

  @Get(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Retrieve deposit details & QR payment instructions' })
  async getOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.depositsService.getUserDepositByUid(user.id, id);
  }

  @Post(':id/submit-payment')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(
    FileInterceptor('screenshot', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  @ApiOperation({
    summary:
      'Submit mandatory BSC transaction hash + optional payment screenshot for blockchain verification',
  })
  async submitPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: SubmitPaymentBodyDto,
    @Req() req: Request,
    @UploadedFile()
    file?: { buffer: Buffer; mimetype: string; size: number },
  ) {
    return this.depositsService.submitPayment({
      userId: user.id,
      depositUidOrId: id,
      transactionHash: body.transactionHash,
      submittedTxTime: body.submittedTxTime,
      notes: body.notes,
      screenshotFile: file || decodeBase64File(body.screenshotBase64, body.screenshotMimeType),
      ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
    });
  }

  @Get(':id/screenshot')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Stream private payment screenshot (restricted to owner or admin)',
  })
  async streamScreenshot(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const file = await this.depositsService.readAuthorizedScreenshot({
      requesterId: user.id,
      requesterRole: user.role,
      depositUidOrId: id,
    });

    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(file.buffer);
    return { __rawStream: true };
  }
}

@Module({
  controllers: [DepositsController],
  providers: [DepositStateService, DepositsService],
  exports: [DepositStateService, DepositsService],
})
export class DepositsModule {}
