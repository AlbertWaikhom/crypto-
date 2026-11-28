'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertCircle, AlertTriangle, Info, Trash2, X } from 'lucide-react';
import { Button, formatUsdt } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../../../lib/api';
import { useUiStore } from '../../../store/ui-store';
import { SETTINGS_TABS, SettingsTabsHeader } from './components/SettingsTabsHeader';
import { PersonalInfoCard } from './components/PersonalInfoCard';
import { AccountPreferencesCard } from './components/AccountPreferencesCard';
import { PasswordSecurityCard } from './components/PasswordSecurityCard';
import { PayoutWalletTab } from './components/PayoutWalletTab';
import { TutorialModeTab } from './components/TutorialModeTab';
import styles from './settings.module.css';

export default function UserSettings({ initialTab = 'profile' }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, setSession } = useUiStore();

  const urlTab = searchParams?.get('tab');
  const resolvedInitial =
    urlTab && SETTINGS_TABS.some((t) => t.id === urlTab)
      ? urlTab
      : SETTINGS_TABS.some((t) => t.id === initialTab)
        ? initialTab
        : 'profile';

  const [activeTabId, setActiveTabId] = React.useState(resolvedInitial);

  React.useEffect(() => {
    if (urlTab && SETTINGS_TABS.some((t) => t.id === urlTab) && urlTab !== activeTabId) {
      setActiveTabId(urlTab);
    }
  }, [urlTab, activeTabId]);

  const handleSelectTab = React.useCallback((id) => {
    setActiveTabId(id);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', id);
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const { data: me, isLoading: meLoading } = useQuery({
    queryKey: ['users-me'],
    queryFn: () => apiRequest('/users/me'),
    staleTime: 10_000,
  });

  // Account Deletion Modal State
  const [deleteModalOpen, setDeleteModalOpen] = React.useState(false);
  const [delPassword, setDelPassword] = React.useState('');
  const [delOtpCode, setDelOtpCode] = React.useState('');
  const [delAcknowledged, setDelAcknowledged] = React.useState(false);
  const [delOtpSending, setDelOtpSending] = React.useState(false);
  const [delOtpSentMsg, setDelOtpSentMsg] = React.useState('');
  const [delSubmitting, setDelSubmitting] = React.useState(false);
  const [delError, setDelError] = React.useState(null);

  const { data: delSummary, isFetching: delSummaryLoading } = useQuery({
    queryKey: ['account-deletion-summary'],
    queryFn: () => apiRequest('/account-deletion/summary'),
    enabled: deleteModalOpen,
  });

  const handleOpenDeleteModal = () => {
    setDelPassword('');
    setDelOtpCode('');
    setDelAcknowledged(false);
    setDelOtpSentMsg('');
    setDelError(null);
    setDeleteModalOpen(true);
  };

  const handleSendDeleteOtp = async () => {
    setDelError(null);
    setDelOtpSending(true);
    try {
      const res = await apiRequest('/account-deletion/send-otp', { method: 'POST', body: '{}' });
      setDelOtpSentMsg(
        res?.otpPreview
          ? `Verification code sent (Dev Preview: ${res.otpPreview}).`
          : 'A 6-digit security verification code has been sent to your registered email.',
      );
    } catch (err) {
      setDelError(err instanceof ClientApiError ? err.message : 'Unable to send OTP code.');
    } finally {
      setDelOtpSending(false);
    }
  };

  const handleSubmitDeletionRequest = async (e) => {
    e.preventDefault();
    setDelError(null);
    if (!delAcknowledged) {
      setDelError('Please confirm the acknowledgment checkbox before submitting.');
      return;
    }
    setDelSubmitting(true);
    try {
      const res = await apiRequest('/account-deletion/request', {
        method: 'POST',
        body: JSON.stringify({
          password: delPassword || undefined,
          otpCode: delOtpCode || undefined,
          confirmGoogleSession: delSummary && !delSummary.hasPassword ? true : undefined,
          acknowledged: delAcknowledged,
        }),
      });
      setSession(res.accessToken, res.user);
      setDeleteModalOpen(false);
      router.replace('/account-deletion-pending');
    } catch (err) {
      setDelError(
        err instanceof ClientApiError ? err.message : 'Unable to schedule account deletion.',
      );
    } finally {
      setDelSubmitting(false);
    }
  };

  const tutorialCompleted = me?.tutorialCompleted ?? user?.tutorialCompleted ?? false;

  return (
    <div className={styles.container}>
      <SettingsTabsHeader
        activeTabId={activeTabId}
        onSelectTab={handleSelectTab}
        walletActive={Boolean(me?.payoutWallet?.address)}
        tutorialDone={Boolean(tutorialCompleted)}
      />

      <AnimatePresence mode="wait">
        <motion.div
          key={activeTabId}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          className="w-full"
        >
          {activeTabId === 'profile' ? (
            <div className="space-y-4">
              {/* Top concise notice matching mockup */}
              <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/[0.04] px-3.5 py-2.5 text-xs text-slate-300">
                <Info className="h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  Security settings are managed here within your profile. This includes{' '}
                  <strong className="text-amber-300">only updating your account password</strong>.
                </span>
              </div>

              <div className={styles.profileGrid}>
                <div className={styles.areaInfo}>
                  <PersonalInfoCard me={me} loading={meLoading} />
                </div>
                <div className={styles.areaSecurity}>
                  <PasswordSecurityCard me={me} />
                </div>
                <div className={styles.areaPrefs}>
                  <AccountPreferencesCard me={me} loading={meLoading} />
                </div>
              </div>
            </div>
          ) : null}

          {activeTabId === 'wallet' ? <PayoutWalletTab me={me} loading={meLoading} /> : null}

          {activeTabId === 'tutorial' ? <TutorialModeTab me={me} /> : null}
        </motion.div>
      </AnimatePresence>

      {/* Danger Zone: Account Deletion */}
      <section className="mt-4 rounded-2xl border border-rose-500/30 bg-[#0e1118] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/35 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-rose-300">
              <AlertTriangle className="h-3.5 w-3.5" />
              Danger Zone
            </div>
            <h2 className="text-base font-bold text-slate-100">Delete Your Account</h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Schedule permanent account closure with a{' '}
              <strong className="text-amber-300">24-hour recovery window</strong>. Active
              investments and available balances remain protected and must settle before closure
              completes.
            </p>
          </div>

          <button
            type="button"
            onClick={handleOpenDeleteModal}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/50 bg-rose-500/10 px-4 py-2.5 text-xs font-bold text-rose-300 hover:bg-rose-500/20 hover:border-rose-400 transition shrink-0 cursor-pointer"
          >
            <AlertTriangle className="h-4 w-4 text-rose-400" />
            <span>Request Account Deletion</span>
          </button>
        </div>
      </section>

      {/* Account Deletion Verification Modal */}
      {deleteModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-3 sm:p-4"
          onClick={() => !delSubmitting && setDeleteModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-rose-500/40 bg-[#0e1118] p-5 sm:p-6 shadow-2xl text-slate-100 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-400">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold text-white">
                    Are You Sure You Want to Delete Your NAVRIX Account?
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    24-Hour Recoverable Closure &amp; Identity Verification
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={delSubmitting}
                onClick={() => setDeleteModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-100 space-y-1.5">
              <div className="font-bold text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Important: Your Wallet &amp; Investment Information</span>
              </div>
              <p className="leading-relaxed opacity-90">
                Any available USDT balance, locked investment principal, or pending withdrawal must
                be settled before permanent closure. Account deletion includes a 24-hour recovery
                window during which you can log back in to restore access.
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#07080b] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-white/[0.08] text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Live Account Financial Summary
              </div>
              {delSummaryLoading || !delSummary ? (
                <div className="p-4 text-center text-xs text-slate-400">
                  Loading live wallet figures...
                </div>
              ) : (
                <table className="w-full text-xs">
                  <tbody>
                    <tr className="border-b border-white/[0.06]">
                      <td className="px-4 py-2.5 text-slate-400">Available Wallet Balance</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-white">
                        {formatUsdt(delSummary.availableWalletBalance)} USDT
                      </td>
                    </tr>
                    <tr className="border-b border-white/[0.06]">
                      <td className="px-4 py-2.5 text-slate-400">Locked Investment Capital</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-amber-300">
                        {formatUsdt(delSummary.lockedInvestmentCapital)} USDT
                      </td>
                    </tr>
                    <tr className="border-b border-white/[0.06]">
                      <td className="px-4 py-2.5 text-slate-400">Available Yield</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-400">
                        {formatUsdt(delSummary.availableProfit)} USDT
                      </td>
                    </tr>
                    <tr className="border-b border-white/[0.06]">
                      <td className="px-4 py-2.5 text-slate-400">Pending Withdrawals</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-200">
                        {formatUsdt(delSummary.pendingWithdrawals)} USDT
                      </td>
                    </tr>
                    <tr className="border-b border-white/[0.06]">
                      <td className="px-4 py-2.5 text-slate-400">Active Investments</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-white">
                        {delSummary.activeInvestmentCount}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 text-slate-400">Recovery Period</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-amber-400">
                        {delSummary.recoveryPeriodHours || 24} Hours
                      </td>
                    </tr>
                  </tbody>
                </table>
              )}
            </div>

            {delError ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{delError}</span>
              </div>
            ) : null}

            <form onSubmit={handleSubmitDeletionRequest} className="space-y-4">
              {delSummary?.hasPassword !== false ? (
                <div>
                  <label className={styles.label}>Confirm Account Password *</label>
                  <input
                    type="password"
                    required
                    value={delPassword}
                    onChange={(e) => setDelPassword(e.target.value)}
                    placeholder="Enter your current NAVRIX password"
                    className={styles.input}
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-white/[0.08] bg-[#07080b] p-3 text-xs text-slate-300">
                  Signed in via Google OAuth ({me?.email}).
                </div>
              )}

              {delSummary?.twoFactorEnabled || delSummary?.hasPassword === false ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className={styles.label}>
                      {delSummary?.twoFactorEnabled
                        ? 'Two-Factor Verification Code (6-Digit OTP) *'
                        : 'Optional Email Verification Code'}
                    </label>
                    <button
                      type="button"
                      disabled={delOtpSending}
                      onClick={handleSendDeleteOtp}
                      className="text-xs font-bold text-amber-400 hover:text-amber-300 underline"
                    >
                      {delOtpSending ? 'Sending...' : 'Send 6-Digit Code'}
                    </button>
                  </div>
                  <input
                    type="text"
                    maxLength={6}
                    required={Boolean(delSummary?.twoFactorEnabled)}
                    value={delOtpCode}
                    onChange={(e) => setDelOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 6-digit security code"
                    className={`${styles.input} font-mono tracking-widest`}
                  />
                  {delOtpSentMsg ? (
                    <div className="text-[11px] text-emerald-400">{delOtpSentMsg}</div>
                  ) : null}
                </div>
              ) : null}

              <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={delAcknowledged}
                  onChange={(e) => setDelAcknowledged(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-rose-500 rounded shrink-0"
                />
                <span className="leading-relaxed">
                  I understand that my NAVRIX account will be scheduled for deletion with a 24-hour
                  recovery window before permanent closure.
                </span>
              </label>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2 border-t border-white/[0.08]">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={delSubmitting}
                  onClick={() => setDeleteModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  isLoading={delSubmitting}
                  disabled={!delAcknowledged || delSubmitting}
                >
                  Submit Deletion Request
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
