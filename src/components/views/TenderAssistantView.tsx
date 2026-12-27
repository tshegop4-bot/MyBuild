import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileCode2,
  FileDown,
  FileText,
  FileUp,
  PencilLine,
  Printer,
  Radar,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  clearWorkspaceAccessToken,
  connectGoogleWorkspace,
  getWorkspaceAccessToken,
} from '../../firebase';
import {
  Company,
  CompanyDirector,
  DiscoveredOcdsTender,
  formatCurrency,
  ProcurementNoticeType,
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
  COMPLIANCE_FILE_ACCEPT,
  formatUserFacingError,
  isSupportedComplianceMime,
  MAX_OCR_FILE_BYTES,
  resolveComplianceMimeType,
} from '../../lib/documentUtils';
import {
  buildDraftDocumentHtml,
  buildDraftPlainText,
  buildDraftTitleForGoogleDocs,
  DraftLetterheadInput,
  printDraftWithLetterhead,
  sanitizeDraftFilename,
  triggerBlobDownload,
} from '../../lib/tenderDraftExporter';
import {
  deleteComplianceFileBlob,
  getComplianceFileBlob,
  storeComplianceFileBlob,
} from '../../services/fileVault';
import {
  createGoogleDocFromDraft,
  exportGoogleDoc,
  GoogleDocExportFormat,
  GoogleWorkspaceAuthError,
  LinkedGoogleDoc,
  updateGoogleDocFromDraft,
} from '../../services/googleDocsService';
import {
  discoverOcdsTenders,
  evaluateTenderMatch,
  generateTenderBidDraft,
  verifyComplianceDocumentOcr,
} from '../../services/tenderApi';
import { DraftLetterheadPreview } from '../tender/DraftLetterheadPreview';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { StatusText } from '../ui/StatusText';

function inferNoticeType(item: {
  noticeType?: ProcurementNoticeType;
  ocid?: string;
  referenceCode?: string;
  title?: string;
  procurementMethodDetails?: string;
}): ProcurementNoticeType {
  if (item.noticeType === 'rfq' || item.noticeType === 'tender') {
    return item.noticeType;
  }
  if ((item.ocid || '').toLowerCase().startsWith('rfq_')) {
    return 'rfq';
  }
  const text = `${item.procurementMethodDetails || ''} ${item.referenceCode || ''} ${item.title || ''}`;
  if (/\brfq\b|\brequest\s+for\s+quot(?:e|ation)s?\b|\brq[-_\s/]*\d{2,}|req\d{4,}|\bquotations?\b/i.test(text)) {
    return 'rfq';
  }
  return 'tender';
}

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
  onUpdateEnquiryAndBriefing: (
    tenderId: string,
    details: {
      enquiryContactName: string;
      enquiryContactEmail: string;
      enquiryContactPhone: string;
      briefingSession: boolean;
      briefingSessionDate: string;
    },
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
  onUpdateEnquiryAndBriefing,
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
  const [tenderNumberQuery, setTenderNumberQuery] = useState('');
  const [provinceFilter, setProvinceFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [noticeTypeFilter, setNoticeTypeFilter] = useState<'all' | ProcurementNoticeType>('all');
  const [dateFrom, setDateFrom] = useState(() => isoOffset(-45));
  const [dateTo, setDateTo] = useState(() => isoOffset(0));
  const [discovering, setDiscovering] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [feedWarning, setFeedWarning] = useState<string | null>(null);
  const [discoveredTenders, setDiscoveredTenders] = useState<DiscoveredOcdsTender[]>([]);
  const [feedMeta, setFeedMeta] = useState<{ totalRaw: number; source: string; fetchedAt: string } | null>(null);

  // Evaluation state & detail modal
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);
  const [evalModalData, setEvalModalData] = useState<{
    tender: DiscoveredOcdsTender;
    evaluation: TenderEvaluationResult;
    savedOpportunityId: string;
  } | null>(null);

  // Custom Tender / RFQ Modal
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customSaving, setCustomSaving] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [customForm, setCustomForm] = useState({
    noticeType: 'tender' as ProcurementNoticeType,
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
    enquiryContactName: '',
    enquiryContactEmail: '',
    enquiryContactPhone: '',
    briefingSession: false,
    briefingSessionDate: '',
  });

  // Edit Enquiry & Briefing Modal (for tracked bids)
  const [editDetailsOpp, setEditDetailsOpp] = useState<TenderOpportunity | null>(null);
  const [editDetailsForm, setEditDetailsForm] = useState({
    enquiryContactName: '',
    enquiryContactEmail: '',
    enquiryContactPhone: '',
    briefingSession: false,
    briefingSessionDate: '',
  });
  const [editDetailsSaving, setEditDetailsSaving] = useState(false);
  const [editDetailsError, setEditDetailsError] = useState<string | null>(null);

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
  const [draftTab, setDraftTab] = useState<'edit' | 'preview'>('edit');
  const [googleConnected, setGoogleConnected] = useState<boolean>(() => Boolean(getWorkspaceAccessToken()));
  const [googleBusyAction, setGoogleBusyAction] = useState<string | null>(null);
  const [googleDocLink, setGoogleDocLink] = useState<LinkedGoogleDoc | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleSuccess, setGoogleSuccess] = useState<string | null>(null);
  const [confirmUpdateGdocOpen, setConfirmUpdateGdocOpen] = useState(false);

  // Portal submit / delete confirmation dialogs
  const [submitConfirmTarget, setSubmitConfirmTarget] = useState<TenderOpportunity | null>(null);
  const [deleteOppTarget, setDeleteOppTarget] = useState<TenderOpportunity | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Vault Document Upload & AI OCR
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [ocrScanning, setOcrScanning] = useState(false);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [docSaving, setDocSaving] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] = useState<TenderVaultDocument | null>(null);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const [docForm, setDocForm] = useState({
    docType: 'CSD Summary Report' as TenderDocType,
    registrationOrPin: '',
    issuer: '',
    expirationDate: isoOffset(365),
    status: 'verified' as TenderDocStatus,
    ocrNotes: '',
  });

  const cancelOcrScan = () => {
    if (ocrAbortRef.current) {
      ocrAbortRef.current.abort();
      ocrAbortRef.current = null;
    }
    setOcrScanning(false);
  };

  useEffect(() => {
    return () => {
      ocrAbortRef.current?.abort();
    };
  }, []);

  const closeDocModal = () => {
    cancelOcrScan();
    setDocModalOpen(false);
    setSelectedFile(null);
    setDocError(null);
    setOcrNotice(null);
  };

  const [workflowFilter, setWorkflowFilter] = useState<string>('all');
  const [pipelineSearch, setPipelineSearch] = useState('');
  const [pipelineBriefingFilter, setPipelineBriefingFilter] = useState<'all' | 'yes' | 'no'>('all');
  const [globalError, setGlobalError] = useState<string | null>(null);

  const isCustomModalOpen = customModalOpen || Boolean(externalCreateOpen);

  useEffect(() => {
    if (externalCreateOpen) {
      setCustomError(null);
      setCustomForm({
        noticeType: 'tender',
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
        enquiryContactName: '',
        enquiryContactEmail: '',
        enquiryContactPhone: '',
        briefingSession: false,
        briefingSessionDate: '',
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
    const q = pipelineSearch.trim().toLowerCase();
    const qNorm = q.replace(/[^a-z0-9]/g, '');
    return tenderOpportunities.filter((o) => {
      if (workflowFilter !== 'all' && o.workflowStatus !== workflowFilter) return false;
      if (pipelineBriefingFilter === 'yes' && !o.briefingSession) return false;
      if (pipelineBriefingFilter === 'no' && o.briefingSession) return false;
      if (q) {
        const hay = `${o.referenceCode} ${o.ocid} ${o.title} ${o.procuringEntity} ${o.province} ${o.enquiryContactName || ''} ${o.enquiryContactEmail || ''} ${o.enquiryContactPhone || ''}`.toLowerCase();
        const refNorm = `${o.referenceCode} ${o.ocid}`.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!hay.includes(q) && !(qNorm.length >= 2 && refNorm.includes(qNorm))) return false;
      }
      return true;
    });
  }, [tenderOpportunities, workflowFilter, pipelineSearch, pipelineBriefingFilter]);

  const noticeCounts = useMemo(() => {
    let tenders = 0;
    let rfqs = 0;
    for (const item of discoveredTenders) {
      if (inferNoticeType(item) === 'rfq') {
        rfqs += 1;
      } else {
        tenders += 1;
      }
    }
    return { all: discoveredTenders.length, tenders, rfqs };
  }, [discoveredTenders]);

  const visibleDiscoveredTenders = useMemo(() => {
    if (noticeTypeFilter === 'all') return discoveredTenders;
    return discoveredTenders.filter((item) => inferNoticeType(item) === noticeTypeFilter);
  }, [discoveredTenders, noticeTypeFilter]);

  const handleFetchLiveTenders = async (overrides?: {
    province?: string;
    category?: string;
    keyword?: string;
    tenderNumber?: string;
    dateFrom?: string;
    dateTo?: string;
  }) => {
    setDiscovering(true);
    setDiscoverError(null);
    setFeedWarning(null);
    try {
      const res = await discoverOcdsTenders({
        province: overrides?.province ?? provinceFilter,
        category: overrides?.category ?? categoryFilter,
        noticeType: 'all',
        keyword: overrides?.keyword ?? keyword,
        tenderNumber: overrides?.tenderNumber ?? tenderNumberQuery,
        dateFrom: overrides?.dateFrom ?? dateFrom,
        dateTo: overrides?.dateTo ?? dateTo,
        pageNumber: 1,
        pageSize: 40,
      });
      setDiscoveredTenders(res.tenders);
      setFeedMeta({ totalRaw: res.totalRaw, source: res.source, fetchedAt: res.fetchedAt });
      setFeedWarning(res.warning || null);
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : 'Failed to load live OCDS tenders and RFQs.');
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
          noticeType: inferNoticeType(tender),
          procurementMethodDetails: tender.procurementMethodDetails,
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
          enquiryContactName: existingOpp?.enquiryContactName || tender.enquiryContactName || '',
          enquiryContactEmail: existingOpp?.enquiryContactEmail || tender.enquiryContactEmail || '',
          enquiryContactPhone: existingOpp?.enquiryContactPhone || tender.enquiryContactPhone || '',
          briefingSession: existingOpp?.briefingSession ?? Boolean(tender.briefingSession),
          briefingSessionDate: existingOpp?.briefingSessionDate || tender.briefingSessionDate || '',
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

  const openEditDetailsModal = (opp: TenderOpportunity) => {
    setEditDetailsError(null);
    setEditDetailsOpp(opp);
    setEditDetailsForm({
      enquiryContactName: opp.enquiryContactName || '',
      enquiryContactEmail: opp.enquiryContactEmail || '',
      enquiryContactPhone: opp.enquiryContactPhone || '',
      briefingSession: Boolean(opp.briefingSession),
      briefingSessionDate: opp.briefingSessionDate || '',
    });
  };

  const handleSaveEditDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDetailsOpp) return;
    if (editDetailsForm.briefingSession && !editDetailsForm.briefingSessionDate) {
      setEditDetailsError('Select a briefing session date when briefing session is set to Yes.');
      return;
    }
    setEditDetailsSaving(true);
    setEditDetailsError(null);
    try {
      await onUpdateEnquiryAndBriefing(editDetailsOpp.id, {
        enquiryContactName: editDetailsForm.enquiryContactName.trim(),
        enquiryContactEmail: editDetailsForm.enquiryContactEmail.trim(),
        enquiryContactPhone: editDetailsForm.enquiryContactPhone.trim(),
        briefingSession: editDetailsForm.briefingSession,
        briefingSessionDate: editDetailsForm.briefingSession ? editDetailsForm.briefingSessionDate : '',
      });
      setEditDetailsOpp(null);
    } catch (err) {
      setEditDetailsError(
        err instanceof Error ? err.message : 'Unable to save enquiry and briefing details.',
      );
    } finally {
      setEditDetailsSaving(false);
    }
  };

  const handleAnalyzeCustomTender = async (e: React.FormEvent) => {
    e.preventDefault();
    const isRfq = customForm.noticeType === 'rfq';
    if (customForm.title.trim().length < 2 || customForm.procuringEntity.trim().length < 2) {
      setCustomError(`Enter both ${isRfq ? 'an RFQ' : 'a tender'} title and procuring entity name.`);
      return;
    }
    if (customForm.briefingSession && !customForm.briefingSessionDate) {
      setCustomError('Enter the briefing session date or set Briefing Session to No.');
      return;
    }
    setCustomSaving(true);
    setCustomError(null);
    try {
      const refCode =
        customForm.referenceCode.trim() || `${isRfq ? 'RFQ' : 'RFP'}-${Date.now().toString().slice(-5)}`;
      const ocid = `${isRfq ? 'rfq_custom_' : 'custom_'}${refCode.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}`;
      const syntheticTender: DiscoveredOcdsTender = {
        ocid,
        tenderId: refCode,
        referenceCode: refCode,
        title: customForm.title.trim(),
        description: customForm.description.trim() || customForm.title.trim(),
        procuringEntity: customForm.procuringEntity.trim(),
        category: customForm.category,
        noticeType: customForm.noticeType,
        procurementMethodDetails: isRfq ? 'Request for Quotation' : 'Request for Bid / RFP',
        province: customForm.province,
        closingDate: customForm.closingDate,
        publishedDate: isoOffset(0),
        estimatedValue: Number(customForm.estimatedValue) || 0,
        currency: customForm.currency,
        submissionMethod: isRfq ? 'Official Quotation / Portal Submission' : 'Official Portal Submission',
        enquiryContactName: customForm.enquiryContactName.trim(),
        enquiryContactEmail: customForm.enquiryContactEmail.trim(),
        enquiryContactPhone: customForm.enquiryContactPhone.trim(),
        briefingSession: customForm.briefingSession,
        briefingSessionDate: customForm.briefingSession ? customForm.briefingSessionDate : '',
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
        enquiryContactName: syntheticTender.enquiryContactName,
        enquiryContactEmail: syntheticTender.enquiryContactEmail,
        enquiryContactPhone: syntheticTender.enquiryContactPhone,
        briefingSession: syntheticTender.briefingSession,
        briefingSessionDate: syntheticTender.briefingSessionDate,
      });

      setCustomModalOpen(false);
      onCloseExternalCreate?.();
      setCustomForm({
        noticeType: 'tender',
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
        enquiryContactName: '',
        enquiryContactEmail: '',
        enquiryContactPhone: '',
        briefingSession: false,
        briefingSessionDate: '',
      });
      setEvalModalData({
        tender: syntheticTender,
        evaluation,
        savedOpportunityId: oppId,
      });
      setActiveTab('pipeline');
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : 'Unable to evaluate custom tender or RFQ.');
    } finally {
      setCustomSaving(false);
    }
  };

  const gdocStorageKey = (oppId: string) => `bnb_gdoc_${company.id}_${oppId}`;
  const draftExtrasStorageKey = (oppId: string) => `bnb_draft_extras_${company.id}_${oppId}`;

  const readStoredGoogleDoc = (oppId: string): LinkedGoogleDoc | null => {
    try {
      const raw = localStorage.getItem(gdocStorageKey(oppId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<LinkedGoogleDoc>;
      if (parsed.fileId && parsed.webViewLink && /^https?:\/\//i.test(parsed.webViewLink)) {
        return {
          fileId: parsed.fileId,
          name: parsed.name || 'Tender Bid Draft',
          webViewLink: parsed.webViewLink,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
      return null;
    } catch {
      return null;
    }
  };

  const storeLinkedGoogleDoc = (oppId: string, doc: LinkedGoogleDoc | null) => {
    try {
      if (!doc) {
        localStorage.removeItem(gdocStorageKey(oppId));
      } else {
        localStorage.setItem(gdocStorageKey(oppId), JSON.stringify(doc));
      }
    } catch {
      // Ignore storage quota errors
    }
  };

  const readStoredDraftExtras = (oppId: string): {
    complianceChecklist: TenderDraftPackage['complianceChecklist'];
    riskMitigationPlan: string;
  } => {
    try {
      const raw = localStorage.getItem(draftExtrasStorageKey(oppId));
      if (!raw) return { complianceChecklist: [], riskMitigationPlan: '' };
      const parsed = JSON.parse(raw) as {
        complianceChecklist?: TenderDraftPackage['complianceChecklist'];
        riskMitigationPlan?: string;
      };
      return {
        complianceChecklist: Array.isArray(parsed.complianceChecklist) ? parsed.complianceChecklist : [],
        riskMitigationPlan: typeof parsed.riskMitigationPlan === 'string' ? parsed.riskMitigationPlan : '',
      };
    } catch {
      return { complianceChecklist: [], riskMitigationPlan: '' };
    }
  };

  const storeDraftExtras = (
    oppId: string,
    extras: {
      complianceChecklist: TenderDraftPackage['complianceChecklist'];
      riskMitigationPlan: string;
    },
  ) => {
    try {
      localStorage.setItem(draftExtrasStorageKey(oppId), JSON.stringify(extras));
    } catch {
      // Ignore storage quota errors
    }
  };

  const buildCurrentLetterheadInput = (opp: TenderOpportunity): DraftLetterheadInput => ({
    company,
    profile: {
      cipcRegistrationNumber: existingProfile?.cipcRegistrationNumber || '',
      csdNumber: profileForm.csdNumber || existingProfile?.csdNumber || '',
      csdStatus: profileForm.csdStatus || existingProfile?.csdStatus,
      bbbeeLevel: Number(profileForm.bbbeeLevel) || existingProfile?.bbbeeLevel || 0,
      cidbGrade: profileForm.cidbGrade || existingProfile?.cidbGrade || '',
      cidbCrsNumber: existingProfile?.cidbCrsNumber || '',
      sarsTaxNumber: existingProfile?.sarsTaxNumber || '',
      taxClearancePin: profileForm.taxClearancePin || existingProfile?.taxClearancePin || '',
      uifReferenceNumber: existingProfile?.uifReferenceNumber || '',
      coidaNumber: existingProfile?.coidaNumber || '',
      physicalAddress: existingProfile?.physicalAddress || '',
      contactPhone: existingProfile?.contactPhone || '',
      primaryProvince: profileForm.primaryProvince || existingProfile?.primaryProvince || '',
      alertEmail: existingProfile?.alertEmail || userProfile.email || '',
    },
    directors: companyDirectors,
    opportunity: {
      ...opp,
      noticeType: inferNoticeType(opp),
    },
    coverLetter: draftEdit.coverLetter,
    technicalMethodology: draftEdit.technicalMethodology,
    pricingScheduleNotes: draftEdit.pricingScheduleNotes,
    riskMitigationPlan: draftRiskPlan,
    complianceChecklist: draftChecklist,
    humanSubmissionNotice: draftNotice,
  });

  const handleOpenDraftStudio = async (opp: TenderOpportunity, forceRegenerate = false) => {
    setDraftError(null);
    setGoogleError(null);
    setGoogleSuccess(null);
    setGoogleConnected(Boolean(getWorkspaceAccessToken()));
    setGoogleDocLink(readStoredGoogleDoc(opp.id));

    if (!forceRegenerate && (opp.draftCoverLetter || opp.draftMethodology)) {
      const extras = readStoredDraftExtras(opp.id);
      setDraftModalOpp(opp);
      setDraftEdit({
        coverLetter: opp.draftCoverLetter,
        technicalMethodology: opp.draftMethodology,
        pricingScheduleNotes: opp.draftPricingNotes,
      });
      setDraftChecklist(extras.complianceChecklist);
      setDraftRiskPlan(extras.riskMitigationPlan);
      setDraftTab('preview');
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
          noticeType: inferNoticeType(opp),
          closingDate: opp.closingDate,
          estimatedValue: opp.estimatedValue,
          currency: opp.currency,
        },
        companyProfile: {
          ...buildProfilePayload(),
          companyName: company.name,
          physicalAddress: existingProfile?.physicalAddress || '',
          contactPhone: existingProfile?.contactPhone || '',
          alertEmail: existingProfile?.alertEmail || userProfile.email || '',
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

      const nextChecklist = draft.complianceChecklist || [];
      const nextRiskPlan = draft.riskMitigationPlan || '';
      storeDraftExtras(opp.id, {
        complianceChecklist: nextChecklist,
        riskMitigationPlan: nextRiskPlan,
      });

      setDraftChecklist(nextChecklist);
      setDraftRiskPlan(nextRiskPlan);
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
      setDraftTab('preview');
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
      storeDraftExtras(draftModalOpp.id, {
        complianceChecklist: draftChecklist,
        riskMitigationPlan: draftRiskPlan,
      });
      setDraftModalOpp({
        ...draftModalOpp,
        workflowStatus:
          draftModalOpp.workflowStatus === 'submitted-portal' ? 'submitted-portal' : 'draft-ready',
        draftCoverLetter: draftEdit.coverLetter,
        draftMethodology: draftEdit.technicalMethodology,
        draftPricingNotes: draftEdit.pricingScheduleNotes,
      });
      setGoogleSuccess('Draft saved to your company workspace.');
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : 'Failed to save draft changes.');
    } finally {
      setDraftSaving(false);
    }
  };

  const handleConnectGoogleDocs = async (): Promise<string | null> => {
    setGoogleError(null);
    setGoogleSuccess(null);
    setGoogleBusyAction('connect');
    try {
      const { accessToken } = await connectGoogleWorkspace();
      setGoogleConnected(true);
      setGoogleSuccess('Connected to Google Docs & Drive. You can now create and export editable drafts.');
      return accessToken;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        return null;
      }
      if (code === 'auth/popup-blocked') {
        setGoogleError('Popup was blocked by your browser. Allow popups for this site and try again.');
      } else {
        setGoogleError(
          err instanceof Error ? err.message : 'Unable to connect Google Docs. Please try again.',
        );
      }
      return null;
    } finally {
      setGoogleBusyAction(null);
    }
  };

  const handleCreateOrUpdateGoogleDoc = async (mode: 'create' | 'update') => {
    if (!draftModalOpp) return;
    setGoogleError(null);
    setGoogleSuccess(null);

    let token = getWorkspaceAccessToken();
    if (!token) {
      token = await handleConnectGoogleDocs();
      if (!token) return;
    }

    setGoogleBusyAction(mode === 'update' ? 'update-doc' : 'create-doc');
    try {
      const input = buildCurrentLetterheadInput(draftModalOpp);
      const html = buildDraftDocumentHtml(input, { forGoogleDocs: true });
      const title = buildDraftTitleForGoogleDocs(
        company.name,
        draftModalOpp.referenceCode,
        input.opportunity.noticeType,
      );

      const linked =
        mode === 'update' && googleDocLink?.fileId
          ? await updateGoogleDocFromDraft(token, {
              fileId: googleDocLink.fileId,
              title,
              html,
            })
          : await createGoogleDocFromDraft(token, { title, html });

      setGoogleDocLink(linked);
      storeLinkedGoogleDoc(draftModalOpp.id, linked);
      setGoogleSuccess(
        mode === 'update'
          ? 'Updated your editable Google Doc with the latest draft and company letterhead.'
          : 'Created an editable Google Doc with your company letterhead. Use Export to download as TXT, Word, or PDF.',
      );
    } catch (err) {
      if (err instanceof GoogleWorkspaceAuthError) {
        clearWorkspaceAccessToken();
        setGoogleConnected(false);
        setGoogleError(err.message);
      } else {
        setGoogleError(
          err instanceof Error ? err.message : 'Unable to sync with Google Docs right now.',
        );
      }
    } finally {
      setGoogleBusyAction(null);
      setConfirmUpdateGdocOpen(false);
    }
  };

  const handleExportDraft = async (format: GoogleDocExportFormat) => {
    if (!draftModalOpp) return;
    setGoogleError(null);
    setGoogleSuccess(null);

    const input = buildCurrentLetterheadInput(draftModalOpp);
    const noticeType = input.opportunity.noticeType;

    // When a Google Doc exists and we have an active in-memory token, export directly from Google Drive
    const activeToken = getWorkspaceAccessToken();
    if (googleDocLink?.fileId && activeToken) {
      setGoogleBusyAction(`export-${format}`);
      try {
        const blob = await exportGoogleDoc(activeToken, googleDocLink.fileId, format);
        triggerBlobDownload(blob, sanitizeDraftFilename(draftModalOpp.referenceCode, noticeType, format));
        setGoogleSuccess(`Exported "${googleDocLink.name}" from Google Docs as ${format.toUpperCase()}.`);
        return;
      } catch (err) {
        if (err instanceof GoogleWorkspaceAuthError) {
          clearWorkspaceAccessToken();
          setGoogleConnected(false);
          setGoogleError(
            'Google Docs session expired. Reconnect to export live edits, or download the local copy below.',
          );
          return;
        }
        setGoogleError(
          err instanceof Error
            ? `Google Docs export failed (${err.message}). Downloading local letterhead copy instead.`
            : 'Google Docs export failed.',
        );
      } finally {
        setGoogleBusyAction(null);
      }
    }

    // Local company-letterhead export (works offline or before connecting Google Docs)
    if (format === 'txt') {
      const content = buildDraftPlainText(input);
      triggerBlobDownload(
        new Blob([content], { type: 'text/plain;charset=utf-8' }),
        sanitizeDraftFilename(draftModalOpp.referenceCode, noticeType, 'txt'),
      );
      setGoogleSuccess('Downloaded formatted company-letterhead draft as TXT.');
      return;
    }

    if (format === 'docx') {
      const wordHtml = buildDraftDocumentHtml(input, { forWord: true });
      triggerBlobDownload(
        new Blob(['\ufeff', wordHtml], { type: 'application/msword;charset=utf-8' }),
        sanitizeDraftFilename(draftModalOpp.referenceCode, noticeType, 'doc'),
      );
      setGoogleSuccess(
        'Downloaded Word-compatible letterhead draft (.doc). Create a Google Doc to export native .docx.',
      );
      return;
    }

    const printHtml = buildDraftDocumentHtml(input, { forGoogleDocs: false });
    printDraftWithLetterhead(printHtml);
    setGoogleSuccess('Opened print view with company letterhead. Choose "Save as PDF" to export PDF.');
  };

  const handlePrintLetterhead = () => {
    if (!draftModalOpp) return;
    const html = buildDraftDocumentHtml(buildCurrentLetterheadInput(draftModalOpp));
    printDraftWithLetterhead(html);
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
    cancelOcrScan();
    const resolvedMime = resolveComplianceMimeType(file.name, file.type);
    if (!isSupportedComplianceMime(resolvedMime)) {
      setOcrNotice(
        'Unsupported file format for AI OCR. Please upload a PDF, PNG, JPG, or WEBP document.',
      );
      return;
    }
    if (file.size === 0) {
      setDocError('The selected file is empty (0 bytes). Choose a valid document.');
      return;
    }
    if (file.size > MAX_OCR_FILE_BYTES) {
      setOcrNotice(
        'File exceeds the 5.5MB AI OCR auto-read limit. You can still save it now by entering details manually.',
      );
      return;
    }

    const controller = new AbortController();
    ocrAbortRef.current = controller;
    setOcrScanning(true);
    setDocError(null);
    setOcrNotice(null);

    try {
      const base64Data = await fileToBase64(file);
      if (controller.signal.aborted) return;

      const { verification } = await verifyComplianceDocumentOcr(
        {
          fileName: file.name,
          mimeType: resolvedMime,
          base64Data,
          expectedDocType: expectedType,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;

      setDocForm((prev) => {
        const expiry = /^\d{4}-\d{2}-\d{2}$/.test(verification.expiryDate)
          ? verification.expiryDate
          : prev.expirationDate;
        const computedStatus: TenderDocStatus = !verification.isComplete
          ? 'expiring'
          : computeDocStatusFromExpiry(expiry);
        return {
          ...prev,
          registrationOrPin: verification.registrationOrPin || prev.registrationOrPin,
          issuer: verification.issuer || prev.issuer,
          expirationDate: expiry,
          status: computedStatus,
          ocrNotes: verification.verificationNotes || prev.ocrNotes,
        };
      });
      setOcrNotice(
        verification.isComplete
          ? 'AI OCR extracted document details. Review and click Save Document.'
          : 'AI OCR scanned the file with notes. Please double-check fields before saving.',
      );
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg = formatUserFacingError(err, 'AI OCR is temporarily unavailable.');
      setOcrNotice(`Auto-read unavailable (${msg}). You can still save this document with manual details.`);
    } finally {
      if (ocrAbortRef.current === controller) {
        ocrAbortRef.current = null;
        setOcrScanning(false);
      }
    }
  };

  const handleSelectVaultFile = async (file: File | null) => {
    cancelOcrScan();
    setDocError(null);
    setOcrNotice(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const resolvedMime = resolveComplianceMimeType(file.name, file.type);
    if (!isSupportedComplianceMime(resolvedMime)) {
      setSelectedFile(null);
      setDocError('Unsupported document format. Please select a PDF, PNG, JPG, or WEBP file.');
      return;
    }
    setSelectedFile(file);
    await runOcrScan(file, docForm.docType);
  };

  const handleUploadVaultDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setDocError('Select or drop a PDF/image compliance document first.');
      return;
    }
    const resolvedMime = resolveComplianceMimeType(selectedFile.name, selectedFile.type);
    if (!isSupportedComplianceMime(resolvedMime)) {
      setDocError('Unsupported document format. Please select a PDF, PNG, JPG, or WEBP file.');
      return;
    }
    cancelOcrScan();
    setDocSaving(true);
    setDocError(null);
    try {
      const docId = await onSaveVaultDoc({
        docType: docForm.docType,
        fileName: selectedFile.name || 'compliance-document.pdf',
        fileSizeBytes: selectedFile.size,
        mimeType: resolvedMime,
        registrationOrPin: docForm.registrationOrPin.trim(),
        issuer: docForm.issuer.trim() || 'Issuing Authority',
        expirationDate: docForm.expirationDate,
        status: docForm.status,
        ocrNotes: docForm.ocrNotes.trim(),
      });
      await storeComplianceFileBlob(docId, selectedFile);
      closeDocModal();
      setDocForm({
        docType: 'CSD Summary Report',
        registrationOrPin: '',
        issuer: '',
        expirationDate: isoOffset(365),
        status: 'verified',
        ocrNotes: '',
      });
    } catch (err) {
      setDocError(formatUserFacingError(err, 'Unable to save compliance document.'));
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
            <span>Analyze Tender / RFQ</span>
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
                  Live National Treasury Tender &amp; RFQ Feed
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Real-time Tenders (RFB/RFP) and Requests for Quotation (RFQ) from ocds-api.etenders.gov.za matched against your CSD, B-BBEE, and CIDB profile
                </p>
              </div>
              {feedMeta && (
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                  {visibleDiscoveredTenders.length} shown · {noticeCounts.tenders} tenders · {noticeCounts.rfqs} RFQs / {feedMeta.totalRaw} releases
                </span>
              )}
            </div>

            {/* Notice Type Segmented Toggle */}
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Filter procurement notice type"
            >
              {(
                [
                  { key: 'all', label: 'All Opportunities', count: noticeCounts.all },
                  { key: 'tender', label: 'Tenders (RFB/RFP)', count: noticeCounts.tenders },
                  { key: 'rfq', label: 'RFQs (Quotations)', count: noticeCounts.rfqs },
                ] as const
              ).map((option) => {
                const active = noticeTypeFilter === option.key;
                return (
                  <button
                    key={option.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setNoticeTypeFilter(option.key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{option.label}</span>
                    <span
                      className={`font-mono tabular-nums ${
                        active ? 'text-slate-200 dark:text-blue-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      ({option.count})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={tenderNumberQuery}
                    onChange={(e) => setTenderNumberQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleFetchLiveTenders();
                      }
                    }}
                    placeholder="Tender / RFQ number, ID, or OCID (e.g. 05-2026/2027, 183120)"
                    aria-label="Search by tender number, RFQ number, ID, or OCID"
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleFetchLiveTenders();
                      }
                    }}
                    placeholder="Keyword, scope, or entity (e.g. civil, roof, clinic, municipality)"
                    aria-label="Search tenders and RFQs by keyword or entity"
                    className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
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
                  <option value="all">All Categories</option>
                  <option value="construction">Construction &amp; Works</option>
                  <option value="works">Works Only</option>
                  <option value="services">Services</option>
                  <option value="goods">Goods</option>
                </select>

                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  aria-label="Published from date"
                  title="Published from date"
                  className="px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums"
                />

                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  aria-label="Published to date"
                  title="Published to date"
                  className="px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums"
                />

                <button
                  type="button"
                  onClick={() => {
                    const resetFrom = isoOffset(-45);
                    const resetTo = isoOffset(0);
                    setTenderNumberQuery('');
                    setKeyword('');
                    setProvinceFilter('all');
                    setCategoryFilter('all');
                    setNoticeTypeFilter('all');
                    setDateFrom(resetFrom);
                    setDateTo(resetTo);
                    void handleFetchLiveTenders({
                      tenderNumber: '',
                      keyword: '',
                      province: 'all',
                      category: 'all',
                      dateFrom: resetFrom,
                      dateTo: resetTo,
                    });
                  }}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  Clear Filters
                </button>

                <button
                  type="button"
                  onClick={() => void handleFetchLiveTenders()}
                  disabled={discovering}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <Radar className={`w-4 h-4 ${discovering ? 'animate-spin' : ''}`} />
                  <span>{discovering ? 'Searching...' : 'Search Feed'}</span>
                </button>
              </div>
            </div>
          </div>

          {feedWarning && !discoverError && (
            <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl px-4 py-3 text-xs text-amber-900 dark:text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{feedWarning}</span>
            </div>
          )}

          {discoverError && (
            <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-xl p-4 text-sm text-red-700 dark:text-red-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span>{discoverError}</span>
              <button
                type="button"
                onClick={() => setCustomModalOpen(true)}
                className="text-xs font-semibold underline whitespace-nowrap shrink-0"
              >
                Analyze a Custom Tender / RFQ Instead
              </button>
            </div>
          )}

          {/* Discovered Tenders & RFQs List */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {discovering ? (
              <div className="p-8 space-y-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-20 bg-slate-100 dark:bg-slate-800/60 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : visibleDiscoveredTenders.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {noticeTypeFilter === 'rfq'
                    ? 'No RFQs matched your current filters.'
                    : noticeTypeFilter === 'tender'
                      ? 'No tenders matched your current filters.'
                      : 'No OCDS tender or RFQ releases matched your current filters.'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Try widening the published date range, switching notice type to &quot;All Opportunities&quot;, or analyzing a custom Tender or RFQ directly.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter('all');
                      setProvinceFilter('all');
                      setNoticeTypeFilter('all');
                      setTenderNumberQuery('');
                      setKeyword('');
                      void handleFetchLiveTenders({ province: 'all', category: 'all', keyword: '', tenderNumber: '' });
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
                    Analyze Custom Tender / RFQ
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {visibleDiscoveredTenders.map((t) => {
                  const tracked = tenderOpportunities.find((o) => o.ocid === t.ocid);
                  const closingDays = getDaysUntil(t.closingDate);
                  const noticeType = inferNoticeType(t);
                  const isRfq = noticeType === 'rfq';
                  return (
                    <div
                      key={t.ocid}
                      className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span
                            className={`font-mono font-semibold uppercase tracking-wide ${
                              isRfq
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-blue-700 dark:text-blue-400'
                            }`}
                          >
                            {isRfq ? 'RFQ' : 'Tender'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                            {t.referenceCode}
                          </span>
                          {t.tenderId && t.tenderId !== t.referenceCode && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-slate-500 dark:text-slate-400">
                                ID {t.tenderId}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{t.procuringEntity}</span>
                          <span aria-hidden="true">·</span>
                          <span>{t.province}</span>
                          {t.category && t.category !== 'unspecified' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="uppercase">{t.category}</span>
                            </>
                          )}
                          {t.procurementMethodDetails && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {t.procurementMethodDetails}
                              </span>
                            </>
                          )}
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

          {/* Pipeline manual search & briefing session filter */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={pipelineSearch}
                onChange={(e) => setPipelineSearch(e.target.value)}
                placeholder="Search tracked bids by tender number, entity, title, or enquiry contact..."
                aria-label="Search tracked bids"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <select
              value={pipelineBriefingFilter}
              onChange={(e) => setPipelineBriefingFilter(e.target.value as 'all' | 'yes' | 'no')}
              aria-label="Filter by briefing session"
              className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            >
              <option value="all">Briefing: All</option>
              <option value="yes">Briefing: Yes</option>
              <option value="no">Briefing: No</option>
            </select>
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
                          {(() => {
                            const oppType = inferNoticeType(opp);
                            return (
                              <span
                                className={`font-mono font-semibold uppercase tracking-wide ${
                                  oppType === 'rfq'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-blue-700 dark:text-blue-400'
                                }`}
                              >
                                {oppType === 'rfq' ? 'RFQ' : 'Tender'}
                              </span>
                            );
                          })()}
                          <span aria-hidden="true">·</span>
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

                    {/* Enquiry Contact & Briefing Session Summary Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 font-medium">Briefing Session: </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {opp.briefingSession ? 'Yes' : 'No'}
                        </span>
                        {opp.briefingSession && opp.briefingSessionDate && (
                          <span className="ml-1.5 font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                            ({opp.briefingSessionDate})
                          </span>
                        )}
                      </div>
                      <div className="truncate">
                        <span className="text-slate-500 dark:text-slate-400 font-medium">Enquiries: </span>
                        <span className="text-slate-800 dark:text-slate-200">
                          {[opp.enquiryContactName, opp.enquiryContactPhone, opp.enquiryContactEmail]
                            .filter(Boolean)
                            .join(' · ') || 'Not added yet'}
                        </span>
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
                            onClick={() => openEditDetailsModal(opp)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                          >
                            <PencilLine className="w-3.5 h-3.5" />
                            <span>Enquiry &amp; Briefing</span>
                          </button>
                        )}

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
        title={
          evalModalData
            ? `${inferNoticeType(evalModalData.tender) === 'rfq' ? 'RFQ' : 'Tender'} Match: ${evalModalData.tender.referenceCode}`
            : ''
        }
        subtitle={
          evalModalData
            ? `${evalModalData.tender.procuringEntity}${evalModalData.tender.procurementMethodDetails ? ` · ${evalModalData.tender.procurementMethodDetails}` : ''}`
            : undefined
        }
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
        title="Analyze Custom Tender / RFQ"
        subtitle="Paste tender or RFQ details from municipal bulletins, email invitations, or private requests to evaluate qualification and generate a response draft."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleAnalyzeCustomTender} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Notice Type
            </label>
            <select
              value={customForm.noticeType}
              onChange={(e) =>
                setCustomForm({
                  ...customForm,
                  noticeType: e.target.value as ProcurementNoticeType,
                })
              }
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            >
              <option value="tender">Tender / RFB / RFP (Formal Bid)</option>
              <option value="rfq">RFQ (Request for Quotation)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {customForm.noticeType === 'rfq' ? 'RFQ Reference Code' : 'Tender Reference Code'}
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.tenderRefMax}
                value={customForm.referenceCode}
                onChange={(e) => setCustomForm({ ...customForm, referenceCode: e.target.value })}
                placeholder={customForm.noticeType === 'rfq' ? 'e.g. RFQ/2026-041' : 'e.g. SCM/DPW/2026-041'}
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
              {customForm.noticeType === 'rfq' ? 'RFQ Title *' : 'Tender Title *'}
            </label>
            <input
              type="text"
              required
              maxLength={VALIDATION_LIMITS.tenderTitleMax}
              value={customForm.title}
              onChange={(e) => setCustomForm({ ...customForm, title: e.target.value })}
              placeholder={
                customForm.noticeType === 'rfq'
                  ? 'e.g. Plumbing Maintenance & Leak Repairs at Regional Office'
                  : 'e.g. Construction of Regional Clinic & Bulk Civil Works (CIDB 7GB)'
              }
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

          {/* Tender Enquiry Contact Details & Briefing Session */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Enquiry Contact &amp; Briefing Session
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Contact Person
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.tenderEnquiryNameMax}
                  value={customForm.enquiryContactName}
                  onChange={(e) => setCustomForm({ ...customForm, enquiryContactName: e.target.value })}
                  placeholder="e.g. Ms. N. Mokoena"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Enquiry Email
                </label>
                <input
                  type="email"
                  maxLength={VALIDATION_LIMITS.emailMax}
                  value={customForm.enquiryContactEmail}
                  onChange={(e) => setCustomForm({ ...customForm, enquiryContactEmail: e.target.value })}
                  placeholder="tenders@entity.gov.za"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Enquiry Phone
                </label>
                <input
                  type="tel"
                  maxLength={VALIDATION_LIMITS.phoneMax}
                  value={customForm.enquiryContactPhone}
                  onChange={(e) => setCustomForm({ ...customForm, enquiryContactPhone: e.target.value })}
                  placeholder="+27 11 555 0199"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Briefing Session Required?
                </label>
                <select
                  value={customForm.briefingSession ? 'yes' : 'no'}
                  onChange={(e) =>
                    setCustomForm({
                      ...customForm,
                      briefingSession: e.target.value === 'yes',
                      briefingSessionDate: e.target.value === 'yes' ? customForm.briefingSessionDate : '',
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Briefing Session Date {customForm.briefingSession ? '*' : ''}
                </label>
                <input
                  type="date"
                  disabled={!customForm.briefingSession}
                  required={customForm.briefingSession}
                  value={customForm.briefingSessionDate}
                  onChange={(e) => setCustomForm({ ...customForm, briefingSessionDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
              </div>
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
        maxWidthClass="max-w-5xl"
      >
        {draftModalOpp && (
          <div className="space-y-4 max-h-[78vh] overflow-y-auto pr-1">
            {/* Mode Switcher & Google Docs Action Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-900 p-0.5 self-start">
                <button
                  type="button"
                  onClick={() => setDraftTab('preview')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    draftTab === 'preview'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Letterhead Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDraftTab('edit')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    draftTab === 'edit'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <PencilLine className="w-3.5 h-3.5" />
                  <span>Edit Draft</span>
                </button>
              </div>

              {/* Google Docs Connection & Creation */}
              <div className="flex flex-wrap items-center gap-2">
                {!googleConnected ? (
                  <button
                    type="button"
                    onClick={() => void handleConnectGoogleDocs()}
                    disabled={googleBusyAction !== null}
                    className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-sm whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      className="w-4 h-4 shrink-0"
                      aria-hidden="true"
                    >
                      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                    </svg>
                    <span>
                      {googleBusyAction === 'connect' ? 'Connecting...' : 'Connect Google Docs'}
                    </span>
                  </button>
                ) : null}

                {googleDocLink ? (
                  <>
                    <a
                      href={googleDocLink.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50 whitespace-nowrap shrink-0"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Open in Google Docs</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setConfirmUpdateGdocOpen(true)}
                      disabled={googleBusyAction !== null}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${googleBusyAction === 'update-doc' ? 'animate-spin' : ''}`} />
                      <span>Update Doc</span>
                    </button>
                  </>
                ) : null}

                {googleConnected && (
                  <button
                    type="button"
                    onClick={() => void handleCreateOrUpdateGoogleDoc('create')}
                    disabled={googleBusyAction !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-lg whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>
                      {googleBusyAction === 'create-doc'
                        ? 'Creating Google Doc...'
                        : googleDocLink
                          ? 'New Copy in Docs'
                          : 'Create Editable Google Doc'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {googleError && (
              <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300 flex items-center justify-between gap-3">
                <span>{googleError}</span>
                {!googleConnected && (
                  <button
                    type="button"
                    onClick={() => void handleConnectGoogleDocs()}
                    className="font-semibold underline whitespace-nowrap shrink-0"
                  >
                    Reconnect
                  </button>
                )}
              </div>
            )}

            {googleSuccess && (
              <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 rounded-lg px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{googleSuccess}</span>
              </div>
            )}

            {draftTab === 'preview' ? (
              <DraftLetterheadPreview input={buildCurrentLetterheadInput(draftModalOpp)} />
            ) : (
              <div className="space-y-4">
                <div className="bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 rounded-lg p-3.5 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
                  <FileCheck2 className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>
                    {draftNotice} Company letterhead details ({company.name}
                    {existingProfile?.cidbGrade ? ` · CIDB ${existingProfile.cidbGrade}` : ''}
                    {existingProfile?.csdNumber ? ` · CSD ${existingProfile.csdNumber}` : ''}) are automatically added when previewing, printing, creating a Google Doc, or exporting.
                  </span>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        1. Executive Cover Letter &amp; Bid Declaration
                      </label>
                      <span className="text-[11px] font-mono text-slate-400">
                        {draftEdit.coverLetter.length}/{VALIDATION_LIMITS.tenderDraftBodyMax}
                      </span>
                    </div>
                    <textarea
                      rows={6}
                      maxLength={VALIDATION_LIMITS.tenderDraftBodyMax}
                      disabled={draftModalOpp.workflowStatus === 'submitted-portal'}
                      value={draftEdit.coverLetter}
                      onChange={(e) => setDraftEdit({ ...draftEdit, coverLetter: e.target.value })}
                      className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 leading-relaxed"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        2. Technical Methodology &amp; Project Execution Plan
                      </label>
                      <span className="text-[11px] font-mono text-slate-400">
                        {draftEdit.technicalMethodology.length}/{VALIDATION_LIMITS.tenderDraftBodyMax}
                      </span>
                    </div>
                    <textarea
                      rows={7}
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
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        3. Pricing Schedule &amp; BOQ Notes (ZAR / SI Metric)
                      </label>
                      <span className="text-[11px] font-mono text-slate-400">
                        {draftEdit.pricingScheduleNotes.length}/{VALIDATION_LIMITS.tenderDraftPricingMax}
                      </span>
                    </div>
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

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      4. Risk Mitigation, Quality &amp; SHEQ Controls
                    </label>
                    <textarea
                      rows={4}
                      disabled={draftModalOpp.workflowStatus === 'submitted-portal'}
                      value={draftRiskPlan}
                      onChange={(e) => setDraftRiskPlan(e.target.value)}
                      placeholder="- Add key site, OHS, weather, and supply-chain mitigations..."
                      className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 leading-relaxed"
                    />
                  </div>
                </div>

                {draftChecklist.length > 0 && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      5. SBD Returnable Forms Checklist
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
              </div>
            )}

            {draftError && <p className="text-xs text-red-700 dark:text-red-400">{draftError}</p>}

            {/* Export & Primary Actions Footer */}
            <div className="flex flex-col gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mr-1">
                    Export{googleDocLink && googleConnected ? ' from Google Docs' : ' Letterhead'}:
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleExportDraft('txt')}
                    disabled={googleBusyAction !== null}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>{googleBusyAction === 'export-txt' ? 'Exporting...' : 'TXT'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportDraft('docx')}
                    disabled={googleBusyAction !== null}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>
                      {googleBusyAction === 'export-docx'
                        ? 'Exporting...'
                        : googleDocLink && googleConnected
                          ? 'Word (.docx)'
                          : 'Word (.doc)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportDraft('pdf')}
                    disabled={googleBusyAction !== null}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{googleBusyAction === 'export-pdf' ? 'Exporting...' : 'PDF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintLetterhead}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                </div>

                {draftModalOpp.workflowStatus !== 'submitted-portal' && (
                  <button
                    type="button"
                    onClick={() => handleOpenDraftStudio(draftModalOpp, true)}
                    disabled={draftGeneratingId === draftModalOpp.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {draftGeneratingId === draftModalOpp.id ? 'Regenerating...' : 'Regenerate AI Draft'}
                    </span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5">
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
        onClose={closeDocModal}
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
                  accept={COMPLIANCE_FILE_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    const nextFile = e.target.files?.[0] || null;
                    e.target.value = '';
                    void handleSelectVaultFile(nextFile);
                  }}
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

          {ocrNotice && (
            <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg px-3 py-2">
              {ocrNotice}
            </p>
          )}

          {docError && (
            <p className="text-xs text-red-700 dark:text-red-400" role="alert">
              {docError}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={closeDocModal}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={docSaving}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
            >
              {docSaving ? 'Saving to Vault...' : ocrScanning ? 'Save Document Now' : 'Save Document'}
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
      <ConfirmDialog
        open={confirmUpdateGdocOpen}
        onClose={() => setConfirmUpdateGdocOpen(false)}
        title="Update Existing Google Doc?"
        message={
          googleDocLink
            ? `This will replace the contents of "${googleDocLink.name}" in Google Drive with your current draft and company letterhead. Any manual edits made directly in Google Docs will be overwritten.`
            : ''
        }
        confirmLabel="Update Google Doc"
        busy={googleBusyAction === 'update-doc'}
        onConfirm={() => void handleCreateOrUpdateGoogleDoc('update')}
      />

      <Modal
        open={Boolean(editDetailsOpp)}
        onClose={() => setEditDetailsOpp(null)}
        title={editDetailsOpp ? `Enquiry & Briefing — ${editDetailsOpp.referenceCode}` : ''}
        subtitle={editDetailsOpp?.title}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveEditDetails} className="space-y-4">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tender Enquiry Contact Person
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.tenderEnquiryNameMax}
                value={editDetailsForm.enquiryContactName}
                onChange={(e) =>
                  setEditDetailsForm({ ...editDetailsForm, enquiryContactName: e.target.value })
                }
                placeholder="e.g. Ms. N. Mokoena"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Enquiry Email
                </label>
                <input
                  type="email"
                  maxLength={VALIDATION_LIMITS.emailMax}
                  value={editDetailsForm.enquiryContactEmail}
                  onChange={(e) =>
                    setEditDetailsForm({ ...editDetailsForm, enquiryContactEmail: e.target.value })
                  }
                  placeholder="tenders@entity.gov.za"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Enquiry Phone
                </label>
                <input
                  type="tel"
                  maxLength={VALIDATION_LIMITS.phoneMax}
                  value={editDetailsForm.enquiryContactPhone}
                  onChange={(e) =>
                    setEditDetailsForm({ ...editDetailsForm, enquiryContactPhone: e.target.value })
                  }
                  placeholder="+27 11 555 0199"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Briefing Session Required?
                </label>
                <select
                  value={editDetailsForm.briefingSession ? 'yes' : 'no'}
                  onChange={(e) =>
                    setEditDetailsForm({
                      ...editDetailsForm,
                      briefingSession: e.target.value === 'yes',
                      briefingSessionDate:
                        e.target.value === 'yes' ? editDetailsForm.briefingSessionDate : '',
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  <option value="no">No</option>
                  <option value="yes">Yes</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Briefing Session Date {editDetailsForm.briefingSession ? '*' : ''}
                </label>
                <input
                  type="date"
                  disabled={!editDetailsForm.briefingSession}
                  required={editDetailsForm.briefingSession}
                  value={editDetailsForm.briefingSessionDate}
                  onChange={(e) =>
                    setEditDetailsForm({ ...editDetailsForm, briefingSessionDate: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
              </div>
            </div>
          </div>

          {editDetailsError && (
            <p className="text-xs text-red-700 dark:text-red-400">{editDetailsError}</p>
          )}

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditDetailsOpp(null)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={editDetailsSaving}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
            >
              {editDetailsSaving ? 'Saving...' : 'Save Details'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
