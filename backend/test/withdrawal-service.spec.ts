import * as bcrypt from 'bcryptjs';
import { createBlockchainSuite } from '@navrix/blockchain';
import { Prisma } from '@navrix/database';
import { BlockchainMode, BlockchainNetwork } from '@navrix/types';
import { describe, expect, it } from 'vitest';
import {
  buildWithdrawalsCsv,
  buildWithdrawalTimeline,
  checkWithdrawalRateLimit,
  clearWithdrawalRateLimitForTests,
  computeWithdrawalFeeBreakdown,
  generateTotpToken,
  matchPlatformNetworkForWithdrawal,
  resolveWithdrawalNetworksFromWallets,
  resolveWithdrawalSourceDeduction,
  validatePayoutAddressForNetwork,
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

  it('verifies outbound BEP-20 withdrawal transactions via verifyWithdrawalTransaction and rejects invalid hashes', async () => {
    const senderWallet = '0x1111111111111111111111111111111111111111';
    const destWallet = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
    const usdtContract = '0x55d398326f99059fF775485246999027B3197955';

    const suite = createBlockchainSuite({
      mode: BlockchainMode.MOCK,
      chainId: 56,
      usdtContractAddress: usdtContract,
      receivingWalletAddress: senderWallet,
      requiredConfirmations: 3,
    });

    const common = {
      expectedReceivingAddress: destWallet,
      expectedSenderAddress: senderWallet,
      expectedTokenContract: usdtContract,
      expectedNetwork: BlockchainNetwork.BNB_SMART_CHAIN,
      expectedAmount: '30.00000000',
      requiredConfirmations: 3,
    };

    const valid = await suite.verificationService.verifyWithdrawalTransaction({
      ...common,
      transactionHash: `0x1234${'a'.repeat(60)}`,
    });
    expect(valid.isValid).toBe(true);
    expect(valid.txSucceeded).toBe(true);

    const wrongSender = await suite.verificationService.verifyWithdrawalTransaction({
      ...common,
      transactionHash: `0xbadf${'a'.repeat(60)}`,
    });
    expect(wrongSender.isValid).toBe(false);
    expect(wrongSender.failureCode).toBe('WRONG_SENDER');

    const wrongRecipient = await suite.verificationService.verifyWithdrawalTransaction({
      ...common,
      transactionHash: `0xbad0${'a'.repeat(60)}`,
    });
    expect(wrongRecipient.isValid).toBe(false);
    expect(wrongRecipient.failureCode).toBe('WRONG_RECIPIENT');

    const wrongAmount = await suite.verificationService.verifyWithdrawalTransaction({
      ...common,
      transactionHash: `0xbada${'a'.repeat(60)}`,
    });
    expect(wrongAmount.isValid).toBe(false);
    expect(wrongAmount.failureCode).toBe('WRONG_AMOUNT');

    const reverted = await suite.verificationService.verifyWithdrawalTransaction({
      ...common,
      transactionHash: `0xfa11${'a'.repeat(60)}`,
    });
    expect(reverted.isValid).toBe(false);
    expect(reverted.failureCode).toBe('TX_REVERTED');

    const dup = await suite.verificationService.verifyWithdrawalTransaction({
      ...common,
      transactionHash: `0x1234${'b'.repeat(60)}`,
      isAlreadyUsed: async () => true,
    });
    expect(dup.isValid).toBe(false);
    expect(dup.failureCode).toBe('DUPLICATE_TRANSACTION');
  });

  it('validates multi-network payout wallet addresses strictly by blockchain standard', () => {
    expect(
      validatePayoutAddressForNetwork('0x71C7656EC7ab88b098defB751B7401B5f6d8976F', 'BEP20').ok,
    ).toBe(true);
    expect(
      validatePayoutAddressForNetwork('0x0000000000000000000000000000000000000000', 'ERC20').ok,
    ).toBe(false);

    // Valid TRON TRC-20 (34-char starting with T)
    expect(validatePayoutAddressForNetwork('T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb', 'TRC20').ok).toBe(
      true,
    );
    // Reject EVM 0x address when TRC-20 is selected
    expect(
      validatePayoutAddressForNetwork('0x71C7656EC7ab88b098defB751B7401B5f6d8976F', 'TRC20').ok,
    ).toBe(false);

    // Bitcoin SegWit & Legacy
    expect(
      validatePayoutAddressForNetwork('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'BTC').ok,
    ).toBe(true);
    expect(validatePayoutAddressForNetwork('0x1234', 'BTC').ok).toBe(false);

    // Solana Base58
    expect(
      validatePayoutAddressForNetwork('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', 'SOL').ok,
    ).toBe(true);
  });

  it('resolves dynamic Master Admin limits, fees, and availability per network', () => {
    const resolved = resolveWithdrawalNetworksFromWallets(
      [
        {
          id: 'w-bep',
          name: 'USDT BEP20',
          symbol: 'USDT',
          network: 'BEP20',
          walletAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
          paymentInstructions: 'BSC',
          minDeposit: 10,
          maxDeposit: 100000,
          minWithdrawal: 10,
          maxWithdrawal: 10000,
          withdrawalFeeType: 'FIXED',
          withdrawalFeeValue: 1,
          withdrawalNetworkFee: 0.5,
          withdrawalsEnabled: true,
          isActive: true,
        },
        {
          id: 'w-trc',
          name: 'USDT TRC20',
          symbol: 'USDT',
          network: 'TRC20',
          walletAddress: 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb',
          paymentInstructions: 'TRON',
          minDeposit: 10,
          maxDeposit: 100000,
          minWithdrawal: 20,
          maxWithdrawal: 5000,
          withdrawalFeeType: 'PERCENT',
          withdrawalFeeValue: 1.5,
          withdrawalNetworkFee: 1,
          withdrawalsEnabled: false,
          isActive: true,
        },
      ],
      {
        minWithdrawal: 25,
        maxWithdrawal: 50000,
        withdrawalsEnabled: true,
        maintenanceMode: false,
        withdrawalFeeType: 'FIXED',
        withdrawalFeeValue: 0,
        withdrawalNetworkFee: 0,
      },
    );

    expect(resolved).toHaveLength(2);
    const bep = matchPlatformNetworkForWithdrawal(resolved, 'BNB_SMART_CHAIN', 'USDT');
    const trc = matchPlatformNetworkForWithdrawal(resolved, 'TRC-20', 'USDT');
    expect(bep?.minWithdrawal).toBe(10);
    expect(bep?.maxWithdrawal).toBe(10000);
    expect(bep?.feeValue).toBe(1);
    expect(bep?.networkFee).toBe(0.5);
    expect(bep?.isAvailableForWithdrawal).toBe(true);

    expect(trc?.minWithdrawal).toBe(20);
    expect(trc?.feeType).toBe('PERCENT');
    expect(trc?.isAvailableForWithdrawal).toBe(false);
  });

  it('generates network-specific explorer links in withdrawal timelines', () => {
    const trcTimeline = buildWithdrawalTimeline({
      status: 'COMPLETED',
      network: 'TRC20',
      createdAt: '2026-11-20T10:00:00Z',
      reviewedAt: '2026-11-20T11:00:00Z',
      completedAt: '2026-11-20T12:00:00Z',
      transactionHash: 'a'.repeat(64),
    });
    expect(trcTimeline.explorerUrl).toContain('tronscan.org/#/transaction/');

    const ethTimeline = buildWithdrawalTimeline({
      status: 'COMPLETED',
      network: 'ERC20',
      createdAt: '2026-11-20T10:00:00Z',
      reviewedAt: '2026-11-20T11:00:00Z',
      completedAt: '2026-11-20T12:00:00Z',
      transactionHash: `0x${'b'.repeat(64)}`,
    });
    expect(ethTimeline.explorerUrl).toContain('etherscan.io/tx/');
  });
});
