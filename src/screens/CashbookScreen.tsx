import React, { useState, useMemo } from 'react';
import {
  Plus,
  Download,
  FileText,
  Trash2,
  Edit3,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, formatINRPdf, parseStrictRupeeInput, fromPaise } from '../lib/money';
import { formatDDMMYYYY, getFY, isDateLocked, todayISO } from '../lib/dates';
import { useStableDraftId } from '../lib/useStableDraftId';
import {
  CASH_ENTRY_TYPES,
  COST_BUCKETS,
  PAYMENT_MODES,
  canAccessMiscDemand,
  isCashInflow,
  type CashEntry,
  type CashEntryType,
  type CostBucket,
  type PaymentMode,
} from '../lib/schema';
import {
  saveCashClose,
  saveCashEntry,
  softDeleteCashEntry,
  restoreSoftDeletedDoc,
} from '../lib/firestoreService';
import { findCrossProjectDuplicatePayment } from '../lib/intelligenceUtils';
import { exportToExcel, exportToPDF } from '../lib/excel';
import { Clock } from 'lucide-react';
import { RecordHistoryModal } from '../components/RecordHistoryModal';
import { UndoToast } from '../components/UndoToast';

const LAST_DEFAULTS_KEY = 'road_erp_cashbook_defaults';

const QUICK_CHIPS: Array<{
  label: string;
  entryType: CashEntryType;
  costBucket: CostBucket;
  particular: string;
}> = [
  { label: 'Tea / Nashta', entryType: 'expense', costBucket: 'overhead', particular: 'Tea / Nashta' },
  { label: 'Diesel', entryType: 'expense', costBucket: 'diesel', particular: 'Diesel' },
  { label: 'Cement Unloading', entryType: 'expense', costBucket: 'material', particular: 'Cement unloading' },
  { label: 'Water Tanker', entryType: 'expense', costBucket: 'material', particular: 'Water tanker trip' },
  { label: 'Khoraki', entryType: 'expense', costBucket: 'labour', particular: 'Daily khoraki' },
];

export function CashbookScreen() {
  const {
    profile,
    settings,
    projects,
    parties,
    cashHolders,
    cashEntries,
    subcontracts,
    cashCloses,
    selectedProjectId,
    getHolderBalancePaise,
    getPartyBalancePaise,
  } = useApp();
  const { t } = useI18n();

  const canSeeMisc = canAccessMiscDemand(profile?.role, settings);
  const canWrite =
    profile?.role === 'owner' ||
    profile?.role === 'accountant' ||
    profile?.role === 'munshi';

  const savedDefaults = useMemo(() => {
    try {
      const raw = localStorage.getItem(LAST_DEFAULTS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }, []);

  // Form modal / panel state (≤6 fields per step!)
  const [showForm, setShowForm] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [editing, setEditing] = useState<CashEntry | null>(null);
  const cashDraftId = useStableDraftId('ce');

  const [entryType, setEntryType] = useState<CashEntryType>('expense');
  const [amountInput, setAmountInput] = useState('');
  const [mode, setMode] = useState<PaymentMode>(savedDefaults.mode || 'cash');
  const [holderId, setHolderId] = useState<string>(
    profile?.cashHolderId || savedDefaults.holderId || cashHolders[0]?.id || ''
  );
  const [date, setDate] = useState<string>(todayISO());
  const [projectId, setProjectId] = useState<string>(
    selectedProjectId || savedDefaults.projectId || projects[0]?.id || ''
  );
  const [costBucket, setCostBucket] = useState<CostBucket>('material');
  const [partyId, setPartyId] = useState<string>('');
  const [subcontractId, setSubcontractId] = useState<string>('');
  const [counterpartHolderId, setCounterpartHolderId] = useState<string>('');
  const [particular, setParticular] = useState<string>('');
  const [editReason, setEditReason] = useState<string>('');

  // Tier 1.3: Munshi "Actual Cash in Pocket" Daily Close
  const [showCashClose, setShowCashClose] = useState(false);
  const [closeHolderId, setCloseHolderId] = useState(
    profile?.cashHolderId || cashHolders[0]?.id || ''
  );
  const [closeActualInput, setCloseActualInput] = useState('');
  const [closeNote, setCloseNote] = useState('');
  const [closingBusy, setClosingBusy] = useState(false);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [toastAlerts, setToastAlerts] = useState<string[]>([]);
  const [toastOk, setToastOk] = useState('');
  const [historyDoc, setHistoryDoc] = useState<{ id: string; label: string } | null>(null);
  const [undoEntry, setUndoEntry] = useState<CashEntry | null>(null);

  // Filters
  const [filterHolder, setFilterHolder] = useState('');
  const [filterBucket, setFilterBucket] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [search, setSearch] = useState('');

  const allowedBuckets = COST_BUCKETS.filter(
    (b) => b !== 'transfer' && (b !== 'misc_demand' || canSeeMisc)
  );

  const filtered = useMemo(() => {
    return cashEntries
      .filter((e) => {
        if (e.costBucket === 'misc_demand' && !canSeeMisc) return false;
        if (selectedProjectId && e.projectId !== selectedProjectId) return false;
        if (filterHolder && e.holderId !== filterHolder) return false;
        if (filterBucket && e.costBucket !== filterBucket) return false;
        if (filterFrom && e.date < filterFrom) return false;
        if (filterTo && e.date > filterTo) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const partyName = parties.find((p) => p.id === e.partyId)?.name?.toLowerCase() ?? '';
          const match =
            (e.particular || '').toLowerCase().includes(q) ||
            (e.category || '').toLowerCase().includes(q) ||
            partyName.includes(q);
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => (a.date === b.date ? (b.clientCreatedAt > a.clientCreatedAt ? 1 : -1) : b.date.localeCompare(a.date)));
  }, [cashEntries, canSeeMisc, selectedProjectId, filterHolder, filterBucket, filterFrom, filterTo, search, parties]);

  const totals = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const e of filtered) {
      if (isCashInflow(e.entryType)) inflow += e.amountPaise;
      else outflow += e.amountPaise;
    }
    return { inflow, outflow, net: inflow - outflow };
  }, [filtered]);

  const openNew = () => {
    setEditing(null);
    cashDraftId.rotate();
    setStep(1);
    setEntryType('expense');
    setAmountInput('');
    setMode(savedDefaults.mode || 'cash');
    setHolderId(profile?.cashHolderId || savedDefaults.holderId || cashHolders[0]?.id || '');
    setDate(todayISO());
    setProjectId(selectedProjectId || savedDefaults.projectId || projects[0]?.id || '');
    setCostBucket('material');
    setPartyId('');
    setSubcontractId('');
    setCounterpartHolderId('');
    setParticular('');
    setEditReason('');
    setFormError('');
    setShowForm(true);
  };

  const openEdit = (entry: CashEntry) => {
    setEditing(entry);
    setStep(1);
    setEntryType(entry.entryType);
    setAmountInput(String(fromPaise(entry.amountPaise)));
    setMode(entry.mode);
    setHolderId(entry.holderId);
    setDate(entry.date);
    setProjectId(entry.projectId || '');
    setCostBucket(entry.costBucket);
    setPartyId(entry.partyId || '');
    setSubcontractId(entry.subcontractId || '');
    setCounterpartHolderId(entry.counterpartHolderId || '');
    setParticular(entry.particular || '');
    setEditReason('');
    setFormError('');
    setShowForm(true);
  };

  const handleNextStep = () => {
    setFormError('');
    const parsed = parseStrictRupeeInput(amountInput);
    if (!parsed.valid || parsed.paise <= 0) {
      setFormError('Enter a valid amount greater than ₹0.');
      return;
    }
    if (!holderId) {
      setFormError('Select a Cash Holder first (add one in Masters if empty).');
      return;
    }
    setStep(2);
  };

  // Tier 1.5: Live Cross-Project Duplicate Payment Guard (±2 days, same party & amount)
  const crossProjDup = useMemo(() => {
    const parsed = parseStrictRupeeInput(amountInput);
    if (!parsed.valid || parsed.paise <= 0 || !partyId || isCashInflow(entryType)) return undefined;
    return findCrossProjectDuplicatePayment(cashEntries, {
      date,
      partyId,
      amountPaise: parsed.paise,
      excludeId: editing?.id,
    });
  }, [amountInput, partyId, date, entryType, cashEntries, editing?.id]);

  const applyQuickChip = (chip: (typeof QUICK_CHIPS)[number]) => {
    setEditing(null);
    cashDraftId.rotate();
    setEntryType(chip.entryType);
    setCostBucket(chip.costBucket);
    setParticular(chip.particular);
    setMode(savedDefaults.mode || 'cash');
    setHolderId(profile?.cashHolderId || savedDefaults.holderId || cashHolders[0]?.id || '');
    setDate(todayISO());
    setProjectId(selectedProjectId || savedDefaults.projectId || projects[0]?.id || '');
    setStep(1);
    setFormError('');
    setShowForm(true);
  };

  const handleSaveCashClose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !closeHolderId) return;
    const parsed = parseStrictRupeeInput(closeActualInput);
    if (!parsed.valid || parsed.paise < 0) {
      window.alert('Enter a valid non-negative cash amount counted in pocket.');
      return;
    }
    const expected = getHolderBalancePaise(closeHolderId);
    const holder = cashHolders.find((h) => h.id === closeHolderId);
    setClosingBusy(true);
    try {
      const today = todayISO();
      await saveCashClose(profile, settings, {
        id: `cc_${closeHolderId}_${today}`,
        date: today,
        fy: getFY(today, settings.fyStartMonth),
        holderId: closeHolderId,
        holderName: holder?.name,
        expectedPaise: expected,
        actualCountedPaise: parsed.paise,
        variancePaise: parsed.paise - expected,
        note: closeNote.trim() || undefined,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      });
      const diff = parsed.paise - expected;
      setShowCashClose(false);
      setCloseActualInput('');
      setCloseNote('');
      setToastOk(
        diff === 0
          ? `Cash Close OK! Pocket matches book (${formatINR(expected)}).`
          : `Cash Close saved with variance ${formatINR(diff)} — alert raised.`
      );
      setTimeout(() => setToastOk(''), 5000);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Cash close failed');
    } finally {
      setClosingBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setFormError('');
    const parsed = parseStrictRupeeInput(amountInput);
    if (!parsed.valid || parsed.paise <= 0) {
      setFormError('Invalid amount.');
      return;
    }
    if (entryType === 'handover_out' && (!counterpartHolderId || counterpartHolderId === holderId)) {
      setFormError('Select a different Cash Holder for handover.');
      return;
    }

    // Check possible duplicate in loaded entries
    const dupMatch = !editing
      ? cashEntries.find(
          (x) =>
            !x.deleted &&
            x.date === date &&
            x.holderId === holderId &&
            x.amountPaise === parsed.paise &&
            (x.partyId || '') === (partyId || '') &&
            x.entryType === entryType
        )
      : undefined;

    setSaving(true);
    try {
      const effectiveBucket: CostBucket =
        entryType === 'topup' || entryType === 'handover_out' || entryType === 'handover_in'
          ? 'transfer'
          : costBucket;

      if (profile.role === 'munshi' && partyId && !projectId) {
        setFormError('Select a Project when linking a Party/Supplier entry.');
        setSaving(false);
        return;
      }

      const { alertMessages } = await saveCashEntry({
        entry: {
          id: editing?.id || cashDraftId.getId(),
          date,
          holderId,
          entryType,
          amountPaise: parsed.paise,
          mode,
          category: effectiveBucket,
          costBucket: effectiveBucket,
          projectId: projectId || undefined,
          partyId: partyId || undefined,
          subcontractId: subcontractId || undefined,
          counterpartHolderId: entryType === 'handover_out' ? counterpartHolderId : undefined,
          particular: particular.trim() || t(entryType),
        },
        oldEntry: editing,
        settings,
        actor: profile,
        currentHolderBalancePaise: getHolderBalancePaise(holderId),
        currentPartyBalancePaise: partyId ? getPartyBalancePaise(partyId) : undefined,
        duplicateMatchId: dupMatch?.id,
        editReason: editReason.trim() || undefined,
      });

      try {
        localStorage.setItem(
          LAST_DEFAULTS_KEY,
          JSON.stringify({ holderId, projectId, mode })
        );
      } catch {
        // ignore
      }

      setShowForm(false);
      cashDraftId.rotate();
      setToastOk(`Saved ${formatINR(parsed.paise)} (${t(entryType)})`);
      setToastAlerts(alertMessages);
      setTimeout(() => setToastOk(''), 4000);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (entry: CashEntry) => {
    if (!profile) return;
    const reason = window.prompt('Reason for deleting this entry (kept in audit log):');
    if (reason === null) return;
    try {
      await softDeleteCashEntry(profile, entry, settings, reason || 'Deleted by user');
      setUndoEntry(entry);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleExportExcel = () => {
    const rows = filtered.map((e) => ({
      Date: formatDDMMYYYY(e.date),
      Type: e.entryType,
      Holder: cashHolders.find((h) => h.id === e.holderId)?.name ?? '',
      Project: projects.find((p) => p.id === e.projectId)?.name ?? '',
      CostHead: e.costBucket,
      Party: parties.find((p) => p.id === e.partyId)?.name ?? '',
      Mode: e.mode.toUpperCase(),
      Particular: e.particular,
      Inflow_INR: isCashInflow(e.entryType) ? fromPaise(e.amountPaise) : 0,
      Outflow_INR: isCashInflow(e.entryType) ? 0 : fromPaise(e.amountPaise),
      SourceSheet: e.importMeta?.sheetName ?? '',
      SourceRow: e.importMeta?.rowNumber ?? '',
    }));
    exportToExcel(`cashbook-${todayISO()}.xlsx`, [{ name: 'Cashbook', rows }]);
  };

  const handleExportPDF = () => {
    const rows = filtered.map((e) => [
      formatDDMMYYYY(e.date),
      cashHolders.find((h) => h.id === e.holderId)?.name ?? '-',
      e.entryType,
      parties.find((p) => p.id === e.partyId)?.name ?? '-',
      e.particular,
      e.mode.toUpperCase(),
      isCashInflow(e.entryType) ? formatINRPdf(e.amountPaise) : '',
      !isCashInflow(e.entryType) ? formatINRPdf(e.amountPaise) : '',
    ]);
    exportToPDF({
      title: `${settings.companyName} — Cashbook`,
      subtitle: `Entries: ${filtered.length} | In: ${formatINRPdf(totals.inflow)} | Out: ${formatINRPdf(totals.outflow)}`,
      columns: ['Date', 'Holder', 'Type', 'Party', 'Particular', 'Mode', 'In', 'Out'],
      rows,
      footerRow: ['TOTAL', '', '', '', '', '', formatINRPdf(totals.inflow), formatINRPdf(totals.outflow)],
      filename: `cashbook-${todayISO()}.pdf`,
      orientation: 'landscape',
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('cashbook')}</h1>
          <p className="text-xs text-slate-500">
            Single-entry cashbook: advances/payments auto-post to Party Ledger
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleExportExcel} className="btn-secondary">
            <Download className="h-4 w-4" />
            {t('exportExcel')}
          </button>
          <button type="button" onClick={handleExportPDF} className="btn-secondary">
            <FileText className="h-4 w-4" />
            {t('exportPdf')}
          </button>
          {canWrite && (
            <>
              <button type="button" onClick={() => setShowCashClose(!showCashClose)} className="btn-secondary">
                Daily Cash Close
              </button>
              <button type="button" onClick={openNew} className="btn-primary">
                <Plus className="h-4 w-4" />
                {t('newCashEntry')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tier 1.4: 5-Second Quick-Entry Chips for Munshi */}
      {canWrite && (
        <div className="no-print flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-500">Quick:</span>
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => applyQuickChip(chip)}
              className="rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-800 transition hover:bg-orange-100"
            >
              + {chip.label}
            </button>
          ))}
        </div>
      )}

      {/* Tier 1.3: Munshi "Actual Cash in Pocket" Daily Close */}
      {showCashClose && (
        <form onSubmit={handleSaveCashClose} className="card space-y-3 border-emerald-300 bg-emerald-50/40">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">End-of-Day Cash Count (Actual Cash in Pocket)</h2>
            <button type="button" onClick={() => setShowCashClose(false)} className="text-xs text-slate-500">
              {t('cancel')}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <select
              value={closeHolderId}
              onChange={(e) => setCloseHolderId(e.target.value)}
              required
              className="input-field"
            >
              <option value="">Select Holder...</option>
              {(profile?.role === 'munshi' && profile.cashHolderId
                ? cashHolders.filter((h) => h.id === profile.cashHolderId)
                : cashHolders
              ).map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} (Book: {formatINR(getHolderBalancePaise(h.id))})
                </option>
              ))}
            </select>
            <input
              type="text"
              inputMode="decimal"
              required
              value={closeActualInput}
              onChange={(e) => setCloseActualInput(e.target.value)}
              placeholder="Actual counted ₹ *"
              className="input-field font-bold"
            />
            <input
              type="text"
              value={closeNote}
              onChange={(e) => setCloseNote(e.target.value)}
              placeholder="Reason if mismatch"
              className="input-field"
            />
            <button type="submit" disabled={closingBusy} className="btn-primary">
              {closingBusy ? 'Saving...' : 'Save Close'}
            </button>
          </div>
          {cashCloses.length > 0 && (
            <div className="text-[11px] text-slate-600">
              Last close: {formatDDMMYYYY(cashCloses[0].date)} — {cashCloses[0].holderName}: Expected{' '}
              <b>{formatINR(cashCloses[0].expectedPaise)}</b> vs Counted{' '}
              <b>{formatINR(cashCloses[0].actualCountedPaise)}</b> (Diff:{' '}
              <b className={cashCloses[0].variancePaise !== 0 ? 'text-rose-600' : 'text-emerald-700'}>
                {formatINR(cashCloses[0].variancePaise)}
              </b>)
            </div>
          )}
        </form>
      )}

      {toastOk && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {toastOk}
        </div>
      )}

      {toastAlerts.length > 0 && (
        <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <div className="flex items-center justify-between font-bold">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4" />
              Saved — Non-Blocking Alerts Raised
            </span>
            <button type="button" onClick={() => setToastAlerts([])} className="underline">
              Dismiss
            </button>
          </div>
          {toastAlerts.map((msg, i) => (
            <div key={i}>• {msg}</div>
          ))}
        </div>
      )}

      {/* Mobile-first 2-Step Quick Entry (≤6 fields per step) */}
      {showForm && (
        <div className="card border-2 border-orange-300 bg-orange-50/30">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              {editing ? t('edit') : t('newCashEntry')} —{' '}
              {step === 1 ? t('step1Title') : t('step2Title')}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              {t('cancel')}
            </button>
          </div>

          {formError && (
            <div className="mb-3 rounded-xl bg-rose-50 p-2.5 text-xs font-medium text-rose-700">
              {formError}
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4">
            {step === 1 ? (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    1. {t('entryType')}
                  </label>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {CASH_ENTRY_TYPES.filter(
                      (et) => et !== 'handover_in' && (profile?.role !== 'munshi' || et !== 'topup')
                    ).map((et) => (
                      <button
                        key={et}
                        type="button"
                        onClick={() => setEntryType(et)}
                        className={`rounded-xl border py-2.5 text-sm font-semibold transition ${
                          entryType === et
                            ? 'border-orange-600 bg-orange-600 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {t(et)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      2. {t('amount')}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="e.g. 2500"
                      className="input-lg text-lg font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      3. {t('date')}
                    </label>
                    <input
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="input-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    4. {t('mode')}
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {PAYMENT_MODES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMode(m)}
                        className={`rounded-xl border py-2.5 text-xs font-semibold transition sm:text-sm ${
                          mode === m
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {t(m)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    5. {t('holder')}
                  </label>
                  <select
                    required
                    value={holderId}
                    onChange={(e) => setHolderId(e.target.value)}
                    className="input-lg"
                  >
                    <option value="">Select Cash Holder...</option>
                    {cashHolders.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({formatINR(getHolderBalancePaise(h.id))})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="btn-primary w-full py-3 sm:w-auto"
                  >
                    {t('next')}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      1. {t('project')} ({t('optional')})
                    </label>
                    <select
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                      className="input-lg"
                    >
                      <option value="">{t('none')}</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {entryType === 'handover_out' ? (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        2. {t('counterpartHolder')}
                      </label>
                      <select
                        required
                        value={counterpartHolderId}
                        onChange={(e) => setCounterpartHolderId(e.target.value)}
                        className="input-lg"
                      >
                        <option value="">Select receiver...</option>
                        {cashHolders
                          .filter((h) => h.id !== holderId)
                          .map((h) => (
                            <option key={h.id} value={h.id}>
                              {h.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  ) : !isCashInflow(entryType) ? (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        2. {t('costBucket')}
                      </label>
                      <select
                        value={costBucket}
                        onChange={(e) => setCostBucket(e.target.value as CostBucket)}
                        className="input-lg"
                      >
                        {allowedBuckets.map((b) => (
                          <option key={b} value={b}>
                            {t(b)}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                </div>

                {entryType !== 'handover_out' && !isCashInflow(entryType) && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        3. {t('party')} ({t('optional')} — auto-posts to ledger)
                      </label>
                      <select
                        value={partyId}
                        onChange={(e) => {
                          setPartyId(e.target.value);
                          setSubcontractId('');
                        }}
                        className="input-lg"
                      >
                        <option value="">{t('none')}</option>
                        {parties.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({t(p.type)})
                          </option>
                        ))}
                      </select>
                    </div>
                    {partyId && subcontracts.some((sc) => sc.partyId === partyId) && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          Work Order ({t('optional')} — exact job link)
                        </label>
                        <select
                          value={subcontractId}
                          onChange={(e) => setSubcontractId(e.target.value)}
                          className="input-lg"
                        >
                          <option value="">General / All jobs</option>
                          {subcontracts
                            .filter((sc) => sc.partyId === partyId)
                            .map((sc) => (
                              <option key={sc.id} value={sc.id}>
                                {sc.description}
                              </option>
                            ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {crossProjDup && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      <b>Possible Cross-Project Duplicate!</b> Same party &amp; {formatINR(crossProjDup.amountPaise)} already paid on{' '}
                      <b>{formatDDMMYYYY(crossProjDup.date)}</b> (
                      {projects.find((p) => p.id === crossProjDup.projectId)?.name || 'Another project'} — {crossProjDup.particular}).
                      You can still save if this is genuine.
                    </span>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    4. {t('particular')}
                  </label>
                  <input
                    type="text"
                    required
                    value={particular}
                    onChange={(e) => setParticular(e.target.value)}
                    placeholder="e.g. Diesel 50L, Tea/Nashta, Advance to Seraj..."
                    className="input-lg"
                  />
                </div>

                {editing && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      5. Reason for Edit (Audit Log)
                    </label>
                    <input
                      type="text"
                      value={editReason}
                      onChange={(e) => setEditReason(e.target.value)}
                      placeholder="e.g. Typo fix"
                      className="input-field"
                    />
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="btn-secondary flex-1 py-3"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    {t('back')}
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="btn-primary flex-1 py-3 text-base"
                  >
                    {saving ? 'Saving...' : t('save')}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {/* Holder Balance Summary Strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="card p-3">
          <div className="text-[11px] font-medium text-slate-500">Filtered Inflow</div>
          <div className="text-base font-bold text-emerald-700">{formatINR(totals.inflow)}</div>
        </div>
        <div className="card p-3">
          <div className="text-[11px] font-medium text-slate-500">Filtered Outflow</div>
          <div className="text-base font-bold text-rose-700">{formatINR(totals.outflow)}</div>
        </div>
        <div className="card p-3">
          <div className="text-[11px] font-medium text-slate-500">Net Movement</div>
          <div className="text-base font-bold text-slate-900">{formatINR(totals.net)}</div>
        </div>
        <div className="card p-3">
          <div className="text-[11px] font-medium text-slate-500">Entries</div>
          <div className="text-base font-bold text-slate-900">{filtered.length}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="card grid grid-cols-2 gap-2 p-3 sm:grid-cols-5">
        <select
          value={filterHolder}
          onChange={(e) => setFilterHolder(e.target.value)}
          className="input-field"
        >
          <option value="">All Holders</option>
          {cashHolders.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
        <select
          value={filterBucket}
          onChange={(e) => setFilterBucket(e.target.value)}
          className="input-field"
        >
          <option value="">All Cost Heads</option>
          {COST_BUCKETS.filter((b) => b !== 'misc_demand' || canSeeMisc).map((b) => (
            <option key={b} value={b}>
              {t(b)}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={filterFrom}
          onChange={(e) => setFilterFrom(e.target.value)}
          className="input-field"
        />
        <input
          type="date"
          value={filterTo}
          onChange={(e) => setFilterTo(e.target.value)}
          className="input-field"
        />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('search')}
          className="input-field col-span-2 sm:col-span-1"
        />
      </div>

      {/* Ledger Table */}
      <div className="card overflow-hidden p-0">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">{t('noRecords')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">{t('date')}</th>
                  <th className="px-3 py-2.5">{t('holder')}</th>
                  <th className="px-3 py-2.5">{t('particular')}</th>
                  <th className="px-3 py-2.5">{t('costBucket')}</th>
                  <th className="px-3 py-2.5">{t('mode')}</th>
                  <th className="px-3 py-2.5 text-right">In (₹)</th>
                  <th className="px-3 py-2.5 text-right">Out (₹)</th>
                  {canWrite && <th className="no-print px-3 py-2.5 text-right">Act</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((e) => {
                  const inflow = isCashInflow(e.entryType);
                  const locked = profile?.role !== 'owner' && isDateLocked(e.date, settings.lockedUntilDate);
                  const partyName = parties.find((p) => p.id === e.partyId)?.name;
                  const holderName = cashHolders.find((h) => h.id === e.holderId)?.name ?? '—';
                  return (
                    <tr key={e.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-3 py-2.5 font-medium text-slate-700">
                        {formatDDMMYYYY(e.date)}
                        {locked && <Lock className="ml-1 inline h-3 w-3 text-amber-600" />}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{holderName}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">{e.particular}</div>
                        {partyName && (
                          <div className="text-[11px] text-sky-700">→ {partyName}</div>
                        )}
                        {e.importMeta && (
                          <div className="text-[10px] text-slate-400">
                            {e.importMeta.sheetName} R{e.importMeta.rowNumber}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            e.costBucket === 'misc_demand'
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {t(e.costBucket)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-[11px] uppercase text-slate-500">
                        {e.mode}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-emerald-700">
                        {inflow ? formatINR(e.amountPaise) : ''}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-slate-900">
                        {!inflow ? formatINR(e.amountPaise) : ''}
                      </td>
                            {canWrite && (
                        <td className="no-print whitespace-nowrap px-3 py-2.5 text-right">
                          {e.linkedRef || e.entryType === 'handover_in' ? (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700"
                              title="Auto-posted from source record (edit/delete source instead)"
                            >
                              Auto
                            </span>
                          ) : !locked ? (
                            <div className="inline-flex gap-1">
                              {(profile?.role === 'owner' || profile?.role === 'accountant') && (
                                <button
                                  type="button"
                                  onClick={() => setHistoryDoc({ id: e.id, label: `${formatDDMMYYYY(e.date)} · ${e.particular}` })}
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-900"
                                  title="Edit history"
                                >
                                  <Clock className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEdit(e)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                                title={t('edit')}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(e)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                                title={t('delete')}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <Lock className="ml-auto h-3.5 w-3.5 text-amber-500" />
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <RecordHistoryModal
        docId={historyDoc?.id ?? null}
        label={historyDoc?.label}
        onClose={() => setHistoryDoc(null)}
      />
      <UndoToast
        message={undoEntry ? `Deleted ${formatINR(undoEntry.amountPaise)} (${undoEntry.particular.slice(0, 30)})` : null}
        onUndo={async () => {
          if (profile && undoEntry) {
            await restoreSoftDeletedDoc(profile, 'cashEntries', undoEntry.id, 'Undo delete within 10s');
          }
        }}
        onDismiss={() => setUndoEntry(null)}
      />
    </div>
  );
}
