'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  LogOut,
  RotateCcw,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import { BRAND_CONFIG } from '@navrix/config';
import { Button, formatUsdt, StatusBadge } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../../lib/api';
import { useUiStore } from '../../store/ui-store';

function formatCountdownParts(ms) {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return {
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
}

export default function AccountDeletionPendingPage() {
  const router = useRouter();
  const { accessToken, user, hydrated, setSession, clearSession } = useUiStore();

  const [statusData, setStatusData] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState(null);
  const [restoring, setRestoring] = React.useState(false);
  const [restoredResult, setRestoredResult] = React.useState(null);
  const [clockOffsetMs, setClockOffsetMs] = React.useState(0);
  const [tickNow, setTickNow] = React.useState(Date.now());

  React.useEffect(() => {
    if (!hydrated) return;
    if (!accessToken || !user) {
      router.replace('/login');
      return;
    }

    let active = true;
    setLoading(true);
    apiRequest('/account-deletion/status')
      .then((res) => {
        if (!active) return;
        setStatusData(res);
        if (res?.serverNowUtc) {
          setClockOffsetMs(new Date(res.serverNowUtc).getTime() - Date.now());
        }
        if (res?.accountStatus === 'ACTIVE' && !restoredResult) {
          router.replace('/dashboard');
        }
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(
          err instanceof ClientApiError ? err.message : 'Unable to load account deletion status.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hydrated, accessToken, user, router, restoredResult]);

  React.useEffect(() => {
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const serverAlignedNow = tickNow + clockOffsetMs;
  const deadlineMs = statusData?.recoveryDeadline
    ? new Date(statusData.recoveryDeadline).getTime()
    : 0;
  const remainingMs = deadlineMs ? Math.max(0, deadlineMs - serverAlignedNow) : 0;
  const countdown = formatCountdownParts(remainingMs);
  const isExpired = deadlineMs > 0 && remainingMs <= 0;
  const canRestore = Boolean(statusData?.canRestore && !isExpired);

  const handleRestoreAccount = async () => {
    setErrorMsg(null);
    setRestoring(true);
    try {
      const res = await apiRequest('/account-deletion/restore', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setSession(res.accessToken, res.user);
      setRestoredResult(res);
    } catch (err) {
      setErrorMsg(
        err instanceof ClientApiError
          ? err.message
          : 'Unable to restore account. Recovery deadline may have expired.',
      );
    } finally {
      setRestoring(false);
    }
  };

  const handleContinueWithDeletionSignOut = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' }, false);
    } catch {
      // ignore logout error
    }
    clearSession();
    router.replace('/login');
  };

  return (
    <div className="min-h-dvh bg-[#070b14] text-slate-100 flex flex-col justify-between p-4 sm:p-6 lg:p-10">
      {/* Top NAVRIX Header */}
      <header className="mx-auto w-full max-w-3xl flex items-center justify-between pb-6 border-b border-slate-800/80">
        <div>
          <div className="text-lg font-black tracking-[0.18em] text-amber-400">
            {BRAND_CONFIG.name}
          </div>
          <div className="text-[11px] text-slate-400">
            Sovereign Account Lifecycle &amp; Recovery Portal
          </div>
        </div>
        {statusData?.accountStatus ? <StatusBadge status={statusData.accountStatus} /> : null}
      </header>

      <main className="mx-auto w-full max-w-3xl my-8">
        {restoredResult ? (
          <div className="rounded-2xl border border-emerald-500/40 bg-[#0c1322] p-6 sm:p-8 shadow-2xl space-y-5 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white">
              Your NAVRIX Account Has Been Restored Successfully!
            </h1>
            <p className="text-sm text-slate-300 max-w-xl mx-auto leading-relaxed">
              Your account deletion request has been cancelled. Your wallet information, investment
              positions, account settings, and transaction history remain available according to
              their existing status.
            </p>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400 font-mono">
              Request {restoredResult.requestUid} cancelled at{' '}
              {new Date(restoredResult.restoredAt).toLocaleString()}
            </div>
            <Button
              type="button"
              variant="gold"
              size="lg"
              onClick={() => router.replace('/dashboard')}
              className="w-full sm:w-auto px-8"
            >
              <span>Go to Dashboard</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        ) : loading ? (
          <div className="rounded-2xl border border-slate-800 bg-[#0c1322] p-12 text-center text-sm text-slate-400">
            Verifying account recovery status...
          </div>
        ) : (
          <div className="rounded-2xl border border-rose-500/35 bg-[#0c1322] p-5 sm:p-8 shadow-2xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-400">
                <ShieldAlert className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold text-amber-300 uppercase tracking-wider">
                  24-Hour Recovery Period
                </span>
                <h1 className="text-xl sm:text-2xl font-extrabold text-white">
                  {canRestore
                    ? 'Your Account Is Scheduled for Deletion'
                    : 'Recovery Period Expired — Financial Settlement / Closure'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {canRestore ? (
                    <>
                      You requested to delete your NAVRIX account. Your account is currently within
                      its 24-hour recovery period and normal dashboard access is temporarily
                      disabled. Would you like to restore your account before the deadline expires?
                    </>
                  ) : (
                    <>
                      The 24-hour restoration deadline has passed. Self-service account restoration
                      is disabled while the system completes financial settlement and closure
                      checks.
                    </>
                  )}
                </p>
              </div>
            </div>

            {errorMsg ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            ) : null}

            {/* Live Authoritative Countdown */}
            <div className="rounded-2xl border border-amber-500/30 bg-slate-950/70 p-4 sm:p-5 text-center space-y-2">
              <div className="flex items-center justify-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-400">
                <Clock className="h-4 w-4" />
                <span>Remaining Recovery Time</span>
              </div>
              {canRestore ? (
                <div className="font-mono text-xl sm:text-3xl font-extrabold tracking-tight text-white tabular-nums">
                  {countdown.hours} Hours : {countdown.minutes} Minutes : {countdown.seconds}{' '}
                  Seconds
                </div>
              ) : (
                <div className="font-mono text-lg sm:text-xl font-extrabold text-rose-400">
                  00 Hours : 00 Minutes : 00 Seconds (Window Expired)
                </div>
              )}
              <div className="text-[11px] text-slate-400">
                Server-authoritative deadline · Updates continuously in real time
              </div>
            </div>

            {/* Account & Request Metadata */}
            {statusData ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs">
                <div>
                  <div className="text-slate-400">User ID</div>
                  <div className="font-mono font-bold text-white mt-0.5">{statusData.userUid}</div>
                </div>
                <div>
                  <div className="text-slate-400">Deletion Request ID</div>
                  <div className="font-mono font-bold text-amber-400 mt-0.5">
                    {statusData.requestUid || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Request Date</div>
                  <div className="font-semibold text-slate-200 mt-0.5">
                    {statusData.requestedAt
                      ? new Date(statusData.requestedAt).toLocaleString()
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Recovery Deadline</div>
                  <div className="font-semibold text-rose-300 mt-0.5">
                    {statusData.recoveryDeadline
                      ? new Date(statusData.recoveryDeadline).toLocaleString()
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Current Deletion Status</div>
                  <div className="mt-1">
                    <StatusBadge status={statusData.requestStatus || statusData.accountStatus} />
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Protected Assets Snapshot</div>
                  <div className="font-mono font-semibold text-emerald-400 mt-0.5">
                    Avail {formatUsdt(statusData.financialSnapshot?.availableWalletBalance)} USDT ·
                    Locked {formatUsdt(statusData.financialSnapshot?.lockedInvestmentCapital)} USDT
                  </div>
                </div>
              </div>
            ) : null}

            {statusData?.financialSnapshot?.hasUnresolvedObligations ? (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-200 flex items-start gap-2.5">
                <Wallet className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-amber-300">
                    Financial Settlement Safeguard Active
                  </div>
                  <p className="mt-1 opacity-90 leading-relaxed">
                    Your account has active balances or open obligations (
                    {statusData.settlementBlockerSummary ||
                      statusData.financialSnapshot.blockerReasons?.join(', ')}
                    ). Funds are never confiscated: if the 24-hour window expires before settlement,
                    your account transitions to <strong>Awaiting Settlement</strong> and preserves
                    all financial records.
                  </p>
                </div>
              </div>
            ) : null}

            {/* Primary & Secondary Actions */}
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              {canRestore ? (
                <Button
                  type="button"
                  variant="gold"
                  size="lg"
                  isLoading={restoring}
                  onClick={handleRestoreAccount}
                  className="flex-1 gap-2"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Restore My Account</span>
                </Button>
              ) : null}

              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={handleContinueWithDeletionSignOut}
                className="flex-1 gap-2 border-rose-500/40 text-rose-200 hover:bg-rose-500/10"
              >
                <LogOut className="h-4 w-4" />
                <span>{canRestore ? 'Continue With Deletion & Sign Out' : 'Sign Out'}</span>
              </Button>
            </div>
          </div>
        )}
      </main>

      <footer className="mx-auto w-full max-w-3xl pt-4 border-t border-slate-800/70 text-center text-[11px] text-slate-500">
        NAVRIX Security &amp; Governance · Normal dashboard, deposit, investment, and withdrawal
        APIs remain blocked while deletion is pending.
      </footer>
    </div>
  );
}
