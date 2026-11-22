import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import {
  AccountDeletionStatus,
  nextReadableUid,
  Prisma,
  PrismaClient,
  TerminationReasonCategory,
  UserRole,
  UserStatus,
} from '@navrix/database';
import {
  AuditAction,
  isAdminRole,
  NotificationEventType,
  TERMINATION_REASON_LABELS,
} from '@navrix/types';
import { BRAND_CONFIG } from '@navrix/config';
import {
  buildDateRangeFilter,
  buildDeterministicOrderBy,
  buildPaginationMeta,
  MAX_PDF_EXPORT_ROWS,
  parsePaginationQuery,
} from './pagination';
import { formatPdfTimestampUtc, generateNavrixPdfBuffer } from './pdf-export';

export const RECOVERY_PERIOD_MS = 24 * 3600 * 1000;

export class AccountDeletionHttpError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AccountDeletionHttpError';
  }
}

export interface FinancialObligationsSnapshot {
  availableWalletBalance: string;
  availableProfit: string;
  lockedInvestmentCapital: string;
  pendingWithdrawals: string;
  activeInvestmentCount: number;
  pendingDepositCount: number;
  pendingWithdrawalCount: number;
  recoveryPeriodHours: number;
  hasUnresolvedObligations: boolean;
  blockerReasons: string[];
}

function formatUtcTimestamp(date: Date): string {
  return date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getPublicPortalBaseUrl(): string {
  const configured = (process.env.WEB_URL || '').trim().replace(/\/+$/, '');
  if (configured && !configured.includes('localhost')) {
    return configured;
  }
  return 'https://testing.navrix.net';
}

function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function buildNavrixDeletionEmailHtml(opts: {
  badge: string;
  badgeColor: string;
  title: string;
  subtitle: string;
  greeting?: string;
  bodyHtml?: string;
  rows?: Array<{ label: string; value: string; mono?: boolean; accent?: string }>;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
}): string {
  const nowUtc = formatUtcTimestamp(new Date());
  const rowsHtml =
    opts.rows && opts.rows.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0;background:#0c1322;border:1px solid rgba(148,163,184,0.2);border-radius:12px;border-collapse:separate;">
          ${opts.rows
            .map(
              (r, i) => `
              <tr>
                <td style="padding:10px 14px;font-size:12px;color:#94a3b8;font-weight:600;border-bottom:${
                  i === opts.rows!.length - 1 ? 'none' : '1px solid rgba(148,163,184,0.12)'
                };width:40%;">${escapeHtml(r.label)}</td>
                <td style="padding:10px 14px;font-size:13px;color:${
                  r.accent || '#f8fafc'
                };font-weight:700;text-align:right;border-bottom:${
                  i === opts.rows!.length - 1 ? 'none' : '1px solid rgba(148,163,184,0.12)'
                };font-family:${
                  r.mono ? "'SFMono-Regular',Consolas,monospace" : 'inherit'
                };word-break:break-word;">${escapeHtml(r.value)}</td>
              </tr>`,
            )
            .join('')}
        </table>`
      : '';

  const ctaHtml =
    opts.ctaLabel && opts.ctaUrl
      ? `<div style="text-align:center;margin:24px 0 8px;">
           <a href="${escapeHtml(opts.ctaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;background:linear-gradient(135deg,#fde68a 0%,#f5b82e 55%,#d99b1e 100%);color:#070b14;font-size:13px;font-weight:800;text-decoration:none;border-radius:10px;">
             ${escapeHtml(opts.ctaLabel)} &rarr;
           </a>
         </div>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>${escapeHtml(opts.title)}</title></head>
  <body style="margin:0;padding:24px 12px;background:#04070e;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f8fafc;">
    <div style="max-width:560px;margin:0 auto;background:#070b14;border:1px solid rgba(245,184,46,0.34);border-radius:18px;overflow:hidden;">
      <div style="padding:20px 26px;background:#0f172a;border-bottom:1px solid rgba(245,184,46,0.2);display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-size:16px;font-weight:900;letter-spacing:0.15em;color:#f5b82e;">${escapeHtml(BRAND_CONFIG.name)}</div>
          <div style="font-size:11px;color:#94a3b8;">ACCOUNT LIFECYCLE &amp; GOVERNANCE</div>
        </div>
        <div style="font-size:11px;color:#64748b;font-family:monospace;">${escapeHtml(nowUtc)}</div>
      </div>
      <div style="padding:26px;">
        <div style="display:inline-block;padding:4px 11px;border-radius:999px;border:1px solid ${opts.badgeColor};color:${opts.badgeColor};font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;margin-bottom:14px;">
          ${escapeHtml(opts.badge)}
        </div>
        <h1 style="margin:0 0 6px;font-size:20px;font-weight:800;color:#ffffff;">${escapeHtml(opts.title)}</h1>
        <p style="margin:0 0 16px;font-size:13px;font-weight:600;color:#fcd34d;">${escapeHtml(opts.subtitle)}</p>
        ${opts.greeting ? `<p style="margin:0 0 12px;font-size:14px;color:#f1f5f9;font-weight:600;">${escapeHtml(opts.greeting)}</p>` : ''}
        ${opts.bodyHtml ? `<div style="font-size:14px;color:#cbd5e1;line-height:1.65;">${opts.bodyHtml}</div>` : ''}
        ${rowsHtml}
        ${ctaHtml}
        ${
          opts.footerNote
            ? `<div style="margin-top:20px;padding:12px 14px;border-radius:10px;background:rgba(15,23,42,0.7);border:1px solid rgba(148,163,184,0.16);font-size:12px;color:#94a3b8;line-height:1.55;">${opts.footerNote}</div>`
            : ''
        }
      </div>
      <div style="padding:16px 26px;background:#050811;border-top:1px solid rgba(148,163,184,0.14);font-size:11px;color:#64748b;text-align:center;">
        NAVRIX Support Team &middot; Immutable Financial &amp; Governance Infrastructure
      </div>
    </div>
  </body>
</html>`;
}

async function resolveAdminAlertEmail(db: PrismaClient): Promise<string> {
  try {
    const setting = await db.systemSetting.findUnique({
      where: { key: 'ADMIN_NOTIFICATION_EMAIL' },
    });
    if (setting?.value && setting.value.includes('@')) {
      return setting.value.trim().toLowerCase();
    }
  } catch {
    // fallback to env/default
  }
  return (process.env.ADMIN_NOTIFICATION_EMAIL || 'cybercrimebimphal9@gmail.com')
    .trim()
    .toLowerCase();
}

async function queueAndSendEmail(
  db: PrismaClient,
  params: {
    eventKey: string;
    to: string;
    subject: string;
    html: string;
  },
): Promise<void> {
  const recipient = String(params.to || '')
    .trim()
    .toLowerCase();
  if (!recipient || !recipient.includes('@')) return;
  const isMockAddress = recipient.endsWith('.local') || recipient.endsWith('.example');

  try {
    const existing = await db.emailDispatchLog.findUnique({
      where: { eventKey: params.eventKey },
    });
    if (existing && existing.status === 'SENT') return;

    const record = existing
      ? existing
      : await db.emailDispatchLog.create({
          data: {
            eventKey: params.eventKey,
            recipient,
            subject: params.subject,
            htmlBody: params.html,
            status: 'PENDING',
            attempts: 0,
            nextRetryAt: new Date(),
          },
        });

    if (isMockAddress || !isSmtpConfigured()) {
      await db.emailDispatchLog.update({
        where: { id: record.id },
        data: {
          status: isMockAddress ? 'SKIPPED_LOCAL' : 'QUEUED_NO_SMTP',
          attempts: record.attempts + 1,
          sentAt: new Date(),
        },
      });
      return;
    }

    const port = Number(process.env.SMTP_PORT || 465);
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.hostinger.com',
      port,
      secure: port === 465 || process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.SMTP_USER || 'noreply@navrix.net',
        pass: process.env.SMTP_PASS,
      },
    });
    const rawFrom = (process.env.SMTP_FROM || '').trim();
    const userEmail = process.env.SMTP_USER || 'noreply@navrix.net';
    const from =
      rawFrom && rawFrom.includes('<')
        ? rawFrom
        : `"${BRAND_CONFIG.name} Support Team" <${userEmail}>`;

    await transporter.sendMail({
      from,
      to: recipient,
      subject: params.subject,
      html: params.html,
    });

    await db.emailDispatchLog.update({
      where: { id: record.id },
      data: {
        status: 'SENT',
        attempts: record.attempts + 1,
        sentAt: new Date(),
        lastError: null,
        nextRetryAt: null,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db.emailDispatchLog
      .updateMany({
        where: { eventKey: params.eventKey, status: { not: 'SENT' } },
        data: {
          status: 'RETRYING',
          attempts: { increment: 1 },
          lastError: msg.slice(0, 480),
          nextRetryAt: new Date(Date.now() + 5 * 60_000),
        },
      })
      .catch(() => undefined);
  }
}

export async function flushPendingEmailDispatches(db: PrismaClient): Promise<number> {
  if (!isSmtpConfigured()) return 0;
  const now = new Date();
  const pending = await db.emailDispatchLog.findMany({
    where: {
      status: { in: ['PENDING', 'RETRYING'] },
      attempts: { lt: 5 },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    take: 25,
    orderBy: { createdAt: 'asc' },
  });

  let sentCount = 0;
  for (const item of pending) {
    await queueAndSendEmail(db, {
      eventKey: item.eventKey,
      to: item.recipient,
      subject: item.subject,
      html: item.htmlBody,
    });
    sentCount += 1;
  }
  return sentCount;
}

function hashOtpCode(userId: string, tokenType: string, otp: string): string {
  const secret = process.env.JWT_SECRET || 'dev_only_fallback_jwt_secret';
  return crypto
    .createHash('sha256')
    .update(`${userId}:${tokenType}:${otp}:${secret}`)
    .digest('hex');
}

export async function getFinancialObligationsSnapshot(
  db: PrismaClient | Prisma.TransactionClient,
  userId: string,
): Promise<FinancialObligationsSnapshot> {
  const [wallet, activeInvestmentCount, pendingDepositCount, pendingWithdrawalCount] =
    await Promise.all([
      db.wallet.findUnique({ where: { userId_asset: { userId, asset: 'USDT' } } }),
      db.investment.count({
        where: { userId, status: { in: ['ACTIVE', 'MATURED'] } },
      }),
      db.deposit.count({
        where: {
          userId,
          status: {
            in: ['PENDING_PAYMENT', 'PAYMENT_SUBMITTED', 'BLOCKCHAIN_DETECTED', 'UNDER_REVIEW'],
          },
        },
      }),
      db.withdrawal.count({
        where: {
          userId,
          status: { in: ['PENDING_REVIEW', 'APPROVED', 'PROCESSING'] },
        },
      }),
    ]);

  const avail = wallet ? Number(wallet.availableBalance) : 0;
  const availProfit = wallet ? Number(wallet.availableProfit) : 0;
  const locked = wallet ? Number(wallet.lockedBalance) : 0;
  const invested = wallet ? Number(wallet.investedBalance) : 0;
  const pendingWdr = wallet ? Number(wallet.pendingWithdrawal) : 0;

  const blockerReasons: string[] = [];
  if (avail > 0) blockerReasons.push(`Available wallet balance of ${avail.toFixed(2)} USDT`);
  if (invested > 0 || activeInvestmentCount > 0) {
    blockerReasons.push(
      `Locked investment capital of ${invested.toFixed(2)} USDT across ${activeInvestmentCount} active position(s)`,
    );
  }
  if (locked > 0 || pendingWdr > 0 || pendingWithdrawalCount > 0) {
    blockerReasons.push(
      `Pending withdrawal obligations (${Math.max(locked, pendingWdr).toFixed(2)} USDT / ${pendingWithdrawalCount} request(s))`,
    );
  }
  if (pendingDepositCount > 0) {
    blockerReasons.push(`${pendingDepositCount} unsettled deposit verification request(s)`);
  }

  return {
    availableWalletBalance: avail.toFixed(2),
    availableProfit: availProfit.toFixed(2),
    lockedInvestmentCapital: invested.toFixed(2),
    pendingWithdrawals: Math.max(locked, pendingWdr).toFixed(2),
    activeInvestmentCount,
    pendingDepositCount,
    pendingWithdrawalCount,
    recoveryPeriodHours: 24,
    hasUnresolvedObligations: blockerReasons.length > 0,
    blockerReasons,
  };
}

export async function sendDeletionVerificationOtp(db: PrismaClient, userId: string) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new AccountDeletionHttpError('USER_NOT_FOUND', 'User account not found.', 404);
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const tokenHash = hashOtpCode(user.id, 'ACCOUNT_DELETE_OTP', otp);
  const expiresAt = new Date(Date.now() + 10 * 60_000);

  await db.authToken.create({
    data: {
      userId: user.id,
      tokenType: 'ACCOUNT_DELETE_OTP',
      tokenHash,
      expiresAt,
    },
  });

  const html = buildNavrixDeletionEmailHtml({
    badge: 'Security Verification Code',
    badgeColor: '#f5b82e',
    title: 'Account Deletion Verification Code',
    subtitle: 'Confirm your identity before scheduling deletion',
    greeting: `Hello ${user.name},`,
    bodyHtml: `Enter the 6-digit security verification code below to confirm your account deletion request:<div style="margin:18px 0;padding:14px;background:#0c1322;border:1px dashed #f5b82e;border-radius:12px;text-align:center;font-family:monospace;font-size:28px;font-weight:800;letter-spacing:0.2em;color:#f5b82e;">${otp}</div><p style="font-size:12px;color:#94a3b8;">This code expires in 10 minutes.</p>`,
  });

  await queueAndSendEmail(db, {
    eventKey: `del-otp:${user.id}:${tokenHash.slice(0, 16)}`,
    to: user.email,
    subject: `${otp} is your NAVRIX Account Deletion Verification Code`,
    html,
  });

  return {
    otpSent: true,
    expiresInSeconds: 600,
    otpPreview: process.env.NODE_ENV !== 'production' ? otp : undefined,
  };
}

export async function submitUserDeletionRequest(
  db: PrismaClient,
  params: {
    userId: string;
    password?: string;
    otpCode?: string;
    confirmGoogleSession?: boolean;
    acknowledged: boolean;
    ipAddress?: string;
    userAgent?: string;
    requestId?: string;
  },
) {
  if (!params.acknowledged) {
    throw new AccountDeletionHttpError(
      'ACKNOWLEDGMENT_REQUIRED',
      'You must confirm the account deletion acknowledgment checkbox before submitting.',
      400,
    );
  }

  const now = new Date();
  const recoveryDeadline = new Date(now.getTime() + RECOVERY_PERIOD_MS);

  const txResult = await db.$transaction(async (tx) => {
    const lockedUsers = await tx.$queryRaw<
      Array<{
        id: string;
        public_uid: string;
        name: string;
        email: string;
        role: string;
        status: string;
        password_hash: string | null;
        two_factor_enabled: number | boolean;
      }>
    >`SELECT id, public_uid, name, email, role, status, password_hash, two_factor_enabled FROM users WHERE id = ${params.userId} FOR UPDATE`;

    const userRow = lockedUsers[0];
    if (!userRow) {
      throw new AccountDeletionHttpError('USER_NOT_FOUND', 'User account not found.', 404);
    }

    if (isAdminRole(userRow.role)) {
      throw new AccountDeletionHttpError(
        'ADMIN_SELF_DELETION_BLOCKED',
        'Administrative operator accounts cannot self-delete via the user portal. Revoke admin privileges first via Master Admin.',
        403,
      );
    }

    if (userRow.status === UserStatus.PENDING_DELETION) {
      throw new AccountDeletionHttpError(
        'DELETION_ALREADY_PENDING',
        'An account deletion request is already pending for this account.',
        409,
      );
    }

    if (userRow.status !== UserStatus.ACTIVE) {
      throw new AccountDeletionHttpError(
        'ACCOUNT_NOT_ACTIVE',
        `Account cannot request deletion while status is ${userRow.status}.`,
        400,
      );
    }

    const existingPending = await tx.accountDeletionRequest.findFirst({
      where: { userId: userRow.id, status: AccountDeletionStatus.PENDING_DELETION },
    });
    if (existingPending) {
      throw new AccountDeletionHttpError(
        'DELETION_ALREADY_PENDING',
        'An active deletion request already exists for this account.',
        409,
      );
    }

    // Reauthentication enforcement
    if (userRow.password_hash) {
      const pwd = String(params.password || '');
      if (!pwd) {
        throw new AccountDeletionHttpError(
          'PASSWORD_REQUIRED',
          'Enter your current account password to confirm account deletion.',
          400,
        );
      }
      let valid = await bcrypt.compare(pwd, userRow.password_hash);
      if (!valid && pwd.trim() !== pwd) {
        valid = await bcrypt.compare(pwd.trim(), userRow.password_hash);
      }
      if (!valid) {
        throw new AccountDeletionHttpError(
          'INVALID_PASSWORD',
          'Password verification failed. Please re-enter your current password.',
          401,
        );
      }
    } else if (!params.confirmGoogleSession && !params.otpCode) {
      throw new AccountDeletionHttpError(
        'REAUTH_REQUIRED',
        'Complete email verification or Google session confirmation before requesting deletion.',
        400,
      );
    }

    if (Boolean(userRow.two_factor_enabled)) {
      const code = String(params.otpCode || '').replace(/\D/g, '');
      if (code.length !== 6) {
        throw new AccountDeletionHttpError(
          'TWO_FACTOR_CODE_REQUIRED',
          'A valid 6-digit verification code is required when 2FA is enabled.',
          400,
        );
      }
      const tokenHash = hashOtpCode(userRow.id, 'ACCOUNT_DELETE_OTP', code);
      const token = await tx.authToken.findUnique({ where: { tokenHash } });
      if (!token || token.userId !== userRow.id || token.usedAt || token.expiresAt < now) {
        throw new AccountDeletionHttpError(
          'INVALID_TWO_FACTOR_CODE',
          'The 6-digit verification code is invalid or expired.',
          400,
        );
      }
      await tx.authToken.update({ where: { id: token.id }, data: { usedAt: now } });
    } else if (params.otpCode && !userRow.password_hash) {
      const code = String(params.otpCode || '').replace(/\D/g, '');
      const tokenHash = hashOtpCode(userRow.id, 'ACCOUNT_DELETE_OTP', code);
      const token = await tx.authToken.findUnique({ where: { tokenHash } });
      if (!token || token.userId !== userRow.id || token.usedAt || token.expiresAt < now) {
        throw new AccountDeletionHttpError(
          'INVALID_VERIFICATION_CODE',
          'The 6-digit verification code is invalid or expired.',
          400,
        );
      }
      await tx.authToken.update({ where: { id: token.id }, data: { usedAt: now } });
    }

    const obligations = await getFinancialObligationsSnapshot(tx, userRow.id);
    const requestUid = await nextReadableUid(tx, 'DEL', true);

    const requestRecord = await tx.accountDeletionRequest.create({
      data: {
        requestUid,
        userId: userRow.id,
        userUid: userRow.public_uid,
        userNameSnapshot: userRow.name,
        userEmailSnapshot: userRow.email,
        requestedBy: 'USER',
        requestedAt: now,
        recoveryDeadline,
        status: AccountDeletionStatus.PENDING_DELETION,
        acknowledgmentAccepted: true,
        hasPendingFinancials: obligations.hasUnresolvedObligations,
        settlementBlockerSummary: obligations.blockerReasons.join('; ').slice(0, 480) || null,
        financialSnapshot: obligations as unknown as Prisma.InputJsonValue,
        ipAddress: params.ipAddress || null,
      },
    });

    await tx.user.update({
      where: { id: userRow.id },
      data: {
        status: UserStatus.PENDING_DELETION,
        deletionRequestedAt: now,
        deletionDeadlineAt: recoveryDeadline,
      },
    });

    await tx.userSession.updateMany({
      where: { userId: userRow.id, revokedAt: null },
      data: { revokedAt: now },
    });

    await tx.auditLog.create({
      data: {
        adminId: null,
        actorRole: userRow.role,
        action: AuditAction.ACCOUNT_DELETION_REQUESTED,
        targetType: 'ACCOUNT_DELETION',
        targetId: requestUid,
        oldValue: { status: userRow.status },
        newValue: {
          status: UserStatus.PENDING_DELETION,
          userUid: userRow.public_uid,
          recoveryDeadline: recoveryDeadline.toISOString(),
          hasUnresolvedObligations: obligations.hasUnresolvedObligations,
        },
        ipAddress: params.ipAddress || null,
        userAgent: params.userAgent ? params.userAgent.slice(0, 500) : null,
        requestId: params.requestId || null,
      },
    });

    await tx.notification.create({
      data: {
        userId: userRow.id,
        eventType: NotificationEventType.ACCOUNT_DELETION_REQUESTED,
        channel: 'EMAIL',
        title: 'Account Deletion Scheduled (24h Recovery)',
        message: `Request ${requestUid} created. You may sign back in before ${formatUtcTimestamp(recoveryDeadline)} to restore your account.`,
        metadata: {
          requestUid,
          recoveryDeadline: recoveryDeadline.toISOString(),
        },
      },
    });

    return {
      user: userRow,
      requestRecord,
      obligations,
    };
  });

  // Dispatch Email A (User) & Email B (Admin) reliably with retry queue
  const baseUrl = getPublicPortalBaseUrl();
  const reqAtStr = formatUtcTimestamp(txResult.requestRecord.requestedAt);
  const deadlineStr = formatUtcTimestamp(txResult.requestRecord.recoveryDeadline);

  const userEmailHtml = buildNavrixDeletionEmailHtml({
    badge: '24-Hour Recovery Active',
    badgeColor: '#f87171',
    title: 'Account Deletion Request Received',
    subtitle: 'Your account has entered a 24-hour recovery period',
    greeting: 'Hello,',
    bodyHtml: `
      <p style="margin:0 0 12px;">We have received your request to permanently delete your NAVRIX account.</p>
      <p style="margin:0 0 12px;">Your account has entered a <strong>24-hour recovery period</strong>.</p>
      <p style="margin:0 0 12px;">If you change your mind, sign in to NAVRIX before the recovery deadline and select <strong>"Restore My Account."</strong></p>
      <p style="margin:0;">If you do not restore your account within the recovery period, your account will proceed toward permanent closure, subject to financial settlement and data retention requirements.</p>
    `,
    rows: [
      {
        label: 'Deletion Request ID',
        value: txResult.requestRecord.requestUid,
        mono: true,
        accent: '#f5b82e',
      },
      { label: 'Requested At', value: reqAtStr, mono: true },
      { label: 'Recovery Deadline', value: deadlineStr, mono: true, accent: '#f87171' },
    ],
    ctaLabel: 'Sign In to Restore Account',
    ctaUrl: `${baseUrl}/login`,
    footerNote: txResult.obligations.hasUnresolvedObligations
      ? 'Financial Notice: Unsettled balances or active locks detected. Funds remain protected and are never forfeited if obligations remain at the deadline.'
      : undefined,
  });

  const adminEmail = await resolveAdminAlertEmail(db);
  const adminEmailHtml = buildNavrixDeletionEmailHtml({
    badge: 'Admin Automated Alert',
    badgeColor: '#f5b82e',
    title: 'New Account Deletion Request',
    subtitle: 'Managed automatically by the 24-hour deletion & recovery engine',
    bodyHtml:
      '<p style="margin:0 0 12px;">A user has submitted an account deletion request.</p><p style="margin:0;">This request is automatically managed by the account deletion system. No administrator approval or manual deletion action is required.</p>',
    rows: [
      { label: 'User ID', value: txResult.user.public_uid, mono: true },
      { label: 'User Name', value: txResult.user.name },
      { label: 'Registered Email', value: txResult.user.email },
      {
        label: 'Deletion Request ID',
        value: txResult.requestRecord.requestUid,
        mono: true,
        accent: '#f5b82e',
      },
      { label: 'Requested At', value: reqAtStr, mono: true },
      { label: 'Recovery Deadline', value: deadlineStr, mono: true },
      { label: 'Status', value: 'Pending Deletion', accent: '#fbbf24' },
    ],
    ctaLabel: 'View in Admin Dashboard',
    ctaUrl: `${baseUrl}/admin/account-deletions`,
  });

  await Promise.all([
    queueAndSendEmail(db, {
      eventKey: `del-req-user:${txResult.requestRecord.requestUid}`,
      to: txResult.user.email,
      subject: 'NAVRIX — Account Deletion Request Received',
      html: userEmailHtml,
    }),
    queueAndSendEmail(db, {
      eventKey: `del-req-admin:${txResult.requestRecord.requestUid}`,
      to: adminEmail,
      subject: 'NAVRIX Admin Alert — New Account Deletion Request',
      html: adminEmailHtml,
    }),
  ]);

  return {
    requestUid: txResult.requestRecord.requestUid,
    userUid: txResult.user.public_uid,
    userName: txResult.user.name,
    requestedBy: 'User',
    requestedAt: txResult.requestRecord.requestedAt.toISOString(),
    recoveryDeadline: txResult.requestRecord.recoveryDeadline.toISOString(),
    status: txResult.requestRecord.status,
    financialSnapshot: txResult.obligations,
  };
}

export async function getPendingDeletionStatus(db: PrismaClient, userId: string) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new AccountDeletionHttpError('USER_NOT_FOUND', 'User not found.', 404);
  }

  let latest = await db.accountDeletionRequest.findFirst({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });

  const now = new Date();
  if (
    latest &&
    latest.status === AccountDeletionStatus.PENDING_DELETION &&
    now >= latest.recoveryDeadline
  ) {
    await processSingleDeletionExpiration(db, latest.id, now);
    latest = await db.accountDeletionRequest.findUnique({ where: { id: latest.id } });
  }

  const freshUser = await db.user.findUnique({ where: { id: userId } });
  const obligations = await getFinancialObligationsSnapshot(db, userId);

  const canRestore = Boolean(
    freshUser?.status === UserStatus.PENDING_DELETION &&
    latest?.status === AccountDeletionStatus.PENDING_DELETION &&
    latest.recoveryDeadline > new Date(),
  );

  const remainingMs = latest ? Math.max(0, latest.recoveryDeadline.getTime() - Date.now()) : 0;

  return {
    userUid: user.publicUid,
    userName: user.name,
    accountStatus: freshUser?.status || user.status,
    requestUid: latest?.requestUid || null,
    requestedAt: latest?.requestedAt.toISOString() || null,
    recoveryDeadline: latest?.recoveryDeadline.toISOString() || null,
    restoredAt: latest?.restoredAt?.toISOString() || null,
    requestStatus: latest?.status || null,
    remainingMs,
    canRestore,
    serverNowUtc: new Date().toISOString(),
    settlementBlockerSummary: latest?.settlementBlockerSummary || null,
    financialSnapshot: obligations,
  };
}

export async function restorePendingDeletionAccount(
  db: PrismaClient,
  params: {
    userId: string;
    ipAddress?: string;
    userAgent?: string;
    requestId?: string;
  },
) {
  const now = new Date();

  const txResult = await db.$transaction(async (tx) => {
    const lockedUsers = await tx.$queryRaw<
      Array<{
        id: string;
        public_uid: string;
        name: string;
        email: string;
        role: string;
        status: string;
      }>
    >`SELECT id, public_uid, name, email, role, status FROM users WHERE id = ${params.userId} FOR UPDATE`;

    const userRow = lockedUsers[0];
    if (!userRow) {
      throw new AccountDeletionHttpError('USER_NOT_FOUND', 'Account not found.', 404);
    }

    if (userRow.status !== UserStatus.PENDING_DELETION) {
      throw new AccountDeletionHttpError(
        'ACCOUNT_NOT_RESTORABLE',
        userRow.status === UserStatus.ACTIVE
          ? 'Your account is already active.'
          : `Restoration unavailable while account status is ${userRow.status}.`,
        409,
      );
    }

    const lockedReqs = await tx.$queryRaw<
      Array<{
        id: string;
        request_uid: string;
        status: string;
        recovery_deadline: Date;
      }>
    >`SELECT id, request_uid, status, recovery_deadline FROM account_deletion_requests WHERE user_id = ${userRow.id} AND status = 'PENDING_DELETION' ORDER BY created_at DESC LIMIT 1 FOR UPDATE`;

    const reqRow = lockedReqs[0];
    if (!reqRow) {
      throw new AccountDeletionHttpError(
        'NO_PENDING_DELETION_REQUEST',
        'No recoverable pending deletion request found for this account.',
        404,
      );
    }

    const deadlineDate = new Date(reqRow.recovery_deadline);
    if (now >= deadlineDate) {
      throw new AccountDeletionHttpError(
        'RECOVERY_WINDOW_EXPIRED',
        'The 24-hour recovery deadline has expired. Self-service account restoration is no longer available.',
        409,
      );
    }

    await tx.accountDeletionRequest.update({
      where: { id: reqRow.id },
      data: {
        status: AccountDeletionStatus.RESTORED,
        restoredAt: now,
      },
    });

    const updatedUser = await tx.user.update({
      where: { id: userRow.id },
      data: {
        status: UserStatus.ACTIVE,
        deletionRequestedAt: null,
        deletionDeadlineAt: null,
      },
    });

    await tx.auditLog.create({
      data: {
        adminId: null,
        actorRole: userRow.role,
        action: AuditAction.ACCOUNT_RESTORED,
        targetType: 'ACCOUNT_DELETION',
        targetId: reqRow.request_uid,
        oldValue: { status: UserStatus.PENDING_DELETION },
        newValue: {
          status: UserStatus.ACTIVE,
          restoredAt: now.toISOString(),
          userUid: userRow.public_uid,
        },
        ipAddress: params.ipAddress || null,
        userAgent: params.userAgent ? params.userAgent.slice(0, 500) : null,
        requestId: params.requestId || null,
      },
    });

    await tx.notification.create({
      data: {
        userId: userRow.id,
        eventType: NotificationEventType.ACCOUNT_RESTORED,
        channel: 'EMAIL',
        title: 'Account Successfully Restored',
        message: `Deletion request ${reqRow.request_uid} was cancelled. Your NAVRIX account is active again.`,
        metadata: { requestUid: reqRow.request_uid, restoredAt: now.toISOString() },
      },
    });

    return { user: updatedUser, requestUid: reqRow.request_uid, restoredAt: now };
  });

  // Email C (User) & Email D (Admin)
  const baseUrl = getPublicPortalBaseUrl();
  const restoredStr = formatUtcTimestamp(txResult.restoredAt);

  const userHtml = buildNavrixDeletionEmailHtml({
    badge: 'Account Restored',
    badgeColor: '#34d399',
    title: 'Account Successfully Restored',
    subtitle: 'Your account deletion request has been cancelled',
    greeting: `Hello ${txResult.user.name},`,
    bodyHtml: `
      <p style="margin:0 0 12px;">Your account deletion request (<strong>${escapeHtml(txResult.requestUid)}</strong>) has been cancelled.</p>
      <p style="margin:0 0 12px;">Your NAVRIX account is <strong>active</strong> again, and normal account access has been restored without altering any wallet balances, investments, or ledger history.</p>
      <p style="margin:0;color:#fca5a5;">If you did not request this restoration, contact support immediately.</p>
    `,
    rows: [
      { label: 'User ID', value: txResult.user.publicUid, mono: true },
      { label: 'Deletion Request ID', value: txResult.requestUid, mono: true, accent: '#f5b82e' },
      { label: 'Restoration Date & Time', value: restoredStr, mono: true },
      { label: 'Current Account Status', value: 'Active', accent: '#34d399' },
    ],
    ctaLabel: 'Open Dashboard',
    ctaUrl: `${baseUrl}/dashboard`,
  });

  const adminEmail = await resolveAdminAlertEmail(db);
  const adminHtml = buildNavrixDeletionEmailHtml({
    badge: 'Admin Alert — Deletion Cancelled',
    badgeColor: '#34d399',
    title: 'Account Deletion Cancelled by User',
    subtitle: 'User restored their pending-deletion account within 24 hours',
    rows: [
      { label: 'User ID', value: txResult.user.publicUid, mono: true },
      { label: 'User Name', value: txResult.user.name },
      { label: 'Deletion Request ID', value: txResult.requestUid, mono: true, accent: '#f5b82e' },
      { label: 'Restoration Date & Time', value: restoredStr, mono: true },
      { label: 'Current Account Status', value: 'Active', accent: '#34d399' },
    ],
    ctaLabel: 'View Deletion Audit Log',
    ctaUrl: `${baseUrl}/admin/account-deletions`,
  });

  await Promise.all([
    queueAndSendEmail(db, {
      eventKey: `del-restore-user:${txResult.requestUid}`,
      to: txResult.user.email,
      subject: 'NAVRIX — Account Successfully Restored',
      html: userHtml,
    }),
    queueAndSendEmail(db, {
      eventKey: `del-restore-admin:${txResult.requestUid}`,
      to: adminEmail,
      subject: 'NAVRIX Admin Alert — Account Deletion Cancelled',
      html: adminHtml,
    }),
  ]);

  return {
    restored: true,
    requestUid: txResult.requestUid,
    restoredAt: txResult.restoredAt.toISOString(),
    user: txResult.user,
  };
}

async function applyPrivacyAnonymizationInTx(
  tx: Prisma.TransactionClient,
  target: { id: string; publicUid: string },
  now: Date,
) {
  await tx.user.update({
    where: { id: target.id },
    data: {
      name: `Closed Account (${target.publicUid})`,
      email: `closed+${target.publicUid.toLowerCase()}.${crypto.randomBytes(3).toString('hex')}@anonymized.navrix.local`,
      phone: null,
      passwordHash: null,
      googleId: null,
      avatarUrl: null,
      twoFactorEnabled: false,
      twoFactorSecretEnc: null,
      payoutWalletAddress: null,
      status: UserStatus.DELETED,
      anonymizedAt: now,
    },
  });

  await tx.complianceProfile.updateMany({
    where: { userId: target.id },
    data: {
      taxIdMasked: null,
    },
  });

  await tx.userSession.updateMany({
    where: { userId: target.id, revokedAt: null },
    data: { revokedAt: now },
  });
}

async function processSingleDeletionExpiration(
  db: PrismaClient,
  requestId: string,
  now: Date,
): Promise<'CLOSED' | 'AWAITING_SETTLEMENT' | 'SKIPPED' | 'FAILED'> {
  try {
    const outcome = await db.$transaction(async (tx) => {
      const reqRows = await tx.$queryRaw<
        Array<{
          id: string;
          request_uid: string;
          user_id: string;
          user_uid: string;
          user_name_snapshot: string;
          user_email_snapshot: string;
          status: string;
          recovery_deadline: Date;
        }>
      >`SELECT id, request_uid, user_id, user_uid, user_name_snapshot, user_email_snapshot, status, recovery_deadline FROM account_deletion_requests WHERE id = ${requestId} FOR UPDATE`;

      const reqRow = reqRows[0];
      if (!reqRow) return { kind: 'SKIPPED' as const };

      if (
        reqRow.status !== AccountDeletionStatus.PENDING_DELETION &&
        reqRow.status !== AccountDeletionStatus.AWAITING_SETTLEMENT
      ) {
        return { kind: 'SKIPPED' as const };
      }

      if (
        reqRow.status === AccountDeletionStatus.PENDING_DELETION &&
        now < new Date(reqRow.recovery_deadline)
      ) {
        return { kind: 'SKIPPED' as const };
      }

      const userRows = await tx.$queryRaw<
        Array<{ id: string; public_uid: string; email: string; name: string; status: string }>
      >`SELECT id, public_uid, email, name, status FROM users WHERE id = ${reqRow.user_id} FOR UPDATE`;
      const userRow = userRows[0];
      if (!userRow) return { kind: 'SKIPPED' as const };

      if (
        userRow.status !== UserStatus.PENDING_DELETION &&
        userRow.status !== UserStatus.AWAITING_SETTLEMENT
      ) {
        return { kind: 'SKIPPED' as const };
      }

      await tx.userSession.updateMany({
        where: { userId: userRow.id, revokedAt: null },
        data: { revokedAt: now },
      });

      const obligations = await getFinancialObligationsSnapshot(tx, userRow.id);

      if (obligations.hasUnresolvedObligations) {
        const alreadyAwaiting = reqRow.status === AccountDeletionStatus.AWAITING_SETTLEMENT;
        await tx.accountDeletionRequest.update({
          where: { id: reqRow.id },
          data: {
            status: AccountDeletionStatus.AWAITING_SETTLEMENT,
            hasPendingFinancials: true,
            settlementBlockerSummary: obligations.blockerReasons.join('; ').slice(0, 480),
            financialSnapshot: obligations as unknown as Prisma.InputJsonValue,
          },
        });
        await tx.user.update({
          where: { id: userRow.id },
          data: { status: UserStatus.AWAITING_SETTLEMENT },
        });

        if (!alreadyAwaiting) {
          await tx.auditLog.create({
            data: {
              adminId: null,
              actorRole: 'SYSTEM',
              action: AuditAction.ACCOUNT_DELETION_AWAITING_SETTLEMENT,
              targetType: 'ACCOUNT_DELETION',
              targetId: reqRow.request_uid,
              oldValue: { status: reqRow.status },
              newValue: {
                status: AccountDeletionStatus.AWAITING_SETTLEMENT,
                blockers: obligations.blockerReasons,
              },
            },
          });
          await tx.notification.create({
            data: {
              userId: userRow.id,
              eventType: NotificationEventType.ACCOUNT_AWAITING_SETTLEMENT,
              channel: 'EMAIL',
              title: 'Recovery Window Expired — Financial Settlement Pending',
              message: `Request ${reqRow.request_uid} deadline passed. Final closure is delayed until active balances/locks settle (${obligations.blockerReasons.join(', ')}).`,
            },
          });
        }

        return {
          kind: 'AWAITING_SETTLEMENT' as const,
          notifyTransition: !alreadyAwaiting,
          reqRow,
          obligations,
        };
      }

      // Eligible for permanent closure & anonymization
      await tx.accountDeletionRequest.update({
        where: { id: reqRow.id },
        data: {
          status: AccountDeletionStatus.PROCESSING,
          processingStartedAt: now,
          hasPendingFinancials: false,
          settlementBlockerSummary: null,
        },
      });

      await applyPrivacyAnonymizationInTx(
        tx,
        { id: userRow.id, publicUid: userRow.public_uid },
        now,
      );

      await tx.accountDeletionRequest.update({
        where: { id: reqRow.id },
        data: {
          status: AccountDeletionStatus.PERMANENTLY_CLOSED,
          completedAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          adminId: null,
          actorRole: 'SYSTEM',
          action: AuditAction.ACCOUNT_PERMANENTLY_CLOSED,
          targetType: 'ACCOUNT_DELETION',
          targetId: reqRow.request_uid,
          oldValue: { status: reqRow.status },
          newValue: {
            status: AccountDeletionStatus.PERMANENTLY_CLOSED,
            userStatus: UserStatus.DELETED,
            anonymizedAt: now.toISOString(),
          },
        },
      });

      return {
        kind: 'CLOSED' as const,
        reqRow,
        obligations,
      };
    });

    if (outcome.kind === 'AWAITING_SETTLEMENT' && outcome.notifyTransition) {
      const adminEmail = await resolveAdminAlertEmail(db);
      const blockersList = outcome.obligations.blockerReasons.join(', ');
      await Promise.all([
        queueAndSendEmail(db, {
          eventKey: `del-awaiting-user:${outcome.reqRow.request_uid}`,
          to: outcome.reqRow.user_email_snapshot,
          subject: 'NAVRIX — Account Deletion Awaiting Financial Settlement',
          html: buildNavrixDeletionEmailHtml({
            badge: 'Awaiting Financial Settlement',
            badgeColor: '#fbbf24',
            title: 'Recovery Window Expired — Financial Settlement Required',
            subtitle: 'Funds remain safeguarded until final closure can complete',
            greeting: `Hello ${outcome.reqRow.user_name_snapshot},`,
            bodyHtml: `<p style="margin:0 0 12px;">Your 24-hour self-service recovery period for deletion request <strong>${escapeHtml(
              outcome.reqRow.request_uid,
            )}</strong> has expired.</p><p style="margin:0 0 12px;">Because outstanding financial balances or locks remain on your account (${escapeHtml(
              blockersList,
            )}), NAVRIX will not erase or confiscate those funds. Your account is restricted in <strong>Awaiting Settlement</strong> status until all obligations are settled.</p>`,
            rows: [
              { label: 'Deletion Request ID', value: outcome.reqRow.request_uid, mono: true },
              { label: 'Account Status', value: 'Awaiting Settlement', accent: '#fbbf24' },
            ],
          }),
        }),
        queueAndSendEmail(db, {
          eventKey: `del-awaiting-admin:${outcome.reqRow.request_uid}`,
          to: adminEmail,
          subject: 'NAVRIX Admin Alert — Deletion Request Awaiting Settlement',
          html: buildNavrixDeletionEmailHtml({
            badge: 'Admin Alert — Awaiting Settlement',
            badgeColor: '#fbbf24',
            title: 'User Deletion Moved to Awaiting Settlement',
            subtitle: '24-hour window expired while financial obligations remain',
            rows: [
              { label: 'User ID', value: outcome.reqRow.user_uid, mono: true },
              { label: 'Request ID', value: outcome.reqRow.request_uid, mono: true },
              { label: 'Blockers', value: blockersList },
            ],
          }),
        }),
      ]);
      return 'AWAITING_SETTLEMENT';
    }

    if (outcome.kind === 'CLOSED') {
      const adminEmail = await resolveAdminAlertEmail(db);
      await Promise.all([
        queueAndSendEmail(db, {
          eventKey: `del-closed-user:${outcome.reqRow.request_uid}`,
          to: outcome.reqRow.user_email_snapshot,
          subject: 'NAVRIX — Account Closure Confirmation',
          html: buildNavrixDeletionEmailHtml({
            badge: 'Account Permanently Closed',
            badgeColor: '#f87171',
            title: 'NAVRIX Account Closure Confirmation',
            subtitle: 'Eligible personal data anonymized and login permanently disabled',
            greeting: 'Hello,',
            bodyHtml: `<p style="margin:0 0 12px;">Your NAVRIX account associated with request <strong>${escapeHtml(
              outcome.reqRow.request_uid,
            )}</strong> has been permanently closed following expiry of the 24-hour recovery window.</p><p style="margin:0;">Login access has been disabled and eligible personal details have been removed or anonymized. Immutable financial ledger and audit records required for regulatory retention remain preserved.</p>`,
            rows: [
              { label: 'Deletion Request ID', value: outcome.reqRow.request_uid, mono: true },
              { label: 'User ID', value: outcome.reqRow.user_uid, mono: true },
              { label: 'Closed At', value: formatUtcTimestamp(now), mono: true },
            ],
          }),
        }),
        queueAndSendEmail(db, {
          eventKey: `del-closed-admin:${outcome.reqRow.request_uid}`,
          to: adminEmail,
          subject: 'NAVRIX Admin Alert — Account Permanently Closed',
          html: buildNavrixDeletionEmailHtml({
            badge: 'Admin Alert — Closure Completed',
            badgeColor: '#f87171',
            title: 'Automated Account Closure Completed',
            subtitle: 'Account permanently closed and PII anonymized',
            rows: [
              { label: 'User ID', value: outcome.reqRow.user_uid, mono: true },
              { label: 'Request ID', value: outcome.reqRow.request_uid, mono: true },
              { label: 'Closed At', value: formatUtcTimestamp(now), mono: true },
            ],
          }),
        }),
      ]);
      return 'CLOSED';
    }

    return outcome.kind;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db.accountDeletionRequest
      .updateMany({
        where: { id: requestId, status: { not: AccountDeletionStatus.RESTORED } },
        data: { status: AccountDeletionStatus.FAILED, lastError: msg.slice(0, 1000) },
      })
      .catch(() => undefined);
    await db.auditLog
      .create({
        data: {
          adminId: null,
          actorRole: 'SYSTEM',
          action: AuditAction.ACCOUNT_DELETION_JOB_FAILED,
          targetType: 'ACCOUNT_DELETION',
          targetId: requestId,
          newValue: { error: msg.slice(0, 400) },
        },
      })
      .catch(() => undefined);
    return 'FAILED';
  }
}

export async function processExpiredDeletionRequests(
  db: PrismaClient,
  nowOverride?: Date,
): Promise<{
  processedCount: number;
  closedCount: number;
  awaitingSettlementCount: number;
  failedCount: number;
}> {
  const now = nowOverride || new Date();

  const candidates = await db.accountDeletionRequest.findMany({
    where: {
      OR: [
        {
          status: AccountDeletionStatus.PENDING_DELETION,
          recoveryDeadline: { lte: now },
        },
        {
          status: AccountDeletionStatus.AWAITING_SETTLEMENT,
        },
      ],
    },
    select: { id: true },
    orderBy: { recoveryDeadline: 'asc' },
    take: 100,
  });

  let closedCount = 0;
  let awaitingSettlementCount = 0;
  let failedCount = 0;

  for (const cand of candidates) {
    const res = await processSingleDeletionExpiration(db, cand.id, now);
    if (res === 'CLOSED') closedCount += 1;
    else if (res === 'AWAITING_SETTLEMENT') awaitingSettlementCount += 1;
    else if (res === 'FAILED') failedCount += 1;
  }

  // Also check ADMIN_TERMINATED accounts awaiting financial settlement to finalize closure once clear
  const pendingAdminTerminations = await db.adminAccountTermination.findMany({
    where: { settlementStatus: 'AWAITING_SETTLEMENT' },
    take: 50,
    orderBy: { terminatedAt: 'asc' },
  });

  for (const term of pendingAdminTerminations) {
    try {
      const finalized = await db.$transaction(async (tx) => {
        const users = await tx.$queryRaw<
          Array<{ id: string; public_uid: string; status: string }>
        >`SELECT id, public_uid, status FROM users WHERE id = ${term.targetUserId} FOR UPDATE`;
        const u = users[0];
        if (!u || u.status !== UserStatus.ADMIN_TERMINATED) return false;
        const obligations = await getFinancialObligationsSnapshot(tx, u.id);
        if (obligations.hasUnresolvedObligations) return false;

        await applyPrivacyAnonymizationInTx(tx, { id: u.id, publicUid: u.public_uid }, now);
        await tx.adminAccountTermination.update({
          where: { id: term.id },
          data: {
            settlementStatus: 'SETTLED_AND_CLOSED',
            resultingStatus: UserStatus.DELETED,
            closureCompletedAt: now,
          },
        });
        await tx.auditLog.create({
          data: {
            adminId: null,
            actorRole: 'SYSTEM',
            action: AuditAction.ACCOUNT_PERMANENTLY_CLOSED,
            targetType: 'ADMIN_TERMINATION',
            targetId: term.terminationUid,
            oldValue: {
              settlementStatus: 'AWAITING_SETTLEMENT',
              userStatus: UserStatus.ADMIN_TERMINATED,
            },
            newValue: { settlementStatus: 'SETTLED_AND_CLOSED', userStatus: UserStatus.DELETED },
          },
        });
        return true;
      });

      if (finalized) {
        const adminEmail = await resolveAdminAlertEmail(db);
        await Promise.all([
          queueAndSendEmail(db, {
            eventKey: `term-closed-user:${term.terminationUid}`,
            to: term.targetEmailSnapshot,
            subject: 'NAVRIX — Account Closure Confirmation',
            html: buildNavrixDeletionEmailHtml({
              badge: 'Administrative Closure Completed',
              badgeColor: '#f87171',
              title: 'Account Settlement & Closure Completed',
              subtitle: 'Financial obligations settled and account permanently closed',
              bodyHtml: `<p style="margin:0;">All financial settlement obligations on your terminated account (${escapeHtml(
                term.targetUserUid,
              )}) are resolved. Account closure is now finalized while required financial ledger records remain retained.</p>`,
            }),
          }),
          queueAndSendEmail(db, {
            eventKey: `term-closed-admin:${term.terminationUid}`,
            to: adminEmail,
            subject: 'NAVRIX Admin Alert — Terminated Account Closure Completed',
            html: buildNavrixDeletionEmailHtml({
              badge: 'Admin Alert — Settlement Completed',
              badgeColor: '#34d399',
              title: 'Administrative Termination Settlement Completed',
              subtitle: 'Target account transitioned to DELETED after settlement',
              rows: [
                { label: 'Termination Ref', value: term.terminationUid, mono: true },
                { label: 'User ID', value: term.targetUserUid, mono: true },
                { label: 'Closed At', value: formatUtcTimestamp(now), mono: true },
              ],
            }),
          }),
        ]);
        closedCount += 1;
      }
    } catch {
      failedCount += 1;
    }
  }

  await flushPendingEmailDispatches(db).catch(() => undefined);

  return {
    processedCount: candidates.length,
    closedCount,
    awaitingSettlementCount,
    failedCount,
  };
}

export async function adminTerminateActiveUser(
  db: PrismaClient,
  params: {
    targetUid: string;
    adminUserId: string;
    reasonCategory: string;
    reasonDescription: string;
    confirmationText: string;
    adminPassword?: string;
    ipAddress?: string;
    userAgent?: string;
    requestId?: string;
  },
) {
  if (String(params.confirmationText || '').trim() !== 'DELETE USER') {
    throw new AccountDeletionHttpError(
      'CONFIRMATION_TEXT_MISMATCH',
      'Type "DELETE USER" exactly to confirm administrative account termination.',
      400,
    );
  }

  const categoryKey = String(params.reasonCategory || '')
    .trim()
    .toUpperCase() as TerminationReasonCategory;
  if (!TERMINATION_REASON_LABELS[categoryKey]) {
    throw new AccountDeletionHttpError(
      'INVALID_REASON_CATEGORY',
      'Select a valid documented reason category for account termination.',
      400,
    );
  }

  const cleanDesc = String(params.reasonDescription || '').trim();
  if (cleanDesc.length < 10) {
    throw new AccountDeletionHttpError(
      'REASON_DESCRIPTION_REQUIRED',
      'Provide a detailed explanation (at least 10 characters) describing the documented reason for termination.',
      400,
    );
  }

  const adminUser = await db.user.findUnique({ where: { id: params.adminUserId } });
  if (!adminUser || !isAdminRole(adminUser.role) || adminUser.status !== UserStatus.ACTIVE) {
    throw new AccountDeletionHttpError(
      'ADMIN_AUTHORIZATION_REQUIRED',
      'Active administrative authorization is required.',
      403,
    );
  }

  // Reauthenticate acting admin using password if set
  if (adminUser.passwordHash) {
    const pwd = String(params.adminPassword || '');
    if (!pwd) {
      throw new AccountDeletionHttpError(
        'ADMIN_REAUTH_REQUIRED',
        'Enter your administrator password to authorize direct account termination.',
        400,
      );
    }
    let valid = await bcrypt.compare(pwd, adminUser.passwordHash);
    if (!valid && pwd.trim() !== pwd) {
      valid = await bcrypt.compare(pwd.trim(), adminUser.passwordHash);
    }
    if (!valid) {
      throw new AccountDeletionHttpError(
        'ADMIN_PASSWORD_INVALID',
        'Administrator password verification failed.',
        401,
      );
    }
  }

  const now = new Date();
  const reasonLabel = TERMINATION_REASON_LABELS[categoryKey];

  const txResult = await db.$transaction(async (tx) => {
    const lockedTargets = await tx.$queryRaw<
      Array<{
        id: string;
        public_uid: string;
        name: string;
        email: string;
        role: string;
        status: string;
      }>
    >`SELECT id, public_uid, name, email, role, status FROM users WHERE public_uid = ${params.targetUid} FOR UPDATE`;

    const targetRow = lockedTargets[0];
    if (!targetRow) {
      throw new AccountDeletionHttpError(
        'USER_NOT_FOUND',
        'Target user account was not found.',
        404,
      );
    }

    if (targetRow.id === adminUser.id) {
      throw new AccountDeletionHttpError(
        'CANNOT_TERMINATE_SELF',
        'Administrators cannot terminate their own account.',
        403,
      );
    }

    if (isAdminRole(targetRow.role)) {
      throw new AccountDeletionHttpError(
        'CANNOT_TERMINATE_ADMIN_ACCOUNT',
        'Privileged admin accounts must be demoted to USER before termination.',
        403,
      );
    }

    // Critical restriction: never override a user-initiated PENDING_DELETION 24h recovery window!
    if (targetRow.status === UserStatus.PENDING_DELETION) {
      throw new AccountDeletionHttpError(
        'USER_ALREADY_PENDING_DELETION',
        'Account Already Pending Deletion: This user has already submitted a deletion request managed by the automated 24-hour recovery system. Administrators cannot override the recovery deadline.',
        409,
      );
    }

    const activeUserReq = await tx.accountDeletionRequest.findFirst({
      where: { userId: targetRow.id, status: AccountDeletionStatus.PENDING_DELETION },
    });
    if (activeUserReq) {
      throw new AccountDeletionHttpError(
        'USER_ALREADY_PENDING_DELETION',
        'Account Already Pending Deletion: An active user-initiated deletion request exists and cannot be overridden.',
        409,
      );
    }

    if (targetRow.status !== UserStatus.ACTIVE) {
      throw new AccountDeletionHttpError(
        'TARGET_USER_NOT_ACTIVE',
        `Direct administrative termination is restricted to ACTIVE accounts (current status: ${targetRow.status}).`,
        400,
      );
    }

    const obligations = await getFinancialObligationsSnapshot(tx, targetRow.id);
    const terminationUid = await nextReadableUid(tx, 'TRM', true);

    await tx.userSession.updateMany({
      where: { userId: targetRow.id, revokedAt: null },
      data: { revokedAt: now },
    });

    const isFinanciallyClear = !obligations.hasUnresolvedObligations;
    const settlementStatus = isFinanciallyClear ? 'SETTLED_AND_CLOSED' : 'AWAITING_SETTLEMENT';
    const resultingStatus = isFinanciallyClear ? UserStatus.DELETED : UserStatus.ADMIN_TERMINATED;

    if (isFinanciallyClear) {
      await applyPrivacyAnonymizationInTx(
        tx,
        { id: targetRow.id, publicUid: targetRow.public_uid },
        now,
      );
    } else {
      await tx.user.update({
        where: { id: targetRow.id },
        data: { status: UserStatus.ADMIN_TERMINATED },
      });
    }

    const termination = await tx.adminAccountTermination.create({
      data: {
        terminationUid,
        targetUserId: targetRow.id,
        targetUserUid: targetRow.public_uid,
        targetNameSnapshot: targetRow.name,
        targetEmailSnapshot: targetRow.email,
        adminUserId: adminUser.id,
        adminUserUid: adminUser.publicUid,
        reasonCategory: categoryKey,
        reasonCategoryLabel: reasonLabel,
        reasonDescription: cleanDesc,
        previousStatus: UserStatus.ACTIVE,
        resultingStatus,
        settlementStatus,
        financialSnapshot: obligations as unknown as Prisma.InputJsonValue,
        terminatedAt: now,
        closureCompletedAt: isFinanciallyClear ? now : null,
        ipAddress: params.ipAddress || null,
      },
    });

    await tx.auditLog.create({
      data: {
        adminId: adminUser.id,
        actorRole: adminUser.role,
        action: AuditAction.ADMIN_ACCOUNT_TERMINATED,
        targetType: 'ADMIN_TERMINATION',
        targetId: terminationUid,
        oldValue: { userUid: targetRow.public_uid, status: UserStatus.ACTIVE },
        newValue: {
          userUid: targetRow.public_uid,
          resultingStatus,
          settlementStatus,
          reasonCategory: categoryKey,
          reasonCategoryLabel: reasonLabel,
          obligationsCount: obligations.blockerReasons.length,
        },
        ipAddress: params.ipAddress || null,
        userAgent: params.userAgent ? params.userAgent.slice(0, 500) : null,
        requestId: params.requestId || null,
      },
    });

    await tx.notification.create({
      data: {
        userId: targetRow.id,
        eventType: NotificationEventType.ADMIN_ACCOUNT_TERMINATED,
        channel: 'EMAIL',
        title: 'Account Access Terminated by Platform Administration',
        message: isFinanciallyClear
          ? `Account access has been permanently terminated (${terminationUid}).`
          : `Account access has been terminated (${terminationUid}). Existing financial balances remain preserved awaiting settlement.`,
      },
    });

    return { targetRow, termination, obligations, isFinanciallyClear };
  });

  // Notify affected user (without leaking internal admin investigation notes) + Notify admin alert email
  const supportEmail = process.env.SUPPORT_EMAIL || 'support@navrix.net';
  const adminEmail = await resolveAdminAlertEmail(db);

  await Promise.all([
    queueAndSendEmail(db, {
      eventKey: `admin-term-user:${txResult.termination.terminationUid}`,
      to: txResult.targetRow.email,
      subject: 'NAVRIX — Account Termination & Status Notice',
      html: buildNavrixDeletionEmailHtml({
        badge: 'Account Terminated',
        badgeColor: '#f87171',
        title: 'Your NAVRIX Account Has Been Terminated',
        subtitle: 'Platform enforcement & financial protection notice',
        greeting: `Hello ${txResult.targetRow.name},`,
        bodyHtml: `<p style="margin:0 0 12px;">Your NAVRIX account (<strong>${escapeHtml(
          txResult.targetRow.public_uid,
        )}</strong>) has been terminated following a documented policy &amp; compliance review (${escapeHtml(
          reasonLabel,
        )}).</p><p style="margin:0 0 12px;">${
          txResult.isFinanciallyClear
            ? 'All financial obligations were already settled and permanent account closure has been completed.'
            : 'Any available wallet balances, locked investment capital, and pending transactions remain preserved and are never confiscated. Final closure will complete once financial settlement is finalized.'
        }</p><p style="margin:0;">For settlement or appeal inquiries, contact <strong>${escapeHtml(
          supportEmail,
        )}</strong> referencing <strong>${escapeHtml(txResult.termination.terminationUid)}</strong>.</p>`,
        rows: [
          {
            label: 'Reference ID',
            value: txResult.termination.terminationUid,
            mono: true,
            accent: '#f5b82e',
          },
          { label: 'Account Status', value: txResult.termination.resultingStatus },
          { label: 'Settlement Status', value: txResult.termination.settlementStatus },
        ],
      }),
    }),
    queueAndSendEmail(db, {
      eventKey: `admin-term-admin:${txResult.termination.terminationUid}`,
      to: adminEmail,
      subject: 'NAVRIX Admin Alert — Account Terminated by Administrator',
      html: buildNavrixDeletionEmailHtml({
        badge: 'Admin Enforcement Record',
        badgeColor: '#f5b82e',
        title: 'Administrative Account Termination Executed',
        subtitle: `Actioned by ${adminUser.name} (${adminUser.publicUid})`,
        rows: [
          {
            label: 'Termination Ref',
            value: txResult.termination.terminationUid,
            mono: true,
            accent: '#f5b82e',
          },
          {
            label: 'Target User',
            value: `${txResult.targetRow.name} (${txResult.targetRow.public_uid})`,
          },
          { label: 'Reason Category', value: reasonLabel },
          { label: 'Resulting Status', value: txResult.termination.resultingStatus },
          { label: 'Settlement Status', value: txResult.termination.settlementStatus },
          { label: 'Timestamp', value: formatUtcTimestamp(now), mono: true },
        ],
      }),
    }),
  ]);

  return {
    terminationUid: txResult.termination.terminationUid,
    targetUserUid: txResult.targetRow.public_uid,
    adminUserUid: adminUser.publicUid,
    reasonCategory: txResult.termination.reasonCategory,
    reasonCategoryLabel: txResult.termination.reasonCategoryLabel,
    previousStatus: txResult.termination.previousStatus,
    resultingStatus: txResult.termination.resultingStatus,
    settlementStatus: txResult.termination.settlementStatus,
    terminatedAt: txResult.termination.terminatedAt.toISOString(),
    closureCompletedAt: txResult.termination.closureCompletedAt?.toISOString() || null,
    financialSnapshot: txResult.obligations,
  };
}

export async function listAccountDeletionRequests(
  db: PrismaClient,
  rawQuery: Record<string, unknown>,
  generatedByLabel: string,
) {
  const pq = parsePaginationQuery(rawQuery, {
    defaultLimit: 10,
    defaultSortBy: 'requestedAt',
    allowedSortFields: ['requestedAt', 'recoveryDeadline', 'status', 'createdAt'],
  });

  const where: Prisma.AccountDeletionRequestWhereInput = {};
  if (pq.status) {
    where.status = pq.status as AccountDeletionStatus;
  }
  if (pq.q) {
    where.OR = [
      { requestUid: { contains: pq.q } },
      { userUid: { contains: pq.q } },
      { userNameSnapshot: { contains: pq.q } },
      { userEmailSnapshot: { contains: pq.q } },
    ];
  }
  const dateRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
  if (dateRange) where.requestedAt = dateRange;

  const total = await db.accountDeletionRequest.count({ where });
  const pagination = buildPaginationMeta(pq.page, pq.limit, total);
  const take = pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
  const skip =
    pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

  const items = await db.accountDeletionRequest.findMany({
    where,
    orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
    skip,
    take,
  });

  if (pq.isPdfExport) {
    const filters: string[] = [];
    if (pq.status) filters.push(`Status=${pq.status}`);
    if (pq.q) filters.push(`Search="${pq.q}"`);
    const pdfBuffer = await generateNavrixPdfBuffer({
      title: 'Account Deletion Requests Audit Report',
      subtitle: 'User-Initiated Deletion Queue & 24-Hour Recovery Windows (View Only)',
      reportType: 'ADMIN_ACCOUNT_DELETIONS',
      generatedBy: generatedByLabel,
      scopeLabel:
        pq.exportScope === 'all'
          ? `All Filtered Records (${items.length} of ${total})`
          : `Current Page ${pagination.page} (${items.length} rows)`,
      appliedFilters: filters,
      totalMatchedRecords: total,
      rows: items,
      filenamePrefix: 'navrix-account-deletion-requests',
      columns: [
        { header: 'Request ID', width: 95, value: (r) => r.requestUid },
        { header: 'User ID', width: 70, value: (r) => r.userUid },
        { header: 'User Name', width: 105, value: (r) => r.userNameSnapshot },
        { header: 'Email', width: 140, value: (r) => r.userEmailSnapshot },
        { header: 'Status', width: 95, value: (r) => r.status },
        { header: 'Requested At', width: 100, value: (r) => formatPdfTimestampUtc(r.requestedAt) },
        {
          header: 'Recovery Deadline',
          width: 100,
          value: (r) => formatPdfTimestampUtc(r.recoveryDeadline),
        },
      ],
    });
    return { isPdf: true as const, pdfBuffer };
  }

  return {
    isPdf: false as const,
    data: { items, total, page: pagination.page, limit: pagination.limit, pagination },
  };
}

export async function getAccountDeletionRequestDetail(db: PrismaClient, requestUid: string) {
  const reqRecord = await db.accountDeletionRequest.findUnique({
    where: { requestUid },
    include: {
      user: {
        select: {
          publicUid: true,
          status: true,
          createdAt: true,
          anonymizedAt: true,
        },
      },
    },
  });
  if (!reqRecord) {
    throw new AccountDeletionHttpError(
      'DELETION_REQUEST_NOT_FOUND',
      'Deletion request not found.',
      404,
    );
  }
  const auditTrail = await db.auditLog.findMany({
    where: { targetId: requestUid },
    orderBy: { createdAt: 'asc' },
  });
  return { ...reqRecord, auditTrail };
}

export async function listAdminTerminations(
  db: PrismaClient,
  rawQuery: Record<string, unknown>,
  generatedByLabel: string,
) {
  const pq = parsePaginationQuery(rawQuery, {
    defaultLimit: 10,
    defaultSortBy: 'terminatedAt',
    allowedSortFields: ['terminatedAt', 'settlementStatus', 'resultingStatus', 'createdAt'],
  });

  const where: Prisma.AdminAccountTerminationWhereInput = {};
  if (pq.status) {
    where.settlementStatus = pq.status;
  }
  if (rawQuery.reasonCategory) {
    where.reasonCategory = String(
      rawQuery.reasonCategory,
    ).toUpperCase() as TerminationReasonCategory;
  }
  if (pq.q) {
    where.OR = [
      { terminationUid: { contains: pq.q } },
      { targetUserUid: { contains: pq.q } },
      { targetNameSnapshot: { contains: pq.q } },
      { targetEmailSnapshot: { contains: pq.q } },
      { adminUserUid: { contains: pq.q } },
      { reasonCategoryLabel: { contains: pq.q } },
    ];
  }
  const dateRange = buildDateRangeFilter(pq.dateFrom, pq.dateTo);
  if (dateRange) where.terminatedAt = dateRange;

  const total = await db.adminAccountTermination.count({ where });
  const pagination = buildPaginationMeta(pq.page, pq.limit, total);
  const take = pq.isPdfExport && pq.exportScope === 'all' ? MAX_PDF_EXPORT_ROWS : pagination.limit;
  const skip =
    pq.isPdfExport && pq.exportScope === 'all' ? 0 : (pagination.page - 1) * pagination.limit;

  const items = await db.adminAccountTermination.findMany({
    where,
    orderBy: buildDeterministicOrderBy(pq.sortBy, pq.sortOrder),
    skip,
    take,
  });

  if (pq.isPdfExport) {
    const filters: string[] = [];
    if (pq.status) filters.push(`Settlement=${pq.status}`);
    if (pq.q) filters.push(`Search="${pq.q}"`);
    const pdfBuffer = await generateNavrixPdfBuffer({
      title: 'Administrative Account Termination History',
      subtitle: 'Policy Enforcement Records & Settlement Audit Trail',
      reportType: 'ADMIN_TERMINATION_HISTORY',
      generatedBy: generatedByLabel,
      scopeLabel:
        pq.exportScope === 'all'
          ? `All Filtered Records (${items.length} of ${total})`
          : `Current Page ${pagination.page} (${items.length} rows)`,
      appliedFilters: filters,
      totalMatchedRecords: total,
      rows: items,
      filenamePrefix: 'navrix-admin-terminations',
      columns: [
        { header: 'Termination Ref', width: 95, value: (r) => r.terminationUid },
        { header: 'User ID', width: 70, value: (r) => r.targetUserUid },
        { header: 'User Name', width: 95, value: (r) => r.targetNameSnapshot },
        { header: 'Admin ID', width: 70, value: (r) => r.adminUserUid },
        { header: 'Reason Category', width: 135, value: (r) => r.reasonCategoryLabel },
        { header: 'Settlement Status', width: 95, value: (r) => r.settlementStatus },
        { header: 'Status', width: 80, value: (r) => r.resultingStatus },
        { header: 'Action Date', width: 95, value: (r) => formatPdfTimestampUtc(r.terminatedAt) },
      ],
    });
    return { isPdf: true as const, pdfBuffer };
  }

  return {
    isPdf: false as const,
    data: { items, total, page: pagination.page, limit: pagination.limit, pagination },
  };
}
