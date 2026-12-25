import React, { useEffect, useState } from 'react';
import { ConfirmationResult } from 'firebase/auth';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  clearRecaptchaVerifier,
  formatFirebaseAuthError,
  requestPasswordReset,
  sendPhoneSignInCode,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../firebase';
import { Modal } from './ui/Modal';

export type AuthModalMode = 'signin' | 'signup' | 'reset';
type AuthMethod = 'email' | 'phone';

export const PENDING_SIGNUP_STORAGE_KEY = 'buildnbloom_pending_signup';

interface ClientAuthModalProps {
  open: boolean;
  initialMode?: AuthModalMode;
  onClose: () => void;
  onAuthenticated?: () => void;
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

function evaluatePasswordStrength(pw: string): {
  score: number;
  label: string;
  barClass: string;
} {
  if (!pw) return { score: 0, label: '', barClass: 'bg-stone-200 dark:bg-slate-800' };
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (pw.length >= 12) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 1;

  if (score <= 1) return { score: 1, label: 'Weak', barClass: 'bg-red-500' };
  if (score === 2) return { score: 2, label: 'Fair', barClass: 'bg-amber-500' };
  if (score === 3) return { score: 3, label: 'Strong', barClass: 'bg-emerald-500' };
  return { score: 4, label: 'Very strong', barClass: 'bg-emerald-600' };
}

function normalizePhoneE164(countryCode: string, rawNumber: string): string {
  const digits = rawNumber.replace(/\D/g, '').replace(/^0+/, '');
  return `${countryCode}${digits}`;
}

export function ClientAuthModal({
  open,
  initialMode = 'signin',
  onClose,
  onAuthenticated,
}: ClientAuthModalProps) {
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [method, setMethod] = useState<AuthMethod>('email');

  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [countryCode, setCountryCode] = useState('+27');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setupHint, setSetupHint] = useState<'email' | 'phone' | null>(null);
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setMethod('email');
      setError(null);
      setSetupHint(null);
      setResetSent(false);
      setConfirmation(null);
      setOtpCode('');
    } else {
      clearRecaptchaVerifier();
    }
  }, [open, initialMode]);

  useEffect(() => {
    return () => {
      clearRecaptchaVerifier();
    };
  }, []);

  const switchMode = (nextMode: AuthModalMode) => {
    clearRecaptchaVerifier();
    setMode(nextMode);
    setError(null);
    setSetupHint(null);
    setResetSent(false);
    setConfirmation(null);
    setOtpCode('');
  };

  const switchMethod = (nextMethod: AuthMethod) => {
    clearRecaptchaVerifier();
    setMethod(nextMethod);
    setError(null);
    setSetupHint(null);
    setConfirmation(null);
    setOtpCode('');
  };

  const handleClose = () => {
    clearRecaptchaVerifier();
    onClose();
  };

  const handleGoogle = async () => {
    setSubmitting(true);
    setError(null);
    setSetupHint(null);
    try {
      await signInWithGoogle();
      onAuthenticated?.();
      handleClose();
    } catch (err) {
      const parsed = formatFirebaseAuthError(err);
      if (parsed.message) {
        setError(parsed.message);
        setSetupHint(parsed.needsConsoleSetup ?? null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSetupHint(null);

    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid work email address.');
      return;
    }

    if (mode === 'signup') {
      if (fullName.trim().length < 2) {
        setError('Please enter your full name.');
        return;
      }
      if (companyName.trim().length < 2) {
        setError('Please enter your company or organization name.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (!acceptedTerms) {
        setError('Please confirm that you accept the Terms of Service and Privacy Policy.');
        return;
      }

      setSubmitting(true);
      try {
        try {
          sessionStorage.setItem(
            PENDING_SIGNUP_STORAGE_KEY,
            JSON.stringify({
              name: companyName.trim().slice(0, 120),
              licenseNumber: licenseNumber.trim().slice(0, 60),
            }),
          );
        } catch {
          // Ignore storage unavailability
        }
        await signUpWithEmail({
          email: trimmedEmail,
          password,
          displayName: fullName.trim(),
        });
        onAuthenticated?.();
        handleClose();
      } catch (err) {
        const parsed = formatFirebaseAuthError(err);
        setError(parsed.message);
        setSetupHint(parsed.needsConsoleSetup ?? null);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      await signInWithEmail(trimmedEmail, password);
      onAuthenticated?.();
      handleClose();
    } catch (err) {
      const parsed = formatFirebaseAuthError(err);
      setError(parsed.message);
      setSetupHint(parsed.needsConsoleSetup ?? null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSetupHint(null);
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter the email address registered to your account.');
      return;
    }
    setSubmitting(true);
    try {
      await requestPasswordReset(trimmedEmail);
      setResetSent(true);
    } catch (err) {
      const parsed = formatFirebaseAuthError(err);
      setError(parsed.message);
      setSetupHint(parsed.needsConsoleSetup ?? null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSetupHint(null);
    const e164 = normalizePhoneE164(countryCode, phoneInput);
    if (!/^\+\d{8,15}$/.test(e164)) {
      setError('Enter a valid mobile number (for example 82 555 0194).');
      return;
    }
    setSubmitting(true);
    try {
      const res = await sendPhoneSignInCode(e164, 'bnb-auth-recaptcha');
      setConfirmation(res);
    } catch (err) {
      clearRecaptchaVerifier();
      const parsed = formatFirebaseAuthError(err);
      setError(parsed.message);
      setSetupHint(parsed.needsConsoleSetup ?? null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmation) return;
    setError(null);
    const cleaned = otpCode.replace(/\D/g, '');
    if (cleaned.length < 6) {
      setError('Enter the 6-digit SMS verification code.');
      return;
    }
    setSubmitting(true);
    try {
      await confirmation.confirm(cleaned);
      clearRecaptchaVerifier();
      onAuthenticated?.();
      handleClose();
    } catch (err) {
      const parsed = formatFirebaseAuthError(err);
      setError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  const strength = evaluatePasswordStrength(password);
  const title =
    mode === 'signup'
      ? 'Create Client Account'
      : mode === 'reset'
      ? 'Reset Your Password'
      : 'Client Portal Sign In';
  const subtitle =
    mode === 'signup'
      ? 'Register your company workspace with email verification, Google, or mobile SMS.'
      : mode === 'reset'
      ? 'We will send a secure password reset link to your registered email.'
      : 'Access tenders, compliance vaults, estimates, and live project tracking.';

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      subtitle={subtitle}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-5">
        {/* Mode Switcher */}
        {mode !== 'reset' ? (
          <div className="grid grid-cols-2 border border-stone-200 dark:border-slate-800 rounded-lg p-1 bg-stone-50 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`py-2 text-xs font-semibold rounded-md transition-colors ${
                mode === 'signin'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`py-2 text-xs font-semibold rounded-md transition-colors ${
                mode === 'signup'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>
        ) : null}

        {/* Reset Password View */}
        {mode === 'reset' ? (
          <form onSubmit={handleResetSubmit} className="space-y-4" noValidate>
            {resetSent ? (
              <div className="flex items-start gap-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-4 text-xs text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">Reset link sent</p>
                  <p>
                    Check <span className="font-medium">{email}</span> (and your spam folder) for
                    instructions to set a new password.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-reset-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Work Email Address
                </label>
                <input
                  id="auth-reset-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.co.za"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                />
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-stone-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="text-xs font-medium bnb-text-primary hover:underline"
              >
                Back to Sign In
              </button>
              {!resetSent && (
                <button
                  type="submit"
                  disabled={submitting}
                  className="bnb-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold disabled:opacity-60"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{submitting ? 'Sending...' : 'Send Reset Link'}</span>
                </button>
              )}
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            {/* Instant Verified Google Option */}
            <button
              type="button"
              onClick={handleGoogle}
              disabled={submitting}
              className="w-full min-h-[42px] px-4 py-2.5 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-stone-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4 bnb-text-primary shrink-0" />
              <span>
                {mode === 'signup' ? 'Sign up with Google (Instant Verified)' : 'Continue with Google'}
              </span>
            </button>

            <div className="relative flex items-center justify-center">
              <span className="w-full border-t border-stone-200 dark:border-slate-800" />
              <span className="absolute bg-white dark:bg-slate-900 px-3 text-[11px] uppercase tracking-wider text-stone-500 dark:text-slate-400">
                Or continue with
              </span>
            </div>

            {/* Method Toggle: Email vs Phone SMS */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => switchMethod('email')}
                className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                  method === 'email'
                    ? 'border-[var(--bnb-primary)] bg-[var(--bnb-primary-soft)] dark:bg-[#19241B] text-slate-900 dark:text-white'
                    : 'border-stone-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-stone-50 dark:hover:bg-slate-800'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email &amp; Password</span>
              </button>
              <button
                type="button"
                onClick={() => switchMethod('phone')}
                className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                  method === 'phone'
                    ? 'border-[var(--bnb-primary)] bg-[var(--bnb-primary-soft)] dark:bg-[#19241B] text-slate-900 dark:text-white'
                    : 'border-stone-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-stone-50 dark:hover:bg-slate-800'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Phone SMS OTP</span>
              </button>
            </div>

            {/* Email & Password Form */}
            {method === 'email' && (
              <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
                {mode === 'signup' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="auth-full-name"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Full Name *
                        </label>
                        <input
                          id="auth-full-name"
                          type="text"
                          autoComplete="name"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="e.g. Thabo Mokoena"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="auth-company-name"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Company / Organization *
                        </label>
                        <input
                          id="auth-company-name"
                          type="text"
                          autoComplete="organization"
                          required
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          placeholder="e.g. Karoo Civils (Pty) Ltd"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="auth-license"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Company Reg / CIPC / CIDB # (optional)
                      </label>
                      <input
                        id="auth-license"
                        type="text"
                        value={licenseNumber}
                        onChange={(e) => setLicenseNumber(e.target.value)}
                        placeholder="e.g. 2021/489210/07 or 6GB"
                        className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                      />
                    </div>
                  </>
                )}

                <div className="space-y-1">
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Work Email *
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.co.za"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Password *
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => switchMode('reset')}
                        className="text-xs font-medium bnb-text-primary hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signup' ? 'Minimum 8 characters' : 'Enter your password'}
                      className="w-full pl-3 pr-10 py-2 text-sm rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {mode === 'signup' && password && (
                    <div className="pt-1 space-y-1">
                      <div className="grid grid-cols-4 gap-1 h-1.5">
                        {[1, 2, 3, 4].map((step) => (
                          <div
                            key={step}
                            className={`rounded-full transition-colors ${
                              strength.score >= step
                                ? strength.barClass
                                : 'bg-stone-200 dark:bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="text-[11px] text-stone-500 dark:text-slate-400">
                        Password strength: <span className="font-medium">{strength.label}</span>
                      </p>
                    </div>
                  )}
                </div>

                {mode === 'signup' && (
                  <>
                    <div className="space-y-1">
                      <label
                        htmlFor="auth-confirm-password"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Confirm Password *
                      </label>
                      <input
                        id="auth-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                      />
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300 accent-[var(--bnb-primary)]"
                      />
                      <span>
                        I agree to the Terms of Service and POPIA privacy controls. A verification
                        link will be sent to my email before workspace access activates.
                      </span>
                    </label>
                  </>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 space-y-1"
                  >
                    <p>{error}</p>
                    {setupHint && (
                      <p className="text-[11px] opacity-90">
                        Admin setup: Open Firebase Console → Authentication → Sign-in method and
                        enable {setupHint === 'phone' ? 'Phone' : 'Email/Password'}.
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="bnb-btn-primary w-full min-h-[42px] px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
                >
                  {submitting
                    ? mode === 'signup'
                      ? 'Creating account...'
                      : 'Signing in...'
                    : mode === 'signup'
                    ? 'Create Account & Send Verification'
                    : 'Sign In'}
                </button>
              </form>
            )}

            {/* Phone SMS OTP Form */}
            {method === 'phone' && (
              <div className="space-y-3.5">
                {!confirmation ? (
                  <form onSubmit={handleSendOtp} className="space-y-3.5" noValidate>
                    <p className="text-xs text-stone-600 dark:text-slate-400 leading-relaxed">
                      Receive a 6-digit SMS one-time passcode. After signing in, you will be asked
                      to link a verified email address to unlock cloud workspace writes.
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label
                          htmlFor="auth-country-code"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Code
                        </label>
                        <select
                          id="auth-country-code"
                          value={countryCode}
                          onChange={(e) => setCountryCode(e.target.value)}
                          className="w-full px-2 py-2 text-sm rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        >
                          {COUNTRY_CODES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-2">
                        <label
                          htmlFor="auth-phone"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Mobile Number *
                        </label>
                        <input
                          id="auth-phone"
                          type="tel"
                          autoComplete="tel-national"
                          required
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="82 555 0194"
                          className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                        />
                      </div>
                    </div>

                    <div id="bnb-auth-recaptcha" className="min-h-[1px]" />

                    {error && (
                      <div
                        role="alert"
                        className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 space-y-1"
                      >
                        <p>{error}</p>
                        {setupHint === 'phone' && (
                          <p className="text-[11px] opacity-90">
                            Admin setup: Open Firebase Console → Authentication → Sign-in method and
                            enable Phone (test numbers work without SMS billing).
                          </p>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="bnb-btn-primary w-full min-h-[42px] px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
                    >
                      {submitting ? 'Sending SMS...' : 'Send Verification Code'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyOtp} className="space-y-3.5" noValidate>
                    <p className="text-xs text-stone-600 dark:text-slate-400">
                      Enter the 6-digit code sent to{' '}
                      <span className="font-mono font-medium text-slate-900 dark:text-white">
                        {normalizePhoneE164(countryCode, phoneInput)}
                      </span>
                      .
                    </p>
                    <div className="space-y-1">
                      <label
                        htmlFor="auth-otp"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        6-Digit Verification Code *
                      </label>
                      <input
                        id="auth-otp"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="123456"
                        className="w-full px-3 py-2.5 text-center tracking-[0.4em] text-lg font-mono rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                      />
                    </div>

                    {error && (
                      <div
                        role="alert"
                        className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
                      >
                        {error}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          clearRecaptchaVerifier();
                          setConfirmation(null);
                          setOtpCode('');
                          setError(null);
                        }}
                        className="text-xs font-medium text-stone-600 dark:text-slate-400 hover:underline"
                      >
                        Change number
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="bnb-btn-primary px-5 py-2.5 text-sm font-semibold disabled:opacity-60"
                      >
                        {submitting ? 'Verifying...' : 'Verify & Continue'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
