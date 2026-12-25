import React, { useEffect, useMemo, useState } from 'react';
import { Edit2, Plus, Search, Trash2 } from 'lucide-react';
import {
  ClientAccount,
  ClientSector,
  ClientStatus,
  VALIDATION_LIMITS,
} from '../../types/crm';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { StatusText } from '../ui/StatusText';

interface ClientsViewProps {
  clients: ClientAccount[];
  onSaveClient: (
    data: Omit<ClientAccount, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<void>;
  onDeleteClient: (clientId: string) => Promise<void>;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
}

const SECTORS: ClientSector[] = ['Commercial', 'Industrial', 'Residential', 'Civic'];

export function ClientsView({
  clients,
  onSaveClient,
  onDeleteClient,
  externalCreateOpen,
  onCloseExternalCreate,
}: ClientsViewProps) {
  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClientAccount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClientAccount | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [form, setForm] = useState({
    organizationName: '',
    primaryContact: '',
    email: '',
    phone: '',
    billingAddress: '',
    sector: 'Commercial' as ClientSector,
    status: 'active' as ClientStatus,
  });

  const isDialogOpen = modalOpen || Boolean(externalCreateOpen);

  useEffect(() => {
    if (externalCreateOpen) {
      setEditing(null);
      setForm({
        organizationName: '',
        primaryContact: '',
        email: '',
        phone: '',
        billingAddress: '',
        sector: 'Commercial',
        status: 'active',
      });
      setFormError(null);
    }
  }, [externalCreateOpen]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      organizationName: '',
      primaryContact: '',
      email: '',
      phone: '',
      billingAddress: '',
      sector: 'Commercial',
      status: 'active',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (c: ClientAccount) => {
    setEditing(c);
    setForm({
      organizationName: c.organizationName,
      primaryContact: c.primaryContact,
      email: c.email,
      phone: c.phone,
      billingAddress: c.billingAddress,
      sector: c.sector,
      status: c.status,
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
    return clients.filter((c) => {
      if (sectorFilter !== 'all' && c.sector !== sectorFilter) return false;
      if (!q) return true;
      return (
        c.organizationName.toLowerCase().includes(q) ||
        c.primaryContact.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
      );
    });
  }, [clients, search, sectorFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.organizationName.trim().length < VALIDATION_LIMITS.orgNameMin) {
      setFormError('Organization name must be at least 2 characters.');
      return;
    }
    if (form.primaryContact.trim().length < VALIDATION_LIMITS.displayNameMin) {
      setFormError('Primary contact is required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSaveClient(form, editing?.id);
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save client.');
    } finally {
      setSaving(false);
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
              placeholder="Search client accounts or contacts..."
              aria-label="Search clients"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            aria-label="Filter by sector"
            className="w-full sm:w-auto px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Sectors</option>
            {SECTORS.map((s) => (
              <option key={s} value={s}>
                {s}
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
          <span>Add Client Account</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No client accounts found
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900"
          >
            Add First Client
          </button>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-6">Organization</th>
                  <th className="py-3 px-4">Primary Contact</th>
                  <th className="py-3 px-4">Sector</th>
                  <th className="py-3 px-4">Billing Address</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {filtered.map((client) => (
                  <tr
                    key={client.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3 px-6 font-medium text-slate-900 dark:text-slate-100">
                      {client.organizationName}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-900 dark:text-slate-100">
                        {client.primaryContact}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {client.email}
                        {client.phone && ` · ${client.phone}`}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {client.sector}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {client.billingAddress || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText
                        label={
                          client.status === 'active'
                            ? 'Active'
                            : client.status === 'prospect'
                              ? 'Prospect'
                              : 'Archived'
                        }
                        tone={
                          client.status === 'active'
                            ? 'nominal'
                            : client.status === 'prospect'
                              ? 'warning'
                              : 'neutral'
                        }
                      />
                    </td>
                    <td className="py-3 px-6 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(client)}
                          aria-label={`Edit ${client.organizationName}`}
                          className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(client)}
                          aria-label={`Delete ${client.organizationName}`}
                          className="p-1.5 rounded text-slate-500 hover:text-red-600"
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

      <Modal
        open={isDialogOpen}
        onClose={closeModal}
        title={editing ? 'Edit Client Account' : 'New Client Account'}
        subtitle="Developer, municipal, or corporate owner account details"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Organization Name *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.orgNameMax}
                value={form.organizationName}
                onChange={(e) => setForm({ ...form, organizationName: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Primary Contact *
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.displayNameMax}
                value={form.primaryContact}
                onChange={(e) => setForm({ ...form, primaryContact: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Sector
              </label>
              <select
                value={form.sector}
                onChange={(e) => setForm({ ...form, sector: e.target.value as ClientSector })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {SECTORS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Email
              </label>
              <input
                type="email"
                maxLength={VALIDATION_LIMITS.emailMax}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Phone
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.phoneMax}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Billing Address
              </label>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.addressMax}
                value={form.billingAddress}
                onChange={(e) => setForm({ ...form, billingAddress: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Account Status
              </label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as ClientStatus })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="active">Active</option>
                <option value="prospect">Prospect</option>
                <option value="archived">Archived</option>
              </select>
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
              {saving ? 'Saving...' : editing ? 'Save Client' : 'Create Client'}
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
            await onDeleteClient(deleteTarget.id);
            setDeleteTarget(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Unable to delete client account.');
            setDeleteTarget(null);
          }
        }}
        title="Delete Client Account"
        message={`Remove ${deleteTarget?.organizationName ?? ''} from your client directory?`}
        confirmLabel="Delete"
        destructive
      />
    </div>
  );
}
