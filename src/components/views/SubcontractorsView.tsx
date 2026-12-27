import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit2,
  FileCheck2,
  FileUp,
  Plus,
  Receipt,
  Search,
  Star,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  CoiStatus,
  ComplianceDocStatus,
  ComplianceDocType,
  ConstructionProject,
  DispatchStatus,
  formatCurrency,
  isoOffsetDate,
  Subcontractor,
  SubcontractorDispatch,
  SubcontractorDocument,
  SubTrade,
  VALIDATION_LIMITS,
} from '../../types/crm';
import {
  deleteComplianceFileBlob,
  getComplianceFileBlob,
  storeComplianceFileBlob,
} from '../../services/fileVault';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { StatusText } from '../ui/StatusText';

interface SubcontractorsViewProps {
  subcontractors: Subcontractor[];
  subcontractorDocs: SubcontractorDocument[];
  dispatches: SubcontractorDispatch[];
  projects: ConstructionProject[];
  onSaveSubcontractor: (
    data: Omit<Subcontractor, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<void>;
  onDeleteSubcontractor: (subId: string) => Promise<void>;
  onSaveDocument: (
    data: Omit<SubcontractorDocument, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    syncParentCoi: boolean,
  ) => Promise<string>;
  onUpdateDocumentStatus: (
    docId: string,
    subcontractorId: string,
    status: ComplianceDocStatus,
    expirationDate: string,
  ) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onSaveDispatch: (
    data: Omit<SubcontractorDispatch, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<void>;
  onUpdateDispatchStatus: (dispatchId: string, status: DispatchStatus) => Promise<void>;
  onDeleteDispatch: (dispatchId: string) => Promise<void>;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
  onOpenExpenses?: () => void;
}

const TRADES: SubTrade[] = [
  'Structural Steel',
  'Concrete',
  'MEP',
  'Electrical',
  'Glazing',
  'Roofing',
  'Earthwork',
  'Finish Carpentry',
];

const DOC_TYPES: ComplianceDocType[] = [
  'COI - General Liability',
  'COIDA Letter of Good Standing',
  'SARS Tax Clearance / PIN',
  'Trade License',
  'Safety Plan',
  'Workers Comp',
];

const DISPATCH_STATUSES: { key: DispatchStatus; label: string }[] = [
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'on-site', label: 'On-Site' },
  { key: 'delayed', label: 'Delayed' },
  { key: 'completed', label: 'Completed' },
];

function getWeekDays(anchorIso: string): { iso: string; label: string; dayNum: string }[] {
  const base = new Date(`${anchorIso}T12:00:00`);
  const day = base.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(base);
  monday.setDate(base.getDate() + diffToMonday);

  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const iso = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-ZA', { weekday: 'short' });
    const dayNum = d.toLocaleDateString('en-ZA', { month: 'short', day: 'numeric' });
    return { iso, label, dayNum };
  });
}

function shiftWeek(anchorIso: string, deltaDays: number): string {
  const d = new Date(`${anchorIso}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function SubcontractorsView({
  subcontractors,
  subcontractorDocs,
  dispatches,
  projects,
  onSaveSubcontractor,
  onDeleteSubcontractor,
  onSaveDocument,
  onUpdateDocumentStatus,
  onDeleteDocument,
  onSaveDispatch,
  onUpdateDispatchStatus,
  onDeleteDispatch,
  externalCreateOpen,
  onCloseExternalCreate,
  onOpenExpenses,
}: SubcontractorsViewProps) {
  const [activeTab, setActiveTab] = useState<'directory' | 'compliance' | 'dispatch'>('directory');

  // Directory filters & state
  const [search, setSearch] = useState('');
  const [tradeFilter, setTradeFilter] = useState('all');
  const [coiFilter, setCoiFilter] = useState('all');

  const [subModalOpen, setSubModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<Subcontractor | null>(null);
  const [deleteSubTarget, setDeleteSubTarget] = useState<Subcontractor | null>(null);
  const [subSaving, setSubSaving] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);

  const [subForm, setSubForm] = useState(() => ({
    companyName: '',
    trade: 'Structural Steel' as SubTrade,
    contactName: '',
    email: '',
    phone: '',
    licenseNumber: '',
    insuranceExpiry: isoOffsetDate(180),
    coiStatus: 'verified' as CoiStatus,
    rating: 5,
  }));

  // Compliance Document Upload state
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [docSubFilter, setDocSubFilter] = useState('all');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [docSaving, setDocSaving] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] = useState<SubcontractorDocument | null>(null);

  const [docForm, setDocForm] = useState(() => ({
    subcontractorId: '',
    docType: 'COI - General Liability' as ComplianceDocType,
    policyNumber: '',
    coverageLimit: 2000000,
    expirationDate: isoOffsetDate(365),
    complianceStatus: 'verified' as ComplianceDocStatus,
    syncParentCoi: true,
  }));

  // Dispatch Board state
  const [weekAnchor, setWeekAnchor] = useState(() => isoOffsetDate(0));
  const [dispatchViewMode, setDispatchViewMode] = useState<'board' | 'list'>('board');
  const [dispatchProjectFilter, setDispatchProjectFilter] = useState('all');
  const [dispatchModalOpen, setDispatchModalOpen] = useState(false);
  const [editingDispatch, setEditingDispatch] = useState<SubcontractorDispatch | null>(null);
  const [deleteDispatchTarget, setDeleteDispatchTarget] = useState<SubcontractorDispatch | null>(null);
  const [dispatchSaving, setDispatchSaving] = useState(false);
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  const [dispatchForm, setDispatchForm] = useState(() => ({
    subcontractorId: '',
    projectId: '',
    scopeTask: '',
    shiftDate: isoOffsetDate(0),
    endDate: isoOffsetDate(2),
    crewSize: 6,
    dispatchStatus: 'scheduled' as DispatchStatus,
    notes: '',
  }));

  const isSubModalOpen = subModalOpen || Boolean(externalCreateOpen);

  useEffect(() => {
    if (externalCreateOpen) {
      setEditingSub(null);
      setSubForm({
        companyName: '',
        trade: 'Structural Steel',
        contactName: '',
        email: '',
        phone: '',
        licenseNumber: '',
        insuranceExpiry: isoOffsetDate(180),
        coiStatus: 'verified',
        rating: 5,
      });
      setSubError(null);
    }
  }, [externalCreateOpen]);

  // =========================================================
  // Directory Handlers
  // =========================================================
  const openCreateSub = () => {
    setEditingSub(null);
    setSubForm({
      companyName: '',
      trade: 'Structural Steel',
      contactName: '',
      email: '',
      phone: '',
      licenseNumber: '',
      insuranceExpiry: isoOffsetDate(180),
      coiStatus: 'verified',
      rating: 5,
    });
    setSubError(null);
    setSubModalOpen(true);
  };

  const openEditSub = (sub: Subcontractor) => {
    setEditingSub(sub);
    setSubForm({
      companyName: sub.companyName,
      trade: sub.trade,
      contactName: sub.contactName,
      email: sub.email,
      phone: sub.phone,
      licenseNumber: sub.licenseNumber,
      insuranceExpiry: sub.insuranceExpiry,
      coiStatus: sub.coiStatus,
      rating: sub.rating,
    });
    setSubError(null);
    setSubModalOpen(true);
  };

  const closeSubModal = () => {
    setSubModalOpen(false);
    setEditingSub(null);
    onCloseExternalCreate?.();
  };

  const handleSubSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subForm.companyName.trim().length < VALIDATION_LIMITS.orgNameMin) {
      setSubError('Company name must be at least 2 characters.');
      return;
    }
    if (subForm.contactName.trim().length < VALIDATION_LIMITS.displayNameMin) {
      setSubError('Contact name is required.');
      return;
    }
    setSubSaving(true);
    setSubError(null);
    try {
      await onSaveSubcontractor(subForm, editingSub?.id);
      closeSubModal();
    } catch (err) {
      setSubError(err instanceof Error ? err.message : 'Unable to save subcontractor.');
    } finally {
      setSubSaving(false);
    }
  };

  // =========================================================
  // Compliance Document Upload Handlers
  // =========================================================
  const openUploadDoc = (presetSubId?: string) => {
    const targetSub =
      subcontractors.find((s) => s.id === presetSubId) || subcontractors[0];
    setSelectedFile(null);
    setDocError(null);
    setDocForm({
      subcontractorId: targetSub?.id || '',
      docType: 'COI - General Liability',
      policyNumber: '',
      coverageLimit: 2000000,
      expirationDate: isoOffsetDate(365),
      complianceStatus: 'verified',
      syncParentCoi: true,
    });
    setDocModalOpen(true);
  };

  const handleFilePick = (file: File | null) => {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setDocError('Maximum file size is 15 MB.');
      return;
    }
    setDocError(null);
    setSelectedFile(file);
  };

  const handleDocSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sub = subcontractors.find((s) => s.id === docForm.subcontractorId);
    if (!sub) {
      setDocError('Please select a subcontractor first.');
      return;
    }
    if (!selectedFile) {
      setDocError('Please attach a PDF or image certificate file.');
      return;
    }
    setDocSaving(true);
    setDocError(null);
    try {
      const docId = await onSaveDocument(
        {
          subcontractorId: sub.id,
          subcontractorName: sub.companyName,
          docType: docForm.docType,
          fileName: selectedFile.name,
          fileSizeBytes: selectedFile.size,
          mimeType: selectedFile.type || 'application/octet-stream',
          policyNumber: docForm.policyNumber,
          coverageLimit: Number(docForm.coverageLimit) || 0,
          expirationDate: docForm.expirationDate,
          complianceStatus: docForm.complianceStatus,
        },
        docForm.syncParentCoi,
      );
      await storeComplianceFileBlob(docId, selectedFile);
      setDocModalOpen(false);
      setActiveTab('compliance');
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Unable to upload compliance record.');
    } finally {
      setDocSaving(false);
    }
  };

  const handleDownloadDoc = async (docItem: SubcontractorDocument) => {
    setActionError(null);
    try {
      const blob = await getComplianceFileBlob(docItem.id);
      if (!blob) {
        const summaryText = [
          `Build and Bloom Compliance Certificate Record`,
          `Subcontractor: ${docItem.subcontractorName}`,
          `Document Type: ${docItem.docType}`,
          `File Name: ${docItem.fileName}`,
          `Policy Number: ${docItem.policyNumber || 'N/A'}`,
          `Coverage Limit: ${formatCurrency(docItem.coverageLimit)}`,
          `Expiration Date: ${docItem.expirationDate}`,
          `Status: ${docItem.complianceStatus}`,
        ].join('\n');
        const fallbackBlob = new Blob([summaryText], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(fallbackBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${docItem.fileName}.txt`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = docItem.fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to download compliance record.');
    }
  };

  const handleDocStatusChange = async (
    docItem: SubcontractorDocument,
    nextStatus: ComplianceDocStatus,
  ) => {
    setActionError(null);
    try {
      await onUpdateDocumentStatus(
        docItem.id,
        docItem.subcontractorId,
        nextStatus,
        docItem.expirationDate,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update document compliance status.',
      );
    }
  };

  const handleDispatchStatusChange = async (
    dispatchId: string,
    nextStatus: DispatchStatus,
  ) => {
    setActionError(null);
    try {
      await onUpdateDispatchStatus(dispatchId, nextStatus);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update dispatch status.');
    }
  };

  // =========================================================
  // Dispatch Board Handlers
  // =========================================================
  const openCreateDispatch = (presetSubId?: string, presetDate?: string) => {
    const defaultSub =
      subcontractors.find((s) => s.id === presetSubId) || subcontractors[0];
    const defaultProject = projects[0];
    setEditingDispatch(null);
    setDispatchError(null);
    setDispatchForm({
      subcontractorId: defaultSub?.id || '',
      projectId: defaultProject?.id || '',
      scopeTask: '',
      shiftDate: presetDate || weekAnchor,
      endDate: presetDate || weekAnchor,
      crewSize: 6,
      dispatchStatus: 'scheduled',
      notes: '',
    });
    setDispatchModalOpen(true);
  };

  const openEditDispatch = (d: SubcontractorDispatch) => {
    setEditingDispatch(d);
    setDispatchError(null);
    setDispatchForm({
      subcontractorId: d.subcontractorId,
      projectId: d.projectId,
      scopeTask: d.scopeTask,
      shiftDate: d.shiftDate,
      endDate: d.endDate,
      crewSize: d.crewSize,
      dispatchStatus: d.dispatchStatus,
      notes: d.notes,
    });
    setDispatchModalOpen(true);
  };

  const handleDispatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sub = subcontractors.find((s) => s.id === dispatchForm.subcontractorId);
    const proj = projects.find((p) => p.id === dispatchForm.projectId);
    if (!sub) {
      setDispatchError('Select a subcontractor from your directory.');
      return;
    }
    if (!proj) {
      setDispatchError('Select an active jobsite project.');
      return;
    }
    if (dispatchForm.scopeTask.trim().length < 2) {
      setDispatchError('Scope task description is required.');
      return;
    }
    setDispatchSaving(true);
    setDispatchError(null);
    try {
      await onSaveDispatch(
        {
          subcontractorId: sub.id,
          subcontractorName: sub.companyName,
          trade: sub.trade,
          projectId: proj.id,
          projectName: proj.name,
          scopeTask: dispatchForm.scopeTask,
          shiftDate: dispatchForm.shiftDate,
          endDate:
            dispatchForm.endDate >= dispatchForm.shiftDate
              ? dispatchForm.endDate
              : dispatchForm.shiftDate,
          crewSize: Math.max(1, Number(dispatchForm.crewSize) || 1),
          dispatchStatus: dispatchForm.dispatchStatus,
          notes: dispatchForm.notes,
        },
        editingDispatch?.id,
      );
      setDispatchModalOpen(false);
      setActiveTab('dispatch');
    } catch (err) {
      setDispatchError(err instanceof Error ? err.message : 'Unable to save dispatch.');
    } finally {
      setDispatchSaving(false);
    }
  };

  // Filtered Datasets
  const filteredSubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subcontractors.filter((s) => {
      if (tradeFilter !== 'all' && s.trade !== tradeFilter) return false;
      if (coiFilter !== 'all' && s.coiStatus !== coiFilter) return false;
      if (!q) return true;
      return (
        s.companyName.toLowerCase().includes(q) ||
        s.contactName.toLowerCase().includes(q) ||
        s.trade.toLowerCase().includes(q) ||
        s.licenseNumber.toLowerCase().includes(q)
      );
    });
  }, [subcontractors, search, tradeFilter, coiFilter]);

  const filteredDocs = useMemo(() => {
    return subcontractorDocs.filter((d) =>
      docSubFilter === 'all' ? true : d.subcontractorId === docSubFilter,
    );
  }, [subcontractorDocs, docSubFilter]);

  const filteredDispatches = useMemo(() => {
    return dispatches.filter((d) =>
      dispatchProjectFilter === 'all' ? true : d.projectId === dispatchProjectFilter,
    );
  }, [dispatches, dispatchProjectFilter]);

  const weekDays = useMemo(() => getWeekDays(weekAnchor), [weekAnchor]);

  const selectedDispatchSub = subcontractors.find(
    (s) => s.id === dispatchForm.subcontractorId,
  );

  const verifiedCount = subcontractors.filter((s) => s.coiStatus === 'verified').length;
  const activeCrewCount = dispatches
    .filter((d) => d.dispatchStatus === 'scheduled' || d.dispatchStatus === 'on-site')
    .reduce((acc, d) => acc + d.crewSize, 0);

  return (
    <div className="space-y-6">
      {/* Sub-module Header & Segmented Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('directory')}
            className={`px-3.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'directory'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Trade Directory ({subcontractors.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('compliance')}
            className={`px-3.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'compliance'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Insurance & Compliance ({subcontractorDocs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('dispatch')}
            className={`px-3.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'dispatch'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Scheduling Dispatch ({dispatches.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            {verifiedCount}/{subcontractors.length} COI Verified
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{activeCrewCount} Dispatched Workers</span>
          {onOpenExpenses && (
            <button
              type="button"
              onClick={onOpenExpenses}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-[#222C24] text-xs font-medium bnb-text-primary hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C] whitespace-nowrap"
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Invoices &amp; Budget</span>
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="font-medium underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* =========================================================
          TAB 1: TRADE DIRECTORY
         ========================================================= */}
      {activeTab === 'directory' && (
        <div className="space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative w-full sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search trade partners, contacts, licenses..."
                  aria-label="Search subcontractors"
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <select
                value={tradeFilter}
                onChange={(e) => setTradeFilter(e.target.value)}
                aria-label="Filter by trade"
                className="w-full sm:w-auto px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="all">All Trades</option>
                {TRADES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                value={coiFilter}
                onChange={(e) => setCoiFilter(e.target.value)}
                aria-label="Filter by COI status"
                className="w-full sm:w-auto px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="all">All COI Statuses</option>
                <option value="verified">COI Verified</option>
                <option value="expiring">COI Expiring</option>
                <option value="expired">COI Expired</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => openUploadDoc()}
                disabled={subcontractors.length === 0}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 min-h-[44px] sm:min-h-0 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <FileUp className="w-4 h-4" />
                <span>Upload COI</span>
              </button>
              <button
                type="button"
                onClick={openCreateSub}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] sm:min-h-0 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Add Subcontractor</span>
              </button>
            </div>
          </div>

          {filteredSubs.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No subcontractors match your filter
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Add trade partners to track license numbers, upload insurance COIs, and schedule site crews.
              </p>
              <button
                type="button"
                onClick={openCreateSub}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900"
              >
                Add Subcontractor
              </button>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-6">Trade Partner</th>
                      <th className="py-3 px-4">Trade</th>
                      <th className="py-3 px-4">License</th>
                      <th className="py-3 px-4">COI Status</th>
                      <th className="py-3 px-4">Insurance Expiry</th>
                      <th className="py-3 px-4 text-right">Rating</th>
                      <th className="py-3 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                    {filteredSubs.map((sub) => {
                      const docCount = subcontractorDocs.filter(
                        (d) => d.subcontractorId === sub.id,
                      ).length;
                      return (
                        <tr
                          key={sub.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                        >
                          <td className="py-3 px-6">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {sub.companyName}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              <span>{sub.contactName}</span>
                              {sub.phone && (
                                <>
                                  <span className="mx-1.5" aria-hidden="true">·</span>
                                  <span className="font-mono">{sub.phone}</span>
                                </>
                              )}
                              {docCount > 0 && (
                                <>
                                  <span className="mx-1.5" aria-hidden="true">·</span>
                                  <span>{docCount} doc{docCount > 1 ? 's' : ''}</span>
                                </>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                            {sub.trade}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                            {sub.licenseNumber || '—'}
                          </td>
                          <td className="py-3 px-4">
                            <StatusText
                              label={
                                sub.coiStatus === 'verified'
                                  ? 'COI Verified'
                                  : sub.coiStatus === 'expiring'
                                    ? 'Expiring Soon'
                                    : 'Expired'
                              }
                              tone={
                                sub.coiStatus === 'verified'
                                  ? 'nominal'
                                  : sub.coiStatus === 'expiring'
                                    ? 'warning'
                                    : 'danger'
                              }
                            />
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                            {sub.insuranceExpiry}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            <span className="inline-flex items-center gap-1 text-slate-900 dark:text-slate-100">
                              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                              {sub.rating.toFixed(1)}
                            </span>
                          </td>
                          <td className="py-3 px-6 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openUploadDoc(sub.id)}
                                className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                Upload COI
                              </button>
                              <button
                                type="button"
                                onClick={() => openCreateDispatch(sub.id)}
                                disabled={projects.length === 0}
                                className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-blue-700 dark:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap disabled:opacity-50"
                              >
                                Dispatch
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditSub(sub)}
                                aria-label={`Edit ${sub.companyName}`}
                                className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteSubTarget(sub)}
                                aria-label={`Delete ${sub.companyName}`}
                                className="p-1.5 rounded text-slate-500 hover:text-red-600"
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
            </div>
          )}
        </div>
      )}

      {/* =========================================================
          TAB 2: INSURANCE & COMPLIANCE DOCUMENT VAULT
         ========================================================= */}
      {activeTab === 'compliance' && (
        <div className="space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={docSubFilter}
                onChange={(e) => setDocSubFilter(e.target.value)}
                aria-label="Filter documents by subcontractor"
                className="px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="all">All Subcontractors</option>
                {subcontractors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.companyName}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => openUploadDoc()}
              disabled={subcontractors.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <UploadCloud className="w-4 h-4" />
              <span>Upload Compliance Certificate</span>
            </button>
          </div>

          {subcontractors.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Add a subcontractor before uploading insurance certificates
              </p>
              <button
                type="button"
                onClick={openCreateSub}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900"
              >
                Add Subcontractor
              </button>
            </div>
          ) : filteredDocs.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <FileCheck2 className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No compliance certificates uploaded yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Upload PDF or image Certificates of Insurance, COIDA Letters of Good Standing, SARS Tax Clearance PINs, or trade licenses to track expiration dates and verify subcontractors.
              </p>
              <button
                type="button"
                onClick={() => openUploadDoc()}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white"
              >
                Upload First Certificate
              </button>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-6">Document & File</th>
                      <th className="py-3 px-4">Subcontractor</th>
                      <th className="py-3 px-4">Policy #</th>
                      <th className="py-3 px-4 text-right">Coverage Limit</th>
                      <th className="py-3 px-4">Expires</th>
                      <th className="py-3 px-4">Compliance</th>
                      <th className="py-3 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                    {filteredDocs.map((docItem) => (
                      <tr
                        key={docItem.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <td className="py-3 px-6">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {docItem.docType}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                            {docItem.fileName} · {(docItem.fileSizeBytes / 1024).toFixed(1)} KB
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                          {docItem.subcontractorName}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                          {docItem.policyNumber || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {docItem.coverageLimit > 0 ? formatCurrency(docItem.coverageLimit) : '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                          {docItem.expirationDate}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            aria-label={`Compliance status for ${docItem.fileName}`}
                            value={docItem.complianceStatus}
                            onChange={(e) =>
                              handleDocStatusChange(
                                docItem,
                                e.target.value as ComplianceDocStatus,
                              )
                            }
                            className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded"
                          >
                            <option value="verified">Verified</option>
                            <option value="pending-review">Pending Review</option>
                            <option value="expired">Expired</option>
                          </select>
                        </td>
                        <td className="py-3 px-6 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDownloadDoc(docItem)}
                              aria-label={`Download ${docItem.fileName}`}
                              className="p-1.5 rounded text-slate-500 hover:text-blue-700 dark:hover:text-blue-400"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteDocTarget(docItem)}
                              aria-label={`Delete ${docItem.fileName}`}
                              className="p-1.5 rounded text-slate-500 hover:text-red-600"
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
          TAB 3: SCHEDULING DISPATCH BOARD
         ========================================================= */}
      {activeTab === 'dispatch' && (
        <div className="space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => setWeekAnchor((prev) => shiftWeek(prev, -7))}
                  aria-label="Previous week"
                  className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-3 py-1.5 text-xs font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums border-x border-slate-200 dark:border-slate-800">
                  Week of {weekDays[0].iso}
                </span>
                <button
                  type="button"
                  onClick={() => setWeekAnchor((prev) => shiftWeek(prev, 7))}
                  aria-label="Next week"
                  className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <select
                value={dispatchProjectFilter}
                onChange={(e) => setDispatchProjectFilter(e.target.value)}
                aria-label="Filter dispatch board by project"
                className="px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="all">All Active Jobsites</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} · {p.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setDispatchViewMode('board')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    dispatchViewMode === 'board'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Weekly Grid
                </button>
                <button
                  type="button"
                  onClick={() => setDispatchViewMode('list')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    dispatchViewMode === 'list'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Schedule List
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openCreateDispatch()}
              disabled={subcontractors.length === 0 || projects.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Calendar className="w-4 h-4" />
              <span>Schedule Crew Dispatch</span>
            </button>
          </div>

          {subcontractors.length === 0 || projects.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Requires at least one Subcontractor and one Active Project
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Add a trade partner and a construction project to start scheduling site dispatches.
              </p>
            </div>
          ) : dispatchViewMode === 'board' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-7 gap-3 items-start">
              {weekDays.map((day) => {
                const dayDispatches = filteredDispatches.filter(
                  (d) => d.shiftDate <= day.iso && d.endDate >= day.iso,
                );
                const dayWorkers = dayDispatches.reduce((acc, d) => acc + d.crewSize, 0);

                return (
                  <div
                    key={day.iso}
                    className="bg-slate-100/70 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5 min-h-[260px]"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                      <div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          {day.label}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {day.dayNum}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openCreateDispatch(undefined, day.iso)}
                        aria-label={`Schedule dispatch on ${day.iso}`}
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {dayWorkers > 0 && (
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {dayWorkers} workers on-site
                      </p>
                    )}

                    <div className="space-y-2">
                      {dayDispatches.map((d) => {
                        const subRecord = subcontractors.find(
                          (s) => s.id === d.subcontractorId,
                        );
                        const coiWarn = subRecord && subRecord.coiStatus !== 'verified';
                        const isCompleted = d.dispatchStatus === 'completed';

                        return (
                          <div
                            key={`${d.id}_${day.iso}`}
                            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 space-y-2"
                          >
                            <div className="space-y-0.5">
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                                {d.subcontractorName}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {d.trade} · {d.crewSize} crew
                              </p>
                              <p className="text-[11px] text-blue-700 dark:text-blue-400 truncate">
                                {d.projectName}
                              </p>
                            </div>

                            <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                              {d.scopeTask}
                            </p>

                            {coiWarn && (
                              <p className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>COI {subRecord.coiStatus}</span>
                              </p>
                            )}

                            <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1">
                              {!isCompleted ? (
                                <select
                                  aria-label={`Dispatch status for ${d.scopeTask}`}
                                  value={d.dispatchStatus}
                                  onChange={(e) =>
                                    handleDispatchStatusChange(
                                      d.id,
                                      e.target.value as DispatchStatus,
                                    )
                                  }
                                  className="px-1.5 py-0.5 text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded"
                                >
                                  {DISPATCH_STATUSES.map((s) => (
                                    <option key={s.key} value={s.key}>
                                      {s.label}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <StatusText label="Completed" tone="nominal" />
                              )}
                              <div className="flex items-center">
                                {!isCompleted && (
                                  <button
                                    type="button"
                                    onClick={() => openEditDispatch(d)}
                                    aria-label={`Edit dispatch ${d.scopeTask}`}
                                    className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setDeleteDispatchTarget(d)}
                                  aria-label={`Delete dispatch ${d.scopeTask}`}
                                  className="p-1 text-slate-400 hover:text-red-600"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-6">Subcontractor & Scope</th>
                      <th className="py-3 px-4">Jobsite</th>
                      <th className="py-3 px-4">Dates</th>
                      <th className="py-3 px-4 text-right">Crew</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                    {filteredDispatches.map((d) => {
                      const isCompleted = d.dispatchStatus === 'completed';
                      return (
                        <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-3 px-6">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {d.subcontractorName} · {d.trade}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {d.scopeTask}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                            {d.projectName}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                            {d.shiftDate} → {d.endDate}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {d.crewSize}
                          </td>
                          <td className="py-3 px-4">
                            {!isCompleted ? (
                              <select
                                aria-label={`Dispatch table status for ${d.scopeTask}`}
                                value={d.dispatchStatus}
                                onChange={(e) =>
                                  handleDispatchStatusChange(
                                    d.id,
                                    e.target.value as DispatchStatus,
                                  )
                                }
                                className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded"
                              >
                                {DISPATCH_STATUSES.map((s) => (
                                  <option key={s.key} value={s.key}>
                                    {s.label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <StatusText label="Completed" tone="nominal" />
                            )}
                          </td>
                          <td className="py-3 px-6 text-right">
                            <div className="inline-flex items-center gap-1">
                              {!isCompleted && (
                                <button
                                  type="button"
                                  onClick={() => openEditDispatch(d)}
                                  className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDeleteDispatchTarget(d)}
                                className="p-1.5 rounded text-slate-500 hover:text-red-600"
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
            </div>
          )}
        </div>
      )}

      {/* =========================================================
          MODALS & DIALOGS
         ========================================================= */}
      <Modal
        open={isSubModalOpen}
        onClose={closeSubModal}
        title={editingSub ? 'Edit Subcontractor' : 'Add Subcontractor'}
        subtitle="Maintain trade license, primary contact, and COI compliance status"
      >
        <form onSubmit={handleSubSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Company Name *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.orgNameMax}
                value={subForm.companyName}
                onChange={(e) => setSubForm({ ...subForm, companyName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Trade Specialty
              </label>
              <select
                value={subForm.trade}
                onChange={(e) => setSubForm({ ...subForm, trade: e.target.value as SubTrade })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {TRADES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Primary Contact *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.displayNameMax}
                value={subForm.contactName}
                onChange={(e) => setSubForm({ ...subForm, contactName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Email
              </label>
              <input
                type="email"
                maxLength={VALIDATION_LIMITS.emailMax}
                value={subForm.email}
                onChange={(e) => setSubForm({ ...subForm, email: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Phone
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.phoneMax}
                value={subForm.phone}
                onChange={(e) => setSubForm({ ...subForm, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                License Number
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.licenseMax}
                value={subForm.licenseNumber}
                onChange={(e) => setSubForm({ ...subForm, licenseNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                COI Insurance Expiry
              </label>
              <input
                type="date"
                value={subForm.insuranceExpiry}
                onChange={(e) => setSubForm({ ...subForm, insuranceExpiry: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                COI Compliance Status
              </label>
              <select
                value={subForm.coiStatus}
                onChange={(e) =>
                  setSubForm({ ...subForm, coiStatus: e.target.value as CoiStatus })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="verified">Verified</option>
                <option value="expiring">Expiring Soon</option>
                <option value="expired">Expired</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Field Performance Rating (1–5)
              </label>
              <input
                type="number"
                min={1}
                max={5}
                step={0.5}
                value={subForm.rating}
                onChange={(e) => setSubForm({ ...subForm, rating: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          {subError && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {subError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={closeSubModal}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={subSaving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
            >
              {subSaving ? 'Saving...' : editingSub ? 'Save Changes' : 'Add Subcontractor'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Upload Insurance Compliance Certificate Modal */}
      <Modal
        open={docModalOpen}
        onClose={() => setDocModalOpen(false)}
        title="Upload Compliance Certificate"
        subtitle="Attach COI, Workers Comp, or License files and sync expiration status"
      >
        <form onSubmit={handleDocSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Subcontractor *
            </label>
            <select
              required
              value={docForm.subcontractorId}
              onChange={(e) => setDocForm({ ...docForm, subcontractorId: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              {subcontractors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.companyName} ({s.trade})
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
              handleFilePick(f);
            }}
            className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
              dragOver
                ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950'
            }`}
          >
            <UploadCloud className="w-7 h-7 text-slate-400 mx-auto mb-2" />
            {selectedFile ? (
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {selectedFile.name}
                </p>
                <p className="font-mono text-xs text-slate-500">
                  {(selectedFile.size / 1024).toFixed(1)} KB
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Drag and drop PDF, PNG, or JPG certificate here, or choose a file below.
              </p>
            )}
            <label className="mt-3 inline-block px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
              <span>{selectedFile ? 'Replace File' : 'Choose Certificate File'}</span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                className="sr-only"
                onChange={(e) => handleFilePick(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Document Type
              </label>
              <select
                value={docForm.docType}
                onChange={(e) =>
                  setDocForm({ ...docForm, docType: e.target.value as ComplianceDocType })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {DOC_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Policy / Certificate Number
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.licenseMax}
                value={docForm.policyNumber}
                onChange={(e) => setDocForm({ ...docForm, policyNumber: e.target.value })}
                placeholder="e.g. GL-992041-A"
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Coverage Limit (ZAR)
              </label>
              <input
                type="number"
                min={0}
                step={50000}
                value={docForm.coverageLimit}
                onChange={(e) =>
                  setDocForm({ ...docForm, coverageLimit: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Expiration Date
              </label>
              <input
                type="date"
                value={docForm.expirationDate}
                onChange={(e) => setDocForm({ ...docForm, expirationDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Verification Status
              </label>
              <select
                value={docForm.complianceStatus}
                onChange={(e) =>
                  setDocForm({
                    ...docForm,
                    complianceStatus: e.target.value as ComplianceDocStatus,
                  })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="verified">Verified</option>
                <option value="pending-review">Pending Review</option>
                <option value="expired">Expired</option>
              </select>
            </div>

            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={docForm.syncParentCoi}
                  onChange={(e) =>
                    setDocForm({ ...docForm, syncParentCoi: e.target.checked })
                  }
                  className="rounded border-slate-300"
                />
                <span>Sync subcontractor COI status</span>
              </label>
            </div>
          </div>

          {docError && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {docError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setDocModalOpen(false)}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={docSaving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
            >
              {docSaving ? 'Uploading...' : 'Save Certificate'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Schedule Crew Dispatch Modal */}
      <Modal
        open={dispatchModalOpen}
        onClose={() => setDispatchModalOpen(false)}
        title={editingDispatch ? 'Update Crew Dispatch' : 'Schedule Subcontractor Dispatch'}
        subtitle="Assign trade crew dates, headcount, and jobsite scope"
      >
        <form onSubmit={handleDispatchSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subcontractor *
              </label>
              <select
                required
                disabled={Boolean(editingDispatch)}
                value={dispatchForm.subcontractorId}
                onChange={(e) =>
                  setDispatchForm({ ...dispatchForm, subcontractorId: e.target.value })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-60"
              >
                {subcontractors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.companyName} ({s.trade})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Active Jobsite *
              </label>
              <select
                required
                disabled={Boolean(editingDispatch)}
                value={dispatchForm.projectId}
                onChange={(e) =>
                  setDispatchForm({ ...dispatchForm, projectId: e.target.value })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-60"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} · {p.name}
                  </option>
                ))}
              </select>
            </div>

            {selectedDispatchSub && selectedDispatchSub.coiStatus !== 'verified' && (
              <div className="sm:col-span-2 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg px-3 py-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Compliance warning: {selectedDispatchSub.companyName} COI status is{' '}
                  <strong>{selectedDispatchSub.coiStatus}</strong>. Upload a renewed certificate before mobilization.
                </span>
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Assigned Scope / Task *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.scopeTaskMax}
                value={dispatchForm.scopeTask}
                onChange={(e) => setDispatchForm({ ...dispatchForm, scopeTask: e.target.value })}
                placeholder="e.g. Level 4 Steel Erection & Torque Verification"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Start Date
              </label>
              <input
                type="date"
                value={dispatchForm.shiftDate}
                onChange={(e) => setDispatchForm({ ...dispatchForm, shiftDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                End Date
              </label>
              <input
                type="date"
                value={dispatchForm.endDate}
                onChange={(e) => setDispatchForm({ ...dispatchForm, endDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Crew Headcount
              </label>
              <input
                type="number"
                min={1}
                value={dispatchForm.crewSize}
                onChange={(e) =>
                  setDispatchForm({ ...dispatchForm, crewSize: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Dispatch Status
              </label>
              <select
                value={dispatchForm.dispatchStatus}
                onChange={(e) =>
                  setDispatchForm({
                    ...dispatchForm,
                    dispatchStatus: e.target.value as DispatchStatus,
                  })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {DISPATCH_STATUSES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Site Logistics / Gate Notes
              </label>
              <textarea
                rows={2}
                maxLength={VALIDATION_LIMITS.dispatchNotesMax}
                value={dispatchForm.notes}
                onChange={(e) => setDispatchForm({ ...dispatchForm, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          {dispatchError && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {dispatchError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setDispatchModalOpen(false)}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={dispatchSaving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
            >
              {dispatchSaving
                ? 'Saving...'
                : editingDispatch
                  ? 'Save Dispatch'
                  : 'Confirm Dispatch'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteSubTarget)}
        onClose={() => setDeleteSubTarget(null)}
        onConfirm={async () => {
          if (!deleteSubTarget) return;
          setActionError(null);
          try {
            await onDeleteSubcontractor(deleteSubTarget.id);
            setDeleteSubTarget(null);
          } catch (err) {
            setActionError(
              err instanceof Error ? err.message : 'Unable to remove subcontractor.',
            );
            setDeleteSubTarget(null);
          }
        }}
        title="Remove Subcontractor"
        message={`Remove ${deleteSubTarget?.companyName ?? ''} from your trade directory?`}
        confirmLabel="Remove"
        destructive
      />

      <ConfirmDialog
        open={Boolean(deleteDocTarget)}
        onClose={() => setDeleteDocTarget(null)}
        onConfirm={async () => {
          if (!deleteDocTarget) return;
          setActionError(null);
          try {
            await onDeleteDocument(deleteDocTarget.id);
            await deleteComplianceFileBlob(deleteDocTarget.id);
            setDeleteDocTarget(null);
          } catch (err) {
            setActionError(
              err instanceof Error ? err.message : 'Unable to delete compliance document.',
            );
            setDeleteDocTarget(null);
          }
        }}
        title="Delete Compliance Document"
        message={`Remove ${deleteDocTarget?.fileName ?? ''} from the compliance vault?`}
        confirmLabel="Delete"
        destructive
      />

      <ConfirmDialog
        open={Boolean(deleteDispatchTarget)}
        onClose={() => setDeleteDispatchTarget(null)}
        onConfirm={async () => {
          if (!deleteDispatchTarget) return;
          setActionError(null);
          try {
            await onDeleteDispatch(deleteDispatchTarget.id);
            setDeleteDispatchTarget(null);
          } catch (err) {
            setActionError(
              err instanceof Error ? err.message : 'Unable to cancel crew dispatch.',
            );
            setDeleteDispatchTarget(null);
          }
        }}
        title="Cancel Crew Dispatch"
        message={`Delete dispatch "${deleteDispatchTarget?.scopeTask ?? ''}"?`}
        confirmLabel="Delete Dispatch"
        destructive
      />
    </div>
  );
}
