import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Edit2,
  Layers,
  ListPlus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import {
  ConstructionProject,
  isoOffsetDate,
  MILESTONE_PHASE_META,
  MilestonePhase,
  MilestoneStatus,
  ProjectMilestone,
  VALIDATION_LIMITS,
} from '../types/crm';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Modal } from './ui/Modal';
import { StatusText } from './ui/StatusText';

interface ProjectMilestonePanelProps {
  projects: ConstructionProject[];
  milestones: ProjectMilestone[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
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
  allowAllProjects?: boolean;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
}

const PHASE_OPTIONS: MilestonePhase[] = [
  'planning',
  'permitting',
  'site-prep',
  'foundation',
  'framing',
  'mep-rough-in',
  'exterior',
  'finishing',
  'inspection',
  'handover',
  'custom',
];

const QUICK_PROGRESS_STEPS = [0, 25, 50, 75, 100];

const STATUS_META: Record<
  MilestoneStatus,
  { label: string; tone: 'nominal' | 'warning' | 'danger' | 'neutral' }
> = {
  'not-started': { label: 'Not Started', tone: 'neutral' },
  'in-progress': { label: 'In Progress', tone: 'nominal' },
  delayed: { label: 'Delayed', tone: 'danger' },
  completed: { label: 'Completed', tone: 'nominal' },
};

function getDaysFromToday(isoDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return null;
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
  const targetMs = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((targetMs - todayMs) / 86_400_000);
}

function deriveStatusFromProgress(
  progressPct: number,
  currentStatus: MilestoneStatus,
): MilestoneStatus {
  if (progressPct >= 100) return 'completed';
  if (progressPct <= 0) return currentStatus === 'delayed' ? 'delayed' : 'not-started';
  return currentStatus === 'delayed' ? 'delayed' : 'in-progress';
}

export function ProjectMilestonePanel({
  projects,
  milestones,
  selectedProjectId,
  onSelectProject,
  onSaveMilestone,
  onUpdateMilestoneProgress,
  onSeedStandardPhases,
  onSyncProjectProgress,
  onDeleteMilestone,
  allowAllProjects = true,
  externalCreateOpen,
  onCloseExternalCreate,
}: ProjectMilestonePanelProps) {
  const isAllMode = allowAllProjects && selectedProjectId === 'all';

  const activeProject = useMemo(() => {
    if (!projects.length || isAllMode) return null;
    return projects.find((p) => p.id === selectedProjectId) || projects[0];
  }, [projects, selectedProjectId, isAllMode]);

  const projectById = useMemo(() => {
    const map = new Map<string, ConstructionProject>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const scopedMilestones = useMemo(() => {
    if (isAllMode) {
      return [...milestones].sort((a, b) => {
        const aDone = a.status === 'completed' || a.progressPct >= 100;
        const bDone = b.status === 'completed' || b.progressPct >= 100;
        if (aDone !== bDone) return aDone ? 1 : -1;
        const aDate = a.dueDate || '9999-12-31';
        const bDate = b.dueDate || '9999-12-31';
        if (aDate !== bDate) return aDate.localeCompare(bDate);
        if (a.projectName !== b.projectName) return a.projectName.localeCompare(b.projectName);
        return a.sequenceOrder - b.sequenceOrder;
      });
    }
    if (!activeProject) return [];
    return milestones
      .filter((m) => m.projectId === activeProject.id)
      .sort((a, b) => {
        if (a.sequenceOrder !== b.sequenceOrder) return a.sequenceOrder - b.sequenceOrder;
        return (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31');
      });
  }, [activeProject, isAllMode, milestones]);

  const [draftProgress, setDraftProgress] = useState<Record<string, number>>({});
  const [statusFilter, setStatusFilter] = useState<'all' | MilestoneStatus | 'overdue'>('all');
  const [phaseFilter, setPhaseFilter] = useState<'all' | MilestonePhase>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectMilestone | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectMilestone | null>(null);
  const [saving, setSaving] = useState(false);
  const [seedingPhases, setSeedingPhases] = useState(false);
  const [syncingProgress, setSyncingProgress] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [form, setForm] = useState({
    projectId: '',
    phase: 'planning' as MilestonePhase,
    title: MILESTONE_PHASE_META.planning.label,
    sequenceOrder: 1,
    status: 'not-started' as MilestoneStatus,
    progressPct: 0,
    dueDate: isoOffsetDate(30),
    assignee: '',
    notes: '',
  });

  const buildCreateFormState = (targetProject: ConstructionProject | null) => {
    const existingForTarget = targetProject
      ? milestones.filter((m) => m.projectId === targetProject.id)
      : [];
    const nextOrder =
      existingForTarget.length > 0
        ? Math.min(100, Math.max(...existingForTarget.map((m) => m.sequenceOrder)) + 1)
        : 1;
    const defaultPhase: MilestonePhase =
      PHASE_OPTIONS.find((ph) => !existingForTarget.some((m) => m.phase === ph)) || 'custom';
    return {
      projectId: targetProject?.id || projects[0]?.id || '',
      phase: defaultPhase,
      title: MILESTONE_PHASE_META[defaultPhase].label,
      sequenceOrder: nextOrder,
      status: 'not-started' as MilestoneStatus,
      progressPct: 0,
      dueDate: targetProject?.targetEndDate || isoOffsetDate(30),
      assignee: targetProject?.superintendent || '',
      notes: '',
    };
  };

  useEffect(() => {
    if (!externalCreateOpen || projects.length === 0) return;
    const targetProject = activeProject || projects[0];
    setEditing(null);
    setForm(buildCreateFormState(targetProject));
    setFormError(null);
    setModalOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalCreateOpen]);

  const stats = useMemo(() => {
    const total = scopedMilestones.length;
    const completed = scopedMilestones.filter(
      (m) => m.status === 'completed' || m.progressPct >= 100,
    ).length;
    const inProgress = scopedMilestones.filter(
      (m) => m.status === 'in-progress' && m.progressPct < 100,
    ).length;
    const avgPct =
      total > 0
        ? Math.round(scopedMilestones.reduce((acc, m) => acc + m.progressPct, 0) / total)
        : 0;
    const overdue = scopedMilestones.filter((m) => {
      if (m.status === 'completed' || m.progressPct >= 100) return false;
      const days = getDaysFromToday(m.dueDate);
      return m.status === 'delayed' || (days !== null && days < 0);
    }).length;
    const nextDue = scopedMilestones
      .filter((m) => m.status !== 'completed' && m.progressPct < 100 && m.dueDate)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];

    return { total, completed, inProgress, avgPct, overdue, nextDue };
  }, [scopedMilestones]);

  const projectSummaries = useMemo(() => {
    return projects.map((p) => {
      const list = milestones.filter((m) => m.projectId === p.id);
      const count = list.length;
      const completed = list.filter((m) => m.status === 'completed' || m.progressPct >= 100).length;
      const avgPct =
        count > 0 ? Math.round(list.reduce((acc, m) => acc + m.progressPct, 0) / count) : 0;
      const overdue = list.filter((m) => {
        if (m.status === 'completed' || m.progressPct >= 100) return false;
        const days = getDaysFromToday(m.dueDate);
        return m.status === 'delayed' || (days !== null && days < 0);
      }).length;
      return { project: p, count, completed, avgPct, overdue };
    });
  }, [projects, milestones]);

  const filteredMilestones = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedMilestones.filter((m) => {
      if (statusFilter === 'overdue') {
        if (m.status === 'completed' || m.progressPct >= 100) return false;
        const days = getDaysFromToday(m.dueDate);
        if (!(m.status === 'delayed' || (days !== null && days < 0))) return false;
      } else if (statusFilter !== 'all' && m.status !== statusFilter) {
        return false;
      }
      if (phaseFilter !== 'all' && m.phase !== phaseFilter) {
        return false;
      }
      if (q) {
        const hay = `${m.title} ${m.projectName} ${m.assignee} ${m.notes} ${MILESTONE_PHASE_META[m.phase]?.label || m.phase}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedMilestones, statusFilter, phaseFilter, search]);

  const closeModal = () => {
    setModalOpen(false);
    setEditing(null);
    onCloseExternalCreate?.();
  };

  const openCreateModal = () => {
    if (projects.length === 0) return;
    const targetProject = activeProject || projects[0];
    setEditing(null);
    setForm(buildCreateFormState(targetProject));
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (milestone: ProjectMilestone) => {
    setEditing(milestone);
    setForm({
      projectId: milestone.projectId,
      phase: milestone.phase,
      title: milestone.title,
      sequenceOrder: milestone.sequenceOrder,
      status: milestone.status,
      progressPct: milestone.progressPct,
      dueDate: milestone.dueDate,
      assignee: milestone.assignee,
      notes: milestone.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProject =
      (editing ? projectById.get(editing.projectId) : projectById.get(form.projectId)) ||
      activeProject ||
      projects[0];
    if (!targetProject) {
      setFormError('Select a project for this milestone.');
      return;
    }
    if (form.title.trim().length < VALIDATION_LIMITS.titleMin) {
      setFormError('Milestone title must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const normalizedStatus =
        form.progressPct >= 100
          ? 'completed'
          : form.status === 'completed' && form.progressPct < 100
            ? 'in-progress'
            : form.status;
      await onSaveMilestone(
        {
          projectId: targetProject.id,
          projectName: targetProject.name,
          phase: form.phase,
          title: form.title,
          sequenceOrder: form.sequenceOrder,
          status: normalizedStatus,
          progressPct: normalizedStatus === 'completed' ? 100 : form.progressPct,
          dueDate: form.dueDate,
          assignee: form.assignee,
          notes: form.notes,
        },
        editing?.id,
      );
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save milestone.');
    } finally {
      setSaving(false);
    }
  };

  const commitProgressChange = async (milestone: ProjectMilestone, nextPct: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(nextPct)));
    const nextStatus = deriveStatusFromProgress(clamped, milestone.status);
    setDraftProgress((prev) => {
      const next = { ...prev };
      delete next[milestone.id];
      return next;
    });
    if (clamped === milestone.progressPct && nextStatus === milestone.status) {
      return;
    }
    setUpdatingId(milestone.id);
    setActionError(null);
    try {
      await onUpdateMilestoneProgress(milestone.id, clamped, nextStatus);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update phase progress.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleComplete = async (milestone: ProjectMilestone) => {
    const isDone = milestone.status === 'completed' || milestone.progressPct >= 100;
    const nextPct = isDone ? 50 : 100;
    const nextStatus: MilestoneStatus = isDone ? 'in-progress' : 'completed';
    setUpdatingId(milestone.id);
    setActionError(null);
    try {
      await onUpdateMilestoneProgress(milestone.id, nextPct, nextStatus);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update milestone status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleSeedStandard = async (project: ConstructionProject | null) => {
    if (!project) return;
    setSeedingPhases(true);
    setActionError(null);
    try {
      await onSeedStandardPhases(project);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to apply standard phases.');
    } finally {
      setSeedingPhases(false);
    }
  };

  const handleSyncProgress = async () => {
    if (!activeProject || stats.total === 0) return;
    setSyncingProgress(true);
    setActionError(null);
    try {
      await onSyncProjectProgress(activeProject.id, stats.avgPct);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to sync project completion.');
    } finally {
      setSyncingProgress(false);
    }
  };

  if (projects.length === 0) {
    return (
      <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-10 text-center space-y-2">
        <Layers className="w-7 h-7 mx-auto text-stone-400" />
        <p className="text-sm font-medium text-slate-900 dark:text-stone-100">
          Create a project first to track construction phases
        </p>
        <p className="text-xs text-stone-500 dark:text-stone-400">
          Once a jobsite project is created, you can schedule planning, permitting, foundation, framing, finishing, and handover milestones with deadlines and progress bars.
        </p>
      </div>
    );
  }

  const projectIsLocked = activeProject?.status === 'completed';
  const showSyncAction =
    activeProject &&
    !projectIsLocked &&
    stats.total > 0 &&
    stats.avgPct !== activeProject.progressPct;

  const modalTargetProject =
    (editing ? projectById.get(editing.projectId) : projectById.get(form.projectId)) ||
    activeProject ||
    projects[0];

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

      {/* Project Scope Selector & Primary Actions */}
      <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 min-w-0 flex-1">
          <label
            htmlFor="milestone-project-select"
            className="text-xs font-medium text-stone-600 dark:text-stone-400 whitespace-nowrap"
          >
            Project Scope
          </label>
          <select
            id="milestone-project-select"
            value={isAllMode ? 'all' : activeProject?.id || ''}
            onChange={(e) => {
              onSelectProject(e.target.value);
              setStatusFilter('all');
            }}
            className="w-full sm:max-w-md px-3 py-2 text-sm font-medium bnb-bg-strip border border-stone-200 dark:border-[#222C24] rounded-lg text-slate-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
          >
            {allowAllProjects && (
              <option value="all">
                All Projects ({milestones.length} phases across {projects.length} jobsites)
              </option>
            )}
            {projects.map((p) => {
              const count = milestones.filter((m) => m.projectId === p.id).length;
              return (
                <option key={p.id} value={p.id}>
                  {p.projectCode} — {p.name} ({count} phases)
                </option>
              );
            })}
          </select>
          {activeProject && (
            <span className="font-mono text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap tabular-nums">
              {activeProject.startDate} → {activeProject.targetEndDate}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {showSyncAction && (
            <button
              type="button"
              onClick={handleSyncProgress}
              disabled={syncingProgress}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#222C24] text-slate-800 dark:text-stone-200 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingProgress ? 'animate-spin' : ''}`} />
              <span>Sync {stats.avgPct}% to Project</span>
            </button>
          )}
          {activeProject && scopedMilestones.length === 0 && (
            <button
              type="button"
              onClick={() => handleSeedStandard(activeProject)}
              disabled={seedingPhases}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#222C24] text-slate-800 dark:text-stone-200 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C] disabled:opacity-50"
            >
              <ListPlus className="w-3.5 h-3.5" />
              <span>{seedingPhases ? 'Loading...' : 'Apply Standard Phases'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="bnb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Phase</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            {isAllMode ? 'Portfolio Phase Progress' : 'Overall Phase Progress'}
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {stats.avgPct}%
          </p>
          <div className="mt-2.5 h-2 w-full bg-stone-100 dark:bg-[#1A241C] rounded-full overflow-hidden">
            <div
              className="h-full bg-[var(--bnb-primary)] dark:bg-emerald-500 rounded-full transition-all duration-300"
              style={{ width: `${stats.avgPct}%` }}
            />
          </div>
        </div>

        <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            Phases Completed
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {stats.completed} / {stats.total}
          </p>
          <p className="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
            {stats.inProgress} actively in progress
          </p>
        </div>

        <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            Overdue / Delayed
          </p>
          <p
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              stats.overdue > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {stats.overdue}
          </p>
          <p className="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
            {stats.overdue > 0 ? 'Requires schedule attention' : 'All phases on track'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            Next Upcoming Deadline
          </p>
          <p className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums truncate">
            {stats.nextDue ? stats.nextDue.dueDate : stats.total > 0 ? 'Complete' : '—'}
          </p>
          <p className="mt-1.5 text-xs text-stone-500 dark:text-stone-400 truncate">
            {stats.nextDue
              ? isAllMode
                ? `${stats.nextDue.title} · ${stats.nextDue.projectName}`
                : stats.nextDue.title
              : 'No open phase due dates'}
          </p>
        </div>
      </div>

      {/* Portfolio Project Cards (when viewing All Projects) */}
      {isAllMode && (
        <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-stone-100">
              Schedule Progress by Jobsite
            </h3>
            <span className="font-mono text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
              {projects.length} projects
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {projectSummaries.map(({ project, count, completed, avgPct, overdue }) => (
              <div
                key={project.id}
                className="p-3.5 rounded-lg border border-stone-200 dark:border-[#222C24] bnb-bg-strip flex flex-col justify-between gap-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProject(project.id);
                      setStatusFilter('all');
                    }}
                    className="text-left min-w-0 hover:underline"
                  >
                    <p className="font-mono text-[10px] text-stone-500 dark:text-stone-400">
                      {project.projectCode}
                    </p>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {project.name}
                    </p>
                  </button>
                  <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                    {count > 0 ? `${avgPct}%` : '—'}
                  </span>
                </div>

                <div className="h-1.5 w-full bg-stone-200 dark:bg-[#222C24] rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      overdue > 0
                        ? 'bg-red-500'
                        : 'bg-[var(--bnb-primary)] dark:bg-emerald-500'
                    }`}
                    style={{ width: `${count > 0 ? avgPct : 0}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-stone-500 dark:text-stone-400 tabular-nums">
                    {count > 0 ? `${completed}/${count} done` : 'No phases yet'}
                    {overdue > 0 ? (
                      <span className="text-red-600 dark:text-red-400 font-medium">
                        {' '}
                        · {overdue} overdue
                      </span>
                    ) : null}
                  </span>
                  {count === 0 ? (
                    <button
                      type="button"
                      onClick={() => handleSeedStandard(project)}
                      disabled={seedingPhases}
                      className="text-[11px] font-medium bnb-text-primary hover:underline whitespace-nowrap disabled:opacity-50"
                    >
                      Apply 9 phases
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectProject(project.id);
                        setStatusFilter('all');
                      }}
                      className="text-[11px] font-medium bnb-text-primary hover:underline whitespace-nowrap"
                    >
                      Open timeline
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {scopedMilestones.length === 0 ? (
        <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-10 text-center space-y-4">
          <CalendarClock className="w-8 h-8 mx-auto text-stone-400" />
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              {isAllMode
                ? 'No construction milestones scheduled yet'
                : `No phase milestones scheduled for ${activeProject?.name}`}
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Load the standard 9-phase template (Planning, Permitting, Site Prep, Foundation, Framing, MEP Rough-In, Exterior, Finishing, Handover) with auto-spaced deadlines, or add custom phases manually.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {activeProject && (
              <button
                type="button"
                onClick={() => handleSeedStandard(activeProject)}
                disabled={seedingPhases}
                className="bnb-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium disabled:opacity-50"
              >
                <ListPlus className="w-4 h-4" />
                <span>{seedingPhases ? 'Applying Phases...' : 'Apply Standard Phases'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="bnb-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium"
            >
              <Plus className="w-4 h-4" />
              <span>Add First Phase</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Phase Sequence Overview Rail (Single Project mode) */}
          {!isAllMode && (
            <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-stone-100">
                  Phase Progression Timeline
                </h3>
                <span className="font-mono text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                  {stats.total} phases · Avg {stats.avgPct}%
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-2.5">
                {scopedMilestones.slice(0, 9).map((m) => {
                  const days = getDaysFromToday(m.dueDate);
                  const isDone = m.status === 'completed' || m.progressPct >= 100;
                  const isOverdue = !isDone && (m.status === 'delayed' || (days !== null && days < 0));
                  const barClass = isDone
                    ? 'bg-emerald-600 dark:bg-emerald-500'
                    : isOverdue
                      ? 'bg-red-500'
                      : m.progressPct > 0
                        ? 'bg-[var(--bnb-primary)] dark:bg-emerald-500'
                        : 'bg-stone-300 dark:bg-stone-700';

                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => openEditModal(m)}
                      className="text-left p-2.5 rounded-lg border border-stone-200 dark:border-[#222C24] bnb-bg-strip hover:border-[var(--bnb-primary)] transition-colors space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[10px] text-stone-500 dark:text-stone-400">
                          {String(m.sequenceOrder).padStart(2, '0')}
                        </span>
                        <span className="font-mono text-[10px] font-semibold text-slate-900 dark:text-stone-100 tabular-nums">
                          {m.progressPct}%
                        </span>
                      </div>
                      <p className="text-[11px] font-medium text-slate-900 dark:text-stone-100 truncate">
                        {MILESTONE_PHASE_META[m.phase]?.shortLabel || m.title}
                      </p>
                      <div className="h-1.5 w-full bg-stone-200 dark:bg-[#222C24] rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${barClass}`} style={{ width: `${m.progressPct}%` }} />
                      </div>
                      <p
                        className={`font-mono text-[10px] tabular-nums truncate ${
                          isOverdue ? 'text-red-600 dark:text-red-400' : 'text-stone-500 dark:text-stone-400'
                        }`}
                      >
                        {m.dueDate || 'No date'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Filter Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: `All (${scopedMilestones.length})` },
                  { id: 'in-progress', label: 'In Progress' },
                  { id: 'not-started', label: 'Not Started' },
                  { id: 'overdue', label: `Overdue / Delayed (${stats.overdue})` },
                  { id: 'completed', label: `Completed (${stats.completed})` },
                ] as const
              ).map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      active
                        ? 'bnb-btn-primary border-transparent'
                        : 'bg-white dark:bg-[#121713] border-stone-200 dark:border-[#222C24] text-stone-600 dark:text-stone-300 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-56 sm:flex-none">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search phase or lead..."
                  aria-label="Search milestones"
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
                />
              </div>
              <select
                value={phaseFilter}
                onChange={(e) => setPhaseFilter(e.target.value as 'all' | MilestonePhase)}
                aria-label="Filter by phase category"
                className="px-3 py-1.5 text-xs bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-lg text-slate-700 dark:text-stone-200"
              >
                <option value="all">All Phases</option>
                {PHASE_OPTIONS.map((ph) => (
                  <option key={ph} value={ph}>
                    {MILESTONE_PHASE_META[ph].shortLabel}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Detailed Phase Rows */}
          <div className="space-y-3">
            {filteredMilestones.length === 0 ? (
              <div className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-8 text-center text-xs text-stone-500 dark:text-stone-400">
                No milestones match the selected filters.
              </div>
            ) : (
              filteredMilestones.map((m) => {
                const displayPct = draftProgress[m.id] ?? m.progressPct;
                const isDone = m.status === 'completed' || m.progressPct >= 100;
                const days = getDaysFromToday(m.dueDate);
                const isOverdue = !isDone && days !== null && days < 0;
                const isDueSoon = !isDone && days !== null && days >= 0 && days <= 14;
                const meta = STATUS_META[m.status];
                const parentProject = projectById.get(m.projectId);

                const barColorClass = isDone
                  ? 'bg-emerald-600 dark:bg-emerald-500'
                  : m.status === 'delayed' || isOverdue
                    ? 'bg-red-500'
                    : isDueSoon
                      ? 'bg-amber-500'
                      : 'bg-[var(--bnb-primary)] dark:bg-emerald-500';

                return (
                  <div
                    key={m.id}
                    className="bg-white dark:bg-[#121713] border border-stone-200 dark:border-[#222C24] rounded-xl p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleToggleComplete(m)}
                          disabled={updatingId === m.id}
                          aria-label={isDone ? `Reopen ${m.title}` : `Mark ${m.title} complete`}
                          className={`mt-0.5 shrink-0 transition-colors disabled:opacity-50 ${
                            isDone
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-stone-300 dark:text-stone-600 hover:text-[var(--bnb-primary)]'
                          }`}
                        >
                          <CheckCircle2 className="w-5 h-5" />
                        </button>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-stone-400 tabular-nums">
                              {String(m.sequenceOrder).padStart(2, '0')}
                            </span>
                            <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
                              {MILESTONE_PHASE_META[m.phase]?.shortLabel || m.phase}
                            </span>
                            {isAllMode && (
                              <>
                                <span className="text-stone-300 dark:text-stone-700">·</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectProject(m.projectId);
                                    setStatusFilter('all');
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 dark:text-stone-300 hover:underline"
                                >
                                  <Building2 className="w-3 h-3 text-stone-400" />
                                  <span>
                                    {parentProject ? `${parentProject.projectCode} · ` : ''}
                                    {m.projectName}
                                  </span>
                                </button>
                              </>
                            )}
                            <span className="text-stone-300 dark:text-stone-700">·</span>
                            <StatusText
                              label={isOverdue ? 'Overdue' : meta.label}
                              tone={isOverdue ? 'danger' : meta.tone}
                            />
                          </div>
                          <h4
                            className={`text-sm font-semibold ${
                              isDone
                                ? 'line-through text-stone-500 dark:text-stone-400'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {m.title}
                          </h4>
                          {m.notes && (
                            <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                              {m.notes}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 shrink-0 sm:justify-end">
                        <div className="text-left sm:text-right">
                          <p className="font-mono text-xs font-medium text-slate-900 dark:text-stone-100 tabular-nums flex items-center gap-1.5 sm:justify-end">
                            <CalendarClock className="w-3.5 h-3.5 text-stone-400" />
                            <span>{m.dueDate || 'No due date'}</span>
                          </p>
                          <p
                            className={`text-[11px] mt-0.5 ${
                              isOverdue
                                ? 'text-red-600 dark:text-red-400 font-medium'
                                : isDueSoon
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-stone-500 dark:text-stone-400'
                            }`}
                          >
                            {isDone
                              ? 'Phase complete'
                              : days === null
                                ? 'Unscheduled'
                                : days < 0
                                  ? `Overdue by ${Math.abs(days)}d`
                                  : days === 0
                                    ? 'Due today'
                                    : `Due in ${days}d`}
                          </p>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            aria-label={`Edit ${m.title}`}
                            className="p-1.5 rounded-lg border border-stone-200 dark:border-[#222C24] text-stone-600 dark:text-stone-300 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(m)}
                            aria-label={`Delete ${m.title}`}
                            className="p-1.5 rounded-lg text-stone-500 hover:text-red-600 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Progress Bar + Interactive Slider + Quick Presets */}
                    <div className="pt-2.5 border-t border-stone-100 dark:border-[#1E2820] flex flex-col lg:flex-row lg:items-center gap-3">
                      <div className="flex-1 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                            <User className="w-3 h-3" />
                            <span>{m.assignee || 'Unassigned'}</span>
                          </span>
                          <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                            {displayPct}%
                            {updatingId === m.id ? ' · saving...' : ''}
                          </span>
                        </div>
                        <div className="relative h-2.5 w-full bg-stone-100 dark:bg-[#1A241C] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-150 ${barColorClass}`}
                            style={{ width: `${displayPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <div className="flex items-center gap-2 w-36 sm:w-40">
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={displayPct}
                            aria-label={`${m.title} completion percentage`}
                            onChange={(e) =>
                              setDraftProgress((prev) => ({
                                ...prev,
                                [m.id]: Number(e.target.value),
                              }))
                            }
                            onMouseUp={() => commitProgressChange(m, displayPct)}
                            onTouchEnd={() => commitProgressChange(m, displayPct)}
                            onKeyUp={() => commitProgressChange(m, displayPct)}
                            disabled={updatingId === m.id}
                            className="w-full accent-[#26532b] dark:accent-emerald-500 cursor-pointer disabled:opacity-50"
                          />
                        </div>

                        <div className="flex items-center gap-1" role="group" aria-label="Quick progress presets">
                          {QUICK_PROGRESS_STEPS.map((step) => {
                            const selected = displayPct === step;
                            return (
                              <button
                                key={step}
                                type="button"
                                disabled={updatingId === m.id}
                                onClick={() => commitProgressChange(m, step)}
                                className={`px-1.5 py-1 font-mono text-[10px] rounded border transition-colors tabular-nums disabled:opacity-50 ${
                                  selected
                                    ? 'bg-slate-900 dark:bg-emerald-600 text-white border-transparent'
                                    : 'border-stone-200 dark:border-[#222C24] text-stone-600 dark:text-stone-300 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C]'
                                }`}
                              >
                                {step}%
                              </button>
                            );
                          })}
                        </div>

                        {isOverdue && (
                          <AlertTriangle
                            className="w-4 h-4 text-red-500 shrink-0"
                            aria-label="Overdue phase"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* Create / Edit Milestone Modal */}
      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={editing ? 'Update Project Phase' : 'Add Construction Phase'}
        subtitle={
          modalTargetProject
            ? `${modalTargetProject.projectCode} · ${modalTargetProject.name}`
            : 'Configure phase schedule, progress, and deadline'
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!editing && (isAllMode || projects.length > 1) && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Project *
                </label>
                <select
                  value={form.projectId}
                  onChange={(e) => {
                    const nextProject = projectById.get(e.target.value);
                    setForm((prev) => ({
                      ...prev,
                      projectId: e.target.value,
                      assignee: prev.assignee || nextProject?.superintendent || '',
                      dueDate: nextProject?.targetEndDate || prev.dueDate,
                    }));
                  }}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectCode} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Phase Category
              </label>
              <select
                value={form.phase}
                onChange={(e) => {
                  const nextPhase = e.target.value as MilestonePhase;
                  setForm((prev) => ({
                    ...prev,
                    phase: nextPhase,
                    title: editing ? prev.title : MILESTONE_PHASE_META[nextPhase].label,
                    sequenceOrder: editing
                      ? prev.sequenceOrder
                      : MILESTONE_PHASE_META[nextPhase].defaultOrder,
                  }));
                }}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {PHASE_OPTIONS.map((ph) => (
                  <option key={ph} value={ph}>
                    {MILESTONE_PHASE_META[ph].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Sequence Order
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={form.sequenceOrder}
                onChange={(e) =>
                  setForm({ ...form, sequenceOrder: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Milestone Title *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.titleMax}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Planning & Design or Foundation & Concrete Slab"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) => {
                  const nextStatus = e.target.value as MilestoneStatus;
                  setForm((prev) => ({
                    ...prev,
                    status: nextStatus,
                    progressPct:
                      nextStatus === 'completed'
                        ? 100
                        : nextStatus === 'not-started'
                          ? 0
                          : prev.progressPct === 0
                            ? 25
                            : prev.progressPct,
                  }));
                }}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="not-started">Not Started</option>
                <option value="in-progress">In Progress</option>
                <option value="delayed">Delayed</option>
                <option value="completed">Completed</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Deadline / Due Date
              </label>
              <input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-slate-700 dark:text-slate-300">
                  Phase Progress (%)
                </label>
                <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                  {form.progressPct}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={form.progressPct}
                onChange={(e) => {
                  const pct = Number(e.target.value);
                  setForm((prev) => ({
                    ...prev,
                    progressPct: pct,
                    status: deriveStatusFromProgress(pct, prev.status),
                  }));
                }}
                className="w-full accent-[#26532b] dark:accent-emerald-500 cursor-pointer"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Responsible Lead / Assignee
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.displayNameMax}
                value={form.assignee}
                onChange={(e) => setForm({ ...form, assignee: e.target.value })}
                placeholder="e.g. Site Superintendent or Trade Lead"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Deliverables / Inspection Notes
              </label>
              <textarea
                rows={3}
                maxLength={VALIDATION_LIMITS.milestoneNotesMax}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Key inspections, permits, or subcontractor dependencies required to close this phase..."
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg resize-y"
              />
              <p className="text-[11px] text-stone-400 mt-1 text-right font-mono tabular-nums">
                {form.notes.length}/{VALIDATION_LIMITS.milestoneNotesMax}
              </p>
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
              className="bnb-btn-primary px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              {saving ? 'Saving...' : editing ? 'Save Phase' : 'Add Phase'}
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
            await onDeleteMilestone(deleteTarget.id);
            setDeleteTarget(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Unable to delete milestone.');
            setDeleteTarget(null);
          }
        }}
        title="Delete Milestone Phase"
        message={`Remove "${deleteTarget?.title ?? ''}" from ${deleteTarget?.projectName ?? 'this project'}?`}
        confirmLabel="Delete Phase"
        destructive
      />
    </div>
  );
}
