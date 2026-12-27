import 'dotenv/config';
import dns from 'dns/promises';
import express from 'express';
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';
import { requireAuth } from './src/middleware/auth.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI Tender Intelligence.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}


function isDailyQuotaExhausted(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('perday') ||
    msg.includes('per_day') ||
    msg.includes('requests per day') ||
    msg.includes('generaterequestsperday')
  );
}

function isTransientError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (isDailyQuotaExhausted(err)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed') ||
    msg.includes('rate limit')
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3, baseDelayMs = 450): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === maxAttempts || !isTransientError(err)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 150);
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** (attempt - 1) + jitter));
    }
  }
  throw lastErr;
}

const DEFAULT_TEXT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-helium',
] as const;

async function generateContentWithFallback(
  ai: GoogleGenAI,
  params: {
    contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
    config?: Parameters<GoogleGenAI['models']['generateContent']>[0]['config'];
    models?: readonly string[];
    label?: string;
  },
) {
  const models = params.models || DEFAULT_TEXT_MODELS;
  let lastErr: unknown;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      return await withRetry(
        () =>
          ai.models.generateContent({
            model,
            contents: params.contents,
            config: params.config,
          }),
        isDailyQuotaExhausted(lastErr) ? 1 : 2,
      );
    } catch (err) {
      lastErr = err;
      if (i < models.length - 1) {
        const reason = err instanceof Error ? err.message.slice(0, 140) : String(err);
        console.warn(
          `[${params.label || 'AI'}] Model ${model} failed, trying ${models[i + 1]}: ${reason}`,
        );
      }
    }
  }
  throw lastErr;
}

function parseModelJson<T>(rawText: string | undefined): T {
  const trimmed = (rawText || '{}').trim();
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(stripped || '{}') as T;
  } catch {
    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(stripped.slice(start, end + 1)) as T;
    }
    throw new Error('AI response could not be parsed as valid JSON. Please try again.');
  }
}

function getSafeBody(req: express.Request): Record<string, unknown> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  return {};
}

function sendApiError(res: express.Response, err: unknown, fallbackMessage: string): void {
  const message = err instanceof Error ? err.message : fallbackMessage;
  const lower = message.toLowerCase();
  console.error(`[API Error] ${fallbackMessage}:`, message);

  if (lower.includes('gemini_api_key is not configured')) {
    res.status(503).json({ error: message });
    return;
  }
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
    const dailyExceeded = isDailyQuotaExhausted(err);
    res.status(429).json({
      error: dailyExceeded
        ? 'Daily AI free-tier request quota has been reached for today. Please retry after quota resets or check your billing plan.'
        : 'AI service is temporarily rate-limited. Please wait a moment and retry.',
    });
    return;
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('aborted')) {
    res.status(504).json({
      error: 'The request timed out while waiting for the AI service. Please try again.',
    });
    return;
  }
  if (lower.includes('could not be parsed as valid json') || lower.includes('unexpected token')) {
    res.status(502).json({
      error: 'Received an incomplete response from the AI service. Please retry.',
    });
    return;
  }
  if (lower.includes('fetch failed') || lower.includes('503') || lower.includes('502')) {
    res.status(502).json({
      error: 'Upstream service is temporarily unavailable. Please retry in a moment.',
    });
    return;
  }
  res.status(500).json({ error: message || fallbackMessage });
}

// =========================================================
// OCDS Feed Helpers (Official National Treasury South Africa)
// =========================================================
interface OcdsDocumentRaw {
  id?: string;
  title?: string;
  url?: string;
  format?: string;
}

interface OcdsReleaseRaw {
  ocid?: string;
  date?: string;
  tender?: {
    id?: string;
    title?: string;
    description?: string;
    status?: string;
    mainProcurementCategory?: string;
    additionalProcurementCategories?: string[];
    procurementMethod?: string;
    procurementMethodDetails?: string;
    value?: { amount?: number; currency?: string };
    tenderPeriod?: { startDate?: string; endDate?: string };
    procuringEntity?: { id?: string; name?: string };
    submissionMethod?: string[];
    submissionMethodDetails?: string;
    documents?: OcdsDocumentRaw[];
  };
  buyer?: { name?: string };
}

function classifyNoticeType(params: {
  procurementMethod?: string;
  procurementMethodDetails?: string;
  title?: string;
  description?: string;
  documentTitles?: string[];
}): 'rfq' | 'tender' {
  const methodDetails = (params.procurementMethodDetails || '').trim().toLowerCase();
  const method = (params.procurementMethod || '').trim().toLowerCase();

  if (/\brequest\s+for\s+quot(?:e|ation)s?\b|\brfq\b|\bquot(?:e|ation)s?\b/.test(methodDetails)) {
    return 'rfq';
  }
  if (
    /\brequest\s+for\s+bid\b|\bopen[- ]?tender\b|\brequest\s+for\s+proposal\b|\brfp\b|\brfb\b|\bcompetitive\s+bidding\b/.test(
      methodDetails,
    )
  ) {
    return 'tender';
  }
  if (method === 'limited' || method === 'direct') {
    const checkText = [params.title || '', ...(params.documentTitles || [])].join(' ');
    if (/\brfq\b|quot(?:e|ation)/i.test(checkText)) return 'rfq';
  }

  const primaryText = [params.title || '', ...(params.documentTitles || [])].join(' ');
  if (
    /\brfq\b|\brequest\s+for\s+quot(?:e|ation)s?\b|\brq[-_\s/]*\d{2,}|req\d{4,}|\bquotations?\b/i.test(
      primaryText,
    )
  ) {
    return 'rfq';
  }

  const desc = params.description || '';
  if (/\brfq\b|\brequest\s+for\s+quot(?:e|ation)s?\b|\brq[-_\s/]*\d{2,}|req\d{4,}/i.test(desc)) {
    return 'rfq';
  }

  return 'tender';
}

const SA_PROVINCES = [
  'Gauteng',
  'Western Cape',
  'KwaZulu-Natal',
  'Eastern Cape',
  'Free State',
  'Limpopo',
  'Mpumalanga',
  'North West',
  'Northern Cape',
];

function inferProvince(text: string): string {
  const lower = text.toLowerCase();
  for (const p of SA_PROVINCES) {
    if (lower.includes(p.toLowerCase())) return p;
  }
  if (
    lower.includes('johannesburg') ||
    lower.includes('pretoria') ||
    lower.includes('tshwane') ||
    lower.includes('ekurhuleni')
  ) {
    return 'Gauteng';
  }
  if (lower.includes('cape town') || lower.includes('saldanha') || lower.includes('stellenbosch')) {
    return 'Western Cape';
  }
  if (lower.includes('durban') || lower.includes('ethekwini') || lower.includes('pietermaritzburg')) {
    return 'KwaZulu-Natal';
  }
  if (lower.includes('gqeberha') || lower.includes('port elizabeth') || lower.includes('east london')) {
    return 'Eastern Cape';
  }
  return 'National';
}

function sanitizeShortStr(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function isoDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

// =========================================================
// Safe Website Theme Extraction Helpers (SSRF-Hardened)
// =========================================================
function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::' || normalized.startsWith('fe80:')) return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(normalized.slice(7));
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Please enter a valid website URL (e.g. https://yourcompany.co.za).');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// website URLs are supported.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('Private or local network URLs cannot be imported.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private IP addresses cannot be imported.');
    }
    return parsed;
  }
  const lookups = await dns.lookup(host, { all: true });
  if (!lookups.length || lookups.some((l) => isPrivateOrReservedIp(l.address))) {
    throw new Error('Target domain resolves to a restricted network address.');
  }
  return parsed;
}

async function safeFetchText(rawUrl: string, maxBytes = 750_000, timeoutMs = 8000): Promise<{ finalUrl: URL; text: string; contentType: string }> {
  let currentUrl = await assertSafePublicUrl(rawUrl);
  for (let hop = 0; hop < 4; hop++) {
    const resp = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'BuildAndBloomThemeImporter/1.0 (+https://buildandbloom.co.za)',
        Accept: 'text/html,text/css,application/xhtml+xml;q=0.9,*/*;q=0.5',
      },
    });
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) throw new Error('Website returned an invalid redirect.');
      currentUrl = await assertSafePublicUrl(new URL(location, currentUrl).toString());
      continue;
    }
    if (!resp.ok) {
      throw new Error(`Website responded with HTTP ${resp.status}.`);
    }
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    const reader = resp.body?.getReader();
    if (!reader) {
      const txt = await resp.text();
      return { finalUrl: currentUrl, text: txt.slice(0, maxBytes), contentType };
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.byteLength;
    }
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel errors
    }
    const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return { finalUrl: currentUrl, text: buf.toString('utf8').slice(0, maxBytes), contentType };
  }
  throw new Error('Too many redirects while loading website.');
}

function normalizeColorToHex(raw: string): string | null {
  const c = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (/^#[0-9a-f]{3}$/.test(c)) {
    return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  }
  const rgbMatch = c.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([0-9.]+))?\s*\)$/);
  if (rgbMatch) {
    const alpha = rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 1;
    if (alpha < 0.5) return null;
    const r = Math.max(0, Math.min(255, Number(rgbMatch[1])));
    const g = Math.max(0, Math.min(255, Number(rgbMatch[2])));
    const b = Math.max(0, Math.min(255, Number(rgbMatch[3])));
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  }
  return null;
}

function colorSaturationAndLightness(hex: string): { sat: number; light: number } {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * light - 1));
  return { sat, light };
}

function blendTowardWhite(hex: string, ratio: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const mix = (v: number) => Math.round(v + (255 - v) * ratio);
  return `#${mix(r).toString(16).padStart(2, '0')}${mix(g).toString(16).padStart(2, '0')}${mix(b).toString(16).padStart(2, '0')}`;
}

function colorDistance(a: string, b: string): number {
  const dr = parseInt(a.slice(1, 3), 16) - parseInt(b.slice(1, 3), 16);
  const dg = parseInt(a.slice(3, 5), 16) - parseInt(b.slice(3, 5), 16);
  const db = parseInt(a.slice(5, 7), 16) - parseInt(b.slice(5, 7), 16);
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapFontHintToPairing(rawFonts: string): {
  pairing: 'jakarta-dm' | 'inter-clean' | 'editorial-serif' | 'industrial-grotesk';
  detectedFontName: string;
} {
  const f = rawFonts.toLowerCase();
  if (/playfair|merriweather|fraunces|lora|libre baskerville|georgia|cormorant|serif/.test(f)) {
    const m = rawFonts.match(/(Playfair Display|Merriweather|Fraunces|Lora|Libre Baskerville|Cormorant Garamond|Georgia)/i);
    return { pairing: 'editorial-serif', detectedFontName: m?.[1] || 'Serif Display' };
  }
  if (/space grotesk|oswald|barlow|rajdhani|bebas|syne|archive|archivo|rubik|ibm plex|roboto condensed/.test(f)) {
    const m = rawFonts.match(/(Space Grotesk|Oswald|Barlow|Rajdhani|Bebas Neue|Syne|Archivo|Rubik|IBM Plex Sans)/i);
    return { pairing: 'industrial-grotesk', detectedFontName: m?.[1] || 'Grotesk Display' };
  }
  if (/jakarta|plus jakarta|dm sans|poppins|montserrat|outfit|manrope/.test(f)) {
    const m = rawFonts.match(/(Plus Jakarta Sans|DM Sans|Poppins|Montserrat|Outfit|Manrope)/i);
    return { pairing: 'jakarta-dm', detectedFontName: m?.[1] || 'Plus Jakarta Sans' };
  }
  if (/inter|roboto|open sans|lato|source sans|nunito|work sans/.test(f)) {
    const m = rawFonts.match(/(Inter|Roboto|Open Sans|Lato|Source Sans|Nunito|Work Sans)/i);
    return { pairing: 'inter-clean', detectedFontName: m?.[1] || 'Inter' };
  }
  return { pairing: 'jakarta-dm', detectedFontName: '' };
}

// =========================================================
// Express Application
// =========================================================
async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'build-and-bloom-tender-api' });
  });

  // =========================================================
  // Per-Company Website Theme Extractor
  // =========================================================
  app.post('/api/theme/extract', requireAuth, async (req, res) => {
    const rawUrl = sanitizeShortStr((req.body as { websiteUrl?: unknown })?.websiteUrl, 240);
    if (!rawUrl) {
      res.status(400).json({ error: 'Please enter a website URL to import.' });
      return;
    }

    try {
      const { finalUrl, text: html } = await safeFetchText(rawUrl, 750_000, 8000);

      // Extract metadata
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const siteTitle = decodeHtmlEntities(titleMatch?.[1] || '').slice(0, 120);

      const descMatch =
        html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i) ||
        html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
      const description = decodeHtmlEntities(descMatch?.[1] || '').slice(0, 140);

      const themeColorMatch =
        html.match(/<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']theme-color["']/i);
      const metaThemeHex = themeColorMatch?.[1] ? normalizeColorToHex(themeColorMatch[1]) : null;

      // Candidate logo URL
      let logoUrl = '';
      const logoImgMatch = html.match(/<img[^>]+(?:alt|class|id|src)=["'][^"']*logo[^"']*["'][^>]*src=["']([^"']+)["']/i) ||
        html.match(/<img[^>]+src=["']([^"']*logo[^"']*)["'][^>]*>/i);
      const iconMatch =
        html.match(/<link[^>]+rel=["'][^"']*apple-touch-icon[^"']*["'][^>]+href=["']([^"']+)["']/i) ||
        html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i);
      const rawLogoCandidate = logoImgMatch?.[1] || iconMatch?.[1] || '';
      if (rawLogoCandidate && !rawLogoCandidate.startsWith('data:')) {
        try {
          const resolvedLogo = new URL(rawLogoCandidate, finalUrl);
          if (resolvedLogo.protocol === 'https:' || resolvedLogo.protocol === 'http:') {
            logoUrl = resolvedLogo.toString().slice(0, 300);
          }
        } catch {
          logoUrl = '';
        }
      }

      // Collect inline styles + up to 2 same-origin stylesheets
      const styleTexts: string[] = [];
      const inlineStyles = html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi);
      for (const m of inlineStyles) {
        if (m[1]) styleTexts.push(m[1].slice(0, 120_000));
      }

      const cssLinks: string[] = [];
      const linkMatches = html.matchAll(/<link[^>]+rel=["'][^"']*stylesheet[^"']*["'][^>]+href=["']([^"']+)["']/gi);
      for (const m of linkMatches) {
        if (cssLinks.length >= 2) break;
        const href = m[1];
        if (!href) continue;
        try {
          const resolved = new URL(href, finalUrl);
          if (resolved.origin === finalUrl.origin) {
            cssLinks.push(resolved.toString());
          }
        } catch {
          // Ignore malformed href
        }
      }

      const fetchedCss = await Promise.all(
        cssLinks.map((cssUrl) =>
          safeFetchText(cssUrl, 300_000, 5000)
            .then((r) => r.text)
            .catch(() => ''),
        ),
      );
      styleTexts.push(...fetchedCss);

      const combinedCss = styleTexts.join('\n');

      // Weight extracted colors
      const scores = new Map<string, number>();
      const addColor = (raw: string, weight: number) => {
        const hex = normalizeColorToHex(raw);
        if (!hex) return;
        const { sat, light } = colorSaturationAndLightness(hex);
        // Filter pure white/black/near-white washes unless heavily featured as brand dark
        if (light > 0.94 || light < 0.04) return;
        const chromaticBoost = sat > 0.25 ? 2.2 : sat > 0.12 ? 1.2 : 0.45;
        scores.set(hex, (scores.get(hex) || 0) + weight * chromaticBoost);
      };

      if (metaThemeHex) addColor(metaThemeHex, 40);

      // Prioritize CSS custom properties mentioning brand/primary/accent
      const varRegex = /--([a-z0-9_-]*(?:primary|brand|accent|theme|main|secondary|highlight)[a-z0-9_-]*)\s*:\s*(#[0-9a-f]{3,6}|rgba?\([^)]+\))/gi;
      for (const m of combinedCss.matchAll(varRegex)) {
        addColor(m[2], 18);
      }

      // Scan general hex and rgb occurrences in CSS + inline HTML attributes
      const sampleCorpus = `${combinedCss.slice(0, 260_000)}\n${html.slice(0, 80_000)}`;
      for (const m of sampleCorpus.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
        addColor(m[0], 1);
      }
      for (const m of sampleCorpus.matchAll(/rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*[0-9.]+)?\s*\)/gi)) {
        addColor(m[0], 1);
      }

      const ranked = Array.from(scores.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([hex]) => hex);

      // Deduplicate visually close swatches
      const swatches: string[] = [];
      for (const hex of ranked) {
        if (swatches.length >= 8) break;
        if (swatches.every((existing) => colorDistance(existing, hex) > 34)) {
          swatches.push(hex);
        }
      }

      const primaryColor = metaThemeHex && swatches.includes(metaThemeHex)
        ? metaThemeHex
        : swatches[0] || '#26532b';
      const secondaryColor =
        swatches.find((c) => c !== primaryColor && colorDistance(c, primaryColor) > 45) ||
        swatches[1] ||
        '#5ea329';
      const accentBgColor = blendTowardWhite(primaryColor, 0.8);
      const stripBgColor = blendTowardWhite(secondaryColor, 0.94);

      // Detect Google Fonts links & CSS font-family rules
      const googleFontHints = Array.from(
        html.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^"'&>]+)/gi),
      )
        .map((m) => decodeURIComponent(m[1]).replace(/\+/g, ' '))
        .join(', ');
      const cssFontHints = Array.from(combinedCss.matchAll(/font-family\s*:\s*([^;}{]{2,120})/gi))
        .slice(0, 12)
        .map((m) => m[1])
        .join(', ');
      const { pairing, detectedFontName } = mapFontHintToPairing(`${googleFontHints}, ${cssFontHints}`);

      res.json({
        websiteUrl: finalUrl.toString().slice(0, 240),
        siteTitle,
        description,
        extractedSwatches: swatches,
        detectedFontName,
        suggestedTheme: {
          websiteUrl: finalUrl.toString().slice(0, 240),
          logoUrl,
          primaryColor,
          secondaryColor,
          accentBgColor,
          surfaceBgColor: '#faf9f6',
          stripBgColor,
          fontPairing: pairing,
          cornerStyle: 'rounded' as const,
          defaultMode: 'system' as const,
          tagline: description || (siteTitle ? `${siteTitle}` : ''),
        },
      });
    } catch (err) {
      res.status(422).json({
        error:
          err instanceof Error
            ? `Could not import website design: ${err.message}`
            : 'Could not import website design. You can still pick a preset or enter brand colors manually.',
      });
    }
  });


  // =========================================================
  // Tender Intelligence AI & OCDS Discovery Endpoints
  // =========================================================

  // 1. Live OCDS Tender Discovery (National Treasury South Africa)
  app.get('/api/tenders/discover', requireAuth, async (req, res) => {
    const keyword = sanitizeShortStr(req.query.keyword, 100).toLowerCase();
    const rawTenderNumber = sanitizeShortStr(req.query.tenderNumber, 80);
    const tenderNumberLower = rawTenderNumber.toLowerCase();
    const normalizeRef = (val: string) => val.toLowerCase().replace(/[^a-z0-9]/g, '');
    const tenderNumberNorm = normalizeRef(rawTenderNumber);
    const keywordNorm = normalizeRef(keyword);
    const provinceFilter = sanitizeShortStr(req.query.province, 40);
    const categoryFilter = sanitizeShortStr(req.query.category, 40).toLowerCase();
    const noticeTypeRaw = sanitizeShortStr(req.query.noticeType, 16).toLowerCase();
    const noticeTypeFilter: 'all' | 'tender' | 'rfq' =
      noticeTypeRaw === 'rfq' || noticeTypeRaw === 'tender' ? noticeTypeRaw : 'all';
    const dateFrom = sanitizeShortStr(req.query.dateFrom, 10) || isoDateOffset(-45);
    const dateTo = sanitizeShortStr(req.query.dateTo, 10) || isoDateOffset(0);
    const pageNumber = Math.max(1, Math.min(20, Number(req.query.pageNumber) || 1));
    const pageSize = Math.max(5, Math.min(60, Number(req.query.pageSize) || 40));

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      res.status(400).json({ error: 'Invalid dateFrom/dateTo format. Use YYYY-MM-DD.' });
      return;
    }

    const CHUNK_SIZE = 10;
    const startOffset = (pageNumber - 1) * pageSize;
    const startChunkPage = Math.floor(startOffset / CHUNK_SIZE) + 1;
    const baseChunkCount = Math.min(6, Math.ceil(pageSize / CHUNK_SIZE));

    const fetchDirectOcdsRelease = async (candidateOcid: string): Promise<OcdsReleaseRaw | null> => {
      try {
        const resp = await fetch(
          `https://ocds-api.etenders.gov.za/api/OCDSReleases/release/${encodeURIComponent(candidateOcid)}`,
          {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(8000),
          },
        );
        if (!resp.ok) return null;
        const json = (await resp.json()) as { releases?: OcdsReleaseRaw[]; ocid?: string; tender?: OcdsReleaseRaw['tender'] };
        if (Array.isArray(json.releases) && json.releases.length > 0) {
          return json.releases[0];
        }
        if (json && json.tender && json.ocid) {
          return json as OcdsReleaseRaw;
        }
        return null;
      } catch {
        return null;
      }
    };

    const fetchOcdsChunk = async (
      pg: number,
      sz: number,
    ): Promise<{ releases: OcdsReleaseRaw[]; publishedDate?: string }> => {
      const url = new URL('https://ocds-api.etenders.gov.za/api/OCDSReleases');
      url.searchParams.set('PageNumber', String(pg));
      url.searchParams.set('PageSize', String(sz));
      url.searchParams.set('dateFrom', dateFrom);
      url.searchParams.set('dateTo', dateTo);

      const resp = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const json = (await resp.json()) as { releases?: OcdsReleaseRaw[]; publishedDate?: string };
      return {
        releases: Array.isArray(json.releases) ? json.releases : [],
        publishedDate: json.publishedDate,
      };
    };

    const fetchChunkWithSplitRetry = async (chunkPage: number) => {
      try {
        return await fetchOcdsChunk(chunkPage, CHUNK_SIZE);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (!msg.includes('HTTP 500')) {
          throw err;
        }
        // National Treasury IIS returns HTTP 500 when a page includes a malformed record.
        // Split the failing 10-item page into two 5-item sub-pages to salvage healthy tenders.
        const subPages = [(chunkPage - 1) * 2 + 1, (chunkPage - 1) * 2 + 2];
        const subSettled = await Promise.allSettled(
          subPages.map((sp) => fetchOcdsChunk(sp, 5)),
        );
        const recovered: OcdsReleaseRaw[] = [];
        let pubDate: string | undefined;
        for (const sub of subSettled) {
          if (sub.status === 'fulfilled') {
            recovered.push(...sub.value.releases);
            if (sub.value.publishedDate) pubDate = sub.value.publishedDate;
          }
        }
        if (recovered.length > 0) {
          return { releases: recovered, publishedDate: pubDate };
        }
        throw err;
      }
    };

    const normalizeRelease = (r: OcdsReleaseRaw) => {
      const t = r.tender!;
      const entityName = t.procuringEntity?.name || r.buyer?.name || 'Public Sector Entity';
      const description = (t.description || '').trim();
      const title = (t.title || t.id || r.ocid || 'Untitled Tender').trim();
      const combined = `${title} ${description} ${entityName} ${t.submissionMethodDetails || ''}`;
      const province = inferProvince(combined);
      const closingDate = (t.tenderPeriod?.endDate || '').slice(0, 10);
      const pubDate = (t.tenderPeriod?.startDate || r.date || '').slice(0, 10);

      const rawDocs = t.documents || [];
      const docs = rawDocs
        .filter((d) => d.url && d.url.startsWith('https://'))
        .slice(0, 6)
        .map((d) => ({
          id: d.id || '',
          title: d.title || 'Procurement Document',
          url: d.url!,
          format: d.format || 'pdf',
        }));

      const procurementMethodDetails = (t.procurementMethodDetails || '').trim();
      const noticeType = classifyNoticeType({
        procurementMethod: t.procurementMethod,
        procurementMethodDetails,
        title,
        description,
        documentTitles: rawDocs.map((d) => d.title || ''),
      });
      const category = (t.mainProcurementCategory || '').trim().toLowerCase() || 'unspecified';

      return {
        ocid: r.ocid || `ocds_${t.id || Date.now()}`,
        tenderId: t.id || r.ocid || '',
        referenceCode: title.slice(0, 64),
        title: description ? description.slice(0, 160) : title.slice(0, 160),
        description: description || title,
        procuringEntity: entityName.slice(0, 140),
        category,
        noticeType,
        procurementMethodDetails: procurementMethodDetails || undefined,
        province,
        closingDate,
        publishedDate: pubDate,
        estimatedValue: Number(t.value?.amount || 0),
        currency: t.value?.currency || 'ZAR',
        submissionMethod:
          (t.submissionMethod || []).join(', ') ||
          t.submissionMethodDetails ||
          'Official eTenders Portal / Bid Box',
        portalUrl: 'https://www.etenders.gov.za/',
        documents: docs,
      };
    };

    const matchesFilters = (item: ReturnType<typeof normalizeRelease>) => {
      if (tenderNumberLower) {
        const refHay = `${item.referenceCode} ${item.tenderId} ${item.ocid} ${item.title} ${item.description}`.toLowerCase();
        const refNormHay = normalizeRef(`${item.referenceCode} ${item.tenderId} ${item.ocid}`);
        const exactSub = refHay.includes(tenderNumberLower);
        const normMatch = tenderNumberNorm.length >= 2 && refNormHay.includes(tenderNumberNorm);
        if (!exactSub && !normMatch) return false;
      }
      if (provinceFilter && provinceFilter !== 'all' && item.province !== provinceFilter) {
        return false;
      }
      if (categoryFilter && categoryFilter !== 'all') {
        if (categoryFilter === 'construction') {
          const hay = `${item.title} ${item.description} ${item.category} ${item.procurementMethodDetails || ''}`.toLowerCase();
          const isConstruction =
            item.category.includes('works') ||
            /construct|build|civil|cidb|road|roof|renovat|fenc|electri|plumb|water|structur|facilit|mainten|repair|retrofit|hvac|paint|floor|paving|streetlight|sewer|drain/.test(
              hay,
            );
          if (!isConstruction) return false;
        } else if (!item.category.includes(categoryFilter)) {
          return false;
        }
      }
      if (keyword) {
        const hay = `${item.referenceCode} ${item.tenderId} ${item.ocid} ${item.title} ${item.description} ${item.procuringEntity} ${item.noticeType} ${item.procurementMethodDetails || ''}`.toLowerCase();
        const normHay = normalizeRef(`${item.referenceCode} ${item.tenderId} ${item.ocid}`);
        if (!hay.includes(keyword) && !(keywordNorm.length >= 3 && normHay.includes(keywordNorm))) {
          return false;
        }
      }
      return true;
    };

    try {
      const seenOcids = new Set<string>();
      const releases: OcdsReleaseRaw[] = [];
      let publishedDate: string | undefined;
      let skippedChunks = 0;
      let firstErrorReason = 'HTTP 500';
      let directHit = false;

      // 1. Direct OCDS release lookup when user searches by OCID or numeric eTenders ID
      if (tenderNumberLower) {
        const candidates: string[] = [];
        if (/^ocds-[a-z0-9_-]+$/i.test(rawTenderNumber)) {
          candidates.push(rawTenderNumber);
        } else if (/^\d{4,10}$/.test(rawTenderNumber)) {
          candidates.push(`ocds-9t57fa-${rawTenderNumber}`);
        }
        for (const cand of candidates) {
          const rel = await fetchDirectOcdsRelease(cand);
          if (rel && rel.tender) {
            const key = rel.ocid || `${rel.tender.id || ''}`;
            if (key && !seenOcids.has(key)) {
              seenOcids.add(key);
              releases.push(rel);
              directHit = true;
            }
          }
        }
      }

      // 2. Fetch batch releases (scan deeper when searching by tender number and no direct hit yet)
      if (!directHit) {
        const runWave = async (chunkPages: number[]) => {
          const settled = await Promise.allSettled(
            chunkPages.map((pg) => fetchChunkWithSplitRetry(pg)),
          );
          for (const result of settled) {
            if (result.status === 'fulfilled') {
              if (result.value.publishedDate) {
                publishedDate = result.value.publishedDate;
              }
              for (const rel of result.value.releases) {
                const key = rel.ocid || `${rel.tender?.id || ''}_${rel.date || ''}`;
                if (key && seenOcids.has(key)) continue;
                if (key) seenOcids.add(key);
                releases.push(rel);
              }
            } else {
              skippedChunks += 1;
              if (result.reason instanceof Error && result.reason.message) {
                firstErrorReason = result.reason.message;
              }
            }
          }
        };

        const wave1 = Array.from({ length: baseChunkCount }, (_, i) => startChunkPage + i);
        await runWave(wave1);

        if (tenderNumberLower) {
          const interimMatches = releases
            .filter((r) => r.tender && (r.tender.title || r.tender.description))
            .map(normalizeRelease)
            .filter(matchesFilters);

          if (interimMatches.length === 0) {
            const wave2 = Array.from({ length: 6 }, (_, i) => startChunkPage + baseChunkCount + i);
            await runWave(wave2);
          }
        }
      }

      if (releases.length === 0 && skippedChunks > 0) {
        res.status(502).json({
          error: `National Treasury OCDS API returned ${firstErrorReason} for all requested batches. Try narrowing your date range or analyze a custom tender below.`,
        });
        return;
      }

      const normalized = releases
        .filter((r) => r.tender && (r.tender.title || r.tender.description))
        .map(normalizeRelease)
        .filter(matchesFilters)
        .sort((a, b) => {
          if (!a.closingDate && !b.closingDate) return 0;
          if (!a.closingDate) return 1;
          if (!b.closingDate) return -1;
          return a.closingDate.localeCompare(b.closingDate);
        });

      const counts = {
        all: normalized.length,
        tenders: normalized.filter((item) => item.noticeType === 'tender').length,
        rfqs: normalized.filter((item) => item.noticeType === 'rfq').length,
      };
      const filteredByNoticeType =
        noticeTypeFilter === 'all'
          ? normalized
          : normalized.filter((item) => item.noticeType === noticeTypeFilter);

      res.json({
        tenders: filteredByNoticeType,
        counts,
        totalRaw: releases.length,
        source: 'ocds-api.etenders.gov.za',
        fetchedAt: publishedDate || new Date().toISOString(),
        ...(skippedChunks > 0
          ? { warning: `Skipped ${skippedChunks} upstream batch(es) that returned HTTP 500 from National Treasury.` }
          : {}),
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? `Unable to reach National Treasury OCDS API (${err.message}).`
            : 'Unable to reach National Treasury OCDS API.',
      });
    }
  });

  // 2. AI Qualification Matching + Deterministic Compliance Verification
  app.post('/api/tenders/evaluate', requireAuth, async (req, res) => {
    const { tender, companyProfile, complianceDocs } = getSafeBody(req) as {
      tender?: Record<string, unknown>;
      companyProfile?: Record<string, unknown>;
      complianceDocs?: Array<{
        docType?: string;
        expirationDate?: string;
        complianceStatus?: string;
        status?: string;
      }>;
    };

    if (!tender || !companyProfile) {
      res.status(400).json({ error: 'Both tender details and companyProfile are required.' });
      return;
    }

    const today = new Date();
    const in30Days = new Date();
    in30Days.setDate(today.getDate() + 30);

    const deterministicAlerts: string[] = [];
    let deterministicReady = true;

    const csdStatus = String(companyProfile.csdStatus || '');
    if (csdStatus !== 'Compliant') {
      deterministicReady = false;
      deterministicAlerts.push(
        `CSD status is "${csdStatus || 'Unverified'}". National Treasury requires active Compliant CSD status.`,
      );
    }

    if (
      typeof companyProfile.directorCount === 'number' &&
      companyProfile.directorCount < 1
    ) {
      deterministicReady = false;
      deterministicAlerts.push(
        'No company directors registered on the Company Profile. Add at least one director with certified ID details.',
      );
    }

    const taxExpiryRaw = String(companyProfile.taxClearanceExpiry || '');
    if (!companyProfile.taxClearancePin || !taxExpiryRaw) {
      deterministicReady = false;
      deterministicAlerts.push('Missing SARS Tax Clearance PIN or expiry date.');
    } else {
      const taxExpiry = new Date(`${taxExpiryRaw}T23:59:59`);
      if (taxExpiry < today) {
        deterministicReady = false;
        deterministicAlerts.push(`SARS Tax Clearance expired on ${taxExpiryRaw}. Renew immediately.`);
      } else if (taxExpiry < in30Days) {
        deterministicAlerts.push(`WARNING: SARS Tax Clearance expires on ${taxExpiryRaw} (within 30 days).`);
      }
    }

    const beeLevel = Number(companyProfile.bbbeeLevel || 8);
    if (beeLevel > 4) {
      deterministicAlerts.push(
        `B-BBEE Level ${beeLevel} may earn lower preference points on 80/20 or 90/10 tenders.`,
      );
    }

    const docs = Array.isArray(complianceDocs) ? complianceDocs : [];
    const uploadedDocTypes = new Set(docs.map((d) => String(d.docType || '')));
    const mandatoryGroups: Array<{ label: string; accepted: string[] }> = [
      { label: 'CSD Summary Report', accepted: ['CSD Summary Report'] },
      { label: 'CIDB Certificate', accepted: ['CIDB Certificate'] },
      { label: 'Letter of Good Standing (COIDA)', accepted: ['COIDA Letter of Good Standing'] },
      { label: 'UIF Registration / Certificate', accepted: ['UIF Registration / Certificate'] },
      { label: 'CIPC Documents', accepted: ['CIPC Documents', 'CIPC Registration'] },
      { label: 'Director Certified IDs', accepted: ['Director Certified IDs'] },
      {
        label: 'SARS Documents (TCS PIN)',
        accepted: ['SARS Tax Compliance / PIN', 'SARS Documents (TCS PIN)', 'Tax Clearance PIN'],
      },
      { label: 'B-BBEE Certificate', accepted: ['B-BBEE Certificate'] },
    ];
    for (const grp of mandatoryGroups) {
      if (!grp.accepted.some((t) => uploadedDocTypes.has(t))) {
        deterministicReady = false;
        deterministicAlerts.push(`Mandatory document missing: ${grp.label}.`);
      }
    }

    for (const d of docs) {
      const docStatus = String(d.complianceStatus || d.status || '');
      if (docStatus === 'expired') {
        deterministicReady = false;
        deterministicAlerts.push(`Vault document "${d.docType}" is marked Expired.`);
      } else if (d.expirationDate) {
        const exp = new Date(`${d.expirationDate}T23:59:59`);
        if (exp < today) {
          deterministicReady = false;
          deterministicAlerts.push(`Vault document "${d.docType}" expired on ${d.expirationDate}.`);
        } else if (exp < in30Days) {
          deterministicAlerts.push(
            `WARNING: "${d.docType}" expires on ${d.expirationDate} (within 30 days).`,
          );
        }
      }
    }

    try {
      const ai = getGeminiClient();
      const isRfq =
        String(tender.noticeType || '').toLowerCase() === 'rfq' ||
        /\brfq\b|request for quotation|\brq[-_\s/]*\d{2,}|req\d{4,}/i.test(
          `${String(tender.referenceCode || '')} ${String(tender.title || '')} ${String(tender.procurementMethodDetails || '')}`,
        );
      const noticeLabel = isRfq ? 'Request for Quotation (RFQ)' : 'formal Tender / RFB / RFP';
      const prompt = `Act as a senior South African public procurement and construction tender specialist (National Treasury PFMA/MFMA, CIDB, CSD, and B-BBEE regulations).
Evaluate whether this construction company qualifies to respond to the following ${noticeLabel} and provide structured actionable guidance. Note that RFQs typically have shorter turnaround times, quotation pricing schedules (e.g. SBD 4 / SBD 6.1), and lighter submission packs than full open tenders.
Use SI metric units exclusively (metres, m², m³, mm, kg, tonnes, °C) for all dimensions, engineering specifications, and quantities, and express financial figures in South African Rand (ZAR / R) by default.

Company Profile:
${JSON.stringify(companyProfile, null, 2)}

Uploaded Compliance Documents:
${JSON.stringify(docs, null, 2)}

Tender Details:
${JSON.stringify(tender, null, 2)}

Return strictly JSON matching the schema.`;

      const response = await generateContentWithFallback(ai, {
        label: 'Evaluate',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              qualified: { type: Type.BOOLEAN },
              matchScore: { type: Type.INTEGER },
              biddingMethodSuggestion: { type: Type.STRING },
              missingDocuments: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              complianceChecks: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              keyRisks: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              recommendedNextSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              rationaleSummary: { type: Type.STRING },
            },
            required: [
              'qualified',
              'matchScore',
              'biddingMethodSuggestion',
              'missingDocuments',
              'complianceChecks',
              'keyRisks',
              'recommendedNextSteps',
              'rationaleSummary',
            ],
          },
        },
      });

      const parsed = parseModelJson<Record<string, unknown>>(response.text);
      res.json({
        evaluation: {
          ...parsed,
          readyToSubmit: deterministicReady && Boolean(parsed.qualified),
          deterministicAlerts,
        },
      });
    } catch (err) {
      sendApiError(res, err, 'AI Qualification Matching request failed.');
    }
  });

  // 3. AI OCR Document Verifier
  app.post('/api/tenders/verify-document', requireAuth, async (req, res) => {
    const { fileName, mimeType, base64Data, expectedDocType } = getSafeBody(req) as {
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
      expectedDocType?: string;
    };

    if (!fileName || !base64Data) {
      res.status(400).json({ error: 'fileName and base64Data are required.' });
      return;
    }

    const cleanFileName = sanitizeShortStr(fileName, 180) || 'compliance-document.pdf';
    const rawMime = (typeof mimeType === 'string' ? mimeType : '').split(';')[0].trim().toLowerCase();
    const mimeAliases: Record<string, string> = {
      'application/pdf': 'application/pdf',
      'application/x-pdf': 'application/pdf',
      'application/acrobat': 'application/pdf',
      'applications/vnd.pdf': 'application/pdf',
      'text/pdf': 'application/pdf',
      'image/png': 'image/png',
      'image/x-png': 'image/png',
      'image/jpeg': 'image/jpeg',
      'image/jpg': 'image/jpeg',
      'image/pjpeg': 'image/jpeg',
      'image/webp': 'image/webp',
    };
    const extMimeMap: Record<string, string> = {
      pdf: 'application/pdf',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
    };
    const ext = cleanFileName.includes('.')
      ? cleanFileName.slice(cleanFileName.lastIndexOf('.') + 1).toLowerCase()
      : '';
    const resolvedMime = mimeAliases[rawMime] || extMimeMap[ext] || '';

    if (!resolvedMime) {
      res.status(400).json({
        error: 'Unsupported document type. Upload PDF, PNG, JPG, or WEBP.',
      });
      return;
    }

    const cleanedBase64 = String(base64Data)
      .replace(/^data:[^;]+;base64,/i, '')
      .replace(/\s+/g, '');

    if (!cleanedBase64) {
      res.status(400).json({ error: 'Uploaded file appears to be empty.' });
      return;
    }

    if (cleanedBase64.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'File exceeds maximum AI OCR verification size (approx. 7MB).' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const ocrContents = {
        parts: [
          {
            inlineData: {
              mimeType: resolvedMime,
              data: cleanedBase64,
            },
          },
          {
            text: `Inspect this South African company & procurement compliance document ("${cleanFileName}", expected type "${sanitizeShortStr(expectedDocType, 80) || 'Unknown'}"). Supported statutory document categories include CSD Summary Report (MAAA number), CIDB Certificate (CRS/grading), COIDA Letter of Good Standing, UIF Registration/Compliance Certificate, CIPC Registration/CoR14.3/MOI, Certified Director IDs, SARS Tax Compliance Status (TCS PIN), and B-BBEE Certificate. Extract the detected document category, registration/PIN/ID/certificate number, issuing authority, expiry date (in YYYY-MM-DD format if visible, else empty string), whether it appears complete and readable, and brief verification notes.`,
          },
        ],
      };
      const ocrConfig = {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedDocType: { type: Type.STRING },
            registrationOrPin: { type: Type.STRING },
            issuer: { type: Type.STRING },
            expiryDate: { type: Type.STRING },
            isComplete: { type: Type.BOOLEAN },
            verificationNotes: { type: Type.STRING },
          },
          required: [
            'detectedDocType',
            'registrationOrPin',
            'issuer',
            'expiryDate',
            'isComplete',
            'verificationNotes',
          ],
        },
      };

      let response;
      try {
        response = await withRetry(
          () =>
            ai.models.generateContent({
              model: 'gemini-3.5-flash-lite',
              contents: ocrContents,
              config: ocrConfig,
            }),
          2,
          400,
        );
      } catch (primaryErr) {
        console.warn(
          '[OCR] Primary model failed, retrying with fallback model:',
          primaryErr instanceof Error ? primaryErr.message : primaryErr,
        );
        response = await ai.models.generateContent({
          model: 'gemini-helium',
          contents: ocrContents,
          config: ocrConfig,
        });
      }

      const rawVerification = parseModelJson<Record<string, unknown>>(response.text);
      const verification = {
        detectedDocType: sanitizeShortStr(rawVerification.detectedDocType, 100),
        registrationOrPin: sanitizeShortStr(rawVerification.registrationOrPin, 64),
        issuer: sanitizeShortStr(rawVerification.issuer, 120),
        expiryDate: sanitizeShortStr(rawVerification.expiryDate, 32),
        isComplete: Boolean(rawVerification.isComplete),
        verificationNotes: sanitizeShortStr(rawVerification.verificationNotes, 500),
      };
      res.json({ verification });
    } catch (err) {
      sendApiError(res, err, 'Document OCR verification failed.');
    }
  });

  // 4. AI Bid Submission Package Draft Generator
  app.post('/api/tenders/generate-draft', requireAuth, async (req, res) => {
    const { tender, companyProfile, evaluation } = getSafeBody(req) as {
      tender?: Record<string, unknown>;
      companyProfile?: Record<string, unknown>;
      evaluation?: Record<string, unknown>;
    };

    if (!tender || !companyProfile) {
      res.status(400).json({ error: 'Tender and companyProfile are required to generate a draft.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const noticeType =
        typeof tender.noticeType === 'string' && tender.noticeType.toLowerCase() === 'rfq'
          ? 'RFQ (Request for Quotation)'
          : 'Formal Tender (RFB/RFP)';
      const isRfq = noticeType.startsWith('RFQ');

      const prompt = `Act as a senior South African construction bid writer preparing a submission-ready ${noticeType} package for human review prior to portal upload on etenders.gov.za.
An official company letterhead block (logo, company name, tagline, address, contact info, CIPC/CSD/CIDB/SARS/B-BBEE/COIDA/UIF numbers, recipient metadata table, and director signature block) is automatically wrapped around your output during preview, printing, Google Docs, Word, PDF, and TXT export.
Do NOT repeat a letterhead block or fake placeholders like "[Insert Company Name]" inside the prose — write clean, authoritative body copy using the exact company details, tender reference, closing date, and director names supplied below.

Formatting & length rules:
- Use SI metric units exclusively (metres, m², m³, mm, kg, tonnes, °C) and South African Rand (ZAR / R) for monetary values.
- Use plain text with clear paragraph breaks, "- " bullet lines, and numbered phase labels (e.g., "Phase 1: Site Establishment"). Do NOT use Markdown symbols like **, ##, or tables.
- "coverLetter": ${isRfq ? 'Concise, persuasive quotation cover letter (900-1800 characters)' : 'Executive cover letter & bid declaration summary (1400-2600 characters)'} addressing the procuring entity directly, confirming CSD/B-BBEE/CIDB/Tax readiness, and referencing the exact bid/RFQ number. Keep strictly under 3100 characters.
- "technicalMethodology": ${isRfq ? 'Focused scope delivery, programme, QA & OHS plan (1000-2200 characters)' : 'Structured phased execution plan covering site establishment, procurement, construction sequencing, OHS Act compliance, quality assurance, and commissioning (1600-2900 characters)'}. Keep strictly under 3100 characters.
- "pricingScheduleNotes": Commercial & BOQ assumptions in ZAR covering VAT status, provisional sums, escalation, payment terms, validity period, and site preliminaries. Keep strictly under 1250 characters.
- "riskMitigationPlan": Key delivery, safety, weather, supply-chain, and compliance risks with concrete mitigations (4-6 "- " bullets). Keep under 1400 characters.
- "complianceChecklist": ${isRfq ? 'Essential RFQ returnables (typically SBD 1, SBD 4, SBD 6.1, CSD, Tax PIN, B-BBEE, CIDB/COIDA where applicable)' : 'Full South African public tender returnables (SBD 1, SBD 3.1/3.2/3.3, SBD 4, SBD 6.1, SBD 8/9 where applicable, CSD Report, CIDB, COIDA, UIF, CIPC, Tax PIN, B-BBEE)'}. Set status accurately based on the company profile ("Ready", "Verify", or "Action Needed").

Company Profile & Signatories:
${JSON.stringify(companyProfile, null, 2)}

Opportunity Details (${noticeType}):
${JSON.stringify(tender, null, 2)}

Qualification Assessment:
${JSON.stringify(evaluation || {}, null, 2)}

Return strictly JSON matching the schema.`;

      const requestSchema = {
        type: Type.OBJECT,
        properties: {
          coverLetter: { type: Type.STRING },
          technicalMethodology: { type: Type.STRING },
          pricingScheduleNotes: { type: Type.STRING },
          riskMitigationPlan: { type: Type.STRING },
          complianceChecklist: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                formCode: { type: Type.STRING },
                requirement: { type: Type.STRING },
                status: { type: Type.STRING },
                note: { type: Type.STRING },
              },
              required: ['formCode', 'requirement', 'status', 'note'],
            },
          },
        },
        required: [
          'coverLetter',
          'technicalMethodology',
          'pricingScheduleNotes',
          'riskMitigationPlan',
          'complianceChecklist',
        ],
      };

      const draftResponse = await generateContentWithFallback(ai, {
        label: 'Draft',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: requestSchema,
        },
      });
      const responseText = draftResponse.text;

      const draft = parseModelJson<Record<string, unknown>>(responseText);
      res.json({
        draft: {
          ...draft,
          generatedAt: new Date().toISOString(),
          portalUrl:
            typeof tender.portalUrl === 'string' && /^https?:\/\//i.test(tender.portalUrl)
              ? tender.portalUrl
              : 'https://www.etenders.gov.za/',
          humanSubmissionNotice:
            'Human-in-the-loop safeguard: Review all generated SBD disclosures, sign physically/digitally as authorized officer, and perform final submission via the official eTenders or buyer portal.',
        },
      });
    } catch (err) {
      sendApiError(res, err, 'Bid draft generation failed.');
    }
  });

  // 5. AI Construction Business Plan Draft Generator
  app.post('/api/business-plan/generate', requireAuth, async (req, res) => {
    const {
      planTitle,
      planType,
      planningHorizon,
      targetYear,
      companyContext,
      financialInputs,
      sectionOnly,
    } = getSafeBody(req) as {
      planTitle?: string;
      planType?: string;
      planningHorizon?: string;
      targetYear?: string;
      companyContext?: Record<string, unknown>;
      financialInputs?: Record<string, unknown>;
      sectionOnly?: string;
    };

    if (!planTitle && !companyContext) {
      res.status(400).json({ error: 'Plan title or company context is required.' });
      return;
    }

    const allowedSections = [
      'executiveSummary',
      'companyOverview',
      'marketAnalysis',
      'servicesAndCompetitiveEdge',
      'salesAndTenderStrategy',
      'operationsAndDelivery',
      'teamAndGovernance',
      'riskAndCompliancePlan',
      'milestonesText',
    ];
    const focusedSection =
      sectionOnly && allowedSections.includes(sectionOnly) ? sectionOnly : undefined;

    try {
      const ai = getGeminiClient();
      const prompt = focusedSection
        ? `Act as a senior South African construction strategy consultant and financial advisor.
Write ONLY the "${focusedSection}" section for a contractor's business plan.
Keep the tone executive, practical, lender- and tender-board-ready, using South African Rand (ZAR / R) and SI metric units where relevant.
Stay strictly under 1800 characters (plain text with short paragraphs or "- " bullets, no markdown headings).

Plan Details:
Title: ${planTitle || 'Strategic Construction Business Plan'}
Type: ${planType || 'annual-growth'}
Horizon: ${planningHorizon || '3-year'}
Target Year: ${targetYear || String(new Date().getFullYear())}

Company Context:
${JSON.stringify(companyContext || {}, null, 2)}

Financial Inputs:
${JSON.stringify(financialInputs || {}, null, 2)}

Return strictly JSON: { "${focusedSection}": "..." }`
        : `Act as a senior South African construction strategy consultant and financial advisor.
Draft a cohesive, realistic, lender- and tender-board-ready construction business plan tailored to this company profile, credentials, and financial inputs.
Use South African Rand (ZAR / R) for all currency figures and SI metric units where relevant.
Each text field must be plain, crisp prose (or "- " bullets) without markdown "#" headers:
- executiveSummary, companyOverview, marketAnalysis, servicesAndCompetitiveEdge, salesAndTenderStrategy, operationsAndDelivery: 180-320 words each (max 2200 chars).
- teamAndGovernance, riskAndCompliancePlan: 120-220 words each (max 1800 chars).
- milestonesText: 6 to 8 concise quarterly milestones formatted one per line as "[ ] Q1 2026 | Milestone title — Owner / KPI" (max 1600 chars).

Plan Details:
Title: ${planTitle || 'Strategic Construction Business Plan'}
Type: ${planType || 'annual-growth'}
Horizon: ${planningHorizon || '3-year'}
Target Year: ${targetYear || String(new Date().getFullYear())}

Company Context:
${JSON.stringify(companyContext || {}, null, 2)}

Financial Inputs:
${JSON.stringify(financialInputs || {}, null, 2)}

Return strictly JSON matching the schema.`;

      const schemaProps = focusedSection
        ? { [focusedSection]: { type: Type.STRING } }
        : {
            executiveSummary: { type: Type.STRING },
            companyOverview: { type: Type.STRING },
            marketAnalysis: { type: Type.STRING },
            servicesAndCompetitiveEdge: { type: Type.STRING },
            salesAndTenderStrategy: { type: Type.STRING },
            operationsAndDelivery: { type: Type.STRING },
            teamAndGovernance: { type: Type.STRING },
            riskAndCompliancePlan: { type: Type.STRING },
            milestonesText: { type: Type.STRING },
          };

      const response = await generateContentWithFallback(ai, {
        label: 'BusinessPlan',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: schemaProps,
            required: Object.keys(schemaProps),
          },
        },
      });

      const draft = parseModelJson<Record<string, string>>(response.text);
      res.json({ draft });
    } catch (err) {
      sendApiError(res, err, 'Business plan draft generation failed.');
    }
  });

  // 6. Business Plan Upload & Company Profile Extraction (PDF, Image, TXT, MD, CSV)
  app.post('/api/company/analyze-business-plan', requireAuth, async (req, res) => {
    const { fileName, mimeType, base64Data, textContent, existingCompanyName } = getSafeBody(req) as {
      fileName?: string;
      mimeType?: string;
      base64Data?: string;
      textContent?: string;
      existingCompanyName?: string;
    };

    const cleanFileName = sanitizeShortStr(fileName, 180) || 'business-plan.pdf';
    const rawMime = (typeof mimeType === 'string' ? mimeType : '').split(';')[0].trim().toLowerCase();
    const mimeAliases: Record<string, string> = {
      'application/pdf': 'application/pdf',
      'application/x-pdf': 'application/pdf',
      'application/acrobat': 'application/pdf',
      'applications/vnd.pdf': 'application/pdf',
      'text/pdf': 'application/pdf',
      'image/png': 'image/png',
      'image/x-png': 'image/png',
      'image/jpeg': 'image/jpeg',
      'image/jpg': 'image/jpeg',
      'image/pjpeg': 'image/jpeg',
      'image/webp': 'image/webp',
      'text/plain': 'text/plain',
      'text/markdown': 'text/markdown',
      'text/x-markdown': 'text/markdown',
      'text/csv': 'text/csv',
      'application/csv': 'text/csv',
    };
    const extMimeMap: Record<string, string> = {
      pdf: 'application/pdf',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      txt: 'text/plain',
      md: 'text/markdown',
      markdown: 'text/markdown',
      csv: 'text/csv',
    };
    const ext = cleanFileName.includes('.')
      ? cleanFileName.slice(cleanFileName.lastIndexOf('.') + 1).toLowerCase()
      : '';
    const resolvedMime = mimeAliases[rawMime] || extMimeMap[ext] || '';

    if (!resolvedMime) {
      res.status(400).json({
        error: 'Unsupported business plan format. Upload a PDF, PNG, JPG, WEBP, TXT, MD, or CSV file.',
      });
      return;
    }

    const isTextDoc =
      resolvedMime === 'text/plain' ||
      resolvedMime === 'text/markdown' ||
      resolvedMime === 'text/csv';

    const cleanedBase64 =
      typeof base64Data === 'string'
        ? base64Data.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '')
        : '';

    let plainText = typeof textContent === 'string' ? textContent.trim() : '';
    if (isTextDoc && !plainText && cleanedBase64) {
      try {
        plainText = Buffer.from(cleanedBase64, 'base64').toString('utf8').trim();
      } catch {
        plainText = '';
      }
    }

    if (isTextDoc) {
      if (!plainText) {
        res.status(400).json({ error: 'The uploaded text business plan appears to be empty.' });
        return;
      }
      if (plainText.length > 120_000) {
        plainText = plainText.slice(0, 120_000);
      }
    } else {
      if (!cleanedBase64) {
        res.status(400).json({ error: 'The uploaded business plan file appears to be empty.' });
        return;
      }
      if (cleanedBase64.length > 10 * 1024 * 1024) {
        res.status(400).json({
          error: 'File exceeds the maximum AI extraction size (approx. 5.5MB).',
        });
        return;
      }
    }

    const sanitizeUtf8 = (val: unknown, maxBytes: number): string => {
      const str = typeof val === 'string' ? val.trim() : '';
      if (!str || maxBytes <= 0) return '';
      if (Buffer.byteLength(str, 'utf8') <= maxBytes) return str;
      let out = '';
      let bytes = 0;
      for (const ch of str) {
        const b = Buffer.byteLength(ch, 'utf8');
        if (bytes + b > maxBytes) break;
        out += ch;
        bytes += b;
      }
      return out.trim();
    };

    const nonNegNum = (val: unknown, max?: number): number => {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) return 0;
      return max !== undefined ? Math.min(max, n) : n;
    };

    const SA_PROVINCE_SET = new Set([
      'Gauteng',
      'Western Cape',
      'KwaZulu-Natal',
      'Eastern Cape',
      'Free State',
      'Limpopo',
      'Mpumalanga',
      'North West',
      'Northern Cape',
      'National',
    ]);

    const extractionSchema = {
      type: 'object',
      properties: {
        company: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            licenseNumber: { type: 'string' },
            region: { type: 'string' },
            annualRevenueTarget: { type: 'number' },
          },
          required: ['name', 'licenseNumber', 'region', 'annualRevenueTarget'],
        },
        statutory: {
          type: 'object',
          properties: {
            cipcRegistrationNumber: { type: 'string' },
            sarsTaxNumber: { type: 'string' },
            taxClearancePin: { type: 'string' },
            taxClearanceExpiry: { type: 'string' },
            csdNumber: { type: 'string' },
            csdStatus: { type: 'string' },
            cidbCrsNumber: { type: 'string' },
            cidbGrade: { type: 'string' },
            coidaNumber: { type: 'string' },
            uifReferenceNumber: { type: 'string' },
            bbbeeLevel: { type: 'number' },
            physicalAddress: { type: 'string' },
            contactPhone: { type: 'string' },
            primaryProvince: { type: 'string' },
            alertEmail: { type: 'string' },
            coreCapabilities: { type: 'string' },
          },
          required: [
            'cipcRegistrationNumber',
            'sarsTaxNumber',
            'taxClearancePin',
            'taxClearanceExpiry',
            'csdNumber',
            'csdStatus',
            'cidbCrsNumber',
            'cidbGrade',
            'coidaNumber',
            'uifReferenceNumber',
            'bbbeeLevel',
            'physicalAddress',
            'contactPhone',
            'primaryProvince',
            'alertEmail',
            'coreCapabilities',
          ],
        },
        directors: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              fullName: { type: 'string' },
              idNumber: { type: 'string' },
              roleTitle: { type: 'string' },
              shareholdingPct: { type: 'number' },
              email: { type: 'string' },
              phone: { type: 'string' },
            },
            required: ['fullName', 'idNumber', 'roleTitle', 'shareholdingPct', 'email', 'phone'],
          },
        },
        businessPlan: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            planType: { type: 'string' },
            planningHorizon: { type: 'string' },
            targetYear: { type: 'string' },
            executiveSummary: { type: 'string' },
            companyOverview: { type: 'string' },
            marketAnalysis: { type: 'string' },
            servicesAndCompetitiveEdge: { type: 'string' },
            salesAndTenderStrategy: { type: 'string' },
            operationsAndDelivery: { type: 'string' },
            teamAndGovernance: { type: 'string' },
            riskAndCompliancePlan: { type: 'string' },
            year1Revenue: { type: 'number' },
            year2Revenue: { type: 'number' },
            year3Revenue: { type: 'number' },
            grossMarginPct: { type: 'number' },
            monthlyFixedOverhead: { type: 'number' },
            startupOrCapexBudget: { type: 'number' },
            fundingRequired: { type: 'number' },
            workingCapitalMonths: { type: 'number' },
            milestonesText: { type: 'string' },
          },
          required: [
            'title',
            'planType',
            'planningHorizon',
            'targetYear',
            'executiveSummary',
            'companyOverview',
            'marketAnalysis',
            'servicesAndCompetitiveEdge',
            'salesAndTenderStrategy',
            'operationsAndDelivery',
            'teamAndGovernance',
            'riskAndCompliancePlan',
            'year1Revenue',
            'year2Revenue',
            'year3Revenue',
            'grossMarginPct',
            'monthlyFixedOverhead',
            'startupOrCapexBudget',
            'fundingRequired',
            'workingCapitalMonths',
            'milestonesText',
          ],
        },
        extractionNotes: { type: 'string' },
      },
      required: ['company', 'statutory', 'directors', 'businessPlan', 'extractionNotes'],
    };

    const instructionPrompt = `You are a South African construction company onboarding analyst.
Extract ONLY facts explicitly present (or clearly summarized) in the uploaded business plan "${cleanFileName}" (existing workspace name: "${sanitizeUtf8(existingCompanyName, 100) || 'Unknown'}").
Do NOT fabricate registration numbers, PINs, ID numbers, phone numbers, or emails—return an empty string "" or 0 when a value is not mentioned in the document.
Use South African Rand (ZAR) as numeric values (no currency symbols or commas).
Use SI metric units exclusively (metres, m², m³, mm, kg, tonnes, °C) in summaries.
For enums:
- csdStatus: one of "Compliant", "Pending", "Non-Compliant" (default "Pending" if unknown).
- bbbeeLevel: integer 1 to 8 (0 if not stated).
- primaryProvince: one of Gauteng, Western Cape, KwaZulu-Natal, Eastern Cape, Free State, Limpopo, Mpumalanga, North West, Northern Cape, National (empty string if unclear).
- taxClearanceExpiry: YYYY-MM-DD if visible, else "".
- planType: one of "annual-growth", "bank-funding", "tender-expansion", "cidb-upgrade", "custom".
- planningHorizon: one of "1-year", "3-year", "5-year".
- targetYear: 4-digit year string (e.g. "${new Date().getFullYear()}").
Keep coreCapabilities concise (under 360 characters). Keep each narrative business plan section crisp and well-summarized (under 2200 characters). Extract up to 10 directors/key owners if listed.`;

    try {
      const ai = getGeminiClient();
      const inputBlocks: Array<
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = isTextDoc
        ? [
            {
              type: 'text',
              text: `${instructionPrompt}\n\n--- BUSINESS PLAN TEXT ---\n${plainText}`,
            },
          ]
        : [
            resolvedMime === 'application/pdf'
              ? { type: 'document', mime_type: 'application/pdf', data: cleanedBase64 }
              : { type: 'image', mime_type: resolvedMime, data: cleanedBase64 },
            { type: 'text', text: instructionPrompt },
          ];

      let interaction;
      try {
        interaction = await withRetry(
          () =>
            ai.interactions.create({
              model: 'gemini-3.5-flash-lite',
              input: inputBlocks,
              store: false,
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: extractionSchema,
              },
            }),
          2,
          400,
        );
      } catch (primaryErr) {
        console.warn(
          '[BusinessPlanExtract] Primary model failed, retrying with fallback model:',
          primaryErr instanceof Error ? primaryErr.message : primaryErr,
        );
        interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: inputBlocks,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: extractionSchema,
          },
        });
      }

      const raw = parseModelJson<Record<string, unknown>>(interaction.output_text || '{}');
      const rawComp = (raw.company && typeof raw.company === 'object'
        ? raw.company
        : {}) as Record<string, unknown>;
      const rawStat = (raw.statutory && typeof raw.statutory === 'object'
        ? raw.statutory
        : {}) as Record<string, unknown>;
      const rawBp = (raw.businessPlan && typeof raw.businessPlan === 'object'
        ? raw.businessPlan
        : {}) as Record<string, unknown>;
      const rawDirs = Array.isArray(raw.directors) ? raw.directors : [];

      const validCsdStatuses = new Set(['Compliant', 'Pending', 'Non-Compliant']);
      const validPlanTypes = new Set([
        'annual-growth',
        'bank-funding',
        'tender-expansion',
        'cidb-upgrade',
        'custom',
      ]);
      const validHorizons = new Set(['1-year', '3-year', '5-year']);

      const rawProvince = sanitizeUtf8(rawStat.primaryProvince, 40);
      const primaryProvince = SA_PROVINCE_SET.has(rawProvince) ? rawProvince : '';
      const rawExpiry = sanitizeUtf8(rawStat.taxClearanceExpiry, 32);
      const taxClearanceExpiry = /^\d{4}-\d{2}-\d{2}$/.test(rawExpiry) ? rawExpiry : '';
      const rawBbbee = Math.round(Number(rawStat.bbbeeLevel) || 0);
      const bbbeeLevel = rawBbbee >= 1 && rawBbbee <= 8 ? rawBbbee : 0;

      const year1Revenue = Math.round(nonNegNum(rawBp.year1Revenue));
      const annualRevenueTarget = Math.round(nonNegNum(rawComp.annualRevenueTarget)) || year1Revenue;

      const company = {
        name: sanitizeUtf8(rawComp.name, 120),
        licenseNumber: sanitizeUtf8(rawComp.licenseNumber, 64),
        region: sanitizeUtf8(rawComp.region, 100) || primaryProvince,
        annualRevenueTarget,
      };

      const statutory = {
        cipcRegistrationNumber: sanitizeUtf8(rawStat.cipcRegistrationNumber, 64),
        sarsTaxNumber: sanitizeUtf8(rawStat.sarsTaxNumber, 40),
        taxClearancePin: sanitizeUtf8(rawStat.taxClearancePin, 40),
        taxClearanceExpiry,
        csdNumber: sanitizeUtf8(rawStat.csdNumber, 40),
        csdStatus: (validCsdStatuses.has(String(rawStat.csdStatus))
          ? String(rawStat.csdStatus)
          : 'Pending') as 'Compliant' | 'Pending' | 'Non-Compliant',
        cidbCrsNumber: sanitizeUtf8(rawStat.cidbCrsNumber, 40),
        cidbGrade: sanitizeUtf8(rawStat.cidbGrade, 32),
        coidaNumber: sanitizeUtf8(rawStat.coidaNumber, 64),
        uifReferenceNumber: sanitizeUtf8(rawStat.uifReferenceNumber, 64),
        bbbeeLevel,
        physicalAddress: sanitizeUtf8(rawStat.physicalAddress, 220),
        contactPhone: sanitizeUtf8(rawStat.contactPhone, 40),
        primaryProvince,
        alertEmail: sanitizeUtf8(rawStat.alertEmail, 160),
        coreCapabilities: sanitizeUtf8(rawStat.coreCapabilities, 400),
      };

      const directors = rawDirs
        .slice(0, 10)
        .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === 'object')
        .map((d) => ({
          fullName: sanitizeUtf8(d.fullName, 100),
          idNumber: sanitizeUtf8(d.idNumber, 40),
          roleTitle: sanitizeUtf8(d.roleTitle, 64) || 'Director',
          shareholdingPct: Math.min(100, Math.max(0, Number(d.shareholdingPct) || 0)),
          email: sanitizeUtf8(d.email, 160),
          phone: sanitizeUtf8(d.phone, 40),
        }))
        .filter((d) => d.fullName.length >= 2);

      const rawTargetYear = sanitizeUtf8(rawBp.targetYear, 12);
      const targetYear = /^\d{4}/.test(rawTargetYear)
        ? rawTargetYear.slice(0, 4)
        : String(new Date().getFullYear());

      const businessPlan = {
        title:
          sanitizeUtf8(rawBp.title, 160) ||
          sanitizeUtf8(cleanFileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), 160) ||
          'Imported Business Plan',
        planType: (validPlanTypes.has(String(rawBp.planType))
          ? String(rawBp.planType)
          : 'annual-growth') as
          | 'annual-growth'
          | 'bank-funding'
          | 'tender-expansion'
          | 'cidb-upgrade'
          | 'custom',
        planningHorizon: (validHorizons.has(String(rawBp.planningHorizon))
          ? String(rawBp.planningHorizon)
          : '3-year') as '1-year' | '3-year' | '5-year',
        targetYear,
        executiveSummary: sanitizeUtf8(rawBp.executiveSummary, 2500),
        companyOverview: sanitizeUtf8(rawBp.companyOverview, 2500),
        marketAnalysis: sanitizeUtf8(rawBp.marketAnalysis, 2500),
        servicesAndCompetitiveEdge: sanitizeUtf8(rawBp.servicesAndCompetitiveEdge, 2500),
        salesAndTenderStrategy: sanitizeUtf8(rawBp.salesAndTenderStrategy, 2500),
        operationsAndDelivery: sanitizeUtf8(rawBp.operationsAndDelivery, 2500),
        teamAndGovernance: sanitizeUtf8(rawBp.teamAndGovernance, 2000),
        riskAndCompliancePlan: sanitizeUtf8(rawBp.riskAndCompliancePlan, 2000),
        year1Revenue,
        year2Revenue: Math.round(nonNegNum(rawBp.year2Revenue)),
        year3Revenue: Math.round(nonNegNum(rawBp.year3Revenue)),
        grossMarginPct: Math.round(nonNegNum(rawBp.grossMarginPct, 100) * 10) / 10,
        monthlyFixedOverhead: Math.round(nonNegNum(rawBp.monthlyFixedOverhead)),
        startupOrCapexBudget: Math.round(nonNegNum(rawBp.startupOrCapexBudget)),
        fundingRequired: Math.round(nonNegNum(rawBp.fundingRequired)),
        workingCapitalMonths: Math.min(36, Math.round(nonNegNum(rawBp.workingCapitalMonths, 36))),
        milestonesText: sanitizeUtf8(rawBp.milestonesText, 2000),
      };

      const detectedFieldsCount =
        [
          company.name,
          company.licenseNumber,
          company.region,
          company.annualRevenueTarget > 0 ? '1' : '',
          statutory.cipcRegistrationNumber,
          statutory.sarsTaxNumber,
          statutory.taxClearancePin,
          statutory.taxClearanceExpiry,
          statutory.csdNumber,
          statutory.cidbCrsNumber,
          statutory.cidbGrade,
          statutory.coidaNumber,
          statutory.uifReferenceNumber,
          statutory.bbbeeLevel > 0 ? '1' : '',
          statutory.physicalAddress,
          statutory.contactPhone,
          statutory.primaryProvince,
          statutory.alertEmail,
          statutory.coreCapabilities,
        ].filter(Boolean).length + directors.length;

      res.json({
        extraction: {
          company,
          statutory,
          directors,
          businessPlan,
          extractionNotes: sanitizeUtf8(raw.extractionNotes, 500),
          detectedFieldsCount,
        },
      });
    } catch (err) {
      sendApiError(res, err, 'Business plan extraction failed.');
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Serve Android Digital Asset Links directly (Express ignores dotfiles by default)
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const assetLinksPath = path.resolve(
      process.cwd(),
      isProduction ? 'dist/.well-known/assetlinks.json' : 'public/.well-known/assetlinks.json',
    );
    if (!fs.existsSync(assetLinksPath)) {
      res.status(404).json({ error: 'assetlinks.json not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(assetLinksPath, { dotfiles: 'allow' }, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ error: 'assetlinks.json could not be served.' });
      }
    });
  });

  // =========================================================
  // Vite Dev Middleware vs Static Production Build
  // =========================================================
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: ['.run.app', 'localhost', '127.0.0.1'],
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          setHeaders: (res, filePath) => {
            if (
              filePath.endsWith('sw.js') ||
              filePath.endsWith('registerSW.js') ||
              filePath.endsWith('index.html') ||
              filePath.endsWith('manifest.webmanifest')
            ) {
              res.setHeader('Cache-Control', 'no-cache');
            } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
          },
        }),
      );
      app.get('*', (_req, res) => {
        const indexHtml = path.join(distDir, 'index.html');
        if (!fs.existsSync(indexHtml)) {
          res.status(503).send('Application build is missing. Please rebuild the app.');
          return;
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtml, (err) => {
          if (err && !res.headersSent) {
            res.status(500).send('Unable to load application shell.');
          }
        });
      });
    }
  }

  // Global Express Error Handler (JSON responses for API routes, safe handling for malformed bodies)
  app.use(
    (
      err: Error & { status?: number; statusCode?: number; type?: string },
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (res.headersSent) return;
      const status =
        err.type === 'entity.parse.failed'
          ? 400
          : err.type === 'entity.too.large'
            ? 413
            : err.status || err.statusCode || 500;
      const safeMsg =
        err.type === 'entity.parse.failed'
          ? 'Invalid JSON request payload.'
          : err.type === 'entity.too.large'
            ? 'Request payload exceeds the 12MB limit.'
            : status >= 500
              ? 'An unexpected server error occurred. Please retry.'
              : err.message || 'Request failed.';
      console.error(`[HTTP ${status}] ${req.method} ${req.originalUrl}:`, err.message);
      if (req.originalUrl.startsWith('/api')) {
        res.status(status).json({ error: safeMsg });
      } else {
        res.status(status).type('text/plain').send(safeMsg);
      }
    },
  );

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Build and Bloom full-stack server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
