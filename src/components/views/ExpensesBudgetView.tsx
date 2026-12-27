import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Download,
  Edit2,
  FileUp,
  Paperclip,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  UploadCloud,
  Wallet,
  X,
} from 'lucide-react';
import {
  ConstructionProject,
  EstimateBid,
  EXPENSE_CATEGORY_META,
  ExpenseCategory,
  ExpensePaymentStatus,
  formatCurrency,
  isoOffsetDate,
  ProjectBudget,
  ProjectExpense,
  Subcontractor,
  VALIDATION_LIMITS,
} from '../../types/crm';
import {
  deleteComplianceFileBlob,
  getComplianceFileBlob,
  storeComplianceFileBlob,
} from '../../services/fileVault';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';
import { StatusText } from '../ui/StatusText';

interface ExpensesBudgetViewProps {
  projects: ConstructionProject[];
  subcontractors: Subcontractor[];
  estimates: EstimateBid[];
  expenses: ProjectExpense[];
  budgets: ProjectBudget[];
  onSaveExpense: (
    data: Omit<ProjectExpense, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<string>;
  onUpdateExpensePaymentStatus: (
    expenseId: string,
    status: ExpensePaymentStatus,
  ) => Promise<void>;
  onDeleteExpense: (expenseId: string) => Promise<void>;
  onSaveBudget: (
    data: Omit<ProjectBudget, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => Promise<string>;
  onSyncProjectSpent: (projectId: string, actualSpendTotal: number) => Promise<void>;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
}

const CATEGORIES: ExpenseCategory[] = ['material', 'subcontractor', 'labor', 'equipment', 'overhead'];
const UNIT_PRESETS = ['bags', 'tons', 'm³', 'm²', 'sheets', 'lengths', 'units', 'hrs', 'days', 'lump sum'];

const PAYMENT_STATUS_META: Record<
  ExpensePaymentStatus,
  { label: string; tone: 'nominal' | 'warning' | 'danger' | 'neutral' }
> = {
  pending: { label: 'Pending', tone: 'warning' },
  approved: { label: 'Approved', tone: 'neutral' },
  paid: { label: 'Paid', tone: 'nominal' },
  disputed: { label: 'Disputed', tone: 'danger' },
};

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getCategoryBudget(budget: ProjectBudget | undefined, cat: ExpenseCategory): number {
  if (!budget) return 0;
  switch (cat) {
    case 'material':
      return budget.materialBudget;
    case 'subcontractor':
      return budget.subcontractorBudget;
    case 'labor':
      return budget.laborBudget;
    case 'equipment':
      return budget.equipmentBudget;
    case 'overhead':
      return budget.overheadBudget;
  }
}

export function ExpensesBudgetView({
  projects,
  subcontractors,
  estimates,
  expenses,
  budgets,
  onSaveExpense,
  onUpdateExpensePaymentStatus,
  onDeleteExpense,
  onSaveBudget,
  onSyncProjectSpent,
  externalCreateOpen,
  onCloseExternalCreate,
}: ExpensesBudgetViewProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [filterTab, setFilterTab] = useState<
    'all' | 'material' | 'subcontractor' | 'labor-equip' | 'pending' | 'paid' | 'disputed'
  >('all');
  const [search, setSearch] = useState('');
  const [vendorFilter, setVendorFilter] = useState<string>('');
  const [attachmentsOnly, setAttachmentsOnly] = useState(false);

  // Expense modal state
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ProjectExpense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectExpense | null>(null);
  const [manualTotalMode, setManualTotalMode] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [removeExistingAttachment, setRemoveExistingAttachment] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [savingExpense, setSavingExpense] = useState(false);
  const [expenseError, setExpenseError] = useState<string | null>(null);

  // Budget modal state
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [budgetProjectId, setBudgetProjectId] = useState<string>('');
  const [selectedEstimateId, setSelectedEstimateId] = useState<string>('');
  const [savingBudget, setSavingBudget] = useState(false);
  const [budgetError, setBudgetError] = useState<string | null>(null);

  // General actions state
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [syncingProject, setSyncingProject] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [expenseForm, setExpenseForm] = useState(() => ({
    projectId: '',
    category: 'material' as ExpenseCategory,
    description: '',
    vendorName: '',
    subcontractorId: '',
    invoiceNumber: '',
    expenseDate: isoOffsetDate(0),
    dueDate: isoOffsetDate(30),
    quantity: 1,
    unit: 'units',
    unitCost: 0,
    amount: 0,
    paymentStatus: 'pending' as ExpensePaymentStatus,
    notes: '',
  }));

  const [budgetForm, setBudgetForm] = useState({
    materialBudget: 0,
    subcontractorBudget: 0,
    laborBudget: 0,
    equipmentBudget: 0,
    overheadBudget: 0,
    contingencyPct: 10,
    sourceEstimateId: '',
    sourceEstimateCode: '',
    notes: '',
  });

  const isAllMode = selectedProjectId === 'all';

  const projectById = useMemo(() => {
    const map = new Map<string, ConstructionProject>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const budgetByProjectId = useMemo(() => {
    const map = new Map<string, ProjectBudget>();
    for (const b of budgets) map.set(b.projectId, b);
    return map;
  }, [budgets]);

  const subById = useMemo(() => {
    const map = new Map<string, Subcontractor>();
    for (const s of subcontractors) map.set(s.id, s);
    return map;
  }, [subcontractors]);

  const activeProject = useMemo(() => {
    if (isAllMode || projects.length === 0) return null;
    return projectById.get(selectedProjectId) || projects[0];
  }, [isAllMode, projects, projectById, selectedProjectId]);

  const activeBudget = activeProject ? budgetByProjectId.get(activeProject.id) : undefined;

  const scopedExpenses = useMemo(() => {
    const list = isAllMode
      ? expenses
      : expenses.filter((e) => e.projectId === activeProject?.id);
    return [...list].sort((a, b) => {
      const dateCmp = (b.expenseDate || '').localeCompare(a.expenseDate || '');
      if (dateCmp !== 0) return dateCmp;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [expenses, isAllMode, activeProject]);

  // Aggregate KPIs & Category Breakdown
  const summary = useMemo(() => {
    const actualByCategory: Record<ExpenseCategory, number> = {
      material: 0,
      subcontractor: 0,
      labor: 0,
      equipment: 0,
      overhead: 0,
    };
    let actualTotal = 0;
    let paidTotal = 0;
    let pendingAmount = 0;
    let invoiceCount = 0;
    let attachmentCount = 0;

    for (const e of scopedExpenses) {
      actualByCategory[e.category] += e.amount;
      actualTotal += e.amount;
      if (e.paymentStatus === 'paid') paidTotal += e.amount;
      if (e.paymentStatus === 'pending' || e.paymentStatus === 'approved') {
        pendingAmount += e.amount;
      }
      if (e.category === 'subcontractor' || e.invoiceNumber) invoiceCount += 1;
      if (e.hasAttachment) attachmentCount += 1;
    }

    const estimatedByCategory: Record<ExpenseCategory, number> = {
      material: 0,
      subcontractor: 0,
      labor: 0,
      equipment: 0,
      overhead: 0,
    };
    let estimatedTotal = 0;
    let hasConfiguredBudget = false;
    let contractFallbackTotal = 0;

    const targetProjects = isAllMode ? projects : activeProject ? [activeProject] : [];
    for (const p of targetProjects) {
      contractFallbackTotal += p.contractValue;
      const b = budgetByProjectId.get(p.id);
      if (b) {
        hasConfiguredBudget = true;
        estimatedByCategory.material += b.materialBudget;
        estimatedByCategory.subcontractor += b.subcontractorBudget;
        estimatedByCategory.labor += b.laborBudget;
        estimatedByCategory.equipment += b.equipmentBudget;
        estimatedByCategory.overhead += b.overheadBudget;
        estimatedTotal += b.totalEstimatedBudget;
      }
    }

    const effectiveBudget = hasConfiguredBudget ? estimatedTotal : 0;
    const variance = effectiveBudget - actualTotal;
    const utilizationPct =
      effectiveBudget > 0 ? Math.round((actualTotal / effectiveBudget) * 100) : 0;

    return {
      actualByCategory,
      estimatedByCategory,
      actualTotal,
      paidTotal,
      pendingAmount,
      invoiceCount,
      attachmentCount,
      effectiveBudget,
      hasConfiguredBudget,
      contractFallbackTotal,
      variance,
      utilizationPct,
    };
  }, [scopedExpenses, isAllMode, projects, activeProject, budgetByProjectId]);

  const portfolioRows = useMemo(() => {
    return projects.map((project) => {
      const pExpenses = expenses.filter((e) => e.projectId === project.id);
      const actual = pExpenses.reduce((acc, e) => acc + e.amount, 0);
      const pendingCount = pExpenses.filter(
        (e) => e.paymentStatus === 'pending' || e.paymentStatus === 'approved',
      ).length;
      const attachmentCount = pExpenses.filter((e) => e.hasAttachment).length;
      const budget = budgetByProjectId.get(project.id);
      const estimated = budget?.totalEstimatedBudget || 0;
      const variance = estimated > 0 ? estimated - actual : 0;
      const pctUsed = estimated > 0 ? Math.round((actual / estimated) * 100) : 0;
      return {
        project,
        budget,
        estimated,
        actual,
        variance,
        pctUsed,
        expenseCount: pExpenses.length,
        pendingCount,
        attachmentCount,
      };
    });
  }, [projects, expenses, budgetByProjectId]);

  const vendorBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        vendorName: string;
        subcontractorId: string;
        total: number;
        paid: number;
        pending: number;
        count: number;
      }
    >();
    for (const e of scopedExpenses) {
      const key = e.vendorName.trim().toLowerCase() || 'unknown';
      const existing = map.get(key) || {
        vendorName: e.vendorName,
        subcontractorId: e.subcontractorId,
        total: 0,
        paid: 0,
        pending: 0,
        count: 0,
      };
      existing.total += e.amount;
      if (e.paymentStatus === 'paid') existing.paid += e.amount;
      if (e.paymentStatus === 'pending' || e.paymentStatus === 'approved') {
        existing.pending += e.amount;
      }
      if (!existing.subcontractorId && e.subcontractorId) {
        existing.subcontractorId = e.subcontractorId;
      }
      existing.count += 1;
      map.set(key, existing);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [scopedExpenses]);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedExpenses.filter((e) => {
      if (filterTab === 'material' && e.category !== 'material') return false;
      if (filterTab === 'subcontractor' && e.category !== 'subcontractor') return false;
      if (filterTab === 'labor-equip' && e.category !== 'labor' && e.category !== 'equipment') {
        return false;
      }
      if (filterTab === 'pending' && e.paymentStatus !== 'pending' && e.paymentStatus !== 'approved') {
        return false;
      }
      if (filterTab === 'paid' && e.paymentStatus !== 'paid') return false;
      if (filterTab === 'disputed' && e.paymentStatus !== 'disputed') return false;
      if (attachmentsOnly && !e.hasAttachment) return false;
      if (vendorFilter && e.vendorName.toLowerCase() !== vendorFilter.toLowerCase()) return false;
      if (q) {
        const hay = `${e.description} ${e.vendorName} ${e.invoiceNumber} ${e.projectName} ${e.notes} ${EXPENSE_CATEGORY_META[e.category].label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedExpenses, filterTab, attachmentsOnly, vendorFilter, search]);

  const openCreateExpense = (categoryPreset: ExpenseCategory = 'material') => {
    if (projects.length === 0) return;
    const defaultProj = activeProject || projects[0];
    setEditingExpense(null);
    setSelectedFile(null);
    setRemoveExistingAttachment(false);
    setExpenseError(null);
    setManualTotalMode(categoryPreset === 'subcontractor');
    setExpenseForm({
      projectId: defaultProj.id,
      category: categoryPreset,
      description: '',
      vendorName: '',
      subcontractorId: '',
      invoiceNumber: '',
      expenseDate: isoOffsetDate(0),
      dueDate: isoOffsetDate(30),
      quantity: 1,
      unit: categoryPreset === 'material' ? 'bags' : 'lump sum',
      unitCost: 0,
      amount: 0,
      paymentStatus: 'pending',
      notes: '',
    });
    setExpenseModalOpen(true);
  };

  useEffect(() => {
    if (!externalCreateOpen || projects.length === 0) return;
    openCreateExpense('material');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalCreateOpen]);

  const openEditExpense = (item: ProjectExpense) => {
    setEditingExpense(item);
    setSelectedFile(null);
    setRemoveExistingAttachment(false);
    setExpenseError(null);
    const derived = Math.round(item.quantity * item.unitCost * 100) / 100;
    setManualTotalMode(item.category !== 'material' || Math.abs(derived - item.amount) > 0.01);
    setExpenseForm({
      projectId: item.projectId,
      category: item.category,
      description: item.description,
      vendorName: item.vendorName,
      subcontractorId: item.subcontractorId,
      invoiceNumber: item.invoiceNumber,
      expenseDate: item.expenseDate,
      dueDate: item.dueDate,
      quantity: item.quantity,
      unit: item.unit,
      unitCost: item.unitCost,
      amount: item.amount,
      paymentStatus: item.paymentStatus,
      notes: item.notes,
    });
    setExpenseModalOpen(true);
  };

  const closeExpenseModal = () => {
    setExpenseModalOpen(false);
    setEditingExpense(null);
    setSelectedFile(null);
    setRemoveExistingAttachment(false);
    onCloseExternalCreate?.();
  };

  const loadBudgetIntoForm = (projectId: string) => {
    const existing = budgetByProjectId.get(projectId);
    const proj = projectById.get(projectId);
    setBudgetProjectId(projectId);
    setBudgetError(null);
    if (existing) {
      setSelectedEstimateId(existing.sourceEstimateId || '');
      setBudgetForm({
        materialBudget: existing.materialBudget,
        subcontractorBudget: existing.subcontractorBudget,
        laborBudget: existing.laborBudget,
        equipmentBudget: existing.equipmentBudget,
        overheadBudget: existing.overheadBudget,
        contingencyPct: existing.contingencyPct,
        sourceEstimateId: existing.sourceEstimateId,
        sourceEstimateCode: existing.sourceEstimateCode,
        notes: existing.notes,
      });
    } else {
      const baseVal = proj?.contractValue || 0;
      setSelectedEstimateId('');
      setBudgetForm({
        materialBudget: Math.round(baseVal * 0.35),
        subcontractorBudget: Math.round(baseVal * 0.35),
        laborBudget: Math.round(baseVal * 0.15),
        equipmentBudget: Math.round(baseVal * 0.05),
        overheadBudget: Math.round(baseVal * 0.1),
        contingencyPct: 5,
        sourceEstimateId: '',
        sourceEstimateCode: '',
        notes: '',
      });
    }
  };

  const openBudgetModal = (targetProjectId?: string) => {
    const pid = targetProjectId || activeProject?.id || projects[0]?.id;
    if (!pid) return;
    loadBudgetIntoForm(pid);
    setBudgetModalOpen(true);
  };

  const handleApplyEstimate = (estId: string) => {
    setSelectedEstimateId(estId);
    const est = estimates.find((e) => e.id === estId);
    if (!est) return;
    const directSubtotal = est.laborCost + est.materialCost + est.subCost;
    const overheadAmt = Math.round(directSubtotal * (est.overheadPct / 100));
    setBudgetForm((prev) => ({
      ...prev,
      materialBudget: est.materialCost,
      subcontractorBudget: est.subCost,
      laborBudget: est.laborCost,
      equipmentBudget: 0,
      overheadBudget: overheadAmt,
      sourceEstimateId: est.id,
      sourceEstimateCode: est.estimateCode,
    }));
  };

  const handleFillFromContractValue = () => {
    const proj = projectById.get(budgetProjectId);
    if (!proj) return;
    const base = proj.contractValue;
    setSelectedEstimateId('');
    setBudgetForm((prev) => ({
      ...prev,
      materialBudget: Math.round(base * 0.35),
      subcontractorBudget: Math.round(base * 0.35),
      laborBudget: Math.round(base * 0.15),
      equipmentBudget: Math.round(base * 0.05),
      overheadBudget: Math.round(base * 0.1),
      sourceEstimateId: '',
      sourceEstimateCode: '',
    }));
  };

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setExpenseError('Invoice file must be 15 MB or smaller.');
      return;
    }
    setExpenseError(null);
    setSelectedFile(file);
    setRemoveExistingAttachment(false);
  };

  const computedLineTotal = Math.round((Number(expenseForm.quantity) || 0) * (Number(expenseForm.unitCost) || 0) * 100) / 100;
  const effectiveExpenseAmount = manualTotalMode ? Math.max(0, Number(expenseForm.amount) || 0) : computedLineTotal;

  const handleExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProject =
      (editingExpense ? projectById.get(editingExpense.projectId) : projectById.get(expenseForm.projectId)) ||
      activeProject ||
      projects[0];
    if (!targetProject) {
      setExpenseError('Please select a construction project.');
      return;
    }
    if (expenseForm.description.trim().length < VALIDATION_LIMITS.titleMin) {
      setExpenseError('Description must be at least 2 characters.');
      return;
    }
    if (expenseForm.vendorName.trim().length < 1) {
      setExpenseError('Supplier or subcontractor name is required.');
      return;
    }
    if (effectiveExpenseAmount <= 0) {
      setExpenseError('Total amount must be greater than zero.');
      return;
    }

    setSavingExpense(true);
    setExpenseError(null);
    try {
      let hasAttachment = Boolean(editingExpense?.hasAttachment && !removeExistingAttachment);
      let invoiceFileName = hasAttachment ? editingExpense?.invoiceFileName || '' : '';
      let invoiceFileSizeBytes = hasAttachment ? editingExpense?.invoiceFileSizeBytes || 0 : 0;
      let invoiceMimeType = hasAttachment ? editingExpense?.invoiceMimeType || '' : '';

      if (selectedFile) {
        hasAttachment = true;
        invoiceFileName = selectedFile.name;
        invoiceFileSizeBytes = selectedFile.size;
        invoiceMimeType = selectedFile.type || 'application/pdf';
      }

      const savedId = await onSaveExpense(
        {
          projectId: targetProject.id,
          projectName: targetProject.name,
          category: expenseForm.category,
          description: expenseForm.description.trim(),
          vendorName: expenseForm.vendorName.trim(),
          subcontractorId: expenseForm.category === 'subcontractor' ? expenseForm.subcontractorId : '',
          invoiceNumber: expenseForm.invoiceNumber.trim(),
          expenseDate: expenseForm.expenseDate,
          dueDate: expenseForm.dueDate,
          quantity: Math.max(0, Number(expenseForm.quantity) || 0),
          unit: expenseForm.unit.trim(),
          unitCost: Math.max(0, Number(expenseForm.unitCost) || 0),
          amount: effectiveExpenseAmount,
          paymentStatus: expenseForm.paymentStatus,
          notes: expenseForm.notes.trim(),
          hasAttachment,
          invoiceFileName,
          invoiceFileSizeBytes,
          invoiceMimeType,
        },
        editingExpense?.id,
      );

      if (selectedFile) {
        await storeComplianceFileBlob(savedId, selectedFile);
      } else if (removeExistingAttachment && editingExpense?.id) {
        await deleteComplianceFileBlob(editingExpense.id);
      }

      closeExpenseModal();
    } catch (err) {
      setExpenseError(err instanceof Error ? err.message : 'Unable to save expense record.');
    } finally {
      setSavingExpense(false);
    }
  };

  const handleBudgetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProject = projectById.get(budgetProjectId);
    if (!targetProject) {
      setBudgetError('Select a project to configure its budget.');
      return;
    }
    setSavingBudget(true);
    setBudgetError(null);
    try {
      const subtotal =
        (Number(budgetForm.materialBudget) || 0) +
        (Number(budgetForm.subcontractorBudget) || 0) +
        (Number(budgetForm.laborBudget) || 0) +
        (Number(budgetForm.equipmentBudget) || 0) +
        (Number(budgetForm.overheadBudget) || 0);
      const contingencyPct = Math.min(50, Math.max(0, Number(budgetForm.contingencyPct) || 0));
      await onSaveBudget({
        projectId: targetProject.id,
        projectName: targetProject.name,
        materialBudget: Math.max(0, Number(budgetForm.materialBudget) || 0),
        subcontractorBudget: Math.max(0, Number(budgetForm.subcontractorBudget) || 0),
        laborBudget: Math.max(0, Number(budgetForm.laborBudget) || 0),
        equipmentBudget: Math.max(0, Number(budgetForm.equipmentBudget) || 0),
        overheadBudget: Math.max(0, Number(budgetForm.overheadBudget) || 0),
        contingencyPct,
        totalEstimatedBudget: Math.round(subtotal * (1 + contingencyPct / 100)),
        sourceEstimateId: budgetForm.sourceEstimateId,
        sourceEstimateCode: budgetForm.sourceEstimateCode,
        notes: budgetForm.notes.trim(),
      });
      setBudgetModalOpen(false);
    } catch (err) {
      setBudgetError(err instanceof Error ? err.message : 'Unable to save project budget.');
    } finally {
      setSavingBudget(false);
    }
  };

  const handleDownloadAttachment = async (item: ProjectExpense) => {
    setActionError(null);
    try {
      const blob = await getComplianceFileBlob(item.id);
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = item.invoiceFileName || `invoice-${item.invoiceNumber || item.id}`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      const receipt = [
        'Build and Bloom Expense & Invoice Record',
        `Project: ${item.projectName}`,
        `Category: ${EXPENSE_CATEGORY_META[item.category].label}`,
        `Description: ${item.description}`,
        `Vendor / Subcontractor: ${item.vendorName}`,
        `Invoice #: ${item.invoiceNumber || 'N/A'}`,
        `Expense Date: ${item.expenseDate || 'N/A'}`,
        `Quantity: ${item.quantity} ${item.unit}`,
        `Unit Cost: ${formatCurrency(item.unitCost)}`,
        `Total Amount: ${formatCurrency(item.amount)}`,
        `Payment Status: ${item.paymentStatus}`,
        `Original File: ${item.invoiceFileName || 'Stored on uploading device'}`,
      ].join('\n');
      const fallback = new Blob([receipt], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(fallback);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(item.invoiceFileName || item.id).replace(/[^a-zA-Z0-9._-]/g, '_')}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to download invoice file.');
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Date',
      'Project',
      'Category',
      'Description',
      'Vendor',
      'Invoice Number',
      'Quantity',
      'Unit',
      'Unit Cost',
      'Total Amount',
      'Status',
      'Attachment',
    ];
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredExpenses.map((e) =>
      [
        e.expenseDate,
        e.projectName,
        EXPENSE_CATEGORY_META[e.category].shortLabel,
        e.description,
        e.vendorName,
        e.invoiceNumber,
        e.quantity,
        e.unit,
        e.unitCost,
        e.amount,
        e.paymentStatus,
        e.invoiceFileName || '',
      ]
        .map(escape)
        .join(','),
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `buildnbloom-expenses-${isAllMode ? 'all-projects' : activeProject?.projectCode || 'project'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSyncSpent = async () => {
    if (!activeProject || activeProject.status === 'completed') return;
    setSyncingProject(true);
    setActionError(null);
    try {
      await onSyncProjectSpent(activeProject.id, summary.actualTotal);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to sync spent to date.');
    } finally {
      setSyncingProject(false);
    }
  };

  const handleQuickStatusChange = async (item: ProjectExpense, nextStatus: ExpensePaymentStatus) => {
    if (nextStatus === item.paymentStatus) return;
    setUpdatingStatusId(item.id);
    setActionError(null);
    try {
      await onUpdateExpensePaymentStatus(item.id, nextStatus);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update payment status.');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  if (projects.length === 0) {
    return (
      <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-10 text-center space-y-2">
        <Wallet className="w-7 h-7 mx-auto text-stone-400" />
        <p className="text-sm font-medium text-slate-900 dark:text-stone-100">
          Create a project first to track budgets and expenses
        </p>
        <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
          Once a jobsite project is created, you can configure category budgets, log material purchases, attach subcontractor invoices, and monitor budget variance.
        </p>
      </div>
    );
  }

  const budgetSubtotalPreview =
    (Number(budgetForm.materialBudget) || 0) +
    (Number(budgetForm.subcontractorBudget) || 0) +
    (Number(budgetForm.laborBudget) || 0) +
    (Number(budgetForm.equipmentBudget) || 0) +
    (Number(budgetForm.overheadBudget) || 0);
  const budgetTotalPreview = Math.round(
    budgetSubtotalPreview * (1 + Math.min(50, Math.max(0, Number(budgetForm.contingencyPct) || 0)) / 100),
  );

  const showSyncButton =
    activeProject &&
    activeProject.status !== 'completed' &&
    Math.round(summary.actualTotal) !== Math.round(activeProject.spentToDate);

  const selectedSubForModal =
    expenseForm.category === 'subcontractor' ? subById.get(expenseForm.subcontractorId) : undefined;

  return (
    <div className="space-y-6">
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

      {/* Project Scope & Action Bar */}
      <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 min-w-0 flex-1">
          <label
            htmlFor="expense-project-select"
            className="text-xs font-medium text-stone-600 dark:text-stone-400 whitespace-nowrap"
          >
            Project Scope
          </label>
          <select
            id="expense-project-select"
            value={isAllMode ? 'all' : activeProject?.id || ''}
            onChange={(e) => {
              setSelectedProjectId(e.target.value);
              setVendorFilter('');
            }}
            className="w-full sm:max-w-md px-3 py-2 text-sm font-medium bnb-bg-strip border border-stone-200 dark:border-[#222C24] rounded-lg text-slate-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
          >
            <option value="all">
              All Projects ({expenses.length} entries across {projects.length} jobsites)
            </option>
            {projects.map((p) => {
              const count = expenses.filter((e) => e.projectId === p.id).length;
              return (
                <option key={p.id} value={p.id}>
                  {p.projectCode} — {p.name} ({count} entries)
                </option>
              );
            })}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {showSyncButton && (
            <button
              type="button"
              onClick={handleSyncSpent}
              disabled={syncingProject}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#222C24] text-slate-800 dark:text-stone-200 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingProject ? 'animate-spin' : ''}`} />
              <span>Sync Spend to Project</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openBudgetModal(activeProject?.id || projects[0]?.id)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#222C24] text-slate-800 dark:text-stone-200 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{activeBudget || isAllMode ? 'Edit Budget' : 'Set Budget'}</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateExpense('subcontractor')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#222C24] text-slate-800 dark:text-stone-200 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]"
          >
            <FileUp className="w-3.5 h-3.5" />
            <span>Attach Invoice</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateExpense('material')}
            className="bnb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Log Material Cost</span>
          </button>
        </div>
      </div>

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4 space-y-1.5">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            Estimated Budget
          </p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {summary.hasConfiguredBudget ? formatCurrency(summary.effectiveBudget) : 'Not Set'}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
            {summary.hasConfiguredBudget
              ? activeBudget?.sourceEstimateCode
                ? `Linked to ${activeBudget.sourceEstimateCode}`
                : activeBudget?.contingencyPct
                  ? `Incl. ${activeBudget.contingencyPct}% contingency`
                  : 'Category budget configured'
              : `Contract value: ${formatCurrency(summary.contractFallbackTotal)}`}
          </p>
        </div>

        <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4 space-y-1.5">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            Actual Spend Logged
          </p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {formatCurrency(summary.actualTotal)}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
            {formatCurrency(summary.paidTotal)} paid · {formatCurrency(summary.pendingAmount)} open
          </p>
        </div>

        <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4 space-y-1.5">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            Budget Variance
          </p>
          <p
            className={`font-mono text-2xl font-semibold tabular-nums ${
              !summary.hasConfiguredBudget
                ? 'text-slate-900 dark:text-white'
                : summary.variance < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {summary.hasConfiguredBudget
              ? `${summary.variance < 0 ? '-' : '+'}${formatCurrency(Math.abs(summary.variance))}`
              : '—'}
          </p>
          {summary.hasConfiguredBudget ? (
            <div className="space-y-1">
              <div className="h-1.5 w-full bg-stone-100 dark:bg-[#1A241C] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    summary.utilizationPct > 100
                      ? 'bg-red-500'
                      : summary.utilizationPct >= 85
                        ? 'bg-amber-500'
                        : 'bg-[var(--bnb-primary)] dark:bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, summary.utilizationPct)}%` }}
                />
              </div>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                {summary.utilizationPct}% of budget used
                {summary.variance < 0 ? ' · Over budget' : ' · Under budget'}
              </p>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openBudgetModal(activeProject?.id || projects[0]?.id)}
              className="text-xs font-medium bnb-text-primary hover:underline"
            >
              Configure project budget →
            </button>
          )}
        </div>

        <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4 space-y-1.5">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            Contractor Invoices & Files
          </p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {summary.invoiceCount}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums">
            {summary.attachmentCount} invoice file{summary.attachmentCount === 1 ? '' : 's'} attached
          </p>
        </div>
      </div>

      {/* Budget vs Actual Comparison Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                {isAllMode
                  ? 'Estimated Budget vs Actual Spend by Project'
                  : `Budget vs Actual Breakdown — ${activeProject?.projectCode}`}
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {isAllMode
                  ? 'Compare project budgets against logged material, subcontractor, labor, and plant costs'
                  : 'Category-level variance tracking against your saved project estimate'}
              </p>
            </div>
            {!isAllMode && activeProject && (
              <button
                type="button"
                onClick={() => openBudgetModal(activeProject.id)}
                className="text-xs font-medium bnb-text-primary hover:underline whitespace-nowrap"
              >
                {activeBudget ? 'Adjust Budget' : 'Set Category Budget'}
              </button>
            )}
          </div>

          {isAllMode ? (
            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-[#222C24] text-[11px] font-medium text-stone-500 dark:text-stone-400">
                    <th className="py-2.5 pr-3">Project</th>
                    <th className="py-2.5 px-3 text-right">Estimated</th>
                    <th className="py-2.5 px-3 text-right">Actual</th>
                    <th className="py-2.5 px-3 text-right">Variance</th>
                    <th className="py-2.5 pl-3 text-right">Utilization</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-[#1E2820] text-xs">
                  {portfolioRows.map((row) => {
                    const over = row.estimated > 0 && row.variance < 0;
                    return (
                      <tr
                        key={row.project.id}
                        className="hover:bg-[#F4F3EE]/60 dark:hover:bg-[#1A241C]/60 transition-colors"
                      >
                        <td className="py-3 pr-3">
                          <button
                            type="button"
                            onClick={() => setSelectedProjectId(row.project.id)}
                            className="text-left hover:underline"
                          >
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {row.project.name}
                            </p>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400 font-mono">
                              {row.project.projectCode} · {row.expenseCount} items
                              {row.pendingCount > 0 ? ` · ${row.pendingCount} open` : ''}
                            </p>
                          </button>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-stone-300">
                          {row.estimated > 0 ? (
                            formatCurrency(row.estimated)
                          ) : (
                            <button
                              type="button"
                              onClick={() => openBudgetModal(row.project.id)}
                              className="font-sans text-[11px] font-medium bnb-text-primary hover:underline"
                            >
                              Set Budget
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                          {formatCurrency(row.actual)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums font-medium ${
                            row.estimated <= 0
                              ? 'text-stone-400'
                              : over
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {row.estimated > 0
                            ? `${over ? '-' : '+'}${formatCurrency(Math.abs(row.variance))}`
                            : '—'}
                        </td>
                        <td className="py-3 pl-3 text-right">
                          {row.estimated > 0 ? (
                            <div className="inline-flex items-center gap-2">
                              <div className="w-16 h-1.5 bg-stone-100 dark:bg-[#1A241C] rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    row.pctUsed > 100
                                      ? 'bg-red-500'
                                      : row.pctUsed >= 85
                                        ? 'bg-amber-500'
                                        : 'bg-[var(--bnb-primary)] dark:bg-emerald-500'
                                  }`}
                                  style={{ width: `${Math.min(100, row.pctUsed)}%` }}
                                />
                              </div>
                              <span
                                className={`font-mono text-[11px] tabular-nums w-9 text-right ${
                                  over ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-stone-600 dark:text-stone-300'
                                }`}
                              >
                                {row.pctUsed}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-stone-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-4">
              {CATEGORIES.map((cat) => {
                const est = getCategoryBudget(activeBudget, cat);
                const act = summary.actualByCategory[cat];
                const diff = est - act;
                const pct = est > 0 ? Math.round((act / est) * 100) : act > 0 ? 100 : 0;
                const over = est > 0 && act > est;
                const meta = EXPENSE_CATEGORY_META[cat];
                return (
                  <div key={cat} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${meta.colorClass}`} />
                        <span className="font-medium text-slate-900 dark:text-stone-100">
                          {meta.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono tabular-nums text-[11px]">
                        <span className="text-stone-500 dark:text-stone-400">
                          Est {formatCurrency(est)}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          Act {formatCurrency(act)}
                        </span>
                        <span
                          className={`min-w-[84px] text-right font-medium ${
                            est === 0 && act === 0
                              ? 'text-stone-400'
                              : over
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {est > 0 ? `${diff < 0 ? '-' : '+'}${formatCurrency(Math.abs(diff))}` : 'No cap'}
                        </span>
                      </div>
                    </div>
                    <div className="h-2.5 w-full bg-stone-100 dark:bg-[#1A241C] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          over
                            ? 'bg-red-500'
                            : pct >= 85 && est > 0
                              ? 'bg-amber-500'
                              : meta.colorClass
                        }`}
                        style={{ width: `${est > 0 ? Math.min(100, pct) : act > 0 ? 100 : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}

              {activeBudget && activeBudget.contingencyPct > 0 && (
                <div className="pt-3 border-t border-stone-100 dark:border-[#1E2820] flex items-center justify-between text-xs text-stone-600 dark:text-stone-400">
                  <span>Contingency Reserve ({activeBudget.contingencyPct}%)</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-stone-100">
                    {formatCurrency(
                      activeBudget.totalEstimatedBudget -
                        (activeBudget.materialBudget +
                          activeBudget.subcontractorBudget +
                          activeBudget.laborBudget +
                          activeBudget.equipmentBudget +
                          activeBudget.overheadBudget),
                    )}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Vendor & Subcontractor Spend Summary */}
        <div className="lg:col-span-4 bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-5 flex flex-col space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Subcontractor & Vendor Spend
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Click a supplier or trade to filter invoices
              </p>
            </div>
            {vendorFilter && (
              <button
                type="button"
                onClick={() => setVendorFilter('')}
                className="text-[11px] font-medium text-stone-500 hover:underline whitespace-nowrap"
              >
                Clear
              </button>
            )}
          </div>

          {vendorBreakdown.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6 space-y-2 text-xs text-stone-500 dark:text-stone-400">
              <Receipt className="w-6 h-6 text-stone-400" />
              <p>No supplier or subcontractor invoices logged yet.</p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
              {vendorBreakdown.slice(0, 10).map((v) => {
                const sub = v.subcontractorId ? subById.get(v.subcontractorId) : undefined;
                const active = vendorFilter.toLowerCase() === v.vendorName.toLowerCase();
                return (
                  <button
                    key={v.vendorName}
                    type="button"
                    onClick={() =>
                      setVendorFilter((prev) =>
                        prev.toLowerCase() === v.vendorName.toLowerCase() ? '' : v.vendorName,
                      )
                    }
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      active
                        ? 'border-[var(--bnb-primary)] bg-[#F4F3EE] dark:bg-[#1A241C]'
                        : 'border-stone-200 dark:border-[#222C24] hover:bg-[#F4F3EE]/60 dark:hover:bg-[#1A241C]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {v.vendorName}
                        </p>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                          {v.count} entr{v.count === 1 ? 'y' : 'ies'}
                          {sub ? ` · ${sub.trade}` : ''}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                        {formatCurrency(v.total)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono tabular-nums">
                      <span className="text-emerald-700 dark:text-emerald-400">
                        Paid {formatCurrency(v.paid)}
                      </span>
                      {v.pending > 0 && (
                        <span className="text-amber-700 dark:text-amber-400">
                          Open {formatCurrency(v.pending)}
                        </span>
                      )}
                      {sub && sub.coiStatus !== 'verified' && (
                        <span className="font-sans text-red-600 dark:text-red-400 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          COI {sub.coiStatus}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Expense & Contractor Invoice Ledger */}
      <section className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-stone-200 dark:border-[#222C24] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Materials & Contractor Invoice Ledger
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {filteredExpenses.length} of {scopedExpenses.length} entries shown
                {vendorFilter ? ` · Filtered by ${vendorFilter}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredExpenses.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#222C24] text-slate-700 dark:text-stone-200 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C] disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'material', label: 'Materials' },
                  { id: 'subcontractor', label: 'Subcontractors' },
                  { id: 'labor-equip', label: 'Labor & Plant' },
                  { id: 'pending', label: 'Open' },
                  { id: 'paid', label: 'Paid' },
                  { id: 'disputed', label: 'Disputed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                    filterTab === tab.id
                      ? 'bnb-btn-primary border-transparent'
                      : 'border-stone-200 dark:border-[#222C24] text-stone-600 dark:text-stone-300 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-56 sm:flex-none">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search item, vendor, invoice #..."
                  aria-label="Search expenses"
                  className="w-full pl-8 pr-3 py-1.5 text-xs bnb-bg-strip border border-stone-200 dark:border-[#222C24] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-[#222C24] rounded-lg cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={attachmentsOnly}
                  onChange={(e) => setAttachmentsOnly(e.target.checked)}
                  className="accent-[#26532b] dark:accent-emerald-500"
                />
                <Paperclip className="w-3 h-3" />
                <span>With invoice file</span>
              </label>
            </div>
          </div>
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Receipt className="w-7 h-7 mx-auto text-stone-400" />
            <p className="text-sm font-medium text-slate-900 dark:text-stone-100">
              {scopedExpenses.length === 0
                ? 'No material costs or contractor invoices recorded yet'
                : 'No entries match your active filters'}
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
              Log material purchases with quantities and unit prices, or attach subcontractor invoices to track real spend against your estimated budget.
            </p>
            {scopedExpenses.length === 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => openCreateExpense('material')}
                  className="bnb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log Material Cost</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateExpense('subcontractor')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#222C24] text-slate-800 dark:text-stone-200 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Attach Contractor Invoice</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 dark:border-[#222C24] text-[11px] font-medium text-stone-500 dark:text-stone-400">
                  <th className="py-3 px-4 sm:px-5">Date / Inv #</th>
                  <th className="py-3 px-3">Item & Project</th>
                  <th className="py-3 px-3">Vendor / Trade</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Invoice File</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                  <th className="py-3 px-4 sm:px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-[#1E2820] text-xs">
                {filteredExpenses.map((item) => {
                  const sub = item.subcontractorId ? subById.get(item.subcontractorId) : undefined;
                  const meta = EXPENSE_CATEGORY_META[item.category];
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[#F4F3EE]/50 dark:hover:bg-[#1A241C]/50 transition-colors"
                    >
                      <td className="py-3 px-4 sm:px-5 whitespace-nowrap">
                        <p className="font-mono text-slate-900 dark:text-stone-100 tabular-nums">
                          {item.expenseDate || '—'}
                        </p>
                        {item.invoiceNumber && (
                          <p className="font-mono text-[11px] text-stone-500 dark:text-stone-400">
                            {item.invoiceNumber}
                          </p>
                        )}
                      </td>

                      <td className="py-3 px-3 min-w-[200px]">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {item.description}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-stone-500 dark:text-stone-400">
                          {isAllMode && (
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="w-3 h-3" />
                              {item.projectName}
                            </span>
                          )}
                          {item.category === 'material' && item.quantity > 0 && item.unitCost > 0 && (
                            <span className="font-mono tabular-nums">
                              {item.quantity} {item.unit} × {formatCurrency(item.unitCost)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <p className="font-medium text-slate-900 dark:text-stone-100">
                          {item.vendorName}
                        </p>
                        {sub && (
                          <p
                            className={`text-[10px] ${
                              sub.coiStatus !== 'verified'
                                ? 'text-red-600 dark:text-red-400 font-medium'
                                : 'text-stone-500 dark:text-stone-400'
                            }`}
                          >
                            {sub.trade} · COI {sub.coiStatus}
                          </p>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-stone-300">
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.colorClass}`} />
                          {meta.shortLabel}
                        </span>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        {item.hasAttachment ? (
                          <button
                            type="button"
                            onClick={() => handleDownloadAttachment(item)}
                            className="inline-flex items-center gap-1.5 text-[11px] font-medium bnb-text-primary hover:underline max-w-[160px]"
                            title={`Download ${item.invoiceFileName}`}
                          >
                            <Paperclip className="w-3 h-3 shrink-0" />
                            <span className="truncate">{item.invoiceFileName || 'Invoice'}</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-stone-400">None</span>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <select
                          aria-label={`Payment status for ${item.description}`}
                          value={item.paymentStatus}
                          disabled={updatingStatusId === item.id}
                          onChange={(e) =>
                            handleQuickStatusChange(item, e.target.value as ExpensePaymentStatus)
                          }
                          className="px-2 py-1 text-[11px] font-medium rounded-md border border-stone-200 dark:border-[#222C24] bnb-bg-strip text-slate-800 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)] disabled:opacity-50"
                        >
                          {(['pending', 'approved', 'paid', 'disputed'] as ExpensePaymentStatus[]).map(
                            (st) => (
                              <option key={st} value={st}>
                                {PAYMENT_STATUS_META[st].label}
                              </option>
                            ),
                          )}
                        </select>
                        <div className="sr-only">
                          <StatusText
                            label={PAYMENT_STATUS_META[item.paymentStatus].label}
                            tone={PAYMENT_STATUS_META[item.paymentStatus].tone}
                          />
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {formatCurrency(item.amount)}
                      </td>

                      <td className="py-3 px-4 sm:px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditExpense(item)}
                            aria-label={`Edit ${item.description}`}
                            className="p-1.5 rounded-lg border border-stone-200 dark:border-[#222C24] text-stone-600 dark:text-stone-300 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            aria-label={`Delete ${item.description}`}
                            className="p-1.5 rounded-lg text-stone-500 hover:text-red-600 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
      </section>

      {/* Add / Edit Expense & Contractor Invoice Modal */}
      <Modal
        open={expenseModalOpen}
        onClose={closeExpenseModal}
        title={
          editingExpense
            ? 'Edit Expense / Invoice'
            : expenseForm.category === 'subcontractor'
              ? 'Attach Contractor Invoice'
              : 'Log Project Expense / Material Cost'
        }
        subtitle="Track materials, subcontractor invoices, labor, equipment, and site overhead"
      >
        <form onSubmit={handleExpenseSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cost Category *
              </label>
              <select
                value={expenseForm.category}
                onChange={(e) => {
                  const nextCat = e.target.value as ExpenseCategory;
                  setExpenseForm((prev) => ({
                    ...prev,
                    category: nextCat,
                    unit: nextCat === 'material' ? (prev.unit === 'lump sum' ? 'bags' : prev.unit) : 'lump sum',
                    subcontractorId: nextCat === 'subcontractor' ? prev.subcontractorId : '',
                  }));
                  if (nextCat === 'subcontractor') setManualTotalMode(true);
                }}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {EXPENSE_CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Project *
              </label>
              <select
                value={editingExpense ? editingExpense.projectId : expenseForm.projectId}
                disabled={Boolean(editingExpense)}
                onChange={(e) => setExpenseForm((prev) => ({ ...prev, projectId: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-60"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Description / Line Item *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.titleMax}
                value={expenseForm.description}
                onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })}
                placeholder={
                  expenseForm.category === 'material'
                    ? 'e.g. Ready-mix concrete 30MPa or Portland cement'
                    : 'e.g. Structural steel erection — Progress claim #2'
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            {expenseForm.category === 'subcontractor' && subcontractors.length > 0 && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Link Directory Subcontractor
                </label>
                <select
                  value={expenseForm.subcontractorId}
                  onChange={(e) => {
                    const subId = e.target.value;
                    const sub = subById.get(subId);
                    setExpenseForm((prev) => ({
                      ...prev,
                      subcontractorId: subId,
                      vendorName: sub ? sub.companyName : prev.vendorName,
                    }));
                  }}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="">Custom / unlisted contractor</option>
                  {subcontractors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.companyName} ({s.trade} · COI {s.coiStatus})
                    </option>
                  ))}
                </select>
                {selectedSubForModal && selectedSubForModal.coiStatus !== 'verified' && (
                  <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Note: {selectedSubForModal.companyName}&apos;s COI status is{' '}
                      <strong>{selectedSubForModal.coiStatus}</strong>. Verify insurance before approving payment.
                    </span>
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Supplier / Contractor Name *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.orgNameMax}
                value={expenseForm.vendorName}
                onChange={(e) => setExpenseForm({ ...expenseForm, vendorName: e.target.value })}
                placeholder="e.g. BuildMart Hardware or Apex Steel"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Invoice / Reference #
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.invoiceNumberMax}
                value={expenseForm.invoiceNumber}
                onChange={(e) => setExpenseForm({ ...expenseForm, invoiceNumber: e.target.value })}
                placeholder="e.g. INV-2026-0418"
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            {/* Quantity / Unit / Unit Cost Breakdown */}
            <div className="sm:col-span-2 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Cost Calculation
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={manualTotalMode}
                    onChange={(e) => {
                      const nextManual = e.target.checked;
                      setManualTotalMode(nextManual);
                      if (nextManual && expenseForm.amount <= 0) {
                        setExpenseForm((prev) => ({ ...prev, amount: computedLineTotal }));
                      }
                    }}
                    className="accent-[#26532b] dark:accent-emerald-500"
                  />
                  <span>Enter total directly (lump sum)</span>
                </label>
              </div>

              {!manualTotalMode ? (
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Quantity</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={expenseForm.quantity}
                      onChange={(e) =>
                        setExpenseForm({ ...expenseForm, quantity: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full px-2.5 py-1.5 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Unit</label>
                    <select
                      value={expenseForm.unit}
                      onChange={(e) => setExpenseForm({ ...expenseForm, unit: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      {UNIT_PRESETS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Unit Cost</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={expenseForm.unitCost}
                      onChange={(e) =>
                        setExpenseForm({ ...expenseForm, unitCost: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full px-2.5 py-1.5 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Total Invoice Amount *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={expenseForm.amount}
                    onChange={(e) =>
                      setExpenseForm({ ...expenseForm, amount: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Recorded Expense Total</span>
                <span className="font-mono text-base font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatCurrency(effectiveExpenseAmount)}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Expense / Invoice Date
              </label>
              <input
                type="date"
                value={expenseForm.expenseDate}
                onChange={(e) => setExpenseForm({ ...expenseForm, expenseDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Payment Status
              </label>
              <select
                value={expenseForm.paymentStatus}
                onChange={(e) =>
                  setExpenseForm({
                    ...expenseForm,
                    paymentStatus: e.target.value as ExpensePaymentStatus,
                  })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="pending">Pending Review</option>
                <option value="approved">Approved for Payment</option>
                <option value="paid">Paid</option>
                <option value="disputed">Disputed / Hold</option>
              </select>
            </div>

            {/* Invoice File Attachment Dropzone */}
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Attach Contractor Invoice / Receipt (PDF, image, CSV, Excel)
              </label>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  handleFilePicked(e.dataTransfer.files?.[0] || null);
                }}
                className={`rounded-lg border border-dashed p-4 text-center transition-colors ${
                  dragOver
                    ? 'border-[var(--bnb-primary)] bg-[#F4F3EE] dark:bg-[#1A241C]'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40'
                }`}
              >
                {selectedFile ? (
                  <div className="flex items-center justify-between gap-3 text-left">
                    <div className="flex items-center gap-2 min-w-0">
                      <Paperclip className="w-4 h-4 bnb-text-primary shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                          {selectedFile.name}
                        </p>
                        <p className="text-[11px] text-stone-500 font-mono">
                          {formatFileSize(selectedFile.size)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedFile(null)}
                      className="p-1 text-stone-500 hover:text-red-600"
                      aria-label="Remove selected file"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : editingExpense?.hasAttachment && !removeExistingAttachment ? (
                  <div className="flex items-center justify-between gap-3 text-left">
                    <div className="flex items-center gap-2 min-w-0">
                      <Paperclip className="w-4 h-4 bnb-text-primary shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                          {editingExpense.invoiceFileName}
                        </p>
                        <p className="text-[11px] text-stone-500 font-mono">
                          Attached · {formatFileSize(editingExpense.invoiceFileSizeBytes)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRemoveExistingAttachment(true)}
                      className="text-[11px] text-red-600 dark:text-red-400 font-medium hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <label className="cursor-pointer flex flex-col items-center gap-1.5">
                    <UploadCloud className="w-5 h-5 text-stone-400" />
                    <span className="text-xs text-slate-700 dark:text-slate-300">
                      Drop invoice file here or <span className="underline bnb-text-primary">browse</span>
                    </span>
                    <span className="text-[11px] text-stone-500">
                      Stored locally on this device for fast offline preview; metadata syncs to Firestore (max 15 MB)
                    </span>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx"
                      className="sr-only"
                      onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
                    />
                  </label>
                )}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Notes / Cost Code
              </label>
              <textarea
                rows={2}
                maxLength={VALIDATION_LIMITS.milestoneNotesMax}
                value={expenseForm.notes}
                onChange={(e) => setExpenseForm({ ...expenseForm, notes: e.target.value })}
                placeholder="Delivery docket number, phase/cost code, or payment terms..."
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg resize-y"
              />
            </div>
          </div>

          {expenseError && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {expenseError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={closeExpenseModal}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingExpense}
              className="bnb-btn-primary px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              {savingExpense ? 'Saving...' : editingExpense ? 'Save Changes' : 'Save Expense'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Project Estimated Budget Configuration Modal */}
      <Modal
        open={budgetModalOpen}
        onClose={() => setBudgetModalOpen(false)}
        title="Configure Project Estimated Budget"
        subtitle="Set category targets to compare against actual material costs and contractor invoices"
      >
        <form onSubmit={handleBudgetSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Project
            </label>
            <select
              value={budgetProjectId}
              onChange={(e) => loadBudgetIntoForm(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectCode} — {p.name} ({formatCurrency(p.contractValue)})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <div className="flex-1">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Import baseline from saved Estimate / Bid
              </label>
              <select
                value={selectedEstimateId}
                onChange={(e) => handleApplyEstimate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="">Choose an estimate...</option>
                {estimates.map((est) => (
                  <option key={est.id} value={est.id}>
                    {est.estimateCode} — {est.title} ({formatCurrency(est.totalAmount)})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleFillFromContractValue}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Auto-split Contract
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Materials & Supplies Budget
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={budgetForm.materialBudget}
                onChange={(e) =>
                  setBudgetForm({ ...budgetForm, materialBudget: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subcontractors Budget
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={budgetForm.subcontractorBudget}
                onChange={(e) =>
                  setBudgetForm({
                    ...budgetForm,
                    subcontractorBudget: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Direct Labor Budget
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={budgetForm.laborBudget}
                onChange={(e) =>
                  setBudgetForm({ ...budgetForm, laborBudget: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Equipment & Plant Budget
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={budgetForm.equipmentBudget}
                onChange={(e) =>
                  setBudgetForm({ ...budgetForm, equipmentBudget: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Site Overhead & Fees
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={budgetForm.overheadBudget}
                onChange={(e) =>
                  setBudgetForm({ ...budgetForm, overheadBudget: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Contingency Reserve (%)
              </label>
              <input
                type="number"
                min={0}
                max={50}
                step="0.5"
                value={budgetForm.contingencyPct}
                onChange={(e) =>
                  setBudgetForm({
                    ...budgetForm,
                    contingencyPct: Math.min(50, Math.max(0, Number(e.target.value) || 0)),
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 p-3 rounded-lg border border-stone-200 dark:border-[#222C24] bnb-bg-strip flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700 dark:text-stone-300">
                Total Estimated Budget (incl. contingency)
              </span>
              <span className="font-mono text-base font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatCurrency(budgetTotalPreview)}
              </span>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Budget Notes
              </label>
              <textarea
                rows={2}
                maxLength={VALIDATION_LIMITS.budgetNotesMax}
                value={budgetForm.notes}
                onChange={(e) => setBudgetForm({ ...budgetForm, notes: e.target.value })}
                placeholder="Assumptions, escalation allowances, or client variation references..."
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg resize-y"
              />
            </div>
          </div>

          {budgetError && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {budgetError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setBudgetModalOpen(false)}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingBudget}
              className="bnb-btn-primary px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              {savingBudget ? 'Saving...' : 'Save Budget'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setActionError(null);
          try {
            await onDeleteExpense(deleteTarget.id);
            await deleteComplianceFileBlob(deleteTarget.id);
            setDeleteTarget(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Unable to delete expense.');
            setDeleteTarget(null);
          }
        }}
        title="Delete Expense Record"
        message={`Remove "${deleteTarget?.description ?? ''}" (${deleteTarget ? formatCurrency(deleteTarget.amount) : ''}) from ${deleteTarget?.projectName ?? 'this project'}?`}
        confirmLabel="Delete Expense"
        destructive
      />
    </div>
  );
}
