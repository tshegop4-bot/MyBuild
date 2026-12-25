import { authFetch } from '../firebase';
import { CompanyBrandTheme } from '../types/crm';

export interface WebsiteThemeImportResult {
  websiteUrl: string;
  siteTitle: string;
  description: string;
  extractedSwatches: string[];
  detectedFontName: string;
  suggestedTheme: CompanyBrandTheme;
}

export async function extractThemeFromWebsite(
  websiteUrl: string,
): Promise<WebsiteThemeImportResult> {
  const resp = await authFetch('/api/theme/extract', {
    method: 'POST',
    body: JSON.stringify({ websiteUrl }),
  });
  const body = (await resp.json().catch(() => ({}))) as WebsiteThemeImportResult & {
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(body.error || `Website import failed with status ${resp.status}`);
  }
  return body;
}
