import { authFetch } from '../firebase';
import { BusinessPlanHorizon, BusinessPlanType } from '../types/crm';

export interface GenerateBusinessPlanDraftPayload {
  planTitle: string;
  planType: BusinessPlanType;
  planningHorizon: BusinessPlanHorizon;
  targetYear: string;
  companyContext: Record<string, unknown>;
  financialInputs: Record<string, unknown>;
  sectionOnly?:
    | 'executiveSummary'
    | 'companyOverview'
    | 'marketAnalysis'
    | 'servicesAndCompetitiveEdge'
    | 'salesAndTenderStrategy'
    | 'operationsAndDelivery'
    | 'teamAndGovernance'
    | 'riskAndCompliancePlan'
    | 'milestonesText';
}

export type BusinessPlanDraftResponse = Partial<{
  executiveSummary: string;
  companyOverview: string;
  marketAnalysis: string;
  servicesAndCompetitiveEdge: string;
  salesAndTenderStrategy: string;
  operationsAndDelivery: string;
  teamAndGovernance: string;
  riskAndCompliancePlan: string;
  milestonesText: string;
}>;

export async function generateBusinessPlanDraft(
  payload: GenerateBusinessPlanDraftPayload,
): Promise<BusinessPlanDraftResponse> {
  const res = await authFetch('/api/business-plan/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as {
    draft?: BusinessPlanDraftResponse;
    error?: string;
  };
  if (!res.ok || !body.draft) {
    throw new Error(body.error || 'Unable to generate business plan draft.');
  }
  return body.draft;
}
