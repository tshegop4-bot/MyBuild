import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import {
  Company,
  CompanyBrandTheme,
  LeadDeal,
  PlanTier,
  UserProfile,
  WorkspaceSection,
} from './types/crm';
import {
  applyCompanyThemeToDocument,
  loadCachedCompanyTheme,
} from './lib/companyTheme';
import { formatUserFacingError } from './lib/documentUtils';
import {
  createCompanyWorkspace,
  deleteSubdoc,
  ensureUserAndDefaultCompany,
  loadWorkspaceDataset,
  saveBusinessPlan,
  saveClient,
  saveCompanyDirector,
  saveDispatch,
  saveEstimate,
  saveFieldLog,
  saveLead,
  saveProject,
  saveProjectBudget,
  saveProjectExpense,
  saveProjectMilestone,
  saveSubcontractor,
  saveSubcontractorDoc,
  saveTenderOpportunity,
  saveTenderProfile,
  saveTenderVaultDoc,
  seedSampleDataset,
  seedStandardProjectMilestones,
  switchActiveCompany,
  syncProjectProgressFromMilestones,
  syncProjectSpentToDate,
  updateCompanyBrandTheme,
  updateCompanyPlanTier,
  updateCompanySettings,
  updateDispatchStatus,
  updateEstimateStatus,
  updateFieldLogStatus,
  updateLeadStage,
  updateProjectExpensePaymentStatus,
  updateProjectMilestoneProgress,
  updateSubcontractorDocStatus,
  updateTenderVaultDoc,
  updateTenderEnquiryAndBriefing,
  updateTenderWorkflowAndReminder,
  WorkspaceDataset,
} from './services/firestoreService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/PWAInstallControls';
import { LandingAuthView } from './components/LandingAuthView';
import {
  AuthModalMode,
  ClientAuthModal,
  PENDING_SIGNUP_STORAGE_KEY,
} from './components/ClientAuthModal';
import { EmailVerificationGate } from './components/EmailVerificationGate';
import { SECTION_LABELS, WorkspaceLayout } from './components/WorkspaceLayout';

const OverviewView = lazy(() =>
  import('./components/views/OverviewView').then((m) => ({ default: m.OverviewView })),
);
const CompanyProfileView = lazy(() =>
  import('./components/views/CompanyProfileView').then((m) => ({ default: m.CompanyProfileView })),
);
const PipelineView = lazy(() =>
  import('./components/views/PipelineView').then((m) => ({ default: m.PipelineView })),
);
const TenderAssistantView = lazy(() =>
  import('./components/views/TenderAssistantView').then((m) => ({ default: m.TenderAssistantView })),
);
const ProjectsView = lazy(() =>
  import('./components/views/ProjectsView').then((m) => ({ default: m.ProjectsView })),
);
const EstimatesView = lazy(() =>
  import('./components/views/EstimatesView').then((m) => ({ default: m.EstimatesView })),
);
const BusinessPlanBuilderView = lazy(() =>
  import('./components/views/BusinessPlanBuilderView').then((m) => ({
    default: m.BusinessPlanBuilderView,
  })),
);
const SubcontractorsView = lazy(() =>
  import('./components/views/SubcontractorsView').then((m) => ({ default: m.SubcontractorsView })),
);
const FieldLogsView = lazy(() =>
  import('./components/views/FieldLogsView').then((m) => ({ default: m.FieldLogsView })),
);
const ClientsView = lazy(() =>
  import('./components/views/ClientsView').then((m) => ({ default: m.ClientsView })),
);
const WorkspaceSettingsView = lazy(() =>
  import('./components/views/WorkspaceSettingsView').then((m) => ({
    default: m.WorkspaceSettingsView,
  })),
);
const ProjectMilestonePanel = lazy(() =>
  import('./components/ProjectMilestonePanel').then((m) => ({ default: m.ProjectMilestonePanel })),
);
const ExpensesBudgetView = lazy(() =>
  import('./components/views/ExpensesBudgetView').then((m) => ({ default: m.ExpensesBudgetView })),
);

const VALID_SECTIONS = Object.keys(SECTION_LABELS) as WorkspaceSection[];

function getSectionFromHash(): WorkspaceSection {
  if (typeof window === 'undefined') return 'overview';
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  return (VALID_SECTIONS as string[]).includes(raw) ? (raw as WorkspaceSection) : 'overview';
}

function ViewLoadingFallback() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading section">
      <div className="h-24 rounded-xl bg-stone-200/70 dark:bg-slate-800/70" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="h-32 rounded-xl bg-stone-200/70 dark:bg-slate-800/70" />
        <div className="h-32 rounded-xl bg-stone-200/70 dark:bg-slate-800/70" />
        <div className="h-32 rounded-xl bg-stone-200/70 dark:bg-slate-800/70" />
      </div>
      <div className="h-64 rounded-xl bg-stone-200/60 dark:bg-slate-800/60" />
    </div>
  );
}

const EMPTY_DATASET: WorkspaceDataset = {
  clients: [],
  leads: [],
  projects: [],
  estimates: [],
  subcontractors: [],
  subcontractorDocs: [],
  dispatches: [],
  dailyLogs: [],
  tenderProfiles: [],
  tenderDocs: [],
  tenderOpportunities: [],
  companyDirectors: [],
  businessPlans: [],
  projectMilestones: [],
  projectExpenses: [],
  projectBudgets: [],
};

function MainApplication() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('signin');

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeCompany, setActiveCompany] = useState<Company | null>(null);
  const [dataset, setDataset] = useState<WorkspaceDataset>(EMPTY_DATASET);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const activeRequestRef = useRef(0);

  const [activeSection, setActiveSection] = useState<WorkspaceSection>(getSectionFromHash);
  const [createTriggerSection, setCreateTriggerSection] = useState<WorkspaceSection | null>(null);
  const [milestoneProjectFilter, setMilestoneProjectFilter] = useState<string>('all');

  useEffect(() => {
    const onHashChange = () => {
      setActiveSection(getSectionFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (!user || !profile || !activeCompany) {
      document.title = 'Build and Bloom — Construction CRM & Tender Ops';
      return;
    }
    const targetHash = `#/${activeSection}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    document.title = `${SECTION_LABELS[activeSection]} — Build and Bloom`;
  }, [activeSection, user, profile, activeCompany]);
  const [projectPrefill, setProjectPrefill] = useState<{
    name: string;
    clientName: string;
    contractValue: number;
  } | null>(null);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved =
        localStorage.getItem('buildnbloom_theme') ?? localStorage.getItem('frameline_theme');
      return saved === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('buildnbloom_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [darkMode]);

  useEffect(() => {
    if (activeCompany) {
      const applied = applyCompanyThemeToDocument(activeCompany.brandTheme, true);
      if (applied.defaultMode === 'light') {
        setDarkMode(false);
      } else if (applied.defaultMode === 'dark') {
        setDarkMode(true);
      }
    } else {
      applyCompanyThemeToDocument(loadCachedCompanyTheme(), false);
    }
  }, [activeCompany?.id, activeCompany?.brandTheme]);

  const refreshDataset = useCallback(async (companyId: string) => {
    const reqId = ++activeRequestRef.current;
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const data = await loadWorkspaceDataset(companyId);
      if (activeRequestRef.current === reqId) {
        setDataset(data);
      }
    } catch (err) {
      if (activeRequestRef.current === reqId) {
        setWorkspaceError(
          formatUserFacingError(
            err,
            'Unable to sync workspace data. Check your connection and retry.',
          ),
        );
      }
    } finally {
      if (activeRequestRef.current === reqId) {
        setLoadingWorkspace(false);
      }
    }
  }, []);

  const bootstrapUser = useCallback(async (firebaseUser: User) => {
    const reqId = ++activeRequestRef.current;
    setLoadingWorkspace(true);
    setAuthError(null);
    setWorkspaceError(null);
    try {
      let pendingCompany:
        | { name?: string; licenseNumber?: string; region?: string }
        | undefined;
      try {
        const raw = sessionStorage.getItem(PENDING_SIGNUP_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            name?: string;
            licenseNumber?: string;
            region?: string;
          };
          pendingCompany = {
            name: typeof parsed.name === 'string' ? parsed.name : undefined,
            licenseNumber:
              typeof parsed.licenseNumber === 'string' ? parsed.licenseNumber : undefined,
            region: typeof parsed.region === 'string' ? parsed.region : undefined,
          };
        }
      } catch {
        // Ignore malformed or blocked sessionStorage
      }
      const res = await ensureUserAndDefaultCompany(firebaseUser, pendingCompany);
      if (activeRequestRef.current !== reqId) return;
      try {
        sessionStorage.removeItem(PENDING_SIGNUP_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      setProfile(res.profile);
      setCompanies(res.companies);
      setActiveCompany(res.activeCompany);
      const data = await loadWorkspaceDataset(res.activeCompany.id);
      if (activeRequestRef.current === reqId) {
        setDataset(data);
      }
    } catch (err) {
      if (activeRequestRef.current === reqId) {
        setAuthError(formatUserFacingError(err, 'Unable to load workspace data.'));
      }
    } finally {
      if (activeRequestRef.current === reqId) {
        setLoadingWorkspace(false);
      }
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setAuthModalOpen(false);
        if (nextUser.emailVerified) {
          await bootstrapUser(nextUser);
        } else {
          activeRequestRef.current += 1;
          setProfile(null);
          setCompanies([]);
          setActiveCompany(null);
          setDataset(EMPTY_DATASET);
          setLoadingWorkspace(false);
          setWorkspaceError(null);
        }
      } else {
        activeRequestRef.current += 1;
        setProfile(null);
        setCompanies([]);
        setActiveCompany(null);
        setDataset(EMPTY_DATASET);
        setWorkspaceError(null);
      }
    });
    return unsub;
  }, [bootstrapUser]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (msg.includes('popup-closed-by-user')) {
        return;
      }
      if (msg.includes('popup-blocked')) {
        setAuthError('Sign-in popup was blocked by your browser. Allow popups for this site and try again.');
      } else if (msg.includes('network-request-failed')) {
        setAuthError('Network error while contacting Google Sign-In. Check your connection and try again.');
      } else if (msg.includes('unauthorized-domain')) {
        setAuthError('This domain is not authorized for Firebase sign-in yet.');
      } else {
        setAuthError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
    } catch (err) {
      setWorkspaceError(formatUserFacingError(err, 'Unable to sign out.'));
    }
  };

  const handleSwitchCompany = async (companyId: string) => {
    const target = companies.find((c) => c.id === companyId);
    if (!target) return;
    setActiveCompany(target);
    setWorkspaceError(null);
    try {
      await switchActiveCompany(companyId);
      await refreshDataset(companyId);
    } catch (err) {
      setWorkspaceError(formatUserFacingError(err, 'Failed to switch company workspace.'));
    }
  };

  const handleSeedDemo = async () => {
    if (!activeCompany || activeCompany.seededDemo) return;
    setSeeding(true);
    setWorkspaceError(null);
    try {
      await seedSampleDataset(activeCompany.id);
      setActiveCompany({ ...activeCompany, seededDemo: true });
      setCompanies((prev) =>
        prev.map((c) => (c.id === activeCompany.id ? { ...c, seededDemo: true } : c)),
      );
      await refreshDataset(activeCompany.id);
    } catch (err) {
      setWorkspaceError(formatUserFacingError(err, 'Failed to load sample project data.'));
    } finally {
      setSeeding(false);
    }
  };

  const handleConvertLeadToProject = (lead: LeadDeal) => {
    setProjectPrefill({
      name: lead.title,
      clientName: lead.clientName,
      contractValue: lead.estimatedValue,
    });
    setActiveSection('projects');
    setCreateTriggerSection('projects');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <p className="text-sm text-slate-500 dark:text-slate-400">Initializing workspace...</p>
      </div>
    );
  }

  const openAuthModal = (mode: 'signin' | 'signup') => {
    setAuthError(null);
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  if (user && !user.emailVerified) {
    return (
      <EmailVerificationGate
        user={user}
        onVerified={async (refreshedUser) => {
          setUser(refreshedUser);
          await bootstrapUser(refreshedUser);
        }}
        onSignOut={handleSignOut}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
      />
    );
  }

  if (!user || !profile || !activeCompany) {
    return (
      <>
        <LandingAuthView
          onSignIn={handleSignIn}
          onOpenAuth={openAuthModal}
          signingIn={signingIn || (Boolean(user) && loadingWorkspace)}
          authError={authError}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
        />
        <ClientAuthModal
          open={authModalOpen}
          initialMode={authModalMode}
          onClose={() => setAuthModalOpen(false)}
        />
      </>
    );
  }

  const companyId = activeCompany.id;

  const primaryActionMap: Partial<Record<WorkspaceSection, { label: string; onClick: () => void }>> = {
    overview: {
      label: '+ New Bid',
      onClick: () => {
        setActiveSection('pipeline');
        setCreateTriggerSection('pipeline');
      },
    },
    pipeline: {
      label: '+ New Bid',
      onClick: () => setCreateTriggerSection('pipeline'),
    },
    tenders: {
      label: '+ Custom Tender',
      onClick: () => setCreateTriggerSection('tenders'),
    },
    projects: {
      label: '+ New Project',
      onClick: () => {
        setProjectPrefill(null);
        setCreateTriggerSection('projects');
      },
    },
    milestones: {
      label: '+ New Phase',
      onClick: () => setCreateTriggerSection('milestones'),
    },
    estimates: {
      label: '+ New Estimate',
      onClick: () => setCreateTriggerSection('estimates'),
    },
    expenses: {
      label: '+ Log Expense',
      onClick: () => setCreateTriggerSection('expenses'),
    },
    'business-plan': {
      label: '+ New Plan',
      onClick: () => setCreateTriggerSection('business-plan'),
    },
    subcontractors: {
      label: '+ Add Subcontractor',
      onClick: () => setCreateTriggerSection('subcontractors'),
    },
    'field-logs': {
      label: '+ Field Entry',
      onClick: () => setCreateTriggerSection('field-logs'),
    },
    clients: {
      label: '+ Add Client',
      onClick: () => setCreateTriggerSection('clients'),
    },
    'company-profile': {
      label: '+ Upload Mandatory Doc',
      onClick: () => setCreateTriggerSection('company-profile'),
    },
  };

  return (
    <WorkspaceLayout
      profile={profile}
      company={activeCompany}
      companies={companies}
      activeSection={activeSection}
      onSelectSection={(sec) => {
        setCreateTriggerSection(null);
        setActiveSection(sec);
      }}
      onSwitchCompany={handleSwitchCompany}
      onRefresh={() => refreshDataset(companyId)}
      refreshing={loadingWorkspace}
      workspaceError={workspaceError}
      onDismissError={() => setWorkspaceError(null)}
      onSignOut={handleSignOut}
      darkMode={darkMode}
      onToggleDark={() => setDarkMode((d) => !d)}
      primaryAction={primaryActionMap[activeSection]}
    >
      <Suspense fallback={<ViewLoadingFallback />}>
      {activeSection === 'overview' && (
        <OverviewView
          company={activeCompany}
          projects={dataset.projects}
          leads={dataset.leads}
          subcontractors={dataset.subcontractors}
          dailyLogs={dataset.dailyLogs}
          tenderOpportunities={dataset.tenderOpportunities}
          tenderDocs={dataset.tenderDocs}
          companyDirectors={dataset.companyDirectors}
          projectMilestones={dataset.projectMilestones}
          projectExpenses={dataset.projectExpenses}
          projectBudgets={dataset.projectBudgets}
          loading={loadingWorkspace}
          seeding={seeding}
          onSeedDemo={handleSeedDemo}
          onNavigate={setActiveSection}
          onOpenNewLead={() => {
            setActiveSection('pipeline');
            setCreateTriggerSection('pipeline');
          }}
          onOpenNewProject={() => {
            setProjectPrefill(null);
            setActiveSection('projects');
            setCreateTriggerSection('projects');
          }}
        />
      )}

      {activeSection === 'company-profile' && (
        <CompanyProfileView
          company={activeCompany}
          userProfile={profile}
          tenderProfiles={dataset.tenderProfiles}
          tenderDocs={dataset.tenderDocs}
          companyDirectors={dataset.companyDirectors}
          businessPlans={dataset.businessPlans}
          onUpdateCompany={async (input) => {
            await updateCompanySettings(companyId, input);
            const updated = { ...activeCompany, ...input };
            setActiveCompany(updated);
            setCompanies((prev) => prev.map((c) => (c.id === companyId ? updated : c)));
          }}
          onSaveProfile={async (data, existingId) => {
            const id = await saveTenderProfile(companyId, data, existingId);
            await refreshDataset(companyId);
            return id;
          }}
          onSaveVaultDoc={async (data) => {
            const id = await saveTenderVaultDoc(companyId, data);
            await refreshDataset(companyId);
            return id;
          }}
          onUpdateVaultDoc={async (docId, updates) => {
            await updateTenderVaultDoc(companyId, docId, updates);
            await refreshDataset(companyId);
          }}
          onDeleteVaultDoc={async (docId) => {
            await deleteSubdoc(companyId, 'tenderDocs', docId);
            await refreshDataset(companyId);
          }}
          onSaveDirector={async (data, existingId) => {
            const id = await saveCompanyDirector(companyId, data, existingId);
            await refreshDataset(companyId);
            return id;
          }}
          onDeleteDirector={async (directorId) => {
            await deleteSubdoc(companyId, 'companyDirectors', directorId);
            await refreshDataset(companyId);
          }}
          onSaveBusinessPlan={async (data, existingId) => {
            const id = await saveBusinessPlan(companyId, data, existingId);
            await refreshDataset(companyId);
            return id;
          }}
          onOpenBusinessPlanBuilder={() => setActiveSection('business-plan')}
          externalCreateOpen={createTriggerSection === 'company-profile'}
          onCloseExternalCreate={() => setCreateTriggerSection(null)}
        />
      )}

      {activeSection === 'pipeline' && (
        <PipelineView
          leads={dataset.leads}
          onSaveLead={async (data, existingId) => {
            await saveLead(companyId, data, existingId);
            await refreshDataset(companyId);
          }}
          onUpdateStage={async (leadId, stage, prob) => {
            await updateLeadStage(companyId, leadId, stage, prob);
            await refreshDataset(companyId);
          }}
          onDeleteLead={async (leadId) => {
            await deleteSubdoc(companyId, 'leads', leadId);
            await refreshDataset(companyId);
          }}
          onConvertToProject={handleConvertLeadToProject}
          externalCreateOpen={createTriggerSection === 'pipeline'}
          onCloseExternalCreate={() => setCreateTriggerSection(null)}
        />
      )}

      {activeSection === 'tenders' && (
        <TenderAssistantView
          company={activeCompany}
          userProfile={profile}
          tenderProfiles={dataset.tenderProfiles}
          tenderDocs={dataset.tenderDocs}
          tenderOpportunities={dataset.tenderOpportunities}
          companyDirectors={dataset.companyDirectors}
          onSaveProfile={async (data, existingId) => {
            const id = await saveTenderProfile(companyId, data, existingId);
            await refreshDataset(companyId);
            return id;
          }}
          onSaveVaultDoc={async (data) => {
            const id = await saveTenderVaultDoc(companyId, data);
            await refreshDataset(companyId);
            return id;
          }}
          onUpdateVaultDoc={async (docId, updates) => {
            await updateTenderVaultDoc(companyId, docId, updates);
            await refreshDataset(companyId);
          }}
          onDeleteVaultDoc={async (docId) => {
            await deleteSubdoc(companyId, 'tenderDocs', docId);
            await refreshDataset(companyId);
          }}
          onSaveOpportunity={async (data, existingId) => {
            const id = await saveTenderOpportunity(companyId, data, existingId);
            await refreshDataset(companyId);
            return id;
          }}
          onUpdateWorkflowAndReminder={async (tenderId, status, reminderEnabled, reminderLeadDays) => {
            await updateTenderWorkflowAndReminder(
              companyId,
              tenderId,
              status,
              reminderEnabled,
              reminderLeadDays,
            );
            await refreshDataset(companyId);
          }}
          onUpdateEnquiryAndBriefing={async (tenderId, details) => {
            await updateTenderEnquiryAndBriefing(companyId, tenderId, details);
            await refreshDataset(companyId);
          }}
          onDeleteOpportunity={async (tenderId) => {
            await deleteSubdoc(companyId, 'tenderOpportunities', tenderId);
            await refreshDataset(companyId);
          }}
          externalCreateOpen={createTriggerSection === 'tenders'}
          onCloseExternalCreate={() => setCreateTriggerSection(null)}
        />
      )}

      {activeSection === 'projects' && (
        <ProjectsView
          projects={dataset.projects}
          projectMilestones={dataset.projectMilestones}
          onSaveProject={async (data, existingId, preloadStandardPhases) => {
            const projectId = await saveProject(companyId, data, existingId);
            if (!existingId && preloadStandardPhases) {
              await seedStandardProjectMilestones(companyId, {
                id: projectId,
                name: data.name,
                startDate: data.startDate,
                targetEndDate: data.targetEndDate,
                superintendent: data.superintendent,
              });
            }
            await refreshDataset(companyId);
          }}
          onDeleteProject={async (projectId) => {
            await deleteSubdoc(companyId, 'projects', projectId);
            await refreshDataset(companyId);
          }}
          onSaveMilestone={async (data, existingId) => {
            await saveProjectMilestone(companyId, data, existingId);
            await refreshDataset(companyId);
          }}
          onUpdateMilestoneProgress={async (milestoneId, progressPct, status) => {
            await updateProjectMilestoneProgress(companyId, milestoneId, progressPct, status);
            await refreshDataset(companyId);
          }}
          onSeedStandardPhases={async (project) => {
            await seedStandardProjectMilestones(companyId, project);
            await refreshDataset(companyId);
          }}
          onSyncProjectProgress={async (projectId, avgProgressPct) => {
            await syncProjectProgressFromMilestones(companyId, projectId, avgProgressPct);
            await refreshDataset(companyId);
          }}
          onDeleteMilestone={async (milestoneId) => {
            await deleteSubdoc(companyId, 'projectMilestones', milestoneId);
            await refreshDataset(companyId);
          }}
          externalCreateOpen={createTriggerSection === 'projects'}
          prefillFromLead={projectPrefill}
          onCloseExternalCreate={() => {
            setCreateTriggerSection(null);
            setProjectPrefill(null);
          }}
        />
      )}

      {activeSection === 'milestones' && (
        <ProjectMilestonePanel
          projects={dataset.projects}
          milestones={dataset.projectMilestones}
          selectedProjectId={milestoneProjectFilter}
          onSelectProject={setMilestoneProjectFilter}
          allowAllProjects
          onSaveMilestone={async (data, existingId) => {
            await saveProjectMilestone(companyId, data, existingId);
            await refreshDataset(companyId);
          }}
          onUpdateMilestoneProgress={async (milestoneId, progressPct, status) => {
            await updateProjectMilestoneProgress(companyId, milestoneId, progressPct, status);
            await refreshDataset(companyId);
          }}
          onSeedStandardPhases={async (project) => {
            await seedStandardProjectMilestones(companyId, project);
            await refreshDataset(companyId);
          }}
          onSyncProjectProgress={async (projectId, avgProgressPct) => {
            await syncProjectProgressFromMilestones(companyId, projectId, avgProgressPct);
            await refreshDataset(companyId);
          }}
          onDeleteMilestone={async (milestoneId) => {
            await deleteSubdoc(companyId, 'projectMilestones', milestoneId);
            await refreshDataset(companyId);
          }}
          externalCreateOpen={createTriggerSection === 'milestones'}
          onCloseExternalCreate={() => setCreateTriggerSection(null)}
        />
      )}

      {activeSection === 'estimates' && (
        <EstimatesView
          estimates={dataset.estimates}
          onSaveEstimate={async (data, existingId) => {
            await saveEstimate(companyId, data, existingId);
            await refreshDataset(companyId);
          }}
          onUpdateStatus={async (estId, status) => {
            await updateEstimateStatus(companyId, estId, status);
            await refreshDataset(companyId);
          }}
          onDeleteEstimate={async (estId) => {
            await deleteSubdoc(companyId, 'estimates', estId);
            await refreshDataset(companyId);
          }}
          externalCreateOpen={createTriggerSection === 'estimates'}
          onCloseExternalCreate={() => setCreateTriggerSection(null)}
        />
      )}

      {activeSection === 'expenses' && (
        <ExpensesBudgetView
          projects={dataset.projects}
          subcontractors={dataset.subcontractors}
          estimates={dataset.estimates}
          expenses={dataset.projectExpenses}
          budgets={dataset.projectBudgets}
          onSaveExpense={async (data, existingId) => {
            const id = await saveProjectExpense(companyId, data, existingId);
            await refreshDataset(companyId);
            return id;
          }}
          onUpdateExpensePaymentStatus={async (expenseId, status) => {
            await updateProjectExpensePaymentStatus(companyId, expenseId, status);
            await refreshDataset(companyId);
          }}
          onDeleteExpense={async (expenseId) => {
            await deleteSubdoc(companyId, 'projectExpenses', expenseId);
            await refreshDataset(companyId);
          }}
          onSaveBudget={async (data) => {
            const id = await saveProjectBudget(companyId, data);
            await refreshDataset(companyId);
            return id;
          }}
          onSyncProjectSpent={async (projectId, actualSpendTotal) => {
            await syncProjectSpentToDate(companyId, projectId, actualSpendTotal);
            await refreshDataset(companyId);
          }}
          externalCreateOpen={createTriggerSection === 'expenses'}
          onCloseExternalCreate={() => setCreateTriggerSection(null)}
        />
      )}

      {activeSection === 'business-plan' && (
        <BusinessPlanBuilderView
          company={activeCompany}
          businessPlans={dataset.businessPlans}
          projects={dataset.projects}
          leads={dataset.leads}
          tenderProfiles={dataset.tenderProfiles}
          companyDirectors={dataset.companyDirectors}
          onSavePlan={async (data, existingId) => {
            const id = await saveBusinessPlan(companyId, data, existingId);
            await refreshDataset(companyId);
            return id;
          }}
          onDeletePlan={async (planId) => {
            await deleteSubdoc(companyId, 'businessPlans', planId);
            await refreshDataset(companyId);
          }}
          externalCreateOpen={createTriggerSection === 'business-plan'}
          onCloseExternalCreate={() => setCreateTriggerSection(null)}
        />
      )}

      {activeSection === 'subcontractors' && (
        <SubcontractorsView
          subcontractors={dataset.subcontractors}
          subcontractorDocs={dataset.subcontractorDocs}
          dispatches={dataset.dispatches}
          projects={dataset.projects}
          onSaveSubcontractor={async (data, existingId) => {
            await saveSubcontractor(companyId, data, existingId);
            await refreshDataset(companyId);
          }}
          onDeleteSubcontractor={async (subId) => {
            await deleteSubdoc(companyId, 'subcontractors', subId);
            await refreshDataset(companyId);
          }}
          onSaveDocument={async (data, syncParentCoi) => {
            const docId = await saveSubcontractorDoc(companyId, data, syncParentCoi);
            await refreshDataset(companyId);
            return docId;
          }}
          onUpdateDocumentStatus={async (docId, subId, status, exp) => {
            await updateSubcontractorDocStatus(companyId, docId, subId, status, exp);
            await refreshDataset(companyId);
          }}
          onDeleteDocument={async (docId) => {
            await deleteSubdoc(companyId, 'subcontractorDocs', docId);
            await refreshDataset(companyId);
          }}
          onSaveDispatch={async (data, existingId) => {
            await saveDispatch(companyId, data, existingId);
            await refreshDataset(companyId);
          }}
          onUpdateDispatchStatus={async (dispatchId, status) => {
            await updateDispatchStatus(companyId, dispatchId, status);
            await refreshDataset(companyId);
          }}
          onDeleteDispatch={async (dispatchId) => {
            await deleteSubdoc(companyId, 'dispatches', dispatchId);
            await refreshDataset(companyId);
          }}
          externalCreateOpen={createTriggerSection === 'subcontractors'}
          onCloseExternalCreate={() => setCreateTriggerSection(null)}
          onOpenExpenses={() => setActiveSection('expenses')}
        />
      )}

      {activeSection === 'field-logs' && (
        <FieldLogsView
          dailyLogs={dataset.dailyLogs}
          projects={dataset.projects}
          onSaveLog={async (data, existingId) => {
            await saveFieldLog(companyId, data, existingId);
            await refreshDataset(companyId);
          }}
          onUpdateStatus={async (logId, status) => {
            await updateFieldLogStatus(companyId, logId, status);
            await refreshDataset(companyId);
          }}
          onDeleteLog={async (logId) => {
            await deleteSubdoc(companyId, 'dailyLogs', logId);
            await refreshDataset(companyId);
          }}
          externalCreateOpen={createTriggerSection === 'field-logs'}
          onCloseExternalCreate={() => setCreateTriggerSection(null)}
        />
      )}

      {activeSection === 'clients' && (
        <ClientsView
          clients={dataset.clients}
          onSaveClient={async (data, existingId) => {
            await saveClient(companyId, data, existingId);
            await refreshDataset(companyId);
          }}
          onDeleteClient={async (clientId) => {
            await deleteSubdoc(companyId, 'clients', clientId);
            await refreshDataset(companyId);
          }}
          externalCreateOpen={createTriggerSection === 'clients'}
          onCloseExternalCreate={() => setCreateTriggerSection(null)}
        />
      )}

      {activeSection === 'settings' && (
        <WorkspaceSettingsView
          company={activeCompany}
          projects={dataset.projects}
          leads={dataset.leads}
          subcontractors={dataset.subcontractors}
          onUpdateCompany={async (input) => {
            await updateCompanySettings(companyId, input);
            const updated = { ...activeCompany, ...input };
            setActiveCompany(updated);
            setCompanies((prev) => prev.map((c) => (c.id === companyId ? updated : c)));
          }}
          onChangePlan={async (tier: PlanTier) => {
            await updateCompanyPlanTier(companyId, tier);
            const updated = { ...activeCompany, planTier: tier };
            setActiveCompany(updated);
            setCompanies((prev) => prev.map((c) => (c.id === companyId ? updated : c)));
          }}
          onCreateCompany={async (input) => {
            const created = await createCompanyWorkspace(input);
            setCompanies((prev) => [created, ...prev]);
            setActiveCompany(created);
            await refreshDataset(created.id);
          }}
          onSaveTheme={async (theme: CompanyBrandTheme) => {
            const saved = await updateCompanyBrandTheme(companyId, theme);
            const updated = { ...activeCompany, brandTheme: saved };
            setActiveCompany(updated);
            setCompanies((prev) => prev.map((c) => (c.id === companyId ? updated : c)));
          }}
          firebaseUser={user}
          onUserRefreshed={(refreshed) => setUser(refreshed)}
          onOpenCompanyProfile={() => setActiveSection('company-profile')}
        />
      )}
      </Suspense>
    </WorkspaceLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApplication />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
