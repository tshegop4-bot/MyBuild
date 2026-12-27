export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

/**
 * Validation limits synchronized verbatim with firebase-blueprint.json & firestore.rules.
 */
export const VALIDATION_LIMITS = {
  idMax: 128,
  displayNameMin: 1,
  displayNameMax: 100,
  emailMax: 160,
  phoneMax: 40,
  companyNameMin: 2,
  companyNameMax: 120,
  orgNameMin: 2,
  orgNameMax: 140,
  titleMin: 2,
  titleMax: 160,
  codeMin: 2,
  codeMax: 32,
  addressMin: 2,
  addressMax: 220,
  licenseMax: 64,
  regionMax: 100,
  dateMax: 32,
  weatherMax: 64,
  notesMax: 1000,
  summaryMax: 1200,
  imageMax: 300,
  fileNameMax: 180,
  mimeTypeMax: 100,
  scopeTaskMax: 180,
  dispatchNotesMax: 500,
  tenderCsdMax: 40,
  tenderCidbMax: 32,
  tenderProvinceMax: 40,
  tenderCapabilitiesMax: 400,
  tenderIssuerMax: 120,
  tenderOcrNotesMax: 600,
  tenderOcidMax: 128,
  tenderRefMax: 64,
  tenderTitleMax: 180,
  tenderEntityMax: 160,
  tenderCategoryMax: 40,
  tenderCurrencyMax: 12,
  tenderPortalUrlMax: 300,
  tenderBiddingMethodMax: 200,
  tenderRationaleMax: 1000,
  tenderMissingDocsMax: 600,
  tenderDraftBodyMax: 3500,
  tenderDraftPricingMax: 1500,
  tenderEnquiryNameMax: 120,
  directorIdMax: 40,
  directorRoleMax: 64,
  websiteUrlMax: 240,
  logoUrlMax: 300,
  taglineMax: 140,
  bpTargetYearMax: 12,
  bpNarrativeMax: 2500,
  bpTeamRiskMax: 2000,
  bpMilestonesMax: 2000,
  milestoneNotesMax: 600,
  expenseUnitMax: 32,
  invoiceNumberMax: 64,
  budgetNotesMax: 500,
} as const;

export type PlanTier = 'Starter' | 'Operations' | 'Enterprise';
export type ClientSector = 'Commercial' | 'Industrial' | 'Residential' | 'Civic';
export type ClientStatus = 'active' | 'prospect' | 'archived';
export type ProjectType = 'Commercial' | 'Industrial' | 'Tenant Improvement' | 'Civic' | 'Residential';
export type LeadStage = 'inquiry' | 'site-walk' | 'estimating' | 'bid-submitted' | 'won' | 'lost';
export type ProjectStatus = 'precon' | 'active' | 'inspection' | 'punchlist' | 'completed';
export type EstimateStatus = 'draft' | 'sent' | 'approved' | 'rejected';
export type SubTrade =
  | 'Structural Steel'
  | 'Concrete'
  | 'MEP'
  | 'Electrical'
  | 'Glazing'
  | 'Roofing'
  | 'Earthwork'
  | 'Finish Carpentry';
export type CoiStatus = 'verified' | 'expiring' | 'expired';
export type ComplianceDocType =
  | 'COI - General Liability'
  | 'COIDA Letter of Good Standing'
  | 'SARS Tax Clearance / PIN'
  | 'Trade License'
  | 'Safety Plan'
  | 'Workers Comp'
  | 'W-9';
export type ComplianceDocStatus = 'verified' | 'pending-review' | 'expired';
export type DispatchStatus = 'scheduled' | 'on-site' | 'completed' | 'delayed';
export type FieldLogType = 'daily-log' | 'rfi' | 'change-order' | 'safety';
export type FieldLogStatus = 'open' | 'in-review' | 'resolved';

export type TenderCsdStatus = 'Compliant' | 'Pending' | 'Non-Compliant';
export type TenderDocType =
  | 'CSD Summary Report'
  | 'CIDB Certificate'
  | 'COIDA Letter of Good Standing'
  | 'UIF Registration / Certificate'
  | 'CIPC Documents'
  | 'Director Certified IDs'
  | 'SARS Tax Compliance / PIN'
  | 'B-BBEE Certificate'
  | 'Tax Clearance PIN'
  | 'CIPC Registration';
export type TenderDocStatus = 'verified' | 'expiring' | 'expired';
export type TenderWorkflowStatus =
  | 'discovered'
  | 'qualified'
  | 'draft-ready'
  | 'submitted-portal'
  | 'declined';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: 'owner' | 'manager';
  activeCompanyId?: string;
  createdAt: string;
  updatedAt: string;
}

export type ThemeFontPairing =
  | 'jakarta-dm'
  | 'inter-clean'
  | 'editorial-serif'
  | 'industrial-grotesk';
export type ThemeCornerStyle = 'sharp' | 'rounded' | 'pill';
export type ThemeDefaultMode = 'system' | 'light' | 'dark';

export interface CompanyBrandTheme {
  websiteUrl: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  accentBgColor: string;
  surfaceBgColor: string;
  stripBgColor: string;
  fontPairing: ThemeFontPairing;
  cornerStyle: ThemeCornerStyle;
  defaultMode: ThemeDefaultMode;
  tagline: string;
}

export interface Company {
  id: string;
  ownerId: string;
  name: string;
  licenseNumber: string;
  region: string;
  planTier: PlanTier;
  annualRevenueTarget: number;
  seededDemo: boolean;
  brandTheme?: CompanyBrandTheme;
  createdAt: string;
  updatedAt: string;
}

export interface ClientAccount {
  id: string;
  companyId: string;
  ownerId: string;
  organizationName: string;
  primaryContact: string;
  email: string;
  phone: string;
  billingAddress: string;
  sector: ClientSector;
  status: ClientStatus;
  createdAt: string;
  updatedAt: string;
}

export interface LeadDeal {
  id: string;
  companyId: string;
  ownerId: string;
  title: string;
  clientName: string;
  contactEmail: string;
  contactPhone: string;
  projectType: ProjectType;
  stage: LeadStage;
  estimatedValue: number;
  probability: number;
  targetCloseDate: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConstructionProject {
  id: string;
  companyId: string;
  ownerId: string;
  projectCode: string;
  name: string;
  clientName: string;
  siteAddress: string;
  status: ProjectStatus;
  contractValue: number;
  spentToDate: number;
  progressPct: number;
  superintendent: string;
  startDate: string;
  targetEndDate: string;
  coverImage: string;
  createdAt: string;
  updatedAt: string;
}

export type MilestonePhase =
  | 'planning'
  | 'permitting'
  | 'site-prep'
  | 'foundation'
  | 'framing'
  | 'mep-rough-in'
  | 'exterior'
  | 'finishing'
  | 'inspection'
  | 'handover'
  | 'custom';

export type MilestoneStatus = 'not-started' | 'in-progress' | 'delayed' | 'completed';

export interface ProjectMilestone {
  id: string;
  companyId: string;
  ownerId: string;
  projectId: string;
  projectName: string;
  phase: MilestonePhase;
  title: string;
  sequenceOrder: number;
  status: MilestoneStatus;
  progressPct: number;
  dueDate: string;
  assignee: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export const MILESTONE_PHASE_META: Record<
  MilestonePhase,
  { label: string; shortLabel: string; defaultOrder: number }
> = {
  planning: { label: 'Planning & Design', shortLabel: 'Planning', defaultOrder: 1 },
  permitting: { label: 'Permitting & Approvals', shortLabel: 'Permitting', defaultOrder: 2 },
  'site-prep': { label: 'Site Prep & Excavation', shortLabel: 'Site Prep', defaultOrder: 3 },
  foundation: { label: 'Foundation & Slab', shortLabel: 'Foundation', defaultOrder: 4 },
  framing: { label: 'Framing & Structure', shortLabel: 'Framing', defaultOrder: 5 },
  'mep-rough-in': { label: 'MEP Rough-In', shortLabel: 'MEP Rough-In', defaultOrder: 6 },
  exterior: { label: 'Exterior Envelope & Roofing', shortLabel: 'Exterior', defaultOrder: 7 },
  finishing: { label: 'Interior Finishing', shortLabel: 'Finishing', defaultOrder: 8 },
  inspection: { label: 'Final Inspection & Punchlist', shortLabel: 'Inspection', defaultOrder: 9 },
  handover: { label: 'Closeout & Handover', shortLabel: 'Handover', defaultOrder: 10 },
  custom: { label: 'Custom Phase', shortLabel: 'Custom', defaultOrder: 11 },
};

export interface EstimateBid {
  id: string;
  companyId: string;
  ownerId: string;
  estimateCode: string;
  title: string;
  clientName: string;
  status: EstimateStatus;
  laborCost: number;
  materialCost: number;
  subCost: number;
  overheadPct: number;
  totalAmount: number;
  validUntil: string;
  scopeSummary: string;
  createdAt: string;
  updatedAt: string;
}

export interface Subcontractor {
  id: string;
  companyId: string;
  ownerId: string;
  companyName: string;
  trade: SubTrade;
  contactName: string;
  email: string;
  phone: string;
  licenseNumber: string;
  insuranceExpiry: string;
  coiStatus: CoiStatus;
  rating: number;
  createdAt: string;
  updatedAt: string;
}

export interface SubcontractorDocument {
  id: string;
  companyId: string;
  ownerId: string;
  subcontractorId: string;
  subcontractorName: string;
  docType: ComplianceDocType;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  policyNumber: string;
  coverageLimit: number;
  expirationDate: string;
  complianceStatus: ComplianceDocStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SubcontractorDispatch {
  id: string;
  companyId: string;
  ownerId: string;
  subcontractorId: string;
  subcontractorName: string;
  trade: SubTrade;
  projectId: string;
  projectName: string;
  scopeTask: string;
  shiftDate: string;
  endDate: string;
  crewSize: number;
  dispatchStatus: DispatchStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type ExpenseCategory = 'material' | 'subcontractor' | 'labor' | 'equipment' | 'overhead';
export type ExpensePaymentStatus = 'pending' | 'approved' | 'paid' | 'disputed';

export const EXPENSE_CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; shortLabel: string; colorClass: string }
> = {
  material: { label: 'Materials & Supplies', shortLabel: 'Materials', colorClass: 'bg-emerald-600 dark:bg-emerald-500' },
  subcontractor: { label: 'Subcontractor Invoices', shortLabel: 'Subcontractors', colorClass: 'bg-amber-600 dark:bg-amber-500' },
  labor: { label: 'Direct Labor', shortLabel: 'Labor', colorClass: 'bg-sky-600 dark:bg-sky-500' },
  equipment: { label: 'Equipment & Plant', shortLabel: 'Equipment', colorClass: 'bg-indigo-600 dark:bg-indigo-500' },
  overhead: { label: 'Site Overhead & Fees', shortLabel: 'Overhead', colorClass: 'bg-stone-500 dark:bg-stone-400' },
};

export interface ProjectExpense {
  id: string;
  companyId: string;
  ownerId: string;
  projectId: string;
  projectName: string;
  category: ExpenseCategory;
  description: string;
  vendorName: string;
  subcontractorId: string;
  invoiceNumber: string;
  expenseDate: string;
  dueDate: string;
  quantity: number;
  unit: string;
  unitCost: number;
  amount: number;
  paymentStatus: ExpensePaymentStatus;
  notes: string;
  hasAttachment: boolean;
  invoiceFileName: string;
  invoiceFileSizeBytes: number;
  invoiceMimeType: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectBudget {
  id: string;
  companyId: string;
  ownerId: string;
  projectId: string;
  projectName: string;
  materialBudget: number;
  subcontractorBudget: number;
  laborBudget: number;
  equipmentBudget: number;
  overheadBudget: number;
  contingencyPct: number;
  totalEstimatedBudget: number;
  sourceEstimateId: string;
  sourceEstimateCode: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface FieldLog {
  id: string;
  companyId: string;
  ownerId: string;
  projectId: string;
  projectName: string;
  logType: FieldLogType;
  title: string;
  summary: string;
  weather: string;
  crewCount: number;
  status: FieldLogStatus;
  impactAmount: number;
  logDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface TenderComplianceProfile {
  id: string;
  companyId: string;
  ownerId: string;
  csdNumber: string;
  csdStatus: TenderCsdStatus;
  bbbeeLevel: number;
  cidbGrade: string;
  cidbCrsNumber: string;
  cipcRegistrationNumber: string;
  sarsTaxNumber: string;
  taxClearancePin: string;
  taxClearanceExpiry: string;
  uifReferenceNumber: string;
  coidaNumber: string;
  physicalAddress: string;
  contactPhone: string;
  primaryProvince: string;
  coreCapabilities: string;
  alertEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyDirector {
  id: string;
  companyId: string;
  ownerId: string;
  fullName: string;
  idNumber: string;
  roleTitle: string;
  shareholdingPct: number;
  email: string;
  phone: string;
  idVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TenderVaultDocument {
  id: string;
  companyId: string;
  ownerId: string;
  docType: TenderDocType;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  registrationOrPin: string;
  issuer: string;
  expirationDate: string;
  status: TenderDocStatus;
  ocrNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface TenderOpportunity {
  id: string;
  companyId: string;
  ownerId: string;
  ocid: string;
  referenceCode: string;
  title: string;
  procuringEntity: string;
  province: string;
  category: string;
  closingDate: string;
  estimatedValue: number;
  currency: string;
  portalUrl: string;
  workflowStatus: TenderWorkflowStatus;
  qualified: boolean;
  matchScore: number;
  biddingMethodSuggestion: string;
  rationaleSummary: string;
  missingDocsSummary: string;
  draftCoverLetter: string;
  draftMethodology: string;
  draftPricingNotes: string;
  reminderEnabled: boolean;
  reminderLeadDays: number;
  enquiryContactName?: string;
  enquiryContactEmail?: string;
  enquiryContactPhone?: string;
  briefingSession?: boolean;
  briefingSessionDate?: string;
  createdAt: string;
  updatedAt: string;
}

export type ProcurementNoticeType = 'tender' | 'rfq';

export interface DiscoveredOcdsTender {
  ocid: string;
  tenderId: string;
  referenceCode: string;
  title: string;
  description: string;
  procuringEntity: string;
  category: string;
  noticeType?: ProcurementNoticeType;
  procurementMethodDetails?: string;
  province: string;
  closingDate: string;
  publishedDate: string;
  estimatedValue: number;
  currency: string;
  submissionMethod: string;
  enquiryContactName?: string;
  enquiryContactEmail?: string;
  enquiryContactPhone?: string;
  briefingSession?: boolean;
  briefingSessionDate?: string;
  portalUrl: string;
  documents: Array<{
    id: string;
    title: string;
    url: string;
    format: string;
  }>;
}

export interface TenderEvaluationResult {
  qualified: boolean;
  matchScore: number;
  biddingMethodSuggestion: string;
  missingDocuments: string[];
  complianceChecks: string[];
  keyRisks: string[];
  recommendedNextSteps: string[];
  rationaleSummary: string;
  readyToSubmit: boolean;
  deterministicAlerts: string[];
}

export interface TenderOcrVerificationResult {
  detectedDocType: string;
  registrationOrPin: string;
  issuer: string;
  expiryDate: string;
  isComplete: boolean;
  verificationNotes: string;
}

export interface TenderDraftPackage {
  coverLetter: string;
  technicalMethodology: string;
  pricingScheduleNotes: string;
  riskMitigationPlan: string;
  complianceChecklist: Array<{
    formCode: string;
    requirement: string;
    status: string;
    note: string;
  }>;
  generatedAt: string;
  portalUrl: string;
  humanSubmissionNotice: string;
}

export type BusinessPlanType =
  | 'annual-growth'
  | 'bank-funding'
  | 'tender-expansion'
  | 'cidb-upgrade'
  | 'custom';

export type BusinessPlanStatus = 'draft' | 'in-review' | 'approved';
export type BusinessPlanHorizon = '1-year' | '3-year' | '5-year';

export interface BusinessPlan {
  id: string;
  companyId: string;
  ownerId: string;
  title: string;
  planType: BusinessPlanType;
  status: BusinessPlanStatus;
  planningHorizon: BusinessPlanHorizon;
  targetYear: string;
  executiveSummary: string;
  companyOverview: string;
  marketAnalysis: string;
  servicesAndCompetitiveEdge: string;
  salesAndTenderStrategy: string;
  operationsAndDelivery: string;
  teamAndGovernance: string;
  riskAndCompliancePlan: string;
  year1Revenue: number;
  year2Revenue: number;
  year3Revenue: number;
  grossMarginPct: number;
  monthlyFixedOverhead: number;
  startupOrCapexBudget: number;
  fundingRequired: number;
  workingCapitalMonths: number;
  milestonesText: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessPlanExtractedDirector {
  fullName: string;
  idNumber: string;
  roleTitle: string;
  shareholdingPct: number;
  email: string;
  phone: string;
}

export interface BusinessPlanExtractedProfile {
  company: {
    name: string;
    licenseNumber: string;
    region: string;
    annualRevenueTarget: number;
  };
  statutory: {
    cipcRegistrationNumber: string;
    sarsTaxNumber: string;
    taxClearancePin: string;
    taxClearanceExpiry: string;
    csdNumber: string;
    csdStatus: TenderCsdStatus;
    cidbCrsNumber: string;
    cidbGrade: string;
    coidaNumber: string;
    uifReferenceNumber: string;
    bbbeeLevel: number;
    physicalAddress: string;
    contactPhone: string;
    primaryProvince: string;
    alertEmail: string;
    coreCapabilities: string;
  };
  directors: BusinessPlanExtractedDirector[];
  businessPlan: {
    title: string;
    planType: BusinessPlanType;
    planningHorizon: BusinessPlanHorizon;
    targetYear: string;
    executiveSummary: string;
    companyOverview: string;
    marketAnalysis: string;
    servicesAndCompetitiveEdge: string;
    salesAndTenderStrategy: string;
    operationsAndDelivery: string;
    teamAndGovernance: string;
    riskAndCompliancePlan: string;
    year1Revenue: number;
    year2Revenue: number;
    year3Revenue: number;
    grossMarginPct: number;
    monthlyFixedOverhead: number;
    startupOrCapexBudget: number;
    fundingRequired: number;
    workingCapitalMonths: number;
    milestonesText: string;
  };
  extractionNotes: string;
  detectedFieldsCount: number;
}

export type WorkspaceSection =
  | 'overview'
  | 'company-profile'
  | 'pipeline'
  | 'tenders'
  | 'projects'
  | 'milestones'
  | 'estimates'
  | 'expenses'
  | 'business-plan'
  | 'subcontractors'
  | 'field-logs'
  | 'clients'
  | 'settings';

export interface MandatoryComplianceRequirement {
  key: string;
  label: string;
  shortLabel: string;
  issuer: string;
  description: string;
  uploadDocType: TenderDocType;
  acceptedDocTypes: TenderDocType[];
  requiresDirectorRecord?: boolean;
}

export const MANDATORY_COMPLIANCE_DOCS: MandatoryComplianceRequirement[] = [
  {
    key: 'csd',
    label: 'CSD Summary Report',
    shortLabel: 'CSD Report',
    issuer: 'National Treasury',
    description: 'Central Supplier Database registration report with active MAAA number.',
    uploadDocType: 'CSD Summary Report',
    acceptedDocTypes: ['CSD Summary Report'],
  },
  {
    key: 'cidb',
    label: 'CIDB Certificate',
    shortLabel: 'CIDB',
    issuer: 'Construction Industry Development Board',
    description: 'Active CIDB contractor grading registration certificate (GB / CE / ME / SQ).',
    uploadDocType: 'CIDB Certificate',
    acceptedDocTypes: ['CIDB Certificate'],
  },
  {
    key: 'coida',
    label: 'Letter of Good Standing (COIDA)',
    shortLabel: 'Letter of Good Standing',
    issuer: 'Compensation Fund / FEM',
    description: 'Current COIDA Return of Earnings & Letter of Good Standing.',
    uploadDocType: 'COIDA Letter of Good Standing',
    acceptedDocTypes: ['COIDA Letter of Good Standing'],
  },
  {
    key: 'uif',
    label: 'UIF Registration / Compliance Certificate',
    shortLabel: 'UIF',
    issuer: 'Dept. of Employment & Labour (UIF)',
    description: 'Unemployment Insurance Fund employer compliance certificate.',
    uploadDocType: 'UIF Registration / Certificate',
    acceptedDocTypes: ['UIF Registration / Certificate'],
  },
  {
    key: 'cipc',
    label: 'CIPC Company Documents',
    shortLabel: 'CIPC Documents',
    issuer: 'CIPC',
    description: 'CoR 14.3 registration certificate, MOI, or annual return / beneficial ownership.',
    uploadDocType: 'CIPC Documents',
    acceptedDocTypes: ['CIPC Documents', 'CIPC Registration'],
  },
  {
    key: 'directors',
    label: 'Director Details & Certified IDs',
    shortLabel: 'Director Details',
    issuer: 'Dept. of Home Affairs / Commissioner of Oaths',
    description: 'Certified ID copies of all active directors matching CIPC records.',
    uploadDocType: 'Director Certified IDs',
    acceptedDocTypes: ['Director Certified IDs'],
    requiresDirectorRecord: true,
  },
  {
    key: 'sars',
    label: 'SARS Tax Clearance / TCS PIN',
    shortLabel: 'SARS Documents',
    issuer: 'South African Revenue Service (SARS)',
    description: 'SARS Tax Compliance Status (TCS) PIN letter and Income Tax/VAT verification.',
    uploadDocType: 'SARS Tax Compliance / PIN',
    acceptedDocTypes: ['SARS Tax Compliance / PIN', 'Tax Clearance PIN'],
  },
  {
    key: 'bbbee',
    label: 'B-BBEE Certificate / Sworn Affidavit',
    shortLabel: 'B-BBEE Certificate',
    issuer: 'SANAS Agency / CIPC / Commissioner of Oaths',
    description: 'Valid B-BBEE verification certificate or EME/QSE sworn affidavit for 80/20 & 90/10 preference scoring.',
    uploadDocType: 'B-BBEE Certificate',
    acceptedDocTypes: ['B-BBEE Certificate'],
  },
];

export function matchMandatoryDoc(
  req: MandatoryComplianceRequirement,
  docs: TenderVaultDocument[],
): TenderVaultDocument | undefined {
  return docs.find((d) => req.acceptedDocTypes.includes(d.docType));
}

export function clampStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, VALIDATION_LIMITS.idMax);
  return cleaned || `id_${Date.now()}`;
}

export function isoOffsetDate(days = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatCurrency(amount: number, currency = 'ZAR'): string {
  try {
    return new Intl.NumberFormat(currency === 'ZAR' ? 'en-ZA' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(Number.isFinite(amount) ? amount : 0);
  } catch {
    return `${currency === 'ZAR' ? 'R' : currency} ${Math.round(Number.isFinite(amount) ? amount : 0).toLocaleString()}`;
  }
}
