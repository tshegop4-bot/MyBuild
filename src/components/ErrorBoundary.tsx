import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { formatUserFacingError } from '../lib/documentUtils';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isChunkError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const rawMsg = error.message || '';
    const isChunkError =
      /loading chunk|failed to fetch dynamically imported module|importing a module script failed/i.test(
        rawMsg,
      );
    if (isChunkError) {
      return {
        hasError: true,
        isChunkError: true,
        message:
          'A newer version of Build and Bloom is available. Reload the page to load the latest workspace files.',
      };
    }
    return {
      hasError: true,
      isChunkError: false,
      message: formatUserFacingError(error, 'An unexpected error occurred. Please reload the page.'),
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-5">
            <div className="flex items-center gap-3 text-red-600 dark:text-red-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h1 className="text-xl font-semibold tracking-tight">
                {this.state.isChunkError ? 'Update Available' : 'Something Went Wrong'}
              </h1>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {this.state.message}
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
                Reload Workspace
              </button>
              {!this.state.isChunkError && (
                <button
                  type="button"
                  onClick={() => this.setState({ hasError: false, message: '', isChunkError: false })}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Try Again
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
