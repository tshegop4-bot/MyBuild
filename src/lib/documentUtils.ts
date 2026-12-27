export const SUPPORTED_COMPLIANCE_MIMES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export type SupportedComplianceMime = (typeof SUPPORTED_COMPLIANCE_MIMES)[number];

export const COMPLIANCE_FILE_ACCEPT =
  '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp';

export const MAX_OCR_FILE_BYTES = 5.5 * 1024 * 1024;

const MIME_ALIAS_MAP: Record<string, SupportedComplianceMime> = {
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

const EXT_MIME_MAP: Record<string, SupportedComplianceMime> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export function resolveComplianceMimeType(fileName: string, rawMimeType?: string): string {
  const normalizedRaw = (rawMimeType || '').split(';')[0].trim().toLowerCase();
  if (normalizedRaw && MIME_ALIAS_MAP[normalizedRaw]) {
    return MIME_ALIAS_MAP[normalizedRaw];
  }

  const cleanName = (fileName || '').trim().toLowerCase();
  const dotIdx = cleanName.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < cleanName.length - 1) {
    const ext = cleanName.slice(dotIdx + 1);
    if (EXT_MIME_MAP[ext]) {
      return EXT_MIME_MAP[ext];
    }
  }

  return normalizedRaw || 'application/octet-stream';
}

export function isSupportedComplianceMime(mimeType: string): mimeType is SupportedComplianceMime {
  return (SUPPORTED_COMPLIANCE_MIMES as readonly string[]).includes(mimeType);
}

export const SUPPORTED_BUSINESS_PLAN_MIMES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'text/markdown',
  'text/csv',
] as const;

export type SupportedBusinessPlanMime = (typeof SUPPORTED_BUSINESS_PLAN_MIMES)[number];

export const BUSINESS_PLAN_FILE_ACCEPT =
  '.pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,application/pdf,image/png,image/jpeg,image/webp,text/plain,text/markdown,text/csv';

export const MAX_BUSINESS_PLAN_BYTES = 5.5 * 1024 * 1024;

const BP_MIME_ALIAS_MAP: Record<string, SupportedBusinessPlanMime> = {
  ...MIME_ALIAS_MAP,
  'text/plain': 'text/plain',
  'text/markdown': 'text/markdown',
  'text/x-markdown': 'text/markdown',
  'text/csv': 'text/csv',
  'application/csv': 'text/csv',
};

const BP_EXT_MIME_MAP: Record<string, SupportedBusinessPlanMime> = {
  ...EXT_MIME_MAP,
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
};

export function resolveBusinessPlanMimeType(fileName: string, rawMimeType?: string): string {
  const normalizedRaw = (rawMimeType || '').split(';')[0].trim().toLowerCase();
  if (normalizedRaw && BP_MIME_ALIAS_MAP[normalizedRaw]) {
    return BP_MIME_ALIAS_MAP[normalizedRaw];
  }
  const cleanName = (fileName || '').trim().toLowerCase();
  const dotIdx = cleanName.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < cleanName.length - 1) {
    const ext = cleanName.slice(dotIdx + 1);
    if (BP_EXT_MIME_MAP[ext]) {
      return BP_EXT_MIME_MAP[ext];
    }
  }
  return normalizedRaw || 'application/octet-stream';
}

export function isSupportedBusinessPlanMime(mimeType: string): mimeType is SupportedBusinessPlanMime {
  return (SUPPORTED_BUSINESS_PLAN_MIMES as readonly string[]).includes(mimeType);
}

/**
 * Truncates a string so its UTF-8 byte length stays strictly within Firestore's
 * security-rule `string.size()` limit (even for em-dashes, quotes, or accented chars).
 */
export function clampUtf8(val: string, maxBytes: number): string {
  const trimmed = (val || '').trim();
  if (!trimmed || maxBytes <= 0) return '';

  const encoder = new TextEncoder();
  if (encoder.encode(trimmed).length <= maxBytes) return trimmed;

  let out = '';
  let byteCount = 0;
  for (const ch of trimmed) {
    const chBytes = encoder.encode(ch).length;
    if (byteCount + chBytes > maxBytes) break;
    out += ch;
    byteCount += chBytes;
  }
  return out.trim();
}

/**
 * Extracts a clean, user-friendly message from errors, including JSON-serialized
 * FirestoreErrorInfo objects thrown by `handleFirestoreError`.
 */
export function formatUserFacingError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return fallback;

  if (raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; authInfo?: { emailVerified?: boolean } };
      const inner = typeof parsed.error === 'string' ? parsed.error : '';
      const lowerInner = inner.toLowerCase();
      if (lowerInner.includes('permission') || lowerInner.includes('missing or insufficient')) {
        if (parsed.authInfo?.emailVerified === false) {
          return 'Please verify your email address before uploading mandatory documents.';
        }
        return 'Permission denied while saving this document. Check your account session and try signing out and back in.';
      }
      if (inner) return inner;
    } catch {
      // Fall through to plain message handling
    }
  }

  const lower = raw.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'Permission denied while saving this document. Ensure your email is verified and your session is active.';
  }
  if (lower.includes('unavailable') || lower.includes('offline')) {
    return 'Network connection is temporarily unavailable. Check your connection and retry.';
  }
  return raw;
}
