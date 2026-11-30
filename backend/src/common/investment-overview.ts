import { InterestCalculationModel, InvestmentStatus, Prisma, PrismaClient } from '@navrix/database';

type PrismaLike = PrismaClient | Prisma.TransactionClient;

export class VaultValidationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 400,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'VaultValidationError';
  }
}

export interface ActiveWalletAssetGroup {
  symbol: string;
  networks: string[];
  wallets: Array<{ id: string; name: string; symbol: string; network: string }>;
}

const DEFAULT_FALLBACK_WALLETS: Array<{
  id: string;
  name: string;
  symbol: string;
  network: string;
  isActive: boolean;
}> = [
  {
    id: 'default-bep20',
    name: 'USDT — BNB Smart Chain (BEP-20)',
    symbol: 'USDT',
    network: 'BEP20',
    isActive: true,
  },
];

export function normalizeNetworkToken(network: string): string {
  const token = String(network || '')
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '');
  if (token === 'BNBSMARTCHAIN' || token === 'BSC' || token === 'BEP20') {
    return 'BEP20';
  }
  if (token === 'TRC20' || token === 'TRON') {
    return 'TRC20';
  }
  if (token === 'ERC20' || token === 'ETHEREUM' || token === 'ETH') {
    return 'ERC20';
  }
  return token;
}

export function parseSupportedNetworksList(raw?: string | string[] | null): string[] {
  const items = Array.isArray(raw)
    ? raw.map((item) => String(item).trim())
    : String(raw || '')
        .split(',')
        .map((item) => item.trim());
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    if (!item) continue;
    const norm = normalizeNetworkToken(item);
    if (!seen.has(norm)) {
      seen.add(norm);
      result.push(norm);
    }
  }
  return result;
}

export function isPlanCompatibleWithAssetNetwork(
  plan: { supportedAssets?: string | null; supportedNetworks?: string | null },
  assetSymbol: string,
  network: string,
): boolean {
  const planAsset = String(plan.supportedAssets || 'USDT')
    .trim()
    .toUpperCase();
  const targetAsset = String(assetSymbol || '')
    .trim()
    .toUpperCase();
  if (planAsset && targetAsset && planAsset !== targetAsset) {
    return false;
  }
  const allowedNetworks = parseSupportedNetworksList(plan.supportedNetworks);
  if (allowedNetworks.length === 0) return true;
  const targetNorm = normalizeNetworkToken(network);
  return allowedNetworks.includes(targetNorm);
}

/**
 * Dynamically inspects active assets and their blockchain networks configured in Wallet Management.
 */
export async function getActiveWalletAssetsSummary(prisma: PrismaLike): Promise<{
  assets: ActiveWalletAssetGroup[];
  defaultAsset: string;
}> {
  let rawWallets: Array<{
    id?: string;
    name?: string;
    symbol?: string;
    network?: string;
    isActive?: boolean;
  }> = DEFAULT_FALLBACK_WALLETS;

  try {
    const row = await prisma.systemSetting.findUnique({
      where: { key: 'PLATFORM_PAYMENT_WALLETS' },
    });
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        rawWallets = parsed;
      }
    }
  } catch {
    // Fall back safely if setting JSON is malformed
  }

  const active = rawWallets.filter((w) => w.isActive !== false && w.symbol && w.network);
  const bySymbol = new Map<string, ActiveWalletAssetGroup>();

  for (const w of active) {
    const symbol = String(w.symbol).trim().toUpperCase();
    const network = String(w.network).trim().toUpperCase();
    if (!symbol || !network) continue;

    if (!bySymbol.has(symbol)) {
      bySymbol.set(symbol, { symbol, networks: [], wallets: [] });
    }
    const group = bySymbol.get(symbol)!;
    if (!group.networks.includes(network)) {
      group.networks.push(network);
    }
    group.wallets.push({
      id: String(w.id || `${symbol}-${network}`),
      name: String(w.name || `${symbol} (${network})`),
      symbol,
      network,
    });
  }

  const assets = Array.from(bySymbol.values()).sort((a, b) => {
    if (a.symbol === 'USDT') return -1;
    if (b.symbol === 'USDT') return 1;
    return a.symbol.localeCompare(b.symbol);
  });

  const defaultAsset = assets.find((a) => a.symbol === 'USDT')?.symbol || assets[0]?.symbol || '';
  return { assets, defaultAsset };
}

/**
 * Validates selected asset and resolves/validates supported blockchain network from Wallet Management.
 */
export async function resolveAndValidatePlanAssetNetwork(
  prisma: PrismaLike,
  opts: {
    supportedAssets?: unknown;
    supportedNetworks?: unknown;
    existingAsset?: string | null;
    existingNetwork?: string | null;
    isUpdate?: boolean;
  },
) {
  const summary = await getActiveWalletAssetsSummary(prisma);
  if (summary.assets.length === 0 && !opts.isUpdate) {
    throw new VaultValidationError(
      'NO_ACTIVE_WALLET_ASSETS',
      'At least one active receiving wallet must be configured in Wallet Management before creating a vault plan.',
      400,
    );
  }

  const requestedAsset = String(opts.supportedAssets ?? opts.existingAsset ?? summary.defaultAsset)
    .trim()
    .toUpperCase();

  if (!requestedAsset) {
    throw new VaultValidationError(
      'INVALID_SUPPORTED_ASSET',
      'Select a valid active asset configured in Wallet Management.',
      400,
    );
  }

  const matchedGroup = summary.assets.find((a) => a.symbol === requestedAsset);
  if (!matchedGroup) {
    // When editing a historical plan whose asset was later paused in Wallet Management, preserve unchanged value
    if (
      opts.isUpdate &&
      opts.existingAsset &&
      requestedAsset === opts.existingAsset.trim().toUpperCase()
    ) {
      return {
        supportedAssets: requestedAsset,
        supportedNetworks: String(opts.supportedNetworks ?? opts.existingNetwork ?? 'BEP20')
          .trim()
          .toUpperCase(),
      };
    }
    throw new VaultValidationError(
      'INVALID_SUPPORTED_ASSET',
      `Asset "${requestedAsset}" is inactive or not configured in Wallet Management.`,
      400,
    );
  }

  const rawNetwork = Array.isArray(opts.supportedNetworks)
    ? opts.supportedNetworks
        .map((s) => String(s).trim())
        .filter(Boolean)
        .join(', ')
    : String(opts.supportedNetworks ?? '')
        .trim()
        .toUpperCase();
  let resolvedNetwork: string;

  if (!rawNetwork) {
    resolvedNetwork = matchedGroup.networks[0];
  } else {
    const requestedTokens = rawNetwork
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const activeNormalized = new Map(
      matchedGroup.networks.map((n) => [normalizeNetworkToken(n), n]),
    );
    const existingTokens = parseSupportedNetworksList(opts.existingNetwork);
    const validResolved: string[] = [];
    for (const token of requestedTokens) {
      const found = activeNormalized.get(normalizeNetworkToken(token));
      if (!found) {
        if (opts.isUpdate && existingTokens.includes(normalizeNetworkToken(token))) {
          if (!validResolved.includes(token)) validResolved.push(token);
        } else {
          throw new VaultValidationError(
            'INVALID_SUPPORTED_NETWORK',
            `Network "${token}" is not active for asset ${requestedAsset} in Wallet Management.`,
            400,
          );
        }
      } else if (!validResolved.includes(found)) {
        validResolved.push(found);
      }
    }
    if (validResolved.length === 0) {
      throw new VaultValidationError(
        'INVALID_SUPPORTED_NETWORK',
        'Select at least one supported blockchain network.',
        400,
      );
    }
    resolvedNetwork = validResolved.join(', ');
  }

  return {
    supportedAssets: matchedGroup.symbol,
    supportedNetworks: resolvedNetwork,
  };
}

async function getMaxExistingVaultSequence(prisma: PrismaLike): Promise<number> {
  const existingPlans = await prisma.investmentPlan.findMany({
    where: { code: { startsWith: 'NAVRIX-VLT-' } },
    select: { code: true },
  });
  let maxNum = 0;
  for (const p of existingPlans) {
    const match = /^NAVRIX-VLT-(\d+)$/i.exec(p.code);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const seq = await prisma.uidSequence.findUnique({ where: { prefix: 'NAVRIX-VLT' } });
  return Math.max(maxNum, seq?.lastValue ?? 0);
}

/**
 * Non-mutating preview of the next sequential `NAVRIX-VLT-XXXX` vault code.
 */
export async function peekNextVaultCode(prisma: PrismaLike): Promise<string> {
  const nextVal = (await getMaxExistingVaultSequence(prisma)) + 1;
  return `NAVRIX-VLT-${String(nextVal).padStart(4, '0')}`;
}

/**
 * Atomically reserves and returns a globally unique `NAVRIX-VLT-XXXX` vault code inside MySQL.
 */
export async function generateNextVaultCode(prisma: PrismaLike): Promise<string> {
  const maxExisting = await getMaxExistingVaultSequence(prisma);
  for (let attempt = 0; attempt < 25; attempt++) {
    const seq = await prisma.uidSequence.upsert({
      where: { prefix: 'NAVRIX-VLT' },
      create: { prefix: 'NAVRIX-VLT', lastValue: maxExisting + 1 },
      update: { lastValue: { increment: 1 } },
    });
    const value = seq.lastValue <= maxExisting ? maxExisting + attempt + 1 : seq.lastValue;
    if (seq.lastValue < value) {
      await prisma.uidSequence.update({
        where: { prefix: 'NAVRIX-VLT' },
        data: { lastValue: value },
      });
    }
    const candidate = `NAVRIX-VLT-${String(value).padStart(4, '0')}`;
    const conflict = await prisma.investmentPlan.findUnique({
      where: { code: candidate },
      select: { id: true },
    });
    if (!conflict) {
      return candidate;
    }
  }
  throw new VaultValidationError(
    'VAULT_CODE_GENERATION_FAILED',
    'Unable to generate unique vault code. Please retry.',
    500,
  );
}

/**
 * Validates and builds clean vault plan mutation data with standardized lock terms.
 */
export function buildSimplifiedPlanFields(
  dto: Record<string, any>,
  assetNetwork: { supportedAssets: string; supportedNetworks: string },
  existing?: {
    name?: string;
    description?: string | null;
    interestModel?: InterestCalculationModel;
    interestRate?: Prisma.Decimal | number | string;
    indicativeMinRate?: Prisma.Decimal | number | string | null;
    indicativeMaxRate?: Prisma.Decimal | number | string | null;
    maxCumulativeYieldRate?: Prisma.Decimal | number | string | null;
    calculationFrequency?: string;
    durationDays?: number;
    minAmount?: Prisma.Decimal | number | string;
    maxAmount?: Prisma.Decimal | number | string;
    yieldCreditPolicy?: string;
    minProfitWithdrawal?: Prisma.Decimal | number | string | null;
    termsText?: string | null;
    isActive?: boolean;
    isPaused?: boolean;
    isArchived?: boolean;
  },
) {
  const name = String(dto.name ?? existing?.name ?? '').trim();
  if (name.length < 2 || name.length > 120) {
    throw new VaultValidationError(
      'VALIDATION_ERROR',
      'Vault name must be between 2 and 120 characters.',
      400,
    );
  }

  const durationRaw = Number(dto.durationDays ?? existing?.durationDays ?? 30);
  if (!Number.isFinite(durationRaw) || durationRaw < 1 || !Number.isInteger(durationRaw)) {
    throw new VaultValidationError(
      'VALIDATION_ERROR',
      'Investment period (days) must be a positive whole number.',
      400,
    );
  }
  const durationDays = durationRaw;

  const minAmountNum = Number(dto.minAmount ?? existing?.minAmount ?? 0);
  const maxAmountNum = Number(dto.maxAmount ?? existing?.maxAmount ?? 0);
  if (
    !Number.isFinite(minAmountNum) ||
    minAmountNum < 0 ||
    (!existing && minAmountNum <= 0) ||
    !Number.isFinite(maxAmountNum) ||
    maxAmountNum < minAmountNum ||
    maxAmountNum <= 0
  ) {
    throw new VaultValidationError(
      'VALIDATION_ERROR',
      'Minimum deposit must be greater than zero and Maximum deposit must be >= Minimum deposit.',
      400,
    );
  }

  const minRateRaw =
    dto.totalReturnRate !== undefined && dto.totalReturnRate !== null && dto.totalReturnRate !== ''
      ? Number(dto.totalReturnRate)
      : dto.indicativeMinRate !== undefined &&
          dto.indicativeMinRate !== null &&
          dto.indicativeMinRate !== ''
        ? Number(dto.indicativeMinRate)
        : existing?.indicativeMinRate !== null && existing?.indicativeMinRate !== undefined
          ? Number(existing.indicativeMinRate)
          : 0;
  const maxRateRaw =
    dto.totalReturnRate !== undefined && dto.totalReturnRate !== null && dto.totalReturnRate !== ''
      ? Number(dto.totalReturnRate)
      : dto.indicativeMaxRate !== undefined &&
          dto.indicativeMaxRate !== null &&
          dto.indicativeMaxRate !== ''
        ? Number(dto.indicativeMaxRate)
        : existing?.indicativeMaxRate !== null && existing?.indicativeMaxRate !== undefined
          ? Number(existing.indicativeMaxRate)
          : minRateRaw;

  const totalReturnRateNum =
    dto.totalReturnRate !== undefined && dto.totalReturnRate !== null && dto.totalReturnRate !== ''
      ? Number(dto.totalReturnRate)
      : Number(
          (existing as { totalReturnRate?: Prisma.Decimal | number | null })?.totalReturnRate ??
            maxRateRaw,
        );

  if (
    !Number.isFinite(minRateRaw) ||
    minRateRaw < 0 ||
    !Number.isFinite(maxRateRaw) ||
    maxRateRaw < minRateRaw ||
    !Number.isFinite(totalReturnRateNum) ||
    totalReturnRateNum < 0
  ) {
    throw new VaultValidationError(
      'VALIDATION_ERROR',
      'Total return percentage must be zero or positive.',
      400,
    );
  }

  const autoYieldEnabled =
    dto.autoYieldEnabled !== undefined
      ? Boolean(dto.autoYieldEnabled)
      : ((existing as { autoYieldEnabled?: boolean })?.autoYieldEnabled ?? true);

  const rawYieldSchedule = String(
    dto.yieldSchedule ?? (existing as { yieldSchedule?: string })?.yieldSchedule ?? 'WEEKDAYS_ONLY',
  )
    .trim()
    .toUpperCase();
  if (rawYieldSchedule !== 'WEEKDAYS_ONLY' && rawYieldSchedule !== 'EVERY_DAY') {
    throw new VaultValidationError(
      'VALIDATION_ERROR',
      'Yield credit schedule must be WEEKDAYS_ONLY or EVERY_DAY.',
      400,
    );
  }
  const yieldSchedule = rawYieldSchedule as 'WEEKDAYS_ONLY' | 'EVERY_DAY';

  const dailyYieldScheduleJson =
    Array.isArray(dto.dailyYieldScheduleJson) && dto.dailyYieldScheduleJson.length > 0
      ? dto.dailyYieldScheduleJson
      : dto.dailyYieldScheduleJson === null
        ? Prisma.JsonNull
        : undefined;

  const minProfitRaw =
    dto.minProfitWithdrawal !== undefined &&
    dto.minProfitWithdrawal !== null &&
    dto.minProfitWithdrawal !== ''
      ? Number(dto.minProfitWithdrawal)
      : existing?.minProfitWithdrawal !== null && existing?.minProfitWithdrawal !== undefined
        ? Number(existing.minProfitWithdrawal)
        : 20;
  if (!Number.isFinite(minProfitRaw) || minProfitRaw < 0) {
    throw new VaultValidationError(
      'VALIDATION_ERROR',
      'Minimum withdrawal amount must be zero or greater.',
      400,
    );
  }

  const interestRateNum =
    totalReturnRateNum > 0
      ? totalReturnRateNum
      : dto.interestRate !== undefined && dto.interestRate !== null && dto.interestRate !== ''
        ? Number(dto.interestRate)
        : minRateRaw;
  if (!Number.isFinite(interestRateNum) || interestRateNum < 0) {
    throw new VaultValidationError('VALIDATION_ERROR', 'Return rate must be non-negative.', 400);
  }

  const maxCumRaw =
    dto.maxCumulativeYieldRate !== undefined &&
    dto.maxCumulativeYieldRate !== null &&
    dto.maxCumulativeYieldRate !== ''
      ? Number(dto.maxCumulativeYieldRate)
      : totalReturnRateNum > 0
        ? totalReturnRateNum
        : existing?.maxCumulativeYieldRate !== null &&
            existing?.maxCumulativeYieldRate !== undefined
          ? Number(existing.maxCumulativeYieldRate)
          : null;

  const isActive =
    dto.isActive !== undefined ? Boolean(dto.isActive) : (existing?.isActive ?? true);
  const isPaused =
    dto.isPaused !== undefined
      ? Boolean(dto.isPaused)
      : isActive
        ? false
        : (existing?.isPaused ?? false);
  const isArchived =
    dto.isArchived !== undefined ? Boolean(dto.isArchived) : (existing?.isArchived ?? false);

  const scheduleNote =
    yieldSchedule === 'WEEKDAYS_ONLY'
      ? 'Yield credits are processed Monday through Friday; no scheduled yields are credited on Saturdays or Sundays.'
      : 'Yield credits are processed daily Monday through Sunday.';
  const generatedDescription = `${durationDays}-day locked ${assetNetwork.supportedAssets} (${assetNetwork.supportedNetworks}) investment plan · ${totalReturnRateNum.toFixed(2)}% scheduled period return (${yieldSchedule === 'WEEKDAYS_ONLY' ? 'Mon–Fri' : 'Daily'}).`;
  const generatedTerms = `Invested ${assetNetwork.supportedAssets} principal remains locked for ${durationDays} calendar days until maturity. Scheduled period return (${totalReturnRateNum.toFixed(2)}%) is distributed via automated variable daily yield allocations and adjustments reconciled on the final eligible day before maturity, subject to disclosed terms and platform funding availability. ${scheduleNote} Yield allocations are not trading profits or guaranteed returns. Min profit withdrawal: ${minProfitRaw.toFixed(2)} ${assetNetwork.supportedAssets}.`;

  return {
    name,
    description:
      typeof dto.description === 'string' && dto.description.trim()
        ? dto.description.trim()
        : existing?.description &&
            dto.durationDays === undefined &&
            dto.totalReturnRate === undefined
          ? existing.description
          : generatedDescription,
    interestModel: (dto.interestModel ||
      existing?.interestModel ||
      InterestCalculationModel.PERCENTAGE) as InterestCalculationModel,
    interestRate: new Prisma.Decimal(interestRateNum.toFixed(4)),
    totalReturnRate: new Prisma.Decimal(totalReturnRateNum.toFixed(4)),
    autoYieldEnabled,
    yieldSchedule,
    ...(dailyYieldScheduleJson !== undefined ? { dailyYieldScheduleJson } : {}),
    indicativeMinRate: new Prisma.Decimal(minRateRaw.toFixed(4)),
    indicativeMaxRate: new Prisma.Decimal(maxRateRaw.toFixed(4)),
    maxCumulativeYieldRate:
      maxCumRaw !== null && Number.isFinite(maxCumRaw)
        ? new Prisma.Decimal(maxCumRaw.toFixed(4))
        : null,
    calculationFrequency: autoYieldEnabled ? 'AUTO_DAILY' : 'PAUSED_DAILY',
    durationDays,
    minAmount: new Prisma.Decimal(minAmountNum.toFixed(8)),
    maxAmount: new Prisma.Decimal(maxAmountNum.toFixed(8)),
    supportedAssets: assetNetwork.supportedAssets,
    supportedNetworks: assetNetwork.supportedNetworks,
    yieldCreditPolicy: autoYieldEnabled ? 'AUTO_DAILY' : 'PAUSED',
    minProfitWithdrawal: new Prisma.Decimal(minProfitRaw.toFixed(8)),
    termsText:
      typeof dto.termsText === 'string' && dto.termsText.trim()
        ? dto.termsText.trim()
        : generatedTerms,
    isActive,
    isPaused,
    isArchived,
  };
}

/**
 * Computes the effective minimum profit withdrawal requirement considering
 * the user's vault plan thresholds alongside the platform global minimum.
 */
export async function computeEffectiveMinProfitWithdrawal(
  prisma: PrismaLike,
  userId: string,
  globalMinWithdrawal: number,
): Promise<number> {
  const invs = await prisma.investment.findMany({
    where: {
      userId,
      status: {
        in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED, InvestmentStatus.COMPLETED],
      },
      interestAmount: { gt: 0 },
    },
    select: {
      termsSnapshot: true,
      plan: { select: { minProfitWithdrawal: true } },
    },
  });
  let effectiveMin = globalMinWithdrawal;
  for (const inv of invs) {
    const snap = (inv.termsSnapshot || {}) as Record<string, unknown>;
    const raw = snap.minProfitWithdrawal ?? inv.plan?.minProfitWithdrawal;
    const val = Number(raw);
    if (Number.isFinite(val) && val > effectiveMin) {
      effectiveMin = val;
    }
  }
  return effectiveMin;
}

export function buildAdminInvestmentWhere(
  pq: { status?: string; q?: string },
  rawQuery: Record<string, unknown> = {},
): Prisma.InvestmentWhereInput {
  const where: Prisma.InvestmentWhereInput = {};

  if (pq.status && Object.values(InvestmentStatus).includes(pq.status as InvestmentStatus)) {
    where.status = pq.status as InvestmentStatus;
  }

  const rawPlanCode = String(rawQuery.planCode || '')
    .trim()
    .toUpperCase();
  if (rawPlanCode && rawPlanCode !== 'ALL') {
    if (rawPlanCode === '__UNASSIGNED__') {
      where.planId = null;
    } else {
      where.plan = { is: { code: rawPlanCode } };
    }
  } else {
    const rawDuration = Number(rawQuery.durationDays);
    if (Number.isFinite(rawDuration) && rawDuration > 0) {
      where.plan = { is: { durationDays: Math.round(rawDuration) } };
    }
  }

  if (pq.q) {
    where.OR = [
      { investmentUid: { contains: pq.q } },
      { user: { is: { email: { contains: pq.q } } } },
      { user: { is: { name: { contains: pq.q } } } },
      { user: { is: { publicUid: { contains: pq.q } } } },
      { plan: { is: { code: { contains: pq.q } } } },
      { plan: { is: { name: { contains: pq.q } } } },
    ];
  }

  const parseDateBound = (val: unknown, endOfDay = false): Date | undefined => {
    const raw = String(val || '').trim();
    if (!raw) return undefined;
    const d = new Date(
      raw.length === 10 ? `${raw}${endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}` : raw,
    );
    return Number.isNaN(d.getTime()) ? undefined : d;
  };

  const sFrom = parseDateBound(rawQuery.startFrom, false);
  const sTo = parseDateBound(rawQuery.startTo, true);
  if (sFrom || sTo) {
    where.startDate = {
      ...(sFrom ? { gte: sFrom } : {}),
      ...(sTo ? { lte: sTo } : {}),
    };
  }

  const mFrom = parseDateBound(rawQuery.maturityFrom, false);
  const mTo = parseDateBound(rawQuery.maturityTo, true);
  if (mFrom || mTo) {
    where.maturityDate = {
      ...(mFrom ? { gte: mFrom } : {}),
      ...(mTo ? { lte: mTo } : {}),
    };
  }

  return where;
}

/**
 * Shared Prisma WHERE builder for admin yield distribution history (`InterestRecord`) queries.
 * Supports optional vault plan scoping via `planCode` in addition to search & date filters.
 */
export function applyInterestRecordPlanFilter(
  where: Prisma.InterestRecordWhereInput,
  rawQuery: Record<string, unknown> = {},
): Prisma.InterestRecordWhereInput {
  const rawPlanCode = String(rawQuery.planCode || '')
    .trim()
    .toUpperCase();
  if (rawPlanCode && rawPlanCode !== 'ALL') {
    if (rawPlanCode === '__UNASSIGNED__') {
      where.investment = { is: { planId: null } };
    } else {
      where.investment = { is: { plan: { is: { code: rawPlanCode } } } };
    }
  }
  return where;
}

/**
 * Aggregates dynamic vault plan tabs with investment counts and overview KPIs
 * for the selected vault plan scope (or ALL) using grouped SQL queries rather than loading all rows.
 */
export async function getAdminYieldPlanOverview(
  prisma: PrismaClient,
  rawQuery: Record<string, unknown> = {},
) {
  const rawPlanCode = String(rawQuery.planCode || 'ALL')
    .trim()
    .toUpperCase();
  const selectedPlanCode = rawPlanCode || 'ALL';

  const [allPlans, grouped] = await Promise.all([
    prisma.investmentPlan.findMany({
      orderBy: [{ durationDays: 'asc' }, { minAmount: 'asc' }, { name: 'asc' }],
    }),
    prisma.investment.groupBy({
      by: ['planId', 'status'],
      _count: { id: true },
      _sum: { principalAmount: true, interestAmount: true },
    }),
  ]);

  type Bucket = {
    totalCount: number;
    activeCount: number;
    maturedCount: number;
    completedCount: number;
    cancelledCount: number;
    totalCapitalDec: Prisma.Decimal;
    activeCapitalDec: Prisma.Decimal;
    yieldDec: Prisma.Decimal;
  };

  const makeEmptyBucket = (): Bucket => ({
    totalCount: 0,
    activeCount: 0,
    maturedCount: 0,
    completedCount: 0,
    cancelledCount: 0,
    totalCapitalDec: new Prisma.Decimal(0),
    activeCapitalDec: new Prisma.Decimal(0),
    yieldDec: new Prisma.Decimal(0),
  });

  const byPlanId = new Map<string, Bucket>();
  const unassignedBucket = makeEmptyBucket();
  let allCount = 0;

  for (const row of grouped) {
    const count = row._count.id;
    allCount += count;
    const principal = new Prisma.Decimal(row._sum.principalAmount || 0);
    const yieldAmt = new Prisma.Decimal(row._sum.interestAmount || 0);

    let bucket: Bucket;
    if (!row.planId) {
      bucket = unassignedBucket;
    } else {
      if (!byPlanId.has(row.planId)) byPlanId.set(row.planId, makeEmptyBucket());
      bucket = byPlanId.get(row.planId)!;
    }

    bucket.totalCount += count;
    bucket.yieldDec = bucket.yieldDec.plus(yieldAmt);

    if (row.status === InvestmentStatus.ACTIVE) {
      bucket.activeCount += count;
      bucket.activeCapitalDec = bucket.activeCapitalDec.plus(principal);
      bucket.totalCapitalDec = bucket.totalCapitalDec.plus(principal);
    } else if (row.status === InvestmentStatus.MATURED) {
      bucket.maturedCount += count;
      bucket.activeCapitalDec = bucket.activeCapitalDec.plus(principal);
      bucket.totalCapitalDec = bucket.totalCapitalDec.plus(principal);
    } else if (row.status === InvestmentStatus.COMPLETED) {
      bucket.completedCount += count;
      bucket.totalCapitalDec = bucket.totalCapitalDec.plus(principal);
    } else if (row.status === InvestmentStatus.CANCELLED) {
      bucket.cancelledCount += count;
    }
  }

  const plans = allPlans
    .map((p) => {
      const b = byPlanId.get(p.id) || makeEmptyBucket();
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        durationDays: p.durationDays,
        interestModel: p.interestModel,
        interestRate: p.interestRate.toString(),
        totalReturnRate: p.totalReturnRate.toString(),
        autoYieldEnabled: p.autoYieldEnabled,
        indicativeMinRate: p.indicativeMinRate?.toString() ?? null,
        indicativeMaxRate: p.indicativeMaxRate?.toString() ?? null,
        maxCumulativeYieldRate: p.maxCumulativeYieldRate?.toString() ?? null,
        minAmount: p.minAmount.toString(),
        maxAmount: p.maxAmount.toString(),
        isActive: p.isActive,
        isPaused: p.isPaused,
        isArchived: p.isArchived,
        totalCount: b.totalCount,
        activeCount: b.activeCount,
        maturedCount: b.maturedCount,
        completedCount: b.completedCount,
        cancelledCount: b.cancelledCount,
        totalInvestedCapital: b.totalCapitalDec.toFixed(2),
        activeInvestedCapital: b.activeCapitalDec.toFixed(2),
        totalYieldCredited: b.yieldDec.toFixed(2),
      };
    })
    .filter((p) => !p.isArchived || p.totalCount > 0);

  const scopeWhere = buildAdminInvestmentWhere({}, { planCode: selectedPlanCode });

  const [distinctInvestors, openPositions] = await Promise.all([
    prisma.investment.findMany({
      where: scopeWhere,
      distinct: ['userId'],
      select: { userId: true },
    }),
    prisma.investment.findMany({
      where: {
        ...scopeWhere,
        status: { in: [InvestmentStatus.ACTIVE, InvestmentStatus.MATURED] },
      },
      select: {
        principalAmount: true,
        interestAmount: true,
        interestRate: true,
        interestModel: true,
        plan: { select: { interestRate: true, indicativeMinRate: true } },
      },
    }),
  ]);

  let overviewBucket = makeEmptyBucket();
  if (selectedPlanCode === 'ALL') {
    for (const p of allPlans) {
      const b = byPlanId.get(p.id);
      if (!b) continue;
      overviewBucket.totalCount += b.totalCount;
      overviewBucket.activeCount += b.activeCount;
      overviewBucket.maturedCount += b.maturedCount;
      overviewBucket.completedCount += b.completedCount;
      overviewBucket.cancelledCount += b.cancelledCount;
      overviewBucket.totalCapitalDec = overviewBucket.totalCapitalDec.plus(b.totalCapitalDec);
      overviewBucket.activeCapitalDec = overviewBucket.activeCapitalDec.plus(b.activeCapitalDec);
      overviewBucket.yieldDec = overviewBucket.yieldDec.plus(b.yieldDec);
    }
    overviewBucket.totalCount += unassignedBucket.totalCount;
    overviewBucket.activeCount += unassignedBucket.activeCount;
    overviewBucket.maturedCount += unassignedBucket.maturedCount;
    overviewBucket.completedCount += unassignedBucket.completedCount;
    overviewBucket.cancelledCount += unassignedBucket.cancelledCount;
    overviewBucket.totalCapitalDec = overviewBucket.totalCapitalDec.plus(
      unassignedBucket.totalCapitalDec,
    );
    overviewBucket.activeCapitalDec = overviewBucket.activeCapitalDec.plus(
      unassignedBucket.activeCapitalDec,
    );
    overviewBucket.yieldDec = overviewBucket.yieldDec.plus(unassignedBucket.yieldDec);
  } else if (selectedPlanCode === '__UNASSIGNED__') {
    overviewBucket = unassignedBucket;
  } else {
    const matched = allPlans.find((p) => p.code.toUpperCase() === selectedPlanCode);
    if (matched) {
      overviewBucket = byPlanId.get(matched.id) || makeEmptyBucket();
    }
  }

  let pendingYieldDec = new Prisma.Decimal(0);
  let hasPendingYieldBaseline = false;

  for (const pos of openPositions) {
    const baseRate = Number(
      Number(pos.interestRate) > 0
        ? pos.interestRate
        : Number(pos.plan?.interestRate || 0) > 0
          ? pos.plan!.interestRate
          : pos.plan?.indicativeMinRate || 0,
    );
    if (!Number.isFinite(baseRate) || baseRate <= 0) continue;
    hasPendingYieldBaseline = true;
    const expectedDec =
      pos.interestModel === InterestCalculationModel.FIXED_AMOUNT
        ? new Prisma.Decimal(baseRate.toFixed(8))
        : pos.principalAmount.mul(new Prisma.Decimal(baseRate.toFixed(8))).div(100);
    const remaining = expectedDec.minus(pos.interestAmount);
    if (remaining.gt(0)) {
      pendingYieldDec = pendingYieldDec.plus(remaining);
    }
  }

  const activePlan =
    selectedPlanCode === 'ALL' || selectedPlanCode === '__UNASSIGNED__'
      ? null
      : plans.find((p) => p.code.toUpperCase() === selectedPlanCode) || null;

  return {
    selectedPlanCode,
    allCount,
    unassignedCount: unassignedBucket.totalCount,
    plans,
    selectedPlan: activePlan,
    overview: {
      totalInvestors: distinctInvestors.length,
      totalInvestments: overviewBucket.totalCount,
      activeInvestments: overviewBucket.activeCount,
      maturedInvestments: overviewBucket.maturedCount,
      completedInvestments: overviewBucket.completedCount,
      cancelledInvestments: overviewBucket.cancelledCount,
      totalInvestedCapital: overviewBucket.totalCapitalDec.toFixed(2),
      activeInvestedCapital: overviewBucket.activeCapitalDec.toFixed(2),
      totalYieldCredited: overviewBucket.yieldDec.toFixed(2),
      totalPendingYield: pendingYieldDec.toFixed(2),
      hasPendingYieldBaseline,
    },
  };
}
