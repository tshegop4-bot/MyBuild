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


function isTransientError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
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
    res.status(429).json({
      error: 'AI service is temporarily rate-limited. Please wait a moment and retry.',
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
    value?: { amount?: number; currency?: string };
    tenderPeriod?: { startDate?: string; endDate?: string };
    procuringEntity?: { id?: string; name?: string };
    submissionMethod?: string[];
    submissionMethodDetails?: string;
    documents?: OcdsDocumentRaw[];
  };
  buyer?: { name?: string };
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
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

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
    const provinceFilter = sanitizeShortStr(req.query.province, 40);
    const categoryFilter = sanitizeShortStr(req.query.category, 40).toLowerCase();
    const dateFrom = sanitizeShortStr(req.query.dateFrom, 10) || isoDateOffset(-45);
    const dateTo = sanitizeShortStr(req.query.dateTo, 10) || isoDateOffset(0);
    const pageNumber = Math.max(1, Math.min(20, Number(req.query.pageNumber) || 1));
    const pageSize = Math.max(5, Math.min(50, Number(req.query.pageSize) || 35));

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      res.status(400).json({ error: 'Invalid dateFrom/dateTo format. Use YYYY-MM-DD.' });
      return;
    }

    const CHUNK_SIZE = 10;
    const startOffset = (pageNumber - 1) * pageSize;
    const startChunkPage = Math.floor(startOffset / CHUNK_SIZE) + 1;
    const chunkCount = Math.min(6, Math.ceil(pageSize / CHUNK_SIZE));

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

    try {
      const chunkPages = Array.from({ length: chunkCount }, (_, i) => startChunkPage + i);
      const settled = await Promise.allSettled(
        chunkPages.map(async (chunkPage) => {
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
        }),
      );

      const seenOcids = new Set<string>();
      const releases: OcdsReleaseRaw[] = [];
      let publishedDate: string | undefined;
      let skippedChunks = 0;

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
        }
      }

      if (releases.length === 0 && skippedChunks > 0) {
        const firstErr = settled.find((s) => s.status === 'rejected') as
          | PromiseRejectedResult
          | undefined;
        const reason = firstErr?.reason instanceof Error ? firstErr.reason.message : 'HTTP 500';
        res.status(502).json({
          error: `National Treasury OCDS API returned ${reason} for all requested batches. Try narrowing your date range or analyze a custom tender below.`,
        });
        return;
      }

      const normalized = releases
        .filter((r) => r.tender && (r.tender.title || r.tender.description))
        .map((r) => {
          const t = r.tender!;
          const entityName = t.procuringEntity?.name || r.buyer?.name || 'Public Sector Entity';
          const description = (t.description || '').trim();
          const title = (t.title || t.id || r.ocid || 'Untitled Tender').trim();
          const combined = `${title} ${description} ${entityName} ${t.submissionMethodDetails || ''}`;
          const province = inferProvince(combined);
          const closingDate = (t.tenderPeriod?.endDate || '').slice(0, 10);
          const pubDate = (t.tenderPeriod?.startDate || r.date || '').slice(0, 10);

          const docs = (t.documents || [])
            .filter((d) => d.url && d.url.startsWith('https://'))
            .slice(0, 6)
            .map((d) => ({
              id: d.id || '',
              title: d.title || 'Tender Document',
              url: d.url!,
              format: d.format || 'pdf',
            }));

          return {
            ocid: r.ocid || `ocds_${t.id || Date.now()}`,
            tenderId: t.id || r.ocid || '',
            referenceCode: title.slice(0, 64),
            title: description ? description.slice(0, 160) : title.slice(0, 160),
            description: description || title,
            procuringEntity: entityName.slice(0, 140),
            category: (t.mainProcurementCategory || 'works').toLowerCase(),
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
        })
        .filter((item) => {
          if (provinceFilter && provinceFilter !== 'all' && item.province !== provinceFilter) {
            return false;
          }
          if (categoryFilter && categoryFilter !== 'all') {
            if (categoryFilter === 'construction') {
              const hay = `${item.title} ${item.description} ${item.category}`.toLowerCase();
              const isConstruction =
                item.category.includes('works') ||
                /construct|build|civil|cidb|road|roof|renovat|fenc|electri|plumb|water|structur|facilit|mainten/.test(
                  hay,
                );
              if (!isConstruction) return false;
            } else if (!item.category.includes(categoryFilter)) {
              return false;
            }
          }
          if (keyword) {
            const hay = `${item.referenceCode} ${item.title} ${item.description} ${item.procuringEntity}`.toLowerCase();
            if (!hay.includes(keyword)) return false;
          }
          return true;
        })
        .sort((a, b) => {
          if (!a.closingDate && !b.closingDate) return 0;
          if (!a.closingDate) return 1;
          if (!b.closingDate) return -1;
          return a.closingDate.localeCompare(b.closingDate);
        });

      res.json({
        tenders: normalized,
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
      const prompt = `Act as a senior South African public procurement and construction tender specialist (National Treasury PFMA/MFMA, CIDB, CSD, and B-BBEE regulations).
Evaluate whether this construction company qualifies to bid on the following tender and provide structured actionable guidance.
Use SI metric units exclusively (metres, m², m³, mm, kg, tonnes, °C) for all dimensions, engineering specifications, and quantities, and express financial figures in South African Rand (ZAR / R) by default.

Company Profile:
${JSON.stringify(companyProfile, null, 2)}

Uploaded Compliance Documents:
${JSON.stringify(docs, null, 2)}

Tender Details:
${JSON.stringify(tender, null, 2)}

Return strictly JSON matching the schema.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-helium',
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
        }),
      );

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

    if (!fileName || !mimeType || !base64Data) {
      res.status(400).json({ error: 'fileName, mimeType, and base64Data are required.' });
      return;
    }

    const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowedMimes.includes(mimeType)) {
      res.status(400).json({
        error: 'Unsupported document type. Upload PDF, PNG, JPG, or WEBP.',
      });
      return;
    }

    if (base64Data.length > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'File exceeds maximum 6MB verification payload.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-helium',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Data,
                },
              },
              {
                text: `Inspect this South African company & procurement compliance document ("${fileName}", expected type "${expectedDocType || 'Unknown'}"). Supported statutory document categories include CSD Summary Report (MAAA number), CIDB Certificate (CRS/grading), COIDA Letter of Good Standing, UIF Registration/Compliance Certificate, CIPC Registration/CoR14.3/MOI, Certified Director IDs, SARS Tax Compliance Status (TCS PIN), and B-BBEE Certificate. Extract the detected document category, registration/PIN/ID/certificate number, issuing authority, expiry date (in YYYY-MM-DD format if visible, else empty string), whether it appears complete and readable, and brief verification notes.`,
              },
            ],
          },
          config: {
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
          },
        }),
      );

      const verification = parseModelJson<Record<string, unknown>>(response.text);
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
      const prompt = `Act as a senior South African construction bid writer preparing a tender submission package for human review prior to portal upload on etenders.gov.za.
Generate a thorough, realistic, compliant bid preparation draft tailored to this tender and company profile.
Use SI metric units exclusively (metres, m², m³, mm, kg, tonnes, °C) for all dimensions, engineering specifications, site conditions, and BOQ quantities, and use South African Rand (ZAR / R) as the default currency for all pricing schedules and monetary figures.

Company Profile:
${JSON.stringify(companyProfile, null, 2)}

Tender Details:
${JSON.stringify(tender, null, 2)}

Qualification Assessment:
${JSON.stringify(evaluation || {}, null, 2)}

Return strictly JSON matching the schema.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-helium',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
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
            },
          },
        }),
      );

      const draft = parseModelJson<Record<string, unknown>>(response.text);
      res.json({
        draft: {
          ...draft,
          generatedAt: new Date().toISOString(),
          portalUrl: 'https://www.etenders.gov.za/',
          humanSubmissionNotice:
            'Human-in-the-loop safeguard: Review all generated SBD disclosures, sign physically/digitally as authorized officer, and perform final submission via the official eTenders portal.',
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

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-helium',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: schemaProps,
              required: Object.keys(schemaProps),
            },
          },
        }),
      );

      const draft = parseModelJson<Record<string, string>>(response.text);
      res.json({ draft });
    } catch (err) {
      sendApiError(res, err, 'Business plan draft generation failed.');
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
            if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
              res.setHeader('Cache-Control', 'no-cache');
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
            ? 'Request payload exceeds the 8MB limit.'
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
