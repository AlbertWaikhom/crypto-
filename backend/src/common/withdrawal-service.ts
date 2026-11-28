import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { Prisma, PrismaClient, WithdrawalStatus } from '@navrix/database';
import { computeEffectiveMinProfitWithdrawal } from './investment-overview';
import { getConfiguredBusinessTimezone, isWeekendDateInTimezone } from './yield-engine';

export type WithdrawalSourceBucket = 'PROFIT' | 'PRINCIPAL' | 'AUTO';
export type WithdrawalFeeType = 'FIXED' | 'PERCENT';

export interface WithdrawalRuntimeFeeConfig {
  minWithdrawal: number;
  maxWithdrawal: number;
  reviewSlaHours: number;
  withdrawalsEnabled: boolean;
  maintenanceMode: boolean;
  withdrawalFeeType: WithdrawalFeeType;
  withdrawalFeeValue: number;
  withdrawalNetworkFee: number;
}

export interface WithdrawalFeeBreakdown {
  amount: Prisma.Decimal;
  platformFee: Prisma.Decimal;
  networkFee: Prisma.Decimal;
  feeAmount: Prisma.Decimal;
  totalDeducted: Prisma.Decimal;
  netAmount: Prisma.Decimal;
}

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 10;
const withdrawalRateMap = new Map<string, number[]>();

export function checkWithdrawalRateLimit(userId: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const prev = (withdrawalRateMap.get(userId) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (prev.length >= RATE_MAX_REQUESTS) {
    const oldest = prev[0]!;
    const retryAfterSeconds = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
    withdrawalRateMap.set(userId, prev);
    return { allowed: false, retryAfterSeconds };
  }
  prev.push(now);
  withdrawalRateMap.set(userId, prev);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function clearWithdrawalRateLimitForTests(userId?: string): void {
  if (userId) {
    withdrawalRateMap.delete(userId);
  } else {
    withdrawalRateMap.clear();
  }
}

export function parseWithdrawalFeeConfig(map: Record<string, string>): {
  withdrawalFeeType: WithdrawalFeeType;
  withdrawalFeeValue: number;
  withdrawalNetworkFee: number;
} {
  const rawType = String(map.WITHDRAWAL_FEE_TYPE || process.env.WITHDRAWAL_FEE_TYPE || 'FIXED')
    .trim()
    .toUpperCase();
  const withdrawalFeeType: WithdrawalFeeType = rawType === 'PERCENT' ? 'PERCENT' : 'FIXED';
  const rawValue = Number(map.WITHDRAWAL_FEE_VALUE ?? process.env.WITHDRAWAL_FEE_VALUE ?? 0);
  const rawNet = Number(map.WITHDRAWAL_NETWORK_FEE ?? process.env.WITHDRAWAL_NETWORK_FEE ?? 0);

  return {
    withdrawalFeeType,
    withdrawalFeeValue: Number.isFinite(rawValue) && rawValue >= 0 ? rawValue : 0,
    withdrawalNetworkFee: Number.isFinite(rawNet) && rawNet >= 0 ? rawNet : 0,
  };
}

export function computeWithdrawalFeeBreakdown(
  amountDecimal: Prisma.Decimal,
  config: Pick<
    WithdrawalRuntimeFeeConfig,
    'withdrawalFeeType' | 'withdrawalFeeValue' | 'withdrawalNetworkFee'
  >,
): WithdrawalFeeBreakdown {
  const zero = new Prisma.Decimal(0);
  const feeValueDec = new Prisma.Decimal(Math.max(0, config.withdrawalFeeValue || 0).toFixed(8));
  const networkFeeDec = new Prisma.Decimal(
    Math.max(0, config.withdrawalNetworkFee || 0).toFixed(8),
  );

  const rawPlatformFee =
    config.withdrawalFeeType === 'PERCENT' ? amountDecimal.mul(feeValueDec).div(100) : feeValueDec;

  const platformFee = new Prisma.Decimal(rawPlatformFee.toFixed(8));
  const networkFee = new Prisma.Decimal(networkFeeDec.toFixed(8));
  const feeAmount = platformFee.plus(networkFee);
  const netAmount = Prisma.Decimal.max(zero, amountDecimal.minus(feeAmount));

  return {
    amount: amountDecimal,
    platformFee,
    networkFee,
    feeAmount,
    totalDeducted: amountDecimal,
    netAmount,
  };
}

export function normalizeSourceBucket(raw: unknown): WithdrawalSourceBucket {
  const upper = String(raw || 'AUTO')
    .trim()
    .toUpperCase();
  if (upper === 'PROFIT') return 'PROFIT';
  if (upper === 'PRINCIPAL') return 'PRINCIPAL';
  return 'AUTO';
}

export function resolveWithdrawalSourceDeduction(params: {
  sourceBucket: WithdrawalSourceBucket;
  amount: Prisma.Decimal;
  availableBalance: Prisma.Decimal;
  availableProfit: Prisma.Decimal;
}):
  | {
      ok: true;
      profitPortion: Prisma.Decimal;
      principalPortion: Prisma.Decimal;
      availablePrincipal: Prisma.Decimal;
    }
  | { ok: false; code: string; message: string } {
  const zero = new Prisma.Decimal(0);
  const clampedProfit = Prisma.Decimal.min(
    params.availableBalance,
    Prisma.Decimal.max(zero, params.availableProfit),
  );
  const availablePrincipal = Prisma.Decimal.max(zero, params.availableBalance.minus(clampedProfit));

  if (params.sourceBucket === 'PROFIT') {
    if (clampedProfit.lt(params.amount)) {
      return {
        ok: false,
        code: 'INSUFFICIENT_AVAILABLE_PROFIT',
        message: `Insufficient withdrawable earnings. Available earnings: ${clampedProfit.toFixed(2)} USDT. Locked investment capital cannot be withdrawn before maturity.`,
      };
    }
    return {
      ok: true,
      profitPortion: params.amount,
      principalPortion: zero,
      availablePrincipal,
    };
  }

  if (params.sourceBucket === 'PRINCIPAL') {
    if (availablePrincipal.lt(params.amount)) {
      return {
        ok: false,
        code: 'INSUFFICIENT_AVAILABLE_PRINCIPAL',
        message: `Insufficient unlocked principal. Available principal: ${availablePrincipal.toFixed(2)} USDT. Active investments remain locked until plan maturity.`,
      };
    }
    return {
      ok: true,
      profitPortion: zero,
      principalPortion: params.amount,
      availablePrincipal,
    };
  }

  if (params.availableBalance.lt(params.amount)) {
    return {
      ok: false,
      code: 'INSUFFICIENT_AVAILABLE_BALANCE',
      message: `Insufficient available USDT balance. Total available: ${params.availableBalance.toFixed(2)} USDT.`,
    };
  }

  const profitPortion = Prisma.Decimal.min(params.amount, clampedProfit);
  const principalPortion = Prisma.Decimal.max(zero, params.amount.minus(profitPortion));

  return {
    ok: true,
    profitPortion,
    principalPortion,
    availablePrincipal,
  };
}

function decodeBase32(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function generateTotpToken(base32Secret: string, epochSeconds?: number): string {
  const key = decodeBase32(base32Secret);
  if (key.length === 0) return '';
  const step = Math.floor((epochSeconds ?? Math.floor(Date.now() / 1000)) / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(step / 0x100000000), 0);
  counterBuf.writeUInt32BE(step >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binCode =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

export function verifyTotpToken(base32Secret: string, candidateCode: string): boolean {
  const code = String(candidateCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  for (const offsetSteps of [-1, 0, 1]) {
    const expected = generateTotpToken(base32Secret, nowSec + offsetSteps * 30);
    if (expected && expected.length === code.length) {
      if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(code))) {
        return true;
      }
    }
  }
  return false;
}

export async function verifyWithdrawalSecurityChallenge(params: {
  twoFactorEnabled: boolean;
  twoFactorSecretEnc: string | null;
  passwordHash: string | null;
  totpCode?: string;
  securityPassword?: string;
}): Promise<
  { ok: true; method: string } | { ok: false; code: string; message: string; status: number }
> {
  if (params.twoFactorEnabled && params.twoFactorSecretEnc) {
    const code = String(params.totpCode || '').trim();
    if (!verifyTotpToken(params.twoFactorSecretEnc, code)) {
      return {
        ok: false,
        code: 'INVALID_2FA_CODE',
        message:
          'Enter a valid 6-digit 2FA authenticator verification code to confirm this withdrawal.',
        status: 400,
      };
    }
    return { ok: true, method: 'TOTP' };
  }

  if (params.securityPassword !== undefined && String(params.securityPassword).length > 0) {
    if (!params.passwordHash) {
      return {
        ok: false,
        code: 'PASSWORD_NOT_SET',
        message: 'Account password login is not configured for this account.',
        status: 400,
      };
    }
    const raw = String(params.securityPassword);
    let valid = await bcrypt.compare(raw, params.passwordHash);
    if (!valid && raw.trim() !== raw) {
      valid = await bcrypt.compare(raw.trim(), params.passwordHash);
    }
    if (!valid) {
      return {
        ok: false,
        code: 'INVALID_SECURITY_PASSWORD',
        message: 'Account password verification failed. Please check your password and try again.',
        status: 401,
      };
    }
    return { ok: true, method: 'PASSWORD' };
  }

  return { ok: true, method: 'SESSION' };
}

export function buildWithdrawalTimeline(
  w: {
    status: WithdrawalStatus | string;
    createdAt: Date | string;
    reviewedAt?: Date | string | null;
    completedAt?: Date | string | null;
    rejectionReason?: string | null;
    transactionHash?: string | null;
  },
  reviewSlaHours = 24,
) {
  const status = String(w.status || 'PENDING_REVIEW').toUpperCase();
  const isRejected = status === 'REJECTED';
  const isFailed = status === 'FAILED';
  const isTerminalError = isRejected || isFailed;
  const isApprovedOrBeyond = ['APPROVED', 'PROCESSING', 'COMPLETED'].includes(status);
  const isProcessingOrBeyond = ['PROCESSING', 'COMPLETED'].includes(status);
  const isCompleted = status === 'COMPLETED';

  const steps = [
    {
      key: 'SUBMITTED',
      label: 'Request Submitted',
      description: 'Funds reserved securely in withdrawal escrow.',
      state: 'completed' as const,
      timestamp: new Date(w.createdAt).toISOString(),
    },
    {
      key: 'REVIEW',
      label: 'Under Admin Review',
      description: isTerminalError
        ? isRejected
          ? w.rejectionReason || 'Request declined during security review.'
          : w.rejectionReason || 'Settlement failed prior to on-chain finality.'
        : isApprovedOrBeyond
          ? 'Compliance and balance checks passed.'
          : `Queued for verification (estimated review within ${reviewSlaHours}h).`,
      state: isTerminalError
        ? ('failed' as const)
        : isApprovedOrBeyond
          ? ('completed' as const)
          : ('current' as const),
      timestamp: w.reviewedAt ? new Date(w.reviewedAt).toISOString() : null,
    },
    {
      key: 'APPROVED',
      label: 'Approved · Queued',
      description: isApprovedOrBeyond
        ? 'Approved for treasury dispatch to your registered BEP-20 wallet.'
        : 'Awaiting treasury authorization.',
      state: isTerminalError
        ? ('skipped' as const)
        : isProcessingOrBeyond
          ? ('completed' as const)
          : status === 'APPROVED'
            ? ('current' as const)
            : ('upcoming' as const),
      timestamp: isApprovedOrBeyond && w.reviewedAt ? new Date(w.reviewedAt).toISOString() : null,
    },
    {
      key: 'PROCESSING',
      label: 'On-Chain Broadcast',
      description: isCompleted
        ? 'BEP-20 payout broadcasted and confirmed on BNB Smart Chain.'
        : status === 'PROCESSING'
          ? 'Treasury payout transaction is currently being broadcasted.'
          : 'Will begin once treasury signs the payout.',
      state: isTerminalError
        ? ('skipped' as const)
        : isCompleted
          ? ('completed' as const)
          : status === 'PROCESSING'
            ? ('current' as const)
            : ('upcoming' as const),
      timestamp: null,
    },
    {
      key: 'FINAL',
      label: isRejected ? 'Rejected & Unlocked' : isFailed ? 'Failed & Refunded' : 'Settled on BSC',
      description: isCompleted
        ? w.transactionHash
          ? `Settled on BNB Smart Chain (${w.transactionHash.slice(0, 14)}...).`
          : 'Completed and debited from ledger.'
        : isTerminalError
          ? 'Reserved balance returned to your available USDT balance.'
          : 'Final ledger debit and BscScan confirmation hash recorded.',
      state: isCompleted
        ? ('completed' as const)
        : isTerminalError
          ? ('failed' as const)
          : ('upcoming' as const),
      timestamp: w.completedAt
        ? new Date(w.completedAt).toISOString()
        : isTerminalError && w.reviewedAt
          ? new Date(w.reviewedAt).toISOString()
          : null,
    },
  ];

  const explorerUrl =
    isCompleted && w.transactionHash && /^0x[a-f0-9]{64}$/i.test(w.transactionHash)
      ? `https://bscscan.com/tx/${w.transactionHash.toLowerCase()}`
      : null;

  return { steps, explorerUrl };
}

function escapeCsvCell(raw: unknown): string {
  const s = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatSourceLabel(sourceBucket: string): string {
  const s = String(sourceBucket || 'AUTO').toUpperCase();
  if (s === 'PROFIT') return 'Earnings';
  if (s === 'PRINCIPAL') return 'Principal';
  return 'All Available';
}

export function formatNetworkLabel(network: string): string {
  const n = String(network || 'BNB_SMART_CHAIN').toUpperCase();
  if (n === 'BNB_SMART_CHAIN') return 'BNB Smart Chain (BEP-20)';
  return n.replace(/_/g, ' ');
}

export function buildWithdrawalsCsv(
  rows: Array<{
    withdrawalUid: string;
    createdAt: Date | string;
    sourceBucket: string;
    network: string;
    amount: unknown;
    feeAmount: unknown;
    networkFee?: unknown;
    netAmount: unknown;
    destinationAddress: string;
    status: string;
    reviewedAt?: Date | string | null;
    completedAt?: Date | string | null;
    transactionHash?: string | null;
    rejectionReason?: string | null;
  }>,
): string {
  const headers = [
    'Withdrawal ID',
    'Requested Date (UTC)',
    'Withdrawal Source',
    'Network',
    'Withdrawal Amount (USDT)',
    'Transaction Fee (USDT)',
    'Network Fee (USDT)',
    'Net Amount (USDT)',
    'Destination Wallet',
    'Status',
    'Reviewed At (UTC)',
    'Completed At (UTC)',
    'Outbound Tx Hash',
    'Notes / Reason',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    const grossNum = Number(r.amount || 0);
    const totalFeeNum = Number(r.feeAmount || 0);
    const netFeeNum = Number(r.networkFee || 0);
    const netNum = Number(r.netAmount ?? Math.max(0, grossNum - totalFeeNum));
    lines.push(
      [
        r.withdrawalUid,
        new Date(r.createdAt).toISOString().replace('T', ' ').slice(0, 19),
        formatSourceLabel(r.sourceBucket),
        formatNetworkLabel(r.network),
        grossNum.toFixed(2),
        totalFeeNum.toFixed(2),
        netFeeNum.toFixed(2),
        netNum.toFixed(2),
        r.destinationAddress,
        r.status,
        r.reviewedAt ? new Date(r.reviewedAt).toISOString().replace('T', ' ').slice(0, 19) : '',
        r.completedAt ? new Date(r.completedAt).toISOString().replace('T', ' ').slice(0, 19) : '',
        r.transactionHash || '',
        r.rejectionReason || '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

export async function buildWithdrawalSummary(
  prisma: PrismaClient,
  userId: string,
  runtime: WithdrawalRuntimeFeeConfig,
) {
  const zero = new Prisma.Decimal(0);
  const [wallet, user, pendingAgg, completedAgg, minProfitWithdrawal, businessTimezone] =
    await Promise.all([
      prisma.wallet.findUnique({
        where: { userId_asset: { userId, asset: 'USDT' } },
      }),
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          publicUid: true,
          name: true,
          email: true,
          passwordHash: true,
          twoFactorEnabled: true,
          payoutWalletAddress: true,
          payoutWalletNetwork: true,
          payoutWalletUpdatedAt: true,
          payoutWalletLockUntil: true,
        },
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
        _count: { id: true },
      }),
      prisma.withdrawal.aggregate({
        where: {
          userId,
          status: WithdrawalStatus.COMPLETED,
        },
        _sum: { amount: true, netAmount: true },
        _count: { id: true },
      }),
      computeEffectiveMinProfitWithdrawal(prisma, userId, runtime.minWithdrawal),
      Promise.resolve(getConfiguredBusinessTimezone()),
    ]);

  const available = wallet?.availableBalance ?? zero;
  const rawAvailProfit = wallet?.availableProfit ?? zero;
  const withdrawableEarnings = Prisma.Decimal.min(
    available,
    Prisma.Decimal.max(zero, rawAvailProfit),
  );
  const availablePrincipal = Prisma.Decimal.max(zero, available.minus(withdrawableEarnings));
  const lockedInvestmentCapital = wallet?.investedBalance ?? zero;
  const lockedEscrowBalance = wallet?.lockedBalance ?? zero;
  const pendingWithdrawals = pendingAgg._sum.amount ?? zero;
  const pendingWithdrawalsCount = pendingAgg._count.id;
  const totalWithdrawn = completedAgg._sum.amount ?? zero;
  const totalNetWithdrawn = completedAgg._sum.netAmount ?? zero;

  const isWeekend = isWeekendDateInTimezone(new Date(), businessTimezone);
  const payoutLockActive = Boolean(
    user?.payoutWalletLockUntil && user.payoutWalletLockUntil > new Date(),
  );

  return {
    asset: 'USDT',
    withdrawableEarnings: withdrawableEarnings.toFixed(2),
    availablePrincipal: availablePrincipal.toFixed(2),
    availableTotal: available.toFixed(2),
    lockedInvestmentCapital: lockedInvestmentCapital.toFixed(2),
    lockedEscrowBalance: lockedEscrowBalance.toFixed(2),
    pendingWithdrawals: pendingWithdrawals.toFixed(2),
    pendingWithdrawalsCount,
    totalWithdrawn: totalWithdrawn.toFixed(2),
    totalNetWithdrawn: totalNetWithdrawn.toFixed(2),
    completedWithdrawalsCount: completedAgg._count.id,
    minWithdrawal: Number(runtime.minWithdrawal.toFixed(2)),
    minProfitWithdrawal: Number(Number(minProfitWithdrawal).toFixed(2)),
    maxWithdrawal: Number(runtime.maxWithdrawal.toFixed(2)),
    withdrawalsEnabled: runtime.withdrawalsEnabled,
    maintenanceMode: runtime.maintenanceMode,
    reviewSlaHours: runtime.reviewSlaHours,
    feeConfig: {
      feeType: runtime.withdrawalFeeType,
      feeValue: runtime.withdrawalFeeValue,
      networkFee: runtime.withdrawalNetworkFee,
    },
    payoutWallet: {
      address: user?.payoutWalletAddress || null,
      network: user?.payoutWalletNetwork || 'BNB_SMART_CHAIN',
      networkLabel: formatNetworkLabel(user?.payoutWalletNetwork || 'BNB_SMART_CHAIN'),
      updatedAt: user?.payoutWalletUpdatedAt ? user.payoutWalletUpdatedAt.toISOString() : null,
      lockUntil: payoutLockActive ? user!.payoutWalletLockUntil!.toISOString() : null,
      verified: Boolean(user?.payoutWalletAddress) && !payoutLockActive,
    },
    security: {
      twoFactorEnabled: Boolean(user?.twoFactorEnabled),
      hasPassword: Boolean(user?.passwordHash),
    },
    weekendNotice: {
      isWeekend,
      timezone: businessTimezone,
      withdrawalsAllowedOnWeekends: true,
      message: isWeekend
        ? 'Yield credits pause on weekends (Sat–Sun), while USDT withdrawal requests remain open 24/7.'
        : 'Withdrawals are accepted 24/7; scheduled yield distributions process Monday through Friday.',
    },
    breakdown: [
      {
        key: 'withdrawableEarnings',
        label: 'Withdrawable Earnings',
        amount: withdrawableEarnings.toFixed(2),
        pct: available.gt(0) ? Number(withdrawableEarnings.div(available).mul(100).toFixed(1)) : 0,
        color: '#F5B82E',
      },
      {
        key: 'availablePrincipal',
        label: 'Available Principal',
        amount: availablePrincipal.toFixed(2),
        pct: available.gt(0) ? Number(availablePrincipal.div(available).mul(100).toFixed(1)) : 0,
        color: '#38BDF8',
      },
    ],
  };
}
