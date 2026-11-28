'use client';

import * as React from 'react';
import { AlertCircle, Check, CheckCircle2, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { Button } from '@navrix/ui';
import { apiRequest, ClientApiError } from '../../../../lib/api';
import styles from '../settings.module.css';

function evaluatePasswordStrength(pwd, currentPwd, confirmPwd) {
  const checks = {
    minLen: pwd.length >= 8,
    upper: /[A-Z]/.test(pwd),
    lower: /[a-z]/.test(pwd),
    digit: /[0-9]/.test(pwd),
    different: !currentPwd || pwd !== currentPwd,
    matches: confirmPwd.length > 0 && pwd === confirmPwd,
  };
  const policyCount = [checks.minLen, checks.upper, checks.lower, checks.digit].filter(
    Boolean,
  ).length;
  const bonus = /[^A-Za-z0-9]/.test(pwd) && pwd.length >= 12 ? 1 : 0;
  const score = pwd.length === 0 ? 0 : Math.min(4, policyCount + (policyCount === 4 ? bonus : 0));

  const label =
    score === 0 ? '' : score <= 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Good' : 'Strong';

  const barColor =
    score <= 1
      ? 'bg-rose-500'
      : score === 2
        ? 'bg-amber-400'
        : score === 3
          ? 'bg-sky-400'
          : 'bg-emerald-400';

  const policyValid = checks.minLen && checks.upper && checks.lower && checks.digit;

  return { checks, score, label, barColor, policyValid };
}

export function PasswordSecurityCard({ me }) {
  const hasPassword = me?.hasPassword !== false;

  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmNewPassword, setConfirmNewPassword] = React.useState('');

  const [showCurrent, setShowCurrent] = React.useState(false);
  const [showNew, setShowNew] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);

  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState('');
  const [successMsg, setSuccessMsg] = React.useState('');

  const strength = React.useMemo(
    () => evaluatePasswordStrength(newPassword, currentPassword, confirmNewPassword),
    [newPassword, currentPassword, confirmNewPassword],
  );

  const canSubmit =
    !saving &&
    (!hasPassword || currentPassword.length >= 1) &&
    strength.policyValid &&
    strength.checks.matches &&
    strength.checks.different;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (hasPassword && !currentPassword) {
      setErrorMsg('Enter your current password to continue.');
      return;
    }
    if (!strength.policyValid) {
      setErrorMsg(
        'New password must be at least 8 characters with uppercase, lowercase, and a number.',
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg('New password and confirmation password do not match.');
      return;
    }
    if (hasPassword && newPassword === currentPassword) {
      setErrorMsg('New password must be different from your current password.');
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: hasPassword ? currentPassword : '',
          newPassword,
          confirmNewPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      const revoked = Number(res?.revokedOtherSessions || 0);
      setSuccessMsg(
        revoked > 0
          ? `Password updated successfully. Signed out ${revoked} other active session(s) and sent a confirmation email.`
          : 'Password updated successfully. A security confirmation email has been sent to your registered address.',
      );
    } catch (err) {
      setErrorMsg(err instanceof ClientApiError ? err.message : 'Unable to change password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className={`${styles.card} flex flex-col justify-between h-full`}
      aria-labelledby="pwd-sec-heading"
    >
      <div>
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/25 bg-amber-500/10 text-amber-400">
            <Lock className="h-4 w-4" />
          </div>
          <div>
            <h2 id="pwd-sec-heading" className="text-base font-bold text-slate-100">
              Password &amp; Security
            </h2>
            <p className="text-xs text-slate-400">
              Update your account password to keep your account secure.
            </p>
          </div>
        </div>

        {/* Focused Scope Callout matching Mockup */}
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-3 text-xs">
          <ShieldCheck className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <div>
            <div className="font-bold text-amber-200">This is only for changing your password.</div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              For account safety, use a strong and unique password.
            </p>
          </div>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {successMsg ? (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {hasPassword ? (
            <div>
              <label htmlFor="sec-current-password" className={styles.label}>
                Current Password
              </label>
              <div className="relative">
                <input
                  id="sec-current-password"
                  type={showCurrent ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter your current password"
                  className={`${styles.input} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((prev) => !prev)}
                  aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-100"
                >
                  {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 text-xs text-slate-300">
              Your account currently signs in via Google OAuth. Set a password below to enable
              password-based verification as well.
            </div>
          )}

          <div>
            <label htmlFor="sec-new-password" className={styles.label}>
              New Password
            </label>
            <div className="relative">
              <input
                id="sec-new-password"
                type={showNew ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                className={`${styles.input} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowNew((prev) => !prev)}
                aria-label={showNew ? 'Hide new password' : 'Show new password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-100"
              >
                {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {/* Real-time Strength Meter */}
            {newPassword.length > 0 ? (
              <div className="mt-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-400">Password strength</span>
                  <span
                    className={`font-bold ${
                      strength.score <= 1
                        ? 'text-rose-400'
                        : strength.score === 2
                          ? 'text-amber-300'
                          : strength.score === 3
                            ? 'text-sky-300'
                            : 'text-emerald-400'
                    }`}
                  >
                    {strength.label}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 2, 3, 4].map((seg) => (
                    <div
                      key={seg}
                      className={`h-1.5 rounded-full transition-colors ${
                        strength.score >= seg ? strength.barColor : 'bg-white/10'
                      }`}
                    />
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                  {[
                    { ok: strength.checks.minLen, label: '8+ characters' },
                    { ok: strength.checks.upper, label: 'Uppercase letter' },
                    { ok: strength.checks.lower, label: 'Lowercase letter' },
                    { ok: strength.checks.digit, label: 'At least 1 number' },
                  ].map((rule) => (
                    <span
                      key={rule.label}
                      className={`flex items-center gap-1 ${
                        rule.ok ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      <Check className="h-3 w-3 shrink-0" />
                      {rule.label}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div>
            <label htmlFor="sec-confirm-password" className={styles.label}>
              Confirm New Password
            </label>
            <div className="relative">
              <input
                id="sec-confirm-password"
                type={showConfirm ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Confirm new password"
                className={`${styles.input} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowConfirm((prev) => !prev)}
                aria-label={
                  showConfirm ? 'Hide confirmation password' : 'Show confirmation password'
                }
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-100"
              >
                {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {confirmNewPassword.length > 0 && newPassword !== confirmNewPassword ? (
              <div className="mt-1 text-[11px] text-rose-400">Passwords do not match yet.</div>
            ) : null}
            {hasPassword && currentPassword && newPassword === currentPassword ? (
              <div className="mt-1 text-[11px] text-rose-400">
                New password cannot match your current password.
              </div>
            ) : null}
          </div>

          <div className="pt-2">
            <Button
              type="submit"
              variant="gold"
              isLoading={saving}
              disabled={!canSubmit}
              className="w-full py-2.5 text-sm font-bold"
            >
              <Lock className="h-4 w-4" />
              <span>{hasPassword ? 'Change Password' : 'Set Account Password'}</span>
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}
