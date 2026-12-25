import React, { useEffect, useState } from 'react';
import { ConfirmationResult, User } from 'firebase/auth';
import {
  CheckCircle2,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react';
import {
  clearRecaptchaVerifier,
  formatFirebaseAuthError,
  linkGoogleAccount,
  refreshAuthUser,
  resendVerificationEmail,
  sendPhoneLinkCode,
  signInWithGoogle,
} from '../firebase';
import { BrandMark } from './BrandMark';

interface EmailVerificationGateProps {
  user: User;
  onVerified: (refreshedUser: User) => void;
  onSignOut: () => void;
  darkMode: boolean;
  onToggleDark: () => void;
}

const COUNTRY_CODES = [
  { code: '+27', label: 'ZA (+27)' },
  { code: '+264', label: 'NA (+264)' },
  { code: '+267', label: 'BW (+267)' },
  { code: '+254', label: 'KE (+254)' },
  { code: '+234', label: 'NG (+234)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+1', label: 'US (+1)' },
];

export function EmailVerificationGate({
  user,
  onVerified,
  onSignOut,
  darkMode,
  onToggleDark,
}: EmailVerificationGateProps) {
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [setupHint, setSetupHint] = useState<'email' | 'phone' | null>(null);
  const [googleCollision, setGoogleCollision] = useState(false);

  const [showPhoneLink, setShowPhoneLink] = useState(false);
  const [countryCode, setCountryCode] = useState('+27');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [linkedPhone, setLinkedPhone] = useState<string | null>(user.phoneNumber);

  useEffect(() => {
    setLinkedPhone(user.phoneNumber);
  }, [user.phoneNumber]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    return () => {
      clearRecaptchaVerifier();
    };
  }, []);

  const hasEmail = Boolean(user.email);

  const handleRefreshStatus = async () => {
    setChecking(true);
    setError(null);
    setStatusMessage(null);
    try {
      const refreshed = await refreshAuthUser(user);
      if (refreshed.emailVerified) {
        onVerified(refreshed);
      } else {
        setStatusMessage(
          'Your email is still pending verification. Click the link in your inbox, then try again.',
        );
      }
    } catch (err) {
      const parsed = formatFirebaseAuthError(err);
      setError(parsed.message);
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0) return;
    setResending(true);
    setError(null);
    setStatusMessage(null);
    try {
      await resendVerificationEmail(user);
      setCooldown(60);
      setStatusMessage(`Verification email sent to ${user.email}. Check your inbox and spam folder.`);
    } catch (err) {
      const parsed = formatFirebaseAuthError(err);
      setError(parsed.message);
    } finally {
      setResending(false);
    }
  };

  const handleLinkGoogle = async () => {
    setChecking(true);
    setError(null);
    setStatusMessage(null);
    setGoogleCollision(false);
    try {
      const cred = await linkGoogleAccount(user);
      const refreshed = await refreshAuthUser(cred.user);
      if (refreshed.emailVerified) {
        onVerified(refreshed);
      } else {
        setStatusMessage('Google account linked. Refresh status to continue.');
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/credential-already-in-use') {
        setGoogleCollision(true);
      }
      const parsed = formatFirebaseAuthError(err);
      if (parsed.message) setError(parsed.message);
    } finally {
      setChecking(false);
    }
  };

  const handleSwitchToGoogle = async () => {
    setChecking(true);
    setError(null);
    try {
      const cred = await signInWithGoogle();
      const refreshed = await refreshAuthUser(cred.user);
      if (refreshed.emailVerified) {
        onVerified(refreshed);
      }
    } catch (err) {
      const parsed = formatFirebaseAuthError(err);
      if (parsed.message) setError(parsed.message);
    } finally {
      setChecking(false);
    }
  };

  const handleSendPhoneCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSetupHint(null);
    const digits = phoneInput.replace(/\D/g, '').replace(/^0+/, '');
    const e164 = `${countryCode}${digits}`;
    if (!/^\+\d{8,15}$/.test(e164)) {
      setError('Enter a valid mobile number (for example 82 555 0194).');
      return;
    }
    setPhoneBusy(true);
    try {
      const res = await sendPhoneLinkCode(user, e164, 'bnb-gate-recaptcha');
      setConfirmation(res);
    } catch (err) {
      clearRecaptchaVerifier();
      const parsed = formatFirebaseAuthError(err);
      setError(parsed.message);
      setSetupHint(parsed.needsConsoleSetup ?? null);
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleConfirmPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmation) return;
    const cleaned = otpCode.replace(/\D/g, '');
    if (cleaned.length < 6) {
      setError('Enter the 6-digit SMS code.');
      return;
    }
    setPhoneBusy(true);
    setError(null);
    try {
      const cred = await confirmation.confirm(cleaned);
      clearRecaptchaVerifier();
      setLinkedPhone(cred.user.phoneNumber);
      setShowPhoneLink(false);
      setConfirmation(null);
      setOtpCode('');
      setStatusMessage('Mobile number verified and linked to your account.');
    } catch (err) {
      const parsed = formatFirebaseAuthError(err);
      setError(parsed.message);
    } finally {
      setPhoneBusy(false);
    }
  };

  return (
    <div className="min-h-screen bnb-bg-surface text-slate-900 dark:text-stone-100 flex flex-col">
      <header className="w-full border-b border-stone-200 dark:border-[#222C24] bg-white/90 dark:bg-[#0D110E]/90 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <BrandMark className="w-7 h-7" inverted={darkMode} />
            <span className="font-display text-base font-bold tracking-tight">
              Build and Bloom
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-stone-200 dark:border-[#263228] hover:bg-stone-100 dark:hover:bg-[#182019]"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                clearRecaptchaVerifier();
                onSignOut();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#263228] hover:bg-stone-100 dark:hover:bg-[#182019]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl shadow-sm p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider bnb-text-primary">
              <ShieldCheck className="w-4 h-4" />
              <span>Client Verification Required</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {hasEmail ? 'Verify your email address' : 'Link a verified email address'}
            </h1>
            <p className="text-sm text-stone-600 dark:text-slate-400 leading-relaxed">
              {hasEmail ? (
                <>
                  We sent a verification link to{' '}
                  <span className="font-medium text-slate-900 dark:text-white">{user.email}</span>.
                  Verifying your email protects your company tenders, compliance documents, and
                  project workspace.
                </>
              ) : (
                <>
                  Your mobile number ({user.phoneNumber}) is verified. To activate secure cloud
                  workspace writes, link a verified Google email account below.
                </>
              )}
            </p>
          </div>

          {/* Verification Checklist */}
          <div className="divide-y divide-stone-200 dark:divide-slate-800 border-y border-stone-200 dark:border-slate-800">
            <div className="py-3 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    Account created
                  </p>
                  <p className="text-xs text-stone-500 dark:text-slate-400 truncate">
                    {user.displayName || user.email || user.phoneNumber}
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                Done
              </span>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <Mail className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    Email verification
                  </p>
                  <p className="text-xs text-stone-500 dark:text-slate-400 truncate">
                    {user.email || 'Required for workspace database access'}
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                Pending
              </span>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <Smartphone
                  className={`w-4 h-4 shrink-0 ${
                    linkedPhone
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-stone-400 dark:text-slate-500'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    Phone SMS verification
                  </p>
                  <p className="text-xs text-stone-500 dark:text-slate-400 truncate">
                    {linkedPhone || 'Optional secondary verification method'}
                  </p>
                </div>
              </div>
              {linkedPhone ? (
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                  Verified
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    clearRecaptchaVerifier();
                    setShowPhoneLink((v) => !v);
                    setError(null);
                    setConfirmation(null);
                  }}
                  className="text-xs font-semibold bnb-text-primary hover:underline shrink-0"
                >
                  {showPhoneLink ? 'Cancel' : 'Add Phone'}
                </button>
              )}
            </div>
          </div>

          {/* Optional Inline Phone Link Form */}
          {showPhoneLink && !linkedPhone && (
            <div className="rounded-lg border border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-950 p-4 space-y-3">
              {!confirmation ? (
                <form onSubmit={handleSendPhoneCode} className="space-y-3" noValidate>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Verify a mobile number via SMS
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      aria-label="Country code"
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="px-2 py-2 text-xs rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="82 555 0194"
                      className="col-span-2 px-3 py-2 text-xs font-mono rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div id="bnb-gate-recaptcha" className="min-h-[1px]" />
                  <button
                    type="submit"
                    disabled={phoneBusy}
                    className="bnb-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    {phoneBusy ? 'Sending...' : 'Send SMS Code'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmPhoneOtp} className="space-y-3" noValidate>
                  <p className="text-xs text-stone-600 dark:text-slate-400">
                    Enter the 6-digit SMS code sent to your mobile number.
                  </p>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="w-full px-3 py-2 text-center font-mono tracking-[0.35em] rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={phoneBusy}
                    className="bnb-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    {phoneBusy ? 'Verifying...' : 'Confirm Code'}
                  </button>
                </form>
              )}
            </div>
          )}

          {statusMessage && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3.5 py-2.5">
              {statusMessage}
            </p>
          )}

          {error && (
            <div
              role="alert"
              className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5 space-y-1.5"
            >
              <p>{error}</p>
              {setupHint === 'phone' && (
                <p className="text-[11px] opacity-90">
                  Admin setup: Enable Phone under Firebase Console → Authentication → Sign-in
                  method.
                </p>
              )}
              {googleCollision && (
                <button
                  type="button"
                  onClick={handleSwitchToGoogle}
                  className="underline font-semibold"
                >
                  Sign in directly with that Google account instead
                </button>
              )}
            </div>
          )}

          {/* Primary Actions */}
          <div className="flex flex-col sm:flex-row gap-3">
            {hasEmail ? (
              <>
                <button
                  type="button"
                  onClick={handleRefreshStatus}
                  disabled={checking}
                  className="bnb-btn-primary flex-1 inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
                  <span>{checking ? 'Checking...' : "I've Verified — Refresh Status"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resending || cooldown > 0}
                  className="px-4 py-2.5 min-h-[42px] text-sm font-medium rounded-lg border border-stone-300 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                >
                  {cooldown > 0
                    ? `Resend in ${cooldown}s`
                    : resending
                    ? 'Sending...'
                    : 'Resend Email'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleLinkGoogle}
                disabled={checking}
                className="bnb-btn-primary flex-1 inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{checking ? 'Connecting...' : 'Verify with Google Account'}</span>
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
