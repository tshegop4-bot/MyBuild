import React from 'react';
import { ArrowUpRight, Bell, Database, Plus, ShieldAlert } from 'lucide-react';
import {
  Company,
  CompanyDirector,
  ConstructionProject,
  FieldLog,
  formatCurrency,
  LeadDeal,
  LeadStage,
  MANDATORY_COMPLIANCE_DOCS,
  matchMandatoryDoc,
  MILESTONE_PHASE_META,
  ProjectBudget,
  ProjectExpense,
  ProjectMilestone,
  Subcontractor,
  TenderOpportunity,
  TenderVaultDocument,
  WorkspaceSection,
} from '../../types/crm';
import { StatusText } from '../ui/StatusText';

interface OverviewViewProps {
  company: Company;
  projects: ConstructionProject[];
  leads: LeadDeal[];
  subcontractors: Subcontractor[];
  dailyLogs: FieldLog[];
  tenderOpportunities: TenderOpportunity[];
  tenderDocs?: TenderVaultDocument[];
  companyDirectors?: CompanyDirector[];
  projectMilestones?: ProjectMilestone[];
  projectExpenses?: ProjectExpense[];
  projectBudgets?: ProjectBudget[];
  loading: boolean;
  seeding: boolean;
  onSeedDemo: () => void;
  onNavigate: (section: WorkspaceSection) => void;
  onOpenNewLead: () => void;
  onOpenNewProject: () => void;
}

const STAGE_LABELS: { key: LeadStage; label: string }[] = [
  { key: 'inquiry', label: 'Inquiry' },
  { key: 'site-walk', label: 'Site Walk' },
  { key: 'estimating', label: 'Estimating' },
  { key: 'bid-submitted', label: 'Bid Submitted' },
  { key: 'won', label: 'Awarded' },
];

export function OverviewView({
  company,
  projects,
  leads,
  subcontractors,
  dailyLogs,
  tenderOpportunities,
  tenderDocs = [],
  companyDirectors = [],
  projectMilestones = [],
  projectExpenses = [],
  projectBudgets = [],
  loading,
  seeding,
  onSeedDemo,
  onNavigate,
  onOpenNewLead,
  onOpenNewProject,
}: OverviewViewProps) {
  const activeProjects = projects.filter((p) => p.status !== 'completed');
  const totalContractBacklog = activeProjects.reduce((acc, p) => acc + p.contractValue, 0);
  const totalSpent = activeProjects.reduce((acc, p) => acc + p.spentToDate, 0);

  const openLeads = leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
  const weightedPipeline = openLeads.reduce(
    (acc, l) => acc + l.estimatedValue * (l.probability / 100),
    0,
  );
  const openPipelineRaw = openLeads.reduce((acc, l) => acc + l.estimatedValue, 0);

  const openFieldItems = dailyLogs.filter((d) => d.status !== 'resolved');
  const pendingCoImpact = openFieldItems.reduce((acc, d) => acc + d.impactAmount, 0);

  const verifiedSubs = subcontractors.filter((s) => s.coiStatus === 'verified').length;
  const expiringOrExpired = subcontractors.filter((s) => s.coiStatus !== 'verified').length;

  const urgentTenders = tenderOpportunities.filter((t) => {
    if (!t.reminderEnabled || t.workflowStatus === 'submitted-portal' || t.workflowStatus === 'declined') {
      return false;
    }
    if (!/^\d{4}-\d{2}-\d{2}/.test(t.closingDate)) return false;
    const diffDays = Math.ceil(
      (new Date(`${t.closingDate.slice(0, 10)}T23:59:59`).getTime() - Date.now()) / 86_400_000,
    );
    return diffDays >= 0 && diffDays <= t.reminderLeadDays;
  });

  const missingMandatoryDocs = MANDATORY_COMPLIANCE_DOCS.filter(
    (req) => !matchMandatoryDoc(req, tenderDocs),
  );

  const upcomingMilestones = projectMilestones
    .filter((m) => m.status !== 'completed' && m.progressPct < 100)
    .sort((a, b) => (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31'))
    .slice(0, 5);

  const totalEstimatedBudget = projectBudgets.reduce((acc, b) => acc + b.totalEstimatedBudget, 0);
  const totalActualExpenses = projectExpenses.reduce((acc, e) => acc + e.amount, 0);
  const openInvoicesCount = projectExpenses.filter(
    (e) => e.paymentStatus === 'pending' || e.paymentStatus === 'approved',
  ).length;
  const budgetUtilizationPct =
    totalEstimatedBudget > 0 ? Math.round((totalActualExpenses / totalEstimatedBudget) * 100) : 0;

  const isEmpty =
    !loading &&
    projects.length === 0 &&
    leads.length === 0 &&
    subcontractors.length === 0 &&
    dailyLogs.length === 0 &&
    tenderOpportunities.length === 0;

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Empty / First-Run Onboarding Banner */}
      {isEmpty && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-2xl">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Your {company.name} workspace is ready
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Start by adding your first construction bid or active jobsite, or populate a sample commercial construction portfolio to explore the workflow immediately.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {!company.seededDemo && (
              <button
                type="button"
                onClick={onSeedDemo}
                disabled={seeding}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <Database className="w-4 h-4 bnb-text-primary" />
                <span>{seeding ? 'Loading Sample Data...' : 'Load Sample Dataset'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenNewLead}
              className="bnb-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add First Bid Lead</span>
            </button>
          </div>
        </div>
      )}

      {/* Tender Closing Alert Strip */}
      {urgentTenders.length > 0 && (
        <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-950 dark:text-amber-200">
            <Bell className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <span>
              <strong>{urgentTenders.length} public tender{urgentTenders.length > 1 ? 's' : ''}</strong> closing within reminder window ({urgentTenders[0].referenceCode} · closes {urgentTenders[0].closingDate})
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tenders')}
            className="text-xs font-semibold text-amber-900 dark:text-amber-300 hover:underline whitespace-nowrap shrink-0"
          >
            Open Tender Intelligence
          </button>
        </div>
      )}

      {/* Mandatory Company Profile Compliance Strip */}
      {(missingMandatoryDocs.length > 0 || companyDirectors.length === 0) && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Company Profile Compliance ({MANDATORY_COMPLIANCE_DOCS.length - missingMandatoryDocs.length}/{MANDATORY_COMPLIANCE_DOCS.length}):</strong>{' '}
              {missingMandatoryDocs.length > 0
                ? `Missing ${missingMandatoryDocs.map((m) => m.shortLabel).join(', ')}.`
                : 'Capture director details to complete onboarding.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('company-profile')}
            className="text-xs font-semibold bnb-text-primary hover:underline whitespace-nowrap shrink-0"
          >
            Complete Company Profile
          </button>
        </div>
      )}

      {/* 4-Column KPI Row */}
      <section aria-label="Key performance metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active Contract Backlog
          </p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {formatCurrency(totalContractBacklog)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {activeProjects.length} active jobsites · {formatCurrency(totalSpent)} billed
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Weighted Bid Pipeline
          </p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {formatCurrency(weightedPipeline)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {openLeads.length} open bids · {formatCurrency(openPipelineRaw)} gross
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Open Field RFIs & COs
          </p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {openFieldItems.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {formatCurrency(pendingCoImpact)} potential cost exposure
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Subcontractor COI Status
          </p>
          <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {verifiedSubs} / {subcontractors.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {expiringOrExpired > 0
              ? `${expiringOrExpired} requiring insurance review`
              : 'All tracked COIs verified'}
          </p>
        </div>
      </section>

      {/* Main Split: Active Jobsites Table + Bid Stage Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Active Jobsites
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Budget utilization and schedule completion across current builds
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onOpenNewProject}
                className="text-xs font-medium bnb-text-primary hover:underline whitespace-nowrap shrink-0"
              >
                + New Project
              </button>
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
              >
                <span>View all</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {projects.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm text-slate-600 dark:text-slate-400">No projects created yet.</p>
              <button
                type="button"
                onClick={onOpenNewProject}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900"
              >
                Create First Jobsite
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-6">Project</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Contract</th>
                    <th className="py-3 px-4 text-right">Spent</th>
                    <th className="py-3 px-6 text-right">Progress</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {projects.slice(0, 6).map((p) => (
                    <tr
                      key={p.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="py-3 px-6">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {p.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{p.projectCode}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{p.clientName}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusText
                          label={
                            p.status === 'precon'
                              ? 'Preconstruction'
                              : p.status === 'active'
                                ? 'Active Build'
                                : p.status === 'inspection'
                                  ? 'Inspection'
                                  : p.status === 'punchlist'
                                    ? 'Punchlist'
                                    : 'Completed'
                          }
                          tone={
                            p.status === 'completed'
                              ? 'locked'
                              : p.status === 'inspection' || p.status === 'punchlist'
                                ? 'warning'
                                : 'nominal'
                          }
                        />
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatCurrency(p.contractValue)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatCurrency(p.spentToDate)}
                      </td>
                      <td className="py-3 px-6 text-right font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                        {p.progressPct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Pipeline Stage Breakdown */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Bid Pipeline by Stage
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('pipeline')}
                className="text-xs font-medium bnb-text-primary hover:underline whitespace-nowrap shrink-0"
              >
                Open CRM
              </button>
            </div>

            <div className="space-y-3">
              {STAGE_LABELS.map((stage) => {
                const items = leads.filter((l) => l.stage === stage.key);
                const sum = items.reduce((acc, l) => acc + l.estimatedValue, 0);
                const maxStage = Math.max(
                  1,
                  ...STAGE_LABELS.map((s) =>
                    leads
                      .filter((l) => l.stage === s.key)
                      .reduce((acc, l) => acc + l.estimatedValue, 0),
                  ),
                );
                const pct = Math.round((sum / maxStage) * 100);
                return (
                  <div key={stage.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {stage.label} ({items.length})
                      </span>
                      <span className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatCurrency(sum)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: 'var(--bnb-primary)' }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Annual Revenue Target</span>
            <span className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
              {formatCurrency(company.annualRevenueTarget)}
            </span>
          </div>
        </div>
      </div>

      {/* Recent Field Logs & RFIs */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Recent Field Logs & RFIs
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Latest superintendent logs, safety reports, and cost-impacting RFIs
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('field-logs')}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            <span>Field Logs</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {dailyLogs.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
            No field logs recorded yet. Create a project first, then submit daily field reports or RFIs.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {dailyLogs.slice(0, 5).map((log) => (
              <div
                key={log.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">{log.logDate}</span>
                    <span aria-hidden="true">·</span>
                    <span>{log.projectName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="uppercase tracking-wide font-medium">{log.logType}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {log.title}
                  </p>
                </div>
                <div className="flex items-center gap-5 shrink-0">
                  {log.impactAmount !== 0 && (
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                      {formatCurrency(log.impactAmount)}
                    </span>
                  )}
                  <StatusText
                    label={
                      log.status === 'open'
                        ? 'Open'
                        : log.status === 'in-review'
                          ? 'In Review'
                          : 'Resolved'
                    }
                    tone={
                      log.status === 'resolved'
                        ? 'nominal'
                        : log.status === 'in-review'
                          ? 'warning'
                          : 'danger'
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Upcoming Project Milestones */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Upcoming Phase Deadlines
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nearest open planning, foundation, framing, and finishing milestones
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('milestones')}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            <span>Milestone Tracker</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {upcomingMilestones.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
            No open milestone deadlines scheduled yet. Open the Milestone Tracker to add project phases and track completion.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {upcomingMilestones.map((m) => {
              const todayStr = new Date().toISOString().slice(0, 10);
              const isOverdue =
                m.status === 'delayed' ||
                (/^\d{4}-\d{2}-\d{2}/.test(m.dueDate) && m.dueDate.slice(0, 10) < todayStr);
              return (
                <div
                  key={m.id}
                  className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">{m.dueDate || 'Unscheduled'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{m.projectName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{MILESTONE_PHASE_META[m.phase]?.shortLabel || m.phase}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {m.title}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <div className="w-24 space-y-1">
                      <div className="flex justify-end font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                        {m.progressPct}%
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isOverdue ? 'bg-red-500' : 'bg-[var(--bnb-primary)] dark:bg-emerald-500'
                          }`}
                          style={{ width: `${m.progressPct}%` }}
                        />
                      </div>
                    </div>
                    <StatusText
                      label={isOverdue ? 'Overdue' : m.status === 'in-progress' ? 'In Progress' : 'Not Started'}
                      tone={isOverdue ? 'danger' : m.status === 'in-progress' ? 'nominal' : 'neutral'}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Budget vs Actual Spend Summary */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Budget vs Actual Spend
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Material purchases, subcontractor invoices, and project cost variance
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('expenses')}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            <span>Expenses &amp; Budget</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400">Estimated Budget</span>
            <p className="font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
              {totalEstimatedBudget > 0 ? formatCurrency(totalEstimatedBudget) : 'Not configured'}
            </p>
          </div>
          <div className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400">Actual Logged Spend</span>
            <p className="font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
              {formatCurrency(totalActualExpenses)}
            </p>
          </div>
          <div className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400">Open Contractor Invoices</span>
            <p className="font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
              {openInvoicesCount}
            </p>
          </div>
        </div>

        {totalEstimatedBudget > 0 && (
          <div className="space-y-1.5">
            <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  budgetUtilizationPct > 100
                    ? 'bg-red-500'
                    : budgetUtilizationPct >= 85
                      ? 'bg-amber-500'
                      : 'bg-[var(--bnb-primary)] dark:bg-emerald-500'
                }`}
                style={{ width: `${Math.min(100, budgetUtilizationPct)}%` }}
              />
            </div>
            <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {budgetUtilizationPct}% of total estimated budget used
              {totalActualExpenses > totalEstimatedBudget ? ' · Over budget' : ''}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
