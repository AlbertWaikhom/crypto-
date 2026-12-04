import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import * as fsPromises from 'fs/promises';
import * as path from 'path';
import { PrismaClient, UserStatus } from '@navrix/database';
import { passwordPolicySchema } from '@navrix/validation';
import { getPendingDeletionStatus } from './account-deletion';
import {
  formatNetworkLabel,
  formatNetworkStandardTag,
  getPlatformConfiguredWallets,
  listUserPayoutWalletsNormalized,
  matchPlatformNetworkForWithdrawal,
  normalizeNetworkCode,
  parseWithdrawalFeeConfig,
  resolveWithdrawalNetworksFromWallets,
} from './withdrawal-service';

export const ALLOWED_LANGUAGES = [
  'en-US',
  'en-GB',
  'es-ES',
  'fr-FR',
  'de-DE',
  'hi-IN',
  'zh-CN',
  'ar-AE',
] as const;

export const ALLOWED_TIMEZONES = [
  'UTC',
  'America/Los_Angeles',
  'America/New_York',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
] as const;

const AVATAR_MIME_MAP: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

const MAX_AVATAR_BYTES = Number(process.env.MAX_AVATAR_BYTES || 2 * 1024 * 1024);

export function resolveAvatarStorageDir(): string {
  if (process.env.AVATAR_UPLOAD_DIR) {
    return path.resolve(process.env.AVATAR_UPLOAD_DIR);
  }
  const basePrivate = path.resolve(
    process.cwd(),
    process.env.PRIVATE_UPLOAD_DIR || './storage/private-screenshots',
  );
  return path.resolve(path.dirname(basePrivate), 'avatars');
}

export function detectAvatarMagicBytes(buf: Buffer): string | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function decodeBase64Avatar(raw?: unknown): Buffer | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const commaIdx = trimmed.indexOf(',');
  const b64 = trimmed.startsWith('data:') && commaIdx > 0 ? trimmed.slice(commaIdx + 1) : trimmed;
  try {
    const buffer = Buffer.from(b64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_AVATAR_BYTES + 1024) {
      return null;
    }
    return buffer;
  } catch {
    return null;
  }
}

export async function saveUserAvatarBuffer(
  buffer: Buffer,
  storageDir = resolveAvatarStorageDir(),
): Promise<{ storageKey: string; mimeType: string; sizeBytes: number; avatarUrl: string }> {
  if (!buffer || buffer.length === 0) {
    throw Object.assign(new Error('Uploaded image file is empty.'), {
      code: 'EMPTY_AVATAR_UPLOAD',
      status: 400,
    });
  }
  if (buffer.length > MAX_AVATAR_BYTES) {
    throw Object.assign(
      new Error(`Profile photo must be under ${Math.round(MAX_AVATAR_BYTES / (1024 * 1024))} MB.`),
      { code: 'AVATAR_TOO_LARGE', status: 400 },
    );
  }
  const detected = detectAvatarMagicBytes(buffer);
  if (!detected || !AVATAR_MIME_MAP[detected]) {
    throw Object.assign(new Error('Only valid PNG, JPEG, or WebP images are permitted.'), {
      code: 'INVALID_AVATAR_FORMAT',
      status: 400,
    });
  }

  const ext = AVATAR_MIME_MAP[detected]!;
  const storageKey = `${crypto.randomUUID()}.${ext}`;
  await fsPromises.mkdir(storageDir, { recursive: true });
  await fsPromises.writeFile(path.join(storageDir, storageKey), buffer);

  return {
    storageKey,
    mimeType: detected,
    sizeBytes: buffer.length,
    avatarUrl: `/api/v1/users/avatars/${storageKey}`,
  };
}

export function extractOwnedAvatarFilename(avatarUrl?: string | null): string | null {
  if (!avatarUrl || typeof avatarUrl !== 'string') return null;
  const prefix = '/api/v1/users/avatars/';
  if (!avatarUrl.startsWith(prefix)) return null;
  const name = path.basename(avatarUrl.slice(prefix.length));
  if (!/^[a-zA-Z0-9-]+\.(png|jpg|webp)$/.test(name)) return null;
  return name;
}

export async function deleteLocalAvatarIfOwned(
  avatarUrl?: string | null,
  storageDir = resolveAvatarStorageDir(),
): Promise<void> {
  const filename = extractOwnedAvatarFilename(avatarUrl);
  if (!filename) return;
  try {
    await fsPromises.unlink(path.join(storageDir, filename));
  } catch {
    // ignore missing legacy file
  }
}

export function resolveSafeAvatarReadPath(
  rawFilename: string,
  storageDir = resolveAvatarStorageDir(),
): { filePath: string; mimeType: string } | null {
  const clean = path.basename(String(rawFilename || ''));
  if (!/^[a-zA-Z0-9-]+\.(png|jpg|webp)$/.test(clean)) return null;
  const ext = path.extname(clean).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return { filePath: path.join(storageDir, clean), mimeType };
}

const PWD_RATE_WINDOW_MS = 15 * 60_000;
const PWD_RATE_MAX_ATTEMPTS = 6;
const passwordChangeAttempts = new Map<string, number[]>();

export function checkPasswordChangeRateLimit(userId: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const prev = (passwordChangeAttempts.get(userId) || []).filter(
    (ts) => now - ts < PWD_RATE_WINDOW_MS,
  );
  if (prev.length >= PWD_RATE_MAX_ATTEMPTS) {
    const oldest = prev[0]!;
    const retryAfterSeconds = Math.max(1, Math.ceil((PWD_RATE_WINDOW_MS - (now - oldest)) / 1000));
    passwordChangeAttempts.set(userId, prev);
    return { allowed: false, retryAfterSeconds };
  }
  prev.push(now);
  passwordChangeAttempts.set(userId, prev);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function clearPasswordChangeRateLimitForTests(userId?: string): void {
  if (userId) {
    passwordChangeAttempts.delete(userId);
  } else {
    passwordChangeAttempts.clear();
  }
}

export async function applySecurePasswordChange(params: {
  prisma: PrismaClient;
  userId: string;
  currentPassword?: string;
  newPassword: string;
  confirmNewPassword?: string;
  keepRefreshTokenHash?: string | null;
}): Promise<
  | {
      ok: true;
      revokedOtherSessions: number;
      hadExistingPassword: boolean;
      email: string;
      name: string;
      publicUid: string;
    }
  | { ok: false; code: string; message: string; status: number }
> {
  const rate = checkPasswordChangeRateLimit(params.userId);
  if (!rate.allowed) {
    return {
      ok: false,
      code: 'PASSWORD_CHANGE_RATE_LIMITED',
      message: `Too many password change attempts. Please try again in ${Math.ceil(rate.retryAfterSeconds / 60)} minute(s).`,
      status: 429,
    };
  }

  const pwdCheck = passwordPolicySchema.safeParse(params.newPassword);
  if (!pwdCheck.success) {
    return {
      ok: false,
      code: 'WEAK_PASSWORD',
      message: pwdCheck.error.issues[0]?.message || 'Password does not meet security policy.',
      status: 400,
    };
  }

  if (
    params.confirmNewPassword !== undefined &&
    params.newPassword !== String(params.confirmNewPassword)
  ) {
    return {
      ok: false,
      code: 'PASSWORD_MISMATCH',
      message: 'New password and confirmation password do not match.',
      status: 400,
    };
  }

  const user = await params.prisma.user.findUniqueOrThrow({
    where: { id: params.userId },
    select: {
      id: true,
      publicUid: true,
      name: true,
      email: true,
      passwordHash: true,
    },
  });

  if (user.passwordHash) {
    const cur = String(params.currentPassword || '');
    if (!cur) {
      return {
        ok: false,
        code: 'CURRENT_PASSWORD_REQUIRED',
        message: 'Enter your current password to authorize this change.',
        status: 400,
      };
    }
    const validCurrent = await bcrypt.compare(cur, user.passwordHash);
    if (!validCurrent) {
      return {
        ok: false,
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect.',
        status: 400,
      };
    }
    const isReuse = await bcrypt.compare(params.newPassword, user.passwordHash);
    if (isReuse) {
      return {
        ok: false,
        code: 'PASSWORD_REUSE_FORBIDDEN',
        message: 'New password must be different from your current password.',
        status: 400,
      };
    }
  }

  const nextHash = await bcrypt.hash(params.newPassword, 12);
  const now = new Date();

  const revokedResult = await params.prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: nextHash },
    });

    const rev = await tx.userSession.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
        ...(params.keepRefreshTokenHash
          ? { refreshTokenHash: { not: params.keepRefreshTokenHash } }
          : {}),
      },
      data: { revokedAt: now },
    });

    return rev.count;
  });

  return {
    ok: true,
    revokedOtherSessions: revokedResult,
    hadExistingPassword: Boolean(user.passwordHash),
    email: user.email,
    name: user.name,
    publicUid: user.publicUid,
  };
}

export function normalizeProfileUpdateInput(body: Record<string, unknown>) {
  const data: { name?: string; phone?: string | null; country?: string | null } = {};
  if (body.name !== undefined) {
    const trimmed = String(body.name || '').trim();
    if (trimmed.length < 2 || trimmed.length > 100) {
      return {
        ok: false as const,
        code: 'INVALID_NAME',
        message: 'Full name must be between 2 and 100 characters.',
      };
    }
    data.name = trimmed;
  }
  if (body.phone !== undefined) {
    const trimmedPhone = String(body.phone || '').trim();
    if (trimmedPhone && !/^[+0-9\s()-]{6,28}$/.test(trimmedPhone)) {
      return {
        ok: false as const,
        code: 'INVALID_PHONE',
        message: 'Enter a valid phone number (6–28 characters).',
      };
    }
    data.phone = trimmedPhone || null;
  }
  if (body.country !== undefined) {
    const trimmedCountry = String(body.country || '').trim();
    if (trimmedCountry.length > 80) {
      return {
        ok: false as const,
        code: 'INVALID_COUNTRY',
        message: 'Country name must not exceed 80 characters.',
      };
    }
    data.country = trimmedCountry || null;
  }
  return { ok: true as const, data };
}

export function normalizePreferencesInput(body: Record<string, unknown>) {
  const data: {
    preferredLanguage?: string;
    timezone?: string;
    emailNotificationsEnabled?: boolean;
    investmentNotificationsEnabled?: boolean;
  } = {};

  if (body.preferredLanguage !== undefined) {
    const lang = String(body.preferredLanguage || '').trim();
    if (!(ALLOWED_LANGUAGES as readonly string[]).includes(lang)) {
      return {
        ok: false as const,
        code: 'INVALID_LANGUAGE',
        message: 'Selected preferred language is not supported.',
      };
    }
    data.preferredLanguage = lang;
  }

  if (body.timezone !== undefined) {
    const tz = String(body.timezone || '').trim();
    if (!(ALLOWED_TIMEZONES as readonly string[]).includes(tz)) {
      return {
        ok: false as const,
        code: 'INVALID_TIMEZONE',
        message: 'Selected timezone is not supported.',
      };
    }
    data.timezone = tz;
  }

  if (body.emailNotificationsEnabled !== undefined) {
    data.emailNotificationsEnabled = Boolean(body.emailNotificationsEnabled);
  }
  if (body.investmentNotificationsEnabled !== undefined) {
    data.investmentNotificationsEnabled = Boolean(body.investmentNotificationsEnabled);
  }

  return { ok: true as const, data };
}

export async function buildUnifiedMePayload(prisma: PrismaClient, userId: string) {
  const [user, savedWalletsRaw, platformWalletsRaw, settingRows] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { complianceProfile: true },
    }),
    listUserPayoutWalletsNormalized(prisma, userId),
    getPlatformConfiguredWallets(prisma),
    prisma.systemSetting.findMany({
      where: {
        key: {
          in: [
            'MIN_WITHDRAWAL',
            'MAX_WITHDRAWAL',
            'WITHDRAWALS_ENABLED',
            'MAINTENANCE_MODE',
            'WITHDRAWAL_FEE_TYPE',
            'WITHDRAWAL_FEE_VALUE',
            'WITHDRAWAL_NETWORK_FEE',
          ],
        },
      },
    }),
  ]);

  const sMap: Record<string, string> = {};
  for (const r of settingRows) sMap[r.key] = r.value;
  const runtimeLimits = {
    minWithdrawal: Number(sMap.MIN_WITHDRAWAL || process.env.MIN_WITHDRAWAL || 20),
    maxWithdrawal: Number(sMap.MAX_WITHDRAWAL || process.env.MAX_WITHDRAWAL || 50000),
    withdrawalsEnabled: (sMap.WITHDRAWALS_ENABLED ?? 'true') === 'true',
    maintenanceMode: (sMap.MAINTENANCE_MODE ?? 'false') === 'true',
    ...parseWithdrawalFeeConfig(sMap),
  };
  const supportedPayoutNetworks = resolveWithdrawalNetworksFromWallets(
    platformWalletsRaw,
    runtimeLimits,
  );
  const now = new Date();
  const payoutWallets = savedWalletsRaw.map((pw) => {
    const netCode = normalizeNetworkCode(pw.network);
    const adminNet = matchPlatformNetworkForWithdrawal(supportedPayoutNetworks, netCode, pw.asset);
    const lockActive = Boolean(pw.lockUntil && pw.lockUntil > now);
    return {
      id: pw.id,
      label: pw.label || `${pw.asset} (${netCode})`,
      asset: String(pw.asset || 'USDT').toUpperCase(),
      network: netCode,
      networkLabel: adminNet?.networkLabel || formatNetworkLabel(netCode),
      standardLabel: adminNet?.standardLabel || formatNetworkStandardTag(pw.asset, netCode),
      address: pw.walletAddress,
      isDefault: pw.isDefault,
      lockUntil: lockActive ? pw.lockUntil!.toISOString() : null,
      verified: !lockActive,
      isNetworkActive: Boolean(adminNet?.isActive),
      isAvailableForWithdrawal: Boolean(adminNet?.isAvailableForWithdrawal),
      minWithdrawal: adminNet?.minWithdrawal ?? runtimeLimits.minWithdrawal,
      maxWithdrawal: adminNet?.maxWithdrawal ?? runtimeLimits.maxWithdrawal,
      feeConfig: adminNet
        ? {
            feeType: adminNet.feeType,
            feeValue: adminNet.feeValue,
            networkFee: adminNet.networkFee,
          }
        : {
            feeType: runtimeLimits.withdrawalFeeType,
            feeValue: runtimeLimits.withdrawalFeeValue,
            networkFee: runtimeLimits.withdrawalNetworkFee,
          },
      updatedAt: pw.updatedAt.toISOString(),
    };
  });
  const primary = payoutWallets.find((w) => w.isDefault) || payoutWallets[0] || null;

  return {
    uid: user.publicUid,
    name: user.name,
    email: user.email,
    phone: user.phone,
    country: user.country || user.complianceProfile?.country || null,
    preferredLanguage: user.preferredLanguage || 'en-US',
    timezone: user.timezone || 'UTC',
    emailNotificationsEnabled: user.emailNotificationsEnabled ?? true,
    investmentNotificationsEnabled: user.investmentNotificationsEnabled ?? true,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerified,
    avatarUrl: user.avatarUrl,
    twoFactorEnabled: user.twoFactorEnabled,
    tutorialEnabled: user.tutorialEnabled,
    tutorialCompleted: user.tutorialCompleted,
    tutorialCompletedAt: user.tutorialCompletedAt ? user.tutorialCompletedAt.toISOString() : null,
    hasPassword: Boolean(user.passwordHash),
    payoutWallet: {
      id: primary?.id || null,
      address: primary?.address || user.payoutWalletAddress,
      network: primary?.network || user.payoutWalletNetwork,
      networkLabel:
        primary?.networkLabel || formatNetworkLabel(user.payoutWalletNetwork || 'BNB_SMART_CHAIN'),
      updatedAt:
        primary?.updatedAt ||
        (user.payoutWalletUpdatedAt ? user.payoutWalletUpdatedAt.toISOString() : null),
      lockUntil:
        primary?.lockUntil ||
        (user.payoutWalletLockUntil && user.payoutWalletLockUntil > now
          ? user.payoutWalletLockUntil.toISOString()
          : null),
    },
    payoutWallets,
    supportedPayoutNetworks,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    compliance: user.complianceProfile
      ? {
          kycStatus: user.complianceProfile.kycStatus,
          country: user.complianceProfile.country,
          taxResidency: user.complianceProfile.taxResidency,
          taxIdMasked: user.complianceProfile.taxIdMasked,
          termsAcceptedAt: user.complianceProfile.termsAcceptedAt,
          privacyAcceptedAt: user.complianceProfile.privacyAcceptedAt,
          riskDisclosureAcceptedAt: user.complianceProfile.riskDisclosureAcceptedAt,
          investmentAgreementAcceptedAt: user.complianceProfile.investmentAgreementAcceptedAt,
        }
      : null,
    accountDeletion:
      user.status === UserStatus.PENDING_DELETION || user.status === UserStatus.AWAITING_SETTLEMENT
        ? await getPendingDeletionStatus(prisma, user.id)
        : null,
  };
}
