import React, { useState, useEffect } from 'react';
import {
  Shield,
  Lock,
  AlertTriangle,
  CheckCircle2,
  Download,
  Users,
  History,
  LogOut,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, fromPaise, toPaise } from '../lib/money';
import { todayISO } from '../lib/dates';
import {
  recalculateAllBalances,
  type ReconcileReport,
} from '../lib/reconcile';
import {
  ROLES,
  type AuditLogEntry,
  type CompanySettings,
  type UserProfile,
  type UserRole,
} from '../lib/schema';
import {
  fetchAllDataForBackup,
  fetchDeletedDocs,
  purgeProjectData,
  resolveAlert,
  restoreSoftDeletedDoc,
  saveCompanySettings,
  subscribeCollection,
  updateUserByOwner,
  type TrashCollectionKey,
} from '../lib/firestoreService';
import { downloadJson, exportToExcel } from '../lib/excel';

type SettingsTab = 'alerts' | 'company' | 'users' | 'audit' | 'trash' | 'reconcile' | 'backup';

export function SettingsScreen() {
  const { profile, settings, projects, cashHolders, alerts, signOut } = useApp();
  const { t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>('alerts');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [recReport, setRecReport] = useState<ReconcileReport | null>(null);
  const [recBusy, setRecBusy] = useState(false);

  const isOwner = profile?.role === 'owner';
  const isOwnerOrAcc = isOwner || profile?.role === 'accountant';

  // Company settings form
  const [companyName, setCompanyName] = useState(settings.companyName);
  const [lockedUntilDate, setLockedUntilDate] = useState(settings.lockedUntilDate);
  const [cashThresh, setCashThresh] = useState(String(fromPaise(settings.cashAlertThresholdPaise)));
  const [backdatedDays, setBackdatedDays] = useState(String(settings.backdatedDaysThreshold));
  const [miscVis, setMiscVis] = useState<CompanySettings['miscDemandVisibility']>(
    settings.miscDemandVisibility
  );

  useEffect(() => {
    setCompanyName(settings.companyName);
    setLockedUntilDate(settings.lockedUntilDate);
    setCashThresh(String(fromPaise(settings.cashAlertThresholdPaise)));
    setBackdatedDays(String(settings.backdatedDaysThreshold));
    setMiscVis(settings.miscDemandVisibility);
  }, [settings]);

  // Users, audit & trash subscriptions (on-demand only — zero startup reads!)
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [trashCol, setTrashCol] = useState<TrashCollectionKey>('cashEntries');
  const [trashItems, setTrashItems] = useState<Array<Record<string, unknown> & { id: string }>>([]);
  const [trashLoading, setTrashLoading] = useState(false);
  const [purgeProjId, setPurgeProjId] = useState('');
  const [purgeConfirm, setPurgeConfirm] = useState('');
  const [purging, setPurging] = useState(false);
  const [purgeProgress, setPurgeProgress] = useState('');

  const loadTrash = async (col: TrashCollectionKey) => {
    setTrashLoading(true);
    try {
      setTrashItems(await fetchDeletedDocs(col));
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Could not load trash');
    } finally {
      setTrashLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'trash' && isOwner) {
      loadTrash(trashCol);
    }
  }, [tab, trashCol, isOwner]);

  useEffect(() => {
    if (tab === 'users' && isOwner) {
      return subscribeCollection<UserProfile>('users', setUsers, { includeDeleted: true });
    }
  }, [tab, isOwner]);

  useEffect(() => {
    if (tab === 'audit' && isOwnerOrAcc) {
      return subscribeCollection<AuditLogEntry>('auditLogs', setAuditLogs, {
        orderField: 'at',
        orderDir: 'desc',
        max: 150,
        includeDeleted: true,
      });
    }
  }, [tab, isOwnerOrAcc]);

  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(''), 3500);
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isOwner) return;
    setBusy(true);
    try {
      await saveCompanySettings(profile, settings, {
        companyName: companyName.trim() || 'Road Construction ERP',
        fyStartMonth: settings.fyStartMonth || 4,
        lockedUntilDate: lockedUntilDate || '',
        cashAlertThresholdPaise: Math.max(0, toPaise(cashThresh)),
        backdatedDaysThreshold: Math.max(0, Math.round(Number(backdatedDays) || 0)),
        miscDemandVisibility: miscVis,
      });
      flash('Company settings & period lock saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolve = async (alertId: string) => {
    if (!profile) return;
    const al = alerts.find((a) => a.id === alertId);
    if (!al) return;
    const note = window.prompt('Resolution note:');
    if (note === null) return;
    await resolveAlert(profile, al, note || 'Reviewed');
    flash('Alert marked resolved.');
  };

  const handleBackup = async () => {
    setBusy(true);
    try {
      const data = await fetchAllDataForBackup(isOwnerOrAcc);
      const stamp = todayISO();
      downloadJson(`road-erp-backup-${stamp}.json`, data);
      const sheets = Object.entries(data).map(([name, rows]) => ({ name, rows }));
      exportToExcel(`road-erp-backup-${stamp}.xlsx`, sheets);
      flash('Downloaded full JSON + multi-sheet Excel backup.');
    } finally {
      setBusy(false);
    }
  };

  const openAlerts = alerts.filter((a) => !a.resolved);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('settings')}</h1>
          <p className="text-xs text-slate-500">
            Signed in as <b>{profile?.name}</b> ({profile?.email}) — Role:{' '}
            <span className="capitalize font-semibold">{profile?.role}</span>
          </p>
        </div>
        <button type="button" onClick={signOut} className="btn-secondary lg:hidden">
          <LogOut className="h-4 w-4" />
          {t('signOut')}
        </button>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          {msg}
        </div>
      )}

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[
          { key: 'alerts', label: `Alerts (${openAlerts.length})`, icon: <AlertTriangle className="h-3.5 w-3.5" />, show: true },
          { key: 'company', label: 'Company & Lock', icon: <Lock className="h-3.5 w-3.5" />, show: isOwner },
          { key: 'users', label: 'Users & Roles', icon: <Users className="h-3.5 w-3.5" />, show: isOwner },
          { key: 'audit', label: 'Audit Log', icon: <History className="h-3.5 w-3.5" />, show: isOwnerOrAcc },
          { key: 'trash', label: 'Deleted / Trash', icon: <Trash2 className="h-3.5 w-3.5" />, show: isOwner },
          { key: 'reconcile', label: 'Recalculate', icon: <RotateCcw className="h-3.5 w-3.5" />, show: isOwner },
          { key: 'backup', label: 'Backup', icon: <Download className="h-3.5 w-3.5" />, show: isOwnerOrAcc },
        ]
          .filter((x) => x.show)
          .map((x) => (
            <button
              key={x.key}
              type="button"
              onClick={() => setTab(x.key as SettingsTab)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                tab === x.key
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              {x.icon}
              {x.label}
            </button>
          ))}
      </div>

      {/* ALERTS */}
      {tab === 'alerts' && (
        <div className="card divide-y divide-slate-100 p-0">
          {alerts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">No alerts raised yet.</div>
          ) : (
            alerts.map((al) => (
              <div
                key={al.id}
                className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 ${
                  al.resolved ? 'bg-slate-50 opacity-60' : al.severity === 'critical' ? 'bg-rose-50' : 'bg-amber-50/50'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <span className={`rounded px-1.5 py-0.5 uppercase ${al.severity === 'critical' ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'}`}>
                      {al.severity}
                    </span>
                    <span className="text-slate-600">{al.date}</span>
                    <span className="text-slate-400">{al.type}</span>
                  </div>
                  <div className="text-sm text-slate-900">{al.message}</div>
                  {al.resolvedNote && (
                    <div className="text-xs text-emerald-700">Resolved: {al.resolvedNote}</div>
                  )}
                </div>
                {!al.resolved && isOwnerOrAcc && (
                  <button type="button" onClick={() => handleResolve(al.id)} className="btn-secondary text-xs">
                    {t('resolve')}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* COMPANY & PERIOD LOCK */}
      {tab === 'company' && isOwner && (
        <form onSubmit={handleSaveCompany} className="card space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Company Name</label>
              <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} required className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Period Lock Until Date (server-enforced!)
              </label>
              <input type="date" value={lockedUntilDate} onChange={(e) => setLockedUntilDate(e.target.value)} className="input-field" />
              <p className="mt-1 text-[11px] text-slate-400">Leave blank to keep all dates open. Non-owners cannot add/edit on or before this date.</p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                High Cash Alert Threshold (₹)
              </label>
              <input value={cashThresh} onChange={(e) => setCashThresh(e.target.value)} inputMode="decimal" className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Back-dated Entry Alert (days)
              </label>
              <input type="number" min={0} value={backdatedDays} onChange={(e) => setBackdatedDays(e.target.value)} className="input-field" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                <Shield className="mr-1 inline h-3.5 w-3.5" />
                Visibility for Misc / Local Demand (Police / Rangbazi / Chanda)
              </label>
              <select value={miscVis} onChange={(e) => setMiscVis(e.target.value as CompanySettings['miscDemandVisibility'])} className="input-field">
                <option value="owner_only">Owner Only (hidden from Accountant &amp; Munshi)</option>
                <option value="owner_accountant">Owner + Accountant (hidden from Munshi)</option>
              </select>
            </div>
          </div>
          <button type="submit" disabled={busy} className="btn-primary">
            {busy ? 'Saving...' : 'Save Settings'}
          </button>
        </form>
      )}

      {/* USERS & ROLES */}
      {tab === 'users' && isOwner && (
        <div className="card divide-y divide-slate-100 p-0">
          {users.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">No users found.</div>
          ) : (
            users.map((u) => (
              <div key={u.uid} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {u.name} {u.uid === profile?.uid && <span className="text-xs text-orange-600">(You)</span>}
                  </div>
                  <div className="text-xs text-slate-500">{u.email}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    disabled={u.uid === profile?.uid}
                    value={u.role}
                    onChange={(e) =>
                      updateUserByOwner(profile!, u.uid, u, { role: e.target.value as UserRole }).catch((err) =>
                        window.alert(err instanceof Error ? err.message : 'Role update failed')
                      )
                    }
                    className="input-field w-32 py-1.5 text-xs"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                  <select
                    value={u.cashHolderId || ''}
                    onChange={(e) =>
                      updateUserByOwner(profile!, u.uid, u, { cashHolderId: e.target.value || null }).catch((err) =>
                        window.alert(err instanceof Error ? err.message : 'Update failed')
                      )
                    }
                    className="input-field w-36 py-1.5 text-xs"
                  >
                    <option value="">No holder link</option>
                    {cashHolders.map((h) => (
                      <option key={h.id} value={h.id}>{h.name}</option>
                    ))}
                  </select>
                  <select
                    multiple
                    value={u.projectIds || []}
                    onChange={(e) => {
                      const vals = Array.from(e.target.selectedOptions).map((o) => o.value);
                      updateUserByOwner(profile!, u.uid, u, { projectIds: vals }).catch((err) =>
                        window.alert(err instanceof Error ? err.message : 'Project assignment failed')
                      );
                    }}
                    className="input-field h-14 w-40 py-1 text-[11px]"
                    title="Ctrl/Cmd click to assign projects"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={u.uid === profile?.uid}
                    onClick={() =>
                      updateUserByOwner(profile!, u.uid, u, { active: !u.active }).catch((err) =>
                        window.alert(err instanceof Error ? err.message : 'Status update failed')
                      )
                    }
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                      u.active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {u.active ? 'Active' : 'Activate'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* AUDIT LOG */}
      {tab === 'audit' && isOwnerOrAcc && (
        <div className="card overflow-hidden p-0">
          {auditLogs.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">No audit logs yet.</div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {auditLogs.map((l) => (
                <div key={l.id} className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {l.byName || l.byUid} · <span className="uppercase text-orange-600">{l.action}</span> · {l.collection}/{l.docId}
                    </span>
                    <span className="text-[11px] text-slate-400">{l.reason || ''}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* OWNER-ONLY DELETED / TRASH RESTORE (#17) */}
      {tab === 'trash' && isOwner && (
        <div className="space-y-4">
          {/* Permanently Delete All Data for a Project */}
          <div className="card space-y-3 border-rose-300 bg-rose-50/50">
            <div>
              <h2 className="text-sm font-bold text-rose-900">
                Delete All Data for a Project (Permanent)
              </h2>
              <p className="mt-0.5 text-xs text-rose-800/80">
                Removes that project and <b>every</b> linked record (cashbook, ledger, subcontracts, attendance, diesel, machine logs, procurement, stock, transfers, HMP, dispatch, BOQ, DPR, extra claims, RA bills, rent &amp; alerts). Keeps your login, other projects, shared masters, and the immutable audit log untouched.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <select
                value={purgeProjId}
                onChange={(e) => {
                  setPurgeProjId(e.target.value);
                  setPurgeConfirm('');
                }}
                className="input-field bg-white text-xs"
              >
                <option value="">Select Project to wipe...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={purgeConfirm}
                onChange={(e) => setPurgeConfirm(e.target.value)}
                disabled={!purgeProjId || purging}
                placeholder={
                  purgeProjId
                    ? `Type "${projects.find((p) => p.id === purgeProjId)?.code || 'DELETE'}" to confirm`
                    : 'Select a project first'
                }
                className="input-field bg-white text-xs"
              />
              <button
                type="button"
                disabled={
                  purging ||
                  !purgeProjId ||
                  (() => {
                    const target = projects.find((p) => p.id === purgeProjId);
                    if (!target) return true;
                    const typed = purgeConfirm.trim().toLowerCase();
                    return typed !== target.code.toLowerCase() && typed !== target.name.toLowerCase();
                  })()
                }
                onClick={async () => {
                  const target = projects.find((p) => p.id === purgeProjId);
                  if (!profile || !target) return;
                  if (
                    !window.confirm(
                      `PERMANENTLY DELETE all data for "${target.name}" (${target.code})? Download a Backup first — this cannot be undone.`
                    )
                  ) {
                    return;
                  }
                  setPurging(true);
                  setPurgeProgress('Starting project wipe...');
                  try {
                    const res = await purgeProjectData(profile, target, setPurgeProgress);
                    setPurgeProjId('');
                    setPurgeConfirm('');
                    flash(`Permanently deleted ${res.deletedCount} records for "${target.name}".`);
                  } catch (e) {
                    window.alert(e instanceof Error ? e.message : 'Project delete failed');
                  } finally {
                    setPurging(false);
                    setPurgeProgress('');
                  }
                }}
                className="btn-danger !text-xs"
              >
                <Trash2 className="h-4 w-4" />
                {purging ? 'Deleting...' : 'Delete All Project Data'}
              </button>
            </div>
            {purgeProgress && (
              <p className="text-xs font-semibold text-rose-700">{purgeProgress}</p>
            )}
          </div>

          <div className="card flex flex-wrap items-center gap-2 p-3">
            <select
              value={trashCol}
              onChange={(e) => setTrashCol(e.target.value as TrashCollectionKey)}
              className="input-field w-56 text-xs"
            >
              <option value="cashEntries">Cash Entries</option>
              <option value="partyLedger">Party Ledger</option>
              <option value="subcontractEntries">Subcontract Entries</option>
              <option value="machineLogs">Machine Logs</option>
              <option value="fuelPurchases">Fuel Purchases</option>
              <option value="procurements">Procurements</option>
            </select>
            <button type="button" onClick={() => loadTrash(trashCol)} className="btn-secondary text-xs">
              Refresh
            </button>
          </div>
          <div className="card divide-y divide-slate-100 p-0 text-xs">
            {trashLoading ? (
              <div className="p-6 text-center text-slate-400">Loading deleted records...</div>
            ) : trashItems.length === 0 ? (
              <div className="p-6 text-center text-slate-400">No soft-deleted records in {trashCol}.</div>
            ) : (
              trashItems.map((it) => (
                <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      {String(it.date || '')} · {String(it.particular || it.note || it.assetName || it.materialName || it.entryType || it.id)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      ID: {it.id} {it.deletedReason ? `· Reason: ${String(it.deletedReason)}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!profile) return;
                      await restoreSoftDeletedDoc(profile, trashCol, it.id, 'Restored by Owner from Trash');
                      flash(`Restored ${it.id}`);
                      loadTrash(trashCol);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Restore
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* OWNER-ONLY RECALCULATE BALANCES & DAMAGED RECORDS REPORT (ITEMS 1–3) */}
      {tab === 'reconcile' && isOwner && (
        <div className="space-y-4">
          <div className="card space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Recalculate Balances (Dry Run + Apply)
            </h2>
            <p className="text-sm text-slate-600">
              Recomputes every Cash Holder, Party, Site Diesel Tank, and Daily Summary strictly from source records. Always run a <b>Dry Run</b> first to inspect every difference and any historical records damaged by Items 1–3 before applying.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={recBusy}
                onClick={async () => {
                  if (!profile) return;
                  setRecBusy(true);
                  try {
                    const rep = await recalculateAllBalances(profile, settings, true);
                    setRecReport(rep);
                    flash(
                      `Dry run complete: ${rep.balanceDiffs.length} balance diffs, ${rep.dailyDiffs.length} daily diffs, ${rep.damaged.length} damaged records.`
                    );
                  } catch (e) {
                    window.alert(e instanceof Error ? e.message : 'Dry run failed');
                  } finally {
                    setRecBusy(false);
                  }
                }}
                className="btn-secondary"
              >
                <RotateCcw className="h-4 w-4" />
                {recBusy ? 'Scanning...' : 'Run Dry Run Scan'}
              </button>
              {recReport &&
                recReport.dryRun &&
                (recReport.balanceDiffs.length > 0 || recReport.dailyDiffs.length > 0) && (
                  <button
                    type="button"
                    disabled={recBusy}
                    onClick={async () => {
                      if (!profile) return;
                      if (
                        !window.confirm(
                          `Apply ${recReport.balanceDiffs.length} balance and ${recReport.dailyDiffs.length} daily summary fixes? This will be logged in auditLogs.`
                        )
                      ) {
                        return;
                      }
                      setRecBusy(true);
                      try {
                        const rep = await recalculateAllBalances(profile, settings, false);
                        setRecReport(rep);
                        flash(`Applied ${rep.appliedCount} recalculated summary updates.`);
                      } catch (e) {
                        window.alert(e instanceof Error ? e.message : 'Apply failed');
                      } finally {
                        setRecBusy(false);
                      }
                    }}
                    className="btn-primary"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Apply Fixes ({recReport.balanceDiffs.length + recReport.dailyDiffs.length})
                  </button>
                )}
            </div>
          </div>

          {recReport && (
            <>
              <div className="card space-y-2 p-4">
                <h3 className="text-sm font-bold text-slate-900">
                  Balance Differences ({recReport.balanceDiffs.length})
                </h3>
                {recReport.balanceDiffs.length === 0 ? (
                  <p className="text-xs font-medium text-emerald-700">
                    All holder, party, and tank balances match source records.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Summary Key</th>
                          <th className="py-2 pr-3 text-right">Stored</th>
                          <th className="py-2 pr-3 text-right">Expected</th>
                          <th className="py-2 text-right">Diff</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {recReport.balanceDiffs.map((b) => (
                          <tr key={b.key}>
                            <td className="py-2 pr-3 font-mono font-semibold text-slate-800">{b.key}</td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {b.entityType === 'tank' ? `${b.storedPaise / 1000} L` : formatINR(b.storedPaise)}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums font-semibold">
                              {b.entityType === 'tank' ? `${b.expectedPaise / 1000} L` : formatINR(b.expectedPaise)}
                            </td>
                            <td className="py-2 text-right tabular-nums font-bold text-rose-700">
                              {b.entityType === 'tank' ? `${b.diffPaise / 1000} L` : formatINR(b.diffPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="card space-y-2 p-4">
                <h3 className="text-sm font-bold text-slate-900">
                  Daily Summary Differences ({recReport.dailyDiffs.length})
                </h3>
                {recReport.dailyDiffs.length === 0 ? (
                  <p className="text-xs font-medium text-emerald-700">
                    All daily totals match source records.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 text-xs">
                    {recReport.dailyDiffs.map((d) => (
                      <li key={d.key} className="py-2">
                        <span className="font-mono font-semibold text-slate-800">{d.key}</span>{' '}
                        <span className="text-slate-500">({d.changedFields.join(', ')})</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="card space-y-2 p-4">
                <h3 className="text-sm font-bold text-slate-900">
                  Damaged Records Report — Items 1–3 ({recReport.damaged.length})
                </h3>
                {recReport.damaged.length === 0 ? (
                  <p className="text-xs font-medium text-emerald-700">
                    No handover or linkedRef damage detected.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 text-xs">
                    {recReport.damaged.map((item, idx) => (
                      <li key={`${item.docId}_${idx}`} className="py-2">
                        <div className="font-semibold text-amber-800">
                          {item.item} · <span className="font-mono">{item.docId}</span> ({item.date}, {formatINR(item.amountPaise)})
                        </div>
                        <div className="text-slate-600">{item.detail}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* BACKUP */}
      {tab === 'backup' && isOwnerOrAcc && (
        <div className="card space-y-3">
          <h2 className="text-base font-bold text-slate-900">One-Click Full Backup</h2>
          <p className="text-sm text-slate-600">
            Downloads <b>all Firestore collections</b> (Projects, Parties, Materials, Assets, Cash Holders, Aliases, Cashbook, Party Ledger, Alerts, Import History, Summaries &amp; Audit Logs) as both a <b>JSON file</b> and a <b>multi-sheet Excel (.xlsx)</b> workbook directly on your device.
          </p>
          <button type="button" disabled={busy} onClick={handleBackup} className="btn-primary">
            <Download className="h-4 w-4" />
            {busy ? 'Preparing Backup...' : 'Download JSON + Excel Backup'}
          </button>
        </div>
      )}
    </div>
  );
}
