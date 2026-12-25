import React, { useEffect, useMemo, useState } from 'react';
import { Edit2, Plus, Search, Trash2 } from 'lucide-react';
import {
  EstimateBid,
  EstimateStatus,
  formatCurrency,
  isoOffsetDate,
  VALIDATION_LIMITS,
} from '../../types/crm';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { StatusText } from '../ui/StatusText';

interface EstimatesViewProps {
  estimates: EstimateBid[];
  onSaveEstimate: (
    data: Omit<EstimateBid, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<void>;
  onUpdateStatus: (estimateId: string, status: EstimateStatus) => Promise<void>;
  onDeleteEstimate: (estimateId: string) => Promise<void>;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
}

const STATUSES: { key: EstimateStatus; label: string }[] = [
  { key: 'draft', label: 'Draft' },
  { key: 'sent', label: 'Sent to Client' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
];

export function EstimatesView({
  estimates,
  onSaveEstimate,
  onUpdateStatus,
  onDeleteEstimate,
  externalCreateOpen,
  onCloseExternalCreate,
}: EstimatesViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EstimateBid | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EstimateBid | null>(null);
  const [terminalTarget, setTerminalTarget] = useState<{
    estimate: EstimateBid;
    status: 'approved' | 'rejected';
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [form, setForm] = useState(() => ({
    estimateCode: `EST-${Math.floor(2600 + Math.random() * 399)}`,
    title: '',
    clientName: '',
    status: 'draft' as EstimateStatus,
    laborCost: 150000,
    materialCost: 220000,
    subCost: 180000,
    overheadPct: 12,
    totalAmount: 616000,
    validUntil: isoOffsetDate(45),
    scopeSummary: '',
  }));

  const computedTotal = Math.round(
    (Number(form.laborCost || 0) + Number(form.materialCost || 0) + Number(form.subCost || 0)) *
      (1 + Number(form.overheadPct || 0) / 100),
  );

  const isDialogOpen = modalOpen || Boolean(externalCreateOpen);

  useEffect(() => {
    if (externalCreateOpen) {
      setEditing(null);
      setForm({
        estimateCode: `EST-${Math.floor(2600 + Math.random() * 399)}`,
        title: '',
        clientName: '',
        status: 'draft',
        laborCost: 150000,
        materialCost: 220000,
        subCost: 180000,
        overheadPct: 12,
        totalAmount: 616000,
        validUntil: isoOffsetDate(45),
        scopeSummary: '',
      });
      setFormError(null);
    }
  }, [externalCreateOpen]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      estimateCode: `EST-${Math.floor(2600 + Math.random() * 399)}`,
      title: '',
      clientName: '',
      status: 'draft',
      laborCost: 150000,
      materialCost: 220000,
      subCost: 180000,
      overheadPct: 12,
      totalAmount: 616000,
      validUntil: isoOffsetDate(45),
      scopeSummary: '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (est: EstimateBid) => {
    setEditing(est);
    setForm({
      estimateCode: est.estimateCode,
      title: est.title,
      clientName: est.clientName,
      status: est.status,
      laborCost: est.laborCost,
      materialCost: est.materialCost,
      subCost: est.subCost,
      overheadPct: est.overheadPct,
      totalAmount: est.totalAmount,
      validUntil: est.validUntil,
      scopeSummary: est.scopeSummary,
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
    return estimates.filter((e) => {
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.estimateCode.toLowerCase().includes(q) ||
        e.clientName.toLowerCase().includes(q)
      );
    });
  }, [estimates, search, statusFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.title.trim().length < VALIDATION_LIMITS.titleMin) {
      setFormError('Estimate title must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSaveEstimate({ ...form, totalAmount: computedTotal }, editing?.id);
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save estimate.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusSelect = async (est: EstimateBid, nextStatus: EstimateStatus) => {
    if (nextStatus === 'approved' || nextStatus === 'rejected') {
      setTerminalTarget({ estimate: est, status: nextStatus });
      return;
    }
    setActionError(null);
    try {
      await onUpdateStatus(est.id, nextStatus);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update estimate status.');
    }
  };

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

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative w-full sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search estimates or clients..."
              aria-label="Search estimates"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter estimates by status"
            className="w-full sm:w-auto px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Statuses</option>
            {STATUSES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] sm:min-h-0 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New Cost Estimate</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No cost estimates found
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Create itemized labor, material, and subcontractor bids with automated overhead markup.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900"
          >
            Create Cost Estimate
          </button>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-6">Estimate</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Labor</th>
                  <th className="py-3 px-4 text-right">Materials</th>
                  <th className="py-3 px-4 text-right">Subcontractors</th>
                  <th className="py-3 px-4 text-right">Margin</th>
                  <th className="py-3 px-4 text-right">Total Bid</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {filtered.map((est) => {
                  const locked = est.status === 'approved' || est.status === 'rejected';
                  return (
                    <tr
                      key={est.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="py-3 px-6">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {est.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{est.estimateCode}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{est.clientName}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono">Valid {est.validUntil}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {!locked ? (
                          <select
                            aria-label={`Status for ${est.estimateCode}`}
                            value={est.status}
                            onChange={(e) =>
                              handleStatusSelect(est, e.target.value as EstimateStatus)
                            }
                            className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded"
                          >
                            {STATUSES.map((s) => (
                              <option key={s.key} value={s.key}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <StatusText
                            label={est.status === 'approved' ? 'Approved' : 'Rejected'}
                            tone={est.status === 'approved' ? 'nominal' : 'danger'}
                          />
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatCurrency(est.laborCost)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatCurrency(est.materialCost)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatCurrency(est.subCost)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {est.overheadPct}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                        {formatCurrency(est.totalAmount)}
                      </td>
                      <td className="py-3 px-6 text-right">
                        <div className="inline-flex items-center gap-1">
                          {!locked && (
                            <button
                              type="button"
                              onClick={() => openEdit(est)}
                              aria-label={`Edit ${est.estimateCode}`}
                              className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(est)}
                            aria-label={`Delete ${est.estimateCode}`}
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

      <Modal
        open={isDialogOpen}
        onClose={closeModal}
        title={editing ? 'Edit Cost Estimate' : 'Build Cost Estimate'}
        subtitle="Live overhead calculation across direct labor, materials, and trade packages"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Estimate Code *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.codeMax}
                value={form.estimateCode}
                onChange={(e) => setForm({ ...form, estimateCode: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Valid Until
              </label>
              <input
                type="date"
                value={form.validUntil}
                onChange={(e) => setForm({ ...form, validUntil: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Proposal Title *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.titleMax}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Client Organization *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.orgNameMax}
                value={form.clientName}
                onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Self-Performed Labor (ZAR)
              </label>
              <input
                type="number"
                min={0}
                value={form.laborCost}
                onChange={(e) => setForm({ ...form, laborCost: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Materials & Equipment (ZAR)
              </label>
              <input
                type="number"
                min={0}
                value={form.materialCost}
                onChange={(e) => setForm({ ...form, materialCost: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subcontractor Bids (ZAR)
              </label>
              <input
                type="number"
                min={0}
                value={form.subCost}
                onChange={(e) => setForm({ ...form, subCost: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                OH&P Markup (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={form.overheadPct}
                onChange={(e) => setForm({ ...form, overheadPct: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Computed Proposal Total
              </span>
              <span className="font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatCurrency(computedTotal)}
              </span>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Scope Summary & Exclusions
              </label>
              <textarea
                rows={3}
                maxLength={VALIDATION_LIMITS.notesMax}
                value={form.scopeSummary}
                onChange={(e) => setForm({ ...form, scopeSummary: e.target.value })}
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
              {saving ? 'Saving...' : editing ? 'Save Estimate' : 'Save Proposal'}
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
            await onDeleteEstimate(deleteTarget.id);
            setDeleteTarget(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Unable to delete estimate.');
            setDeleteTarget(null);
          }
        }}
        title="Delete Estimate"
        message={`Delete estimate ${deleteTarget?.estimateCode ?? ''}?`}
        confirmLabel="Delete"
        destructive
      />

      <ConfirmDialog
        open={Boolean(terminalTarget)}
        onClose={() => setTerminalTarget(null)}
        onConfirm={async () => {
          if (!terminalTarget) return;
          setActionError(null);
          try {
            await onUpdateStatus(terminalTarget.estimate.id, terminalTarget.status);
            setTerminalTarget(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Unable to finalize estimate status.');
            setTerminalTarget(null);
          }
        }}
        title={
          terminalTarget?.status === 'approved'
            ? 'Lock Estimate as Approved'
            : 'Lock Estimate as Rejected'
        }
        message={`Marking ${terminalTarget?.estimate.estimateCode ?? ''} as ${
          terminalTarget?.status ?? ''
        } finalizes the cost breakdown and locks further edits.`}
        confirmLabel="Confirm Status"
      />
    </div>
  );
}
