'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Sparkles } from 'lucide-react';
import { Button } from '@navrix/ui';
import { apiRequest } from '../../../../lib/api';
import { useUiStore } from '../../../../store/ui-store';
import { startTutorialTour } from '../../../../components/InteractiveTutorialTour';
import styles from '../settings.module.css';

export function TutorialModeTab({ me }) {
  const queryClient = useQueryClient();
  const { user, accessToken, setSession } = useUiStore();
  const [tutorialUpdating, setTutorialUpdating] = React.useState(false);
  const [notice, setNotice] = React.useState('');

  const tutorialEnabled = me?.tutorialEnabled ?? user?.tutorialEnabled ?? true;
  const tutorialCompleted = me?.tutorialCompleted ?? user?.tutorialCompleted ?? false;

  const handleToggleTutorial = async (enabled) => {
    setTutorialUpdating(true);
    setNotice('');
    try {
      const updated = await apiRequest('/users/me/tutorial', {
        method: 'PATCH',
        body: JSON.stringify({ tutorialEnabled: enabled }),
      });
      if (updated && user) {
        setSession(accessToken, { ...user, ...updated });
      }
      await queryClient.invalidateQueries({ queryKey: ['users-me'] });
      setNotice(
        enabled
          ? 'Interactive Tutorial Mode enabled for subsequent logins.'
          : 'Interactive Tutorial Mode disabled.',
      );
    } catch {
      // ignore
    } finally {
      setTutorialUpdating(false);
    }
  };

  const handleResetTutorial = async () => {
    setTutorialUpdating(true);
    setNotice('');
    try {
      if (user?.uid) {
        sessionStorage.removeItem(`navrix_tour_skipped_${user.uid}`);
      }
      const updated = await apiRequest('/users/me/tutorial', {
        method: 'PATCH',
        body: JSON.stringify({ reset: true }),
      });
      if (updated && user) {
        setSession(accessToken, { ...user, ...updated });
      }
      await queryClient.invalidateQueries({ queryKey: ['users-me'] });
      startTutorialTour(0);
    } catch {
      startTutorialTour(0);
    } finally {
      setTutorialUpdating(false);
    }
  };

  return (
    <section className={styles.card}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 border border-amber-400/25 text-amber-400 shrink-0">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-100 flex flex-wrap items-center gap-2">
              <span>Interactive Tutorial Walkthrough</span>
              {tutorialCompleted ? (
                <span className="inline-flex rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                  Completed
                </span>
              ) : null}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Replay the guided platform tour covering Portfolio analytics, Automated Yield,
              Deposits, Withdrawals, Referrals, and Settings.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <Button
            type="button"
            variant="gold"
            size="sm"
            onClick={() => startTutorialTour(0)}
            className="gap-1.5 flex-1 sm:flex-initial"
          >
            <Sparkles className="h-4 w-4" />
            <span>Review Tutorial</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetTutorial}
            disabled={tutorialUpdating}
            className="gap-1.5 text-xs flex-1 sm:flex-initial"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset &amp; Restart</span>
          </Button>
        </div>
      </div>

      {notice ? (
        <div className="mb-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
          {notice}
        </div>
      ) : null}

      <div className="rounded-xl border border-white/[0.08] bg-[#07080b] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 max-w-xl">
          <div className="text-xs font-semibold text-slate-100">
            Auto-Launch Tutorial on First-Time Logins
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Automatically launches the interactive platform walkthrough on first-time logins until
            completed or turned off.
          </div>
        </div>

        <label className="relative inline-flex cursor-pointer items-center shrink-0">
          <input
            type="checkbox"
            aria-label="Auto-launch tutorial on first-time logins"
            checked={tutorialEnabled}
            disabled={tutorialUpdating}
            onChange={(e) => handleToggleTutorial(e.target.checked)}
            className="peer sr-only"
          />
          <div className="h-6 w-11 rounded-full bg-slate-700/80 transition-colors peer-checked:bg-amber-500 peer-disabled:opacity-50 after:absolute after:top-[2px] after:left-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform after:content-[''] peer-checked:after:translate-x-5" />
        </label>
      </div>
    </section>
  );
}
