import '../src/load-env';
import 'reflect-metadata';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BLOCKCHAIN_DEFAULTS } from '@navrix/config';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/prisma.service';
import {
  processExpiredDeletionRequests,
  restorePendingDeletionAccount,
} from '../src/common/account-deletion';

const VALID_1X1_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

describe('NAVRIX Live MySQL End-to-End API & Financial Transaction Suite', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tempUploadDir: string;

  const runHex = crypto.randomBytes(6).toString('hex');
  const aliceEmail = `e2e.alice.${runHex}@navrix.local`;
  const bobEmail = `e2e.bob.${runHex}@navrix.local`;
  const validDepositTxHash = `0x7777777777777777777777777777777777777777777777777777${runHex}`;
  const bobOneStepTxHash = `0x5555555555555555555555555555555555555555555555555555${runHex}`;
  const revertedDepositTxHash = `0xfa11000000000000000000000000000000000000000000000000${runHex}`;
  const outboundWithdrawalTxHash = `0x9999999999999999999999999999999999999999999999999999${runHex}`;
  const e2ePlanCode = `E2E-VAULT-${runHex.toUpperCase()}`;

  let masterToken = '';
  let adminToken = '';
  let aliceToken = '';
  let aliceRefreshToken = '';
  let bobToken = '';

  let approvedDepositUid = '';
  let bobDepositUid = '';
  let bobVaultInvUid = '';
  let rejectedDepositUid = '';
  let activeInvestmentUid = '';
  let rejectedWithdrawalUid = '';
  let completedWithdrawalUid = '';
  const extraCleanupUserIds: string[] = [];
  const extraCleanupAuditIds: string[] = [];

  beforeAll(async () => {
    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'navrix-uploads-'));
    process.env.BLOCKCHAIN_MODE = 'MOCK';
    process.env.GOOGLE_OAUTH_MODE = 'MOCK';
    process.env.PRIVATE_UPLOAD_DIR = tempUploadDir;
    process.env.UPLOAD_STORAGE_DIR = tempUploadDir;
    process.env.RECEIVING_WALLET_ADDRESS = BLOCKCHAIN_DEFAULTS.defaultReceivingAddress;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);
  }, 60_000);

  afterAll(async () => {
    if (prisma) {
      // Ensure circuit breaker is always left enabled
      await prisma.systemSetting
        .updateMany({
          where: { key: 'DEPOSITS_ENABLED' },
          data: { value: 'true' },
        })
        .catch(() => {});

      // Clean up isolated E2E test-run records from live MySQL while preserving real/seeded accounts
      const testUsers = await prisma.user.findMany({
        where: { email: { in: [aliceEmail, bobEmail] } },
        select: { id: true, publicUid: true },
      });
      const userIds = Array.from(new Set([...testUsers.map((u) => u.id), ...extraCleanupUserIds]));

      if (userIds.length > 0) {
        await prisma.accountDeletionRequest.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.adminAccountTermination.deleteMany({
          where: { targetUserId: { in: userIds } },
        });
        await prisma.interestRecord.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.investment.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.blockchainTransaction.deleteMany({
          where: {
            transactionHash: {
              in: [
                validDepositTxHash,
                bobOneStepTxHash,
                revertedDepositTxHash,
                outboundWithdrawalTxHash,
                `0x3333333333333333333333333333333333333333333333333333${runHex}`,
              ],
            },
          },
        });
        await prisma.paymentSubmission.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.deposit.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.withdrawal.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.ledgerEntry.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.wallet.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.authToken.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.complianceProfile.deleteMany({ where: { userId: { in: userIds } } });

        const targetIds = [
          ...testUsers.map((u) => u.publicUid),
          approvedDepositUid,
          bobDepositUid,
          bobVaultInvUid,
          rejectedDepositUid,
          activeInvestmentUid,
          rejectedWithdrawalUid,
          completedWithdrawalUid,
          e2ePlanCode,
          ...extraCleanupAuditIds,
        ].filter(Boolean);

        if (targetIds.length > 0) {
          await prisma.auditLog.deleteMany({
            where: { targetId: { in: targetIds } },
          });
        }

        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }

      await prisma.investmentPlan
        .deleteMany({
          where: {
            OR: [
              { code: e2ePlanCode },
              ...(extraCleanupAuditIds.length > 0 ? [{ code: { in: extraCleanupAuditIds } }] : []),
              { name: { startsWith: 'MultiNet ' } },
            ],
          },
        })
        .catch(() => {});
    }

    if (app) {
      await app.close();
    }
    if (tempUploadDir && fs.existsSync(tempUploadDir)) {
      fs.rmSync(tempUploadDir, { recursive: true, force: true });
    }
  }, 60_000);

  it('1. Registers users in live MySQL with readable USR-XXXXXX IDs, verifies email, logs in via Email & Google OAuth, and enforces refresh-token rotation + replay revocation', async () => {
    const regAlice = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Alice Live MySQL Investor',
        email: aliceEmail,
        phone: '+1 555 010 1001',
        password: 'NavrixUser2026!',
        acceptTerms: true,
        country: 'Singapore',
      })
      .expect(201);

    expect(regAlice.body.success).toBe(true);
    expect(regAlice.body.data.user.uid).toMatch(/^USR-\d{6}$/);
    expect(regAlice.body.data.user.passwordHash).toBeUndefined();
    const verifyToken = regAlice.body.data.verificationTokenPreview;
    expect(typeof verifyToken).toBe('string');

    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: verifyToken })
      .expect(200);

    const loginAlice = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: aliceEmail,
        password: 'NavrixUser2026!',
      })
      .expect(200);

    aliceToken = loginAlice.body.data.accessToken;
    const rawCookies = loginAlice.headers['set-cookie'];
    const setCookies: string[] = Array.isArray(rawCookies)
      ? rawCookies
      : rawCookies
        ? [rawCookies]
        : [];
    const refreshCookie = setCookies.find((c) => c.startsWith('navrix_refresh_token='));
    expect(refreshCookie).toBeDefined();
    aliceRefreshToken = refreshCookie!.split(';')[0]!.split('=')[1]!;

    const rotated = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: aliceRefreshToken })
      .expect(200);
    expect(rotated.body.success).toBe(true);
    aliceToken = rotated.body.data.accessToken;

    const replayed = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: aliceRefreshToken })
      .expect(401);
    expect(replayed.body.success).toBe(false);
    expect(replayed.body.error.code).toBe('REFRESH_TOKEN_REUSE_DETECTED');

    const relogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: aliceEmail,
        password: 'NavrixUser2026!',
      })
      .expect(200);
    aliceToken = relogin.body.data.accessToken;

    const googleBob = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({
        idToken: `mock_google_id_token_${runHex}`,
        email: bobEmail,
        name: 'Bob Google Live MySQL',
      })
      .expect(200);
    expect(googleBob.body.data.user.uid).toMatch(/^USR-\d{6}$/);
    expect(googleBob.body.data.user.emailVerified).toBe(true);
    bobToken = googleBob.body.data.accessToken;
  }, 60_000);

  it('2. Enforces strict backend RBAC against live MySQL roles: blocks USER from admin login and all /admin/* endpoints', async () => {
    const deniedAdminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: aliceEmail,
        password: 'NavrixUser2026!',
        requireAdmin: true,
      })
      .expect(403);
    expect(deniedAdminLogin.body.error.code).toBe('ADMIN_ACCESS_DENIED');

    await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(403);

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'admin@navrix.local',
        password: 'StaffAdmin@123',
        requireAdmin: true,
      })
      .expect(200);
    adminToken = adminLogin.body.data.accessToken;

    await request(app.getHttpServer())
      .get('/api/v1/admin/master/overview')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    const masterLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'masteradmin@navrix.local',
        password: 'MasterAdmin@123',
        requireAdmin: true,
      })
      .expect(200);
    masterToken = masterLogin.body.data.accessToken;
  }, 60_000);

  it('3. Creates BEP-20 USDT deposit in live MySQL with dynamic QR & configured receiving wallet without crediting balance prematurely', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/deposits')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        amount: 250,
        network: 'BNB_SMART_CHAIN',
        planCode: 'NAVRIX-CORE-30D',
      })
      .expect(201);

    const dep = createRes.body.data;
    expect(dep.depositUid).toMatch(/^DEP-\d{8}-\d{6}$/);
    expect(dep.status).toBe('PENDING_PAYMENT');
    expect(dep.receivingAddress).toBe(BLOCKCHAIN_DEFAULTS.defaultReceivingAddress);
    expect(dep.paymentInstructions.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(dep.paymentInstructions.warning).toContain('BNB Smart Chain (BEP-20)');
    approvedDepositUid = dep.depositUid;

    const walletRes = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(Number(walletRes.body.data.totalBalance)).toBe(0);
  }, 60_000);

  it('4. Validates transaction hash, inspects screenshot magic bytes, transitions to 24h UNDER_REVIEW in MySQL, and blocks unauthorized screenshot access', async () => {
    const urlAttempt = await request(app.getHttpServer())
      .post(`/api/v1/deposits/${approvedDepositUid}/submit-payment`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .field('transactionHash', `https://bscscan.com/tx/${validDepositTxHash}`)
      .expect(400);
    expect(urlAttempt.body.error.code).toBe('INVALID_TRANSACTION_HASH');

    const spoofedFile = Buffer.from('MZ-fake-executable-payload-not-an-image');
    const spoofAttempt = await request(app.getHttpServer())
      .post(`/api/v1/deposits/${approvedDepositUid}/submit-payment`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .field('transactionHash', validDepositTxHash)
      .attach('screenshot', spoofedFile, {
        filename: 'receipt.png',
        contentType: 'image/png',
      })
      .expect(400);
    expect(spoofAttempt.body.success).toBe(false);

    const submitRes = await request(app.getHttpServer())
      .post(`/api/v1/deposits/${approvedDepositUid}/submit-payment`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .field('transactionHash', validDepositTxHash)
      .field('notes', 'Sent 250 USDT from Trust Wallet')
      .attach('screenshot', VALID_1X1_PNG, {
        filename: 'payment-proof.png',
        contentType: 'image/png',
      })
      .expect(201);

    expect(submitRes.body.data.status).toBe('UNDER_REVIEW');
    expect(submitRes.body.data.hasScreenshot).toBe(true);
    expect(submitRes.body.data.reviewNotice).toContain('24 hours');
    expect(submitRes.body.data.blockchainVerification.isValid).toBe(true);
    expect(Number(submitRes.body.data.blockchainVerification.actualAmount)).toBe(250);

    await request(app.getHttpServer())
      .get(`/api/v1/deposits/${approvedDepositUid}/screenshot`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(403);

    const adminImg = await request(app.getHttpServer())
      .get(`/api/v1/deposits/${approvedDepositUid}/screenshot`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminImg.headers['content-type']).toContain('image/png');
  }, 60_000);

  it('5. Prevents duplicate transaction hash replay across users in MySQL and blocks approving reverted on-chain transactions', async () => {
    const bobDepRes = await request(app.getHttpServer())
      .post('/api/v1/deposits')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ amount: 250 })
      .expect(201);
    rejectedDepositUid = bobDepRes.body.data.depositUid;

    const dupAttempt = await request(app.getHttpServer())
      .post(`/api/v1/deposits/${rejectedDepositUid}/submit-payment`)
      .set('Authorization', `Bearer ${bobToken}`)
      .field('transactionHash', validDepositTxHash)
      .expect(409);
    expect(dupAttempt.body.error.code).toBe('DUPLICATE_TRANSACTION_HASH');

    const bobSubmit = await request(app.getHttpServer())
      .post(`/api/v1/deposits/${rejectedDepositUid}/submit-payment`)
      .set('Authorization', `Bearer ${bobToken}`)
      .field('transactionHash', revertedDepositTxHash)
      .expect(201);
    expect(bobSubmit.body.data.blockchainVerification.isValid).toBe(false);
    expect(bobSubmit.body.data.blockchainVerification.failureCode).toBe('TX_REVERTED');

    const badApprove = await request(app.getHttpServer())
      .post(`/api/v1/admin/deposits/${rejectedDepositUid}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(422);
    expect(badApprove.body.error.code).toBe('BLOCKCHAIN_VERIFICATION_FAILED');

    const rejectRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/deposits/${rejectedDepositUid}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'On-chain transaction reverted (status 0).' })
      .expect(201);
    expect(rejectRes.body.data.status).toBe('REJECTED');
  }, 60_000);

  it('6. Approves valid deposit with MySQL FOR UPDATE lock: re-verifies chain, posts immutable DEPOSIT ledger credit, activates INV- record, and blocks double-approval', async () => {
    const approveRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/deposits/${approvedDepositUid}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    expect(approveRes.body.data.deposit.status).toBe('APPROVED');
    expect(approveRes.body.data.ledgerEntry.ledgerUid).toMatch(/^LED-\d{8}-\d{6}$/);
    expect(approveRes.body.data.ledgerEntry.transactionType).toBe('DEPOSIT');
    expect(Number(approveRes.body.data.ledgerEntry.balanceBefore)).toBe(0);
    expect(Number(approveRes.body.data.ledgerEntry.balanceAfter)).toBe(250);
    expect(approveRes.body.data.investment.investmentUid).toMatch(/^INV-\d{8}-\d{6}$/);
    activeInvestmentUid = approveRes.body.data.investment.investmentUid;

    const doubleApprove = await request(app.getHttpServer())
      .post(`/api/v1/admin/deposits/${approvedDepositUid}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
    expect(doubleApprove.body.error.code).toBe('DEPOSIT_ALREADY_PROCESSED');

    const ledgerCount = await prisma.ledgerEntry.count({
      where: {
        referenceType: 'DEPOSIT',
        referenceId: approvedDepositUid,
      },
    });
    expect(ledgerCount).toBe(1);

    const walletRes = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(Number(walletRes.body.data.investedBalance)).toBe(250);
    expect(Number(walletRes.body.data.totalBalance)).toBe(250);
  }, 60_000);

  it('7. Credits configurable interest into separate MySQL INTEREST ledger entries and prevents duplicate period credits', async () => {
    const credit1 = await request(app.getHttpServer())
      .post(`/api/v1/admin/investments/${activeInvestmentUid}/interest`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        calculationModel: 'PERCENTAGE',
        rateOrAmount: 5,
        periodKey: '2026-11-CYCLE-1',
        description: 'Monthly 5% vault yield',
      })
      .expect(201);

    expect(Number(credit1.body.data.interestRecord.amount)).toBe(12.5);
    expect(credit1.body.data.ledgerEntry.transactionType).toBe('INTEREST');
    expect(Number(credit1.body.data.ledgerEntry.balanceBefore)).toBe(250);
    expect(Number(credit1.body.data.ledgerEntry.balanceAfter)).toBe(262.5);

    const dupInterest = await request(app.getHttpServer())
      .post(`/api/v1/admin/investments/${activeInvestmentUid}/interest`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        calculationModel: 'PERCENTAGE',
        rateOrAmount: 5,
        periodKey: '2026-11-cycle-1',
      })
      .expect(409);
    expect(dupInterest.body.error.code).toBe('DUPLICATE_INTEREST_PERIOD');

    const credit2 = await request(app.getHttpServer())
      .post(`/api/v1/admin/investments/${activeInvestmentUid}/interest`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        calculationModel: 'FIXED_AMOUNT',
        rateOrAmount: 40,
        periodKey: '2026-11-BONUS',
      })
      .expect(201);
    expect(Number(credit2.body.data.ledgerEntry.balanceAfter)).toBe(302.5);
  }, 60_000);

  it('8. Full Withdrawal Lifecycle in live MySQL: blocks overdraft, locks balance on request, unlocks on rejection, and posts final WITHDRAWAL debit with outbound tx hash on completion', async () => {
    const destWallet = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';

    const overWithdraw = await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        amount: 100,
        destinationAddress: destWallet,
      })
      .expect(400);
    expect(overWithdraw.body.error.code).toBe('INSUFFICIENT_AVAILABLE_BALANCE');

    // 1st withdrawal (25 USDT) -> locks 25 USDT (available: 27.50, locked: 25.00)
    const w1Res = await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        amount: 25,
        destinationAddress: destWallet,
      })
      .expect(201);
    rejectedWithdrawalUid = w1Res.body.data.withdrawalUid;
    expect(rejectedWithdrawalUid).toMatch(/^WDR-\d{8}-\d{6}$/);

    const lockedCheck = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(Number(lockedCheck.body.data.availableBalance)).toBe(27.5);
    expect(Number(lockedCheck.body.data.lockedBalance)).toBe(25);

    // Admin rejects WDR-1 -> atomically unlocks 25 USDT back to availableBalance (52.50)
    await request(app.getHttpServer())
      .post(`/api/v1/admin/withdrawals/${rejectedWithdrawalUid}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Destination wallet verification requested by user.' })
      .expect(201);

    const unlockedCheck = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(Number(unlockedCheck.body.data.availableBalance)).toBe(52.5);
    expect(Number(unlockedCheck.body.data.lockedBalance)).toBe(0);

    // 2nd withdrawal (30 USDT) -> Approve -> Complete with outbound BSC tx hash
    const w2Res = await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        amount: 30,
        destinationAddress: destWallet,
      })
      .expect(201);
    completedWithdrawalUid = w2Res.body.data.withdrawalUid;

    await request(app.getHttpServer())
      .post(`/api/v1/admin/withdrawals/${completedWithdrawalUid}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    // Summary endpoint reflects real-time Approved & Rejected counts before completion
    const summaryBefore = await request(app.getHttpServer())
      .get('/api/v1/admin/withdrawals/summary')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(summaryBefore.body.data.approvedCount).toBeGreaterThanOrEqual(1);
    expect(summaryBefore.body.data.rejectedCount).toBeGreaterThanOrEqual(1);

    // Rejects invalid outbound hashes (wrong sender / wrong amount) before settling funds
    const wrongSenderComplete = await request(app.getHttpServer())
      .post(`/api/v1/admin/withdrawals/${completedWithdrawalUid}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ transactionHash: `0xbadf${'1'.repeat(60)}` })
      .expect(422);
    expect(wrongSenderComplete.body.error.code).toBe('BLOCKCHAIN_VERIFICATION_FAILED');

    const wrongAmountComplete = await request(app.getHttpServer())
      .post(`/api/v1/admin/withdrawals/${completedWithdrawalUid}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ transactionHash: `0xbada${'2'.repeat(60)}` })
      .expect(422);
    expect(wrongAmountComplete.body.error.code).toBe('BLOCKCHAIN_VERIFICATION_FAILED');

    const completeRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/withdrawals/${completedWithdrawalUid}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ transactionHash: outboundWithdrawalTxHash })
      .expect(201);

    expect(completeRes.body.data.withdrawal.status).toBe('COMPLETED');
    expect(completeRes.body.data.ledgerEntry.transactionType).toBe('WITHDRAWAL');
    expect(completeRes.body.data.ledgerEntry.direction).toBe('DEBIT');
    expect(Number(completeRes.body.data.ledgerEntry.balanceBefore)).toBe(302.5);
    expect(Number(completeRes.body.data.ledgerEntry.balanceAfter)).toBe(272.5);

    const summaryAfter = await request(app.getHttpServer())
      .get('/api/v1/admin/withdrawals/summary')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(summaryAfter.body.data.paidCount).toBeGreaterThanOrEqual(1);

    // Finalized COMPLETED withdrawals cannot be rejected
    await request(app.getHttpServer())
      .post(`/api/v1/admin/withdrawals/${completedWithdrawalUid}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Attempt to reject after completion' })
      .expect(409);

    // Final Alice wallet check: available = 22.50, locked = 0.00, invested = 250.00, total = 272.50
    const finalWallet = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(Number(finalWallet.body.data.availableBalance)).toBe(22.5);
    expect(Number(finalWallet.body.data.lockedBalance)).toBe(0);
    expect(Number(finalWallet.body.data.investedBalance)).toBe(250);
    expect(Number(finalWallet.body.data.totalBalance)).toBe(272.5);
  }, 60_000);

  it('9. Verifies Master Admin solvency reconciliation (0.00000000 discrepancy across all MySQL wallets & ledger entries), emergency circuit breakers, and immutable audit trail', async () => {
    const masterOverview = await request(app.getHttpServer())
      .get('/api/v1/admin/master/overview')
      .set('Authorization', `Bearer ${masterToken}`)
      .expect(200);

    const rec = masterOverview.body.data.reconciliation;
    expect(rec.isReconciled).toBe(true);
    expect(rec.discrepancy).toBe('0.00000000');

    await request(app.getHttpServer())
      .post('/api/v1/admin/master/circuit-breaker')
      .set('Authorization', `Bearer ${masterToken}`)
      .send({ key: 'DEPOSITS_ENABLED', enabled: false })
      .expect(201);

    const pausedDep = await request(app.getHttpServer())
      .post('/api/v1/deposits')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ amount: 50 })
      .expect(503);
    expect(pausedDep.body.error.code).toBe('DEPOSITS_TEMPORARILY_PAUSED');

    await request(app.getHttpServer())
      .post('/api/v1/admin/master/circuit-breaker')
      .set('Authorization', `Bearer ${masterToken}`)
      .send({ key: 'DEPOSITS_ENABLED', enabled: true })
      .expect(201);

    const audits = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs?limit=100')
      .set('Authorization', `Bearer ${masterToken}`)
      .expect(200);

    const actions = audits.body.data.items.map((a: { action: string }) => a.action);
    expect(actions).toContain('ADMIN_LOGIN');
    expect(actions).toContain('DEPOSIT_VERIFIED');
    expect(actions).toContain('DEPOSIT_APPROVED');
    expect(actions).toContain('DEPOSIT_REJECTED');
    expect(actions).toContain('INTEREST_CREATED');
    expect(actions).toContain('WITHDRAWAL_REJECTED');
    expect(actions).toContain('WITHDRAWAL_APPROVED');
    expect(actions).toContain('WITHDRAWAL_COMPLETED');
    expect(actions).toContain('EMERGENCY_PAUSE_TOGGLED');
  }, 60_000);

  it('10. Admin Vault Plan CRUD (create, edit, pause/resume) & One-Step WALLET_ONLY Deposit Flow (Scenario E & F)', async () => {
    // Create configurable vault plan
    const createdPlan = await request(app.getHttpServer())
      .post('/api/v1/admin/investment-plans')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: e2ePlanCode,
        name: 'E2E Core Yield Vault (30D)',
        description: 'Isolated test vault plan',
        interestModel: 'PERCENTAGE',
        interestRate: 4,
        indicativeMinRate: 2,
        indicativeMaxRate: 6,
        maxCumulativeYieldRate: 20,
        calculationFrequency: 'ADMIN_MANUAL',
        durationDays: 30,
        minAmount: 50,
        maxAmount: 5000,
        isActive: true,
      })
      .expect(201);
    expect(createdPlan.body.data.code).toBe(e2ePlanCode);

    // Pause then unpause vault
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/investment-plans/${e2ePlanCode}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isPaused: true })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/investment-plans/${e2ePlanCode}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isPaused: false, isActive: true })
      .expect(200);

    // Reject malformed TxHash on one-step deposit
    await request(app.getHttpServer())
      .post('/api/v1/deposits')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        amount: 150,
        planCode: 'WALLET_ONLY',
        transactionHash: '0xbadhash',
      })
      .expect(400);

    // Submit valid one-step WALLET_ONLY deposit
    const oneStep = await request(app.getHttpServer())
      .post('/api/v1/deposits')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        amount: 150,
        planCode: 'WALLET_ONLY',
        transactionHash: bobOneStepTxHash,
        submittedTxTime: new Date().toISOString(),
        notes: 'Single-step E2E deposit',
      })
      .expect(201);

    bobDepositUid = oneStep.body.data.depositUid;
    expect(oneStep.body.data.status).toBe('UNDER_REVIEW');
    expect(oneStep.body.data.transactionHash).toBe(bobOneStepTxHash);

    // Admin approves WALLET_ONLY deposit -> credits Available Principal without locking into vault
    const approved = await request(app.getHttpServer())
      .post(`/api/v1/admin/deposits/${bobDepositUid}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(approved.body.data.investment).toBeNull();

    const walletRes = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    expect(Number(walletRes.body.data.availableBalance)).toBe(150);
    expect(Number(walletRes.body.data.availablePrincipal)).toBe(150);
    expect(Number(walletRes.body.data.availableProfit)).toBe(0);
    expect(Number(walletRes.body.data.investedBalance)).toBe(0);
  }, 60_000);

  it('11. Wallet Vault Capital Locking, Cumulative Yield Cap, Separated Profit Withdrawal & Idempotent Maturity Release (Scenarios A, B, C, D)', async () => {
    // Lock 100 USDT into E2E vault plan (leaves 50 available principal)
    const alloc = await request(app.getHttpServer())
      .post('/api/v1/investments')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ planCode: e2ePlanCode, amount: 100 })
      .expect(201);
    bobVaultInvUid = alloc.body.data.investmentUid;
    expect(alloc.body.data.status).toBe('ACTIVE');

    // Cannot hard-delete a vault plan that has historical investments
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/investment-plans/${e2ePlanCode}?hard=true`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    // Admin credits 2% (+2.00 USDT) yield
    await request(app.getHttpServer())
      .post(`/api/v1/admin/investments/${bobVaultInvUid}/interest`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        calculationModel: 'PERCENTAGE',
        rateOrAmount: 2,
        periodKey: `E2E-YIELD-1-${runHex}`,
        description: 'First manual admin 2% yield',
      })
      .expect(201);

    // Attempting +19% pushes cumulative yield to 21% (> 20% cap) -> blocked
    const capBlocked = await request(app.getHttpServer())
      .post(`/api/v1/admin/investments/${bobVaultInvUid}/interest`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        calculationModel: 'PERCENTAGE',
        rateOrAmount: 19,
        periodKey: `E2E-YIELD-CAP-${runHex}`,
      })
      .expect(422);
    expect(capBlocked.body.error.code).toBe('CUMULATIVE_YIELD_CAP_EXCEEDED');

    // Verify separated profit vs principal balances
    const midWallet = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    expect(Number(midWallet.body.data.availableProfit)).toBe(2);
    expect(Number(midWallet.body.data.availablePrincipal)).toBe(50);
    expect(Number(midWallet.body.data.availableBalance)).toBe(52);
    expect(Number(midWallet.body.data.lockedInvestmentCapital)).toBe(100);

    // Attempting PROFIT withdrawal above availableProfit fails; withdrawal touching locked principal fails
    await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        amount: 25,
        sourceBucket: 'PROFIT',
        destinationAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        amount: 80,
        sourceBucket: 'AUTO',
        destinationAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
      })
      .expect(400);

    // Backdate maturityDate so vault reaches maturity -> automatic maturity settlement completes & releases principal
    await prisma.investment.update({
      where: { investmentUid: bobVaultInvUid },
      data: { maturityDate: new Date(Date.now() - 3600_000) },
    });

    const sweepRes = await request(app.getHttpServer())
      .post('/api/v1/admin/investments/process-maturities')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(sweepRes.body.data.releasedCount).toBeGreaterThanOrEqual(1);

    const maturedInv = await prisma.investment.findUniqueOrThrow({
      where: { investmentUid: bobVaultInvUid },
    });
    expect(maturedInv.status).toBe('COMPLETED');
    expect(maturedInv.principalReleasedAt).not.toBeNull();

    // Calling release-principal afterwards is idempotent (alreadyReleased: true) -> zero double release
    const rel2 = await request(app.getHttpServer())
      .post(`/api/v1/admin/investments/${bobVaultInvUid}/release-principal`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(rel2.body.data.alreadyReleased).toBe(true);

    // Running process-maturities again never double-credits principal
    const sweepAgain = await request(app.getHttpServer())
      .post('/api/v1/admin/investments/process-maturities')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(sweepAgain.body.data.releasedCount).toBe(0);

    const postReleaseWallet = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    expect(Number(postReleaseWallet.body.data.lockedInvestmentCapital)).toBe(0);
    expect(Number(postReleaseWallet.body.data.availableBalance)).toBe(152);
    expect(Number(postReleaseWallet.body.data.availablePrincipal)).toBe(150);
    expect(Number(postReleaseWallet.body.data.availableProfit)).toBe(2);

    // Final solvency check after VAULT_ALLOCATION + INTEREST + PRINCIPAL_RELEASE
    const recRes = await request(app.getHttpServer())
      .get('/api/v1/admin/master/overview')
      .set('Authorization', `Bearer ${masterToken}`)
      .expect(200);
    expect(recRes.body.data.reconciliation.isReconciled).toBe(true);
    expect(recRes.body.data.reconciliation.discrepancy).toBe('0.00000000');
  }, 60_000);

  it('12. Server-side pagination, search filtering, branded PDF exports, RBAC isolation, and JSON base64 screenshot upload', async () => {
    // Test paginated user endpoints (Bob created multiple deposits, investments & ledger rows above)
    const ledgerPage1 = await request(app.getHttpServer())
      .get('/api/v1/wallet/ledger?page=1&limit=2')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    expect(ledgerPage1.body.data.items.length).toBeLessThanOrEqual(2);
    expect(ledgerPage1.body.data.pagination.page).toBe(1);
    expect(ledgerPage1.body.data.pagination.limit).toBe(2);
    expect(ledgerPage1.body.data.pagination.totalRecords).toBeGreaterThanOrEqual(3);
    expect(ledgerPage1.body.data.pagination.hasNextPage).toBe(true);

    const ledgerPage2 = await request(app.getHttpServer())
      .get('/api/v1/wallet/ledger?page=2&limit=2')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    expect(ledgerPage2.body.data.pagination.page).toBe(2);
    expect(ledgerPage2.body.data.pagination.hasPreviousPage).toBe(true);
    const p1Ids = new Set(
      ledgerPage1.body.data.items.map((x: { ledgerUid: string }) => x.ledgerUid),
    );
    for (const row of ledgerPage2.body.data.items) {
      expect(p1Ids.has(row.ledgerUid)).toBe(false);
    }

    // Admin paginated endpoints
    const adminDepPage = await request(app.getHttpServer())
      .get('/api/v1/admin/deposits?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(Array.isArray(adminDepPage.body.data.items)).toBe(true);
    expect(adminDepPage.body.data.pagination.totalRecords).toBeGreaterThanOrEqual(2);

    const adminInterestPage = await request(app.getHttpServer())
      .get('/api/v1/admin/interest-records?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(Array.isArray(adminInterestPage.body.data.items)).toBe(true);
    expect(adminInterestPage.body.data.pagination.totalRecords).toBeGreaterThanOrEqual(1);

    const adminAuditPage = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(Array.isArray(adminAuditPage.body.data.items)).toBe(true);
    expect(adminAuditPage.body.data.pagination.totalRecords).toBeGreaterThanOrEqual(1);

    // Branded PDF exports (user & admin)
    const userPdf = await request(app.getHttpServer())
      .get('/api/v1/wallet/ledger?page=1&limit=10&export=pdf&scope=page')
      .set('Authorization', `Bearer ${bobToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(userPdf.headers['content-type']).toContain('application/pdf');
    expect((userPdf.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const adminPdf = await request(app.getHttpServer())
      .get('/api/v1/admin/deposits?page=1&limit=10&export=pdf&scope=all')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(adminPdf.headers['content-type']).toContain('application/pdf');
    expect((adminPdf.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // RBAC check: regular investor cannot export admin PDF or unauthenticated download
    await request(app.getHttpServer())
      .get('/api/v1/admin/deposits?export=pdf&scope=all')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/wallet/ledger?export=pdf&scope=page')
      .expect(401);

    // JSON base64 screenshot upload compatibility
    const tinyPngBase64 = `data:image/png;base64,${VALID_1X1_PNG.toString('base64')}`;
    const b64TxHash = `0x3333333333333333333333333333333333333333333333333333${runHex}`;
    const b64Dep = await request(app.getHttpServer())
      .post('/api/v1/deposits')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        amount: 100,
        network: 'BNB_SMART_CHAIN',
        planCode: 'WALLET_ONLY',
        transactionHash: b64TxHash,
        screenshotBase64: tinyPngBase64,
      });
    expect(b64Dep.status).toBe(201);
    expect(b64Dep.body.data.status).toBe('UNDER_REVIEW');
    expect(b64Dep.body.data.hasScreenshot).toBe(true);
  }, 60_000);

  it('12b. Portfolio summary range filters, investment transactions detail, and single-investment PDF statement authorization', async () => {
    const summaryRes = await request(app.getHttpServer())
      .get('/api/v1/investments/portfolio-summary?range=30d')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(summaryRes.body.data).toHaveProperty('investedCapital');
    expect(summaryRes.body.data).toHaveProperty('performanceSeries');
    expect(Array.isArray(summaryRes.body.data.performanceSeries)).toBe(true);

    const listRes = await request(app.getHttpServer())
      .get(`/api/v1/investments?paginated=1&q=${encodeURIComponent(activeInvestmentUid)}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(Array.isArray(listRes.body.data.items)).toBe(true);

    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/investments/${activeInvestmentUid}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(detailRes.body.data.investmentUid).toBe(activeInvestmentUid);
    expect(Array.isArray(detailRes.body.data.transactions)).toBe(true);

    // Non-owner cannot download another investor's investment statement PDF
    await request(app.getHttpServer())
      .get(`/api/v1/investments/${activeInvestmentUid}/statement`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(404);

    // Owner receives valid PDF buffer
    const pdfRes = await request(app.getHttpServer())
      .get(`/api/v1/investments/${activeInvestmentUid}/statement`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  }, 30_000);

  it('13. User Deletion Request (24h Window), Login Interception, Recovery Session Lockout, Account Restore & Admin View-Only Restrictions (Scenarios A, B, D, F)', async () => {
    // Scenario A: Live financial summary + password/acknowledgment guards
    const summary = await request(app.getHttpServer())
      .get('/api/v1/account-deletion/summary')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(summary.body.data.recoveryPeriodHours).toBe(24);
    expect(Number(summary.body.data.lockedInvestmentCapital)).toBe(250);

    await request(app.getHttpServer())
      .post('/api/v1/account-deletion/request')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ password: 'WrongPassword!', acknowledged: true })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/account-deletion/request')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ password: 'NavrixUser2026!', acknowledged: false })
      .expect(400);

    const delReq = await request(app.getHttpServer())
      .post('/api/v1/account-deletion/request')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ password: 'NavrixUser2026!', acknowledged: true })
      .expect(201);

    const requestUid = delReq.body.data.requestUid;
    extraCleanupAuditIds.push(requestUid);
    expect(requestUid).toMatch(/^DEL-\d{8}-\d{6}$/);
    expect(delReq.body.data.status).toBe('PENDING_DELETION');

    // Scenario D: Admin views user deletion requests (including PDF) & CANNOT approve/cancel/restore/override
    const adminDelList = await request(app.getHttpServer())
      .get('/api/v1/admin/account-deletions?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      adminDelList.body.data.items.some((r: { requestUid: string }) => r.requestUid === requestUid),
    ).toBe(true);

    const adminDelPdf = await request(app.getHttpServer())
      .get('/api/v1/admin/account-deletions?export=pdf&scope=page')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect((adminDelPdf.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    await request(app.getHttpServer())
      .post(`/api/v1/admin/account-deletions/${requestUid}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    // Scenario F: Admin cannot directly terminate a user already in PENDING_DELETION
    const aliceUser = await prisma.user.findUniqueOrThrow({ where: { email: aliceEmail } });
    const blockTerm = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${aliceUser.publicUid}/terminate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reasonCategory: 'TERMS_AND_CONDITIONS_VIOLATION',
        reasonDescription: 'Attempt to bypass 24h recovery window',
        confirmationText: 'DELETE USER',
        adminPassword: 'StaffAdmin@123',
      })
      .expect(409);
    expect(blockTerm.body.error.code).toBe('USER_ALREADY_PENDING_DELETION');

    // Scenario B: Login during 24h issues restricted RECOVERY_ONLY token & blocks dashboard APIs
    const loginPending = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: aliceEmail, password: 'NavrixUser2026!' })
      .expect(200);
    expect(loginPending.body.data.user.status).toBe('PENDING_DELETION');
    expect(loginPending.body.data.accountDeletion.canRestore).toBe(true);
    const recoveryToken = loginPending.body.data.accessToken;

    await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${recoveryToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/account-deletion/status')
      .set('Authorization', `Bearer ${recoveryToken}`)
      .expect(200);

    // Restore account -> full session & financial data completely preserved
    const restored = await request(app.getHttpServer())
      .post('/api/v1/account-deletion/restore')
      .set('Authorization', `Bearer ${recoveryToken}`)
      .expect(200);
    expect(restored.body.data.restored).toBe(true);
    expect(restored.body.data.user.status).toBe('ACTIVE');
    aliceToken = restored.body.data.accessToken;

    const walletPostRestore = await request(app.getHttpServer())
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(Number(walletPostRestore.body.data.investedBalance)).toBe(250);
  }, 60_000);

  it('14. Expired 24h Deadline (Closure & Awaiting Settlement Safeguard), Admin Direct Termination & Concurrency Race (Scenarios C, E, G)', async () => {
    // Scenario C (Part 1 — Financial Obligations Safeguard): Bob has funded wallet -> expires into AWAITING_SETTLEMENT
    const bobDel = await request(app.getHttpServer())
      .post('/api/v1/account-deletion/request')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ confirmGoogleSession: true, acknowledged: true })
      .expect(201);
    const bobReqUid = bobDel.body.data.requestUid;
    extraCleanupAuditIds.push(bobReqUid);

    await prisma.accountDeletionRequest.update({
      where: { requestUid: bobReqUid },
      data: { recoveryDeadline: new Date(Date.now() - 60_000) },
    });

    await processExpiredDeletionRequests(prisma);
    const bobUserAfter = await prisma.user.findUniqueOrThrow({ where: { email: bobEmail } });
    expect(bobUserAfter.status).toBe('AWAITING_SETTLEMENT');
    const bobWalletAfter = await prisma.wallet.findUniqueOrThrow({
      where: { userId_asset: { userId: bobUserAfter.id, asset: 'USDT' } },
    });
    expect(Number(bobWalletAfter.availableBalance)).toBe(152);

    // Scenario C (Part 2 — Zero Balance Anonymization & Permanent Closure) + Scenario G Race Test
    const charlieEmail = `e2e.charlie.${runHex}@navrix.local`;
    const regCharlie = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Charlie Disposable',
        email: charlieEmail,
        password: 'NavrixUser2026!',
        acceptTerms: true,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: regCharlie.body.data.verificationTokenPreview })
      .expect(200);
    const loginCharlie = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: charlieEmail, password: 'NavrixUser2026!' })
      .expect(200);
    const charlieToken = loginCharlie.body.data.accessToken;
    const charlieDb = await prisma.user.findUniqueOrThrow({ where: { email: charlieEmail } });
    extraCleanupUserIds.push(charlieDb.id);
    extraCleanupAuditIds.push(charlieDb.publicUid);

    const charlieDel = await request(app.getHttpServer())
      .post('/api/v1/account-deletion/request')
      .set('Authorization', `Bearer ${charlieToken}`)
      .send({ password: 'NavrixUser2026!', acknowledged: true })
      .expect(201);
    const charlieReqUid = charlieDel.body.data.requestUid;
    extraCleanupAuditIds.push(charlieReqUid);

    // Backdate deadline and race restore vs scheduler concurrently (Scenario G)
    await prisma.accountDeletionRequest.update({
      where: { requestUid: charlieReqUid },
      data: { recoveryDeadline: new Date(Date.now() - 10_000) },
    });

    await Promise.allSettled([
      restorePendingDeletionAccount(prisma, { userId: charlieDb.id }),
      processExpiredDeletionRequests(prisma),
    ]);

    const charlieFinal = await prisma.user.findUniqueOrThrow({ where: { id: charlieDb.id } });
    expect(charlieFinal.status).toBe('DELETED');
    expect(charlieFinal.anonymizedAt).not.toBeNull();
    expect(charlieFinal.email).not.toBe(charlieEmail);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: charlieFinal.email, password: 'NavrixUser2026!' })
      .expect(403);

    // Scenario E: Admin directly terminates active Alice account (balances preserved -> ADMIN_TERMINATED / AWAITING_SETTLEMENT)
    const aliceUser = await prisma.user.findUniqueOrThrow({ where: { email: aliceEmail } });
    extraCleanupAuditIds.push(aliceUser.publicUid);
    const termRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${aliceUser.publicUid}/terminate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reasonCategory: 'TERMS_AND_CONDITIONS_VIOLATION',
        reasonDescription: 'Repeated unauthorized automated scraping detected in security review.',
        confirmationText: 'DELETE USER',
        adminPassword: 'StaffAdmin@123',
      })
      .expect(201);
    extraCleanupAuditIds.push(termRes.body.data.terminationUid);
    expect(termRes.body.data.resultingStatus).toBe('ADMIN_TERMINATED');
    expect(termRes.body.data.settlementStatus).toBe('AWAITING_SETTLEMENT');

    // Login blocked for ADMIN_TERMINATED account
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: aliceEmail, password: 'NavrixUser2026!' })
      .expect(403);

    // Termination history + PDF export
    const termList = await request(app.getHttpServer())
      .get('/api/v1/admin/terminations?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      termList.body.data.items.some(
        (t: { terminationUid: string }) => t.terminationUid === termRes.body.data.terminationUid,
      ),
    ).toBe(true);

    const termPdf = await request(app.getHttpServer())
      .get('/api/v1/admin/terminations?export=pdf&scope=page')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect((termPdf.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  }, 60_000);

  it('15. Dynamic vault plan overview, plan-scoped filtering & duplicate yield period guard', async () => {
    const overviewAll = await request(app.getHttpServer())
      .get('/api/v1/admin/investments/plan-overview?planCode=ALL')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(Array.isArray(overviewAll.body.data.plans)).toBe(true);
    expect(overviewAll.body.data.plans.length).toBeGreaterThanOrEqual(1);
    expect(typeof overviewAll.body.data.overview.totalInvestors).toBe('number');
    expect(typeof overviewAll.body.data.overview.totalInvestedCapital).toBe('string');

    const firstPlanCode = overviewAll.body.data.plans[0].code;
    const overviewScoped = await request(app.getHttpServer())
      .get(`/api/v1/admin/investments/plan-overview?planCode=${encodeURIComponent(firstPlanCode)}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(overviewScoped.body.data.selectedPlanCode).toBe(firstPlanCode.toUpperCase());

    const scopedInvList = await request(app.getHttpServer())
      .get(
        `/api/v1/admin/investments?paginated=1&page=1&limit=10&planCode=${encodeURIComponent(firstPlanCode)}`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(Array.isArray(scopedInvList.body.data.items)).toBe(true);
    for (const row of scopedInvList.body.data.items) {
      expect(row.plan?.code).toBe(firstPlanCode);
    }

    const scopedInterest = await request(app.getHttpServer())
      .get(
        `/api/v1/admin/interest-records?paginated=1&page=1&limit=10&planCode=${encodeURIComponent(firstPlanCode)}`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(Array.isArray(scopedInterest.body.data.items)).toBe(true);
  });

  it('16. Simplified vault creation auto-generates NAVRIX-VLT-XXXX code, validates wallet assets, and keeps code immutable on edit', async () => {
    const nextCodeRes = await request(app.getHttpServer())
      .get('/api/v1/admin/investment-plans/next-code')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(nextCodeRes.body.data.nextCode).toMatch(/^NAVRIX-VLT-\d{4}$/);

    const assetsRes = await request(app.getHttpServer())
      .get('/api/v1/admin/investment-plans/wallet-assets')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(Array.isArray(assetsRes.body.data.assets)).toBe(true);
    expect(assetsRes.body.data.defaultAsset).toBeTruthy();

    // Unsupported asset rejected
    await request(app.getHttpServer())
      .post('/api/v1/admin/investment-plans')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Invalid Asset Vault',
        durationDays: 30,
        minAmount: 50,
        maxAmount: 5000,
        indicativeMinRate: 2,
        indicativeMaxRate: 5,
        minProfitWithdrawal: 20,
        supportedAssets: 'FAKECOIN',
        isActive: true,
      })
      .expect(400);

    // Simplified creation auto-generates NAVRIX-VLT-XXXX and inherits network
    const createdAuto = await request(app.getHttpServer())
      .post('/api/v1/admin/investment-plans')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Auto Vault ${runHex}`,
        durationDays: 60,
        minAmount: 100,
        maxAmount: 25000,
        indicativeMinRate: 3,
        indicativeMaxRate: 7,
        minProfitWithdrawal: 25,
        supportedAssets: assetsRes.body.data.defaultAsset,
        isActive: true,
      })
      .expect(201);
    const autoCode = createdAuto.body.data.code as string;
    expect(autoCode).toMatch(/^NAVRIX-VLT-\d{4}$/);
    extraCleanupAuditIds.push(autoCode);

    // Editing keeps code immutable even if caller attempts code change
    const updatedAuto = await request(app.getHttpServer())
      .put(`/api/v1/admin/investment-plans/${autoCode}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'TAMPERED-CODE',
        name: `Updated Auto Vault ${runHex}`,
        durationDays: 60,
        minAmount: 100,
        maxAmount: 30000,
        indicativeMinRate: 3,
        indicativeMaxRate: 8,
        minProfitWithdrawal: 25,
        isActive: true,
      })
      .expect(200);
    expect(updatedAuto.body.data.code).toBe(autoCode);
    expect(updatedAuto.body.data.name).toBe(`Updated Auto Vault ${runHex}`);

    // Clean up unused plan via hard delete
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/investment-plans/${autoCode}?hard=true`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  it('17. Revamped Withdrawal Summary, Idempotency Key, Principal Source, CSV Export, PROCESSING -> FAILED Reconciliation', async () => {
    const danaEmail = `e2e.dana.${runHex}@navrix.local`;
    const regDana = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Dana Withdrawal Tester',
        email: danaEmail,
        password: 'NavrixUser2026!',
        acceptTerms: true,
      })
      .expect(201);
    const danaDb = await prisma.user.findUniqueOrThrow({ where: { email: danaEmail } });
    extraCleanupUserIds.push(danaDb.id);
    extraCleanupAuditIds.push(danaDb.publicUid);

    await prisma.user.update({
      where: { id: danaDb.id },
      data: {
        emailVerified: true,
        payoutWalletAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
      },
    });
    await prisma.wallet.upsert({
      where: { userId_asset: { userId: danaDb.id, asset: 'USDT' } },
      update: {
        availableBalance: '250.00000000',
        availableProfit: '100.00000000',
      },
      create: {
        userId: danaDb.id,
        asset: 'USDT',
        availableBalance: '250.00000000',
        availableProfit: '100.00000000',
      },
    });

    const loginDana = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: danaEmail, password: 'NavrixUser2026!' })
      .expect(200);
    const danaToken = loginDana.body.data.accessToken as string;
    void regDana;

    // Verify consolidated summary structure (Earnings=100.00, Principal=150.00)
    const sumRes = await request(app.getHttpServer())
      .get('/api/v1/withdrawals/summary')
      .set('Authorization', `Bearer ${danaToken}`)
      .expect(200);

    expect(sumRes.body.data.withdrawableEarnings).toBe('100.00');
    expect(sumRes.body.data.availablePrincipal).toBe('150.00');
    expect(sumRes.body.data).toHaveProperty('lockedInvestmentCapital');
    expect(sumRes.body.data).toHaveProperty('pendingWithdrawals');
    expect(sumRes.body.data).toHaveProperty('minWithdrawal');
    expect(sumRes.body.data.breakdown).toHaveLength(2);

    // Wrong password challenge returns 401
    await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${danaToken}`)
      .send({
        amount: 50,
        sourceBucket: 'PRINCIPAL',
        securityPassword: 'IncorrectPassword99!',
      })
      .expect(401);

    // Idempotent PRINCIPAL withdrawal (deducts 50 from principal -> availableProfit stays 100.00)
    const idemKey = `e2e-wdr-${runHex}`;
    const wFirst = await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${danaToken}`)
      .set('Idempotency-Key', idemKey)
      .send({
        amount: 50,
        sourceBucket: 'PRINCIPAL',
        securityPassword: 'NavrixUser2026!',
      })
      .expect(201);

    const wDup = await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${danaToken}`)
      .set('Idempotency-Key', idemKey)
      .send({
        amount: 50,
        sourceBucket: 'PRINCIPAL',
        securityPassword: 'NavrixUser2026!',
      })
      .expect(201);

    const wUid = wFirst.body.data.withdrawalUid as string;
    extraCleanupAuditIds.push(wUid);
    expect(wDup.body.data.withdrawalUid).toBe(wUid);
    expect(wFirst.body.data.sourceBucket).toBe('PRINCIPAL');
    expect(Number(wFirst.body.data.profitPortion)).toBe(0);

    const midSummary = await request(app.getHttpServer())
      .get('/api/v1/withdrawals/summary')
      .set('Authorization', `Bearer ${danaToken}`)
      .expect(200);
    expect(midSummary.body.data.withdrawableEarnings).toBe('100.00');
    expect(midSummary.body.data.availablePrincipal).toBe('100.00');
    expect(midSummary.body.data.pendingWithdrawals).toBe('50.00');

    // Detail endpoint includes visual timeline & null explorerUrl before completion
    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/withdrawals/${wUid}`)
      .set('Authorization', `Bearer ${danaToken}`)
      .expect(200);
    expect(Array.isArray(detailRes.body.data.timeline)).toBe(true);
    expect(detailRes.body.data.explorerUrl).toBeNull();

    // CSV export
    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/withdrawals?paginated=1&export=csv&scope=all')
      .set('Authorization', `Bearer ${danaToken}`)
      .expect(200);
    expect(csvRes.text).toContain('Withdrawal ID');
    expect(csvRes.text).toContain(wUid);

    // Admin transitions PENDING_REVIEW -> APPROVED -> PROCESSING -> FAILED (atomic unlock)
    await request(app.getHttpServer())
      .post(`/api/v1/admin/withdrawals/${wUid}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    const procRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/withdrawals/${wUid}/processing`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    expect(procRes.body.data.status).toBe('PROCESSING');

    const failRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/withdrawals/${wUid}/fail`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Simulated BSC RPC timeout before broadcast.' })
      .expect(201);
    expect(failRes.body.data.status).toBe('FAILED');

    const afterFailSum = await request(app.getHttpServer())
      .get('/api/v1/withdrawals/summary')
      .set('Authorization', `Bearer ${danaToken}`)
      .expect(200);
    expect(afterFailSum.body.data.availablePrincipal).toBe('150.00');
    expect(afterFailSum.body.data.pendingWithdrawals).toBe('0.00');

    await prisma.idempotencyRecord.deleteMany({ where: { userId: danaDb.id } });
  }, 60_000);

  it('18. Profile & Security Consolidation: Personal Info Update, Avatar Upload/Serve/Delete, Preferences Persistence, and Secure Password Rotation', async () => {
    const eveEmail = `e2e.eve.${runHex}@navrix.local`;
    const initialPass = 'NavrixUser2026!';
    const nextPass = 'NavrixNewPass2027!';

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Eve Security Tester',
        email: eveEmail,
        password: initialPass,
        acceptTerms: true,
      })
      .expect(201);
    const eveDb = await prisma.user.findUniqueOrThrow({ where: { email: eveEmail } });
    extraCleanupUserIds.push(eveDb.id);
    extraCleanupAuditIds.push(eveDb.publicUid);

    await prisma.user.update({
      where: { id: eveDb.id },
      data: { emailVerified: true },
    });

    // Two logins so we can confirm other active sessions get revoked on password change
    const login1 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: eveEmail, password: initialPass })
      .expect(200);
    const login2 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: eveEmail, password: initialPass })
      .expect(200);
    const eveToken = login1.body.data.accessToken as string;
    const setCookieHeader = login1.headers['set-cookie'];
    void login2;

    // 1. Update personal info (name, phone, country) without compliance validation
    const patchRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${eveToken}`)
      .send({
        name: 'Eve Mercer Updated',
        phone: '+1 415 555 0199',
        country: 'United States',
      })
      .expect(200);
    expect(patchRes.body.data.name).toBe('Eve Mercer Updated');
    expect(patchRes.body.data.country).toBe('United States');

    // 2. Upload valid avatar (base64 PNG) & verify binary fetch + cleanup delete
    await request(app.getHttpServer())
      .post('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${eveToken}`)
      .send({ imageBase64: 'data:text/plain;base64,aGVsbG8=' })
      .expect(400);

    const pngB64 =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const upAvatar = await request(app.getHttpServer())
      .post('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${eveToken}`)
      .send({ imageBase64: pngB64 })
      .expect(201);
    const avatarUrl = upAvatar.body.data.avatarUrl as string;
    expect(avatarUrl).toMatch(/^\/api\/v1\/users\/avatars\/[a-z0-9-]+\.png$/i);

    await request(app.getHttpServer()).get(avatarUrl).expect(200);

    const delAvatar = await request(app.getHttpServer())
      .delete('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${eveToken}`)
      .expect(200);
    expect(delAvatar.body.data.avatarUrl).toBeNull();

    // 3. Persist Account Preferences
    const prefRes = await request(app.getHttpServer())
      .patch('/api/v1/users/me/preferences')
      .set('Authorization', `Bearer ${eveToken}`)
      .send({
        preferredLanguage: 'en-GB',
        timezone: 'Asia/Singapore',
        emailNotificationsEnabled: false,
        investmentNotificationsEnabled: true,
      })
      .expect(200);
    expect(prefRes.body.data.preferredLanguage).toBe('en-GB');
    expect(prefRes.body.data.timezone).toBe('Asia/Singapore');
    expect(prefRes.body.data.emailNotificationsEnabled).toBe(false);

    // 4. Password & Security enforcement
    await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${eveToken}`)
      .send({
        currentPassword: 'WrongPassword99!',
        newPassword: nextPass,
        confirmNewPassword: nextPass,
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${eveToken}`)
      .send({
        currentPassword: initialPass,
        newPassword: initialPass,
        confirmNewPassword: initialPass,
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${eveToken}`)
      .send({
        currentPassword: initialPass,
        newPassword: nextPass,
        confirmNewPassword: 'MismatchPassword99!',
      })
      .expect(400);

    const reqChange = request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${eveToken}`);
    if (setCookieHeader) {
      reqChange.set('Cookie', setCookieHeader);
    }
    const chgOk = await reqChange
      .send({
        currentPassword: initialPass,
        newPassword: nextPass,
        confirmNewPassword: nextPass,
      })
      .expect(200);
    expect(chgOk.body.data.passwordChanged).toBe(true);
    expect(chgOk.body.data.revokedOtherSessions).toBeGreaterThanOrEqual(1);

    // Old password rejected, new password succeeds, audit log created without plaintext password
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: eveEmail, password: initialPass })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: eveEmail, password: nextPass })
      .expect(200);

    const pwdAudit = await prisma.auditLog.findFirst({
      where: { targetId: eveDb.publicUid, action: 'USER_PASSWORD_CHANGED' },
    });
    expect(pwdAudit).not.toBeNull();
    expect(JSON.stringify(pwdAudit?.newValue || {})).not.toContain(nextPass);
  }, 60_000);

  it('19. Admin Automated Yield overview metrics, complete investment schedule view, and strict RBAC enforcement', async () => {
    const frankEmail = `e2e.frank.${runHex}@navrix.local`;
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Frank Yield Tester',
        email: frankEmail,
        password: 'NavrixUser2026!',
        acceptTerms: true,
      })
      .expect(201);
    const frankDb = await prisma.user.findUniqueOrThrow({ where: { email: frankEmail } });
    extraCleanupUserIds.push(frankDb.id);
    extraCleanupAuditIds.push(frankDb.publicUid);
    await prisma.user.update({ where: { id: frankDb.id }, data: { emailVerified: true } });
    await prisma.wallet.updateMany({
      where: { userId: frankDb.id },
      data: { availableBalance: 200 },
    });
    const frankLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: frankEmail, password: 'NavrixUser2026!' })
      .expect(200);
    const frankToken = frankLogin.body.data.accessToken as string;

    const frankAlloc = await request(app.getHttpServer())
      .post('/api/v1/investments')
      .set('Authorization', `Bearer ${frankToken}`)
      .send({ planCode: e2ePlanCode, amount: 100 })
      .expect(201);
    const frankInvUid = frankAlloc.body.data.investmentUid as string;
    extraCleanupAuditIds.push(frankInvUid);

    await request(app.getHttpServer())
      .get('/api/v1/admin/yield/overview')
      .set('Authorization', `Bearer ${frankToken}`)
      .expect(403);

    const ovRes = await request(app.getHttpServer())
      .get('/api/v1/admin/yield/overview')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(ovRes.body.data).toHaveProperty('actionPreview');
    expect(ovRes.body.data).toHaveProperty('executionHealth');
    expect(ovRes.body.data).toHaveProperty('scheduleSummary');

    const schedRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/investments/${frankInvUid}/schedule`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(schedRes.body.data.investmentUid).toBe(frankInvUid);
    expect(schedRes.body.data).toHaveProperty('overview');
    expect(Array.isArray(schedRes.body.data.completeSchedule)).toBe(true);
    expect(schedRes.body.data.overview.totalCalendarDays).toBeGreaterThanOrEqual(1);
    expect(schedRes.body.data.overview.dailyCreditTimeLabel).toBe('12:00 PM IST');

    // User schedule endpoint returns IST payload to owner (Frank -> frankInvUid) and blocks non-owner
    const userSched = await request(app.getHttpServer())
      .get(`/api/v1/investments/${frankInvUid}/schedule`)
      .set('Authorization', `Bearer ${frankToken}`)
      .expect(200);
    expect(userSched.body.data.investmentUid).toBe(frankInvUid);
    expect(userSched.body.data.overview.dailyCreditTimeLabel).toBe('12:00 PM IST');

    await request(app.getHttpServer())
      .get(`/api/v1/investments/${activeInvestmentUid}/schedule`)
      .set('Authorization', `Bearer ${frankToken}`)
      .expect(404);

    // Dry-run historical reconciliation report + RBAC
    await request(app.getHttpServer())
      .post('/api/v1/admin/yield/reconcile-migration')
      .set('Authorization', `Bearer ${frankToken}`)
      .send({ dryRun: true })
      .expect(403);

    const dryMig = await request(app.getHttpServer())
      .post('/api/v1/admin/yield/reconcile-migration')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dryRun: true })
      .expect(200);
    expect(dryMig.body.data.dryRun).toBe(true);
    expect(dryMig.body.data).toHaveProperty('totals');
    expect(Array.isArray(dryMig.body.data.items)).toBe(true);
  }, 30_000);

  it('20. Multi-Network Vault Plans creation/edit, dynamic network validation, and incompatible deposit network rejection', async () => {
    const graceEmail = `e2e.grace.${runHex}@navrix.local`;
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Grace Network Tester',
        email: graceEmail,
        password: 'NavrixUser2026!',
        acceptTerms: true,
      })
      .expect(201);
    const graceDb = await prisma.user.findUniqueOrThrow({ where: { email: graceEmail } });
    extraCleanupUserIds.push(graceDb.id);
    extraCleanupAuditIds.push(graceDb.publicUid);
    await prisma.user.update({ where: { id: graceDb.id }, data: { emailVerified: true } });
    const graceLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: graceEmail, password: 'NavrixUser2026!' })
      .expect(200);
    const graceToken = graceLogin.body.data.accessToken as string;

    const assetsRes = await request(app.getHttpServer())
      .get('/api/v1/admin/investment-plans/wallet-assets')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const defaultAsset = String(assetsRes.body.data.defaultAsset || 'USDT');
    const assetGroups = (assetsRes.body.data.assets || []) as Array<{
      symbol: string;
      networks: string[];
    }>;
    const targetGroup = assetGroups.find((g) => g.symbol === defaultAsset) || assetGroups[0];
    const availableNetworks = targetGroup?.networks || [];
    expect(availableNetworks.length).toBeGreaterThanOrEqual(1);

    const createdMulti = await request(app.getHttpServer())
      .post('/api/v1/admin/investment-plans')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `MultiNet Vault ${runHex}`,
        durationDays: 30,
        minAmount: 50,
        maxAmount: 10000,
        indicativeMinRate: 3,
        indicativeMaxRate: 8,
        minProfitWithdrawal: 20,
        supportedAssets: defaultAsset,
        supportedNetworks: availableNetworks,
        isActive: true,
      })
      .expect(201);
    const multiCode = createdMulti.body.data.code as string;
    extraCleanupAuditIds.push(multiCode);

    // Updating with single network restricts deposits on other configured networks
    const restrictedNet = availableNetworks[0];
    const updSingle = await request(app.getHttpServer())
      .put(`/api/v1/admin/investment-plans/${multiCode}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `MultiNet Restricted ${runHex}`,
        durationDays: 30,
        minAmount: 50,
        maxAmount: 10000,
        indicativeMinRate: 3,
        indicativeMaxRate: 8,
        minProfitWithdrawal: 20,
        supportedAssets: defaultAsset,
        supportedNetworks: [restrictedNet],
        isActive: true,
      })
      .expect(200);
    expect(updSingle.body.data.supportedNetworks).toBeTruthy();

    // If a second active network exists, verify POST /deposits rejects mismatch
    if (availableNetworks.length >= 2) {
      const otherNet = availableNetworks[1];
      await request(app.getHttpServer())
        .post('/api/v1/deposits')
        .set('Authorization', `Bearer ${graceToken}`)
        .send({
          planCode: multiCode,
          asset: defaultAsset,
          network: otherNet,
          amount: 100,
        })
        .expect(400);
    }

    await request(app.getHttpServer())
      .delete(`/api/v1/admin/investment-plans/${multiCode}?hard=true`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  }, 30_000);
});
