'use client';
import * as React from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    if (typeof console !== 'undefined') {
      console.error('[NAVRIX UI Boundary]', error, info);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      const message =
        this.state.error?.message ||
        'An unexpected display error occurred while rendering this view.';
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-lg rounded-2xl border border-amber-500/35 bg-slate-900/95 p-6 text-slate-100 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-bold text-white">Display Recovery Protection</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  NAVRIX caught a UI rendering issue so your session and financial state remain
                  protected.
                </p>
                <div className="mt-3 rounded-lg border border-slate-700/70 bg-slate-950/70 p-2.5 font-mono text-[11px] text-rose-300 break-words">
                  {String(message)}
                </div>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={this.handleReset}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 transition"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry View
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== 'undefined') {
                        window.location.href = '/dashboard';
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
                  >
                    <Home className="h-3.5 w-3.5" />
                    Return to Dashboard
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
