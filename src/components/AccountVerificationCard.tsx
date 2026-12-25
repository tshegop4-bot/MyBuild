import React, { useEffect, useState } from 'react';
import { ConfirmationResult, User } from 'firebase/auth';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Mail,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  clearRecaptchaVerifier,
  formatFirebaseAuthError,
  linkGoogleAccount,
  refreshAuthUser,
  resendVerificationEmail,
  sendPhoneLinkCode,
} from '../firebase';

interface AccountVerificationCardProps {
  user: User;
  onUserRefreshed: (user: User) => void;
  onOpenCompanyProfile?: () => void;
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

export function AccountVerificationCard({
  user,
  onUserRefreshed,
  onOpenCompanyProfile,
}: AccountVerificationCardProps) {
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [setupHint, setSetupHint] = useState<'email' | 'phone' | null>(null);

  const [phoneOpen, setPhoneOpen] = useState(false);
  const [countryCode, setCountryCode] = useState('+27');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);

  const googleLinked = user.providerData.some((p) => p.providerId === 'google.com');
  const phoneLinked = Boolean(user.phoneNumber);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    return () => {
      clearRecaptchaVerifier();
    };
  }, []);

  const handleRefresh = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const refreshed = await refreshAuthUser(user);
      onUserRefreshed(refreshed);
      setMessage('Verification status refreshed.');
    } catch (err) {
      setError(formatFirebaseAuthError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const handleResendEmail = async () => {
    if (cooldown > 0 || !user.email) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await resendVerificationEmail(user);
      setCooldown(60);
      setMessage(`Verification email sent to ${user.email}.`);
    } catch (err) {
      setError(formatFirebaseAuthError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const handleLinkGoogle = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const cred = await linkGoogleAccount(user);
      const refreshed = await refreshAuthUser(cred.user);
      onUserRefreshed(refreshed);
      setMessage('Google account linked and verified.');
    } catch (err) {
      const parsed = formatFirebaseAuthError(err);
      if (parsed.message) setError(parsed.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSendSms = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSetupHint(null);
    setMessage(null);
    const digits = phoneInput.replace(/\D/g, '').replace(/^0+/, '');
    const e164 = `${countryCode}${digits}`;
    if (!/^\+\d{8,15}$/.test(e164)) {
      setError('Enter a valid mobile number (for example 82 555 0194).');
      return;
    }
    setBusy(true);
    try {
      const res = await sendPhoneLinkCode(user, e164, 'bnb-settings-recaptcha');
      setConfirmation(res);
    } catch (err) {
      clearRecaptchaVerifier();
      const parsed = formatFirebaseAuthError(err);
      setError(parsed.message);
      setSetupHint(parsed.needsConsoleSetup ?? null);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmation) return;
    const cleaned = otpCode.replace(/\D/g, '');
    if (cleaned.length < 6) {
      setError('Enter the 6-digit SMS code.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const cred = await confirmation.confirm(cleaned);
      clearRecaptchaVerifier();
      const refreshed = await refreshAuthUser(cred.user);
      onUserRefreshed(refreshed);
      setPhoneOpen(false);
      setConfirmation(null);
      setPhoneInput('');
      setOtpCode('');
      setMessage('Mobile number verified and linked to your account.');
    } catch (err) {
      setError(formatFirebaseAuthError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Account Verification &amp; Security
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage verified sign-in methods and statutory client credentials
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          <span>Refresh Status</span>
        </button>
      </div>

      <div className="divide-y divide-slate-200 dark:divide-slate-800">
        {/* Email Verification Row */}
        <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <Mail className="w-4 h-4 mt-0.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                Email Verification
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user.email || 'No email address attached'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {user.emailVerified ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Verified
              </span>
            ) : (
              <>
                <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                  Pending
                </span>
                {user.email && (
                  <button
                    type="button"
                    onClick={handleResendEmail}
                    disabled={busy || cooldown > 0}
                    className="text-xs font-semibold bnb-text-primary hover:underline disabled:opacity-60"
                  >
                    {cooldown > 0 ? `Resend (${cooldown}s)` : 'Resend Link'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Google Account Row */}
        <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <ShieldCheck className="w-4 h-4 mt-0.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                Google Account Link
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {googleLinked
                  ? 'Single sign-on enabled via Google'
                  : 'Link Google for fast passwordless verified sign-in'}
              </p>
            </div>
          </div>
          {googleLinked ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Linked
            </span>
          ) : (
            <button
              type="button"
              onClick={handleLinkGoogle}
              disabled={busy}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 shrink-0"
            >
              Link Google
            </button>
          )}
        </div>

        {/* Phone / SMS OTP Row */}
        <div className="py-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <Smartphone className="w-4 h-4 mt-0.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  Mobile Phone / SMS OTP
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {user.phoneNumber || 'Not verified yet'}
                </p>
              </div>
            </div>
            {phoneLinked ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Verified
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  clearRecaptchaVerifier();
                  setPhoneOpen((v) => !v);
                  setConfirmation(null);
                  setError(null);
                  setSetupHint(null);
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              >
                {phoneOpen ? 'Cancel' : 'Verify Mobile Number'}
              </button>
            )}
          </div>

          {phoneOpen && !phoneLinked && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3 max-w-md">
              {!confirmation ? (
                <form onSubmit={handleSendSms} className="space-y-3" noValidate>
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      aria-label="Country code"
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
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
                      className="col-span-2 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div id="bnb-settings-recaptcha" className="min-h-[1px]" />
                  <button
                    type="submit"
                    disabled={busy}
                    className="bnb-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    {busy ? 'Sending...' : 'Send SMS Verification Code'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmSms} className="space-y-3" noValidate>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Enter the 6-digit SMS code sent to your mobile number.
                  </p>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="w-full px-3 py-2 text-center font-mono tracking-[0.35em] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="bnb-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    {busy ? 'Verifying...' : 'Confirm SMS Code'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>

        {/* Statutory Company Verification Row */}
        <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <Building2 className="w-4 h-4 mt-0.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                Statutory Company Verification
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Upload CIPC, CSD, CIDB, SARS TCS PIN, COIDA &amp; Director IDs for tender readiness
              </p>
            </div>
          </div>
          {onOpenCompanyProfile && (
            <button
              type="button"
              onClick={onOpenCompanyProfile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bnb-text-primary hover:underline shrink-0"
            >
              <span>Manage Docs</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {message && (
        <p className="text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3.5 py-2.5">
          {message}
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5 space-y-1"
        >
          <p>{error}</p>
          {setupHint === 'phone' && (
            <p className="text-[11px] opacity-90">
              Admin setup: Enable Phone under Firebase Console → Authentication → Sign-in method.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
