import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Loader2,
  Palette,
  RotateCcw,
  Sparkles,
  Type,
} from 'lucide-react';
import {
  Company,
  CompanyBrandTheme,
  ThemeCornerStyle,
  ThemeDefaultMode,
  ThemeFontPairing,
  VALIDATION_LIMITS,
} from '../types/crm';
import {
  applyCompanyThemeToDocument,
  contrastRatio,
  CORNER_STYLE_META,
  DEFAULT_COMPANY_THEME,
  FONT_PAIRING_META,
  getReadableForeground,
  HEX_COLOR_PATTERN,
  mixHex,
  normalizeCompanyTheme,
  normalizeHex,
  THEME_PRESETS,
} from '../lib/companyTheme';
import { extractThemeFromWebsite } from '../services/themeApi';
import { BrandMark } from './BrandMark';

interface BrandThemeEditorProps {
  company: Company;
  onSaveTheme: (theme: CompanyBrandTheme) => Promise<void>;
}

type ColorFieldKey =
  | 'primaryColor'
  | 'secondaryColor'
  | 'accentBgColor'
  | 'surfaceBgColor'
  | 'stripBgColor';

const COLOR_FIELDS: { key: ColorFieldKey; label: string; hint: string }[] = [
  { key: 'primaryColor', label: 'Primary Brand', hint: 'Buttons, active nav, main accents' },
  { key: 'secondaryColor', label: 'Secondary Highlight', hint: 'Logo leaf, icons, highlights' },
  { key: 'accentBgColor', label: 'Feature Panel', hint: 'Impact card & callout background' },
  { key: 'surfaceBgColor', label: 'Canvas Background', hint: 'Page background (light mode)' },
  { key: 'stripBgColor', label: 'Muted Strip', hint: 'Trust bar & secondary bands' },
];

export function BrandThemeEditor({ company, onSaveTheme }: BrandThemeEditorProps) {
  const initialTheme = normalizeCompanyTheme(company.brandTheme);
  const [draft, setDraft] = useState<CompanyBrandTheme>(initialTheme);
  const [hexInputs, setHexInputs] = useState<Record<ColorFieldKey, string>>({
    primaryColor: initialTheme.primaryColor,
    secondaryColor: initialTheme.secondaryColor,
    accentBgColor: initialTheme.accentBgColor,
    surfaceBgColor: initialTheme.surfaceBgColor,
    stripBgColor: initialTheme.stripBgColor,
  });

  const [siteUrlInput, setSiteUrlInput] = useState(initialTheme.websiteUrl);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [extractedSwatches, setExtractedSwatches] = useState<string[]>([]);
  const [swatchTarget, setSwatchTarget] = useState<ColorFieldKey>('primaryColor');

  const [livePreviewEnabled, setLivePreviewEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Sync draft when switching companies
  useEffect(() => {
    const next = normalizeCompanyTheme(company.brandTheme);
    setDraft(next);
    setSiteUrlInput(next.websiteUrl);
    setHexInputs({
      primaryColor: next.primaryColor,
      secondaryColor: next.secondaryColor,
      accentBgColor: next.accentBgColor,
      surfaceBgColor: next.surfaceBgColor,
      stripBgColor: next.stripBgColor,
    });
    setExtractedSwatches([]);
    setImportError(null);
    setImportNotice(null);
    setSavedMsg(null);
    setSaveError(null);
  }, [company.id, company.brandTheme]);

  // Apply live preview cleanly on the document while editing, and restore saved theme on unmount
  useEffect(() => {
    if (!livePreviewEnabled) {
      applyCompanyThemeToDocument(company.brandTheme, false);
      return;
    }
    applyCompanyThemeToDocument(draft, false);
    return () => {
      applyCompanyThemeToDocument(company.brandTheme, false);
    };
  }, [draft, livePreviewEnabled, company.brandTheme]);

  const setColorField = (key: ColorFieldKey, value: string) => {
    setHexInputs((prev) => ({ ...prev, [key]: value }));
    const cleaned = value.trim().toLowerCase();
    if (HEX_COLOR_PATTERN.test(cleaned)) {
      setDraft((prev) => ({ ...prev, [key]: cleaned }));
      setSavedMsg(null);
    }
  };

  const applySwatch = (hex: string) => {
    const normalized = normalizeHex(hex, draft[swatchTarget]);
    setDraft((prev) => ({ ...prev, [swatchTarget]: normalized }));
    setHexInputs((prev) => ({ ...prev, [swatchTarget]: normalized }));
    setSavedMsg(null);
  };

  const applyPreset = (presetTheme: Omit<CompanyBrandTheme, 'websiteUrl' | 'logoUrl' | 'tagline'>) => {
    setDraft((prev) => ({ ...prev, ...presetTheme }));
    setHexInputs({
      primaryColor: presetTheme.primaryColor,
      secondaryColor: presetTheme.secondaryColor,
      accentBgColor: presetTheme.accentBgColor,
      surfaceBgColor: presetTheme.surfaceBgColor,
      stripBgColor: presetTheme.stripBgColor,
    });
    setSavedMsg(null);
  };

  const handleImportFromWebsite = async () => {
    if (!siteUrlInput.trim()) {
      setImportError('Enter your company website URL first (e.g. https://yourcompany.co.za).');
      return;
    }
    setImporting(true);
    setImportError(null);
    setImportNotice(null);
    try {
      const res = await extractThemeFromWebsite(siteUrlInput.trim());
      const merged = normalizeCompanyTheme({
        ...res.suggestedTheme,
        websiteUrl: res.websiteUrl,
        logoUrl: res.suggestedTheme.logoUrl || draft.logoUrl,
        tagline: res.suggestedTheme.tagline || draft.tagline,
      });
      setDraft(merged);
      setSiteUrlInput(res.websiteUrl);
      setHexInputs({
        primaryColor: merged.primaryColor,
        secondaryColor: merged.secondaryColor,
        accentBgColor: merged.accentBgColor,
        surfaceBgColor: merged.surfaceBgColor,
        stripBgColor: merged.stripBgColor,
      });
      setExtractedSwatches(res.extractedSwatches);
      setSavedMsg(null);

      const details: string[] = [];
      if (res.extractedSwatches.length > 0) {
        details.push(`${res.extractedSwatches.length} color swatches`);
      }
      if (res.detectedFontName) {
        details.push(`font match (${res.detectedFontName})`);
      }
      if (res.suggestedTheme.logoUrl) {
        details.push('logo');
      }
      setImportNotice(
        details.length > 0
          ? `Imported ${details.join(', ')} from ${res.websiteUrl}. Review and click Save Theme to persist.`
          : `Reached ${res.websiteUrl}. No strong brand colors found—pick a preset or adjust swatches below.`,
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to extract website theme.');
    } finally {
      setImporting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    setSavedMsg(null);
    try {
      const payload = normalizeCompanyTheme({
        ...draft,
        websiteUrl: siteUrlInput.trim() || draft.websiteUrl,
      });
      await onSaveTheme(payload);
      applyCompanyThemeToDocument(payload, true);
      setSavedMsg(`Brand theme saved for ${company.name}.`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save brand theme.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraft(DEFAULT_COMPANY_THEME);
    setSiteUrlInput('');
    setHexInputs({
      primaryColor: DEFAULT_COMPANY_THEME.primaryColor,
      secondaryColor: DEFAULT_COMPANY_THEME.secondaryColor,
      accentBgColor: DEFAULT_COMPANY_THEME.accentBgColor,
      surfaceBgColor: DEFAULT_COMPANY_THEME.surfaceBgColor,
      stripBgColor: DEFAULT_COMPANY_THEME.stripBgColor,
    });
    setExtractedSwatches([]);
    setImportNotice(null);
    setImportError(null);
    setSavedMsg(null);
  };

  const isDirty =
    JSON.stringify(normalizeCompanyTheme(draft)) !==
    JSON.stringify(normalizeCompanyTheme(company.brandTheme));

  const previewFg = getReadableForeground(draft.primaryColor);
  const btnContrast = contrastRatio(draft.primaryColor, previewFg);
  const previewFont = FONT_PAIRING_META[draft.fontPairing];
  const previewCorner = CORNER_STYLE_META[draft.cornerStyle];

  return (
    <section
      id="brand-theme"
      className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-6 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-stone-200 dark:border-[#222C24] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 bnb-text-primary shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Company Website Theme &amp; Branding
            </h2>
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Customize colors, typography, corners, and logo to match <strong>{company.name}</strong>&rsquo;s website design. Saved per company workspace.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700 dark:text-stone-300 cursor-pointer shrink-0 select-none">
          <input
            type="checkbox"
            checked={livePreviewEnabled}
            onChange={(e) => setLivePreviewEnabled(e.target.checked)}
            className="w-4 h-4 rounded accent-[var(--bnb-primary)]"
          />
          <span>Preview live in app</span>
        </label>
      </div>

      {/* Step 1: Import from Website URL */}
      <div className="rounded-xl border border-stone-200 dark:border-[#222C24] bnb-bg-strip p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
          <Globe className="w-3.5 h-3.5 bnb-text-primary shrink-0" aria-hidden="true" />
          <span>Import Palette &amp; Style from Company Website</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="url"
            maxLength={VALIDATION_LIMITS.websiteUrlMax}
            value={siteUrlInput}
            onChange={(e) => {
              setSiteUrlInput(e.target.value);
              setDraft((prev) => ({ ...prev, websiteUrl: e.target.value }));
              setImportError(null);
            }}
            placeholder="https://www.yourcompany.co.za"
            className="flex-1 min-w-0 px-3 py-2 text-sm bg-white dark:bg-[#0D110E] border border-stone-200 dark:border-[#263228] rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
          />
          <button
            type="button"
            onClick={handleImportFromWebsite}
            disabled={importing}
            className="bnb-btn-primary inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {importing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{importing ? 'Scanning Website...' : 'Import from Website'}</span>
          </button>
        </div>

        {importError && (
          <p className="text-xs text-red-600 dark:text-red-400" role="alert">
            {importError}
          </p>
        )}
        {importNotice && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-start gap-1.5" role="status">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{importNotice}</span>
          </p>
        )}

        {extractedSwatches.length > 0 && (
          <div className="pt-2 border-t border-stone-200/80 dark:border-[#222C24] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600 dark:text-stone-400">
              <span>Click any detected website swatch to assign it to:</span>
              <select
                value={swatchTarget}
                onChange={(e) => setSwatchTarget(e.target.value as ColorFieldKey)}
                aria-label="Target color role for detected swatch"
                className="px-2 py-1 text-[11px] font-medium rounded border border-stone-300 dark:border-[#2C3A2F] bg-white dark:bg-[#0D110E] text-slate-900 dark:text-stone-100"
              >
                {COLOR_FIELDS.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              {extractedSwatches.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => applySwatch(hex)}
                  title={`Apply ${hex} to ${swatchTarget}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-stone-300 dark:border-[#2C3A2F] bg-white dark:bg-[#0D110E] hover:border-slate-500 text-[11px] font-mono text-slate-800 dark:text-stone-200 transition-colors"
                >
                  <span
                    className="w-3.5 h-3.5 rounded-sm border border-black/15 shrink-0"
                    style={{ backgroundColor: hex }}
                  />
                  <span>{hex}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Step 2: Quick Website Style Presets */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
          Starter Brand Presets
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {THEME_PRESETS.map((preset) => {
            const isActive =
              draft.primaryColor === preset.theme.primaryColor &&
              draft.secondaryColor === preset.theme.secondaryColor &&
              draft.fontPairing === preset.theme.fontPairing;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.theme)}
                className={`text-left p-3 rounded-lg border transition-colors ${
                  isActive
                    ? 'border-[var(--bnb-primary)] bg-[var(--bnb-primary-soft)] dark:bg-[#1A261D]'
                    : 'border-stone-200 dark:border-[#222C24] hover:border-stone-400 dark:hover:border-stone-600'
                }`}
              >
                <div className="flex items-center gap-1.5 mb-2">
                  <span
                    className="w-4 h-4 rounded-sm border border-black/10"
                    style={{ backgroundColor: preset.theme.primaryColor }}
                  />
                  <span
                    className="w-4 h-4 rounded-sm border border-black/10"
                    style={{ backgroundColor: preset.theme.secondaryColor }}
                  />
                  <span
                    className="w-4 h-4 rounded-sm border border-black/10"
                    style={{ backgroundColor: preset.theme.accentBgColor }}
                  />
                </div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">
                  {preset.label}
                </p>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 line-clamp-1">
                  {preset.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 3: Manual Color Palette */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
            Brand Color Tokens
          </h3>
          {btnContrast < 4.5 && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Button contrast ratio is {btnContrast.toFixed(1)}:1 (aim for 4.5:1+)</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {COLOR_FIELDS.map((field) => (
            <div
              key={field.key}
              className="rounded-lg border border-stone-200 dark:border-[#222C24] p-3 space-y-2"
            >
              <div>
                <label
                  htmlFor={`theme-${field.key}`}
                  className="block text-xs font-medium text-slate-900 dark:text-stone-100"
                >
                  {field.label}
                </label>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">{field.hint}</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id={`theme-${field.key}`}
                  type="color"
                  value={draft[field.key]}
                  onChange={(e) => setColorField(field.key, e.target.value)}
                  className="w-9 h-9 rounded-md border border-stone-300 dark:border-[#2C3A2F] cursor-pointer bg-transparent p-0.5 shrink-0"
                />
                <input
                  type="text"
                  aria-label={`${field.label} hex code`}
                  maxLength={7}
                  value={hexInputs[field.key]}
                  onChange={(e) => setColorField(field.key, e.target.value)}
                  onBlur={() =>
                    setHexInputs((prev) => ({
                      ...prev,
                      [field.key]: draft[field.key],
                    }))
                  }
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-stone-50 dark:bg-[#0D110E] border border-stone-200 dark:border-[#263228] rounded-md text-slate-900 dark:text-stone-100 uppercase"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Step 4: Typography, Corners, Mode & Brand Identity */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
            <Type className="w-3.5 h-3.5 bnb-text-primary shrink-0" aria-hidden="true" />
            <span>Typography &amp; Geometry</span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="theme-font" className="block text-xs font-medium text-stone-700 dark:text-stone-300">
              Font Pairing
            </label>
            <select
              id="theme-font"
              value={draft.fontPairing}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, fontPairing: e.target.value as ThemeFontPairing }));
                setSavedMsg(null);
              }}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0D110E] border border-stone-200 dark:border-[#263228] rounded-lg text-slate-900 dark:text-white"
            >
              {(Object.keys(FONT_PAIRING_META) as ThemeFontPairing[]).map((key) => (
                <option key={key} value={key}>
                  {FONT_PAIRING_META[key].label} — {FONT_PAIRING_META[key].sample}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                Corner Style
              </span>
              <div className="flex gap-1.5">
                {(['sharp', 'rounded', 'pill'] as ThemeCornerStyle[]).map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => {
                      setDraft((prev) => ({ ...prev, cornerStyle: style }));
                      setSavedMsg(null);
                    }}
                    className={`flex-1 py-1.5 text-[11px] font-medium border rounded-md transition-colors ${
                      draft.cornerStyle === style
                        ? 'bnb-btn-primary border-transparent'
                        : 'border-stone-200 dark:border-[#263228] text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-[#1A241C]'
                    }`}
                  >
                    {CORNER_STYLE_META[style].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="theme-mode" className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                Default Mode
              </label>
              <select
                id="theme-mode"
                value={draft.defaultMode}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, defaultMode: e.target.value as ThemeDefaultMode }));
                  setSavedMsg(null);
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0D110E] border border-stone-200 dark:border-[#263228] rounded-md text-slate-900 dark:text-white"
              >
                <option value="system">User Toggle</option>
                <option value="light">Always Light</option>
                <option value="dark">Always Dark</option>
              </select>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <p className="text-xs font-semibold text-slate-900 dark:text-white">
            Custom Logo &amp; Tagline
          </p>

          <div className="space-y-1.5">
            <label htmlFor="theme-logo" className="block text-xs font-medium text-stone-700 dark:text-stone-300">
              Website Logo URL (https://...)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="theme-logo"
                type="url"
                maxLength={VALIDATION_LIMITS.logoUrlMax}
                value={draft.logoUrl}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, logoUrl: e.target.value }));
                  setSavedMsg(null);
                }}
                placeholder="https://yourcompany.co.za/logo.png"
                className="flex-1 min-w-0 px-3 py-2 text-xs bg-white dark:bg-[#0D110E] border border-stone-200 dark:border-[#263228] rounded-lg text-slate-900 dark:text-white"
              />
              {draft.logoUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft((prev) => ({ ...prev, logoUrl: '' }));
                    setSavedMsg(null);
                  }}
                  className="px-2.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#263228] text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-[#1A241C]"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="theme-tagline" className="block text-xs font-medium text-stone-700 dark:text-stone-300">
              Brand Tagline
            </label>
            <input
              id="theme-tagline"
              type="text"
              maxLength={VALIDATION_LIMITS.taglineMax}
              value={draft.tagline}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, tagline: e.target.value }));
                setSavedMsg(null);
              }}
              placeholder="Short website tagline shown in branded previews"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0D110E] border border-stone-200 dark:border-[#263228] rounded-lg text-slate-900 dark:text-white"
            />
          </div>
        </div>
      </div>

      {/* Step 5: Live Brand Card Preview */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold text-slate-900 dark:text-white">
          Live Brand Preview
        </p>
        <div
          className="border border-stone-200 dark:border-[#222C24] overflow-hidden"
          style={{
            backgroundColor: draft.surfaceBgColor,
            borderRadius: previewCorner.cardRadius,
            fontFamily: previewFont.sans,
          }}
        >
          {/* Mini Header */}
          <div className="bg-white/95 px-4 py-3 border-b border-black/10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <BrandMark className="w-6 h-6" logoUrl={draft.logoUrl} alt={`${company.name} logo`} />
              <span
                className="text-sm font-bold text-slate-900 truncate"
                style={{ fontFamily: previewFont.display }}
              >
                {company.name}
              </span>
            </div>
            <span
              className="px-3 py-1 text-[11px] font-semibold shrink-0"
              style={{
                backgroundColor: draft.primaryColor,
                color: previewFg,
                borderRadius: previewCorner.buttonRadius,
              }}
            >
              Get a Quote
            </span>
          </div>

          {/* Mini Content Row */}
          <div className="p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch">
            <div
              className="sm:col-span-7 p-4 border"
              style={{
                backgroundColor: draft.accentBgColor,
                borderColor: mixHex(draft.accentBgColor, '#000000', 0.1),
                borderRadius: previewCorner.cardRadius,
              }}
            >
              <p
                className="text-base font-bold text-slate-900 leading-tight"
                style={{ fontFamily: previewFont.display }}
              >
                Brand-Aligned Workspace
              </p>
              <p className="text-[11px] text-slate-700 mt-1 leading-relaxed">
                {draft.tagline || 'Custom palette, logo, and typography applied across your company workspace.'}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: draft.secondaryColor }}
                />
                <span className="text-[11px] font-semibold text-slate-800">
                  {previewFont.label}
                </span>
              </div>
            </div>

            <div
              className="sm:col-span-5 p-4 border border-black/10 flex flex-col justify-between gap-3"
              style={{
                backgroundColor: draft.stripBgColor,
                borderRadius: previewCorner.cardRadius,
              }}
            >
              <div className="space-y-1">
                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-600">
                  Active Backlog
                </p>
                <p
                  className="text-lg font-bold text-slate-900 tabular-nums"
                  style={{ fontFamily: previewFont.display }}
                >
                  R 14 350 000
                </p>
              </div>
              <div className="h-1.5 w-full bg-black/10 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{ width: '68%', backgroundColor: draft.primaryColor }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-stone-200 dark:border-[#222C24]">
        <div className="min-h-[18px]">
          {saveError && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {saveError}
            </p>
          )}
          {savedMsg && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5" role="status">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{savedMsg}</span>
            </p>
          )}
          {!savedMsg && !saveError && isDirty && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Unsaved theme changes — click Save Brand Theme to apply permanently.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-300 dark:border-[#2C3A2F] text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-[#1A241C] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Default</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="bnb-btn-primary inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-60"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{saving ? 'Saving Theme...' : 'Save Brand Theme'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
