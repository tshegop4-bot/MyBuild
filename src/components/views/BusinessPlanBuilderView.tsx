import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  FilePlus2,
  FileText,
  Landmark,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  BusinessPlan,
  BusinessPlanHorizon,
  BusinessPlanStatus,
  BusinessPlanType,
  Company,
  CompanyDirector,
  ConstructionProject,
  formatCurrency,
  LeadDeal,
  TenderComplianceProfile,
  VALIDATION_LIMITS,
} from '../../types/crm';
import {
  BusinessPlanDraftResponse,
  generateBusinessPlanDraft,
} from '../../services/businessPlanApi';
import { BrandMark } from '../BrandMark';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

type BuilderTab = 'strategy' | 'operations' | 'financials' | 'milestones' | 'preview';
type DraftableSection = Exclude<
  keyof BusinessPlanDraftResponse,
  never
>;

interface BusinessPlanBuilderViewProps {
  company: Company;
  businessPlans: BusinessPlan[];
  projects: ConstructionProject[];
  leads: LeadDeal[];
  tenderProfiles: TenderComplianceProfile[];
  companyDirectors: CompanyDirector[];
  onSavePlan: (
    data: Omit<BusinessPlan, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<string>;
  onDeletePlan: (planId: string) => Promise<void>;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
}

type PlanDraftForm = Omit<BusinessPlan, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>;

const PLAN_TYPE_LABELS: Record<BusinessPlanType, string> = {
  'annual-growth': 'Annual Growth Plan',
  'bank-funding': 'Bank / Development Funding',
  'tender-expansion': 'Public Tender Expansion',
  'cidb-upgrade': 'CIDB Grade Upgrade',
  custom: 'Custom Plan',
};

const STATUS_LABELS: Record<BusinessPlanStatus, string> = {
  draft: 'Draft',
  'in-review': 'In Review',
  approved: 'Approved',
};

const TEMPLATE_PRESETS: Array<{
  type: BusinessPlanType;
  title: string;
  subtitle: string;
  horizon: BusinessPlanHorizon;
  icon: React.ComponentType<{ className?: string }>;
  defaultMarginPct: number;
  growthRate: number;
  fundingFactor: number;
  milestones: string[];
}> = [
  {
    type: 'annual-growth',
    title: 'Annual Growth Plan',
    subtitle: 'Align revenue targets, pipeline conversion, crew capacity, and margins for the year.',
    horizon: '3-year',
    icon: TrendingUp,
    defaultMarginPct: 22,
    growthRate: 1.25,
    fundingFactor: 0,
    milestones: [
      'Q1 | Complete statutory compliance renewals (SARS TCS, COIDA, UIF)',
      'Q2 | Convert top 3 qualified pipeline bids into signed contracts',
      'Q3 | Expand preferred subcontractor panel with verified trade partners',
      'Q4 | Complete annual financial audit and finalize next year order book',
    ],
  },
  {
    type: 'bank-funding',
    title: 'Bank / Development Funding',
    subtitle: 'Structured lender-ready plan covering working capital, CapEx, break-even, and governance.',
    horizon: '3-year',
    icon: Landmark,
    defaultMarginPct: 24,
    growthRate: 1.3,
    fundingFactor: 0.2,
    milestones: [
      'Q1 | Finalize management accounts, cash flow forecast, and collateral schedule',
      'Q2 | Submit funding facility pack to commercial banking & DFI partners',
      'Q3 | Deploy approved working capital facility across active contracts',
      'Q4 | Achieve 100% debt-service covenant compliance on year-end close',
    ],
  },
  {
    type: 'cidb-upgrade',
    title: 'CIDB Grade Upgrade',
    subtitle: 'Roadmap to grow contract capacity, audited track record, and capital reserves for grading up.',
    horizon: '3-year',
    icon: FileText,
    defaultMarginPct: 23,
    growthRate: 1.4,
    fundingFactor: 0.15,
    milestones: [
      'Q1 | Audit largest completed project value & available capital against target CIDB grade',
      'Q2 | Secure joint-venture or subcontract track record on qualifying works',
      'Q3 | Compile verified completion certificates and audited financial statements',
      'Q4 | Submit CIDB upgrade application and confirm active CRS registration',
    ],
  },
  {
    type: 'tender-expansion',
    title: 'Public Tender Expansion',
    subtitle: 'Target municipal and provincial eTenders with full SBD readiness and delivery discipline.',
    horizon: '3-year',
    icon: FilePlus2,
    defaultMarginPct: 20,
    growthRate: 1.35,
    fundingFactor: 0.1,
    milestones: [
      'Q1 | Verify CSD, CIPC, CIDB, SARS TCS PIN, COIDA & Director IDs are current',
      'Q2 | Submit at least 6 qualified tenders across target provinces',
      'Q3 | Mobilize site supervision and local subcontractor participation plans',
      'Q4 | Reach 25%+ tender win rate and zero compliance disqualifications',
    ],
  },
];

interface MilestoneItem {
  done: boolean;
  period: string;
  text: string;
}

function parseMilestones(raw: string): MilestoneItem[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const doneMatch = line.match(/^\[(x|X| )\]\s*(.*)$/);
      const done = Boolean(doneMatch && doneMatch[1].toLowerCase() === 'x');
      const rest = doneMatch ? doneMatch[2] : line.replace(/^[-*]\s*/, '');
      const pipeIdx = rest.indexOf('|');
      if (pipeIdx > 0 && pipeIdx < 24) {
        return {
          done,
          period: rest.slice(0, pipeIdx).trim(),
          text: rest.slice(pipeIdx + 1).trim(),
        };
      }
      return { done, period: '', text: rest.trim() };
    });
}

function serializeMilestones(items: MilestoneItem[]): string {
  return items
    .map((m) => {
      const prefix = m.done ? '[x]' : '[ ]';
      return m.period ? `${prefix} ${m.period} | ${m.text}` : `${prefix} ${m.text}`;
    })
    .join('\n')
    .slice(0, VALIDATION_LIMITS.bpMilestonesMax);
}

function toFormFromPlan(plan: BusinessPlan): PlanDraftForm {
  return {
    title: plan.title,
    planType: plan.planType,
    status: plan.status,
    planningHorizon: plan.planningHorizon,
    targetYear: plan.targetYear,
    executiveSummary: plan.executiveSummary,
    companyOverview: plan.companyOverview,
    marketAnalysis: plan.marketAnalysis,
    servicesAndCompetitiveEdge: plan.servicesAndCompetitiveEdge,
    salesAndTenderStrategy: plan.salesAndTenderStrategy,
    operationsAndDelivery: plan.operationsAndDelivery,
    teamAndGovernance: plan.teamAndGovernance,
    riskAndCompliancePlan: plan.riskAndCompliancePlan,
    year1Revenue: plan.year1Revenue,
    year2Revenue: plan.year2Revenue,
    year3Revenue: plan.year3Revenue,
    grossMarginPct: plan.grossMarginPct,
    monthlyFixedOverhead: plan.monthlyFixedOverhead,
    startupOrCapexBudget: plan.startupOrCapexBudget,
    fundingRequired: plan.fundingRequired,
    workingCapitalMonths: plan.workingCapitalMonths,
    milestonesText: plan.milestonesText,
  };
}

function buildPlanFromTemplate(params: {
  template: (typeof TEMPLATE_PRESETS)[number];
  company: Company;
  projects: ConstructionProject[];
  leads: LeadDeal[];
  tenderProfile?: TenderComplianceProfile;
  directors: CompanyDirector[];
  customTitle?: string;
}): PlanDraftForm {
  const { template, company, projects, leads, tenderProfile, directors, customTitle } = params;
  const year = String(new Date().getFullYear());
  const activeBacklog = projects
    .filter((p) => p.status !== 'completed')
    .reduce((sum, p) => sum + (p.contractValue || 0), 0);
  const pipelineVal = leads
    .filter((l) => l.stage !== 'lost')
    .reduce((sum, l) => sum + (l.estimatedValue || 0), 0);
  const baseRev = Math.max(
    company.annualRevenueTarget || 0,
    activeBacklog + pipelineVal * 0.35,
    1000000,
  );
  const y1 = Math.round(baseRev / 10000) * 10000;
  const y2 = Math.round((y1 * template.growthRate) / 10000) * 10000;
  const y3 = Math.round((y2 * template.growthRate) / 10000) * 10000;
  const monthlyOverhead = Math.max(25000, Math.round((y1 * 0.1) / 12 / 1000) * 1000);
  const funding = template.fundingFactor > 0 ? Math.round((y1 * template.fundingFactor) / 10000) * 10000 : 0;

  const directorSummary = directors.length
    ? directors.map((d) => `${d.fullName} (${d.roleTitle || 'Director'}, ${d.shareholdingPct}%)`).join('; ')
    : 'Add company directors inside Company Profile to populate governance details automatically.';

  const cidbLine = tenderProfile?.cidbGrade
    ? `Active CIDB Grade: ${tenderProfile.cidbGrade}${tenderProfile.bbbeeLevel ? ` · B-BBEE Level ${tenderProfile.bbbeeLevel}` : ''}.`
    : 'Update CIDB grading and B-BBEE status in Company Profile.';

  return {
    title: customTitle?.trim() || `${company.name} — ${template.title} (${year})`,
    planType: template.type,
    status: 'draft',
    planningHorizon: template.horizon,
    targetYear: year,
    executiveSummary: `${company.name} operates in the ${company.region || 'regional'} construction market with a target Year 1 turnover of ${formatCurrency(y1)} and ${template.defaultMarginPct}% gross margin. This ${template.title.toLowerCase()} outlines revenue targets, execution capacity, compliance readiness, and capital allocation for ${year}.`,
    companyOverview: `Registered entity: ${company.name}${company.licenseNumber ? ` (Reg / License: ${company.licenseNumber})` : ''}. Operating region: ${company.region || 'South Africa'}. ${cidbLine}\nCurrent active project backlog stands at ${formatCurrency(activeBacklog)} across ${projects.length} tracked project(s), supported by ${formatCurrency(pipelineVal)} in active pipeline opportunities.`,
    marketAnalysis: '',
    servicesAndCompetitiveEdge: tenderProfile?.coreCapabilities
      ? `Core capabilities: ${tenderProfile.coreCapabilities}.`
      : '',
    salesAndTenderStrategy: '',
    operationsAndDelivery: '',
    teamAndGovernance: `Leadership & Shareholding: ${directorSummary}`,
    riskAndCompliancePlan: '',
    year1Revenue: y1,
    year2Revenue: y2,
    year3Revenue: y3,
    grossMarginPct: template.defaultMarginPct,
    monthlyFixedOverhead: monthlyOverhead,
    startupOrCapexBudget: Math.round(y1 * 0.05 / 10000) * 10000,
    fundingRequired: funding,
    workingCapitalMonths: 3,
    milestonesText: template.milestones.map((m) => `[ ] ${m}`).join('\n'),
  };
}

function buildMarkdownExport(company: Company, form: PlanDraftForm): string {
  const annualOverhead = form.monthlyFixedOverhead * 12;
  const rows = [
    { label: 'Year 1', rev: form.year1Revenue },
    { label: 'Year 2', rev: form.year2Revenue },
    { label: 'Year 3', rev: form.year3Revenue },
  ].map((r) => {
    const gp = r.rev * (form.grossMarginPct / 100);
    const net = gp - annualOverhead;
    return `| ${r.label} | ${formatCurrency(r.rev)} | ${formatCurrency(gp)} | ${formatCurrency(annualOverhead)} | ${formatCurrency(net)} |`;
  });

  return [
    `# ${form.title}`,
    `**Company:** ${company.name}  `,
    `**Plan Type:** ${PLAN_TYPE_LABELS[form.planType]} | **Horizon:** ${form.planningHorizon} | **Target Year:** ${form.targetYear} | **Status:** ${STATUS_LABELS[form.status]}`,
    '',
    '## 1. Executive Summary',
    form.executiveSummary || '_Not completed yet._',
    '',
    '## 2. Company Overview',
    form.companyOverview || '_Not completed yet._',
    '',
    '## 3. Market Analysis',
    form.marketAnalysis || '_Not completed yet._',
    '',
    '## 4. Services & Competitive Advantage',
    form.servicesAndCompetitiveEdge || '_Not completed yet._',
    '',
    '## 5. Sales & Tender Strategy',
    form.salesAndTenderStrategy || '_Not completed yet._',
    '',
    '## 6. Operations & Project Delivery',
    form.operationsAndDelivery || '_Not completed yet._',
    '',
    '## 7. Team & Governance',
    form.teamAndGovernance || '_Not completed yet._',
    '',
    '## 8. Risk & Compliance Plan',
    form.riskAndCompliancePlan || '_Not completed yet._',
    '',
    '## 9. Financial Projections (ZAR)',
    `| Period | Revenue | Gross Profit (${form.grossMarginPct}%) | Annual Overhead | Projected Net Profit |`,
    '| --- | ---: | ---: | ---: | ---: |',
    ...rows,
    '',
    `- **CapEx / Plant Budget:** ${formatCurrency(form.startupOrCapexBudget)}`,
    `- **Funding Required:** ${formatCurrency(form.fundingRequired)}`,
    `- **Working Capital Reserve (${form.workingCapitalMonths} months):** ${formatCurrency(form.monthlyFixedOverhead * form.workingCapitalMonths)}`,
    '',
    '## 10. Key Milestones',
    form.milestonesText || '_No milestones recorded yet._',
  ].join('\n');
}

function NarrativeField({
  label,
  hint,
  value,
  maxLength,
  rows = 5,
  generating,
  onGenerate,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  maxLength: number;
  rows?: number;
  generating: boolean;
  onGenerate: () => void;
  onChange: (next: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <label className="block text-sm font-semibold text-slate-900 dark:text-white">
            {label}
          </label>
          <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          disabled={generating}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 disabled:opacity-60 print:hidden"
        >
          <Sparkles className="w-3.5 h-3.5 bnb-text-primary" />
          <span>{generating ? 'Drafting...' : 'AI Draft'}</span>
        </button>
      </div>
      <textarea
        rows={rows}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`Write your ${label.toLowerCase()} or use AI Draft to generate a tailored starting point...`}
        className="w-full px-3.5 py-2.5 text-sm leading-relaxed bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
      />
      <p className="text-[11px] text-slate-400 dark:text-slate-500 text-right tabular-nums">
        {value.length} / {maxLength}
      </p>
    </div>
  );
}

export function BusinessPlanBuilderView({
  company,
  businessPlans,
  projects,
  leads,
  tenderProfiles,
  companyDirectors,
  onSavePlan,
  onDeletePlan,
  externalCreateOpen = false,
  onCloseExternalCreate,
}: BusinessPlanBuilderViewProps) {
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(
    businessPlans[0]?.id ?? null,
  );
  const [form, setForm] = useState<PlanDraftForm | null>(
    businessPlans[0] ? toFormFromPlan(businessPlans[0]) : null,
  );
  const [activeTab, setActiveTab] = useState<BuilderTab>('strategy');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [copiedPlan, setCopiedPlan] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<BusinessPlan | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [newPeriod, setNewPeriod] = useState('Q1');
  const [newMilestone, setNewMilestone] = useState('');

  useEffect(() => {
    if (externalCreateOpen) {
      setCreateOpen(true);
      onCloseExternalCreate?.();
    }
  }, [externalCreateOpen, onCloseExternalCreate]);

  // Keep selected plan aligned when workspace dataset reloads or switches company
  useEffect(() => {
    if (businessPlans.length === 0) {
      if (selectedPlanId !== null) {
        setSelectedPlanId(null);
        setForm(null);
        setDirty(false);
      }
      return;
    }
    const found = businessPlans.find((p) => p.id === selectedPlanId);
    if (!found) {
      setSelectedPlanId(businessPlans[0].id);
      setForm(toFormFromPlan(businessPlans[0]));
      setDirty(false);
    }
  }, [businessPlans, selectedPlanId]);

  const activePlan = useMemo(
    () => businessPlans.find((p) => p.id === selectedPlanId) ?? null,
    [businessPlans, selectedPlanId],
  );

  const primaryProfile = tenderProfiles[0];

  const completionPct = useMemo(() => {
    if (!form) return 0;
    const checks = [
      form.executiveSummary.trim().length > 20,
      form.companyOverview.trim().length > 20,
      form.marketAnalysis.trim().length > 20,
      form.servicesAndCompetitiveEdge.trim().length > 20,
      form.salesAndTenderStrategy.trim().length > 20,
      form.operationsAndDelivery.trim().length > 20,
      form.teamAndGovernance.trim().length > 20,
      form.riskAndCompliancePlan.trim().length > 20,
      form.year1Revenue > 0 && form.grossMarginPct > 0,
      form.milestonesText.trim().length > 10,
    ];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }, [form]);

  const financials = useMemo(() => {
    if (!form) return null;
    const annualOverhead = form.monthlyFixedOverhead * 12;
    const gmRatio = Math.max(0, Math.min(100, form.grossMarginPct)) / 100;
    const years = [
      { label: 'Year 1', revenue: form.year1Revenue },
      { label: 'Year 2', revenue: form.year2Revenue },
      { label: 'Year 3', revenue: form.year3Revenue },
    ].map((y) => {
      const grossProfit = y.revenue * gmRatio;
      const netProfit = grossProfit - annualOverhead;
      const netMarginPct = y.revenue > 0 ? (netProfit / y.revenue) * 100 : 0;
      return { ...y, grossProfit, overhead: annualOverhead, netProfit, netMarginPct };
    });
    const breakEvenAnnual = gmRatio > 0 ? annualOverhead / gmRatio : 0;
    const workingCapReserve = form.monthlyFixedOverhead * form.workingCapitalMonths;
    const totalCapitalNeed = form.startupOrCapexBudget + workingCapReserve;
    const fundingGap = Math.max(0, totalCapitalNeed - form.fundingRequired);
    const maxBarValue = Math.max(...years.map((y) => Math.max(y.revenue, Math.abs(y.netProfit))), 1);
    return {
      annualOverhead,
      years,
      breakEvenAnnual,
      workingCapReserve,
      totalCapitalNeed,
      fundingGap,
      maxBarValue,
    };
  }, [form]);

  const milestones = useMemo(
    () => (form ? parseMilestones(form.milestonesText) : []),
    [form],
  );

  const updateField = <K extends keyof PlanDraftForm>(key: K, value: PlanDraftForm[K]) => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
    setDirty(true);
    setFeedback(null);
  };

  const handleSelectPlan = (planId: string) => {
    const next = businessPlans.find((p) => p.id === planId);
    if (!next) return;
    setSelectedPlanId(next.id);
    setForm(toFormFromPlan(next));
    setDirty(false);
    setError(null);
    setFeedback(null);
  };

  const handleCreateFromTemplate = async (template: (typeof TEMPLATE_PRESETS)[number]) => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const newForm = buildPlanFromTemplate({
        template,
        company,
        projects,
        leads,
        tenderProfile: primaryProfile,
        directors: companyDirectors,
        customTitle,
      });
      const id = await onSavePlan(newForm);
      setSelectedPlanId(id);
      setForm(newForm);
      setDirty(false);
      setCreateOpen(false);
      setCustomTitle('');
      setActiveTab('strategy');
      setFeedback('New business plan created and pre-filled from your workspace.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create business plan.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!form) return;
    if (form.title.trim().length < 2) {
      setError('Plan title must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const id = await onSavePlan(form, activePlan?.id);
      setSelectedPlanId(id);
      setDirty(false);
      setFeedback('Business plan saved to your company workspace.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save business plan.');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    if (!form) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const copy: PlanDraftForm = {
        ...form,
        title: `${form.title} (Copy)`.slice(0, VALIDATION_LIMITS.titleMax),
        status: 'draft',
      };
      const id = await onSavePlan(copy);
      setSelectedPlanId(id);
      setForm(copy);
      setDirty(false);
      setFeedback('Duplicated business plan as a new draft.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to duplicate business plan.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await onDeletePlan(deleteTarget.id);
      setDeleteTarget(null);
      setFeedback('Business plan deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete business plan.');
    } finally {
      setDeleting(false);
    }
  };

  const handleAiGenerate = async (sectionOnly?: DraftableSection) => {
    if (!form) return;
    setGeneratingKey(sectionOnly || 'all');
    setError(null);
    setFeedback(null);
    try {
      const activeBacklog = projects
        .filter((p) => p.status !== 'completed')
        .reduce((sum, p) => sum + (p.contractValue || 0), 0);
      const pipelineValue = leads
        .filter((l) => l.stage !== 'lost')
        .reduce((sum, l) => sum + (l.estimatedValue || 0), 0);

      const draft = await generateBusinessPlanDraft({
        planTitle: form.title,
        planType: form.planType,
        planningHorizon: form.planningHorizon,
        targetYear: form.targetYear,
        companyContext: {
          name: company.name,
          licenseNumber: company.licenseNumber,
          region: company.region,
          annualRevenueTarget: company.annualRevenueTarget,
          cidbGrade: primaryProfile?.cidbGrade || '',
          bbbeeLevel: primaryProfile?.bbbeeLevel || '',
          csdStatus: primaryProfile?.csdStatus || '',
          coreCapabilities: primaryProfile?.coreCapabilities || '',
          directors: companyDirectors.map((d) => ({
            fullName: d.fullName,
            roleTitle: d.roleTitle,
            shareholdingPct: d.shareholdingPct,
          })),
          activeProjectsCount: projects.length,
          activeBacklogValue: activeBacklog,
          pipelineValue,
        },
        financialInputs: {
          currency: 'ZAR',
          year1Revenue: form.year1Revenue,
          year2Revenue: form.year2Revenue,
          year3Revenue: form.year3Revenue,
          grossMarginPct: form.grossMarginPct,
          monthlyFixedOverhead: form.monthlyFixedOverhead,
          startupOrCapexBudget: form.startupOrCapexBudget,
          fundingRequired: form.fundingRequired,
          workingCapitalMonths: form.workingCapitalMonths,
        },
        sectionOnly,
      });

      setForm((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          executiveSummary: draft.executiveSummary ?? prev.executiveSummary,
          companyOverview: draft.companyOverview ?? prev.companyOverview,
          marketAnalysis: draft.marketAnalysis ?? prev.marketAnalysis,
          servicesAndCompetitiveEdge:
            draft.servicesAndCompetitiveEdge ?? prev.servicesAndCompetitiveEdge,
          salesAndTenderStrategy: draft.salesAndTenderStrategy ?? prev.salesAndTenderStrategy,
          operationsAndDelivery: draft.operationsAndDelivery ?? prev.operationsAndDelivery,
          teamAndGovernance: draft.teamAndGovernance ?? prev.teamAndGovernance,
          riskAndCompliancePlan: draft.riskAndCompliancePlan ?? prev.riskAndCompliancePlan,
          milestonesText: draft.milestonesText ?? prev.milestonesText,
        };
      });
      setDirty(true);
      setFeedback(
        sectionOnly
          ? 'Section drafted. Review and click Save Plan to keep your changes.'
          : 'Full business plan draft generated. Review each section and click Save Plan.',
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to draft business plan content right now.',
      );
    } finally {
      setGeneratingKey(null);
    }
  };

  const handleToggleMilestone = (index: number) => {
    if (!form) return;
    const next = milestones.map((m, i) => (i === index ? { ...m, done: !m.done } : m));
    updateField('milestonesText', serializeMilestones(next));
  };

  const handleRemoveMilestone = (index: number) => {
    if (!form) return;
    const next = milestones.filter((_, i) => i !== index);
    updateField('milestonesText', serializeMilestones(next));
  };

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || !newMilestone.trim()) return;
    const next = [
      ...milestones,
      { done: false, period: newPeriod.trim(), text: newMilestone.trim() },
    ];
    updateField('milestonesText', serializeMilestones(next));
    setNewMilestone('');
  };

  const handleDownloadMarkdown = () => {
    if (!form) return;
    const md = buildMarkdownExport(company, form);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${form.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyMarkdown = async () => {
    if (!form) return;
    try {
      await navigator.clipboard.writeText(buildMarkdownExport(company, form));
      setCopiedPlan(true);
      setTimeout(() => setCopiedPlan(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const tabs: { id: BuilderTab; label: string }[] = [
    { id: 'strategy', label: 'Overview & Strategy' },
    { id: 'operations', label: 'Operations & Risk' },
    { id: 'financials', label: 'Financial Model' },
    { id: 'milestones', label: `Milestones (${milestones.length})` },
    { id: 'preview', label: 'Preview & Export' },
  ];

  // Empty state: template launcher
  if (!form) {
    return (
      <div className="space-y-6 max-w-5xl">
        <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-2">
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Business Plan Builder
          </h2>
          <p className="text-sm text-stone-600 dark:text-slate-400 max-w-2xl leading-relaxed">
            Create lender-ready, tender-ready, and annual growth business plans pre-filled with{' '}
            <span className="font-medium text-slate-900 dark:text-white">{company.name}</span>’s
            live revenue target, active projects, CIDB/B-BBEE profile, and financial projections.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {TEMPLATE_PRESETS.map((tpl) => {
            const Icon = tpl.icon;
            return (
              <div
                key={tpl.type}
                className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-2.5">
                  <div className="w-10 h-10 rounded-lg bnb-bg-strip border border-stone-200 dark:border-[#2A3B2D] flex items-center justify-center">
                    <Icon className="w-5 h-5 bnb-text-primary" />
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    {tpl.title}
                  </h3>
                  <p className="text-xs text-stone-600 dark:text-slate-400 leading-relaxed">
                    {tpl.subtitle}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleCreateFromTemplate(tpl)}
                  className="bnb-btn-primary self-start inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{saving ? 'Creating...' : 'Start From Template'}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Plan Toolbar */}
      <section className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-5 space-y-4 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 min-w-0 flex-1">
            <select
              aria-label="Select saved business plan"
              value={activePlan?.id ?? ''}
              onChange={(e) => handleSelectPlan(e.target.value)}
              className="px-3 py-2 text-sm font-medium rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-950 text-slate-900 dark:text-white max-w-xs truncate"
            >
              {businessPlans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>

            <select
              aria-label="Plan status"
              value={form.status}
              onChange={(e) => updateField('status', e.target.value as BusinessPlanStatus)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            >
              <option value="draft">Draft</option>
              <option value="in-review">In Review</option>
              <option value="approved">Approved</option>
            </select>

            <div className="flex items-center gap-2 min-w-[140px]">
              <div className="flex-1 h-1.5 rounded-full bg-stone-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full transition-all"
                  style={{
                    width: `${completionPct}%`,
                    backgroundColor: 'var(--bnb-primary)',
                  }}
                />
              </div>
              <span className="text-xs font-mono text-stone-600 dark:text-slate-400 tabular-nums shrink-0">
                {completionPct}%
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleAiGenerate(undefined)}
              disabled={generatingKey !== null}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 bnb-text-primary" />
              <span>{generatingKey === 'all' ? 'Drafting Full Plan...' : 'Draft All with AI'}</span>
            </button>

            <button
              type="button"
              onClick={handleDuplicate}
              disabled={saving}
              title="Duplicate plan"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 disabled:opacity-60"
            >
              <Copy className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Duplicate</span>
            </button>

            {activePlan && (
              <button
                type="button"
                onClick={() => setDeleteTarget(activePlan)}
                title="Delete plan"
                className="inline-flex items-center justify-center p-2 rounded-lg border border-stone-200 dark:border-slate-700 text-stone-500 hover:text-red-600 hover:border-red-200 dark:hover:border-red-900"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={handleSave}
              disabled={saving || (!dirty && Boolean(activePlan))}
              className="bnb-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : dirty ? 'Save Plan *' : 'Saved'}</span>
            </button>
          </div>
        </div>

        {/* Plan Metadata Row */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-3 border-t border-stone-200 dark:border-slate-800">
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400 mb-1">
              Plan Title
            </label>
            <input
              type="text"
              maxLength={VALIDATION_LIMITS.titleMax}
              value={form.title}
              onChange={(e) => updateField('title', e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400 mb-1">
              Plan Type
            </label>
            <select
              value={form.planType}
              onChange={(e) => updateField('planType', e.target.value as BusinessPlanType)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            >
              {(Object.keys(PLAN_TYPE_LABELS) as BusinessPlanType[]).map((k) => (
                <option key={k} value={k}>
                  {PLAN_TYPE_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400 mb-1">
              Horizon
            </label>
            <select
              value={form.planningHorizon}
              onChange={(e) => updateField('planningHorizon', e.target.value as BusinessPlanHorizon)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            >
              <option value="1-year">1 Year</option>
              <option value="3-year">3 Years</option>
              <option value="5-year">5 Years</option>
            </select>
          </div>
          <div className="sm:col-span-1">
            <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400 mb-1">
              Year
            </label>
            <input
              type="text"
              maxLength={VALIDATION_LIMITS.bpTargetYearMax}
              value={form.targetYear}
              onChange={(e) => updateField('targetYear', e.target.value)}
              className="w-full px-2.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-stone-200 dark:border-slate-800">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bnb-btn-primary'
                  : 'text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {feedback && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 print:hidden"
        >
          {feedback}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs text-red-700 dark:text-red-300 print:hidden"
        >
          {error}
        </div>
      )}

      {/* TAB 1: Overview & Strategy */}
      {activeTab === 'strategy' && (
        <section className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <NarrativeField
            label="1. Executive Summary"
            hint="Concise snapshot of your mission, target contracts, financial headline, and capital ask."
            value={form.executiveSummary}
            maxLength={VALIDATION_LIMITS.bpNarrativeMax}
            generating={generatingKey === 'executiveSummary' || generatingKey === 'all'}
            onGenerate={() => handleAiGenerate('executiveSummary')}
            onChange={(v) => updateField('executiveSummary', v)}
          />
          <NarrativeField
            label="2. Company Overview"
            hint="Legal structure, registration/CIDB/B-BBEE profile, regions served, and current backlog."
            value={form.companyOverview}
            maxLength={VALIDATION_LIMITS.bpNarrativeMax}
            generating={generatingKey === 'companyOverview' || generatingKey === 'all'}
            onGenerate={() => handleAiGenerate('companyOverview')}
            onChange={(v) => updateField('companyOverview', v)}
          />
          <NarrativeField
            label="3. Market Analysis"
            hint="Target sectors (commercial, industrial, municipal), demand drivers, and competitor positioning."
            value={form.marketAnalysis}
            maxLength={VALIDATION_LIMITS.bpNarrativeMax}
            generating={generatingKey === 'marketAnalysis' || generatingKey === 'all'}
            onGenerate={() => handleAiGenerate('marketAnalysis')}
            onChange={(v) => updateField('marketAnalysis', v)}
          />
          <NarrativeField
            label="4. Services & Competitive Advantage"
            hint="Core construction trades, turnkey capabilities, quality standards, and differentiators."
            value={form.servicesAndCompetitiveEdge}
            maxLength={VALIDATION_LIMITS.bpNarrativeMax}
            generating={generatingKey === 'servicesAndCompetitiveEdge' || generatingKey === 'all'}
            onGenerate={() => handleAiGenerate('servicesAndCompetitiveEdge')}
            onChange={(v) => updateField('servicesAndCompetitiveEdge', v)}
          />
        </section>
      )}

      {/* TAB 2: Operations & Risk */}
      {activeTab === 'operations' && (
        <section className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <NarrativeField
            label="5. Sales & Tender Strategy"
            hint="How you source private leads and public eTenders, bidding discipline, and pricing approach."
            value={form.salesAndTenderStrategy}
            maxLength={VALIDATION_LIMITS.bpNarrativeMax}
            generating={generatingKey === 'salesAndTenderStrategy' || generatingKey === 'all'}
            onGenerate={() => handleAiGenerate('salesAndTenderStrategy')}
            onChange={(v) => updateField('salesAndTenderStrategy', v)}
          />
          <NarrativeField
            label="6. Operations & Project Delivery"
            hint="Site supervision, subcontractor management, plant/equipment, QA/QC, and cost control."
            value={form.operationsAndDelivery}
            maxLength={VALIDATION_LIMITS.bpNarrativeMax}
            generating={generatingKey === 'operationsAndDelivery' || generatingKey === 'all'}
            onGenerate={() => handleAiGenerate('operationsAndDelivery')}
            onChange={(v) => updateField('operationsAndDelivery', v)}
          />
          <NarrativeField
            label="7. Team & Governance"
            hint="Directors, shareholding, key site managers, quantity surveyors, and advisory support."
            value={form.teamAndGovernance}
            maxLength={VALIDATION_LIMITS.bpTeamRiskMax}
            rows={4}
            generating={generatingKey === 'teamAndGovernance' || generatingKey === 'all'}
            onGenerate={() => handleAiGenerate('teamAndGovernance')}
            onChange={(v) => updateField('teamAndGovernance', v)}
          />
          <NarrativeField
            label="8. Risk & Compliance Plan"
            hint="Cash flow, late-payment, safety/OHS, insurance/COI, SARS, COIDA, and material escalation mitigation."
            value={form.riskAndCompliancePlan}
            maxLength={VALIDATION_LIMITS.bpTeamRiskMax}
            rows={4}
            generating={generatingKey === 'riskAndCompliancePlan' || generatingKey === 'all'}
            onGenerate={() => handleAiGenerate('riskAndCompliancePlan')}
            onChange={(v) => updateField('riskAndCompliancePlan', v)}
          />
        </section>
      )}

      {/* TAB 3: Financial Model */}
      {activeTab === 'financials' && financials && (
        <div className="space-y-6">
          <section className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Financial Assumptions (ZAR)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Adjust projections to recalculate profit, break-even revenue, and capital buffer live
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { key: 'year1Revenue' as const, label: 'Year 1 Revenue', step: 50000 },
                { key: 'year2Revenue' as const, label: 'Year 2 Revenue', step: 50000 },
                { key: 'year3Revenue' as const, label: 'Year 3 Revenue', step: 50000 },
                { key: 'grossMarginPct' as const, label: 'Gross Margin (%)', step: 0.5, max: 100 },
                { key: 'monthlyFixedOverhead' as const, label: 'Monthly Fixed Overhead', step: 5000 },
                { key: 'startupOrCapexBudget' as const, label: 'CapEx / Plant Budget', step: 25000 },
                { key: 'fundingRequired' as const, label: 'External Funding Target', step: 25000 },
                { key: 'workingCapitalMonths' as const, label: 'Cash Reserve (Months)', step: 1, max: 36 },
              ].map((field) => (
                <div key={field.key}>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {field.label}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={field.max}
                    step={field.step}
                    value={form[field.key]}
                    onChange={(e) => {
                      const num = Math.max(0, Number(e.target.value) || 0);
                      updateField(
                        field.key,
                        field.max !== undefined ? Math.min(field.max, num) : num,
                      );
                    }}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Computed KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-stone-500 dark:text-slate-400">Year 1 Net Profit</p>
              <p
                className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                  financials.years[0].netProfit >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatCurrency(financials.years[0].netProfit)}
              </p>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {financials.years[0].netMarginPct.toFixed(1)}% net margin
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-stone-500 dark:text-slate-400">Break-Even Revenue / Yr</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatCurrency(financials.breakEvenAnnual)}
              </p>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {formatCurrency(financials.annualOverhead)} annual overhead
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-stone-500 dark:text-slate-400">Total Capital Requirement</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatCurrency(financials.totalCapitalNeed)}
              </p>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums">
                CapEx + {form.workingCapitalMonths} mo. reserve
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-5">
              <p className="text-xs text-stone-500 dark:text-slate-400">Funding Coverage Gap</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {financials.fundingGap > 0 ? formatCurrency(financials.fundingGap) : 'Covered'}
              </p>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5 tabular-nums">
                Target funding: {formatCurrency(form.fundingRequired)}
              </p>
            </div>
          </div>

          {/* Visual 3-Year Revenue & Profit Chart + Table */}
          <section className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                3-Year Revenue &amp; Profit Outlook
              </h3>
              <div className="flex items-center gap-4 text-xs text-stone-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm"
                    style={{ backgroundColor: 'var(--bnb-primary)' }}
                  />
                  Revenue
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm"
                    style={{ backgroundColor: 'var(--bnb-secondary)' }}
                  />
                  Net Profit
                </span>
              </div>
            </div>

            <div className="space-y-4">
              {financials.years.map((y) => {
                const revPct = Math.max(2, (y.revenue / financials.maxBarValue) * 100);
                const netPct = Math.max(2, (Math.max(0, y.netProfit) / financials.maxBarValue) * 100);
                return (
                  <div key={y.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className="text-slate-900 dark:text-white">{y.label}</span>
                      <span className="font-mono text-stone-600 dark:text-slate-400 tabular-nums">
                        {formatCurrency(y.revenue)} rev ·{' '}
                        <span
                          className={
                            y.netProfit >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {formatCurrency(y.netProfit)} net
                        </span>
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-3 rounded bg-stone-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded transition-all"
                          style={{ width: `${revPct}%`, backgroundColor: 'var(--bnb-primary)' }}
                        />
                      </div>
                      <div className="h-2.5 rounded bg-stone-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded transition-all"
                          style={{
                            width: y.netProfit >= 0 ? `${netPct}%` : '4%',
                            backgroundColor:
                              y.netProfit >= 0 ? 'var(--bnb-secondary)' : '#dc2626',
                          }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-slate-800 text-stone-500 dark:text-slate-400">
                    <th className="py-2 pr-4 font-semibold">Period</th>
                    <th className="py-2 px-4 font-semibold text-right">Revenue</th>
                    <th className="py-2 px-4 font-semibold text-right">Gross Profit</th>
                    <th className="py-2 px-4 font-semibold text-right">Annual Overhead</th>
                    <th className="py-2 pl-4 font-semibold text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-mono tabular-nums">
                  {financials.years.map((y) => (
                    <tr key={y.label}>
                      <td className="py-2.5 pr-4 font-sans font-medium text-slate-900 dark:text-white">
                        {y.label}
                      </td>
                      <td className="py-2.5 px-4 text-right">{formatCurrency(y.revenue)}</td>
                      <td className="py-2.5 px-4 text-right">{formatCurrency(y.grossProfit)}</td>
                      <td className="py-2.5 px-4 text-right">{formatCurrency(y.overhead)}</td>
                      <td
                        className={`py-2.5 pl-4 text-right font-semibold ${
                          y.netProfit >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatCurrency(y.netProfit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: Milestones */}
      {activeTab === 'milestones' && (
        <section className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Execution Milestones &amp; Deliverables
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Track quarterly targets for tender wins, funding milestones, and compliance upgrades
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleAiGenerate('milestonesText')}
              disabled={generatingKey !== null}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 hover:bg-stone-50 dark:hover:bg-slate-800 self-start sm:self-auto"
            >
              <Sparkles className="w-3.5 h-3.5 bnb-text-primary" />
              <span>{generatingKey === 'milestonesText' ? 'Drafting...' : 'AI Draft Roadmap'}</span>
            </button>
          </div>

          <form onSubmit={handleAddMilestone} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              maxLength={20}
              value={newPeriod}
              onChange={(e) => setNewPeriod(e.target.value)}
              placeholder="Q1 2026"
              className="sm:col-span-2 px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />
            <input
              type="text"
              value={newMilestone}
              onChange={(e) => setNewMilestone(e.target.value)}
              placeholder="e.g. Submit CIDB 6GB upgrade dossier"
              className="sm:col-span-8 px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />
            <button
              type="submit"
              className="sm:col-span-2 bnb-btn-primary inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </form>

          {milestones.length === 0 ? (
            <p className="text-xs text-stone-500 dark:text-slate-400 py-6 text-center">
              No milestones added yet. Add a quarterly target above or use AI Draft Roadmap.
            </p>
          ) : (
            <ul className="divide-y divide-stone-200 dark:divide-slate-800 border-t border-stone-200 dark:border-slate-800">
              {milestones.map((m, idx) => (
                <li key={`${idx}-${m.text}`} className="py-3 flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => handleToggleMilestone(idx)}
                    className="flex items-start gap-3 text-left flex-1 min-w-0"
                  >
                    {m.done ? (
                      <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 mt-0.5 text-stone-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      {m.period && (
                        <span className="font-mono text-[11px] font-semibold bnb-text-primary mr-2">
                          {m.period}
                        </span>
                      )}
                      <span
                        className={`text-sm ${
                          m.done
                            ? 'line-through text-stone-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {m.text}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveMilestone(idx)}
                    aria-label="Remove milestone"
                    className="p-1.5 text-stone-400 hover:text-red-600 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* TAB 5: Executive Preview & Export */}
      {activeTab === 'preview' && financials && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800"
            >
              {copiedPlan ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedPlan ? 'Copied Text' : 'Copy Full Plan'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .md</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="bnb-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save PDF</span>
            </button>
          </div>

          <article className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-8 sm:p-10 space-y-8 print:border-0 print:shadow-none print:p-0">
            <header className="pb-6 border-b-2 border-[var(--bnb-primary)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <BrandMark
                  className="w-11 h-11 shrink-0"
                  logoUrl={company.brandTheme?.logoUrl}
                  alt={company.name}
                />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider bnb-text-primary">
                    {company.name} · {PLAN_TYPE_LABELS[form.planType]}
                  </p>
                  <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                    {form.title}
                  </h2>
                </div>
              </div>
              <div className="text-xs text-stone-500 dark:text-slate-400 sm:text-right font-mono space-y-0.5">
                <p>Target Year: {form.targetYear}</p>
                <p>Horizon: {form.planningHorizon}</p>
                <p>Status: {STATUS_LABELS[form.status]}</p>
              </div>
            </header>

            {[
              { title: '1. Executive Summary', body: form.executiveSummary },
              { title: '2. Company Overview', body: form.companyOverview },
              { title: '3. Market Analysis', body: form.marketAnalysis },
              { title: '4. Services & Competitive Advantage', body: form.servicesAndCompetitiveEdge },
              { title: '5. Sales & Tender Strategy', body: form.salesAndTenderStrategy },
              { title: '6. Operations & Project Delivery', body: form.operationsAndDelivery },
              { title: '7. Team & Governance', body: form.teamAndGovernance },
              { title: '8. Risk & Compliance Plan', body: form.riskAndCompliancePlan },
            ].map((sec) => (
              <section key={sec.title} className="space-y-2 break-inside-avoid">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {sec.title}
                </h3>
                <p className="text-sm text-stone-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {sec.body.trim() || 'Not completed yet.'}
                </p>
              </section>
            ))}

            <section className="space-y-3 break-inside-avoid">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                9. Financial Projections (ZAR)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-t border-b border-stone-200 dark:border-slate-800">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-slate-800 text-stone-500 dark:text-slate-400">
                      <th className="py-2 pr-4 font-semibold">Period</th>
                      <th className="py-2 px-4 font-semibold text-right">Revenue</th>
                      <th className="py-2 px-4 font-semibold text-right">
                        Gross Profit ({form.grossMarginPct}%)
                      </th>
                      <th className="py-2 px-4 font-semibold text-right">Annual Overhead</th>
                      <th className="py-2 pl-4 font-semibold text-right">Net Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-mono tabular-nums">
                    {financials.years.map((y) => (
                      <tr key={y.label}>
                        <td className="py-2 pr-4 font-sans font-medium">{y.label}</td>
                        <td className="py-2 px-4 text-right">{formatCurrency(y.revenue)}</td>
                        <td className="py-2 px-4 text-right">{formatCurrency(y.grossProfit)}</td>
                        <td className="py-2 px-4 text-right">{formatCurrency(y.overhead)}</td>
                        <td className="py-2 pl-4 text-right font-semibold">
                          {formatCurrency(y.netProfit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-stone-600 dark:text-slate-400 font-mono">
                Break-Even: {formatCurrency(financials.breakEvenAnnual)}/yr · CapEx:{' '}
                {formatCurrency(form.startupOrCapexBudget)} · Funding Target:{' '}
                {formatCurrency(form.fundingRequired)} · Reserve ({form.workingCapitalMonths} mo):{' '}
                {formatCurrency(financials.workingCapReserve)}
              </p>
            </section>

            {milestones.length > 0 && (
              <section className="space-y-2 break-inside-avoid">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  10. Key Milestones
                </h3>
                <ul className="space-y-1.5 text-sm text-stone-700 dark:text-slate-300">
                  {milestones.map((m, idx) => (
                    <li key={`${idx}-${m.text}`}>
                      <span className="font-mono text-xs mr-2">{m.done ? '[x]' : '[ ]'}</span>
                      {m.period && <strong className="mr-1.5">{m.period}:</strong>}
                      <span>{m.text}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </article>
        </div>
      )}

      {/* Create New Plan Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Business Plan"
        subtitle="Choose a construction template pre-filled with your company's live workspace metrics."
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Optional Custom Title
            </label>
            <input
              type="text"
              maxLength={VALIDATION_LIMITS.titleMax}
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder={`e.g. ${company.name} — 2026 Growth Plan`}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {TEMPLATE_PRESETS.map((tpl) => {
              const Icon = tpl.icon;
              return (
                <button
                  key={tpl.type}
                  type="button"
                  disabled={saving}
                  onClick={() => handleCreateFromTemplate(tpl)}
                  className="text-left p-4 rounded-xl border border-stone-200 dark:border-slate-800 hover:border-[var(--bnb-primary)] hover:bg-stone-50 dark:hover:bg-slate-800/60 transition-colors space-y-1.5 disabled:opacity-60"
                >
                  <Icon className="w-4 h-4 bnb-text-primary" />
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {tpl.title}
                  </p>
                  <p className="text-[11px] text-stone-500 dark:text-slate-400 leading-snug">
                    {tpl.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Business Plan"
        message={`Permanently delete "${deleteTarget?.title ?? ''}" from ${company.name}? This action cannot be undone.`}
        confirmLabel="Delete Plan"
        destructive
        busy={deleting}
      />
    </div>
  );
}
