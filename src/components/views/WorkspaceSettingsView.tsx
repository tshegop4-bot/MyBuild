import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { Download, Plus } from 'lucide-react';
import {
  Company,
  CompanyBrandTheme,
  ConstructionProject,
  LeadDeal,
  PlanTier,
  Subcontractor,
  VALIDATION_LIMITS,
} from '../../types/crm';
import { AccountVerificationCard } from '../AccountVerificationCard';
import { BrandThemeEditor } from '../BrandThemeEditor';
import { Modal } from '../ui/Modal';
import { MobileAppSettingsCard } from '../PWAInstallControls';

interface WorkspaceSettingsViewProps {
  company: Company;
  projects: ConstructionProject[];
  leads: LeadDeal[];
  subcontractors: Subcontractor[];
  onUpdateCompany: (input: {
    name: string;
    licenseNumber: string;
    region: string;
    annualRevenueTarget: number;
  }) => Promise<void>;
  onChangePlan: (tier: PlanTier) => Promise<void>;
  onCreateCompany: (input: {
    name: string;
    licenseNumber: string;
    region: string;
    planTier: PlanTier;
    annualRevenueTarget: number;
  }) => Promise<void>;
  onSaveTheme: (theme: CompanyBrandTheme) => Promise<void>;
  firebaseUser: User;
  onUserRefreshed: (user: User) => void;
  onOpenCompanyProfile?: () => void;
}

const PLANS: { tier: PlanTier; price: string; summary: string }[] = [
  {
    tier: 'Starter',
    price: 'R 2 690/mo',
    summary: 'Up to 8 active jobsites, CRM pipeline, and daily field logs.',
  },
  {
    tier: 'Operations',
    price: 'R 6 990/mo',
    summary: 'Unlimited jobsites, COI compliance vault, and crew dispatch board.',
  },
  {
    tier: 'Enterprise',
    price: 'R 15 990/mo',
    summary: 'Multi-division workspaces, portfolio analytics, and dedicated RBAC.',
  },
];

function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (val: string | number) => {
    const s = String(val ?? '');
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function WorkspaceSettingsView({
  company,
  projects,
  leads,
  subcontractors,
  onUpdateCompany,
  onChangePlan,
  onCreateCompany,
  onSaveTheme,
  firebaseUser,
  onUserRefreshed,
  onOpenCompanyProfile,
}: WorkspaceSettingsViewProps) {
  const [form, setForm] = useState({
    name: company.name,
    licenseNumber: company.licenseNumber,
    region: company.region,
    annualRevenueTarget: company.annualRevenueTarget,
  });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [newCompError, setNewCompError] = useState<string | null>(null);

  const [newCompOpen, setNewCompOpen] = useState(false);
  const [newCompForm, setNewCompForm] = useState({
    name: '',
    licenseNumber: '',
    region: 'Gauteng Corridor',
    planTier: 'Operations' as PlanTier,
    annualRevenueTarget: 10000000,
  });

  React.useEffect(() => {
    setForm({
      name: company.name,
      licenseNumber: company.licenseNumber,
      region: company.region,
      annualRevenueTarget: company.annualRevenueTarget,
    });
  }, [company]);

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setSettingsError(null);
    try {
      await onUpdateCompany(form);
      setSavedMsg('Company workspace settings saved.');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Unable to save workspace profile.');
    } finally {
      setSaving(false);
    }
  };

  const handlePlanChange = async (tier: PlanTier) => {
    setSettingsError(null);
    try {
      await onChangePlan(tier);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Unable to change subscription tier.');
    }
  };

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newCompForm.name.trim().length < 2) {
      setNewCompError('Company name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setNewCompError(null);
    try {
      await onCreateCompany(newCompForm);
      setNewCompOpen(false);
      setNewCompForm({
        name: '',
        licenseNumber: '',
        region: 'Gauteng Corridor',
        planTier: 'Operations',
        annualRevenueTarget: 10000000,
      });
    } catch (err) {
      setNewCompError(err instanceof Error ? err.message : 'Unable to create company workspace.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      {settingsError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          <span>{settingsError}</span>
          <button
            type="button"
            onClick={() => setSettingsError(null)}
            className="font-medium underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Company Profile */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Company Workspace Profile
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Manage your general contractor entity, licensing, and annual revenue target
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNewCompOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Company Tenant</span>
          </button>
        </div>

        <form onSubmit={handleSaveCompany} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Company Name
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.companyNameMax}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Contractor License #
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.licenseMax}
                value={form.licenseNumber}
                onChange={(e) => setForm({ ...form, licenseNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Operating Region
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.regionMax}
                value={form.region}
                onChange={(e) => setForm({ ...form, region: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Annual Revenue Target (ZAR)
              </label>
              <input
                type="number"
                min={0}
                step={50000}
                value={form.annualRevenueTarget}
                onChange={(e) =>
                  setForm({ ...form, annualRevenueTarget: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-emerald-700 dark:text-emerald-400">
              {savedMsg || ''}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="bnb-btn-primary px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Company Profile'}
            </button>
          </div>
        </form>
      </section>

      {/* Per-Company Website Theme & Branding */}
      <BrandThemeEditor company={company} onSaveTheme={onSaveTheme} />

      {/* Client Account Verification & Security */}
      <AccountVerificationCard
        user={firebaseUser}
        onUserRefreshed={onUserRefreshed}
        onOpenCompanyProfile={onOpenCompanyProfile}
      />

      {/* SaaS Subscription Tier */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            SaaS Subscription Plan
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Current tier: <span className="font-medium text-slate-900 dark:text-white">{company.planTier}</span>
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {PLANS.map((plan) => {
            const active = company.planTier === plan.tier;
            return (
              <div
                key={plan.tier}
                className={`border rounded-xl p-4 flex flex-col justify-between space-y-4 ${
                  active
                    ? 'border-[var(--bnb-primary)] bg-[var(--bnb-primary-soft)] dark:bg-[#19241B]'
                    : 'border-stone-200 dark:border-[#222C24]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {plan.tier}
                    </h3>
                    <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {plan.price}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {plan.summary}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={active}
                  onClick={() => handlePlanChange(plan.tier)}
                  className={`w-full px-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium rounded-lg transition-colors ${
                    active
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 opacity-80 cursor-default'
                      : 'border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {active ? 'Current Plan' : `Switch to ${plan.tier}`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Mobile App Download (Android & iOS) */}
      <MobileAppSettingsCard />

      {/* CSV Reporting Exports */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Operational CSV Exports
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Download structured spreadsheets for accounting, bonding, or executive review
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `${company.name.replace(/\s+/g, '_')}_projects.csv`,
                ['Code', 'Name', 'Client', 'Status', 'ContractValue', 'SpentToDate', 'ProgressPct'],
                projects.map((p) => [
                  p.projectCode,
                  p.name,
                  p.clientName,
                  p.status,
                  p.contractValue,
                  p.spentToDate,
                  p.progressPct,
                ]),
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Projects ({projects.length})</span>
          </button>

          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `${company.name.replace(/\s+/g, '_')}_pipeline.csv`,
                ['Title', 'Client', 'Sector', 'Stage', 'EstimatedValue', 'Probability'],
                leads.map((l) => [
                  l.title,
                  l.clientName,
                  l.projectType,
                  l.stage,
                  l.estimatedValue,
                  l.probability,
                ]),
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CRM Pipeline ({leads.length})</span>
          </button>

          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `${company.name.replace(/\s+/g, '_')}_subcontractors.csv`,
                ['Company', 'Trade', 'Contact', 'License', 'COIStatus', 'InsuranceExpiry'],
                subcontractors.map((s) => [
                  s.companyName,
                  s.trade,
                  s.contactName,
                  s.licenseNumber,
                  s.coiStatus,
                  s.insuranceExpiry,
                ]),
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Subcontractors ({subcontractors.length})</span>
          </button>
        </div>
      </section>

      <Modal
        open={newCompOpen}
        onClose={() => setNewCompOpen(false)}
        title="Create Company Workspace"
        subtitle="Launch a separate construction division or legal entity"
      >
        <form onSubmit={handleCreateCompany} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Company Name *
            </label>
            <input
              type="text"
              required
              maxLength={VALIDATION_LIMITS.companyNameMax}
              value={newCompForm.name}
              onChange={(e) => setNewCompForm({ ...newCompForm, name: e.target.value })}
              placeholder="e.g. Highveld Civil & Concrete (Pty) Ltd"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                License #
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.licenseMax}
                value={newCompForm.licenseNumber}
                onChange={(e) =>
                  setNewCompForm({ ...newCompForm, licenseNumber: e.target.value })
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Region
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.regionMax}
                value={newCompForm.region}
                onChange={(e) => setNewCompForm({ ...newCompForm, region: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>
          {newCompError && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {newCompError}
            </p>
          )}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setNewCompOpen(false)}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="bnb-btn-primary px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              Create Workspace
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
