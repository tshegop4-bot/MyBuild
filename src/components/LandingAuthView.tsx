import React, { useState } from 'react';
import {
  ArrowRight,
  Mail,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAInstallControls';
import { Modal } from './ui/Modal';

interface LandingAuthViewProps {
  onSignIn: () => void;
  onOpenAuth?: (mode: 'signin' | 'signup') => void;
  signingIn: boolean;
  authError: string | null;
  darkMode: boolean;
  onToggleDark: () => void;
}

const VERIFICATION_OPTIONS = [
  {
    icon: ShieldCheck,
    title: 'Google Account',
    detail: 'Instant verified single sign-on',
  },
  {
    icon: Mail,
    title: 'Email & Password',
    detail: 'Verified email link & password reset',
  },
  {
    icon: Smartphone,
    title: 'Phone SMS OTP',
    detail: '6-digit mobile code verification',
  },
];

export function LandingAuthView({
  onSignIn,
  onOpenAuth,
  signingIn,
  authError,
  darkMode,
  onToggleDark,
}: LandingAuthViewProps) {
  const openSignIn = () => (onOpenAuth ? onOpenAuth('signin') : onSignIn());
  const openSignUp = () => (onOpenAuth ? onOpenAuth('signup') : onSignIn());
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  return (
    <div className="min-h-screen bnb-bg-surface text-slate-900 dark:text-stone-100 flex flex-col">
      {/* Minimal Single-Line Header */}
      <header className="sticky top-0 z-30 w-full bg-white/95 dark:bg-[#0D110E]/95 backdrop-blur-md border-b border-stone-200/80 dark:border-[#222C24]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <BrandMark className="w-8 h-8 shrink-0" inverted={darkMode} />
            <span className="font-display text-[17px] font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
              Build and Bloom
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-stone-200 dark:border-[#263228] text-slate-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-[#182019] transition-colors shrink-0"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={openSignIn}
              disabled={signingIn}
              className="px-3.5 py-2 text-[13px] font-medium rounded-lg text-slate-800 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-[#182019] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {signingIn ? 'Connecting...' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={openSignUp}
              disabled={signingIn}
              className="bnb-btn-primary hidden sm:inline-flex items-center min-h-[38px] px-4 py-2 text-[13px] font-medium whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              Create Account
            </button>
          </div>
        </div>
      </header>

      {/* Focused Branded Entry Canvas */}
      <main className="flex-1 flex items-center justify-center relative overflow-hidden px-4 sm:px-6 py-12 sm:py-16">
        {/* Subtle Green Atmospheric Backdrop */}
        <div
          className="pointer-events-none absolute inset-0 opacity-60 dark:opacity-25"
          aria-hidden="true"
          style={{
            background:
              'radial-gradient(circle at 18% 20%, var(--bnb-accent-panel) 0%, transparent 45%), radial-gradient(circle at 82% 80%, var(--bnb-primary-soft) 0%, transparent 48%)',
          }}
        />

        <div className="relative z-10 w-full max-w-2xl">
          <div className="bg-white/95 dark:bg-[#131914]/95 border border-stone-200/90 dark:border-[#222C24] bnb-card-radius shadow-[0_12px_40px_rgba(18,21,18,0.06)] p-7 sm:p-10 md:p-12 space-y-8">
            {/* Logo & Title */}
            <div className="flex flex-col items-center text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bnb-bg-strip border border-stone-200/90 dark:border-[#2A3B2D] flex items-center justify-center shadow-xs">
                <BrandMark className="w-10 h-10" inverted={darkMode} />
              </div>

              <div className="space-y-2.5 max-w-lg">
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight text-balance">
                  Build and Bloom
                </h1>
                <p className="text-sm sm:text-base text-stone-600 dark:text-stone-300 leading-relaxed">
                  Your construction CRM, tender workspace, compliance vault, estimates, subcontractor dispatch, and field operations portal.
                </p>
              </div>
            </div>

            {authError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300 text-center"
              >
                {authError}
              </div>
            )}

            {/* Primary Client Actions */}
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={openSignUp}
                  disabled={signingIn}
                  className="bnb-btn-primary inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-3 text-sm font-semibold whitespace-nowrap disabled:opacity-60"
                >
                  <span>Create Client Account</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={openSignIn}
                  disabled={signingIn}
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-3 text-sm font-semibold bnb-btn-radius border border-stone-300 dark:border-[#2C3A2F] bg-white dark:bg-[#0F1410] hover:bg-stone-50 dark:hover:bg-[#1A241C] text-slate-900 dark:text-stone-100 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <span>{signingIn ? 'Connecting...' : 'Sign In to Portal'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onSignIn}
                disabled={signingIn}
                className="w-full inline-flex items-center justify-center gap-2.5 min-h-[44px] px-5 py-2.5 text-sm font-medium bnb-btn-radius bnb-bg-strip border border-stone-200 dark:border-[#263228] hover:border-[var(--bnb-primary)]/45 text-slate-800 dark:text-stone-200 transition-colors disabled:opacity-60"
              >
                <ShieldCheck className="w-4 h-4 bnb-text-primary shrink-0" aria-hidden="true" />
                <span>{signingIn ? 'Connecting...' : 'Continue with Google'}</span>
              </button>
            </div>

            {/* Clean Verification Methods Strip */}
            <div className="pt-6 border-t border-stone-200/90 dark:border-[#222C24]">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 text-center mb-4">
                Supported Sign-In &amp; Verification Methods
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {VERIFICATION_OPTIONS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="flex sm:flex-col items-start sm:items-center sm:text-center gap-3 sm:gap-2 p-3 rounded-lg bg-stone-50/80 dark:bg-[#0F1410]/80 border border-stone-200/70 dark:border-[#222C24]"
                    >
                      <Icon
                        className="w-4 h-4 bnb-text-primary shrink-0 mt-0.5 sm:mt-0"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          {item.title}
                        </p>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Minimal Footer */}
      <footer className="bg-[#121512] text-stone-300 border-t border-white/5">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[11px] text-stone-400">
          <div className="flex items-center gap-2">
            <BrandMark className="w-5 h-5 shrink-0" inverted />
            <span>© 2026 Build and Bloom. All rights reserved.</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <PWAInstallButton variant="footer" />
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="hover:text-white transition-colors"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('terms')}
              className="hover:text-white transition-colors"
            >
              Terms of Service
            </button>
          </div>
        </div>
      </footer>

      {/* Privacy / Terms Modal */}
      <Modal
        open={Boolean(legalModal)}
        onClose={() => setLegalModal(null)}
        title={legalModal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
        subtitle="Build and Bloom · POPIA & Workspace Data Protection"
        maxWidthClass="max-w-md"
      >
        <p className="text-sm text-slate-700 dark:text-stone-300 leading-relaxed">
          {legalModal === 'privacy'
            ? 'Client workspace records, compliance documents, and tender profiles are stored in tenant-isolated cloud storage protected by verified authentication. We never sell or share your company data.'
            : 'Access to Build and Bloom client workspaces requires a verified account. Organizations remain responsible for reviewing submitted tenders, estimates, and statutory compliance certificates prior to external dispatch.'}
        </p>
        <div className="flex justify-end pt-4">
          <button
            type="button"
            onClick={() => setLegalModal(null)}
            className="bnb-btn-primary px-4 py-2 text-xs font-medium"
          >
            Close
          </button>
        </div>
      </Modal>
    </div>
  );
}
