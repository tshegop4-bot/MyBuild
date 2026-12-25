import React, { useEffect, useMemo, useState } from 'react';
import { Edit2, Plus, Search, Trash2 } from 'lucide-react';
import {
  ConstructionProject,
  FieldLog,
  FieldLogStatus,
  FieldLogType,
  formatCurrency,
  isoOffsetDate,
  VALIDATION_LIMITS,
} from '../../types/crm';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { StatusText } from '../ui/StatusText';

interface FieldLogsViewProps {
  dailyLogs: FieldLog[];
  projects: ConstructionProject[];
  onSaveLog: (
    data: Omit<FieldLog, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<void>;
  onUpdateStatus: (logId: string, status: FieldLogStatus) => Promise<void>;
  onDeleteLog: (logId: string) => Promise<void>;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
}

const LOG_TYPES: { key: FieldLogType; label: string }[] = [
  { key: 'daily-log', label: 'Daily Report' },
  { key: 'rfi', label: 'RFI' },
  { key: 'change-order', label: 'Change Order' },
  { key: 'safety', label: 'Safety Observation' },
];

export function FieldLogsView({
  dailyLogs,
  projects,
  onSaveLog,
  onUpdateStatus,
  onDeleteLog,
  externalCreateOpen,
  onCloseExternalCreate,
}: FieldLogsViewProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FieldLog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FieldLog | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [form, setForm] = useState(() => ({
    projectId: projects[0]?.id || '',
    logType: 'daily-log' as FieldLogType,
    title: '',
    summary: '',
    weather: 'Clear · 17°C',
    crewCount: 18,
    status: 'open' as FieldLogStatus,
    impactAmount: 0,
    logDate: isoOffsetDate(0),
  }));

  const isDialogOpen = modalOpen || Boolean(externalCreateOpen);

  useEffect(() => {
    if (externalCreateOpen) {
      setEditing(null);
      setForm({
        projectId: projects[0]?.id || '',
        logType: 'daily-log',
        title: '',
        summary: '',
        weather: 'Clear · 17°C',
        crewCount: 18,
        status: 'open',
        impactAmount: 0,
        logDate: isoOffsetDate(0),
      });
      setFormError(null);
    }
  }, [externalCreateOpen, projects]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      projectId: projects[0]?.id || '',
      logType: 'daily-log',
      title: '',
      summary: '',
      weather: 'Clear · 17°C',
      crewCount: 18,
      status: 'open',
      impactAmount: 0,
      logDate: isoOffsetDate(0),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (log: FieldLog) => {
    setEditing(log);
    setForm({
      projectId: log.projectId,
      logType: log.logType,
      title: log.title,
      summary: log.summary,
      weather: log.weather,
      crewCount: log.crewCount,
      status: log.status,
      impactAmount: log.impactAmount,
      logDate: log.logDate,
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
    return dailyLogs.filter((l) => {
      if (typeFilter !== 'all' && l.logType !== typeFilter) return false;
      if (projectFilter !== 'all' && l.projectId !== projectFilter) return false;
      if (!q) return true;
      return (
        l.title.toLowerCase().includes(q) ||
        l.projectName.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q)
      );
    });
  }, [dailyLogs, search, typeFilter, projectFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const project = projects.find((p) => p.id === form.projectId);
    if (!project) {
      setFormError('Select an existing jobsite project.');
      return;
    }
    if (form.title.trim().length < VALIDATION_LIMITS.titleMin) {
      setFormError('Log title must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSaveLog(
        {
          ...form,
          projectName: project.name,
        },
        editing?.id,
      );
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save field log.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (logId: string, nextStatus: FieldLogStatus) => {
    setActionError(null);
    try {
      await onUpdateStatus(logId, nextStatus);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update field log status.');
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
              placeholder="Search field logs, RFIs, change orders..."
              aria-label="Search field logs"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by log type"
            className="w-full sm:w-auto px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Record Types</option>
            {LOG_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter by project"
            className="w-full sm:w-auto px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Jobsites</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.projectCode} · {p.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreate}
          disabled={projects.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] sm:min-h-0 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          <span>New Field Entry</span>
        </button>
      </div>

      {projects.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Create an active jobsite first
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Field logs, RFIs, and change orders attach directly to an active project record.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No field logs match your selection
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900"
          >
            Log First Field Report
          </button>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
          {filtered.map((log) => {
            const isResolved = log.status === 'resolved';
            return (
              <div
                key={log.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">{log.logDate}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {log.projectName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="uppercase tracking-wide">{log.logType}</span>
                    <span aria-hidden="true">·</span>
                    <span>{log.weather}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{log.crewCount} crew</span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {log.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 max-w-3xl">
                    {log.summary}
                  </p>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  {log.impactAmount !== 0 && (
                    <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatCurrency(log.impactAmount)}
                    </span>
                  )}
                  {!isResolved ? (
                    <select
                      aria-label={`Status for ${log.title}`}
                      value={log.status}
                      onChange={(e) =>
                        handleStatusChange(log.id, e.target.value as FieldLogStatus)
                      }
                      className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      <option value="open">Open</option>
                      <option value="in-review">In Review</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  ) : (
                    <StatusText label="Resolved" tone="nominal" />
                  )}

                  {!isResolved && (
                    <button
                      type="button"
                      onClick={() => openEdit(log)}
                      aria-label={`Edit ${log.title}`}
                      className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(log)}
                    aria-label={`Delete ${log.title}`}
                    className="p-1.5 rounded text-slate-500 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={isDialogOpen}
        onClose={closeModal}
        title={editing ? 'Update Field Entry' : 'New Field Entry'}
        subtitle="Record daily site conditions, RFIs, change orders, or safety notes"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Jobsite Project *
              </label>
              <select
                disabled={Boolean(editing)}
                value={form.projectId}
                onChange={(e) => setForm({ ...form, projectId: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-60"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} · {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Entry Type
              </label>
              <select
                value={form.logType}
                onChange={(e) => setForm({ ...form, logType: e.target.value as FieldLogType })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {LOG_TYPES.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Log Date
              </label>
              <input
                type="date"
                value={form.logDate}
                onChange={(e) => setForm({ ...form, logDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Headline *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.titleMax}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. RFI-043: Slab Pour Joint Control"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Weather & Site Conditions
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.weatherMax}
                value={form.weather}
                onChange={(e) => setForm({ ...form, weather: e.target.value })}
                placeholder="e.g. Clear · 22°C · Wind 12 km/h"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Total Site Crew
              </label>
              <input
                type="number"
                min={0}
                value={form.crewCount}
                onChange={(e) => setForm({ ...form, crewCount: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cost Impact (ZAR)
              </label>
              <input
                type="number"
                value={form.impactAmount}
                onChange={(e) => setForm({ ...form, impactAmount: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as FieldLogStatus })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="open">Open</option>
                <option value="in-review">In Review</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Field Notes & Action Required
              </label>
              <textarea
                rows={3}
                maxLength={VALIDATION_LIMITS.summaryMax}
                value={form.summary}
                onChange={(e) => setForm({ ...form, summary: e.target.value })}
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
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
            >
              {saving ? 'Saving...' : editing ? 'Save Entry' : 'Submit Entry'}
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
            await onDeleteLog(deleteTarget.id);
            setDeleteTarget(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Unable to delete field log.');
            setDeleteTarget(null);
          }
        }}
        title="Delete Field Entry"
        message={`Delete "${deleteTarget?.title ?? ''}"?`}
        confirmLabel="Delete"
        destructive
      />
    </div>
  );
}
