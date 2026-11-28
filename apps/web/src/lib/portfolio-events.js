'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';

const PORTFOLIO_EVENT_NAME = 'navrix:portfolio-updated';
const PORTFOLIO_CHANNEL_NAME = 'navrix_portfolio_sync';

let sharedChannel = null;

function getChannel() {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(PORTFOLIO_CHANNEL_NAME);
    } catch {
      sharedChannel = null;
    }
  }
  return sharedChannel;
}

/**
 * Emits a lightweight portfolio-change signal inside the active tab and across browser tabs
 * so affected queries refresh immediately after confirmed balance-changing transactions.
 */
export function notifyPortfolioUpdated(scope = 'all') {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(PORTFOLIO_EVENT_NAME, { detail: { scope } }));
    const ch = getChannel();
    if (ch) ch.postMessage({ scope, ts: Date.now() });
  } catch {
    // ignore storage/channel errors
  }
}

/**
 * Single shared listener per session that invalidates targeted portfolio queries
 * while respecting document visibility so inactive tabs pause non-essential refreshes.
 */
export function usePortfolioRealtimeSync(enabled = true) {
  const queryClient = useQueryClient();

  React.useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const refreshPortfolio = () => {
      if (document.visibilityState === 'hidden') return;
      queryClient.invalidateQueries({ queryKey: ['portfolio-overview'] });
      queryClient.invalidateQueries({ queryKey: ['portfolio-performance'] });
      queryClient.invalidateQueries({ queryKey: ['portfolio-activity'] });
      queryClient.invalidateQueries({ queryKey: ['wallet-overview'] });
      queryClient.invalidateQueries({ queryKey: ['my-investments'] });
      queryClient.invalidateQueries({ queryKey: ['my-portfolio-summary'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-badge'] });
    };

    const onLocalEvent = () => refreshPortfolio();
    window.addEventListener(PORTFOLIO_EVENT_NAME, onLocalEvent);

    const ch = getChannel();
    const onChannelMessage = () => refreshPortfolio();
    if (ch) ch.addEventListener('message', onChannelMessage);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        queryClient.invalidateQueries({ queryKey: ['portfolio-overview'] });
        queryClient.invalidateQueries({ queryKey: ['notifications-badge'] });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.removeEventListener(PORTFOLIO_EVENT_NAME, onLocalEvent);
      if (ch) ch.removeEventListener('message', onChannelMessage);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, queryClient]);
}
