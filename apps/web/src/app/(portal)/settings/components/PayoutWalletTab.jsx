'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, AlertTriangle, Lock, Mail, ShieldCheck, Wallet } from 'lucide-react';
import { Button, CopyButton } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../../../../lib/api';
import styles from '../settings.module.css';

export function PayoutWalletTab({ me, loading }) {
  const queryClient = useQueryClient();

  const [walletAddress, setWalletAddress] = React.useState('');
  const [confirmWalletAddress, setConfirmWalletAddress] = React.useState('');
  const [walletPassword, setWalletPassword] = React.useState('');
  const [walletOtp, setWalletOtp] = React.useState('');
  const [walletOtpSent, setWalletOtpSent] = React.useState(false);
  const [walletOtpBusy, setWalletOtpBusy] = React.useState(false);
  const [walletSubmitting, setWalletSubmitting] = React.useState(false);
  const [walletError, setWalletError] = React.useState(null);
  const [walletSuccess, setWalletSuccess] = React.useState(null);
  const [useOtpVerification, setUseOtpVerification] = React.useState(false);

  const handleSendWalletOtp = async () => {
    setWalletOtpBusy(true);
    setWalletError(null);
    setWalletSuccess(null);
    try {
      const res = await apiRequest('/users/me/payout-wallet/otp', { method: 'POST' });
      setWalletOtpSent(true);
      setUseOtpVerification(true);
      setWalletSuccess(`Verification code dispatched to ${res?.maskedEmail || 'your email'}.`);
    } catch (err) {
      setWalletError(
        err instanceof ClientApiError ? err.message : 'Could not send verification code.',
      );
    } finally {
      setWalletOtpBusy(false);
    }
  };

  const handleSaveWallet = async (e) => {
    e.preventDefault();
    setWalletError(null);
    setWalletSuccess(null);

    const clean = walletAddress.trim();
    const cleanConfirm = confirmWalletAddress.trim();

    if (!clean.startsWith('0x') || clean.length !== 42) {
      setWalletError('Please enter a valid 42-character BEP-20 wallet address (starts with 0x).');
      return;
    }
    if (clean.toLowerCase() !== cleanConfirm.toLowerCase()) {
      setWalletError('Wallet ID and confirmation address do not match.');
      return;
    }

    setWalletSubmitting(true);
    try {
      await apiRequest('/users/me/payout-wallet', {
        method: 'PUT',
        body: JSON.stringify({
          address: clean,
          confirmAddress: cleanConfirm,
          password: !useOtpVerification && me?.hasPassword ? walletPassword : undefined,
          otp: useOtpVerification || !me?.hasPassword ? walletOtp.trim() : undefined,
        }),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['users-me'] }),
        queryClient.invalidateQueries({ queryKey: ['withdrawal-summary'] }),
      ]);
      setWalletAddress('');
      setConfirmWalletAddress('');
      setWalletPassword('');
      setWalletOtp('');
      setWalletOtpSent(false);
      setWalletSuccess('Mandatory withdrawal Wallet ID registered successfully.');
    } catch (err) {
      setWalletError(err instanceof ClientApiError ? err.message : 'Failed to save Wallet ID.');
    } finally {
      setWalletSubmitting(false);
    }
  };

  if (loading) {
    return (
      <section className={styles.card}>
        <div className="space-y-4 animate-pulse">
          <div className="h-6 w-64 rounded bg-white/10" />
          <div className="h-20 rounded-xl bg-white/10" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="h-11 rounded-xl bg-white/10" />
            <div className="h-11 rounded-xl bg-white/10" />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.card}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 border border-amber-400/25 text-amber-400 shrink-0">
            <Wallet className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-100 flex flex-wrap items-center gap-2">
              <span>Mandatory Withdrawal Wallet ID</span>
              {me?.payoutWallet?.address ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  Active (BEP-20)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-0.5 text-[11px] font-bold text-rose-300">
                  <AlertCircle className="h-3 w-3" />
                  Not Registered
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              All outbound USDT withdrawals are automatically routed exclusively to this verified
              BEP-20 wallet.
            </p>
          </div>
        </div>
      </div>

      {me?.payoutWallet?.address ? (
        <div className="mb-5 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-emerald-300 uppercase tracking-wider">
              Registered Destination Wallet
            </span>
            <span className="text-[11px] text-slate-400 font-mono">
              Network: BNB Smart Chain (BEP-20)
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#07080b] rounded-lg p-3 border border-white/[0.08] font-mono">
            <span className="text-sm font-bold text-amber-300 break-all">
              {me.payoutWallet.address}
            </span>
            <CopyButton value={me.payoutWallet.address} label="Copy Wallet ID" />
          </div>
          {me.payoutWallet.lockUntil ? (
            <div className="mt-3 flex items-center gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Security Hold Active: Recent address update places withdrawals on hold until{' '}
                <strong className="font-mono text-white">
                  {new Date(me.payoutWallet.lockUntil).toLocaleString()}
                </strong>
                .
              </span>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mb-5 rounded-xl border border-rose-500/30 bg-rose-950/20 p-4">
          <div className="flex items-start gap-2.5 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            <div>
              <strong className="font-semibold text-rose-300">Withdrawals Locked: </strong>
              You must register a valid BEP-20 USDT Wallet ID before requesting outbound
              withdrawals.
            </div>
          </div>
        </div>
      )}

      {walletError ? (
        <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
          {walletError}
        </div>
      ) : null}

      {walletSuccess ? (
        <div className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300">
          {walletSuccess}
        </div>
      ) : null}

      <form onSubmit={handleSaveWallet} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="wallet-address-input" className={styles.label}>
              {me?.payoutWallet?.address ? 'New BEP-20 Wallet ID' : 'BEP-20 Wallet ID (0x...)'}
            </label>
            <input
              id="wallet-address-input"
              type="text"
              required
              value={walletAddress}
              onChange={(e) => setWalletAddress(e.target.value)}
              placeholder="0x..."
              className={`${styles.input} font-mono`}
            />
          </div>

          <div>
            <label htmlFor="wallet-confirm-input" className={styles.label}>
              Confirm Wallet ID
            </label>
            <input
              id="wallet-confirm-input"
              type="text"
              required
              value={confirmWalletAddress}
              onChange={(e) => setConfirmWalletAddress(e.target.value)}
              placeholder="Re-enter 0x address"
              className={`${styles.input} font-mono`}
            />
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#07080b] p-4 space-y-3">
          <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-amber-400" />
            <span>Security Re-Verification</span>
          </div>

          {me?.hasPassword && !useOtpVerification ? (
            <div>
              <label
                htmlFor="wallet-pwd-input"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                Account Password
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="wallet-pwd-input"
                  type="password"
                  value={walletPassword}
                  onChange={(e) => setWalletPassword(e.target.value)}
                  placeholder="Enter account password"
                  className={styles.input}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSendWalletOtp}
                  disabled={walletOtpBusy}
                  className="shrink-0 text-xs gap-1"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Use Email OTP
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <label
                htmlFor="wallet-otp-input"
                className="mb-1 block text-xs font-medium text-slate-400"
              >
                6-Digit Email Verification Code
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="wallet-otp-input"
                  type="text"
                  maxLength={6}
                  value={walletOtp}
                  onChange={(e) => setWalletOtp(e.target.value)}
                  placeholder="6-digit code"
                  className={`${styles.input} font-mono text-center tracking-widest`}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSendWalletOtp}
                  disabled={walletOtpBusy}
                  className="shrink-0 text-xs gap-1"
                >
                  <Mail className="h-3.5 w-3.5" />
                  {walletOtpSent ? 'Resend Code' : 'Send Code'}
                </Button>
              </div>
              {me?.hasPassword ? (
                <button
                  type="button"
                  onClick={() => setUseOtpVerification(false)}
                  className="mt-1.5 text-[11px] text-amber-400 hover:underline"
                >
                  Use password instead
                </button>
              ) : null}
            </div>
          )}
        </div>

        <Button
          type="submit"
          variant="gold"
          disabled={walletSubmitting}
          isLoading={walletSubmitting}
          className="w-full sm:w-auto"
        >
          {me?.payoutWallet?.address ? 'Update Wallet ID' : 'Save & Register Wallet ID'}
        </Button>
      </form>
    </section>
  );
}
