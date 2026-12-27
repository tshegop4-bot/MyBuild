import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  Edit2,
  FileCheck2,
  FileText,
  FileUp,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
} from 'lucide-react';
import {
  BusinessPlan,
  Company,
  CompanyDirector,
  MANDATORY_COMPLIANCE_DOCS,
  MandatoryComplianceRequirement,
  matchMandatoryDoc,
  TenderComplianceProfile,
  TenderCsdStatus,
  TenderDocStatus,
  TenderDocType,
  TenderVaultDocument,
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
  deleteComplianceFileBlob,
  getComplianceFileBlob,
  storeComplianceFileBlob,
} from '../../services/fileVault';
import { verifyComplianceDocumentOcr } from '../../services/tenderApi';
import {
  BusinessPlanImportModal,
  getBusinessPlanVaultKey,
  LinkedBusinessPlanMeta,
  readLinkedBusinessPlanMeta,
  writeLinkedBusinessPlanMeta,
} from '../company/BusinessPlanImportModal';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { StatusText } from '../ui/StatusText';

interface CompanyProfileViewProps {
  company: Company;
  userProfile: UserProfile;
  tenderProfiles: TenderComplianceProfile[];
  tenderDocs: TenderVaultDocument[];
  companyDirectors: CompanyDirector[];
  businessPlans: BusinessPlan[];
  onUpdateCompany: (input: {
    name: string;
    licenseNumber: string;
    region: string;
    annualRevenueTarget: number;
  }) => Promise<void>;
  onSaveProfile: (
    data: Partial<Omit<TenderComplianceProfile, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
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
  onSaveDirector: (
    data: Omit<CompanyDirector, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<string>;
  onDeleteDirector: (directorId: string) => Promise<void>;
  onSaveBusinessPlan: (
    data: Omit<BusinessPlan, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<string>;
  onOpenBusinessPlanBuilder?: () => void;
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

const ALL_DOC_TYPES: TenderDocType[] = [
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
  return Math.ceil((target.getTime() - Date.now()) / 86_400_000);
}

function computeDocStatusFromExpiry(expiryStr: string): TenderDocStatus {
  const days = getDaysUntil(expiryStr);
  if (days === null) return 'verified';
  if (days < 0) return 'expired';
  if (days <= 30) return 'expiring';
  return 'verified';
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

export function CompanyProfileView({
  company,
  userProfile,
  tenderProfiles,
  tenderDocs,
  companyDirectors,
  businessPlans,
  onUpdateCompany,
  onSaveProfile,
  onSaveVaultDoc,
  onUpdateVaultDoc,
  onDeleteVaultDoc,
  onSaveDirector,
  onDeleteDirector,
  onSaveBusinessPlan,
  onOpenBusinessPlanBuilder,
  externalCreateOpen,
  onCloseExternalCreate,
}: CompanyProfileViewProps) {
  const [activeTab, setActiveTab] = useState<'documents' | 'profile' | 'directors'>('documents');
  const existingProfile = tenderProfiles[0] || null;
  const [bpModalOpen, setBpModalOpen] = useState(false);
  const [linkedBpMeta, setLinkedBpMeta] = useState<LinkedBusinessPlanMeta | null>(() =>
    readLinkedBusinessPlanMeta(company.id),
  );
  const [bpSuccessMsg, setBpSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setLinkedBpMeta(readLinkedBusinessPlanMeta(company.id));
    setBpSuccessMsg(null);
  }, [company.id]);

  // Combined Company + Statutory Registration Form
  const [profileForm, setProfileForm] = useState({
    companyName: company.name,
    licenseNumber: company.licenseNumber,
    region: company.region,
    annualRevenueTarget: company.annualRevenueTarget,
    cipcRegistrationNumber: existingProfile?.cipcRegistrationNumber || '',
    sarsTaxNumber: existingProfile?.sarsTaxNumber || '',
    taxClearancePin: existingProfile?.taxClearancePin || '',
    taxClearanceExpiry: existingProfile?.taxClearanceExpiry || isoOffset(180),
    csdNumber: existingProfile?.csdNumber || '',
    csdStatus: (existingProfile?.csdStatus || 'Compliant') as TenderCsdStatus,
    cidbCrsNumber: existingProfile?.cidbCrsNumber || '',
    cidbGrade: existingProfile?.cidbGrade || '7GB / 6CE',
    coidaNumber: existingProfile?.coidaNumber || '',
    uifReferenceNumber: existingProfile?.uifReferenceNumber || '',
    bbbeeLevel: existingProfile?.bbbeeLevel || 2,
    physicalAddress: existingProfile?.physicalAddress || '',
    contactPhone: existingProfile?.contactPhone || '',
    primaryProvince: existingProfile?.primaryProvince || 'Gauteng',
    alertEmail: existingProfile?.alertEmail || userProfile.email || '',
    coreCapabilities:
      existingProfile?.coreCapabilities ||
      'Commercial buildings, civil infrastructure, structural concrete, industrial warehousing, MEP installations.',
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    setProfileForm({
      companyName: company.name,
      licenseNumber: company.licenseNumber,
      region: company.region,
      annualRevenueTarget: company.annualRevenueTarget,
      cipcRegistrationNumber: existingProfile?.cipcRegistrationNumber || '',
      sarsTaxNumber: existingProfile?.sarsTaxNumber || '',
      taxClearancePin: existingProfile?.taxClearancePin || '',
      taxClearanceExpiry: existingProfile?.taxClearanceExpiry || isoOffset(180),
      csdNumber: existingProfile?.csdNumber || '',
      csdStatus: existingProfile?.csdStatus || 'Compliant',
      cidbCrsNumber: existingProfile?.cidbCrsNumber || '',
      cidbGrade: existingProfile?.cidbGrade || '7GB / 6CE',
      coidaNumber: existingProfile?.coidaNumber || '',
      uifReferenceNumber: existingProfile?.uifReferenceNumber || '',
      bbbeeLevel: existingProfile?.bbbeeLevel || 2,
      physicalAddress: existingProfile?.physicalAddress || '',
      contactPhone: existingProfile?.contactPhone || '',
      primaryProvince: existingProfile?.primaryProvince || 'Gauteng',
      alertEmail: existingProfile?.alertEmail || userProfile.email || '',
      coreCapabilities:
        existingProfile?.coreCapabilities ||
        'Commercial buildings, civil infrastructure, structural concrete, industrial warehousing, MEP installations.',
    });
  }, [company, existingProfile, userProfile.email]);

  // Document Upload & OCR Modal
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [ocrScanning, setOcrScanning] = useState(false);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [docSaving, setDocSaving] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] = useState<TenderVaultDocument | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const ocrAbortRef = useRef<AbortController | null>(null);

  const [docForm, setDocForm] = useState({
    docType: 'CSD Summary Report' as TenderDocType,
    registrationOrPin: '',
    issuer: 'National Treasury',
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

  useEffect(() => {
    if (externalCreateOpen) {
      cancelOcrScan();
      setSelectedFile(null);
      setDocError(null);
      setOcrNotice(null);
      setDocForm({
        docType: 'CSD Summary Report',
        registrationOrPin: '',
        issuer: 'National Treasury',
        expirationDate: isoOffset(365),
        status: 'verified',
        ocrNotes: '',
      });
      setDocModalOpen(true);
    }
  }, [externalCreateOpen]);

  const closeDocModal = () => {
    cancelOcrScan();
    setDocModalOpen(false);
    setSelectedFile(null);
    setDocError(null);
    setOcrNotice(null);
    onCloseExternalCreate?.();
  };

  // Director Details CRUD Modal
  const [directorModalOpen, setDirectorModalOpen] = useState(false);
  const [editingDirector, setEditingDirector] = useState<CompanyDirector | null>(null);
  const [deleteDirectorTarget, setDeleteDirectorTarget] = useState<CompanyDirector | null>(null);
  const [directorSaving, setDirectorSaving] = useState(false);
  const [directorError, setDirectorError] = useState<string | null>(null);
  const [directorForm, setDirectorForm] = useState({
    fullName: '',
    idNumber: '',
    roleTitle: 'Managing Director',
    shareholdingPct: 100,
    email: '',
    phone: '',
    idVerified: false,
  });

  // Compute Mandatory Compliance Readiness
  const mandatoryChecklist = useMemo(() => {
    return MANDATORY_COMPLIANCE_DOCS.map((req) => {
      const matched = matchMandatoryDoc(req, tenderDocs);
      const days = matched ? getDaysUntil(matched.expirationDate) : null;
      const isDocExpired = matched
        ? matched.status === 'expired' || (days !== null && days < 0)
        : false;
      const isDocExpiring = matched
        ? !isDocExpired && (matched.status === 'expiring' || (days !== null && days <= 30))
        : false;
      const missingDirectorData = Boolean(req.requiresDirectorRecord && companyDirectors.length === 0);
      const satisfied = Boolean(matched) && !isDocExpired && !missingDirectorData;
      return {
        req,
        doc: matched,
        days,
        isDocExpired,
        isDocExpiring,
        missingDirectorData,
        satisfied,
      };
    });
  }, [tenderDocs, companyDirectors]);

  const uploadedMandatoryCount = mandatoryChecklist.filter((c) => Boolean(c.doc)).length;
  const compliantMandatoryCount = mandatoryChecklist.filter((c) => c.satisfied).length;
  const totalShareholding = companyDirectors.reduce((acc, d) => acc + (Number(d.shareholdingPct) || 0), 0);

  const additionalDocs = useMemo(() => {
    const mandatoryDocIds = new Set(
      mandatoryChecklist.map((c) => c.doc?.id).filter((id): id is string => Boolean(id)),
    );
    return tenderDocs.filter((d) => !mandatoryDocIds.has(d.id));
  }, [tenderDocs, mandatoryChecklist]);

  const openUploadForRequirement = (req?: MandatoryComplianceRequirement) => {
    cancelOcrScan();
    setSelectedFile(null);
    setDocError(null);
    setOcrNotice(null);
    setDocForm({
      docType: req?.uploadDocType || 'CSD Summary Report',
      registrationOrPin: '',
      issuer: req?.issuer || '',
      expirationDate: isoOffset(365),
      status: 'verified',
      ocrNotes: '',
    });
    setDocModalOpen(true);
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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setProfileSavedMsg(null);
    setProfileError(null);
    try {
      await onUpdateCompany({
        name: profileForm.companyName.trim() || company.name,
        licenseNumber: profileForm.licenseNumber.trim(),
        region: profileForm.region.trim(),
        annualRevenueTarget: Number(profileForm.annualRevenueTarget) || 0,
      });
      await onSaveProfile(
        {
          csdNumber: profileForm.csdNumber,
          csdStatus: profileForm.csdStatus,
          bbbeeLevel: Number(profileForm.bbbeeLevel) || 4,
          cidbGrade: profileForm.cidbGrade,
          cidbCrsNumber: profileForm.cidbCrsNumber,
          cipcRegistrationNumber: profileForm.cipcRegistrationNumber,
          sarsTaxNumber: profileForm.sarsTaxNumber,
          taxClearancePin: profileForm.taxClearancePin,
          taxClearanceExpiry: profileForm.taxClearanceExpiry,
          uifReferenceNumber: profileForm.uifReferenceNumber,
          coidaNumber: profileForm.coidaNumber,
          physicalAddress: profileForm.physicalAddress,
          contactPhone: profileForm.contactPhone,
          primaryProvince: profileForm.primaryProvince,
          coreCapabilities: profileForm.coreCapabilities,
          alertEmail: profileForm.alertEmail,
        },
        existingProfile?.id,
      );
      setProfileSavedMsg('Company statutory profile and registration numbers saved.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save company profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const openCreateDirector = () => {
    setEditingDirector(null);
    setDirectorForm({
      fullName: '',
      idNumber: '',
      roleTitle: 'Director',
      shareholdingPct: companyDirectors.length === 0 ? 100 : 0,
      email: '',
      phone: '',
      idVerified: false,
    });
    setDirectorError(null);
    setDirectorModalOpen(true);
  };

  const openEditDirector = (d: CompanyDirector) => {
    setEditingDirector(d);
    setDirectorForm({
      fullName: d.fullName,
      idNumber: d.idNumber,
      roleTitle: d.roleTitle,
      shareholdingPct: d.shareholdingPct,
      email: d.email,
      phone: d.phone,
      idVerified: d.idVerified,
    });
    setDirectorError(null);
    setDirectorModalOpen(true);
  };

  const handleSaveDirectorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (directorForm.fullName.trim().length < 2) {
      setDirectorError('Director full name must be at least 2 characters.');
      return;
    }
    if (directorForm.idNumber.trim().length < 6) {
      setDirectorError('Enter a valid South African ID or Passport number.');
      return;
    }
    setDirectorSaving(true);
    setDirectorError(null);
    try {
      await onSaveDirector(
        {
          fullName: directorForm.fullName.trim(),
          idNumber: directorForm.idNumber.trim(),
          roleTitle: directorForm.roleTitle.trim() || 'Director',
          shareholdingPct: Number(directorForm.shareholdingPct) || 0,
          email: directorForm.email.trim(),
          phone: directorForm.phone.trim(),
          idVerified: directorForm.idVerified,
        },
        editingDirector?.id,
      );
      setDirectorModalOpen(false);
      setEditingDirector(null);
    } catch (err) {
      setDirectorError(err instanceof Error ? err.message : 'Unable to save director details.');
    } finally {
      setDirectorSaving(false);
    }
  };

  const missingLabels = mandatoryChecklist
    .filter((item) => !item.doc)
    .map((item) => item.req.shortLabel);

  return (
    <div className="space-y-6">
      {/* Compliance Readiness KPI Strip */}
      <section aria-label="Company compliance summary" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Mandatory Documents
          </p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {uploadedMandatoryCount} / {MANDATORY_COMPLIANCE_DOCS.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {compliantMandatoryCount} compliant &amp; active
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            CIPC &amp; Directors
          </p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {companyDirectors.length} {companyDirectors.length === 1 ? 'Director' : 'Directors'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
            {profileForm.cipcRegistrationNumber || 'CIPC # pending'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            CSD &amp; CIDB Status
          </p>
          <p className="font-mono text-xl font-semibold text-slate-900 dark:text-white truncate">
            {profileForm.cidbGrade || 'Unassigned'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
            {profileForm.csdNumber || 'CSD MAAA pending'} · {profileForm.csdStatus}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            SARS &amp; UIF Compliance
          </p>
          <p className="font-mono text-xl font-semibold text-slate-900 dark:text-white truncate">
            {profileForm.taxClearancePin ? `PIN ${profileForm.taxClearancePin}` : 'PIN Pending'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
            UIF: {profileForm.uifReferenceNumber || 'Not captured'}
          </p>
        </div>
      </section>

      {/* Missing Mandatory Document Alert */}
      {(missingLabels.length > 0 || companyDirectors.length === 0) && (
        <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3 text-xs text-amber-950 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 mt-0.5 shrink-0" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                Mandatory statutory onboarding incomplete
              </p>
              <p>
                {missingLabels.length > 0
                  ? `Missing mandatory uploads: ${missingLabels.join(', ')}. `
                  : ''}
                {companyDirectors.length === 0
                  ? 'Add at least one director record under Director Details.'
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {companyDirectors.length === 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('directors');
                  openCreateDirector();
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 dark:hover:bg-amber-900/30 whitespace-nowrap shrink-0"
              >
                Add Director
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const firstMissing = mandatoryChecklist.find((c) => !c.doc)?.req;
                setActiveTab('documents');
                openUploadForRequirement(firstMissing);
              }}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-amber-900 dark:bg-amber-600 text-white hover:bg-amber-800 whitespace-nowrap shrink-0"
            >
              Upload Missing Document
            </button>
          </div>
        </div>
      )}

      {globalError && (
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-xl px-4 py-3 text-xs text-red-800 dark:text-red-300 flex items-center justify-between gap-4">
          <span>{globalError}</span>
          <button
            type="button"
            onClick={() => setGlobalError(null)}
            className="font-medium underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {bpSuccessMsg && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 rounded-xl px-4 py-3 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{bpSuccessMsg}</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {onOpenBusinessPlanBuilder && (
              <button
                type="button"
                onClick={onOpenBusinessPlanBuilder}
                className="font-semibold underline whitespace-nowrap"
              >
                Open Business Plan Builder
              </button>
            )}
            <button
              type="button"
              onClick={() => setBpSuccessMsg(null)}
              className="font-medium hover:underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full">
          {[
            {
              id: 'documents',
              label: `Mandatory Documents (${uploadedMandatoryCount}/${MANDATORY_COMPLIANCE_DOCS.length})`,
              icon: ShieldCheck,
            },
            {
              id: 'profile',
              label: 'Statutory Profile',
              icon: Building2,
            },
            {
              id: 'directors',
              label: `Director Details (${companyDirectors.length})`,
              icon: Users,
            },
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
          <button
            type="button"
            onClick={() => setBpModalOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Import Business Plan</span>
          </button>

          {activeTab === 'documents' && (
            <button
              type="button"
              onClick={() => openUploadForRequirement()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white whitespace-nowrap shrink-0"
            >
              <FileUp className="w-4 h-4" />
              <span>Upload Compliance Document</span>
            </button>
          )}

          {activeTab === 'directors' && (
            <button
              type="button"
              onClick={openCreateDirector}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Director</span>
            </button>
          )}
        </div>
      </div>

      {/* =========================================================
          TAB 1: MANDATORY DOCUMENT CHECKLIST & VAULT
         ========================================================= */}
      {activeTab === 'documents' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Mandatory Company &amp; Tender Compliance Checklist
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  All {MANDATORY_COMPLIANCE_DOCS.length} statutory South African documents are required for bid qualification and contractor onboarding. Gemini AI OCR verifies PINs, registration numbers, and expiry dates automatically.
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                {compliantMandatoryCount}/{MANDATORY_COMPLIANCE_DOCS.length} Verified
              </span>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {mandatoryChecklist.map(({ req, doc, days, isDocExpired, isDocExpiring, missingDirectorData }) => {
                let statusLabel = 'Missing · Required';
                let statusTone: 'nominal' | 'warning' | 'danger' | 'neutral' = 'danger';

                if (doc) {
                  if (isDocExpired) {
                    statusLabel = 'Expired · Renew';
                    statusTone = 'danger';
                  } else if (isDocExpiring || missingDirectorData) {
                    statusLabel = missingDirectorData ? 'Add Director Record' : 'Expiring / Review';
                    statusTone = 'warning';
                  } else {
                    statusLabel = 'Verified';
                    statusTone = 'nominal';
                  }
                }

                return (
                  <div
                    key={req.key}
                    className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          {req.label}
                        </span>
                        <span className="text-xs text-slate-400">·</span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {req.issuer}
                        </span>
                        <span className="text-xs text-slate-400">·</span>
                        <StatusText label={statusLabel} tone={statusTone} />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {req.description}
                      </p>
                      {doc ? (
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-600 dark:text-slate-300">
                          <span className="inline-flex items-center gap-1 font-medium text-slate-800 dark:text-slate-200">
                            <FileCheck2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>{doc.fileName}</span>
                          </span>
                          {doc.registrationOrPin && (
                            <span className="font-mono text-slate-700 dark:text-slate-300">
                              Ref: {doc.registrationOrPin}
                            </span>
                          )}
                          {doc.expirationDate && (
                            <span className="font-mono tabular-nums">
                              Exp: {doc.expirationDate}
                              {days !== null && days >= 0 && days <= 30 ? ` (${days}d left)` : ''}
                            </span>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-red-700 dark:text-red-400 pt-0.5">
                          Mandatory document not yet uploaded.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {req.requiresDirectorRecord && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('directors')}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                        >
                          Directors ({companyDirectors.length})
                        </button>
                      )}

                      {doc && doc.status !== 'verified' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await onUpdateVaultDoc(doc.id, {
                                status: 'verified',
                                expirationDate: doc.expirationDate,
                                registrationOrPin: doc.registrationOrPin,
                                ocrNotes: doc.ocrNotes,
                              });
                            } catch (err) {
                              setGlobalError(
                                err instanceof Error
                                  ? err.message
                                  : 'Unable to update document status.',
                              );
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 whitespace-nowrap shrink-0"
                        >
                          Mark Verified
                        </button>
                      )}

                      {doc && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDownloadVaultFile(doc)}
                            aria-label={`Download ${doc.fileName}`}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteDocTarget(doc)}
                            aria-label={`Delete ${doc.fileName}`}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => openUploadForRequirement(req)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
                          doc
                            ? 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            : 'bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white'
                        }`}
                      >
                        <FileUp className="w-3.5 h-3.5" />
                        <span>{doc ? 'Replace' : 'Upload'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Supporting / Additional Vault Documents (e.g., extra versions or legacy uploads) */}
          {additionalDocs.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Additional Uploaded Documents ({additionalDocs.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-6">Document Type</th>
                      <th className="py-3 px-4">Reference / PIN</th>
                      <th className="py-3 px-4">Issuer</th>
                      <th className="py-3 px-4">Expiry</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                    {additionalDocs.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-6">
                          <div className="font-medium text-slate-900 dark:text-white">{d.docType}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">{d.fileName}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {d.registrationOrPin || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                          {d.issuer}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                          {d.expirationDate || 'N/A'}
                        </td>
                        <td className="py-3 px-4">
                          <StatusText
                            label={d.status === 'verified' ? 'Verified' : d.status === 'expiring' ? 'Expiring' : 'Expired'}
                            tone={d.status === 'verified' ? 'nominal' : d.status === 'expiring' ? 'warning' : 'danger'}
                          />
                        </td>
                        <td className="py-3 px-6 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDownloadVaultFile(d)}
                              aria-label={`Download ${d.fileName}`}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteDocTarget(d)}
                              aria-label={`Delete ${d.fileName}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =========================================================
          TAB 2: COMPANY STATUTORY PROFILE
         ========================================================= */}
      {activeTab === 'profile' && (
        <div className="space-y-5 max-w-5xl">
          {/* Linked Business Plan Integration Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400 shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Business Plan Profile Integration
                </h2>
                {linkedBpMeta ? (
                  <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
                    Linked file: <strong className="font-medium text-slate-900 dark:text-white">{linkedBpMeta.fileName}</strong>{' '}
                    ({Math.max(1, Math.round(linkedBpMeta.fileSizeBytes / 1024))} KB) · Uploaded{' '}
                    {linkedBpMeta.uploadedAt.slice(0, 10)}
                    {linkedBpMeta.syncedFieldsCount > 0
                      ? ` · ${linkedBpMeta.syncedFieldsCount} profile item${linkedBpMeta.syncedFieldsCount === 1 ? '' : 's'} synced`
                      : ''}
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Upload a PDF, image, TXT, MD, or CSV business plan to auto-fill statutory fields, directors, capabilities, and revenue targets—and sync directly into your Business Plan Builder.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {linkedBpMeta && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const blob = await getComplianceFileBlob(getBusinessPlanVaultKey(company.id));
                      if (!blob) {
                        setGlobalError(
                          `Local binary for "${linkedBpMeta.fileName}" is stored on the browser where it was uploaded.`,
                        );
                        return;
                      }
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = linkedBpMeta.fileName;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteComplianceFileBlob(getBusinessPlanVaultKey(company.id));
                      writeLinkedBusinessPlanMeta(company.id, null);
                      setLinkedBpMeta(null);
                    }}
                    aria-label="Remove linked business plan file"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
              {onOpenBusinessPlanBuilder && (linkedBpMeta?.planId || businessPlans.length > 0) && (
                <button
                  type="button"
                  onClick={onOpenBusinessPlanBuilder}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Open Builder
                </button>
              )}
              <button
                type="button"
                onClick={() => setBpModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white whitespace-nowrap"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>{linkedBpMeta ? 'Replace Plan' : 'Upload Business Plan'}</span>
              </button>
            </div>
          </div>

          <form
            onSubmit={handleSaveProfile}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6"
          >
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Registered Construction Company Profile &amp; Statutory Numbers
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Central South African entity registration details synchronized with Tender Intelligence, AI Qualification Matching, and SBD draft packages.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="sm:col-span-2 lg:col-span-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Registered Legal Name *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.companyNameMax}
                value={profileForm.companyName}
                onChange={(e) => setProfileForm({ ...profileForm, companyName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                CIPC Registration Number
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.licenseMax}
                value={profileForm.cipcRegistrationNumber}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, cipcRegistrationNumber: e.target.value })
                }
                placeholder="e.g. 2019/482910/07"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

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
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                CSD Tax &amp; Registration Status
              </label>
              <select
                value={profileForm.csdStatus}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, csdStatus: e.target.value as TenderCsdStatus })
                }
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="Compliant">Compliant</option>
                <option value="Pending">Pending Verification</option>
                <option value="Non-Compliant">Non-Compliant</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                CIDB CRS Number
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.tenderCsdMax}
                value={profileForm.cidbCrsNumber}
                onChange={(e) => setProfileForm({ ...profileForm, cidbCrsNumber: e.target.value })}
                placeholder="e.g. 10294852"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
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
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                SARS Income Tax / VAT Reference
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.tenderCsdMax}
                value={profileForm.sarsTaxNumber}
                onChange={(e) => setProfileForm({ ...profileForm, sarsTaxNumber: e.target.value })}
                placeholder="e.g. 9482019283 / 4120284910"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                SARS Tax Clearance PIN (TCS)
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.tenderCsdMax}
                value={profileForm.taxClearancePin}
                onChange={(e) => setProfileForm({ ...profileForm, taxClearancePin: e.target.value })}
                placeholder="e.g. 924810375A"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                SARS TCS Expiry Date
              </label>
              <input
                type="date"
                value={profileForm.taxClearanceExpiry}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, taxClearanceExpiry: e.target.value })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                COIDA Reference Number
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.licenseMax}
                value={profileForm.coidaNumber}
                onChange={(e) => setProfileForm({ ...profileForm, coidaNumber: e.target.value })}
                placeholder="e.g. 990001284712"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                UIF Employer Reference Number
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.licenseMax}
                value={profileForm.uifReferenceNumber}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, uifReferenceNumber: e.target.value })
                }
                placeholder="e.g. U84920192"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                B-BBEE Contributor Level (1–8)
              </label>
              <select
                value={profileForm.bbbeeLevel}
                onChange={(e) => setProfileForm({ ...profileForm, bbbeeLevel: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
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
                Primary Operating Province
              </label>
              <select
                value={profileForm.primaryProvince}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, primaryProvince: e.target.value })
                }
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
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
                Company Contact Phone
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.phoneMax}
                value={profileForm.contactPhone}
                onChange={(e) => setProfileForm({ ...profileForm, contactPhone: e.target.value })}
                placeholder="e.g. +27 11 482 9100"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Compliance &amp; Tender Alert Email
              </label>
              <input
                type="email"
                maxLength={VALIDATION_LIMITS.emailMax}
                value={profileForm.alertEmail}
                onChange={(e) => setProfileForm({ ...profileForm, alertEmail: e.target.value })}
                placeholder="tenders@company.co.za"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Registered Physical Business Address
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.addressMax}
                value={profileForm.physicalAddress}
                onChange={(e) => setProfileForm({ ...profileForm, physicalAddress: e.target.value })}
                placeholder="e.g. 42 Rivonia Road, Sandton, Johannesburg, 2196"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Core Construction Capabilities &amp; Past Performance
              </label>
              <textarea
                rows={3}
                maxLength={VALIDATION_LIMITS.tenderCapabilitiesMax}
                value={profileForm.coreCapabilities}
                onChange={(e) => setProfileForm({ ...profileForm, coreCapabilities: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          {profileError && (
            <p className="text-xs text-red-700 dark:text-red-400" role="alert">
              {profileError}
            </p>
          )}
          {profileSavedMsg && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{profileSavedMsg}</span>
            </p>
          )}

          <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={profileSaving}
              className="px-5 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {profileSaving ? 'Saving Profile...' : 'Save Company Profile'}
            </button>
          </div>
        </form>
        </div>
      )}

      {/* =========================================================
          TAB 3: DIRECTOR DETAILS REGISTRY
         ========================================================= */}
      {activeTab === 'directors' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Directors &amp; Beneficial Owners Registry
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Capture all active company directors matching your CIPC CoR 14.3 and SBD 4 Declaration of Interest.
                </p>
              </div>
              <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                Total Shareholding: {totalShareholding}%
              </span>
            </div>

            {companyDirectors.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  No director records captured yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add company directors with SA ID or passport numbers and upload certified ID copies in Mandatory Documents.
                </p>
                <button
                  type="button"
                  onClick={openCreateDirector}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                >
                  Add First Director
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-6">Full Name</th>
                      <th className="py-3 px-4">ID / Passport #</th>
                      <th className="py-3 px-4">Designation</th>
                      <th className="py-3 px-4">Shareholding</th>
                      <th className="py-3 px-4">Contact</th>
                      <th className="py-3 px-4">ID Verification</th>
                      <th className="py-3 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                    {companyDirectors.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3.5 px-6 font-medium text-slate-900 dark:text-white">
                          {d.fullName}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {d.idNumber || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                          {d.roleTitle}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                          {d.shareholdingPct}%
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                          <div>{d.email || '—'}</div>
                          {d.phone && <div className="font-mono text-slate-500">{d.phone}</div>}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusText
                            label={d.idVerified ? 'Certified ID Verified' : 'Pending ID Check'}
                            tone={d.idVerified ? 'nominal' : 'warning'}
                          />
                        </td>
                        <td className="py-3.5 px-6 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditDirector(d)}
                              aria-label={`Edit ${d.fullName}`}
                              className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteDirectorTarget(d)}
                              aria-label={`Delete ${d.fullName}`}
                              className="p-1.5 rounded text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================
          MODAL: UPLOAD & AI OCR VERIFY MANDATORY DOCUMENT
         ========================================================= */}
      <Modal
        open={docModalOpen}
        onClose={closeDocModal}
        title="Upload & Verify Mandatory Compliance Document"
        subtitle="Gemini OCR extracts registration numbers, PINs, issuing authorities, and expiry dates automatically."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleUploadVaultDoc} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Document Category *
            </label>
            <select
              value={docForm.docType}
              onChange={(e) => {
                const nextType = e.target.value as TenderDocType;
                const matchedReq = MANDATORY_COMPLIANCE_DOCS.find((m) => m.uploadDocType === nextType);
                setDocForm({
                  ...docForm,
                  docType: nextType,
                  issuer: matchedReq?.issuer || docForm.issuer,
                });
              }}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {ALL_DOC_TYPES.map((dt) => (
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
                : 'Drop PDF, PNG, JPG, or WEBP compliance document here'}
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
                Registration / PIN / Reference #
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.licenseMax}
                value={docForm.registrationOrPin}
                onChange={(e) => setDocForm({ ...docForm, registrationOrPin: e.target.value })}
                placeholder="Auto-extracted or enter manually"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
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
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg tabular-nums"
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
                placeholder="e.g. SARS, CIDB, CIPC, UIF"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Compliance Status
              </label>
              <select
                value={docForm.status}
                onChange={(e) => setDocForm({ ...docForm, status: e.target.value as TenderDocStatus })}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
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
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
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
              {docSaving ? 'Saving...' : ocrScanning ? 'Save Document Now' : 'Save Document'}
            </button>
          </div>
        </form>
      </Modal>

      {/* =========================================================
          MODAL: ADD / EDIT DIRECTOR DETAILS
         ========================================================= */}
      <Modal
        open={directorModalOpen}
        onClose={() => setDirectorModalOpen(false)}
        title={editingDirector ? 'Update Director Details' : 'Add Company Director'}
        subtitle="Capture director identification and shareholding details for CIPC & SBD 4 compliance"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveDirectorSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Full Legal Name *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.displayNameMax}
                value={directorForm.fullName}
                onChange={(e) => setDirectorForm({ ...directorForm, fullName: e.target.value })}
                placeholder="e.g. Thabo Mokoena"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                SA ID / Passport Number *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.directorIdMax}
                value={directorForm.idNumber}
                onChange={(e) => setDirectorForm({ ...directorForm, idNumber: e.target.value })}
                placeholder="13-digit SA ID or Passport"
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Designation / Role
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.directorRoleMax}
                value={directorForm.roleTitle}
                onChange={(e) => setDirectorForm({ ...directorForm, roleTitle: e.target.value })}
                placeholder="Managing Director"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Shareholding (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={directorForm.shareholdingPct}
                onChange={(e) =>
                  setDirectorForm({ ...directorForm, shareholdingPct: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Contact Phone
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.phoneMax}
                value={directorForm.phone}
                onChange={(e) => setDirectorForm({ ...directorForm, phone: e.target.value })}
                placeholder="+27 82 555 0140"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Director Email
              </label>
              <input
                type="email"
                maxLength={VALIDATION_LIMITS.emailMax}
                value={directorForm.email}
                onChange={(e) => setDirectorForm({ ...directorForm, email: e.target.value })}
                placeholder="director@company.co.za"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={directorForm.idVerified}
                  onChange={(e) => setDirectorForm({ ...directorForm, idVerified: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                <span>Certified ID copy uploaded and verified against CIPC CoR 14.3</span>
              </label>
            </div>
          </div>

          {directorError && (
            <p className="text-xs text-red-700 dark:text-red-400" role="alert">
              {directorError}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setDirectorModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={directorSaving}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
            >
              {directorSaving ? 'Saving...' : editingDirector ? 'Update Director' : 'Save Director'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Delete Document */}
      <ConfirmDialog
        open={Boolean(deleteDocTarget)}
        onClose={() => setDeleteDocTarget(null)}
        title="Delete Compliance Document"
        message={
          deleteDocTarget
            ? `Remove "${deleteDocTarget.fileName}" (${deleteDocTarget.docType}) from your company compliance vault?`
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

      {/* Confirm Delete Director */}
      <ConfirmDialog
        open={Boolean(deleteDirectorTarget)}
        onClose={() => setDeleteDirectorTarget(null)}
        title="Remove Director Record"
        message={`Remove "${deleteDirectorTarget?.fullName ?? ''}" from the company director registry?`}
        confirmLabel="Remove"
        destructive
        busy={actionBusy}
        onConfirm={async () => {
          if (!deleteDirectorTarget) return;
          setActionBusy(true);
          try {
            await onDeleteDirector(deleteDirectorTarget.id);
            setDeleteDirectorTarget(null);
          } catch (err) {
            setGlobalError(
              err instanceof Error ? err.message : 'Unable to remove director record.',
            );
            setDeleteDirectorTarget(null);
          } finally {
            setActionBusy(false);
          }
        }}
      />
      <BusinessPlanImportModal
        open={bpModalOpen}
        onClose={() => setBpModalOpen(false)}
        company={company}
        existingProfile={existingProfile}
        companyDirectors={companyDirectors}
        businessPlans={businessPlans}
        onUpdateCompany={onUpdateCompany}
        onSaveProfile={onSaveProfile}
        onSaveDirector={onSaveDirector}
        onSaveBusinessPlan={onSaveBusinessPlan}
        onImported={(meta, summary) => {
          setLinkedBpMeta(meta);
          setBpSuccessMsg(summary);
          setActiveTab('profile');
        }}
      />
    </div>
  );
}
