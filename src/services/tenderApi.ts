import { authFetch } from '../firebase';
import {
  DiscoveredOcdsTender,
  TenderComplianceProfile,
  TenderDraftPackage,
  TenderEvaluationResult,
  TenderOcrVerificationResult,
  TenderVaultDocument,
} from '../types/crm';

async function parseApiResponse<T>(resp: Response): Promise<T> {
  const body = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(body.error || `Request failed with status ${resp.status}`);
  }
  return body;
}

export async function discoverOcdsTenders(params: {
  province?: string;
  category?: string;
  noticeType?: 'all' | 'tender' | 'rfq';
  keyword?: string;
  tenderNumber?: string;
  dateFrom?: string;
  dateTo?: string;
  pageNumber?: number;
  pageSize?: number;
}): Promise<{
  tenders: DiscoveredOcdsTender[];
  counts?: { all: number; tenders: number; rfqs: number };
  totalRaw: number;
  source: string;
  fetchedAt: string;
  warning?: string;
}> {
  const qs = new URLSearchParams();
  if (params.province) qs.set('province', params.province);
  if (params.category) qs.set('category', params.category);
  if (params.noticeType) qs.set('noticeType', params.noticeType);
  if (params.keyword) qs.set('keyword', params.keyword);
  if (params.tenderNumber) qs.set('tenderNumber', params.tenderNumber);
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.pageNumber) qs.set('pageNumber', String(params.pageNumber));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));

  const resp = await authFetch(`/api/tenders/discover?${qs.toString()}`);
  return parseApiResponse(resp);
}

export async function evaluateTenderMatch(payload: {
  tender: {
    referenceCode: string;
    title: string;
    description: string;
    procuringEntity: string;
    province: string;
    category: string;
    noticeType?: 'tender' | 'rfq';
    procurementMethodDetails?: string;
    closingDate: string;
    estimatedValue: number;
    currency: string;
  };
  companyProfile: Pick<
    TenderComplianceProfile,
    | 'csdNumber'
    | 'csdStatus'
    | 'bbbeeLevel'
    | 'cidbGrade'
    | 'taxClearancePin'
    | 'taxClearanceExpiry'
    | 'primaryProvince'
    | 'coreCapabilities'
  > & {
    cidbCrsNumber?: string;
    cipcRegistrationNumber?: string;
    sarsTaxNumber?: string;
    uifReferenceNumber?: string;
    coidaNumber?: string;
    directorCount?: number;
  };
  complianceDocs: Array<Pick<TenderVaultDocument, 'docType' | 'expirationDate' | 'status'>>;
}): Promise<{ evaluation: TenderEvaluationResult }> {
  const resp = await authFetch('/api/tenders/evaluate', {
    method: 'POST',
    body: JSON.stringify({
      tender: payload.tender,
      companyProfile: payload.companyProfile,
      complianceDocs: payload.complianceDocs.map((d) => ({
        docType: d.docType,
        expirationDate: d.expirationDate,
        complianceStatus: d.status,
      })),
    }),
  });
  return parseApiResponse(resp);
}

export async function verifyComplianceDocumentOcr(
  payload: {
    fileName: string;
    mimeType: string;
    base64Data: string;
    expectedDocType: string;
  },
  signal?: AbortSignal,
): Promise<{ verification: TenderOcrVerificationResult }> {
  const resp = await authFetch('/api/tenders/verify-document', {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  });
  return parseApiResponse(resp);
}

export async function generateTenderBidDraft(payload: {
  tender: {
    referenceCode: string;
    title: string;
    procuringEntity: string;
    province: string;
    category: string;
    noticeType?: 'tender' | 'rfq';
    closingDate: string;
    estimatedValue: number;
    currency: string;
  };
  companyProfile: Pick<
    TenderComplianceProfile,
    | 'csdNumber'
    | 'csdStatus'
    | 'bbbeeLevel'
    | 'cidbGrade'
    | 'taxClearancePin'
    | 'taxClearanceExpiry'
    | 'primaryProvince'
    | 'coreCapabilities'
  > & {
    companyName: string;
    cidbCrsNumber?: string;
    cipcRegistrationNumber?: string;
    sarsTaxNumber?: string;
    uifReferenceNumber?: string;
    coidaNumber?: string;
    physicalAddress?: string;
    contactPhone?: string;
    alertEmail?: string;
    directorCount?: number;
    directors?: Array<{
      fullName: string;
      roleTitle: string;
      shareholdingPct: number;
      idVerified: boolean;
    }>;
  };
  evaluation?: Partial<TenderEvaluationResult>;
}): Promise<{ draft: TenderDraftPackage }> {
  const resp = await authFetch('/api/tenders/generate-draft', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return parseApiResponse(resp);
}
