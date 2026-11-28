import * as bcrypt from 'bcryptjs';
import { Prisma } from '@navrix/database';
import { describe, expect, it } from 'vitest';
import {
  buildWithdrawalsCsv,
  buildWithdrawalTimeline,
  checkWithdrawalRateLimit,
  clearWithdrawalRateLimitForTests,
  computeWithdrawalFeeBreakdown,
  generateTotpToken,
  resolveWithdrawalSourceDeduction,
  verifyWithdrawalSecurityChallenge,
} from '../src/common/withdrawal-service';

describe('NAVRIX Withdrawal Service & Security Logic', () => {
  it('computes fixed, percentage, and zero transaction fees accurately with Decimal precision', () => {
    const fixed = computeWithdrawalFeeBreakdown(new Prisma.Decimal('250.00'), {
      withdrawalFeeType: 'FIXED',
      withdrawalFeeValue: 1.5,
      withdrawalNetworkFee: 0.5,
    });
    expect(fixed.platformFee.toFixed(2)).toBe('1.50');
    expect(fixed.networkFee.toFixed(2)).toBe('0.50');
    expect(fixed.feeAmount.toFixed(2)).toBe('2.00');
    expect(fixed.netAmount.toFixed(2)).toBe('248.00');

    const pct = computeWithdrawalFeeBreakdown(new Prisma.Decimal('1000.00'), {
      withdrawalFeeType: 'PERCENT',
      withdrawalFeeValue: 1.25,
      withdrawalNetworkFee: 0.75,
    });
    expect(pct.platformFee.toFixed(2)).toBe('12.50');
    expect(pct.networkFee.toFixed(2)).toBe('0.75');
    expect(pct.feeAmount.toFixed(2)).toBe('13.25');
    expect(pct.netAmount.toFixed(2)).toBe('986.75');

    const free = computeWithdrawalFeeBreakdown(new Prisma.Decimal('100.00'), {
      withdrawalFeeType: 'FIXED',
      withdrawalFeeValue: 0,
      withdrawalNetworkFee: 0,
    });
    expect(free.feeAmount.toFixed(2)).toBe('0.00');
    expect(free.netAmount.toFixed(2)).toBe('100.00');
  });

  it('separates PROFIT, PRINCIPAL, and AUTO deductions without touching locked capital', () => {
    const availableBalance = new Prisma.Decimal('820.00');
    const availableProfit = new Prisma.Decimal('320.00');

    // Earnings only
    const profitOk = resolveWithdrawalSourceDeduction({
      sourceBucket: 'PROFIT',
      amount: new Prisma.Decimal('200.00'),
      availableBalance,
      availableProfit,
    });
    expect(profitOk.ok).toBe(true);
    if (profitOk.ok) {
      expect(profitOk.profitPortion.toFixed(2)).toBe('200.00');
      expect(profitOk.principalPortion.toFixed(2)).toBe('0.00');
      expect(profitOk.availablePrincipal.toFixed(2)).toBe('500.00');
    }

    // Principal only: must NOT consume availableProfit even when total available is high
    const principalOk = resolveWithdrawalSourceDeduction({
      sourceBucket: 'PRINCIPAL',
      amount: new Prisma.Decimal('400.00'),
      availableBalance,
      availableProfit,
    });
    expect(principalOk.ok).toBe(true);
    if (principalOk.ok) {
      expect(principalOk.profitPortion.toFixed(2)).toBe('0.00');
      expect(principalOk.principalPortion.toFixed(2)).toBe('400.00');
    }

    // Principal overdraft when requesting more than 500 unlocked principal
    const principalFail = resolveWithdrawalSourceDeduction({
      sourceBucket: 'PRINCIPAL',
      amount: new Prisma.Decimal('600.00'),
      availableBalance,
      availableProfit,
    });
    expect(principalFail.ok).toBe(false);
    if (!principalFail.ok) {
      expect(principalFail.code).toBe('INSUFFICIENT_AVAILABLE_PRINCIPAL');
    }

    // Combined AUTO deducts earnings first (320), remainder from principal (180)
    const autoOk = resolveWithdrawalSourceDeduction({
      sourceBucket: 'AUTO',
      amount: new Prisma.Decimal('500.00'),
      availableBalance,
      availableProfit,
    });
    expect(autoOk.ok).toBe(true);
    if (autoOk.ok) {
      expect(autoOk.profitPortion.toFixed(2)).toBe('320.00');
      expect(autoOk.principalPortion.toFixed(2)).toBe('180.00');
    }
  });

  it('verifies 6-digit TOTP codes and password challenges accurately', async () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const validCode = generateTotpToken(secret);
    expect(validCode).toMatch(/^\d{6}$/);

    const okTotp = await verifyWithdrawalSecurityChallenge({
      twoFactorEnabled: true,
      twoFactorSecretEnc: secret,
      passwordHash: null,
      totpCode: validCode,
    });
    expect(okTotp.ok).toBe(true);

    const badTotp = await verifyWithdrawalSecurityChallenge({
      twoFactorEnabled: true,
      twoFactorSecretEnc: secret,
      passwordHash: null,
      totpCode: '000000',
    });
    expect(badTotp.ok).toBe(false);
    if (!badTotp.ok) {
      expect(badTotp.code).toBe('INVALID_2FA_CODE');
    }

    const hash = await bcrypt.hash('NavrixSecure2026!', 6);
    const okPass = await verifyWithdrawalSecurityChallenge({
      twoFactorEnabled: false,
      twoFactorSecretEnc: null,
      passwordHash: hash,
      securityPassword: 'NavrixSecure2026!',
    });
    expect(okPass.ok).toBe(true);

    const badPass = await verifyWithdrawalSecurityChallenge({
      twoFactorEnabled: false,
      twoFactorSecretEnc: null,
      passwordHash: hash,
      securityPassword: 'WrongPassword!',
    });
    expect(badPass.ok).toBe(false);
    if (!badPass.ok) {
      expect(badPass.code).toBe('INVALID_SECURITY_PASSWORD');
    }
  });

  it('enforces per-user sliding rate limit on withdrawal requests', () => {
    const uid = 'rate-limit-test-user';
    clearWithdrawalRateLimitForTests(uid);
    for (let i = 0; i < 10; i++) {
      expect(checkWithdrawalRateLimit(uid).allowed).toBe(true);
    }
    const blocked = checkWithdrawalRateLimit(uid);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    clearWithdrawalRateLimitForTests(uid);
  });

  it('builds safe CSV export and clean timeline + explorer URL only on verified COMPLETED payouts', () => {
    const csv = buildWithdrawalsCsv([
      {
        withdrawalUid: 'WDR-20261128-000001',
        createdAt: new Date('2026-11-28T05:00:00.000Z'),
        sourceBucket: 'PROFIT',
        network: 'BNB_SMART_CHAIN',
        amount: '150.00',
        feeAmount: '1.50',
        networkFee: '0.50',
        netAmount: '148.50',
        destinationAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
        status: 'COMPLETED',
        reviewedAt: new Date('2026-11-28T05:10:00.000Z'),
        completedAt: new Date('2026-11-28T05:20:00.000Z'),
        transactionHash: `0x${'a'.repeat(64)}`,
        rejectionReason: '=cmd|test',
      },
    ]);
    expect(csv).toContain('Withdrawal ID,Requested Date (UTC),Withdrawal Source');
    expect(csv).toContain('WDR-20261128-000001');
    expect(csv).toContain("'=cmd|test");

    const pendingTimeline = buildWithdrawalTimeline({
      status: 'PENDING_REVIEW',
      createdAt: '2026-11-28T05:00:00.000Z',
    });
    expect(pendingTimeline.explorerUrl).toBeNull();
    expect(pendingTimeline.steps[0]?.state).toBe('completed');
    expect(pendingTimeline.steps[1]?.state).toBe('current');

    const txHash = `0x${'b'.repeat(64)}`;
    const completedTimeline = buildWithdrawalTimeline({
      status: 'COMPLETED',
      createdAt: '2026-11-28T05:00:00.000Z',
      reviewedAt: '2026-11-28T05:10:00.000Z',
      completedAt: '2026-11-28T05:20:00.000Z',
      transactionHash: txHash,
    });
    expect(completedTimeline.explorerUrl).toBe(`https://bscscan.com/tx/${txHash}`);
    expect(completedTimeline.steps.every((s) => s.state === 'completed')).toBe(true);
  });
});
