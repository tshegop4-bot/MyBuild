import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Edit2, Plus, Search, Trash2 } from 'lucide-react';
import {
  formatCurrency,
  isoOffsetDate,
  LeadDeal,
  LeadStage,
  ProjectType,
  VALIDATION_LIMITS,
} from '../../types/crm';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { StatusText } from '../ui/StatusText';

interface PipelineViewProps {
  leads: LeadDeal[];
  onSaveLead: (
    data: Omit<LeadDeal, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<void>;
  onUpdateStage: (leadId: string, stage: LeadStage, probability: number) => Promise<void>;
  onDeleteLead: (leadId: string) => Promise<void>;
  onConvertToProject: (lead: LeadDeal) => void;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
}

const STAGES: { key: LeadStage; label: string; defaultProb: number }[] = [
  { key: 'inquiry', label: 'Inquiry', defaultProb: 15 },
  { key: 'site-walk', label: 'Site Walk', defaultProb: 35 },
  { key: 'estimating', label: 'Estimating', defaultProb: 50 },
  { key: 'bid-submitted', label: 'Bid Submitted', defaultProb: 65 },
  { key: 'won', label: 'Won', defaultProb: 100 },
  { key: 'lost', label: 'Lost', defaultProb: 0 },
];

const PROJECT_TYPES: ProjectType[] = [
  'Commercial',
  'Industrial',
  'Tenant Improvement',
  'Civic',
  'Residential',
];

const createEmptyForm = () => ({
  title: '',
  clientName: '',
  contactEmail: '',
  contactPhone: '',
  projectType: 'Commercial' as ProjectType,
  stage: 'inquiry' as LeadStage,
  estimatedValue: 500000,
  probability: 25,
  targetCloseDate: isoOffsetDate(60),
  notes: '',
});

export function PipelineView({
  leads,
  onSaveLead,
  onUpdateStage,
  onDeleteLead,
  onConvertToProject,
  externalCreateOpen,
  onCloseExternalCreate,
}: PipelineViewProps) {
  const [viewMode, setViewMode] = useState<'board' | 'table'>('board');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [editing, setEditing] = useState<LeadDeal | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(createEmptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<LeadDeal | null>(null);
  const [terminalStageTarget, setTerminalStageTarget] = useState<{
    lead: LeadDeal;
    stage: 'won' | 'lost';
  } | null>(null);

  const isDialogOpen = modalOpen || Boolean(externalCreateOpen);

  useEffect(() => {
    if (externalCreateOpen) {
      setEditing(null);
      setForm(createEmptyForm());
      setFormError(null);
    }
  }, [externalCreateOpen]);

  const openCreate = () => {
    setEditing(null);
    setForm(createEmptyForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (lead: LeadDeal) => {
    setEditing(lead);
    setForm({
      title: lead.title,
      clientName: lead.clientName,
      contactEmail: lead.contactEmail,
      contactPhone: lead.contactPhone,
      projectType: lead.projectType,
      stage: lead.stage,
      estimatedValue: lead.estimatedValue,
      probability: lead.probability,
      targetCloseDate: lead.targetCloseDate,
      notes: lead.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditing(null);
    onCloseExternalCreate?.();
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (typeFilter !== 'all' && l.projectType !== typeFilter) return false;
      if (!q) return true;
      return (
        l.title.toLowerCase().includes(q) ||
        l.clientName.toLowerCase().includes(q) ||
        l.projectType.toLowerCase().includes(q)
      );
    });
  }, [leads, search, typeFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.title.trim().length < VALIDATION_LIMITS.titleMin) {
      setFormError('Opportunity title must be at least 2 characters.');
      return;
    }
    if (form.clientName.trim().length < VALIDATION_LIMITS.orgNameMin) {
      setFormError('Client name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSaveLead(form, editing?.id);
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save deal.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStageChange = async (lead: LeadDeal, nextStage: LeadStage) => {
    if (nextStage === 'won' || nextStage === 'lost') {
      setTerminalStageTarget({ lead, stage: nextStage });
      return;
    }
    const prob = STAGES.find((s) => s.key === nextStage)?.defaultProb ?? lead.probability;
    setActionError(null);
    try {
      await onUpdateStage(lead.id, nextStage, prob);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update pipeline stage.');
    }
  };

  const isTerminal = (stage: LeadStage) => stage === 'won' || stage === 'lost';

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

      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative w-full sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search bids or clients..."
              aria-label="Search bids or clients"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by project sector"
            className="w-full sm:w-auto px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="all">All Sectors</option>
            {PROJECT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'board'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Stage Board
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Table View
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] sm:min-h-0 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New Bid Opportunity</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No bid opportunities match your filter
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track incoming RFP invitations, site walks, and submitted construction bids here.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900"
          >
            Add Bid Opportunity
          </button>
        </div>
      ) : viewMode === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-4 items-start">
          {STAGES.map((stage) => {
            const stageDeals = filtered.filter((l) => l.stage === stage.key);
            const stageTotal = stageDeals.reduce((acc, d) => acc + d.estimatedValue, 0);
            return (
              <div
                key={stage.key}
                className="bg-slate-100/70 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-3"
              >
                <div className="px-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {stage.label}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {stageDeals.length} · {formatCurrency(stageTotal)}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {stageDeals.map((deal) => (
                    <div
                      key={deal.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5"
                    >
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {deal.title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {deal.clientName} · {deal.projectType}
                        </p>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-1">
                        <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                          {formatCurrency(deal.estimatedValue)}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {deal.probability}%
                        </span>
                      </div>

                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        {!isTerminal(deal.stage) ? (
                          <select
                            aria-label={`Move stage for ${deal.title}`}
                            value={deal.stage}
                            onChange={(e) =>
                              handleQuickStageChange(deal, e.target.value as LeadStage)
                            }
                            className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-700 dark:text-slate-300"
                          >
                            {STAGES.map((s) => (
                              <option key={s.key} value={s.key}>
                                Stage: {s.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <StatusText
                            label={deal.stage === 'won' ? 'Awarded' : 'Closed Lost'}
                            tone={deal.stage === 'won' ? 'nominal' : 'danger'}
                          />
                        )}

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            {!isTerminal(deal.stage) && (
                              <button
                                type="button"
                                onClick={() => openEdit(deal)}
                                aria-label={`Edit ${deal.title}`}
                                className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(deal)}
                              aria-label={`Delete ${deal.title}`}
                              className="p-1.5 rounded text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {deal.stage === 'won' && (
                            <button
                              type="button"
                              onClick={() => onConvertToProject(deal)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                            >
                              <span>Convert to Job</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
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
                  <th className="py-3 px-6">Opportunity</th>
                  <th className="py-3 px-4">Sector</th>
                  <th className="py-3 px-4">Stage</th>
                  <th className="py-3 px-4 text-right">Est. Value</th>
                  <th className="py-3 px-4 text-right">Win %</th>
                  <th className="py-3 px-4">Target Close</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {filtered.map((deal) => (
                  <tr
                    key={deal.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3 px-6">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {deal.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {deal.clientName}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {deal.projectType}
                    </td>
                    <td className="py-3 px-4">
                      {!isTerminal(deal.stage) ? (
                        <select
                          aria-label={`Stage for ${deal.title}`}
                          value={deal.stage}
                          onChange={(e) =>
                            handleQuickStageChange(deal, e.target.value as LeadStage)
                          }
                          className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded"
                        >
                          {STAGES.map((s) => (
                            <option key={s.key} value={s.key}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <StatusText
                          label={deal.stage === 'won' ? 'Awarded' : 'Lost'}
                          tone={deal.stage === 'won' ? 'nominal' : 'danger'}
                        />
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(deal.estimatedValue)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {deal.probability}%
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {deal.targetCloseDate}
                    </td>
                    <td className="py-3 px-6 text-right">
                      <div className="inline-flex items-center gap-2">
                        {deal.stage === 'won' && (
                          <button
                            type="button"
                            onClick={() => onConvertToProject(deal)}
                            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                          >
                            Convert
                          </button>
                        )}
                        {!isTerminal(deal.stage) && (
                          <button
                            type="button"
                            onClick={() => openEdit(deal)}
                            className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            aria-label={`Edit ${deal.title}`}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(deal)}
                          className="p-1.5 rounded text-slate-500 hover:text-red-600"
                          aria-label={`Delete ${deal.title}`}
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

      {/* Create / Edit Modal */}
      <Modal
        open={isDialogOpen}
        onClose={closeModal}
        title={editing ? 'Edit Bid Opportunity' : 'New Bid Opportunity'}
        subtitle="Track RFP scope, valuation, and win probability"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Project / Bid Title *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.titleMax}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Sandton Medical Office Tenant Fit-Out"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Client Organization *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.orgNameMax}
                value={form.clientName}
                onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                placeholder="e.g. Highveld Property Holdings (Pty) Ltd"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Sector
              </label>
              <select
                value={form.projectType}
                onChange={(e) =>
                  setForm({ ...form, projectType: e.target.value as ProjectType })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {PROJECT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Estimated Contract Value (ZAR)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={form.estimatedValue}
                onChange={(e) =>
                  setForm({ ...form, estimatedValue: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Win Probability (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={form.probability}
                onChange={(e) =>
                  setForm({ ...form, probability: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Pipeline Stage
              </label>
              <select
                value={form.stage}
                onChange={(e) => setForm({ ...form, stage: e.target.value as LeadStage })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {STAGES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Target Award Date
              </label>
              <input
                type="date"
                value={form.targetCloseDate}
                onChange={(e) => setForm({ ...form, targetCloseDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Contact Email
              </label>
              <input
                type="email"
                maxLength={VALIDATION_LIMITS.emailMax}
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Contact Phone
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.phoneMax}
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Bid Scope & Estimator Notes
              </label>
              <textarea
                rows={3}
                maxLength={VALIDATION_LIMITS.notesMax}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          {formError && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={closeModal}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Opportunity'}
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
            await onDeleteLead(deleteTarget.id);
            setDeleteTarget(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Unable to delete opportunity.');
            setDeleteTarget(null);
          }
        }}
        title="Delete Bid Opportunity"
        message={`Permanently delete "${deleteTarget?.title ?? ''}" from your CRM pipeline?`}
        confirmLabel="Delete Opportunity"
        destructive
      />

      <ConfirmDialog
        open={Boolean(terminalStageTarget)}
        onClose={() => setTerminalStageTarget(null)}
        onConfirm={async () => {
          if (!terminalStageTarget) return;
          setActionError(null);
          try {
            await onUpdateStage(
              terminalStageTarget.lead.id,
              terminalStageTarget.stage,
              terminalStageTarget.stage === 'won' ? 100 : 0,
            );
            setTerminalStageTarget(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Unable to finalize bid stage.');
            setTerminalStageTarget(null);
          }
        }}
        title={
          terminalStageTarget?.stage === 'won'
            ? 'Mark Bid as Awarded'
            : 'Mark Bid as Lost'
        }
        message={`Finalizing "${terminalStageTarget?.lead.title ?? ''}" as ${
          terminalStageTarget?.stage === 'won' ? 'Won' : 'Lost'
        } locks the deal outcome. Won deals can immediately be converted into active construction projects.`}
        confirmLabel={
          terminalStageTarget?.stage === 'won' ? 'Confirm Award' : 'Confirm Lost'
        }
      />
    </div>
  );
}
