import React, { useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Building2,
  Calculator,
  ClipboardList,
  FileText,
  HardHat,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Moon,
  Radar,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { Company, UserProfile, WorkspaceSection } from '../types/crm';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAInstallControls';

interface WorkspaceLayoutProps {
  profile: UserProfile;
  company: Company;
  companies: Company[];
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  onSwitchCompany: (companyId: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  workspaceError?: string | null;
  onDismissError?: () => void;
  onSignOut: () => void;
  darkMode: boolean;
  onToggleDark: () => void;
  primaryAction?: { label: string; onClick: () => void };
  children: React.ReactNode;
}

const NAV_ITEMS: { id: WorkspaceSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'pipeline', label: 'CRM Pipeline', icon: TrendingUp },
  { id: 'tenders', label: 'Tender Intelligence', icon: Radar },
  { id: 'projects', label: 'Projects', icon: Building2 },
  { id: 'milestones', label: 'Milestones', icon: ListChecks },
  { id: 'estimates', label: 'Estimates', icon: Calculator },
  { id: 'business-plan', label: 'Business Plan', icon: FileText },
  { id: 'subcontractors', label: 'Subcontractors', icon: HardHat },
  { id: 'expenses', label: 'Expenses & Budget', icon: Receipt },
  { id: 'field-logs', label: 'Field Logs', icon: ClipboardList },
  { id: 'clients', label: 'Clients', icon: Users },
  { id: 'company-profile', label: 'Company Profile', icon: ShieldCheck },
  { id: 'settings', label: 'Workspace & Plan', icon: Settings },
];

export const SECTION_LABELS: Record<WorkspaceSection, string> = {
  overview: 'Executive Overview',
  'company-profile': 'Company Profile & Mandatory Compliance',
  pipeline: 'CRM Bid Pipeline',
  tenders: 'Tender Intelligence & Prep',
  projects: 'Active Jobsites',
  milestones: 'Project Milestone Tracker',
  estimates: 'Cost Estimates & Bids',
  'business-plan': 'Business Plan Builder',
  subcontractors: 'Subcontractor Directory',
  expenses: 'Subcontractor Invoices & Expenses',
  'field-logs': 'Daily Field Logs & RFIs',
  clients: 'Client Accounts',
  settings: 'Workspace & SaaS Plan',
};

export function WorkspaceLayout({
  profile,
  company,
  companies,
  activeSection,
  onSelectSection,
  onSwitchCompany,
  onRefresh,
  refreshing,
  workspaceError,
  onDismissError,
  onSignOut,
  darkMode,
  onToggleDark,
  primaryAction,
  children,
}: WorkspaceLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#121713] border-r border-stone-200 dark:border-[#222C24]">
      <div className="px-5 py-3.5 border-b border-stone-200 dark:border-[#222C24] flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandMark
            className="w-7 h-7 shrink-0"
            inverted={darkMode}
            logoUrl={company.brandTheme?.logoUrl}
            alt={`${company.name} logo`}
          />
          <span className="font-display text-[17px] font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            Build and Bloom
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-[#1A241C]"
          aria-label="Close navigation menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Company Tenant Switcher */}
      <div className="px-4 py-3 border-b border-stone-200 dark:border-[#222C24]">
        <label
          htmlFor="company-switcher"
          className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1"
        >
          Active Company
        </label>
        <div className="relative flex items-center">
          <Briefcase className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 pointer-events-none" />
          <select
            id="company-switcher"
            value={company.id}
            onChange={(e) => onSwitchCompany(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs font-medium bnb-bg-strip border border-stone-200 dark:border-[#222C24] rounded-lg text-slate-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--bnb-primary)]"
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span>{company.planTier} Plan</span>
          <span aria-hidden="true">·</span>
          <span className="truncate font-mono">{company.licenseNumber || 'Licensed GC'}</span>
        </div>
      </div>

      {/* Primary Sidebar Navigation */}
      <nav aria-label="Workspace sections" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                onSelectSection(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 lg:py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bnb-btn-primary'
                  : 'text-stone-600 dark:text-stone-300 hover:bg-[#F4F3EE] dark:hover:bg-[#1A241C] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
            {(profile.displayName || 'U').slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {profile.displayName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {profile.email}
            </p>
          </div>
        </div>
        <PWAInstallButton variant="sidebar" />
        <button
          type="button"
          onClick={onSignOut}
          className="w-full min-h-[44px] sm:min-h-0 flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bnb-bg-surface text-slate-900 dark:text-stone-100 flex">
      {/* Skip to main content for keyboard & screen-reader users */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-slate-900 focus:text-white focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[252px] shrink-0 sticky top-0 h-screen print:hidden">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[272px] max-w-[85vw] h-full">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Workspace Header */}
        <header className="sticky top-0 z-20 pt-[env(safe-area-inset-top)] bg-white/95 dark:bg-[#0D110E]/95 backdrop-blur border-b border-stone-200 dark:border-[#222C24] print:hidden">
          <div className="px-3 sm:px-8 py-2.5 sm:py-3.5 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-expanded={mobileMenuOpen}
                className="lg:hidden inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                aria-label="Open navigation menu"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-slate-500 dark:text-slate-400 truncate hidden sm:inline">
                  {company.name}
                </span>
                <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
                <h1 className="font-display font-semibold text-slate-900 dark:text-white truncate">
                  {SECTION_LABELS[activeSection]}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              <PWAInstallButton variant="header" />
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                aria-label="Sync workspace data"
                title="Refresh workspace data"
                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onToggleDark}
                aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
                title={darkMode ? 'Light theme' : 'Dark theme'}
                className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              {primaryAction && (
                <button
                  type="button"
                  onClick={primaryAction.onClick}
                  className="bnb-btn-primary min-h-[44px] sm:min-h-0 px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0"
                >
                  {primaryAction.label}
                </button>
              )}
            </div>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 p-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:p-8 max-w-[1440px] w-full mx-auto focus:outline-none print:p-0 print:max-w-none"
        >
          {workspaceError && (
            <div
              role="alert"
              className="mb-5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-red-800 dark:text-red-200"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                <span>{workspaceError}</span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={refreshing}
                  className="px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white font-medium whitespace-nowrap disabled:opacity-50"
                >
                  {refreshing ? 'Retrying...' : 'Retry Sync'}
                </button>
                {onDismissError && (
                  <button
                    type="button"
                    onClick={onDismissError}
                    className="px-2 py-1.5 font-medium hover:underline whitespace-nowrap"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
