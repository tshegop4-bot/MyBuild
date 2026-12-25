import {
  CompanyBrandTheme,
  ThemeCornerStyle,
  ThemeDefaultMode,
  ThemeFontPairing,
} from '../types/crm';

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const DEFAULT_COMPANY_THEME: CompanyBrandTheme = {
  websiteUrl: '',
  logoUrl: '',
  primaryColor: '#26532b',
  secondaryColor: '#5ea329',
  accentBgColor: '#cdd6c5',
  surfaceBgColor: '#faf9f6',
  stripBgColor: '#f4f3ee',
  fontPairing: 'jakarta-dm',
  cornerStyle: 'rounded',
  defaultMode: 'system',
  tagline: 'Building a greener future, one structure at a time.',
};

export interface ThemePreset {
  id: string;
  label: string;
  description: string;
  theme: Omit<CompanyBrandTheme, 'websiteUrl' | 'logoUrl' | 'tagline'>;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'build-bloom',
    label: 'Build & Bloom Forest',
    description: 'Sustainable forest green, leaf, and warm stone',
    theme: {
      primaryColor: '#26532b',
      secondaryColor: '#5ea329',
      accentBgColor: '#cdd6c5',
      surfaceBgColor: '#faf9f6',
      stripBgColor: '#f4f3ee',
      fontPairing: 'jakarta-dm',
      cornerStyle: 'rounded',
      defaultMode: 'system',
    },
  },
  {
    id: 'steel-civil',
    label: 'Steel & Slate Civil',
    description: 'Industrial navy, structural steel blue, crisp white',
    theme: {
      primaryColor: '#1e3a5f',
      secondaryColor: '#2b7cb3',
      accentBgColor: '#d6e2ec',
      surfaceBgColor: '#f8fafc',
      stripBgColor: '#eef2f6',
      fontPairing: 'industrial-grotesk',
      cornerStyle: 'sharp',
      defaultMode: 'system',
    },
  },
  {
    id: 'terracotta-stone',
    label: 'Terracotta & Sandstone',
    description: 'Warm architectural clay, bronze, and limestone',
    theme: {
      primaryColor: '#8c3b24',
      secondaryColor: '#c46f38',
      accentBgColor: '#e6d3c5',
      surfaceBgColor: '#fbf8f4',
      stripBgColor: '#f3ece4',
      fontPairing: 'editorial-serif',
      cornerStyle: 'rounded',
      defaultMode: 'system',
    },
  },
  {
    id: 'solar-amber',
    label: 'Solar Charcoal & Amber',
    description: 'High-contrast graphite with renewable energy gold',
    theme: {
      primaryColor: '#1f2937',
      secondaryColor: '#d97706',
      accentBgColor: '#ece4d0',
      surfaceBgColor: '#fafaf9',
      stripBgColor: '#f3f2ee',
      fontPairing: 'industrial-grotesk',
      cornerStyle: 'sharp',
      defaultMode: 'system',
    },
  },
  {
    id: 'coastal-marine',
    label: 'Coastal Teal & Mist',
    description: 'Clean deep teal, seafoam accents, pale canvas',
    theme: {
      primaryColor: '#0f4c5c',
      secondaryColor: '#1b9aaa',
      accentBgColor: '#cfe2e4',
      surfaceBgColor: '#f7fbfb',
      stripBgColor: '#ecf3f4',
      fontPairing: 'inter-clean',
      cornerStyle: 'pill',
      defaultMode: 'system',
    },
  },
  {
    id: 'monochrome-arch',
    label: 'Monochrome Architect',
    description: 'Minimalist obsidian ink, cool stone, neutral studio',
    theme: {
      primaryColor: '#18181b',
      secondaryColor: '#52525b',
      accentBgColor: '#e4e4e7',
      surfaceBgColor: '#fafafa',
      stripBgColor: '#f4f4f5',
      fontPairing: 'inter-clean',
      cornerStyle: 'sharp',
      defaultMode: 'system',
    },
  },
];

export const FONT_PAIRING_META: Record<
  ThemeFontPairing,
  {
    label: string;
    sample: string;
    display: string;
    sans: string;
    googleFontsUrl?: string;
  }
> = {
  'jakarta-dm': {
    label: 'Plus Jakarta + DM Sans',
    sample: 'Modern architectural',
    display: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
    sans: "'DM Sans', system-ui, -apple-system, sans-serif",
  },
  'inter-clean': {
    label: 'Inter Clean',
    sample: 'Crisp corporate SaaS',
    display: "'Inter', system-ui, -apple-system, sans-serif",
    sans: "'Inter', system-ui, -apple-system, sans-serif",
    googleFontsUrl: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap',
  },
  'editorial-serif': {
    label: 'Fraunces + DM Sans',
    sample: 'Premium design-build',
    display: "'Fraunces', Georgia, serif",
    sans: "'DM Sans', system-ui, -apple-system, sans-serif",
    googleFontsUrl:
      'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&display=swap',
  },
  'industrial-grotesk': {
    label: 'Space Grotesk + Inter',
    sample: 'Civil & engineering',
    display: "'Space Grotesk', system-ui, sans-serif",
    sans: "'Inter', system-ui, -apple-system, sans-serif",
    googleFontsUrl:
      'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap',
  },
};

export const CORNER_STYLE_META: Record<
  ThemeCornerStyle,
  { label: string; buttonRadius: string; cardRadius: string }
> = {
  sharp: { label: 'Sharp', buttonRadius: '0.25rem', cardRadius: '0.375rem' },
  rounded: { label: 'Rounded', buttonRadius: '0.5rem', cardRadius: '0.75rem' },
  pill: { label: 'Soft', buttonRadius: '9999px', cardRadius: '1rem' },
};

const ACTIVE_THEME_STORAGE_KEY = 'buildnbloom_active_theme';

export function normalizeHex(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim().toLowerCase();
  if (HEX_COLOR_PATTERN.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return fallback;
}

export function normalizeCompanyTheme(
  raw?: Partial<CompanyBrandTheme> | null,
): CompanyBrandTheme {
  const validFonts: ThemeFontPairing[] = [
    'jakarta-dm',
    'inter-clean',
    'editorial-serif',
    'industrial-grotesk',
  ];
  const validCorners: ThemeCornerStyle[] = ['sharp', 'rounded', 'pill'];
  const validModes: ThemeDefaultMode[] = ['system', 'light', 'dark'];

  const safeUrl = (val: string | undefined, max: number) => {
    const t = (val || '').trim().slice(0, max);
    if (!t) return '';
    if (t.startsWith('https://') || t.startsWith('http://') || t.startsWith('/')) return t;
    return '';
  };

  return {
    websiteUrl: safeUrl(raw?.websiteUrl, 240),
    logoUrl: safeUrl(raw?.logoUrl, 300),
    primaryColor: normalizeHex(raw?.primaryColor, DEFAULT_COMPANY_THEME.primaryColor),
    secondaryColor: normalizeHex(raw?.secondaryColor, DEFAULT_COMPANY_THEME.secondaryColor),
    accentBgColor: normalizeHex(raw?.accentBgColor, DEFAULT_COMPANY_THEME.accentBgColor),
    surfaceBgColor: normalizeHex(raw?.surfaceBgColor, DEFAULT_COMPANY_THEME.surfaceBgColor),
    stripBgColor: normalizeHex(raw?.stripBgColor, DEFAULT_COMPANY_THEME.stripBgColor),
    fontPairing: validFonts.includes(raw?.fontPairing as ThemeFontPairing)
      ? (raw!.fontPairing as ThemeFontPairing)
      : DEFAULT_COMPANY_THEME.fontPairing,
    cornerStyle: validCorners.includes(raw?.cornerStyle as ThemeCornerStyle)
      ? (raw!.cornerStyle as ThemeCornerStyle)
      : DEFAULT_COMPANY_THEME.cornerStyle,
    defaultMode: validModes.includes(raw?.defaultMode as ThemeDefaultMode)
      ? (raw!.defaultMode as ThemeDefaultMode)
      : DEFAULT_COMPANY_THEME.defaultMode,
    tagline: (raw?.tagline ?? DEFAULT_COMPANY_THEME.tagline).trim().slice(0, 140),
  };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHex(hex, '#26532b').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`;
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex(
    a.r + (b.r - a.r) * w,
    a.g + (b.g - a.g) * w,
    a.b + (b.b - a.b) * w,
  );
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

export function getReadableForeground(bgHex: string): string {
  const onWhite = contrastRatio(bgHex, '#ffffff');
  const onDark = contrastRatio(bgHex, '#111827');
  return onWhite >= onDark ? '#ffffff' : '#111827';
}

export function ensureGoogleFontLoaded(fontPairing: ThemeFontPairing): void {
  if (typeof document === 'undefined') return;
  const meta = FONT_PAIRING_META[fontPairing];
  if (!meta.googleFontsUrl) return;
  const linkId = `bnb-font-${fontPairing}`;
  if (document.getElementById(linkId)) return;
  const link = document.createElement('link');
  link.id = linkId;
  link.rel = 'stylesheet';
  link.href = meta.googleFontsUrl;
  document.head.appendChild(link);
}

export function applyCompanyThemeToDocument(
  rawTheme?: Partial<CompanyBrandTheme> | null,
  persistCache = true,
): CompanyBrandTheme {
  const theme = normalizeCompanyTheme(rawTheme);
  if (typeof document === 'undefined') return theme;

  const root = document.documentElement;
  const primaryFg = getReadableForeground(theme.primaryColor);
  const primaryHover =
    relativeLuminance(theme.primaryColor) > 0.35
      ? mixHex(theme.primaryColor, '#000000', 0.14)
      : mixHex(theme.primaryColor, '#000000', 0.2);
  const primaryDark =
    relativeLuminance(theme.primaryColor) < 0.08
      ? mixHex(theme.primaryColor, '#ffffff', 0.26)
      : mixHex(theme.primaryColor, '#ffffff', 0.16);
  const primaryTextOnLight =
    contrastRatio(theme.primaryColor, '#ffffff') >= 4.2
      ? theme.primaryColor
      : mixHex(theme.primaryColor, '#000000', 0.35);
  const primaryTextOnDark =
    contrastRatio(theme.primaryColor, '#121713') >= 4.5
      ? theme.primaryColor
      : mixHex(
          contrastRatio(theme.secondaryColor, '#121713') >= 4.2
            ? theme.secondaryColor
            : theme.primaryColor,
          '#ffffff',
          contrastRatio(theme.secondaryColor, '#121713') >= 4.2 ? 0.2 : 0.45,
        );
  const accentDarkBg = mixHex(theme.primaryColor, '#0e1410', 0.8);
  const accentBorder = mixHex(theme.accentBgColor, '#000000', 0.08);
  const primarySoftTint = mixHex(theme.primaryColor, '#ffffff', 0.9);
  const primarySoftBorder = mixHex(theme.primaryColor, '#ffffff', 0.68);
  const fontMeta = FONT_PAIRING_META[theme.fontPairing];
  const cornerMeta = CORNER_STYLE_META[theme.cornerStyle];

  root.style.setProperty('--bnb-primary', theme.primaryColor);
  root.style.setProperty('--bnb-primary-hover', primaryHover);
  root.style.setProperty('--bnb-primary-fg', primaryFg);
  root.style.setProperty('--bnb-primary-dark', primaryDark);
  root.style.setProperty('--bnb-primary-text', primaryTextOnLight);
  root.style.setProperty('--bnb-primary-text-dark', primaryTextOnDark);
  root.style.setProperty('--bnb-primary-soft', primarySoftTint);
  root.style.setProperty('--bnb-primary-soft-border', primarySoftBorder);
  root.style.setProperty('--bnb-secondary', theme.secondaryColor);
  root.style.setProperty('--bnb-accent-panel', theme.accentBgColor);
  root.style.setProperty('--bnb-accent-panel-border', accentBorder);
  root.style.setProperty('--bnb-accent-panel-dark', accentDarkBg);
  root.style.setProperty('--bnb-surface', theme.surfaceBgColor);
  root.style.setProperty('--bnb-strip', theme.stripBgColor);
  root.style.setProperty('--font-display', fontMeta.display);
  root.style.setProperty('--font-sans', fontMeta.sans);
  root.style.setProperty('--bnb-radius-btn', cornerMeta.buttonRadius);
  root.style.setProperty('--bnb-radius-card', cornerMeta.cardRadius);

  ensureGoogleFontLoaded(theme.fontPairing);

  if (persistCache) {
    try {
      localStorage.setItem(ACTIVE_THEME_STORAGE_KEY, JSON.stringify(theme));
    } catch {
      // Ignore storage errors
    }
  }

  return theme;
}

export function loadCachedCompanyTheme(): CompanyBrandTheme {
  try {
    const raw = localStorage.getItem(ACTIVE_THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_COMPANY_THEME;
    return normalizeCompanyTheme(JSON.parse(raw) as Partial<CompanyBrandTheme>);
  } catch {
    return DEFAULT_COMPANY_THEME;
  }
}
