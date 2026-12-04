import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { Prisma, PrismaClient, WithdrawalStatus } from '@navrix/database';
import { AuditAction, NotificationEventType } from '@navrix/types';
import { computeEffectiveMinProfitWithdrawal, normalizeNetworkToken } from './investment-overview';
import { getConfiguredBusinessTimezone, isWeekendDateInTimezone } from './yield-engine';

export type WithdrawalSourceBucket = 'PROFIT' | 'PRINCIPAL' | 'AUTO';
export type WithdrawalFeeType = 'FIXED' | 'PERCENT';

export interface PlatformNetworkWalletConfig {
  id: string;
  name: string;
  symbol: string;
  network: string;
  walletAddress: string;
  qrCodeUrl?: string | null;
  paymentInstructions: string;
  minDeposit: number;
  maxDeposit: number;
  minWithdrawal?: number;
  maxWithdrawal?: number;
  withdrawalFeeType?: WithdrawalFeeType;
  withdrawalFeeValue?: number;
  withdrawalNetworkFee?: number;
  withdrawalsEnabled?: boolean;
  isActive: boolean;
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ResolvedWithdrawalNetwork {
  id: string;
  name: string;
  symbol: string;
  network: string;
  networkLabel: string;
  standardLabel: string;
  minWithdrawal: number;
  maxWithdrawal: number;
  feeType: WithdrawalFeeType;
  feeValue: number;
  networkFee: number;
  isActive: boolean;
  withdrawalsEnabled: boolean;
  isAvailableForWithdrawal: boolean;
  isDefault: boolean;
  paymentInstructions: string;
}

const DEFAULT_FALLBACK_WALLETS: PlatformNetworkWalletConfig[] = [
  {
    id: 'wallet-usdt-bep20',
    name: 'USDT — BNB Smart Chain (BEP-20)',
    symbol: 'USDT',
    network: 'BEP20',
    walletAddress: '0x98386622d3937c0A3582E07aEc06041C3fb7b521',
    paymentInstructions: 'Transfer BEP-20 USDT over BNB Smart Chain (BSC).',
    minDeposit: 10,
    maxDeposit: 100000,
    minWithdrawal: 20,
    maxWithdrawal: 50000,
    withdrawalFeeType: 'FIXED',
    withdrawalFeeValue: 0,
    withdrawalNetworkFee: 0,
    withdrawalsEnabled: true,
    isActive: true,
    isDefault: true,
  },
];

export function normalizeNetworkCode(raw?: unknown): string {
  const token = normalizeNetworkToken(String(raw || ''));
  if (!token) return 'BEP20';
  if (token === 'BNB' || token === 'BSC' || token === 'BNBSMARTCHAIN') return 'BEP20';
  if (token === 'TRON') return 'TRC20';
  if (token === 'ETHEREUM') return 'ERC20';
  if (token === 'MATIC' || token === 'POLYGONPOS') return 'POLYGON';
  if (token === 'SOLANA') return 'SOL';
  if (token === 'BITCOIN') return 'BTC';
  return token;
}

export function toStorageNetworkCode(raw?: unknown): string {
  const norm = normalizeNetworkCode(raw);
  if (norm === 'BEP20') return 'BNB_SMART_CHAIN';
  return norm;
}

export function formatNetworkStandardTag(symbol: string, network: string): string {
  const sym = String(symbol || 'USDT')
    .trim()
    .toUpperCase();
  const norm = normalizeNetworkCode(network);
  if (norm === 'BEP20') return `${sym} (BEP-20)`;
  if (norm === 'TRC20') return `${sym} (TRC-20)`;
  if (norm === 'ERC20') return `${sym} (ERC-20)`;
  if (norm === 'POLYGON') return `${sym} (Polygon)`;
  if (norm === 'BTC') return `${sym} (Native)`;
  if (norm === 'ETH') return `${sym} (Native)`;
  if (norm === 'SOL') return `${sym} (Solana SPL)`;
  return `${sym} (${norm})`;
}

export function validatePayoutAddressForNetwork(
  address: string,
  network: string,
):
  | { ok: true; normalizedAddress: string; canonicalNetwork: string }
  | { ok: false; code: string; message: string } {
  const clean = String(address || '').trim();
  const canonicalNetwork = normalizeNetworkCode(network);

  if (!clean) {
    return {
      ok: false,
      code: 'INVALID_WALLET_ADDRESS',
      message: 'Destination wallet address is required.',
    };
  }

  const evmNetworks = new Set([
    'BEP20',
    'ERC20',
    'POLYGON',
    'ETH',
    'ARBITRUM',
    'OPTIMISM',
    'BASE',
    'AVAX',
  ]);
  if (evmNetworks.has(canonicalNetwork)) {
    if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
      const label =
        canonicalNetwork === 'BEP20'
          ? 'BEP-20'
          : canonicalNetwork === 'ERC20'
            ? 'ERC-20'
            : canonicalNetwork;
      return {
        ok: false,
        code: 'INVALID_WALLET_ADDRESS',
        message: `Enter a valid ${label} address (0x followed by 40 hexadecimal characters).`,
      };
    }
    if (/^0x0{40}$/i.test(clean)) {
      return {
        ok: false,
        code: 'INVALID_WALLET_ADDRESS',
        message: 'The zero address cannot receive funds.',
      };
    }
    return { ok: true, normalizedAddress: clean, canonicalNetwork };
  }

  if (canonicalNetwork === 'TRC20') {
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(clean)) {
      return {
        ok: false,
        code: 'INVALID_WALLET_ADDRESS',
        message: 'Enter a valid TRON (TRC-20) address (34 characters starting with "T").',
      };
    }
    return { ok: true, normalizedAddress: clean, canonicalNetwork };
  }

  if (canonicalNetwork === 'BTC') {
    if (!/^([13][a-km-zA-HJ-NP-Z1-9]{25,34}|bc1[ac-hj-np-z02-9]{11,71})$/i.test(clean)) {
      return {
        ok: false,
        code: 'INVALID_WALLET_ADDRESS',
        message: 'Enter a valid Bitcoin address (starting with 1, 3, or bc1).',
      };
    }
    return { ok: true, normalizedAddress: clean, canonicalNetwork };
  }

  if (canonicalNetwork === 'SOL') {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean)) {
      return {
        ok: false,
        code: 'INVALID_WALLET_ADDRESS',
        message: 'Enter a valid Solana wallet address (32–44 Base58 characters).',
      };
    }
    return { ok: true, normalizedAddress: clean, canonicalNetwork };
  }

  if (clean.length < 16 || clean.length > 128 || /\s/.test(clean)) {
    return {
      ok: false,
      code: 'INVALID_WALLET_ADDRESS',
      message: `Enter a valid ${canonicalNetwork} destination wallet address.`,
    };
  }
  return { ok: true, normalizedAddress: clean, canonicalNetwork };
}

export async function getPlatformConfiguredWallets(
  prisma: PrismaClient | Prisma.TransactionClient,
): Promise<PlatformNetworkWalletConfig[]> {
  try {
    const row = await prisma.systemSetting.findUnique({
      where: { key: 'PLATFORM_PAYMENT_WALLETS' },
    });
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as PlatformNetworkWalletConfig[];
      }
    }
  } catch {
    // Fall back safely if PLATFORM_PAYMENT_WALLETS JSON is malformed
  }
  return DEFAULT_FALLBACK_WALLETS;
}

export function resolveWithdrawalNetworksFromWallets(
  wallets: PlatformNetworkWalletConfig[],
  runtime: Pick<
    WithdrawalRuntimeFeeConfig,
    | 'minWithdrawal'
    | 'maxWithdrawal'
    | 'withdrawalFeeType'
    | 'withdrawalFeeValue'
    | 'withdrawalNetworkFee'
  > & {
    withdrawalsEnabled?: boolean;
    maintenanceMode?: boolean;
  },
): ResolvedWithdrawalNetwork[] {
  return wallets
    .filter((w) => w && w.symbol && w.network)
    .map((w) => {
      const symbol = String(w.symbol).trim().toUpperCase();
      const canonical = normalizeNetworkCode(w.network);
      const minW =
        w.minWithdrawal !== undefined && Number(w.minWithdrawal) > 0
          ? Number(w.minWithdrawal)
          : runtime.minWithdrawal;
      const rawMax =
        w.maxWithdrawal !== undefined && Number(w.maxWithdrawal) > 0
          ? Number(w.maxWithdrawal)
          : runtime.maxWithdrawal;
      const maxW = Math.max(minW, rawMax);
      const feeType: WithdrawalFeeType =
        w.withdrawalFeeType === 'PERCENT'
          ? 'PERCENT'
          : w.withdrawalFeeType === 'FIXED'
            ? 'FIXED'
            : runtime.withdrawalFeeType;
      const feeValue =
        w.withdrawalFeeValue !== undefined && Number.isFinite(Number(w.withdrawalFeeValue))
          ? Math.max(0, Number(w.withdrawalFeeValue))
          : runtime.withdrawalFeeValue;
      const networkFee =
        w.withdrawalNetworkFee !== undefined && Number.isFinite(Number(w.withdrawalNetworkFee))
          ? Math.max(0, Number(w.withdrawalNetworkFee))
          : runtime.withdrawalNetworkFee;
      const isActive = w.isActive !== false;
      const withdrawalsEnabled = w.withdrawalsEnabled !== false;
      const isAvailableForWithdrawal =
        isActive &&
        withdrawalsEnabled &&
        runtime.withdrawalsEnabled !== false &&
        !runtime.maintenanceMode;

      return {
        id: String(w.id || `${symbol.toLowerCase()}-${canonical.toLowerCase()}`),
        name: String(w.name || formatNetworkStandardTag(symbol, canonical)).trim(),
        symbol,
        network: canonical,
        networkLabel: formatNetworkLabel(canonical),
        standardLabel: formatNetworkStandardTag(symbol, canonical),
        minWithdrawal: Number(minW.toFixed(2)),
        maxWithdrawal: Number(maxW.toFixed(2)),
        feeType,
        feeValue: Number(feeValue.toFixed(4)),
        networkFee: Number(networkFee.toFixed(4)),
        isActive,
        withdrawalsEnabled,
        isAvailableForWithdrawal,
        isDefault: Boolean(w.isDefault),
        paymentInstructions: String(w.paymentInstructions || '').trim(),
      };
    });
}

export function matchPlatformNetworkForWithdrawal(
  networks: ResolvedWithdrawalNetwork[],
  requestedNetwork?: string | null,
  requestedAsset?: string | null,
  preferredWalletId?: string | null,
): ResolvedWithdrawalNetwork | null {
  if (preferredWalletId) {
    const byId = networks.find((n) => n.id === preferredWalletId);
    if (byId) return byId;
  }
  const canonicalNet = normalizeNetworkCode(requestedNetwork || 'BEP20');
  const asset = requestedAsset ? String(requestedAsset).trim().toUpperCase() : '';

  if (asset) {
    const exactBoth =
      networks.find((n) => n.symbol === asset && n.network === canonicalNet && n.isActive) ||
      networks.find((n) => n.symbol === asset && n.network === canonicalNet);
    if (exactBoth) return exactBoth;
  }

  return (
    networks.find((n) => n.network === canonicalNet && n.isActive) ||
    networks.find((n) => n.network === canonicalNet) ||
    null
  );
}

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
    network?: string | null;
    createdAt: Date | string;
    reviewedAt?: Date | string | null;
    completedAt?: Date | string | null;
    rejectionReason?: string | null;
    transactionHash?: string | null;
  },
  reviewSlaHours = 24,
) {
  const status = String(w.status || 'PENDING_REVIEW').toUpperCase();
  const netCode = normalizeNetworkCode(w.network || 'BNB_SMART_CHAIN');
  const netLabel = formatNetworkLabel(netCode);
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
        ? `Approved for treasury dispatch to your registered ${netCode} wallet.`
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
        ? `${netCode} payout broadcasted and confirmed on ${netLabel}.`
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
      label: isRejected
        ? 'Rejected & Unlocked'
        : isFailed
          ? 'Failed & Refunded'
          : 'Settled On-Chain',
      description: isCompleted
        ? w.transactionHash
          ? `Settled on ${netLabel} (${w.transactionHash.slice(0, 14)}...).`
          : 'Completed and debited from ledger.'
        : isTerminalError
          ? 'Reserved balance returned to your available USDT balance.'
          : `Final ledger debit and ${netLabel} confirmation hash recorded.`,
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

  let explorerUrl: string | null = null;
  if (isCompleted && w.transactionHash) {
    const hash = w.transactionHash.trim();
    if (netCode === 'TRC20' && /^[a-f0-9]{64}$/i.test(hash.replace(/^0x/i, ''))) {
      explorerUrl = `https://tronscan.org/#/transaction/${hash.replace(/^0x/i, '').toLowerCase()}`;
    } else if ((netCode === 'ERC20' || netCode === 'ETH') && /^0x[a-f0-9]{64}$/i.test(hash)) {
      explorerUrl = `https://etherscan.io/tx/${hash.toLowerCase()}`;
    } else if (netCode === 'POLYGON' && /^0x[a-f0-9]{64}$/i.test(hash)) {
      explorerUrl = `https://polygonscan.com/tx/${hash.toLowerCase()}`;
    } else if (netCode === 'BTC' && /^[a-f0-9]{64}$/i.test(hash)) {
      explorerUrl = `https://mempool.space/tx/${hash.toLowerCase()}`;
    } else if (/^0x[a-f0-9]{64}$/i.test(hash)) {
      explorerUrl = `https://bscscan.com/tx/${hash.toLowerCase()}`;
    }
  }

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
  const n = normalizeNetworkCode(network || 'BNB_SMART_CHAIN');
  if (n === 'BEP20') return 'BNB Smart Chain (BEP-20)';
  if (n === 'TRC20') return 'TRON Network (TRC-20)';
  if (n === 'ERC20') return 'Ethereum (ERC-20)';
  if (n === 'POLYGON') return 'Polygon (POS)';
  if (n === 'BTC') return 'Bitcoin (Native)';
  if (n === 'ETH') return 'Ethereum (Native)';
  if (n === 'SOL') return 'Solana (SPL)';
  return String(network || n).replace(/_/g, ' ');
}

export async function listUserPayoutWalletsNormalized(
  prisma: PrismaClient | Prisma.TransactionClient,
  userId: string,
) {
  let rows: Array<{
    id: string;
    userId: string;
    label: string | null;
    asset: string;
    network: string;
    walletAddress: string;
    isDefault: boolean;
    lockUntil: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }> = [];
  let user: {
    payoutWalletAddress: string | null;
    payoutWalletNetwork: string;
    payoutWalletUpdatedAt: Date | null;
    payoutWalletLockUntil: Date | null;
  } | null = null;

  try {
    [rows, user] = await Promise.all([
      prisma.userPayoutWallet.findMany({
        where: { userId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      }),
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          payoutWalletAddress: true,
          payoutWalletNetwork: true,
          payoutWalletUpdatedAt: true,
          payoutWalletLockUntil: true,
        },
      }),
    ]);
  } catch {
    user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        payoutWalletAddress: true,
        payoutWalletNetwork: true,
        payoutWalletUpdatedAt: true,
        payoutWalletLockUntil: true,
      },
    });
    if (user?.payoutWalletAddress) {
      const canonical = normalizeNetworkCode(user.payoutWalletNetwork || 'BNB_SMART_CHAIN');
      return [
        {
          id: `legacy-${userId}`,
          userId,
          label: `Primary ${canonical} Wallet`,
          asset:
            canonical === 'BTC'
              ? 'BTC'
              : canonical === 'ETH'
                ? 'ETH'
                : canonical === 'SOL'
                  ? 'SOL'
                  : 'USDT',
          network: canonical,
          walletAddress: user.payoutWalletAddress,
          isDefault: true,
          lockUntil: user.payoutWalletLockUntil,
          createdAt: user.payoutWalletUpdatedAt || new Date(),
          updatedAt: user.payoutWalletUpdatedAt || new Date(),
        },
      ];
    }
    return [];
  }

  if (rows.length === 0 && user?.payoutWalletAddress) {
    const canonical = normalizeNetworkCode(user.payoutWalletNetwork || 'BNB_SMART_CHAIN');
    try {
      const migrated = await prisma.userPayoutWallet.create({
        data: {
          userId,
          label: `Primary ${canonical} Wallet`,
          asset:
            canonical === 'BTC'
              ? 'BTC'
              : canonical === 'ETH'
                ? 'ETH'
                : canonical === 'SOL'
                  ? 'SOL'
                  : 'USDT',
          network: canonical,
          walletAddress: user.payoutWalletAddress,
          isDefault: true,
          lockUntil: user.payoutWalletLockUntil,
        },
      });
      return [migrated];
    } catch {
      return [
        {
          id: `legacy-${userId}`,
          userId,
          label: `Primary ${canonical} Wallet`,
          asset:
            canonical === 'BTC'
              ? 'BTC'
              : canonical === 'ETH'
                ? 'ETH'
                : canonical === 'SOL'
                  ? 'SOL'
                  : 'USDT',
          network: canonical,
          walletAddress: user.payoutWalletAddress,
          isDefault: true,
          lockUntil: user.payoutWalletLockUntil,
          createdAt: user.payoutWalletUpdatedAt || new Date(),
          updatedAt: user.payoutWalletUpdatedAt || new Date(),
        },
      ];
    }
  }

  return rows;
}

export async function syncPrimaryPayoutWalletOnUser(
  tx: PrismaClient | Prisma.TransactionClient,
  userId: string,
) {
  const wallets = await tx.userPayoutWallet.findMany({
    where: { userId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });

  if (wallets.length === 0) {
    await tx.user.update({
      where: { id: userId },
      data: {
        payoutWalletAddress: null,
        payoutWalletNetwork: 'BNB_SMART_CHAIN',
        payoutWalletLockUntil: null,
      },
    });
    return null;
  }

  const primary = wallets.find((w) => w.isDefault) || wallets[0]!;
  if (!primary.isDefault) {
    await tx.userPayoutWallet.update({
      where: { id: primary.id },
      data: { isDefault: true },
    });
  }

  await tx.user.update({
    where: { id: userId },
    data: {
      payoutWalletAddress: primary.walletAddress,
      payoutWalletNetwork: toStorageNetworkCode(primary.network),
      payoutWalletUpdatedAt: primary.updatedAt,
      payoutWalletLockUntil: primary.lockUntil,
    },
  });

  return primary;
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
  const [
    wallet,
    user,
    userPayoutWallets,
    platformWalletsRaw,
    pendingAgg,
    completedAgg,
    minProfitWithdrawal,
    businessTimezone,
  ] = await Promise.all([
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
    listUserPayoutWalletsNormalized(prisma, userId),
    getPlatformConfiguredWallets(prisma),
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

  const supportedNetworks = resolveWithdrawalNetworksFromWallets(platformWalletsRaw, runtime);
  const now = new Date();

  const payoutWallets = userPayoutWallets.map((pw) => {
    const netCode = normalizeNetworkCode(pw.network);
    const adminNet = matchPlatformNetworkForWithdrawal(supportedNetworks, netCode, pw.asset);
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
      minWithdrawal: adminNet?.minWithdrawal ?? Number(runtime.minWithdrawal.toFixed(2)),
      maxWithdrawal: adminNet?.maxWithdrawal ?? Number(runtime.maxWithdrawal.toFixed(2)),
      feeConfig: adminNet
        ? {
            feeType: adminNet.feeType,
            feeValue: adminNet.feeValue,
            networkFee: adminNet.networkFee,
          }
        : {
            feeType: runtime.withdrawalFeeType,
            feeValue: runtime.withdrawalFeeValue,
            networkFee: runtime.withdrawalNetworkFee,
          },
      updatedAt: pw.updatedAt.toISOString(),
    };
  });

  const primarySaved = payoutWallets.find((w) => w.isDefault) || payoutWallets[0] || null;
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

  const isWeekend = isWeekendDateInTimezone(now, businessTimezone);
  const payoutLockActive = Boolean(
    primarySaved?.lockUntil || (user?.payoutWalletLockUntil && user.payoutWalletLockUntil > now),
  );

  const defaultAdminNet =
    (primarySaved &&
      matchPlatformNetworkForWithdrawal(
        supportedNetworks,
        primarySaved.network,
        primarySaved.asset,
      )) ||
    supportedNetworks.find((n) => n.isAvailableForWithdrawal) ||
    supportedNetworks[0] ||
    null;

  return {
    asset: defaultAdminNet?.symbol || 'USDT',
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
    minWithdrawal: defaultAdminNet?.minWithdrawal ?? Number(runtime.minWithdrawal.toFixed(2)),
    minProfitWithdrawal: Number(Number(minProfitWithdrawal).toFixed(2)),
    maxWithdrawal: defaultAdminNet?.maxWithdrawal ?? Number(runtime.maxWithdrawal.toFixed(2)),
    withdrawalsEnabled: runtime.withdrawalsEnabled,
    maintenanceMode: runtime.maintenanceMode,
    reviewSlaHours: runtime.reviewSlaHours,
    feeConfig: defaultAdminNet
      ? {
          feeType: defaultAdminNet.feeType,
          feeValue: defaultAdminNet.feeValue,
          networkFee: defaultAdminNet.networkFee,
        }
      : {
          feeType: runtime.withdrawalFeeType,
          feeValue: runtime.withdrawalFeeValue,
          networkFee: runtime.withdrawalNetworkFee,
        },
    supportedNetworks,
    payoutWallets,
    payoutWallet: {
      id: primarySaved?.id || null,
      address: primarySaved?.address || user?.payoutWalletAddress || null,
      network: primarySaved?.network || user?.payoutWalletNetwork || 'BNB_SMART_CHAIN',
      networkLabel:
        primarySaved?.networkLabel ||
        formatNetworkLabel(user?.payoutWalletNetwork || 'BNB_SMART_CHAIN'),
      updatedAt:
        primarySaved?.updatedAt ||
        (user?.payoutWalletUpdatedAt ? user.payoutWalletUpdatedAt.toISOString() : null),
      lockUntil:
        primarySaved?.lockUntil ||
        (payoutLockActive && user?.payoutWalletLockUntil
          ? user.payoutWalletLockUntil.toISOString()
          : null),
      verified: Boolean(primarySaved?.address || user?.payoutWalletAddress) && !payoutLockActive,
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

export async function savePlatformConfiguredWallets(
  prisma: PrismaClient,
  wallets: PlatformNetworkWalletConfig[],
  adminId?: string | null,
) {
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

export function validateAdminPlatformWalletPayload(
  input: Record<string, unknown>,
  runtime: {
    minWithdrawal: number;
    maxWithdrawal: number;
    withdrawalFeeType: WithdrawalFeeType;
    withdrawalFeeValue: number;
    withdrawalNetworkFee: number;
  },
  prev?: PlatformNetworkWalletConfig,
):
  { ok: true; wallet: PlatformNetworkWalletConfig } | { ok: false; code: string; message: string } {
  const isCreate = !prev;
  const name = input.name !== undefined ? String(input.name).trim() : prev?.name || '';
  const symbol =
    input.symbol !== undefined ? String(input.symbol).trim().toUpperCase() : prev?.symbol || '';
  const networkRaw =
    input.network !== undefined ? String(input.network).trim() : prev?.network || '';
  const rawAddress =
    input.walletAddress !== undefined
      ? String(input.walletAddress).trim()
      : prev?.walletAddress || '';

  if (isCreate && (!name || !symbol || !networkRaw || !rawAddress)) {
    return {
      ok: false,
      code: 'MISSING_REQUIRED_FIELDS',
      message: 'Name, symbol, network, and wallet address are required.',
    };
  }
  if (!name || !symbol || !networkRaw || !rawAddress) {
    return {
      ok: false,
      code: 'MISSING_REQUIRED_FIELDS',
      message: 'Name, symbol, network, and wallet address cannot be empty.',
    };
  }

  const cleanNetwork = normalizeNetworkCode(networkRaw);
  let cleanAddress = prev?.walletAddress || rawAddress;
  if (input.walletAddress !== undefined || input.network !== undefined || isCreate) {
    const addrValid = validatePayoutAddressForNetwork(rawAddress, cleanNetwork);
    if (!addrValid.ok) {
      return { ok: false, code: addrValid.code, message: addrValid.message };
    }
    cleanAddress = addrValid.normalizedAddress;
  }

  const minDeposit =
    input.minDeposit !== undefined ? Number(input.minDeposit) : (prev?.minDeposit ?? 10);
  const maxDeposit =
    input.maxDeposit !== undefined ? Number(input.maxDeposit) : (prev?.maxDeposit ?? 100000);
  if (
    !Number.isFinite(minDeposit) ||
    minDeposit <= 0 ||
    !Number.isFinite(maxDeposit) ||
    maxDeposit < minDeposit
  ) {
    return {
      ok: false,
      code: 'INVALID_DEPOSIT_LIMITS',
      message: 'Maximum deposit must be greater than or equal to minimum deposit.',
    };
  }

  const minWithdrawal =
    input.minWithdrawal !== undefined
      ? Number(input.minWithdrawal)
      : (prev?.minWithdrawal ?? runtime.minWithdrawal);
  const maxWithdrawal =
    input.maxWithdrawal !== undefined
      ? Number(input.maxWithdrawal)
      : (prev?.maxWithdrawal ?? runtime.maxWithdrawal);
  if (
    !Number.isFinite(minWithdrawal) ||
    minWithdrawal <= 0 ||
    !Number.isFinite(maxWithdrawal) ||
    maxWithdrawal < minWithdrawal
  ) {
    return {
      ok: false,
      code: 'INVALID_WITHDRAWAL_LIMITS',
      message: 'Maximum withdrawal must be greater than or equal to minimum withdrawal.',
    };
  }

  const feeType: WithdrawalFeeType =
    input.withdrawalFeeType !== undefined
      ? String(input.withdrawalFeeType).trim().toUpperCase() === 'PERCENT'
        ? 'PERCENT'
        : 'FIXED'
      : prev?.withdrawalFeeType || runtime.withdrawalFeeType;
  const feeValue =
    input.withdrawalFeeValue !== undefined
      ? Number(input.withdrawalFeeValue)
      : (prev?.withdrawalFeeValue ?? runtime.withdrawalFeeValue);
  const networkFee =
    input.withdrawalNetworkFee !== undefined
      ? Number(input.withdrawalNetworkFee)
      : (prev?.withdrawalNetworkFee ?? runtime.withdrawalNetworkFee);
  if (
    !Number.isFinite(feeValue) ||
    feeValue < 0 ||
    !Number.isFinite(networkFee) ||
    networkFee < 0
  ) {
    return {
      ok: false,
      code: 'INVALID_WITHDRAWAL_FEE',
      message: 'Withdrawal fees cannot be negative.',
    };
  }
  if (feeType === 'PERCENT' && feeValue > 50) {
    return {
      ok: false,
      code: 'INVALID_WITHDRAWAL_FEE',
      message: 'Percentage withdrawal fee cannot exceed 50%.',
    };
  }

  const nowIso = new Date().toISOString();
  const wallet: PlatformNetworkWalletConfig = {
    ...(prev || {}),
    id: prev?.id || `wallet-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    name,
    symbol,
    network: cleanNetwork,
    walletAddress: cleanAddress,
    paymentInstructions:
      input.paymentInstructions !== undefined
        ? String(input.paymentInstructions).trim()
        : prev?.paymentInstructions ||
          `Send ${symbol} on the ${cleanNetwork} network to this address.`,
    minDeposit,
    maxDeposit,
    minWithdrawal,
    maxWithdrawal,
    withdrawalFeeType: feeType,
    withdrawalFeeValue: feeValue,
    withdrawalNetworkFee: networkFee,
    withdrawalsEnabled:
      input.withdrawalsEnabled !== undefined
        ? Boolean(input.withdrawalsEnabled)
        : prev?.withdrawalsEnabled !== false,
    isActive: input.isActive !== undefined ? Boolean(input.isActive) : prev?.isActive !== false,
    createdAt: prev?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  return { ok: true, wallet };
}

async function verifyPayoutWalletReauth(
  prisma: PrismaClient,
  user: { id: string; passwordHash: string | null },
  params: { password?: string; otp?: string },
): Promise<
  | { ok: true; verifiedVia: 'PASSWORD' | 'EMAIL_OTP' }
  | { ok: false; code: string; message: string; status: number }
> {
  const otpDigits = String(params.otp || '').replace(/\D/g, '');
  if (otpDigits.length === 6) {
    const tokenHash = crypto
      .createHash('sha256')
      .update(`${user.id}:PAYOUT_WALLET_OTP:${otpDigits}`)
      .digest('hex');
    const token = await prisma.authToken.findUnique({ where: { tokenHash } });
    if (!token || token.userId !== user.id || token.usedAt || token.expiresAt < new Date()) {
      return {
        ok: false,
        code: 'INVALID_OR_EXPIRED_OTP',
        message: 'Invalid or expired 6-digit code. Request a new code and try again.',
        status: 400,
      };
    }
    await prisma.authToken.update({ where: { id: token.id }, data: { usedAt: new Date() } });
    return { ok: true, verifiedVia: 'EMAIL_OTP' };
  }

  if (params.password) {
    if (!user.passwordHash || !(await bcrypt.compare(String(params.password), user.passwordHash))) {
      return {
        ok: false,
        code: 'PASSWORD_MISMATCH',
        message: 'Current password is incorrect.',
        status: 401,
      };
    }
    return { ok: true, verifiedVia: 'PASSWORD' };
  }

  return {
    ok: false,
    code: 'REVERIFICATION_REQUIRED',
    message: user.passwordHash
      ? 'Confirm this change with your current password or a 6-digit email code.'
      : 'Confirm this change with the 6-digit code sent to your email.',
    status: 401,
  };
}

export async function upsertUserPayoutWalletRecord(
  prisma: PrismaClient,
  userId: string,
  input: {
    walletId?: string;
    address?: string;
    confirmAddress?: string;
    network?: string;
    asset?: string;
    label?: string;
    isDefault?: boolean;
    password?: string;
    otp?: string;
  },
  runtime: {
    receivingWalletAddress?: string | null;
    usdtContractAddress?: string | null;
    minWithdrawal: number;
    maxWithdrawal: number;
    withdrawalFeeType: WithdrawalFeeType;
    withdrawalFeeValue: number;
    withdrawalNetworkFee: number;
  },
  lockHours = 0,
  meta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null },
): Promise<
  | { ok: true; walletId: string; address: string; network: string }
  | { ok: false; code: string; message: string; status: number }
> {
  const walletsConfig = await getPlatformConfiguredWallets(prisma);
  const supportedNetworks = resolveWithdrawalNetworksFromWallets(walletsConfig, runtime);

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const existingRecord = input.walletId
    ? await prisma.userPayoutWallet.findFirst({ where: { id: input.walletId, userId } })
    : null;
  if (input.walletId && !existingRecord) {
    return {
      ok: false,
      code: 'PAYOUT_WALLET_NOT_FOUND',
      message: 'Payout wallet not found.',
      status: 404,
    };
  }

  const targetNetworkInput = input.network || existingRecord?.network || 'BEP20';
  const matchedNetwork = matchPlatformNetworkForWithdrawal(
    supportedNetworks,
    targetNetworkInput,
    input.asset || existingRecord?.asset,
  );
  if (!matchedNetwork) {
    return {
      ok: false,
      code: 'UNSUPPORTED_NETWORK',
      message: 'Selected blockchain network is not configured by platform administration.',
      status: 400,
    };
  }
  if (!matchedNetwork.isAvailableForWithdrawal) {
    return {
      ok: false,
      code: 'NETWORK_WITHDRAWALS_DISABLED',
      message: `${matchedNetwork.standardLabel} is currently paused for payouts by administration.`,
      status: 400,
    };
  }

  const rawAddress =
    input.address !== undefined
      ? String(input.address).trim()
      : existingRecord?.walletAddress || '';
  const addrValid = validatePayoutAddressForNetwork(rawAddress, matchedNetwork.network);
  if (!addrValid.ok) {
    return { ok: false, code: addrValid.code, message: addrValid.message, status: 400 };
  }
  const newAddress = addrValid.normalizedAddress;

  if (
    input.confirmAddress !== undefined &&
    String(input.confirmAddress).trim().toLowerCase() !== newAddress.toLowerCase()
  ) {
    return {
      ok: false,
      code: 'WALLET_CONFIRMATION_MISMATCH',
      message: 'Wallet addresses do not match.',
      status: 400,
    };
  }

  const blockedAddresses = new Set(
    [
      runtime.receivingWalletAddress,
      runtime.usdtContractAddress,
      ...walletsConfig.map((w) => w.walletAddress),
    ]
      .filter(Boolean)
      .map((a) => String(a).toLowerCase()),
  );
  if (blockedAddresses.has(newAddress.toLowerCase())) {
    return {
      ok: false,
      code: 'INVALID_WALLET_ADDRESS',
      message:
        'Platform treasury or token contract addresses cannot be used as your personal payout wallet.',
      status: 400,
    };
  }

  const normalizedNet = normalizeNetworkCode(matchedNetwork.network);
  const duplicate = await prisma.userPayoutWallet.findFirst({
    where: {
      userId,
      network: normalizedNet,
      walletAddress: newAddress,
      ...(existingRecord ? { id: { not: existingRecord.id } } : {}),
    },
  });
  if (duplicate) {
    return {
      ok: false,
      code: 'WALLET_ALREADY_EXISTS',
      message: `This ${formatNetworkStandardTag(matchedNetwork.symbol, normalizedNet)} payout wallet is already saved on your account.`,
      status: 400,
    };
  }

  const reauth = await verifyPayoutWalletReauth(prisma, user, {
    password: input.password,
    otp: input.otp,
  });
  if (!reauth.ok) {
    return reauth;
  }

  const now = new Date();
  const isChange = Boolean(existingRecord && existingRecord.walletAddress !== newAddress);
  const lockUntil =
    isChange && lockHours > 0 ? new Date(now.getTime() + lockHours * 3_600_000) : null;
  const label = String(
    input.label ||
      existingRecord?.label ||
      formatNetworkStandardTag(matchedNetwork.symbol, normalizedNet),
  )
    .trim()
    .slice(0, 80);

  const saved = await prisma.$transaction(async (tx) => {
    const existingCount = await tx.userPayoutWallet.count({ where: { userId } });
    const shouldBeDefault =
      input.isDefault !== undefined
        ? Boolean(input.isDefault)
        : existingRecord
          ? existingRecord.isDefault
          : existingCount === 0;

    if (shouldBeDefault) {
      await tx.userPayoutWallet.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });
    }

    const row = existingRecord
      ? await tx.userPayoutWallet.update({
          where: { id: existingRecord.id },
          data: {
            label,
            asset: matchedNetwork.symbol,
            network: normalizedNet,
            walletAddress: newAddress,
            isDefault: shouldBeDefault,
            lockUntil,
          },
        })
      : await tx.userPayoutWallet.create({
          data: {
            userId,
            label,
            asset: matchedNetwork.symbol,
            network: normalizedNet,
            walletAddress: newAddress,
            isDefault: shouldBeDefault,
            lockUntil,
          },
        });

    await syncPrimaryPayoutWalletOnUser(tx, userId);

    await tx.auditLog.create({
      data: {
        adminId: null,
        actorRole: user.role,
        action: AuditAction.PAYOUT_WALLET_UPDATED,
        targetType: 'USER',
        targetId: user.publicUid,
        oldValue: existingRecord
          ? {
              walletId: existingRecord.id,
              network: existingRecord.network,
              walletAddress: existingRecord.walletAddress,
            }
          : Prisma.JsonNull,
        newValue: {
          walletId: row.id,
          asset: matchedNetwork.symbol,
          network: normalizedNet,
          walletAddress: newAddress,
          isDefault: row.isDefault,
          verifiedVia: reauth.verifiedVia,
          lockUntil: lockUntil?.toISOString() ?? null,
        },
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        requestId: meta?.requestId ?? null,
      },
    });

    await tx.notification.create({
      data: {
        userId,
        eventType: NotificationEventType.PAYOUT_WALLET_UPDATED,
        title: existingRecord ? 'Payout Wallet Updated' : 'Payout Wallet Added',
        message: `${label} (${newAddress.slice(0, 8)}…${newAddress.slice(-6)}) on ${matchedNetwork.standardLabel} has been ${
          existingRecord ? 'updated' : 'saved'
        }.${lockUntil ? ` Security hold until ${lockUntil.toUTCString()}.` : ''}`,
        metadata: {
          walletId: row.id,
          network: normalizedNet,
          asset: matchedNetwork.symbol,
          verifiedVia: reauth.verifiedVia,
        },
      },
    });

    return row;
  });

  return { ok: true, walletId: saved.id, address: saved.walletAddress, network: normalizedNet };
}

export async function setDefaultUserPayoutWalletRecord(
  prisma: PrismaClient,
  userId: string,
  walletId: string,
): Promise<{ ok: true } | { ok: false; code: string; message: string; status: number }> {
  const existing = await prisma.userPayoutWallet.findFirst({ where: { id: walletId, userId } });
  if (!existing) {
    return {
      ok: false,
      code: 'PAYOUT_WALLET_NOT_FOUND',
      message: 'Payout wallet not found.',
      status: 404,
    };
  }
  await prisma.$transaction(async (tx) => {
    await tx.userPayoutWallet.updateMany({
      where: { userId, isDefault: true },
      data: { isDefault: false },
    });
    await tx.userPayoutWallet.update({ where: { id: existing.id }, data: { isDefault: true } });
    await syncPrimaryPayoutWalletOnUser(tx, userId);
  });
  return { ok: true };
}

export async function deleteUserPayoutWalletRecord(
  prisma: PrismaClient,
  userId: string,
  walletId: string,
): Promise<{ ok: true } | { ok: false; code: string; message: string; status: number }> {
  const existing = await prisma.userPayoutWallet.findFirst({ where: { id: walletId, userId } });
  if (!existing) {
    return {
      ok: false,
      code: 'PAYOUT_WALLET_NOT_FOUND',
      message: 'Payout wallet not found.',
      status: 404,
    };
  }
  await prisma.$transaction(async (tx) => {
    await tx.userPayoutWallet.delete({ where: { id: existing.id } });
    if (existing.isDefault) {
      const nextWallet = await tx.userPayoutWallet.findFirst({
        where: { userId },
        orderBy: [{ createdAt: 'asc' }],
      });
      if (nextWallet) {
        await tx.userPayoutWallet.update({
          where: { id: nextWallet.id },
          data: { isDefault: true },
        });
      }
    }
    await syncPrimaryPayoutWalletOnUser(tx, userId);
  });
  return { ok: true };
}

export async function resolveAndValidateWithdrawalRequest(
  prisma: PrismaClient,
  params: {
    userId: string;
    amount: number;
    network?: string;
    asset?: string;
    platformWalletId?: string;
    payoutWalletId?: string;
    destinationAddress?: string;
    sourceBucket?: string;
    totpCode?: string;
    securityPassword?: string;
    allowUnregisteredDestinationFallback?: boolean;
    runtime: {
      minWithdrawal: number;
      maxWithdrawal: number;
      withdrawalFeeType: WithdrawalFeeType;
      withdrawalFeeValue: number;
      withdrawalNetworkFee: number;
    };
  },
): Promise<
  | {
      ok: true;
      matchedNetwork: ResolvedWithdrawalNetwork;
      storageNetwork: string;
      destinationAddress: string;
      amountDecimal: Prisma.Decimal;
      sourceBucket: WithdrawalSourceBucket;
      feeBreakdown: WithdrawalFeeBreakdown;
    }
  | {
      ok: false;
      code: string;
      message: string;
      status: number;
      details?: Record<string, unknown>;
    }
> {
  const walletsConfig = await getPlatformConfiguredWallets(prisma);
  const supportedNetworks = resolveWithdrawalNetworksFromWallets(walletsConfig, params.runtime);
  const matchedNetwork = matchPlatformNetworkForWithdrawal(
    supportedNetworks,
    params.network,
    params.asset,
    params.platformWalletId,
  );
  if (!matchedNetwork) {
    return {
      ok: false,
      code: 'UNSUPPORTED_NETWORK',
      message: 'Selected cryptocurrency network is not supported for withdrawals.',
      status: 400,
    };
  }
  if (!matchedNetwork.isAvailableForWithdrawal) {
    return {
      ok: false,
      code: 'NETWORK_WITHDRAWALS_DISABLED',
      message: `${matchedNetwork.standardLabel} withdrawals are currently disabled by administration. Please choose an active network.`,
      status: 400,
    };
  }

  const userRecord = await prisma.user.findUniqueOrThrow({
    where: { id: params.userId },
    select: {
      payoutWalletAddress: true,
      payoutWalletNetwork: true,
      payoutWalletLockUntil: true,
      twoFactorEnabled: true,
      twoFactorSecretEnc: true,
      passwordHash: true,
    },
  });

  const savedWallets = await listUserPayoutWalletsNormalized(prisma, params.userId);
  let resolvedWallet = params.payoutWalletId
    ? savedWallets.find((w) => w.id === params.payoutWalletId)
    : undefined;

  if (params.payoutWalletId && !resolvedWallet) {
    return {
      ok: false,
      code: 'PAYOUT_WALLET_NOT_FOUND',
      message: 'Selected payout wallet was not found on your account.',
      status: 404,
    };
  }
  if (
    resolvedWallet &&
    normalizeNetworkCode(resolvedWallet.network) !== normalizeNetworkCode(matchedNetwork.network)
  ) {
    return {
      ok: false,
      code: 'WALLET_NETWORK_MISMATCH',
      message: `Selected wallet (${formatNetworkStandardTag(resolvedWallet.asset, resolvedWallet.network)}) does not match requested network (${matchedNetwork.standardLabel}).`,
      status: 400,
    };
  }

  if (!resolvedWallet) {
    const requestedDest = String(params.destinationAddress || '')
      .trim()
      .toLowerCase();
    const networkMatches = savedWallets.filter(
      (w) => normalizeNetworkCode(w.network) === normalizeNetworkCode(matchedNetwork.network),
    );
    resolvedWallet = requestedDest
      ? networkMatches.find((w) => w.walletAddress.toLowerCase() === requestedDest) ||
        networkMatches[0]
      : networkMatches.find((w) => w.isDefault) || networkMatches[0];
  }

  let rawDest = resolvedWallet?.walletAddress || '';
  let lockUntilDate: Date | null = resolvedWallet?.lockUntil || null;

  if (!rawDest && params.allowUnregisteredDestinationFallback && params.destinationAddress) {
    rawDest = String(params.destinationAddress).trim();
    lockUntilDate = null;
  }

  if (!rawDest) {
    return {
      ok: false,
      code: 'PAYOUT_WALLET_REQUIRED',
      message: `Add a ${matchedNetwork.standardLabel} payout wallet before withdrawing on this network.`,
      status: 400,
    };
  }

  const addrCheck = validatePayoutAddressForNetwork(rawDest, matchedNetwork.network);
  if (!addrCheck.ok) {
    return {
      ok: false,
      code: 'PAYOUT_WALLET_INVALID',
      message: `Saved ${matchedNetwork.standardLabel} wallet address is invalid: ${addrCheck.message}`,
      status: 400,
    };
  }

  if (lockUntilDate && lockUntilDate > new Date()) {
    return {
      ok: false,
      code: 'PAYOUT_WALLET_SECURITY_HOLD',
      message: `This payout wallet is on a temporary security hold until ${lockUntilDate.toUTCString()}.`,
      status: 423,
      details: { lockUntil: lockUntilDate.toISOString() },
    };
  }

  const secCheck = await verifyWithdrawalSecurityChallenge({
    twoFactorEnabled: Boolean(userRecord.twoFactorEnabled),
    twoFactorSecretEnc: userRecord.twoFactorSecretEnc,
    passwordHash: userRecord.passwordHash,
    totpCode: params.totpCode,
    securityPassword: params.securityPassword,
  });
  if (!secCheck.ok) {
    return { ok: false, code: secCheck.code, message: secCheck.message, status: secCheck.status };
  }

  const sourceBucket = normalizeSourceBucket(params.sourceBucket);
  const effectiveMinWithdrawal =
    sourceBucket === 'PROFIT'
      ? await computeEffectiveMinProfitWithdrawal(
          prisma,
          params.userId,
          matchedNetwork.minWithdrawal,
        )
      : matchedNetwork.minWithdrawal;

  const amount = Number(params.amount);
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount < effectiveMinWithdrawal ||
    amount > matchedNetwork.maxWithdrawal
  ) {
    return {
      ok: false,
      code: 'WITHDRAWAL_AMOUNT_OUT_OF_RANGE',
      message: `${
        sourceBucket === 'PROFIT'
          ? 'Earnings withdrawal'
          : sourceBucket === 'PRINCIPAL'
            ? 'Principal withdrawal'
            : 'Withdrawal'
      } amount on ${matchedNetwork.standardLabel} must be between ${effectiveMinWithdrawal} ${matchedNetwork.symbol} and ${matchedNetwork.maxWithdrawal} ${matchedNetwork.symbol}.`,
      status: 400,
    };
  }

  const amountDecimal = new Prisma.Decimal(amount.toFixed(8));
  const feeBreakdown = computeWithdrawalFeeBreakdown(amountDecimal, {
    withdrawalFeeType: matchedNetwork.feeType,
    withdrawalFeeValue: matchedNetwork.feeValue,
    withdrawalNetworkFee: matchedNetwork.networkFee,
  });
  if (feeBreakdown.netAmount.lte(0)) {
    return {
      ok: false,
      code: 'WITHDRAWAL_NET_TOO_LOW',
      message: `Withdrawal amount must exceed transaction fees (${feeBreakdown.feeAmount.toFixed(2)} ${matchedNetwork.symbol}).`,
      status: 400,
    };
  }

  return {
    ok: true,
    matchedNetwork,
    storageNetwork: toStorageNetworkCode(matchedNetwork.network),
    destinationAddress: addrCheck.normalizedAddress,
    amountDecimal,
    sourceBucket,
    feeBreakdown,
  };
}
