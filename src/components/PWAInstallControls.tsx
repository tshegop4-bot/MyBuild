import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Share,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { Modal } from './ui/Modal';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'landing' | 'footer';
}

function getAppUrl(): string {
  if (typeof window === 'undefined') return '';
  return window.location.origin;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  // Suppress install prompt when already running in standalone app mode
  if (isInstalled) {
    return null;
  }

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(getAppUrl());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const handlePrimaryClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  const label = isInstallable
    ? 'Install App'
    : isIOS
      ? 'Install on iOS'
      : isAndroid
        ? 'Get Android APK'
        : 'Get App / APK';

  const buttonClasses =
    variant === 'sidebar'
      ? 'w-full min-h-[44px] sm:min-h-0 flex items-center justify-center gap-2 px-3 py-2 sm:py-1.5 text-xs font-medium bnb-text-primary border border-[var(--bnb-primary-soft-border)] dark:border-[#2A3B2D] bg-[var(--bnb-primary-soft)] dark:bg-[#19241B] rounded-lg hover:opacity-90 transition-opacity whitespace-nowrap shrink-0'
      : variant === 'footer'
        ? 'inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-white/20 text-stone-200 hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap shrink-0'
        : variant === 'landing'
          ? 'inline-flex min-h-[44px] sm:min-h-0 items-center gap-2 px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-slate-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0'
          : 'inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-800 text-slate-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0';

  const appUrl = getAppUrl();

  return (
    <>
      <button type="button" onClick={handlePrimaryClick} className={buttonClasses}>
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className={variant === 'header' ? 'hidden sm:inline' : ''}>{label}</span>
      </button>

      <Modal
        open={showGuide}
        onClose={() => setShowGuide(false)}
        title="Install Build and Bloom or Download APK"
        subtitle="Install directly onto Android & iOS, or package a standalone signed Android .apk using PWABuilder."
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Option 1 — Instant Android App (No APK needed)
              </h3>
              {isInstallable && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await install();
                    if (ok) setShowGuide(false);
                  }}
                  className="bnb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Install Now</span>
                </button>
              )}
            </div>
            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside">
              <li>
                Open this workspace URL in <strong>Google Chrome</strong> on your Android phone.
              </li>
              <li>
                Tap the Chrome menu (<strong>⋮</strong>) and select <strong>Install app</strong> / <strong>Add to Home screen</strong>.
              </li>
              <li>
                Android automatically installs a full-screen <strong>BuildnBloom</strong> WebAPK app icon with offline caching.
              </li>
            </ol>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Option 2 — Standalone Signed Android .APK / .AAB
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              This app is configured with a green Android launcher icon, manifest, and TWA config for one-click APK generation via <strong>PWABuilder</strong>.
            </p>
            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside">
              <li>Publish or share your app so it has a public HTTPS URL.</li>
              <li>Click <strong>Copy App URL</strong> below.</li>
              <li>
                Open <strong>pwabuilder.com</strong>, paste your URL, select <strong>Package for stores → Android</strong>, and download your signed <strong>.apk</strong> (sideload) or <strong>.aab</strong> (Play Store).
              </li>
            </ol>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyUrl}
                className="bnb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'App URL Copied' : 'Copy App URL'}</span>
              </button>
              <a
                href={`https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(appUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span>Open PWABuilder</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              iOS &amp; iPadOS (Safari)
            </h3>
            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside">
              <li>Open this URL in <strong>Safari</strong> on your iPhone or iPad.</li>
              <li className="flex items-center gap-1.5 flex-wrap">
                <span>Tap</span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-medium text-slate-900 dark:text-slate-100">
                  <Share className="w-3 h-3" />
                  Share
                </span>
                <span>then choose <strong>Add to Home Screen</strong>.</span>
              </li>
            </ol>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {appUrl}
            </span>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="px-4 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 shrink-0"
            >
              Done
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
};

export const MobileAppSettingsCard: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [copied, setCopied] = useState(false);

  const appUrl = getAppUrl();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Mobile App &amp; Android APK Packaging
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Install BuildnBloom directly on mobile or generate a signed standalone Android .apk / .aab
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {isInstalled ? (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              Running as Installed App
            </span>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="bnb-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install App Now</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCopy}
              className="bnb-btn-primary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'App URL Copied' : 'Copy URL for APK'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Android Instant Install
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Open in Chrome on Android and tap <strong>Install App</strong> (or <strong>⋮ → Install app</strong>) to add the standalone WebAPK immediately.
          </p>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Download .APK / Play Store .AAB
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Paste your published URL into <strong>PWABuilder</strong> to download a signed Android <strong>.apk</strong>, or build locally with <span className="font-mono">bubblewrap build</span> using the included <span className="font-mono">twa-manifest.json</span>.
          </p>
          <a
            href={`https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(appUrl)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold bnb-text-primary hover:underline"
          >
            <span>Package with PWABuilder</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            iOS / iPadOS
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {isIOS
              ? 'Tap the Safari Share button, then choose "Add to Home Screen".'
              : 'Open in Safari on iPhone or iPad, tap Share, and choose "Add to Home Screen".'}
          </p>
        </div>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        For full-screen Android APK launch without a browser bar, replace the placeholder SHA-256 fingerprint inside{' '}
        <span className="font-mono">public/.well-known/assetlinks.json</span> with your signing key fingerprint from PWABuilder or Bubblewrap, then redeploy.
      </p>
    </section>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 sm:right-auto z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg border border-amber-500"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Showing cached workspace data</span>
    </div>
  );
};
