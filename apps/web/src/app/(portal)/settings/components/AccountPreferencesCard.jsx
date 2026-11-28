'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCircle2, Clock, Globe, Lock, SlidersHorizontal } from 'lucide-react';
import { apiRequest, ClientApiError } from '../../../../lib/api';
import styles from '../settings.module.css';

const LANGUAGE_OPTIONS = [
  { value: 'en-US', label: 'English (US)' },
  { value: 'en-GB', label: 'English (UK)' },
  { value: 'es-ES', label: 'Español' },
  { value: 'fr-FR', label: 'Français' },
  { value: 'de-DE', label: 'Deutsch' },
  { value: 'hi-IN', label: 'हिन्दी (Hindi)' },
  { value: 'zh-CN', label: '中文 (Chinese)' },
  { value: 'ar-AE', label: 'العربية (Arabic)' },
];

const TIMEZONE_OPTIONS = [
  { value: 'UTC', label: '(UTC+00:00) Coordinated Universal Time' },
  { value: 'America/Los_Angeles', label: '(UTC-08:00) Pacific Time (US & Canada)' },
  { value: 'America/New_York', label: '(UTC-05:00) Eastern Time (US & Canada)' },
  { value: 'Europe/London', label: '(UTC+00:00) London (GMT/BST)' },
  { value: 'Europe/Berlin', label: '(UTC+01:00) Central European Time' },
  { value: 'Asia/Dubai', label: '(UTC+04:00) Dubai / GST' },
  { value: 'Asia/Kolkata', label: '(UTC+05:30) India Standard Time' },
  { value: 'Asia/Singapore', label: '(UTC+08:00) Singapore / SGT' },
  { value: 'Asia/Tokyo', label: '(UTC+09:00) Tokyo / JST' },
  { value: 'Australia/Sydney', label: '(UTC+10:00) Sydney / AEST' },
];

function ToggleSwitch({ id, checked, disabled, onChange, label }) {
  return (
    <label htmlFor={id} className="relative inline-flex cursor-pointer items-center shrink-0">
      <input
        id={id}
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <div className="h-6 w-11 rounded-full bg-slate-700/80 transition-colors peer-checked:bg-amber-500 peer-disabled:opacity-50 after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform after:content-[''] peer-checked:after:translate-x-5" />
    </label>
  );
}

export function AccountPreferencesCard({ me, loading }) {
  const queryClient = useQueryClient();

  const [preferredLanguage, setPreferredLanguage] = React.useState('en-US');
  const [timezone, setTimezone] = React.useState('UTC');
  const [emailNotifications, setEmailNotifications] = React.useState(true);
  const [investmentNotifications, setInvestmentNotifications] = React.useState(true);
  const [savingKey, setSavingKey] = React.useState('');
  const [savedNotice, setSavedNotice] = React.useState('');
  const [errorMsg, setErrorMsg] = React.useState('');

  React.useEffect(() => {
    if (!me) return;
    setPreferredLanguage(me.preferredLanguage || 'en-US');
    setTimezone(me.timezone || 'UTC');
    setEmailNotifications(me.emailNotificationsEnabled ?? true);
    setInvestmentNotifications(me.investmentNotificationsEnabled ?? true);
  }, [me]);

  const persistPreference = async (patch, key) => {
    setSavingKey(key);
    setErrorMsg('');
    setSavedNotice('');
    try {
      await apiRequest('/users/me/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await queryClient.invalidateQueries({ queryKey: ['users-me'] });
      setSavedNotice('Saved');
      window.setTimeout(() => setSavedNotice(''), 2200);
    } catch (err) {
      setErrorMsg(err instanceof ClientApiError ? err.message : 'Unable to save preference.');
    } finally {
      setSavingKey('');
    }
  };

  return (
    <section className={styles.card} aria-labelledby="account-prefs-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/25 bg-amber-500/10 text-amber-400">
            <SlidersHorizontal className="h-4 w-4" />
          </div>
          <div>
            <h2 id="account-prefs-heading" className="text-base font-bold text-slate-100">
              Account Preferences
            </h2>
            <p className="text-xs text-slate-400">
              Customize your account experience and preferences.
            </p>
          </div>
        </div>

        {savingKey ? (
          <span className="text-[11px] font-medium text-amber-300">Saving...</span>
        ) : savedNotice ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
            <CheckCircle2 className="h-3 w-3" />
            {savedNotice}
          </span>
        ) : null}
      </div>

      {errorMsg ? (
        <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {errorMsg}
        </div>
      ) : null}

      {loading ? (
        <div className="mt-4 space-y-3 animate-pulse">
          <div className="h-9 rounded-lg bg-white/10" />
          <div className="h-12 rounded-lg bg-white/10" />
          <div className="h-9 rounded-lg bg-white/10" />
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {/* Language */}
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <label
              htmlFor="pref-language"
              className="flex items-center gap-2 text-xs font-semibold text-slate-200"
            >
              <Globe className="h-3.5 w-3.5 text-slate-400" />
              <span>Language</span>
            </label>
            <select
              id="pref-language"
              value={preferredLanguage}
              disabled={Boolean(savingKey)}
              onChange={(e) => {
                const val = e.target.value;
                setPreferredLanguage(val);
                void persistPreference({ preferredLanguage: val }, 'lang');
              }}
              className={`${styles.select} sm:w-64`}
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Investment & Account Updates Toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <Bell className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  Account &amp; Investment Notifications
                </div>
                <div className="text-[11px] text-slate-400">
                  Receive optional yield schedule summaries and account announcements.
                </div>
              </div>
            </div>
            <ToggleSwitch
              id="pref-investment-notifs"
              label="Account and investment notifications"
              checked={investmentNotifications}
              disabled={Boolean(savingKey)}
              onChange={(val) => {
                setInvestmentNotifications(val);
                void persistPreference({ investmentNotificationsEnabled: val }, 'investNotifs');
              }}
            />
          </div>

          {/* Email Digests Toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-100">Email Updates</div>
              <div className="text-[11px] text-slate-400">
                Optional product and portfolio insights sent to your inbox.
              </div>
            </div>
            <ToggleSwitch
              id="pref-email-notifs"
              label="Email updates"
              checked={emailNotifications}
              disabled={Boolean(savingKey)}
              onChange={(val) => {
                setEmailNotifications(val);
                void persistPreference({ emailNotificationsEnabled: val }, 'emailNotifs');
              }}
            />
          </div>

          {/* Timezone */}
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
            <label
              htmlFor="pref-timezone"
              className="flex items-center gap-2 text-xs font-semibold text-slate-200"
            >
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              <span>Timezone</span>
            </label>
            <select
              id="pref-timezone"
              value={timezone}
              disabled={Boolean(savingKey)}
              onChange={(e) => {
                const val = e.target.value;
                setTimezone(val);
                void persistPreference({ timezone: val }, 'tz');
              }}
              className={`${styles.select} sm:w-64`}
            >
              {TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz.value} value={tz.value}>
                  {tz.label}
                </option>
              ))}
            </select>
          </div>

          {/* Mandatory Security Alerts Note */}
          <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
            <Lock className="h-3 w-3 shrink-0 text-amber-400/80" />
            <span>
              Mandatory security alerts, password confirmations, deposits &amp; withdrawals always
              remain enabled.
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
