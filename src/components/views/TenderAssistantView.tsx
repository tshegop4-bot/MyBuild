import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  FileUp,
  Printer,
  Radar,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  Company,
  CompanyDirector,
  DiscoveredOcdsTender,
  formatCurrency,
  TenderComplianceProfile,
  TenderCsdStatus,
  TenderDocStatus,
  TenderDocType,
  TenderDraftPackage,
  TenderEvaluationResult,
  TenderOpportunity,
  TenderVaultDocument,
  TenderWorkflowStatus,
  UserProfile,
  VALIDATION_LIMITS,
} from '../../types/crm';
import {
  deleteComplianceFileBlob,
  getComplianceFileBlob,
  storeComplianceFileBlob,
} from '../../services/fileVault';
import {
  discoverOcdsTenders,
  evaluateTenderMatch,
  generateTenderBidDraft,
  verifyComplianceDocumentOcr,
} from '../../services/tenderApi';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { StatusText } from '../ui/StatusText';

interface TenderAssistantViewProps {
  company: Company;
  userProfile: UserProfile;
  tenderProfiles: TenderComplianceProfile[];
  tenderDocs: TenderVaultDocument[];
  tenderOpportunities: TenderOpportunity[];
  companyDirectors?: CompanyDirector[];
  onSaveProfile: (
    data: Omit<TenderComplianceProfile, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<string>;
  onSaveVaultDoc: (
    data: Omit<TenderVaultDocument, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => Promise<string>;
  onUpdateVaultDoc: (
    docId: string,
    updates: Pick<TenderVaultDocument, 'status' | 'expirationDate' | 'registrationOrPin' | 'ocrNotes'>,
  ) => Promise<void>;
  onDeleteVaultDoc: (docId: string) => Promise<void>;
  onSaveOpportunity: (
    data: Omit<TenderOpportunity, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<string>;
  onUpdateWorkflowAndReminder: (
    tenderId: string,
    workflowStatus: TenderWorkflowStatus,
    reminderEnabled: boolean,
    reminderLeadDays: number,
  ) => Promise<void>;
  onDeleteOpportunity: (tenderId: string) => Promise<void>;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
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
  'National',
];

const TENDER_DOC_TYPES: TenderDocType[] = [
  'CSD Summary Report',
  'CIDB Certificate',
  'COIDA Letter of Good Standing',
  'UIF Registration / Certificate',
  'CIPC Documents',
  'Director Certified IDs',
  'SARS Tax Compliance / PIN',
  'B-BBEE Certificate',
];

function isoOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function getDaysUntil(dateStr: string): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return null;
  const target = new Date(`${dateStr.slice(0, 10)}T23:59:59`);
  const now = new Date();
  return Math.ceil((target.getTime() - now.getTime()) / 86_400_000);
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function computeDocStatusFromExpiry(expiryStr: string): TenderDocStatus {
  const days = getDaysUntil(expiryStr);
  if (days === null) return 'verified';
  if (days < 0) return 'expired';
  if (days <= 30) return 'expiring';
  return 'verified';
}

function safePortalUrl(url: string | undefined): string {
  const trimmed = (url || '').trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : 'https://www.etenders.gov.za/';
}

export function TenderAssistantView({
  company,
  userProfile,
  tenderProfiles,
  tenderDocs,
  tenderOpportunities,
  companyDirectors = [],
  onSaveProfile,
  onSaveVaultDoc,
  onUpdateVaultDoc,
  onDeleteVaultDoc,
  onSaveOpportunity,
  onUpdateWorkflowAndReminder,
  onDeleteOpportunity,
  externalCreateOpen,
  onCloseExternalCreate,
}: TenderAssistantViewProps) {
  const [activeTab, setActiveTab] = useState<'discover' | 'pipeline' | 'vault' | 'profile'>('discover');

  const existingProfile = tenderProfiles[0] || null;

  // Profile form state
  const [profileForm, setProfileForm] = useState({
    csdNumber: existingProfile?.csdNumber || '',
    csdStatus: (existingProfile?.csdStatus || 'Compliant') as TenderCsdStatus,
    bbbeeLevel: existingProfile?.bbbeeLevel || 2,
    cidbGrade: existingProfile?.cidbGrade || '7GB / 6CE',
    taxClearancePin: existingProfile?.taxClearancePin || '',
    taxClearanceExpiry: existingProfile?.taxClearanceExpiry || isoOffset(180),
    primaryProvince: existingProfile?.primaryProvince || 'Gauteng',
    coreCapabilities:
      existingProfile?.coreCapabilities ||
      'Commercial buildings, structural concrete, civil infrastructure, industrial warehousing, MEP retrofits.',
    alertEmail: existingProfile?.alertEmail || userProfile.email || '',
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (existingProfile) {
      setProfileForm({
        csdNumber: existingProfile.csdNumber,
        csdStatus: existingProfile.csdStatus,
        bbbeeLevel: existingProfile.bbbeeLevel,
        cidbGrade: existingProfile.cidbGrade,
        taxClearancePin: existingProfile.taxClearancePin,
        taxClearanceExpiry: existingProfile.taxClearanceExpiry,
        primaryProvince: existingProfile.primaryProvince,
        coreCapabilities: existingProfile.coreCapabilities,
        alertEmail: existingProfile.alertEmail || userProfile.email || '',
      });
    }
  }, [existingProfile, userProfile.email]);

  // Discovery filters & live OCDS feed state
  const [keyword, setKeyword] = useState('');
  const [provinceFilter, setProvinceFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('construction');
  const [dateFrom, setDateFrom] = useState(() => isoOffset(-45));
  const [dateTo, setDateTo] = useState(() => isoOffset(0));
  const [discovering, setDiscovering] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [discoveredTenders, setDiscoveredTenders] = useState<DiscoveredOcdsTender[]>([]);
  const [feedMeta, setFeedMeta] = useState<{ totalRaw: number; source: string; fetchedAt: string } | null>(null);

  // Evaluation state & detail modal
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [evalModalData, setEvalModalData] = useState<{
    tender: DiscoveredOcdsTender;
    evaluation: TenderEvaluationResult;
    savedOpportunityId: string;
  } | null>(null);

  // Custom RFP Modal
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customSaving, setCustomSaving] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [customForm, setCustomForm] = useState({
    referenceCode: '',
    title: '',
    procuringEntity: '',
    province: 'Gauteng',
    category: 'works',
    closingDate: isoOffset(14),
    estimatedValue: 4500000,
    currency: 'ZAR',
    description: '',
    portalUrl: 'https://www.etenders.gov.za/',
  });

  // Draft Studio Modal
  const [draftGeneratingId, setDraftGeneratingId] = useState<string | null>(null);
  const [draftModalOpp, setDraftModalOpp] = useState<TenderOpportunity | null>(null);
  const [draftChecklist, setDraftChecklist] = useState<TenderDraftPackage['complianceChecklist']>([]);
  const [draftRiskPlan, setDraftRiskPlan] = useState('');
  const [draftNotice, setDraftNotice] = useState(
    'Human-in-the-loop safeguard: Review all generated SBD disclosures, sign physically/digitally as authorized officer, and perform final submission via the official eTenders portal.',
  );
  const [draftEdit, setDraftEdit] = useState({
    coverLetter: '',
    technicalMethodology: '',
    pricingScheduleNotes: '',
  });
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

  // Portal submit / delete confirmation dialogs
  const [submitConfirmTarget, setSubmitConfirmTarget] = useState<TenderOpportunity | null>(null);
  const [deleteOppTarget, setDeleteOppTarget] = useState<TenderOpportunity | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Vault Document Upload & AI OCR
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [ocrScanning, setOcrScanning] = useState(false);
  const [docSaving, setDocSaving] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] = useState<TenderVaultDocument | null>(null);
  const [docForm, setDocForm] = useState({
    docType: 'CSD Summary Report' as TenderDocType,
    registrationOrPin: '',
    issuer: '',
    expirationDate: isoOffset(365),
    status: 'verified' as TenderDocStatus,
    ocrNotes: '',
  });

  const [workflowFilter, setWorkflowFilter] = useState<string>('all');
  const [globalError, setGlobalError] = useState<string | null>(null);

  const isCustomModalOpen = customModalOpen || Boolean(externalCreateOpen);

  useEffect(() => {
    if (externalCreateOpen) {
      setCustomError(null);
      setCustomForm({
        referenceCode: '',
        title: '',
        procuringEntity: '',
        province: 'Gauteng',
        category: 'works',
        closingDate: isoOffset(14),
        estimatedValue: 4500000,
        currency: 'ZAR',
        description: '',
        portalUrl: 'https://www.etenders.gov.za/',
      });
    }
  }, [externalCreateOpen]);

  // Compute upcoming closing deadlines within reminder window
  const urgentReminders = useMemo(() => {
    return tenderOpportunities
      .filter((t) => t.reminderEnabled && t.workflowStatus !== 'submitted-portal' && t.workflowStatus !== 'declined')
      .map((t) => ({ tender: t, daysLeft: getDaysUntil(t.closingDate) }))
      .filter((item): item is { tender: TenderOpportunity; daysLeft: number } =>
        item.daysLeft !== null && item.daysLeft >= 0 && item.daysLeft <= item.tender.reminderLeadDays,
      )
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [tenderOpportunities]);

  const expiringVaultDocs = useMemo(() => {
    return tenderDocs.filter((d) => {
      const days = getDaysUntil(d.expirationDate);
      return d.status !== 'verified' || (days !== null && days <= 30);
    });
  }, [tenderDocs]);

  const filteredOpportunities = useMemo(() => {
    return tenderOpportunities.filter(
      (o) => workflowFilter === 'all' || o.workflowStatus === workflowFilter,
    );
  }, [tenderOpportunities, workflowFilter]);

  const handleFetchLiveTenders = async () => {
    setDiscovering(true);
    setDiscoverError(null);
    try {
      const res = await discoverOcdsTenders({
        province: provinceFilter,
        category: categoryFilter,
        keyword,
        dateFrom,
        dateTo,
        pageNumber: 1,
        pageSize: 40,
      });
      setDiscoveredTenders(res.tenders);
      setFeedMeta({ totalRaw: res.totalRaw, source: res.source, fetchedAt: res.fetchedAt });
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : 'Failed to load live OCDS tenders.');
    } finally {
      setDiscovering(false);
    }
  };

  useEffect(() => {
    // Load initial live OCDS tender feed when user opens Tender Intelligence
    if (discoveredTenders.length === 0 && !discovering && !feedMeta) {
      void handleFetchLiveTenders();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buildProfilePayload = () => ({
    csdNumber: profileForm.csdNumber || 'MAAA-UNREGISTERED',
    csdStatus: profileForm.csdStatus,
    bbbeeLevel: Number(profileForm.bbbeeLevel) || 4,
    cidbGrade: profileForm.cidbGrade || '1GB',
    cidbCrsNumber: existingProfile?.cidbCrsNumber || '',
    cipcRegistrationNumber: existingProfile?.cipcRegistrationNumber || '',
    sarsTaxNumber: existingProfile?.sarsTaxNumber || '',
    taxClearancePin: profileForm.taxClearancePin,
    taxClearanceExpiry: profileForm.taxClearanceExpiry,
    uifReferenceNumber: existingProfile?.uifReferenceNumber || '',
    coidaNumber: existingProfile?.coidaNumber || '',
    primaryProvince: profileForm.primaryProvince || 'National',
    coreCapabilities: profileForm.coreCapabilities || company.name,
    directorCount: companyDirectors.length,
    directors: companyDirectors.map((d) => ({
      fullName: d.fullName,
      roleTitle: d.roleTitle,
      shareholdingPct: d.shareholdingPct,
      idVerified: d.idVerified,
    })),
  });

  const handleEvaluateDiscovered = async (tender: DiscoveredOcdsTender) => {
    setEvaluatingId(tender.ocid);
    setGlobalError(null);
    try {
      const { evaluation } = await evaluateTenderMatch({
        tender: {
          referenceCode: tender.referenceCode,
          title: tender.title,
          description: tender.description,
          procuringEntity: tender.procuringEntity,
          province: tender.province,
          category: tender.category,
          closingDate: tender.closingDate,
          estimatedValue: tender.estimatedValue,
          currency: tender.currency,
        },
        companyProfile: buildProfilePayload(),
        complianceDocs: tenderDocs.map((d) => ({
          docType: d.docType,
          expirationDate: d.expirationDate,
          status: d.status,
        })),
      });

      const existingOpp = tenderOpportunities.find((o) => o.ocid === tender.ocid);
      const missingCombined = [
        ...(evaluation.missingDocuments || []),
        ...(evaluation.deterministicAlerts || []),
      ]
        .slice(0, 6)
        .join(' | ');

      const oppId = await onSaveOpportunity(
        {
          ocid: tender.ocid,
          referenceCode: tender.referenceCode || 'OCDS-TND',
          title: tender.title,
          procuringEntity: tender.procuringEntity,
          province: tender.province,
          category: tender.category,
          closingDate: tender.closingDate || isoOffset(14),
          estimatedValue: tender.estimatedValue || 0,
          currency: tender.currency || 'ZAR',
          portalUrl: tender.portalUrl || 'https://www.etenders.gov.za/',
          workflowStatus:
            existingOpp?.workflowStatus === 'draft-ready'
              ? 'draft-ready'
              : evaluation.qualified
                ? 'qualified'
                : 'discovered',
          qualified: Boolean(evaluation.qualified),
          matchScore: Math.min(100, Math.max(0, Number(evaluation.matchScore) || 0)),
          biddingMethodSuggestion: evaluation.biddingMethodSuggestion || 'eSubmission via eTenders Portal',
          rationaleSummary: evaluation.rationaleSummary || '',
          missingDocsSummary: missingCombined,
          draftCoverLetter: existingOpp?.draftCoverLetter || '',
          draftMethodology: existingOpp?.draftMethodology || '',
          draftPricingNotes: existingOpp?.draftPricingNotes || '',
          reminderEnabled: existingOpp ? existingOpp.reminderEnabled : true,
          reminderLeadDays: existingOpp ? existingOpp.reminderLeadDays : 7,
        },
        existingOpp?.id,
      );

      setEvalModalData({
        tender,
        evaluation,
        savedOpportunityId: oppId,
      });
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Qualification evaluation failed.');
    } finally {
      setEvaluatingId(null);
    }
  };

  const handleAnalyzeCustomTender = async (e: React.FormEvent) => {
    e.preventDefault();
    if (customForm.title.trim().length < 2 || customForm.procuringEntity.trim().length < 2) {
      setCustomError('Enter both a tender title and procuring entity name.');
      return;
    }
    setCustomSaving(true);
    setCustomError(null);
    try {
      const refCode = customForm.referenceCode.trim() || `RFP-${Date.now().toString().slice(-5)}`;
      const ocid = `custom_${refCode.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}`;
      const syntheticTender: DiscoveredOcdsTender = {
        ocid,
        tenderId: refCode,
        referenceCode: refCode,
        title: customForm.title.trim(),
        description: customForm.description.trim() || customForm.title.trim(),
        procuringEntity: customForm.procuringEntity.trim(),
        category: customForm.category,
        province: customForm.province,
        closingDate: customForm.closingDate,
        publishedDate: isoOffset(0),
        estimatedValue: Number(customForm.estimatedValue) || 0,
        currency: customForm.currency,
        submissionMethod: 'Official Portal Submission',
        portalUrl: customForm.portalUrl.trim() || 'https://www.etenders.gov.za/',
        documents: [],
      };

      const { evaluation } = await evaluateTenderMatch({
        tender: syntheticTender,
        companyProfile: buildProfilePayload(),
        complianceDocs: tenderDocs.map((d) => ({
          docType: d.docType,
          expirationDate: d.expirationDate,
          status: d.status,
        })),
      });

      const missingCombined = [
        ...(evaluation.missingDocuments || []),
        ...(evaluation.deterministicAlerts || []),
      ]
        .slice(0, 6)
        .join(' | ');

      const oppId = await onSaveOpportunity({
        ocid,
        referenceCode: syntheticTender.referenceCode,
        title: syntheticTender.title,
        procuringEntity: syntheticTender.procuringEntity,
        province: syntheticTender.province,
        category: syntheticTender.category,
        closingDate: syntheticTender.closingDate,
        estimatedValue: syntheticTender.estimatedValue,
        currency: syntheticTender.currency,
        portalUrl: syntheticTender.portalUrl,
        workflowStatus: evaluation.qualified ? 'qualified' : 'discovered',
        qualified: Boolean(evaluation.qualified),
        matchScore: Math.min(100, Math.max(0, Number(evaluation.matchScore) || 0)),
        biddingMethodSuggestion: evaluation.biddingMethodSuggestion || '',
        rationaleSummary: evaluation.rationaleSummary || '',
        missingDocsSummary: missingCombined,
        draftCoverLetter: '',
        draftMethodology: '',
        draftPricingNotes: '',
        reminderEnabled: true,
        reminderLeadDays: 7,
      });

      setCustomModalOpen(false);
      onCloseExternalCreate?.();
      setCustomForm({
        referenceCode: '',
        title: '',
        procuringEntity: '',
        province: 'Gauteng',
        category: 'works',
        closingDate: isoOffset(14),
        estimatedValue: 4500000,
        currency: 'ZAR',
        description: '',
        portalUrl: 'https://www.etenders.gov.za/',
      });
      setEvalModalData({
        tender: syntheticTender,
        evaluation,
        savedOpportunityId: oppId,
      });
      setActiveTab('pipeline');
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : 'Unable to evaluate custom tender.');
    } finally {
      setCustomSaving(false);
    }
  };

  const handleOpenDraftStudio = async (opp: TenderOpportunity, forceRegenerate = false) => {
    setDraftError(null);
    if (!forceRegenerate && (opp.draftCoverLetter || opp.draftMethodology)) {
      setDraftModalOpp(opp);
      setDraftEdit({
        coverLetter: opp.draftCoverLetter,
        technicalMethodology: opp.draftMethodology,
        pricingScheduleNotes: opp.draftPricingNotes,
      });
      setDraftChecklist([]);
      setDraftRiskPlan('');
      return;
    }

    setDraftGeneratingId(opp.id);
    try {
      const { draft } = await generateTenderBidDraft({
        tender: {
          referenceCode: opp.referenceCode,
          title: opp.title,
          procuringEntity: opp.procuringEntity,
          province: opp.province,
          category: opp.category,
          closingDate: opp.closingDate,
          estimatedValue: opp.estimatedValue,
          currency: opp.currency,
        },
        companyProfile: {
          ...buildProfilePayload(),
          companyName: company.name,
        },
        evaluation: {
          qualified: opp.qualified,
          matchScore: opp.matchScore,
          biddingMethodSuggestion: opp.biddingMethodSuggestion,
          rationaleSummary: opp.rationaleSummary,
        },
      });

      await onSaveOpportunity(
        {
          ...opp,
          workflowStatus: opp.workflowStatus === 'submitted-portal' ? 'submitted-portal' : 'draft-ready',
          draftCoverLetter: draft.coverLetter || '',
          draftMethodology: draft.technicalMethodology || '',
          draftPricingNotes: draft.pricingScheduleNotes || '',
        },
        opp.id,
      );

      setDraftChecklist(draft.complianceChecklist || []);
      setDraftRiskPlan(draft.riskMitigationPlan || '');
      setDraftNotice(draft.humanSubmissionNotice || draftNotice);
      setDraftEdit({
        coverLetter: draft.coverLetter || '',
        technicalMethodology: draft.technicalMethodology || '',
        pricingScheduleNotes: draft.pricingScheduleNotes || '',
      });
      setDraftModalOpp({
        ...opp,
        workflowStatus: opp.workflowStatus === 'submitted-portal' ? 'submitted-portal' : 'draft-ready',
        draftCoverLetter: draft.coverLetter || '',
        draftMethodology: draft.technicalMethodology || '',
        draftPricingNotes: draft.pricingScheduleNotes || '',
      });
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Bid draft generation failed.');
    } finally {
      setDraftGeneratingId(null);
    }
  };

  const handleSaveDraftEdits = async () => {
    if (!draftModalOpp) return;
    setDraftSaving(true);
    setDraftError(null);
    try {
      await onSaveOpportunity(
        {
          ...draftModalOpp,
          workflowStatus:
            draftModalOpp.workflowStatus === 'submitted-portal' ? 'submitted-portal' : 'draft-ready',
          draftCoverLetter: draftEdit.coverLetter,
          draftMethodology: draftEdit.technicalMethodology,
          draftPricingNotes: draftEdit.pricingScheduleNotes,
        },
        draftModalOpp.id,
      );
      setDraftModalOpp({
        ...draftModalOpp,
        workflowStatus:
          draftModalOpp.workflowStatus === 'submitted-portal' ? 'submitted-portal' : 'draft-ready',
        draftCoverLetter: draftEdit.coverLetter,
        draftMethodology: draftEdit.technicalMethodology,
        draftPricingNotes: draftEdit.pricingScheduleNotes,
      });
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : 'Failed to save draft changes.');
    } finally {
      setDraftSaving(false);
    }
  };

  const handleDownloadDraftPackage = () => {
    if (!draftModalOpp) return;
    const content = [
      `BUILD AND BLOOM TENDER PREPARATION PACKAGE — ${draftModalOpp.referenceCode}`,
      `Title: ${draftModalOpp.title}`,
      `Procuring Entity: ${draftModalOpp.procuringEntity}`,
      `Closing Date: ${draftModalOpp.closingDate}`,
      `Company: ${company.name} (CSD: ${profileForm.csdNumber || 'Pending'}, B-BBEE Level ${profileForm.bbbeeLevel}, CIDB: ${profileForm.cidbGrade})`,
      `Portal Handoff: ${draftModalOpp.portalUrl}`,
      '',
      '=== 1. COVER LETTER ===',
      draftEdit.coverLetter,
      '',
      '=== 2. TECHNICAL METHODOLOGY & EXECUTION PLAN ===',
      draftEdit.technicalMethodology,
      '',
      '=== 3. PRICING & BOQ NOTES ===',
      draftEdit.pricingScheduleNotes,
      draftRiskPlan ? `\n=== 4. RISK MITIGATION ===\n${draftRiskPlan}` : '',
      draftChecklist.length > 0
        ? `\n=== 5. SBD COMPLIANCE CHECKLIST ===\n${draftChecklist
            .map((c) => `[${c.status}] ${c.formCode} — ${c.requirement}: ${c.note}`)
            .join('\n')}`
        : '',
      '',
      `NOTICE: ${draftNotice}`,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draftModalOpp.referenceCode.replace(/[^a-zA-Z0-9_-]/g, '_')}_bid_draft.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileMessage(null);
    setProfileError(null);
    try {
      await onSaveProfile(
        {
          csdNumber: profileForm.csdNumber,
          csdStatus: profileForm.csdStatus,
          bbbeeLevel: Number(profileForm.bbbeeLevel) || 4,
          cidbGrade: profileForm.cidbGrade,
          cidbCrsNumber: existingProfile?.cidbCrsNumber || '',
          cipcRegistrationNumber: existingProfile?.cipcRegistrationNumber || '',
          sarsTaxNumber: existingProfile?.sarsTaxNumber || '',
          taxClearancePin: profileForm.taxClearancePin,
          taxClearanceExpiry: profileForm.taxClearanceExpiry,
          uifReferenceNumber: existingProfile?.uifReferenceNumber || '',
          coidaNumber: existingProfile?.coidaNumber || '',
          physicalAddress: existingProfile?.physicalAddress || '',
          contactPhone: existingProfile?.contactPhone || '',
          primaryProvince: profileForm.primaryProvince,
          coreCapabilities: profileForm.coreCapabilities,
          alertEmail: profileForm.alertEmail,
        },
        existingProfile?.id,
      );
      setProfileMessage('Procurement readiness profile saved for AI tender matching.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save procurement profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const runOcrScan = async (file: File, expectedType: TenderDocType) => {
    if (file.size > 5.5 * 1024 * 1024) {
      setDocError('File exceeds 5.5MB AI OCR verification limit. Choose a smaller PDF or image.');
      return;
    }
    setOcrScanning(true);
    setDocError(null);
    try {
      const base64Data = await fileToBase64(file);
      const { verification } = await verifyComplianceDocumentOcr({
        fileName: file.name,
        mimeType: file.type || 'application/pdf',
        base64Data,
        expectedDocType: expectedType,
      });

      const expiry = /^\d{4}-\d{2}-\d{2}$/.test(verification.expiryDate)
        ? verification.expiryDate
        : docForm.expirationDate;

      const computedStatus: TenderDocStatus = !verification.isComplete
        ? 'expiring'
        : computeDocStatusFromExpiry(expiry);

      setDocForm((prev) => ({
        ...prev,
        registrationOrPin: verification.registrationOrPin || prev.registrationOrPin,
        issuer: verification.issuer || prev.issuer,
        expirationDate: expiry,
        status: computedStatus,
        ocrNotes: verification.verificationNotes || '',
      }));
    } catch (err) {
      setDocError(
        err instanceof Error
          ? `OCR Verification warning: ${err.message}. You may still fill fields manually.`
          : 'OCR verification failed.',
      );
    } finally {
      setOcrScanning(false);
    }
  };

  const handleSelectVaultFile = async (file: File | null) => {
    setSelectedFile(file);
    setDocError(null);
    if (file) {
      await runOcrScan(file, docForm.docType);
    }
  };

  const handleUploadVaultDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setDocError('Select or drop a PDF/image compliance document first.');
      return;
    }
    setDocSaving(true);
    setDocError(null);
    try {
      const docId = await onSaveVaultDoc({
        docType: docForm.docType,
        fileName: selectedFile.name,
        fileSizeBytes: selectedFile.size,
        mimeType: selectedFile.type || 'application/pdf',
        registrationOrPin: docForm.registrationOrPin.trim(),
        issuer: docForm.issuer.trim() || 'Issuing Authority',
        expirationDate: docForm.expirationDate,
        status: docForm.status,
        ocrNotes: docForm.ocrNotes.trim(),
      });
      await storeComplianceFileBlob(docId, selectedFile);
      setDocModalOpen(false);
      setSelectedFile(null);
      setDocForm({
        docType: 'CSD Summary Report',
        registrationOrPin: '',
        issuer: '',
        expirationDate: isoOffset(365),
        status: 'verified',
        ocrNotes: '',
      });
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Unable to save compliance document.');
    } finally {
      setDocSaving(false);
    }
  };

  const handleDownloadVaultFile = async (d: TenderVaultDocument) => {
    const blob = await getComplianceFileBlob(d.id);
    if (!blob) {
      setGlobalError(`Local binary for "${d.fileName}" is stored on the browser where it was uploaded.`);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = d.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Sub-Navigation & Deadline Alert Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full">
          {[
            { id: 'discover', label: 'Discovery & AI Match', icon: Radar },
            { id: 'pipeline', label: `Tracked Bids (${tenderOpportunities.length})`, icon: FileText },
            { id: 'vault', label: `Compliance Vault (${tenderDocs.length})`, icon: ShieldCheck },
            { id: 'profile', label: 'Readiness Profile', icon: Building2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <a
            href="https://www.etenders.gov.za/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <span>National Treasury eTenders</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            type="button"
            onClick={() => setCustomModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Analyze Custom RFP</span>
          </button>
        </div>
      </div>

      {/* Urgent Deadlines / Document Expiry Banner */}
      {(urgentReminders.length > 0 || expiringVaultDocs.length > 0) && (
        <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <Bell className="w-4 h-4 text-amber-700 dark:text-amber-400 mt-0.5 shrink-0" />
            <div className="space-y-1 text-xs">
              <p className="font-semibold text-amber-950 dark:text-amber-200">
                Active Deadline & Compliance Alerts
                {profileForm.alertEmail ? ` · Alerts configured for ${profileForm.alertEmail}` : ''}
              </p>
              <p className="text-amber-900/90 dark:text-amber-300/90 tabular-nums">
                {urgentReminders.length > 0 && (
                  <span>
                    {urgentReminders.length} tender{urgentReminders.length > 1 ? 's' : ''} closing soon (
                    {urgentReminders
                      .slice(0, 2)
                      .map((u) => `${u.tender.referenceCode}: ${u.daysLeft === 0 ? 'Closes today' : `${u.daysLeft}d left`}`)
                      .join(' · ')}
                    )
                  </span>
                )}
                {urgentReminders.length > 0 && expiringVaultDocs.length > 0 && ' · '}
                {expiringVaultDocs.length > 0 && (
                  <span>
                    {expiringVaultDocs.length} compliance doc{expiringVaultDocs.length > 1 ? 's' : ''} expired or expiring within 30 days
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {urgentReminders.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('pipeline')}
                className="text-xs font-semibold text-amber-900 dark:text-amber-300 hover:underline whitespace-nowrap shrink-0"
              >
                Review Closing Bids
              </button>
            )}
            {expiringVaultDocs.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('vault')}
                className="text-xs font-semibold text-amber-900 dark:text-amber-300 hover:underline whitespace-nowrap shrink-0"
              >
                Check Vault
              </button>
            )}
          </div>
        </div>
      )}

      {globalError && (
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-red-800 dark:text-red-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{globalError}</span>
          </div>
          <button
            type="button"
            onClick={() => setGlobalError(null)}
            className="font-medium hover:underline whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* =========================================================
          TAB 1: DISCOVERY & AI QUALIFICATION MATCHING
         ========================================================= */}
      {activeTab === 'discover' && (
        <div className="space-y-5">
          {/* Search & OCDS Filter Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Live National Treasury OCDS Tender Feed
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Real-time public procurement releases from ocds-api.etenders.gov.za matched against your CSD, B-BBEE, and CIDB profile
                </p>
              </div>
              {feedMeta && (
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                  {discoveredTenders.length} matched / {feedMeta.totalRaw} releases
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="lg:col-span-2 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="Keyword (e.g. civil, roof, water, CIDB)..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <select
                value={provinceFilter}
                onChange={(e) => setProvinceFilter(e.target.value)}
                aria-label="Filter by province"
                className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">All Provinces</option>
                {SA_PROVINCES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by procurement category"
                className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="construction">Construction & Works</option>
                <option value="all">All Categories</option>
                <option value="works">Works Only</option>
                <option value="services">Services</option>
                <option value="goods">Goods</option>
              </select>

              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="Published from date"
                className="px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums"
              />

              <button
                type="button"
                onClick={handleFetchLiveTenders}
                disabled={discovering}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <Radar className={`w-4 h-4 ${discovering ? 'animate-spin' : ''}`} />
                <span>{discovering ? 'Fetching...' : 'Fetch Feed'}</span>
              </button>
            </div>
          </div>

          {discoverError && (
            <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-xl p-4 text-sm text-red-700 dark:text-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span>{discoverError}</span>
              <button
                type="button"
                onClick={() => setCustomModalOpen(true)}
                className="text-xs font-semibold underline whitespace-nowrap shrink-0"
              >
                Evaluate a Custom Tender Instead
              </button>
            </div>
          )}

          {/* Discovered Tenders List */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {discovering ? (
              <div className="p-8 space-y-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-20 bg-slate-100 dark:bg-slate-800/60 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : discoveredTenders.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  No OCDS releases matched your current filters.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Try widening the published date range, selecting &quot;All Categories&quot;, or analyzing a custom RFP document directly.
                </p>
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter('all');
                      setProvinceFilter('all');
                      setKeyword('');
                    }}
                    className="px-3.5 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Reset Filters
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomModalOpen(true)}
                    className="px-3.5 py-2 text-xs font-medium bg-blue-700 text-white rounded-lg hover:bg-blue-800"
                  >
                    Analyze Custom Tender
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {discoveredTenders.map((t) => {
                  const tracked = tenderOpportunities.find((o) => o.ocid === t.ocid);
                  const closingDays = getDaysUntil(t.closingDate);
                  return (
                    <div
                      key={t.ocid}
                      className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                            {t.referenceCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{t.procuringEntity}</span>
                          <span aria-hidden="true">·</span>
                          <span>{t.province}</span>
                          <span aria-hidden="true">·</span>
                          <span className="uppercase">{t.category}</span>
                        </div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                          {t.title}
                        </h3>
                        {t.description && t.description !== t.title && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                            {t.description}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>
                            Closing:{' '}
                            <strong className="font-mono text-slate-800 dark:text-slate-200">
                              {t.closingDate || 'See portal'}
                            </strong>
                            {closingDays !== null && closingDays >= 0 && closingDays <= 7 && (
                              <span className="ml-1.5 text-amber-700 dark:text-amber-400 font-medium">
                                ({closingDays === 0 ? 'Closes today' : `${closingDays}d left`})
                              </span>
                            )}
                          </span>
                          {t.estimatedValue > 0 && (
                            <span className="font-mono text-slate-800 dark:text-slate-200">
                              Est. {formatCurrency(t.estimatedValue, t.currency)}
                            </span>
                          )}
                          {t.documents.length > 0 && (
                            <span className="inline-flex items-center gap-2">
                              {t.documents.slice(0, 2).map((docItem, idx) => (
                                <a
                                  key={`${docItem.url}_${idx}`}
                                  href={docItem.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>{docItem.title.slice(0, 24)}</span>
                                </a>
                              ))}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 shrink-0">
                        {tracked && (
                          <div className="text-right pr-2">
                            <StatusText
                              label={`${tracked.matchScore}% Match`}
                              tone={tracked.qualified ? 'nominal' : 'warning'}
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => handleEvaluateDiscovered(t)}
                          disabled={evaluatingId === t.ocid}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>
                            {evaluatingId === t.ocid
                              ? 'Evaluating...'
                              : tracked
                                ? 'Re-evaluate Match'
                                : 'Evaluate & Track'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================
          TAB 2: TRACKED PIPELINE & DRAFT STUDIO
         ========================================================= */}
      {activeTab === 'pipeline' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { key: 'all', label: 'All Tracked' },
                { key: 'qualified', label: 'Qualified' },
                { key: 'draft-ready', label: 'Draft Ready' },
                { key: 'submitted-portal', label: 'Submitted on Portal' },
                { key: 'discovered', label: 'Needs Review' },
              ].map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setWorkflowFilter(f.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    workflowFilter === f.key
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Final tender submission is always confirmed by an authorized human officer on the official portal.
            </p>
          </div>

          {filteredOpportunities.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                No tracked tenders in this stage yet.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Evaluate live tenders from the Discovery feed or analyze a custom RFP to build your preparation pipeline.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('discover')}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                Browse Live Tenders
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredOpportunities.map((opp) => {
                const daysLeft = getDaysUntil(opp.closingDate);
                const isLocked =
                  opp.workflowStatus === 'submitted-portal' || opp.workflowStatus === 'declined';

                return (
                  <div
                    key={opp.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {opp.referenceCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{opp.procuringEntity}</span>
                          <span aria-hidden="true">·</span>
                          <span>{opp.province}</span>
                          <span aria-hidden="true">·</span>
                          <StatusText
                            label={
                              opp.workflowStatus === 'submitted-portal'
                                ? 'Submitted on Portal'
                                : opp.workflowStatus === 'draft-ready'
                                  ? 'Draft Ready'
                                  : opp.workflowStatus === 'qualified'
                                    ? 'Qualified'
                                    : opp.workflowStatus === 'declined'
                                      ? 'Declined'
                                      : 'Needs Review'
                            }
                            tone={
                              opp.workflowStatus === 'submitted-portal'
                                ? 'locked'
                                : opp.workflowStatus === 'draft-ready' || opp.workflowStatus === 'qualified'
                                  ? 'nominal'
                                  : opp.workflowStatus === 'declined'
                                    ? 'neutral'
                                    : 'warning'
                            }
                          />
                        </div>
                        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                          {opp.title}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {opp.rationaleSummary || 'Evaluation completed. Open Draft Studio to prepare submission documents.'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-6 shrink-0">
                        <div className="text-right">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">AI Match</p>
                          <p className="font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
                            {opp.matchScore}%
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">Closing</p>
                          <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                            {opp.closingDate || 'TBD'}
                          </p>
                          {daysLeft !== null && !isLocked && (
                            <p
                              className={`text-[11px] font-medium tabular-nums ${
                                daysLeft < 0
                                  ? 'text-red-700 dark:text-red-400'
                                  : daysLeft <= 1
                                    ? 'text-red-700 dark:text-red-400'
                                    : daysLeft <= 7
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {daysLeft < 0
                                ? 'Closed'
                                : daysLeft === 0
                                  ? 'Closes in <24h'
                                  : `${daysLeft}d remaining`}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {opp.missingDocsSummary && (
                      <div className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-lg px-3.5 py-2.5 flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>
                          <strong>Readiness Gaps:</strong> {opp.missingDocsSummary}
                        </span>
                      </div>
                    )}

                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-4 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          Method:{' '}
                          <strong className="font-medium text-slate-800 dark:text-slate-200">
                            {opp.biddingMethodSuggestion || 'eSubmission'}
                          </strong>
                        </span>
                        {!isLocked && (
                          <div className="inline-flex items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={opp.reminderEnabled}
                                onChange={async (e) => {
                                  try {
                                    await onUpdateWorkflowAndReminder(
                                      opp.id,
                                      opp.workflowStatus,
                                      e.target.checked,
                                      opp.reminderLeadDays,
                                    );
                                  } catch (err) {
                                    setGlobalError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to update reminder preference.',
                                    );
                                  }
                                }}
                                className="rounded border-slate-300 dark:border-slate-700"
                              />
                              <span>Remind</span>
                            </label>
                            <select
                              value={opp.reminderLeadDays}
                              disabled={!opp.reminderEnabled}
                              onChange={async (e) => {
                                try {
                                  await onUpdateWorkflowAndReminder(
                                    opp.id,
                                    opp.workflowStatus,
                                    opp.reminderEnabled,
                                    Number(e.target.value),
                                  );
                                } catch (err) {
                                  setGlobalError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Unable to update reminder timing.',
                                  );
                                }
                              }}
                              aria-label="Reminder lead days"
                              className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-800 dark:text-slate-200 disabled:opacity-50"
                            >
                              <option value={1}>24h before</option>
                              <option value={3}>3 days before</option>
                              <option value={7}>7 days before</option>
                              <option value={14}>14 days before</option>
                            </select>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenDraftStudio(opp, false)}
                          disabled={draftGeneratingId === opp.id}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>
                            {draftGeneratingId === opp.id
                              ? 'Drafting Package...'
                              : opp.draftCoverLetter
                                ? 'Open Draft Studio'
                                : 'Generate Bid Draft'}
                          </span>
                        </button>

                        <a
                          href={safePortalUrl(opp.portalUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>Official Portal</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>

                        {!isLocked && (
                          <button
                            type="button"
                            onClick={() => setSubmitConfirmTarget(opp)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Mark Submitted</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setDeleteOppTarget(opp)}
                          aria-label={`Delete ${opp.referenceCode}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =========================================================
          TAB 3: COMPLIANCE DOCUMENT VAULT & AI OCR
         ========================================================= */}
      {activeTab === 'vault' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Statutory Compliance Document Vault
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Upload SARS Tax Clearance PINs, B-BBEE certificates, CSD reports, and CIDB certificates. Gemini OCR extracts expiry dates and flags renewals automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                setDocError(null);
                setDocModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <FileUp className="w-4 h-4" />
              <span>Upload & Verify Document</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {tenderDocs.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  No statutory documents uploaded yet.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Upload your SARS Tax Clearance PIN, B-BBEE Affidavit/Certificate, CSD Summary, or CIDB Registration so the AI Matching Engine can verify bid readiness.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-6">Document Type</th>
                      <th className="py-3 px-4">Reference / PIN</th>
                      <th className="py-3 px-4">Issuer</th>
                      <th className="py-3 px-4">Expiry Date</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                    {tenderDocs.map((d) => {
                      const days = getDaysUntil(d.expirationDate);
                      return (
                        <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3.5 px-6">
                            <div className="font-medium text-slate-900 dark:text-white">{d.docType}</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                              {d.fileName}
                              {d.ocrNotes ? ` · ${d.ocrNotes}` : ''}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs text-slate-800 dark:text-slate-200">
                            {d.registrationOrPin || '—'}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                            {d.issuer}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                            {d.expirationDate || 'N/A'}
                            {days !== null && days >= 0 && days <= 30 && (
                              <span className="block text-[11px] text-amber-700 dark:text-amber-400">
                                {days}d left
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <StatusText
                              label={
                                d.status === 'verified'
                                  ? 'Verified'
                                  : d.status === 'expiring'
                                    ? 'Expiring / Review'
                                    : 'Expired'
                              }
                              tone={
                                d.status === 'verified'
                                  ? 'nominal'
                                  : d.status === 'expiring'
                                    ? 'warning'
                                    : 'danger'
                              }
                            />
                          </td>
                          <td className="py-3.5 px-6 text-right">
                            <div className="inline-flex items-center gap-2">
                              {d.status !== 'verified' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await onUpdateVaultDoc(d.id, {
                                        status: 'verified',
                                        expirationDate: d.expirationDate,
                                        registrationOrPin: d.registrationOrPin,
                                        ocrNotes: d.ocrNotes,
                                      });
                                    } catch (err) {
                                      setGlobalError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Failed to update compliance status.',
                                      );
                                    }
                                  }}
                                  className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                                >
                                  Mark Verified
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDownloadVaultFile(d)}
                                aria-label={`Download ${d.fileName}`}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Download className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteDocTarget(d)}
                                aria-label={`Delete ${d.fileName}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================
          TAB 4: COMPANY PROCUREMENT READINESS PROFILE
         ========================================================= */}
      {activeTab === 'profile' && (
        <form
          onSubmit={handleSaveProfileSubmit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6 max-w-4xl"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Company Procurement & Tender Readiness Profile
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Used by the AI Qualification Engine and Bid Draft Writer to score public tenders and pre-fill SBD schedules.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                CSD Supplier Number (MAAA)
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.tenderCsdMax}
                value={profileForm.csdNumber}
                onChange={(e) => setProfileForm({ ...profileForm, csdNumber: e.target.value })}
                placeholder="e.g. MAAA0849201"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                CSD Tax & Registration Status
              </label>
              <select
                value={profileForm.csdStatus}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, csdStatus: e.target.value as TenderCsdStatus })
                }
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              >
                <option value="Compliant">Compliant</option>
                <option value="Pending">Pending Verification</option>
                <option value="Non-Compliant">Non-Compliant</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                B-BBEE Contributor Level (1–8)
              </label>
              <select
                value={profileForm.bbbeeLevel}
                onChange={(e) => setProfileForm({ ...profileForm, bbbeeLevel: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((lvl) => (
                  <option key={lvl} value={lvl}>
                    Level {lvl}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                CIDB Grading Designation
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.tenderCidbMax}
                value={profileForm.cidbGrade}
                onChange={(e) => setProfileForm({ ...profileForm, cidbGrade: e.target.value })}
                placeholder="e.g. 7GB / 6CE"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                SARS Tax Clearance PIN
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.tenderCsdMax}
                value={profileForm.taxClearancePin}
                onChange={(e) => setProfileForm({ ...profileForm, taxClearancePin: e.target.value })}
                placeholder="e.g. 924810375A"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tax Clearance Expiry Date
              </label>
              <input
                type="date"
                value={profileForm.taxClearanceExpiry}
                onChange={(e) => setProfileForm({ ...profileForm, taxClearanceExpiry: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Primary Operating Province
              </label>
              <select
                value={profileForm.primaryProvince}
                onChange={(e) => setProfileForm({ ...profileForm, primaryProvince: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              >
                {SA_PROVINCES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Closing Deadline Reminder Email
              </label>
              <input
                type="email"
                maxLength={VALIDATION_LIMITS.emailMax}
                value={profileForm.alertEmail}
                onChange={(e) => setProfileForm({ ...profileForm, alertEmail: e.target.value })}
                placeholder="tenders@company.co.za"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Core Construction Capabilities & Past Performance Summary
            </label>
            <textarea
              rows={3}
              maxLength={VALIDATION_LIMITS.tenderCapabilitiesMax}
              value={profileForm.coreCapabilities}
              onChange={(e) => setProfileForm({ ...profileForm, coreCapabilities: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          {profileError && (
            <p className="text-xs text-red-700 dark:text-red-400">{profileError}</p>
          )}
          {profileMessage && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{profileMessage}</span>
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={profileSaving}
              className="px-5 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {profileSaving ? 'Saving Profile...' : 'Save Readiness Profile'}
            </button>
          </div>
        </form>
      )}

      {/* =========================================================
          MODAL: AI QUALIFICATION EVALUATION RESULT
         ========================================================= */}
      <Modal
        open={Boolean(evalModalData)}
        onClose={() => setEvalModalData(null)}
        title={evalModalData ? `Qualification Match: ${evalModalData.tender.referenceCode}` : ''}
        subtitle={evalModalData?.tender.procuringEntity}
        maxWidthClass="max-w-2xl"
      >
        {evalModalData && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Eligibility</p>
                <div className="mt-1">
                  <StatusText
                    label={evalModalData.evaluation.qualified ? 'Qualified to Bid' : 'Review Gaps'}
                    tone={evalModalData.evaluation.qualified ? 'nominal' : 'warning'}
                  />
                </div>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">AI Match Score</p>
                <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
                  {evalModalData.evaluation.matchScore} / 100
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Recommended Method</p>
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 mt-1">
                  {evalModalData.evaluation.biddingMethodSuggestion}
                </p>
              </div>
            </div>

            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Assessment Summary</p>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {evalModalData.evaluation.rationaleSummary}
              </p>
            </div>

            {evalModalData.evaluation.deterministicAlerts.length > 0 && (
              <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg p-3.5 space-y-1.5">
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Statutory & Expiry Alerts</span>
                </p>
                <ul className="list-disc pl-4 space-y-1 text-xs text-amber-900/90 dark:text-amber-200">
                  {evalModalData.evaluation.deterministicAlerts.map((a, idx) => (
                    <li key={idx}>{a}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-1.5">
                <p className="font-semibold text-slate-900 dark:text-white">Required / Missing Documents</p>
                <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                  {(evalModalData.evaluation.missingDocuments || []).length > 0 ? (
                    evalModalData.evaluation.missingDocuments.map((m, idx) => <li key={idx}>{m}</li>)
                  ) : (
                    <li>All baseline documents verified.</li>
                  )}
                </ul>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-1.5">
                <p className="font-semibold text-slate-900 dark:text-white">Key Bid Risks</p>
                <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-300">
                  {(evalModalData.evaluation.keyRisks || []).map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>Saved to Tracked Bids</span>
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setEvalModalData(null);
                    setActiveTab('pipeline');
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  View in Tracked Bids
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetOpp = tenderOpportunities.find(
                      (o) => o.id === evalModalData.savedOpportunityId,
                    );
                    setEvalModalData(null);
                    setActiveTab('pipeline');
                    if (targetOpp) {
                      void handleOpenDraftStudio(targetOpp, true);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate Bid Draft</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* =========================================================
          MODAL: ANALYZE CUSTOM RFP / TENDER
         ========================================================= */}
      <Modal
        open={isCustomModalOpen}
        onClose={() => {
          setCustomModalOpen(false);
          onCloseExternalCreate?.();
        }}
        title="Analyze Custom Tender / RFP"
        subtitle="Paste tender details from municipal bulletins or private RFPs to evaluate qualification and generate a bid draft."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleAnalyzeCustomTender} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tender Reference Code
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.tenderRefMax}
                value={customForm.referenceCode}
                onChange={(e) => setCustomForm({ ...customForm, referenceCode: e.target.value })}
                placeholder="e.g. SCM/DPW/2026-041"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Closing Date
              </label>
              <input
                type="date"
                value={customForm.closingDate}
                onChange={(e) => setCustomForm({ ...customForm, closingDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Tender Title *
            </label>
            <input
              type="text"
              required
              maxLength={VALIDATION_LIMITS.tenderTitleMax}
              value={customForm.title}
              onChange={(e) => setCustomForm({ ...customForm, title: e.target.value })}
              placeholder="e.g. Construction of Regional Clinic & Bulk Civil Works (CIDB 7GB)"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Procuring Entity *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.tenderEntityMax}
                value={customForm.procuringEntity}
                onChange={(e) => setCustomForm({ ...customForm, procuringEntity: e.target.value })}
                placeholder="e.g. Gauteng Dept. of Infrastructure"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Province
              </label>
              <select
                value={customForm.province}
                onChange={(e) => setCustomForm({ ...customForm, province: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              >
                {SA_PROVINCES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Estimated Value (ZAR)
              </label>
              <input
                type="number"
                min={0}
                value={customForm.estimatedValue}
                onChange={(e) => setCustomForm({ ...customForm, estimatedValue: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Official Portal URL
              </label>
              <input
                type="url"
                maxLength={VALIDATION_LIMITS.tenderPortalUrlMax}
                value={customForm.portalUrl}
                onChange={(e) => setCustomForm({ ...customForm, portalUrl: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Scope & Mandatory Criteria (CIDB, briefing, B-BBEE rules)
            </label>
            <textarea
              rows={3}
              value={customForm.description}
              onChange={(e) => setCustomForm({ ...customForm, description: e.target.value })}
              placeholder="Paste key tender scope and pre-qualification criteria..."
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          {customError && <p className="text-xs text-red-700 dark:text-red-400">{customError}</p>}

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setCustomModalOpen(false);
                onCloseExternalCreate?.();
              }}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={customSaving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              <span>{customSaving ? 'Evaluating...' : 'Evaluate & Save'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* =========================================================
          MODAL: BID DRAFT STUDIO & PORTAL HANDOFF
         ========================================================= */}
      <Modal
        open={Boolean(draftModalOpp)}
        onClose={() => setDraftModalOpp(null)}
        title={draftModalOpp ? `Bid Draft Studio — ${draftModalOpp.referenceCode}` : ''}
        subtitle={draftModalOpp?.title}
        maxWidthClass="max-w-4xl"
      >
        {draftModalOpp && (
          <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
            <div className="bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 rounded-lg p-3.5 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
              <FileCheck2 className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{draftNotice}</span>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  1. Executive Cover Letter & Bid Declaration Intro
                </label>
                <textarea
                  rows={5}
                  maxLength={VALIDATION_LIMITS.tenderDraftBodyMax}
                  disabled={draftModalOpp.workflowStatus === 'submitted-portal'}
                  value={draftEdit.coverLetter}
                  onChange={(e) => setDraftEdit({ ...draftEdit, coverLetter: e.target.value })}
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  2. Technical Methodology & Project Execution Plan
                </label>
                <textarea
                  rows={6}
                  maxLength={VALIDATION_LIMITS.tenderDraftBodyMax}
                  disabled={draftModalOpp.workflowStatus === 'submitted-portal'}
                  value={draftEdit.technicalMethodology}
                  onChange={(e) =>
                    setDraftEdit({ ...draftEdit, technicalMethodology: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  3. Pricing Schedule & BOQ Notes
                </label>
                <textarea
                  rows={4}
                  maxLength={VALIDATION_LIMITS.tenderDraftPricingMax}
                  disabled={draftModalOpp.workflowStatus === 'submitted-portal'}
                  value={draftEdit.pricingScheduleNotes}
                  onChange={(e) =>
                    setDraftEdit({ ...draftEdit, pricingScheduleNotes: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 leading-relaxed"
                />
              </div>
            </div>

            {draftChecklist.length > 0 && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  SBD Returnable Forms Checklist
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {draftChecklist.map((item, idx) => (
                    <div key={idx} className="px-4 py-2.5 flex items-start justify-between gap-4">
                      <div>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">
                          {item.formCode}
                        </span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {item.requirement}
                        </span>
                        <p className="text-slate-500 dark:text-slate-400 mt-0.5">{item.note}</p>
                      </div>
                      <span className="font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                        {item.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {draftError && <p className="text-xs text-red-700 dark:text-red-400">{draftError}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadDraftPackage}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Package</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                {draftModalOpp.workflowStatus !== 'submitted-portal' && (
                  <button
                    type="button"
                    onClick={() => handleOpenDraftStudio(draftModalOpp, true)}
                    disabled={draftGeneratingId === draftModalOpp.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Regenerate AI Draft</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={safePortalUrl(draftModalOpp.portalUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-400 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/30 whitespace-nowrap shrink-0"
                >
                  <span>Proceed to Official Portal</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                {draftModalOpp.workflowStatus !== 'submitted-portal' && (
                  <button
                    type="button"
                    onClick={handleSaveDraftEdits}
                    disabled={draftSaving}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {draftSaving ? 'Saving...' : 'Save Draft'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* =========================================================
          MODAL: UPLOAD & AI OCR VERIFY DOCUMENT
         ========================================================= */}
      <Modal
        open={docModalOpen}
        onClose={() => setDocModalOpen(false)}
        title="Upload & AI-Verify Compliance Certificate"
        subtitle="Gemini OCR extracts PIN/certificate numbers, issuer, and expiry date automatically."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleUploadVaultDoc} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Document Type
            </label>
            <select
              value={docForm.docType}
              onChange={(e) => setDocForm({ ...docForm, docType: e.target.value as TenderDocType })}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {TENDER_DOC_TYPES.map((dt) => (
                <option key={dt} value={dt}>
                  {dt}
                </option>
              ))}
            </select>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0] || null;
              void handleSelectVaultFile(f);
            }}
            className={`border border-dashed rounded-xl p-5 text-center transition-colors ${
              dragOver
                ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/20'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/60'
            }`}
          >
            <UploadCloud className="w-6 h-6 text-slate-400 mx-auto mb-2" />
            <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
              {selectedFile
                ? `${selectedFile.name} (${Math.round(selectedFile.size / 1024)} KB)`
                : 'Drop PDF, PNG, JPG, or WEBP certificate here'}
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <label className="inline-block px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-white dark:hover:bg-slate-900">
                <span>{ocrScanning ? 'Running AI OCR...' : selectedFile ? 'Change File' : 'Browse File'}</span>
                <input
                  type="file"
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleSelectVaultFile(e.target.files?.[0] || null)}
                />
              </label>
              {selectedFile && !ocrScanning && (
                <button
                  type="button"
                  onClick={() => void runOcrScan(selectedFile, docForm.docType)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-white dark:hover:bg-slate-900"
                >
                  Re-run OCR Scan
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                PIN / Certificate Number
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.licenseMax}
                value={docForm.registrationOrPin}
                onChange={(e) => setDocForm({ ...docForm, registrationOrPin: e.target.value })}
                placeholder="Auto-extracted by OCR"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Expiration Date
              </label>
              <input
                type="date"
                value={docForm.expirationDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setDocForm({
                    ...docForm,
                    expirationDate: nextDate,
                    status: computeDocStatusFromExpiry(nextDate),
                  });
                }}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Issuing Authority
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.tenderIssuerMax}
                value={docForm.issuer}
                onChange={(e) => setDocForm({ ...docForm, issuer: e.target.value })}
                placeholder="e.g. SARS, CIDB, SANAS Agency"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Compliance Status
              </label>
              <select
                value={docForm.status}
                onChange={(e) => setDocForm({ ...docForm, status: e.target.value as TenderDocStatus })}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              >
                <option value="verified">Verified</option>
                <option value="expiring">Expiring / Needs Review</option>
                <option value="expired">Expired</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              AI OCR Verification Notes
            </label>
            <textarea
              rows={2}
              maxLength={VALIDATION_LIMITS.tenderOcrNotesMax}
              value={docForm.ocrNotes}
              onChange={(e) => setDocForm({ ...docForm, ocrNotes: e.target.value })}
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          {docError && <p className="text-xs text-red-700 dark:text-red-400">{docError}</p>}

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setDocModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={docSaving || ocrScanning}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
            >
              {docSaving ? 'Saving to Vault...' : 'Save Document'}
            </button>
          </div>
        </form>
      </Modal>

      {/* =========================================================
          CONFIRMATION DIALOGS
         ========================================================= */}
      <ConfirmDialog
        open={Boolean(submitConfirmTarget)}
        onClose={() => setSubmitConfirmTarget(null)}
        title="Confirm Human Portal Submission"
        message={
          submitConfirmTarget
            ? `Confirm that "${submitConfirmTarget.referenceCode}" has been signed and manually submitted by an authorized officer via the official portal (${submitConfirmTarget.portalUrl}). Marking it submitted locks further edits to preserve your audit record.`
            : ''
        }
        confirmLabel="Confirm Portal Submission"
        busy={actionBusy}
        onConfirm={async () => {
          if (!submitConfirmTarget) return;
          setActionBusy(true);
          try {
            await onUpdateWorkflowAndReminder(
              submitConfirmTarget.id,
              'submitted-portal',
              false,
              submitConfirmTarget.reminderLeadDays,
            );
            setSubmitConfirmTarget(null);
          } catch (err) {
            setGlobalError(
              err instanceof Error ? err.message : 'Unable to mark tender as submitted.',
            );
            setSubmitConfirmTarget(null);
          } finally {
            setActionBusy(false);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteOppTarget)}
        onClose={() => setDeleteOppTarget(null)}
        title="Remove Tracked Tender"
        message={
          deleteOppTarget
            ? `Remove "${deleteOppTarget.referenceCode}" and its prepared bid draft from this company workspace?`
            : ''
        }
        confirmLabel="Remove Tender"
        destructive
        busy={actionBusy}
        onConfirm={async () => {
          if (!deleteOppTarget) return;
          setActionBusy(true);
          try {
            await onDeleteOpportunity(deleteOppTarget.id);
            setDeleteOppTarget(null);
          } catch (err) {
            setGlobalError(
              err instanceof Error ? err.message : 'Unable to remove tracked tender.',
            );
            setDeleteOppTarget(null);
          } finally {
            setActionBusy(false);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteDocTarget)}
        onClose={() => setDeleteDocTarget(null)}
        title="Delete Compliance Document"
        message={
          deleteDocTarget
            ? `Remove "${deleteDocTarget.fileName}" (${deleteDocTarget.docType}) from your Tender Compliance Vault?`
            : ''
        }
        confirmLabel="Delete Document"
        destructive
        busy={actionBusy}
        onConfirm={async () => {
          if (!deleteDocTarget) return;
          setActionBusy(true);
          try {
            await onDeleteVaultDoc(deleteDocTarget.id);
            await deleteComplianceFileBlob(deleteDocTarget.id);
            setDeleteDocTarget(null);
          } catch (err) {
            setGlobalError(
              err instanceof Error ? err.message : 'Unable to delete compliance document.',
            );
            setDeleteDocTarget(null);
          } finally {
            setActionBusy(false);
          }
        }}
      />
    </div>
  );
}
