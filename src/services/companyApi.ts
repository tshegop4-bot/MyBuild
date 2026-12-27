import { authFetch } from '../firebase';
import { BusinessPlanExtractedProfile } from '../types/crm';

async function parseApiResponse<T>(resp: Response): Promise<T> {
  const body = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(body.error || `Request failed with status ${resp.status}`);
  }
  return body;
}

export async function analyzeBusinessPlanDocument(
  payload: {
    fileName: string;
    mimeType: string;
    base64Data?: string;
    textContent?: string;
    existingCompanyName?: string;
  },
  signal?: AbortSignal,
): Promise<{ extraction: BusinessPlanExtractedProfile }> {
  const resp = await authFetch('/api/company/analyze-business-plan', {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  });
  return parseApiResponse(resp);
}
