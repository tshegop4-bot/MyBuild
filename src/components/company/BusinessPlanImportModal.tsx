import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Loader2,
  Sparkles,
  UploadCloud,
  Users,
} from 'lucide-react';
import {
  BusinessPlan,
  BusinessPlanExtractedProfile,
  Company,
  CompanyDirector,
  formatCurrency,
  TenderComplianceProfile,
  TenderCsdStatus,
} from '../../types/crm';
import {
  BUSINESS_PLAN_FILE_ACCEPT,
  formatUserFacingError,
  isSupportedBusinessPlanMime,
  MAX_BUSINESS_PLAN_BYTES,
  resolveBusinessPlanMimeType,
} from '../../lib/documentUtils';
import { analyzeBusinessPlanDocument } from '../../services/companyApi';
import { storeComplianceFileBlob } from '../../services/fileVault';
import { Modal } from '../ui/Modal';

export interface LinkedBusinessPlanMeta {
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  uploadedAt: string;
  syncedFieldsCount: number;
  planId?: string;
  planTitle?: string;
}

export function getBusinessPlanVaultKey(companyId: string): string {
  return `bplan_file_${companyId}`;
}

export function getBusinessPlanMetaStorageKey(companyId: string): string {
  return `buildnbloom_bplan_meta_${companyId}`;
}

export function readLinkedBusinessPlanMeta(companyId: string): LinkedBusinessPlanMeta | null {
  try {
    const raw = localStorage.getItem(getBusinessPlanMetaStorageKey(companyId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LinkedBusinessPlanMeta>;
    if (!parsed.fileName || typeof parsed.fileName !== 'string') return null;
    return {
      fileName: parsed.fileName,
      fileSizeBytes: Number(parsed.fileSizeBytes) || 0,
      mimeType: typeof parsed.mimeType === 'string' ? parsed.mimeType : 'application/pdf',
      uploadedAt: typeof parsed.uploadedAt === 'string' ? parsed.uploadedAt : new Date().toISOString(),
      syncedFieldsCount: Number(parsed.syncedFieldsCount) || 0,
      planId: typeof parsed.planId === 'string' ? parsed.planId : undefined,
      planTitle: typeof parsed.planTitle === 'string' ? parsed.planTitle : undefined,
    };
  } catch {
    return null;
  }
}

export function writeLinkedBusinessPlanMeta(companyId: string, meta: LinkedBusinessPlanMeta | null): void {
  try {
    const key = getBusinessPlanMetaStorageKey(companyId);
    if (!meta) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(meta));
    }
  } catch {
    // Non-fatal if storage is restricted
  }
}

interface BusinessPlanImportModalProps {
  open: boolean;
  onClose: () => void;
  company: Company;
  existingProfile: TenderComplianceProfile | null;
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
  onSaveDirector: (
    data: Omit<CompanyDirector, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<string>;
  onSaveBusinessPlan: (
    data: Omit<BusinessPlan, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<string>;
  onImported: (meta: LinkedBusinessPlanMeta, summary: string) => void;
}

type FieldKey =
  | 'company.name'
  | 'company.licenseNumber'
  | 'company.region'
  | 'company.annualRevenueTarget'
  | 'statutory.cipcRegistrationNumber'
  | 'statutory.csdNumber'
  | 'statutory.csdStatus'
  | 'statutory.cidbCrsNumber'
  | 'statutory.cidbGrade'
  | 'statutory.sarsTaxNumber'
  | 'statutory.taxClearancePin'
  | 'statutory.taxClearanceExpiry'
  | 'statutory.coidaNumber'
  | 'statutory.uifReferenceNumber'
  | 'statutory.bbbeeLevel'
  | 'statutory.primaryProvince'
  | 'statutory.contactPhone'
  | 'statutory.alertEmail'
  | 'statutory.physicalAddress'
  | 'statutory.coreCapabilities';

interface FieldDescriptor {
  key: FieldKey;
  label: string;
  currentValue: string;
  extractedValue: string;
  hasValue: boolean;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read the selected business plan file.'));
    reader.readAsDataURL(file);
  });
}

function fileToText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read text from the uploaded file.'));
    reader.readAsText(file, 'utf-8');
  });
}

export function BusinessPlanImportModal({
  open,
  onClose,
  company,
  existingProfile,
  companyDirectors,
  businessPlans,
  onUpdateCompany,
  onSaveProfile,
  onSaveDirector,
  onSaveBusinessPlan,
  onImported,
}: BusinessPlanImportModalProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<BusinessPlanExtractedProfile | null>(null);
  const [selectedFields, setSelectedFields] = useState<Record<string, boolean>>({});
  const [selectedDirectors, setSelectedDirectors] = useState<Record<number, boolean>>({});
  const [syncToBuilder, setSyncToBuilder] = useState(true);
  const [targetPlanId, setTargetPlanId] = useState<string>('new');
  const abortRef = useRef<AbortController | null>(null);

  const cancelAnalysis = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setAnalyzing(false);
  };

  useEffect(() => {
    if (!open) {
      cancelAnalysis();
      return;
    }
    setSelectedFile(null);
    setError(null);
    setNotice(null);
    setExtraction(null);
    setSelectedFields({});
    setSelectedDirectors({});
    setSyncToBuilder(true);
    setTargetPlanId('new');
  }, [open]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const fieldDescriptors = useMemo<FieldDescriptor[]>(() => {
    if (!extraction) return [];
    const c = extraction.company;
    const s = extraction.statutory;
    const rows: FieldDescriptor[] = [
      {
        key: 'company.name',
        label: 'Registered Legal Name',
        currentValue: company.name || '',
        extractedValue: c.name || '',
        hasValue: Boolean(c.name),
      },
      {
        key: 'company.licenseNumber',
        label: 'Company License / Reg Reference',
        currentValue: company.licenseNumber || '',
        extractedValue: c.licenseNumber || '',
        hasValue: Boolean(c.licenseNumber),
      },
      {
        key: 'company.region',
        label: 'Operating Region',
        currentValue: company.region || '',
        extractedValue: c.region || '',
        hasValue: Boolean(c.region),
      },
      {
        key: 'company.annualRevenueTarget',
        label: 'Annual Revenue Target (ZAR)',
        currentValue: company.annualRevenueTarget > 0 ? formatCurrency(company.annualRevenueTarget, 'ZAR') : '',
        extractedValue: c.annualRevenueTarget > 0 ? formatCurrency(c.annualRevenueTarget, 'ZAR') : '',
        hasValue: c.annualRevenueTarget > 0,
      },
      {
        key: 'statutory.cipcRegistrationNumber',
        label: 'CIPC Registration Number',
        currentValue: existingProfile?.cipcRegistrationNumber || '',
        extractedValue: s.cipcRegistrationNumber || '',
        hasValue: Boolean(s.cipcRegistrationNumber),
      },
      {
        key: 'statutory.csdNumber',
        label: 'CSD Supplier Number (MAAA)',
        currentValue: existingProfile?.csdNumber || '',
        extractedValue: s.csdNumber || '',
        hasValue: Boolean(s.csdNumber),
      },
      {
        key: 'statutory.csdStatus',
        label: 'CSD Status',
        currentValue: existingProfile?.csdStatus || '',
        extractedValue: s.csdStatus || '',
        hasValue: Boolean(s.csdNumber && s.csdStatus),
      },
      {
        key: 'statutory.cidbCrsNumber',
        label: 'CIDB CRS Number',
        currentValue: existingProfile?.cidbCrsNumber || '',
        extractedValue: s.cidbCrsNumber || '',
        hasValue: Boolean(s.cidbCrsNumber),
      },
      {
        key: 'statutory.cidbGrade',
        label: 'CIDB Grading Designation',
        currentValue: existingProfile?.cidbGrade || '',
        extractedValue: s.cidbGrade || '',
        hasValue: Boolean(s.cidbGrade),
      },
      {
        key: 'statutory.sarsTaxNumber',
        label: 'SARS Income Tax / VAT #',
        currentValue: existingProfile?.sarsTaxNumber || '',
        extractedValue: s.sarsTaxNumber || '',
        hasValue: Boolean(s.sarsTaxNumber),
      },
      {
        key: 'statutory.taxClearancePin',
        label: 'SARS TCS PIN',
        currentValue: existingProfile?.taxClearancePin || '',
        extractedValue: s.taxClearancePin || '',
        hasValue: Boolean(s.taxClearancePin),
      },
      {
        key: 'statutory.taxClearanceExpiry',
        label: 'SARS TCS Expiry',
        currentValue: existingProfile?.taxClearanceExpiry || '',
        extractedValue: s.taxClearanceExpiry || '',
        hasValue: Boolean(s.taxClearanceExpiry),
      },
      {
        key: 'statutory.coidaNumber',
        label: 'COIDA Reference Number',
        currentValue: existingProfile?.coidaNumber || '',
        extractedValue: s.coidaNumber || '',
        hasValue: Boolean(s.coidaNumber),
      },
      {
        key: 'statutory.uifReferenceNumber',
        label: 'UIF Employer Reference',
        currentValue: existingProfile?.uifReferenceNumber || '',
        extractedValue: s.uifReferenceNumber || '',
        hasValue: Boolean(s.uifReferenceNumber),
      },
      {
        key: 'statutory.bbbeeLevel',
        label: 'B-BBEE Contributor Level',
        currentValue: existingProfile?.bbbeeLevel ? `Level ${existingProfile.bbbeeLevel}` : '',
        extractedValue: s.bbbeeLevel >= 1 && s.bbbeeLevel <= 8 ? `Level ${s.bbbeeLevel}` : '',
        hasValue: s.bbbeeLevel >= 1 && s.bbbeeLevel <= 8,
      },
      {
        key: 'statutory.primaryProvince',
        label: 'Primary Operating Province',
        currentValue: existingProfile?.primaryProvince || '',
        extractedValue: s.primaryProvince || '',
        hasValue: Boolean(s.primaryProvince),
      },
      {
        key: 'statutory.contactPhone',
        label: 'Contact Phone',
        currentValue: existingProfile?.contactPhone || '',
        extractedValue: s.contactPhone || '',
        hasValue: Boolean(s.contactPhone),
      },
      {
        key: 'statutory.alertEmail',
        label: 'Compliance & Tender Email',
        currentValue: existingProfile?.alertEmail || '',
        extractedValue: s.alertEmail || '',
        hasValue: Boolean(s.alertEmail),
      },
      {
        key: 'statutory.physicalAddress',
        label: 'Physical Business Address',
        currentValue: existingProfile?.physicalAddress || '',
        extractedValue: s.physicalAddress || '',
        hasValue: Boolean(s.physicalAddress),
      },
      {
        key: 'statutory.coreCapabilities',
        label: 'Core Capabilities & Past Performance',
        currentValue: existingProfile?.coreCapabilities || '',
        extractedValue: s.coreCapabilities || '',
        hasValue: Boolean(s.coreCapabilities),
      },
    ];
    return rows.filter((r) => r.hasValue);
  }, [extraction, company, existingProfile]);

  const directorMatches = useMemo(() => {
    if (!extraction) return [];
    const existingIds = new Set(
      companyDirectors
        .map((d) => d.idNumber.trim().toLowerCase())
        .filter((v) => v.length >= 6),
    );
    const existingNames = new Set(
      companyDirectors.map((d) => d.fullName.trim().toLowerCase()),
    );
    return extraction.directors.map((d, index) => {
      const alreadyExists =
        (d.idNumber.trim().length >= 6 && existingIds.has(d.idNumber.trim().toLowerCase())) ||
        existingNames.has(d.fullName.trim().toLowerCase());
      return { director: d, index, alreadyExists };
    });
  }, [extraction, companyDirectors]);

  const runExtraction = async (file: File) => {
    cancelAnalysis();
    setError(null);
    setNotice(null);
    setExtraction(null);

    const resolvedMime = resolveBusinessPlanMimeType(file.name, file.type);
    if (!isSupportedBusinessPlanMime(resolvedMime)) {
      setError('Unsupported format. Please upload a PDF, PNG, JPG, WEBP, TXT, MD, or CSV business plan.');
      return;
    }
    if (file.size === 0) {
      setError('The selected file is empty (0 bytes). Choose a valid document.');
      return;
    }
    if (file.size > MAX_BUSINESS_PLAN_BYTES) {
      setNotice(
        'This file exceeds the 5.5MB AI extraction limit. You can still link and store it locally on your Company Profile.',
      );
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setAnalyzing(true);

    try {
      const isText =
        resolvedMime === 'text/plain' ||
        resolvedMime === 'text/markdown' ||
        resolvedMime === 'text/csv';

      const payload = isText
        ? {
            fileName: file.name,
            mimeType: resolvedMime,
            textContent: await fileToText(file),
            existingCompanyName: company.name,
          }
        : {
            fileName: file.name,
            mimeType: resolvedMime,
            base64Data: await fileToBase64(file),
            existingCompanyName: company.name,
          };

      if (controller.signal.aborted) return;

      const { extraction: parsed } = await analyzeBusinessPlanDocument(payload, controller.signal);
      if (controller.signal.aborted) return;

      setExtraction(parsed);

      // Default selection: check fields that are currently blank; leave populated fields unchecked to prevent unintended overwrites.
      const defaultFields: Record<string, boolean> = {};
      const checkField = (key: FieldKey, extractedPresent: boolean, currentEmpty: boolean) => {
        if (extractedPresent) {
          defaultFields[key] = currentEmpty;
        }
      };

      checkField('company.name', Boolean(parsed.company.name), !company.name.trim());
      checkField(
        'company.licenseNumber',
        Boolean(parsed.company.licenseNumber),
        !company.licenseNumber.trim(),
      );
      checkField('company.region', Boolean(parsed.company.region), !company.region.trim());
      checkField(
        'company.annualRevenueTarget',
        parsed.company.annualRevenueTarget > 0,
        !(company.annualRevenueTarget > 0),
      );
      checkField(
        'statutory.cipcRegistrationNumber',
        Boolean(parsed.statutory.cipcRegistrationNumber),
        !existingProfile?.cipcRegistrationNumber?.trim(),
      );
      checkField(
        'statutory.csdNumber',
        Boolean(parsed.statutory.csdNumber),
        !existingProfile?.csdNumber?.trim(),
      );
      checkField(
        'statutory.csdStatus',
        Boolean(parsed.statutory.csdNumber && parsed.statutory.csdStatus),
        !existingProfile?.csdNumber?.trim(),
      );
      checkField(
        'statutory.cidbCrsNumber',
        Boolean(parsed.statutory.cidbCrsNumber),
        !existingProfile?.cidbCrsNumber?.trim(),
      );
      checkField(
        'statutory.cidbGrade',
        Boolean(parsed.statutory.cidbGrade),
        !existingProfile?.cidbGrade?.trim(),
      );
      checkField(
        'statutory.sarsTaxNumber',
        Boolean(parsed.statutory.sarsTaxNumber),
        !existingProfile?.sarsTaxNumber?.trim(),
      );
      checkField(
        'statutory.taxClearancePin',
        Boolean(parsed.statutory.taxClearancePin),
        !existingProfile?.taxClearancePin?.trim(),
      );
      checkField(
        'statutory.taxClearanceExpiry',
        Boolean(parsed.statutory.taxClearanceExpiry),
        !existingProfile?.taxClearanceExpiry?.trim(),
      );
      checkField(
        'statutory.coidaNumber',
        Boolean(parsed.statutory.coidaNumber),
        !existingProfile?.coidaNumber?.trim(),
      );
      checkField(
        'statutory.uifReferenceNumber',
        Boolean(parsed.statutory.uifReferenceNumber),
        !existingProfile?.uifReferenceNumber?.trim(),
      );
      checkField(
        'statutory.bbbeeLevel',
        parsed.statutory.bbbeeLevel >= 1 && parsed.statutory.bbbeeLevel <= 8,
        !existingProfile?.bbbeeLevel,
      );
      checkField(
        'statutory.primaryProvince',
        Boolean(parsed.statutory.primaryProvince),
        !existingProfile?.primaryProvince?.trim(),
      );
      checkField(
        'statutory.contactPhone',
        Boolean(parsed.statutory.contactPhone),
        !existingProfile?.contactPhone?.trim(),
      );
      checkField(
        'statutory.alertEmail',
        Boolean(parsed.statutory.alertEmail),
        !existingProfile?.alertEmail?.trim(),
      );
      checkField(
        'statutory.physicalAddress',
        Boolean(parsed.statutory.physicalAddress),
        !existingProfile?.physicalAddress?.trim(),
      );
      checkField(
        'statutory.coreCapabilities',
        Boolean(parsed.statutory.coreCapabilities),
        !existingProfile?.coreCapabilities?.trim(),
      );
      setSelectedFields(defaultFields);

      const existingIds = new Set(
        companyDirectors
          .map((d) => d.idNumber.trim().toLowerCase())
          .filter((v) => v.length >= 6),
      );
      const existingNames = new Set(
        companyDirectors.map((d) => d.fullName.trim().toLowerCase()),
      );
      const defaultDirs: Record<number, boolean> = {};
      parsed.directors.forEach((d, idx) => {
        const exists =
          (d.idNumber.trim().length >= 6 && existingIds.has(d.idNumber.trim().toLowerCase())) ||
          existingNames.has(d.fullName.trim().toLowerCase());
        defaultDirs[idx] = !exists;
      });
      setSelectedDirectors(defaultDirs);

      if (parsed.detectedFieldsCount === 0) {
        setNotice(
          'No structured statutory fields were detected, but you can still sync the narrative plan into the Business Plan Builder and link the file to your profile.',
        );
      } else {
        setNotice(
          `Extracted ${parsed.detectedFieldsCount} profile item${parsed.detectedFieldsCount === 1 ? '' : 's'}. Review what to apply below—existing values stay protected unless checked.`,
        );
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg = formatUserFacingError(err, 'Unable to extract business plan details right now.');
      setNotice(
        `AI extraction unavailable (${msg}). You can still attach and save this business plan file locally to your Company Profile.`,
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setAnalyzing(false);
      }
    }
  };

  const handleFileChosen = (file: File | null) => {
    setError(null);
    setNotice(null);
    setExtraction(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const resolvedMime = resolveBusinessPlanMimeType(file.name, file.type);
    if (!isSupportedBusinessPlanMime(resolvedMime)) {
      setSelectedFile(null);
      setError('Unsupported format. Upload a PDF, PNG, JPG, WEBP, TXT, MD, or CSV file.');
      return;
    }
    setSelectedFile(file);
    void runExtraction(file);
  };

  const selectedFieldCount = Object.values(selectedFields).filter(Boolean).length;
  const selectedDirectorCount = Object.values(selectedDirectors).filter(Boolean).length;

  const handleApplyIntegration = async () => {
    if (!selectedFile) {
      setError('Choose a business plan document first.');
      return;
    }
    cancelAnalysis();
    setSaving(true);
    setError(null);

    try {
      const resolvedMime = resolveBusinessPlanMimeType(selectedFile.name, selectedFile.type);
      await storeComplianceFileBlob(getBusinessPlanVaultKey(company.id), selectedFile);

      let syncedFieldsCount = 0;
      let savedPlanId: string | undefined;
      let savedPlanTitle: string | undefined;

      if (extraction) {
        const shouldUpdateCompany =
          selectedFields['company.name'] ||
          selectedFields['company.licenseNumber'] ||
          selectedFields['company.region'] ||
          selectedFields['company.annualRevenueTarget'];

        if (shouldUpdateCompany) {
          await onUpdateCompany({
            name:
              selectedFields['company.name'] && extraction.company.name
                ? extraction.company.name
                : company.name,
            licenseNumber: selectedFields['company.licenseNumber']
              ? extraction.company.licenseNumber
              : company.licenseNumber,
            region: selectedFields['company.region']
              ? extraction.company.region
              : company.region,
            annualRevenueTarget:
              selectedFields['company.annualRevenueTarget'] &&
              extraction.company.annualRevenueTarget > 0
                ? extraction.company.annualRevenueTarget
                : company.annualRevenueTarget,
          });
          syncedFieldsCount += [
            'company.name',
            'company.licenseNumber',
            'company.region',
            'company.annualRevenueTarget',
          ].filter((k) => selectedFields[k]).length;
        }

        const profilePatch: Partial<
          Omit<TenderComplianceProfile, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>
        > = {};

        const applyStatStr = (
          fieldKey: FieldKey,
          prop: keyof typeof profilePatch,
          value: string,
        ) => {
          if (selectedFields[fieldKey] && value) {
            (profilePatch as Record<string, unknown>)[prop] = value;
            syncedFieldsCount += 1;
          }
        };

        applyStatStr(
          'statutory.cipcRegistrationNumber',
          'cipcRegistrationNumber',
          extraction.statutory.cipcRegistrationNumber,
        );
        applyStatStr('statutory.csdNumber', 'csdNumber', extraction.statutory.csdNumber);
        if (selectedFields['statutory.csdStatus'] && extraction.statutory.csdStatus) {
          profilePatch.csdStatus = extraction.statutory.csdStatus as TenderCsdStatus;
          syncedFieldsCount += 1;
        }
        applyStatStr('statutory.cidbCrsNumber', 'cidbCrsNumber', extraction.statutory.cidbCrsNumber);
        applyStatStr('statutory.cidbGrade', 'cidbGrade', extraction.statutory.cidbGrade);
        applyStatStr('statutory.sarsTaxNumber', 'sarsTaxNumber', extraction.statutory.sarsTaxNumber);
        applyStatStr(
          'statutory.taxClearancePin',
          'taxClearancePin',
          extraction.statutory.taxClearancePin,
        );
        applyStatStr(
          'statutory.taxClearanceExpiry',
          'taxClearanceExpiry',
          extraction.statutory.taxClearanceExpiry,
        );
        applyStatStr('statutory.coidaNumber', 'coidaNumber', extraction.statutory.coidaNumber);
        applyStatStr(
          'statutory.uifReferenceNumber',
          'uifReferenceNumber',
          extraction.statutory.uifReferenceNumber,
        );
        if (
          selectedFields['statutory.bbbeeLevel'] &&
          extraction.statutory.bbbeeLevel >= 1 &&
          extraction.statutory.bbbeeLevel <= 8
        ) {
          profilePatch.bbbeeLevel = extraction.statutory.bbbeeLevel;
          syncedFieldsCount += 1;
        }
        applyStatStr(
          'statutory.primaryProvince',
          'primaryProvince',
          extraction.statutory.primaryProvince,
        );
        applyStatStr('statutory.contactPhone', 'contactPhone', extraction.statutory.contactPhone);
        applyStatStr('statutory.alertEmail', 'alertEmail', extraction.statutory.alertEmail);
        applyStatStr(
          'statutory.physicalAddress',
          'physicalAddress',
          extraction.statutory.physicalAddress,
        );
        applyStatStr(
          'statutory.coreCapabilities',
          'coreCapabilities',
          extraction.statutory.coreCapabilities,
        );

        if (Object.keys(profilePatch).length > 0) {
          await onSaveProfile(profilePatch, existingProfile?.id);
        }

        for (const item of directorMatches) {
          if (!selectedDirectors[item.index]) continue;
          await onSaveDirector({
            fullName: item.director.fullName,
            idNumber: item.director.idNumber,
            roleTitle: item.director.roleTitle || 'Director',
            shareholdingPct: item.director.shareholdingPct,
            email: item.director.email,
            phone: item.director.phone,
            idVerified: false,
          });
          syncedFieldsCount += 1;
        }

        if (syncToBuilder) {
          const bp = extraction.businessPlan;
          const existingId = targetPlanId !== 'new' ? targetPlanId : undefined;
          const existingPlan = existingId
            ? businessPlans.find((p) => p.id === existingId)
            : undefined;
          savedPlanId = await onSaveBusinessPlan(
            {
              title: bp.title,
              planType: bp.planType,
              status: existingPlan?.status || 'draft',
              planningHorizon: bp.planningHorizon,
              targetYear: bp.targetYear,
              executiveSummary: bp.executiveSummary,
              companyOverview: bp.companyOverview,
              marketAnalysis: bp.marketAnalysis,
              servicesAndCompetitiveEdge: bp.servicesAndCompetitiveEdge,
              salesAndTenderStrategy: bp.salesAndTenderStrategy,
              operationsAndDelivery: bp.operationsAndDelivery,
              teamAndGovernance: bp.teamAndGovernance,
              riskAndCompliancePlan: bp.riskAndCompliancePlan,
              year1Revenue: bp.year1Revenue,
              year2Revenue: bp.year2Revenue,
              year3Revenue: bp.year3Revenue,
              grossMarginPct: bp.grossMarginPct,
              monthlyFixedOverhead: bp.monthlyFixedOverhead,
              startupOrCapexBudget: bp.startupOrCapexBudget,
              fundingRequired: bp.fundingRequired,
              workingCapitalMonths: bp.workingCapitalMonths,
              milestonesText: bp.milestonesText,
            },
            existingId,
          );
          savedPlanTitle = bp.title;
        }
      }

      const meta: LinkedBusinessPlanMeta = {
        fileName: selectedFile.name,
        fileSizeBytes: selectedFile.size,
        mimeType: resolvedMime,
        uploadedAt: new Date().toISOString(),
        syncedFieldsCount,
        planId: savedPlanId,
        planTitle: savedPlanTitle,
      };
      writeLinkedBusinessPlanMeta(company.id, meta);

      const summaryParts: string[] = [];
      if (syncedFieldsCount > 0) {
        summaryParts.push(`synced ${syncedFieldsCount} profile item${syncedFieldsCount === 1 ? '' : 's'}`);
      }
      if (savedPlanTitle) {
        summaryParts.push(`saved "${savedPlanTitle}" to Business Plan Builder`);
      }
      const summary =
        summaryParts.length > 0
          ? `Business plan linked: ${summaryParts.join(' and ')}.`
          : `Linked "${selectedFile.name}" to your Company Profile.`;

      onImported(meta, summary);
      onClose();
    } catch (err) {
      setError(formatUserFacingError(err, 'Unable to integrate business plan into your profile.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload & Integrate Business Plan"
      subtitle="Upload your PDF, image, or text business plan to auto-fill statutory company details, directors, revenue targets, and your Business Plan Builder."
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-5">
        {/* Drop Zone */}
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
            handleFileChosen(f);
          }}
          className={`border border-dashed rounded-xl p-5 text-center transition-colors ${
            dragOver
              ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/20'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/60'
          }`}
        >
          {analyzing ? (
            <Loader2 className="w-6 h-6 text-blue-600 dark:text-blue-400 animate-spin mx-auto mb-2" />
          ) : (
            <UploadCloud className="w-6 h-6 text-slate-400 mx-auto mb-2" />
          )}
          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
            {selectedFile
              ? `${selectedFile.name} (${Math.max(1, Math.round(selectedFile.size / 1024))} KB)`
              : 'Drop PDF, PNG, JPG, WEBP, TXT, MD, or CSV business plan here'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Files stay locally accessible on this browser; only selected profile details and plan sections sync to your cloud workspace.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <label className="inline-block px-3.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-white dark:hover:bg-slate-900">
              <span>{analyzing ? 'Change File' : selectedFile ? 'Replace File' : 'Browse Business Plan'}</span>
              <input
                type="file"
                accept={BUSINESS_PLAN_FILE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  const nextFile = e.target.files?.[0] || null;
                  e.target.value = '';
                  handleFileChosen(nextFile);
                }}
              />
            </label>
            {analyzing && (
              <button
                type="button"
                onClick={cancelAnalysis}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-white dark:hover:bg-slate-900"
              >
                Cancel Extraction
              </button>
            )}
            {selectedFile && !analyzing && (
              <button
                type="button"
                onClick={() => void runExtraction(selectedFile)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-white dark:hover:bg-slate-900"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Re-extract</span>
              </button>
            )}
          </div>
        </div>

        {analyzing && (
          <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 rounded-xl px-4 py-3 text-xs text-blue-900 dark:text-blue-200 flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>Reading your business plan to extract registration numbers, capabilities, directors, and financial targets...</span>
          </div>
        )}

        {notice && !analyzing && (
          <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl px-4 py-3 text-xs text-amber-900 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <p className="text-xs text-red-700 dark:text-red-400" role="alert">
            {error}
          </p>
        )}

        {/* Extracted Preview & Selective Merge */}
        {extraction && !analyzing && (
          <div className="space-y-4">
            {extraction.extractionNotes && (
              <p className="text-xs text-slate-600 dark:text-slate-400 italic">
                Notes: {extraction.extractionNotes}
              </p>
            )}

            {/* Company & Statutory Fields */}
            {fieldDescriptors.length > 0 && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                      Company &amp; Statutory Fields Found ({fieldDescriptors.length})
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Blank fields are checked by default. Tick any existing field to replace it.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const allChecked = fieldDescriptors.every((f) => selectedFields[f.key]);
                      const next: Record<string, boolean> = {};
                      for (const f of fieldDescriptors) next[f.key] = !allChecked;
                      setSelectedFields(next);
                    }}
                    className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    {fieldDescriptors.every((f) => selectedFields[f.key]) ? 'Clear All' : 'Select All'}
                  </button>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
                  {fieldDescriptors.map((field) => {
                    const checked = Boolean(selectedFields[field.key]);
                    const willOverwrite =
                      Boolean(field.currentValue) && field.currentValue !== field.extractedValue;
                    return (
                      <label
                        key={field.key}
                        className="px-4 py-2.5 flex items-start gap-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedFields((prev) => ({
                              ...prev,
                              [field.key]: e.target.checked,
                            }))
                          }
                          className="mt-0.5 rounded border-slate-300 dark:border-slate-700"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {field.label}
                            </span>
                            {willOverwrite && (
                              <span className="text-[11px] text-amber-700 dark:text-amber-400">
                                replaces &ldquo;{field.currentValue.slice(0, 48)}
                                {field.currentValue.length > 48 ? '…' : ''}&rdquo;
                              </span>
                            )}
                            {!field.currentValue && (
                              <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                fills blank field
                              </span>
                            )}
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 break-words">
                            {field.extractedValue}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Directors */}
            {directorMatches.length > 0 && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                  <Users className="w-3.5 h-3.5 text-slate-500" />
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Directors &amp; Key Owners Found ({directorMatches.length})
                  </h3>
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {directorMatches.map(({ director, index, alreadyExists }) => (
                    <label
                      key={`${director.fullName}_${index}`}
                      className="px-4 py-2.5 flex items-start gap-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(selectedDirectors[index])}
                        onChange={(e) =>
                          setSelectedDirectors((prev) => ({
                            ...prev,
                            [index]: e.target.checked,
                          }))
                        }
                        className="mt-0.5 rounded border-slate-300 dark:border-slate-700"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {director.fullName}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {director.roleTitle}
                            {director.shareholdingPct > 0 ? ` · ${director.shareholdingPct}%` : ''}
                          </span>
                          {alreadyExists && (
                            <span className="text-[11px] text-amber-700 dark:text-amber-400">
                              already in registry
                            </span>
                          )}
                        </div>
                        <p className="text-slate-500 dark:text-slate-400 font-mono">
                          {[director.idNumber, director.email, director.phone]
                            .filter(Boolean)
                            .join(' · ') || 'Additional ID details can be completed later'}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Business Plan Builder Sync */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncToBuilder}
                  onChange={(e) => setSyncToBuilder(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 dark:border-slate-700"
                />
                <div className="min-w-0 flex-1 space-y-1 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                    <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Also save structured plan to Business Plan Builder</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">
                    {extraction.businessPlan.title} · {extraction.businessPlan.planningHorizon} · Target{' '}
                    {extraction.businessPlan.targetYear}
                    {extraction.businessPlan.year1Revenue > 0
                      ? ` · Yr 1 Revenue ${formatCurrency(extraction.businessPlan.year1Revenue, 'ZAR')}`
                      : ''}
                  </p>
                </div>
              </label>

              {syncToBuilder && businessPlans.length > 0 && (
                <div className="pl-6">
                  <select
                    value={targetPlanId}
                    onChange={(e) => setTargetPlanId(e.target.value)}
                    aria-label="Choose target business plan"
                    className="w-full sm:w-auto px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <option value="new">Create as new business plan</option>
                    {businessPlans.map((bp) => (
                      <option key={bp.id} value={bp.id}>
                        Update existing: {bp.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {extraction
              ? `${selectedFieldCount} field${selectedFieldCount === 1 ? '' : 's'}, ${selectedDirectorCount} director${selectedDirectorCount === 1 ? '' : 's'}${syncToBuilder ? ' + Business Plan Builder' : ''} selected`
              : selectedFile
                ? 'Ready to link document to Company Profile'
                : 'Select a business plan file to begin'}
          </p>
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!selectedFile || saving || analyzing}
              onClick={() => void handleApplyIntegration()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {saving
                  ? 'Integrating...'
                  : extraction
                    ? 'Apply to Company Profile'
                    : 'Link File to Profile'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
