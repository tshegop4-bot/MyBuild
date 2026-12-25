import React, { useMemo, useState } from 'react';
import { Building2, CalendarClock, Edit2, Layers, Plus, Search, Trash2 } from 'lucide-react';
import {
  ConstructionProject,
  formatCurrency,
  isoOffsetDate,
  MILESTONE_PHASE_META,
  MilestoneStatus,
  ProjectMilestone,
  ProjectStatus,
  VALIDATION_LIMITS,
} from '../../types/crm';
import { COVER_COMMERCIAL, COVER_INDUSTRIAL } from '../../services/firestoreService';
import { ProjectMilestonePanel } from '../ProjectMilestonePanel';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { StatusText } from '../ui/StatusText';

interface ProjectsViewProps {
  projects: ConstructionProject[];
  projectMilestones: ProjectMilestone[];
  onSaveProject: (
    data: Omit<ConstructionProject, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    preloadStandardPhases?: boolean,
  ) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onSaveMilestone: (
    data: Omit<ProjectMilestone, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<void>;
  onUpdateMilestoneProgress: (
    milestoneId: string,
    progressPct: number,
    status: MilestoneStatus,
  ) => Promise<void>;
  onSeedStandardPhases: (project: ConstructionProject) => Promise<void>;
  onSyncProjectProgress: (projectId: string, avgProgressPct: number) => Promise<void>;
  onDeleteMilestone: (milestoneId: string) => Promise<void>;
  externalCreateOpen?: boolean;
  prefillFromLead?: { name: string; clientName: string; contractValue: number } | null;
  onCloseExternalCreate?: () => void;
}

const STATUSES: { key: ProjectStatus; label: string }[] = [
  { key: 'precon', label: 'Preconstruction' },
  { key: 'active', label: 'Active Build' },
  { key: 'inspection', label: 'Inspection' },
  { key: 'punchlist', label: 'Punchlist' },
  { key: 'completed', label: 'Completed' },
];

export function ProjectsView({
  projects,
  projectMilestones,
  onSaveProject,
  onDeleteProject,
  onSaveMilestone,
  onUpdateMilestoneProgress,
  onSeedStandardPhases,
  onSyncProjectProgress,
  onDeleteMilestone,
  externalCreateOpen,
  prefillFromLead,
  onCloseExternalCreate,
}: ProjectsViewProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'milestones'>('grid');
  const [selectedMilestoneProjectId, setSelectedMilestoneProjectId] = useState<string>('');
  const [preloadPhases, setPreloadPhases] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ConstructionProject | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConstructionProject | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const createDefaultForm = () => ({
    projectCode: `PRJ-${Math.floor(2600 + Math.random() * 399)}`,
    name: prefillFromLead?.name || '',
    clientName: prefillFromLead?.clientName || '',
    siteAddress: '',
    status: 'precon' as ProjectStatus,
    contractValue: prefillFromLead?.contractValue || 1500000,
    spentToDate: 0,
    progressPct: 5,
    superintendent: '',
    startDate: isoOffsetDate(0),
    targetEndDate: isoOffsetDate(270),
    coverImage: COVER_COMMERCIAL,
  });

  const [form, setForm] = useState(createDefaultForm);

  React.useEffect(() => {
    if (!externalCreateOpen) return;
    setEditing(null);
    setFormError(null);
    if (prefillFromLead) {
      setForm({
        projectCode: `PRJ-${Math.floor(2600 + Math.random() * 399)}`,
        name: prefillFromLead.name,
        clientName: prefillFromLead.clientName,
        siteAddress: '',
        status: 'precon',
        contractValue: prefillFromLead.contractValue,
        spentToDate: 0,
        progressPct: 0,
        superintendent: '',
        startDate: isoOffsetDate(0),
        targetEndDate: isoOffsetDate(270),
        coverImage: COVER_COMMERCIAL,
      });
    } else {
      setForm({
        projectCode: `PRJ-${Math.floor(2600 + Math.random() * 399)}`,
        name: '',
        clientName: '',
        siteAddress: '',
        status: 'precon',
        contractValue: 1500000,
        spentToDate: 0,
        progressPct: 5,
        superintendent: '',
        startDate: isoOffsetDate(0),
        targetEndDate: isoOffsetDate(270),
        coverImage: COVER_COMMERCIAL,
      });
    }
  }, [prefillFromLead, externalCreateOpen]);

  const isDialogOpen = modalOpen || Boolean(externalCreateOpen);

  const openCreate = () => {
    setEditing(null);
    setPreloadPhases(true);
    setForm({
      ...createDefaultForm(),
      name: '',
      clientName: '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (p: ConstructionProject) => {
    setEditing(p);
    setForm({
      projectCode: p.projectCode,
      name: p.name,
      clientName: p.clientName,
      siteAddress: p.siteAddress,
      status: p.status,
      contractValue: p.contractValue,
      spentToDate: p.spentToDate,
      progressPct: p.progressPct,
      superintendent: p.superintendent,
      startDate: p.startDate,
      targetEndDate: p.targetEndDate,
      coverImage: p.coverImage || COVER_COMMERCIAL,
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
    return projects.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.projectCode.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        p.superintendent.toLowerCase().includes(q)
      );
    });
  }, [projects, search, statusFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.name.trim().length < VALIDATION_LIMITS.titleMin) {
      setFormError('Project name must be at least 2 characters.');
      return;
    }
    if (form.siteAddress.trim().length < VALIDATION_LIMITS.addressMin) {
      setFormError('Site address is required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSaveProject(form, editing?.id, !editing && preloadPhases);
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save project.');
    } finally {
      setSaving(false);
    }
  };

  const totalOverduePhases = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    return projectMilestones.filter((m) => {
      if (m.status === 'completed' || m.progressPct >= 100) return false;
      return m.status === 'delayed' || (/^\d{4}-\d{2}-\d{2}/.test(m.dueDate) && m.dueDate.slice(0, 10) < todayStr);
    }).length;
  }, [projectMilestones]);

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

      {/* View Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 dark:border-[#222C24] pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors ${
              viewMode === 'grid'
                ? 'bnb-btn-primary border-transparent'
                : 'bg-white dark:bg-[#121713] border-stone-200 dark:border-[#222C24] text-stone-600 dark:text-stone-300 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Jobsites ({projects.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!selectedMilestoneProjectId && projects.length > 0) {
                setSelectedMilestoneProjectId(projects[0].id);
              }
              setViewMode('milestones');
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors ${
              viewMode === 'milestones'
                ? 'bnb-btn-primary border-transparent'
                : 'bg-white dark:bg-[#121713] border-stone-200 dark:border-[#222C24] text-stone-600 dark:text-stone-300 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Phase Milestones</span>
            {totalOverduePhases > 0 && (
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  viewMode === 'milestones' ? 'text-white/90' : 'text-red-600 dark:text-red-400'
                }`}
              >
                ({totalOverduePhases} overdue)
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="bnb-btn-primary inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] sm:min-h-0 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New Project</span>
        </button>
      </div>

      {viewMode === 'milestones' ? (
        <ProjectMilestonePanel
          projects={projects}
          milestones={projectMilestones}
          selectedProjectId={selectedMilestoneProjectId || projects[0]?.id || ''}
          onSelectProject={setSelectedMilestoneProjectId}
          onSaveMilestone={onSaveMilestone}
          onUpdateMilestoneProgress={onUpdateMilestoneProgress}
          onSeedStandardPhases={onSeedStandardPhases}
          onSyncProjectProgress={onSyncProjectProgress}
          onDeleteMilestone={onDeleteMilestone}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative w-full sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects, codes, or superintendents..."
                aria-label="Search projects"
                className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter projects by status"
              className="w-full sm:w-auto px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-200"
            >
              <option value="all">All Statuses</option>
              {STATUSES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No active or matching construction jobsites
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Create a jobsite project directly or convert an awarded deal from your CRM Pipeline.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900"
          >
            Create Project
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filtered.map((project) => {
            const budgetPct =
              project.contractValue > 0
                ? Math.round((project.spentToDate / project.contractValue) * 100)
                : 0;
            const imgFailed = failedImages[project.id];
            const isCompleted = project.status === 'completed';
            const phasesForProject = projectMilestones
              .filter((m) => m.projectId === project.id)
              .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
            const completedPhases = phasesForProject.filter(
              (m) => m.status === 'completed' || m.progressPct >= 100,
            ).length;
            const nextOpenPhase = phasesForProject.find(
              (m) => m.status !== 'completed' && m.progressPct < 100,
            );

            return (
              <div
                key={project.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col"
              >
                <div className="relative h-44 bg-slate-800 overflow-hidden">
                  {!imgFailed && project.coverImage ? (
                    <img
                      src={project.coverImage}
                      alt={project.name}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [project.id]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400 bg-slate-800">
                      <Building2 className="w-8 h-8" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent flex items-end p-5">
                    <div className="w-full flex items-end justify-between gap-4 text-white">
                      <div className="min-w-0">
                        <p className="font-mono text-xs text-slate-300 tabular-nums">
                          {project.projectCode} · {project.clientName}
                        </p>
                        <h3 className="text-lg font-semibold truncate">{project.name}</h3>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <StatusText
                        label={
                          STATUSES.find((s) => s.key === project.status)?.label ||
                          project.status
                        }
                        tone={
                          isCompleted
                            ? 'locked'
                            : project.status === 'inspection' || project.status === 'punchlist'
                              ? 'warning'
                              : 'nominal'
                        }
                      />
                      <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        Super: {project.superintendent || 'Unassigned'}
                      </span>
                    </div>

                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {project.siteAddress}
                    </p>

                    <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Contract
                        </p>
                        <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                          {formatCurrency(project.contractValue)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Committed / Spent
                        </p>
                        <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                          {formatCurrency(project.spentToDate)} ({budgetPct}%)
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Completion
                        </p>
                        <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                          {project.progressPct}%
                        </p>
                      </div>
                    </div>

                    <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[var(--bnb-primary)] dark:bg-emerald-500 rounded-full"
                        style={{ width: `${project.progressPct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 text-stone-600 dark:text-stone-400 min-w-0 truncate">
                        <CalendarClock className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                        {phasesForProject.length > 0 ? (
                          <span className="truncate">
                            <span className="font-mono font-medium text-slate-800 dark:text-stone-200 tabular-nums">
                              {completedPhases}/{phasesForProject.length}
                            </span>{' '}
                            phases
                            {nextOpenPhase
                              ? ` · Next: ${MILESTONE_PHASE_META[nextOpenPhase.phase]?.shortLabel || nextOpenPhase.title}${nextOpenPhase.dueDate ? ` (${nextOpenPhase.dueDate})` : ''}`
                              : ' · All complete'}
                          </span>
                        ) : (
                          <span>No phase milestones set yet</span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMilestoneProjectId(project.id);
                          setViewMode('milestones');
                        }}
                        className="font-medium bnb-text-primary hover:underline whitespace-nowrap shrink-0"
                      >
                        {phasesForProject.length > 0 ? 'Track Phases' : 'Set Phases'}
                      </button>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {project.startDate} → {project.targetEndDate}
                    </span>
                    <div className="flex items-center gap-2">
                      {!isCompleted && (
                        <button
                          type="button"
                          onClick={() => openEdit(project)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Update</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(project)}
                        aria-label={`Delete ${project.name}`}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      <Modal
        open={isDialogOpen}
        onClose={closeModal}
        title={editing ? 'Update Jobsite Project' : 'Create Construction Project'}
        subtitle="Set contract budget, superintendent, and schedule milestones"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Project Code *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.codeMax}
                value={form.projectCode}
                onChange={(e) => setForm({ ...form, projectCode: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as ProjectStatus })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {STATUSES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Project Name *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.titleMax}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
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
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Lead Superintendent
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.displayNameMax}
                value={form.superintendent}
                onChange={(e) => setForm({ ...form, superintendent: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Jobsite Street Address *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.addressMax}
                value={form.siteAddress}
                onChange={(e) => setForm({ ...form, siteAddress: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Contract Value (ZAR)
              </label>
              <input
                type="number"
                min={0}
                value={form.contractValue}
                onChange={(e) =>
                  setForm({ ...form, contractValue: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Spent To Date (ZAR)
              </label>
              <input
                type="number"
                min={0}
                value={form.spentToDate}
                onChange={(e) =>
                  setForm({ ...form, spentToDate: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Completion (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={form.progressPct}
                onChange={(e) =>
                  setForm({ ...form, progressPct: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Visual Typology
              </label>
              <select
                value={form.coverImage}
                onChange={(e) => setForm({ ...form, coverImage: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value={COVER_COMMERCIAL}>Commercial / Timber Complex</option>
                <option value={COVER_INDUSTRIAL}>Industrial / Steel Logistics</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Start Date
              </label>
              <input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Target Completion Date
              </label>
              <input
                type="date"
                value={form.targetEndDate}
                onChange={(e) => setForm({ ...form, targetEndDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          {!editing && (
            <label className="flex items-start gap-2.5 rounded-lg border border-stone-200 dark:border-[#222C24] bnb-bg-strip px-3.5 py-2.5 text-xs text-slate-700 dark:text-stone-300 cursor-pointer">
              <input
                type="checkbox"
                checked={preloadPhases}
                onChange={(e) => setPreloadPhases(e.target.checked)}
                className="mt-0.5 accent-[#26532b] dark:accent-emerald-500"
              />
              <span>
                <span className="font-medium text-slate-900 dark:text-white">
                  Pre-load standard construction phases
                </span>{' '}
                (Permitting, Site Prep, Foundation, Framing, MEP Rough-In, Exterior, Finishing, and Handover) with auto-spaced due dates.
              </span>
            </label>
          )}

          {form.status === 'completed' && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Note: Marking a project as Completed locks subsequent standard updates to preserve closeout financials.
            </p>
          )}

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
              {saving ? 'Saving...' : editing ? 'Save Project' : 'Create Project'}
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
            await onDeleteProject(deleteTarget.id);
            setDeleteTarget(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Unable to delete project.');
            setDeleteTarget(null);
          }
        }}
        title="Delete Jobsite Project"
        message={`Delete "${deleteTarget?.name ?? ''}"? Existing field logs linked to this project will remain archived unless deleted separately.`}
        confirmLabel="Delete Project"
        destructive
      />
    </div>
  );
}
