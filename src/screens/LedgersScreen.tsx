import React, { useState, useMemo } from 'react';
import { ArrowLeft, Download, FileText, Plus, AlertTriangle, MessageCircle, Clock } from 'lucide-react';
import { buildWhatsAppShareUrl, formatPartyStatementWhatsApp } from '../lib/intelligenceUtils';
import { RecordHistoryModal } from '../components/RecordHistoryModal';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, formatINRPdf, fromPaise, parseStrictRupeeInput } from '../lib/money';
import { formatDDMMYYYY, todayISO } from '../lib/dates';
import { newClientId } from '../lib/ids';
import { PARTY_TYPES, type LedgerDirection, type Party } from '../lib/schema';
import { saveManualPartyLedgerEntry } from '../lib/firestoreService';
import { exportToExcel, exportToPDF } from '../lib/excel';
import { exportPartywiseReport } from '../lib/categoryExports';

export function LedgersScreen() {
  const {
    profile,
    settings,
    projects,
    parties,
    partyLedger,
    selectedProjectId,
    getPartyBalancePaise,
  } = useApp();
  const { t } = useI18n();

  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedParty, setSelectedParty] = useState<Party | null>(null);

  // Manual bill/adjustment form
  const [showAdd, setShowAdd] = useState(false);
  const [direction, setDirection] = useState<LedgerDirection>('earned_or_billed');
  const [amountInput, setAmountInput] = useState('');
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [projectId, setProjectId] = useState(selectedProjectId || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [historyDoc, setHistoryDoc] = useState<{ id: string; label: string } | null>(null);

  const canPostManual = profile?.role === 'owner' || profile?.role === 'accountant';

  const filteredParties = useMemo(() => {
    return parties
      .filter((p) => {
        if (typeFilter && p.type !== typeFilter) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          if (!p.name.toLowerCase().includes(q) && !(p.phone || '').includes(q)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => Math.abs(getPartyBalancePaise(b.id)) - Math.abs(getPartyBalancePaise(a.id)));
  }, [parties, typeFilter, search, getPartyBalancePaise]);

  const partyStats = useMemo(() => {
    let weOwe = 0;
    let paidAhead = 0;
    for (const p of filteredParties) {
      const b = getPartyBalancePaise(p.id);
      if (b > 0) weOwe += b;
      else if (b < 0) paidAhead += Math.abs(b);
    }
    return { weOwe, paidAhead };
  }, [filteredParties, getPartyBalancePaise]);

  const drillRows = useMemo(() => {
    if (!selectedParty) return [];
    const entries = partyLedger
      .filter(
        (e) =>
          e.partyId === selectedParty.id &&
          (!selectedProjectId ||
            e.projectId === selectedProjectId ||
            (!e.projectId && e.sourceType === 'payment_run'))
      )
      .sort((a, b) => (a.date === b.date ? a.clientCreatedAt.localeCompare(b.clientCreatedAt) : a.date.localeCompare(b.date)));

    let running = 0;
    const hasOpeningDoc = entries.some((e) => e.sourceType === 'opening');
    // Only inject global party openingBalancePaise when viewing ALL projects (avoid cloning global opening onto a single project!)
    if (!selectedProjectId && !hasOpeningDoc && selectedParty.openingBalancePaise) {
      running = selectedParty.openingBalancePaise;
    }
    return entries.map((e) => {
      running += e.direction === 'earned_or_billed' ? e.amountPaise : -e.amountPaise;
      return { ...e, runningPaise: running };
    });
  }, [selectedParty, partyLedger, selectedProjectId]);

  const handleManualSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedParty) return;
    setError('');
    const parsed = parseStrictRupeeInput(amountInput);
    if (!parsed.valid || parsed.paise <= 0) {
      setError('Enter a valid amount > ₹0.');
      return;
    }
    setBusy(true);
    try {
      await saveManualPartyLedgerEntry(profile, settings, {
        id: newClientId('plm'),
        date,
        partyId: selectedParty.id,
        projectId: projectId || undefined,
        direction,
        amountPaise: parsed.paise,
        sourceType: direction === 'earned_or_billed' ? 'manual_bill' : 'manual_payment',
        sourceId: 'manual',
        note: note.trim() || (direction === 'earned_or_billed' ? 'Bill / Work earned' : 'Manual payment'),
      });
      setShowAdd(false);
      setAmountInput('');
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExportSummaryExcel = () => {
    exportToExcel(`party-balances-${todayISO()}.xlsx`, [
      {
        name: 'Party Balances',
        rows: filteredParties.map((p) => {
          const bal = getPartyBalancePaise(p.id);
          return {
            Party: p.name,
            Type: p.type,
            Phone: p.phone ?? '',
            Opening_INR: fromPaise(p.openingBalancePaise),
            Balance_INR: fromPaise(bal),
            Status: bal > 0 ? 'We Owe' : bal < 0 ? 'Paid Ahead' : 'Settled',
          };
        }),
      },
    ]);
  };

  const handleExportPartyPDF = (party: Party) => {
    const rows = drillRows.map((r) => [
      formatDDMMYYYY(r.date),
      r.sourceType,
      r.note,
      r.direction === 'earned_or_billed' ? formatINRPdf(r.amountPaise) : '',
      r.direction === 'paid_or_adv' ? formatINRPdf(r.amountPaise) : '',
      formatINRPdf(r.runningPaise),
    ]);
    exportToPDF({
      title: `Ledger: ${party.name} (${party.type})`,
      subtitle: `Current Balance: ${formatINRPdf(getPartyBalancePaise(party.id))}`,
      columns: ['Date', 'Source', 'Note', 'Billed / Earned', 'Paid / Adv', 'Balance'],
      rows,
      filename: `ledger-${party.name.replace(/\s+/g, '_')}-${todayISO()}.pdf`,
    });
  };

  const handleExportPartyExcel = (party: Party) => {
    exportToExcel(`ledger-${party.name.replace(/\s+/g, '_')}-${todayISO()}.xlsx`, [
      {
        name: 'Ledger',
        rows: drillRows.map((r) => ({
          Date: formatDDMMYYYY(r.date),
          Source: r.sourceType,
          Note: r.note,
          Earned_or_Billed_INR: r.direction === 'earned_or_billed' ? fromPaise(r.amountPaise) : 0,
          Paid_or_Adv_INR: r.direction === 'paid_or_adv' ? fromPaise(r.amountPaise) : 0,
          Running_Balance_INR: fromPaise(r.runningPaise),
        })),
      },
    ]);
  };

  if (selectedParty) {
    const bal = getPartyBalancePaise(selectedParty.id);
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedParty(null)}
            className="btn-secondary"
          >
            <ArrowLeft className="h-4 w-4" />
            All Parties
          </button>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => handleExportPartyExcel(selectedParty)} className="btn-secondary">
              <Download className="h-4 w-4" />
              {t('exportExcel')}
            </button>
            <button type="button" onClick={() => handleExportPartyPDF(selectedParty)} className="btn-secondary">
              <FileText className="h-4 w-4" />
              {t('exportPdf')}
            </button>
            <a
              href={buildWhatsAppShareUrl(
                formatPartyStatementWhatsApp({
                  companyName: settings.companyName,
                  partyName: selectedParty.name,
                  dateISO: todayISO(),
                  balancePaise: selectedProjectId
                    ? drillRows[drillRows.length - 1]?.runningPaise ?? 0
                    : bal,
                  recentLines: drillRows,
                }),
                selectedParty.phone
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp
            </a>
            {canPostManual && (
              <button type="button" onClick={() => setShowAdd(!showAdd)} className="btn-primary">
                <Plus className="h-4 w-4" />
                Add Bill / Adj
              </button>
            )}
          </div>
        </div>

        <div className={`card ${bal < 0 ? 'border-rose-300 bg-rose-50' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-slate-900">{selectedParty.name}</h1>
              <p className="text-xs text-slate-500">
                {t(selectedParty.type)} {selectedParty.phone ? `· ${selectedParty.phone}` : ''}
                {selectedParty.openingDate ? ` · Opening date: ${formatDDMMYYYY(selectedParty.openingDate)}` : ''}
              </p>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-medium text-slate-500">
                {bal > 0 ? 'Payable (We Owe)' : bal < 0 ? 'Paid Ahead of Work' : 'Settled'}
              </div>
              <div className={`text-2xl font-bold ${bal < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                {formatINR(bal)}
              </div>
            </div>
          </div>
          {bal < 0 && (
            <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-rose-700">
              <AlertTriangle className="h-4 w-4" />
              Alert: Party is paid ahead of billed / earned entries.
            </div>
          )}
        </div>

        {showAdd && (
          <form onSubmit={handleManualSave} className="card space-y-3 border-orange-200 bg-orange-50/40">
            <h3 className="text-sm font-bold text-slate-900">Manual Ledger Entry</h3>
            {error && <div className="text-xs font-medium text-rose-600">{error}</div>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as LedgerDirection)}
                className="input-field"
              >
                <option value="earned_or_billed">Bill / Earned (+ Payable)</option>
                <option value="paid_or_adv">Adjustment / Paid (− Payable)</option>
              </select>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="input-field"
              />
              <input
                type="text"
                inputMode="decimal"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="Amount (₹)"
                className="input-field"
              />
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="input-field"
              >
                <option value="">No project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              required
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Bill no. / Work description / Reason"
              className="input-field"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAdd(false)} className="btn-secondary">
                {t('cancel')}
              </button>
              <button type="submit" disabled={busy} className="btn-primary">
                {busy ? 'Saving...' : t('save')}
              </button>
            </div>
          </form>
        )}

        <div className="card overflow-hidden p-0">
          {drillRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">{t('noRecords')}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">{t('date')}</th>
                    <th className="px-3 py-2.5">Source</th>
                    <th className="px-3 py-2.5">Note</th>
                    <th className="px-3 py-2.5 text-right">Billed / Earned</th>
                    <th className="px-3 py-2.5 text-right">Paid / Adv</th>
                    <th className="px-3 py-2.5 text-right">Balance</th>
                    {canPostManual && <th className="no-print px-2 py-2.5 text-right">Hist</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {drillRows.map((r) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap px-3 py-2.5">{formatDDMMYYYY(r.date)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-[11px] uppercase text-slate-500">
                        {r.sourceType}
                      </td>
                      <td className="px-3 py-2.5">{r.note}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium text-slate-900">
                        {r.direction === 'earned_or_billed' ? formatINR(r.amountPaise) : ''}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium text-emerald-700">
                        {r.direction === 'paid_or_adv' ? formatINR(r.amountPaise) : ''}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-2.5 text-right font-bold ${
                          r.runningPaise < 0 ? 'text-rose-600' : 'text-slate-900'
                        }`}
                      >
                        {formatINR(r.runningPaise)}
                      </td>
                      {canPostManual && (
                        <td className="no-print px-2 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setHistoryDoc({ id: r.id, label: `${formatDDMMYYYY(r.date)} · ${r.note}` })}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                            title="Record history"
                          >
                            <Clock className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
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
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('ledgers')}</h1>
          <p className="text-xs text-slate-500">
            Click any party or person to drill down into every entry behind the balance
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={handleExportSummaryExcel} className="btn-secondary">
            <Download className="h-4 w-4" />
            {t('exportExcel')}
          </button>
          <button
            type="button"
            onClick={() =>
              exportPartywiseReport(
                'pdf',
                {
                  companyName: settings.companyName,
                  projectLabel: selectedProjectId ? projects.find((p) => p.id === selectedProjectId)?.name || 'Project' : 'All Projects',
                  projectId: selectedProjectId,
                  fromDate: '',
                  toDate: todayISO(),
                },
                filteredParties,
                getPartyBalancePaise
              )
            }
            className="btn-secondary"
          >
            <FileText className="h-4 w-4" />
            PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="card p-3">
          <div className="text-[11px] font-medium text-slate-500">Total We Owe (Payable)</div>
          <div className="text-lg font-bold text-slate-900">{formatINR(partyStats.weOwe)}</div>
        </div>
        <div className="card p-3">
          <div className="text-[11px] font-medium text-slate-500">Total Paid Ahead (Advance)</div>
          <div className="text-lg font-bold text-rose-600">{formatINR(partyStats.paidAhead)}</div>
        </div>
      </div>

      <div className="card grid grid-cols-1 gap-2 p-3 sm:grid-cols-2">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="input-field"
        >
          <option value="">All Party Types</option>
          {PARTY_TYPES.map((pt) => (
            <option key={pt} value={pt}>
              {t(pt)}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('search')}
          className="input-field"
        />
      </div>

      <div className="card divide-y divide-slate-100 p-0">
        {filteredParties.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            {t('noRecords')} Add parties in Masters or import from Excel.
          </div>
        ) : (
          filteredParties.map((p) => {
            const bal = getPartyBalancePaise(p.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedParty(p)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">{p.name}</div>
                  <div className="text-xs text-slate-500">
                    {t(p.type)} {p.phone ? `· ${p.phone}` : ''}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`text-sm font-bold ${
                      bal < 0 ? 'text-rose-600' : bal > 0 ? 'text-slate-900' : 'text-emerald-700'
                    }`}
                  >
                    {formatINR(bal)}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {bal < 0 ? 'Paid Ahead' : bal > 0 ? 'We Owe' : 'Settled'}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
