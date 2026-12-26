import { useState, useMemo } from 'react';
import { Printer, Download, FileText, CheckCircle2, Save, MessageCircle } from 'lucide-react';
import { buildWhatsAppShareUrl, formatPaymentSlipWhatsApp } from '../lib/intelligenceUtils';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, formatINRPdf, fromPaise, toPaise } from '../lib/money';
import { formatDDMMYYYY, todayISO } from '../lib/dates';
import { useStableDraftId } from '../lib/useStableDraftId';
import { computeWeeklyPayable } from '../lib/subcontractUtils';
import {
  PAYMENT_MODES,
  type PaymentMode,
  type PaymentRun,
  type PaymentRunLine,
} from '../lib/schema';
import { savePaymentRun } from '../lib/firestoreService';
import { exportToExcel, exportToPDF } from '../lib/excel';

function weekAgoISO(): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - 6);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function PaymentRunScreen() {
  const {
    profile,
    settings,
    parties,
    partyLedger,
    cashHolders,
    paymentRuns,
    selectedProjectId,
  } = useApp();
  const { t } = useI18n();

  const [fromDate, setFromDate] = useState(weekAgoISO());
  const [toDate, setToDate] = useState(todayISO());
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [paidInputs, setPaidInputs] = useState<Record<string, string>>({});
  const [modes, setModes] = useState<Record<string, PaymentMode>>({});
  const [holders, setHolders] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [defaultHolder, setDefaultHolder] = useState(cashHolders[0]?.id || '');
  const [busy, setBusy] = useState(false);
  const prunDraftId = useStableDraftId('prun');
  const [msg, setMsg] = useState('');

  const canRun = profile?.role === 'owner' || profile?.role === 'accountant';

  const calculatedLines = useMemo(() => {
    // Phase 4: Group ledger by party ONCE — O(P + L) instead of O(P * L)!
    const ledgerByParty = new Map<string, typeof partyLedger>();
    for (const l of partyLedger) {
      if (l.deleted) continue;
      if (
        selectedProjectId &&
        l.projectId !== selectedProjectId &&
        !(!l.projectId && l.sourceType === 'payment_run')
      ) {
        continue;
      }
      const list = ledgerByParty.get(l.partyId);
      if (list) list.push(l);
      else ledgerByParty.set(l.partyId, [l]);
    }

    const rows: PaymentRunLine[] = [];
    for (const p of parties) {
      const pLedger = ledgerByParty.get(p.id) || [];
      const calc = computeWeeklyPayable(selectedProjectId ? 0 : p.openingBalancePaise, pLedger, fromDate, toDate);
      if (
        calc.oldDuePaise === 0 &&
        calc.weekEarnedPaise === 0 &&
        calc.weekAdvPaise === 0 &&
        calc.payablePaise === 0
      ) {
        continue;
      }
      const paidPaise = paidInputs[p.id]?.trim() ? Math.max(0, toPaise(paidInputs[p.id])) : 0;
      rows.push({
        partyId: p.id,
        partyName: p.name,
        partyType: p.type,
        oldDuePaise: calc.oldDuePaise,
        weekEarnedPaise: calc.weekEarnedPaise,
        weekAdvPaise: calc.weekAdvPaise,
        payablePaise: calc.payablePaise,
        paidPaise,
        mode: modes[p.id] || 'cash',
        holderId: holders[p.id] !== undefined ? holders[p.id] : defaultHolder || undefined,
        carryForwardPaise: calc.payablePaise - paidPaise,
        note: notes[p.id] || undefined,
      });
    }
    return rows.sort((a, b) => b.payablePaise - a.payablePaise);
  }, [parties, partyLedger, selectedProjectId, fromDate, toDate, paidInputs, modes, holders, notes, defaultHolder]);

  const totals = useMemo(() => {
    return calculatedLines.reduce(
      (acc, l) => ({
        payable: acc.payable + Math.max(0, l.payablePaise),
        paid: acc.paid + l.paidPaise,
        carry: acc.carry + l.carryForwardPaise,
      }),
      { payable: 0, paid: 0, carry: 0 }
    );
  }, [calculatedLines]);

  const handleSaveRun = async () => {
    if (!profile) return;
    const paidLines = calculatedLines.filter((l) => l.paidPaise > 0);
    if (paidLines.length === 0) {
      window.alert('Enter Paid Amount for at least one payee.');
      return;
    }
    setBusy(true);
    try {
      const weekLabel = `${formatDDMMYYYY(fromDate)} to ${formatDDMMYYYY(toDate)}`;
      const run: PaymentRun = {
        id: prunDraftId.getId(),
        weekLabel,
        fromDate,
        toDate,
        paymentDate,
        projectIds: selectedProjectId ? [selectedProjectId] : [],
        status: 'completed',
        lines: calculatedLines,
        totalPayablePaise: totals.payable,
        totalPaidPaise: totals.paid,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      // Item 7: infer projectId when an all-project payment run settles a party whose work is on 1 project
      const partyProjectMap: Record<string, string | undefined> = {};
      if (!selectedProjectId) {
        for (const l of paidLines) {
          const projSet = new Set(
            partyLedger
              .filter((r) => !r.deleted && r.partyId === l.partyId && r.projectId)
              .map((r) => r.projectId as string)
          );
          if (projSet.size === 1) {
            partyProjectMap[l.partyId] = Array.from(projSet)[0];
          }
        }
      }
      const res = await savePaymentRun(profile, settings, run, partyProjectMap);
      prunDraftId.rotate();
      setPaidInputs({});
      setNotes({});
      setMsg(
        `Weekly Payment Run saved! Paid ${formatINR(totals.paid)} (${res.cashEntriesCreated} cashbook entry/entries auto-created).`
      );
      setTimeout(() => setMsg(''), 5000);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExportExcel = () => {
    exportToExcel(`weekly-payment-${fromDate}-to-${toDate}.xlsx`, [
      {
        name: 'Payment Run',
        rows: calculatedLines.map((l) => ({
          Party: l.partyName,
          Type: l.partyType,
          OldDue_INR: fromPaise(l.oldDuePaise),
          WeekEarned_INR: fromPaise(l.weekEarnedPaise),
          WeekAdv_INR: fromPaise(l.weekAdvPaise),
          Payable_INR: fromPaise(l.payablePaise),
          PaidNow_INR: fromPaise(l.paidPaise),
          Mode: l.mode.toUpperCase(),
          CarryForward_INR: fromPaise(l.carryForwardPaise),
        })),
      },
    ]);
  };

  const handleExportPDF = () => {
    exportToPDF({
      title: `${settings.companyName} — Weekly Payment Sheet`,
      subtitle: `Week: ${formatDDMMYYYY(fromDate)} to ${formatDDMMYYYY(toDate)} | Pay Date: ${formatDDMMYYYY(paymentDate)}`,
      columns: ['Party', 'Type', 'Old Due', 'Earned', 'Adv/Paid', 'Payable', 'Paid Now', 'Mode', 'Balance'],
      rows: calculatedLines.map((l) => [
        l.partyName,
        l.partyType,
        formatINRPdf(l.oldDuePaise),
        formatINRPdf(l.weekEarnedPaise),
        formatINRPdf(l.weekAdvPaise),
        formatINRPdf(l.payablePaise),
        formatINRPdf(l.paidPaise),
        l.mode.toUpperCase(),
        formatINRPdf(l.carryForwardPaise),
      ]),
      footerRow: ['TOTAL', '', '', '', '', formatINRPdf(totals.payable), formatINRPdf(totals.paid), '', formatINRPdf(totals.carry)],
      filename: `weekly-payment-${fromDate}.pdf`,
      orientation: 'landscape',
    });
  };

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('paymentRun')}</h1>
          <p className="text-xs text-slate-500">
            Old Due + This Week Earned − Advances = Payable. Unpaid balance carries forward automatically.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => window.print()} className="btn-secondary">
            <Printer className="h-4 w-4" />
            {t('printSheet')}
          </button>
          <button type="button" onClick={handleExportExcel} className="btn-secondary">
            <Download className="h-4 w-4" />
            {t('exportExcel')}
          </button>
          <button type="button" onClick={handleExportPDF} className="btn-secondary">
            <FileText className="h-4 w-4" />
            {t('exportPdf')}
          </button>
        </div>
      </div>

      <div className="card grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">From Date</label>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="input-field" />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">To Date</label>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="input-field" />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">Payment Date</label>
          <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="input-field" />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">Deduct From Holder</label>
          <select value={defaultHolder} onChange={(e) => setDefaultHolder(e.target.value)} className="input-field">
            <option value="">Ledger only (no cashbook)</option>
            {cashHolders.map((h) => (
              <option key={h.id} value={h.id}>{h.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="card p-3">
          <div className="text-[11px] text-slate-500">Total Payable</div>
          <div className="text-lg font-bold text-slate-900">{formatINR(totals.payable)}</div>
        </div>
        <div className="card p-3">
          <div className="text-[11px] text-slate-500">Paying Now</div>
          <div className="text-lg font-bold text-emerald-700">{formatINR(totals.paid)}</div>
        </div>
        <div className="card p-3">
          <div className="text-[11px] text-slate-500">Carry Forward</div>
          <div className="text-lg font-bold text-orange-700">{formatINR(totals.carry)}</div>
        </div>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          {msg}
        </div>
      )}

      <div className="card overflow-hidden p-0">
        {calculatedLines.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No pending dues or transactions in this period.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Party / Person</th>
                  <th className="px-3 py-2.5 text-right">Old Due</th>
                  <th className="px-3 py-2.5 text-right">Earned</th>
                  <th className="px-3 py-2.5 text-right">Adv/Paid</th>
                  <th className="px-3 py-2.5 text-right">Payable</th>
                  <th className="px-3 py-2.5 text-right">Paid Now (₹)</th>
                  <th className="px-3 py-2.5">Mode</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {calculatedLines.map((l) => (
                  <tr key={l.partyId} className={l.payablePaise < 0 ? 'bg-rose-50/60' : ''}>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-900">{l.partyName}</div>
                      <div className="text-[10px] uppercase text-slate-400">{l.partyType}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right">{formatINR(l.oldDuePaise)}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700">{formatINR(l.weekEarnedPaise)}</td>
                    <td className="px-3 py-2.5 text-right text-slate-500">{formatINR(l.weekAdvPaise)}</td>
                    <td className={`px-3 py-2.5 text-right font-bold ${l.payablePaise < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                      {formatINR(l.payablePaise)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={!canRun}
                        value={paidInputs[l.partyId] || ''}
                        onChange={(e) => setPaidInputs((prev) => ({ ...prev, [l.partyId]: e.target.value }))}
                        placeholder="0"
                        className="input-field w-24 py-1 text-right text-xs font-semibold"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        disabled={!canRun}
                        value={modes[l.partyId] || 'cash'}
                        onChange={(e) => setModes((prev) => ({ ...prev, [l.partyId]: e.target.value as PaymentMode }))}
                        className="input-field w-24 py-1 text-xs"
                      >
                        {PAYMENT_MODES.map((m) => (
                          <option key={m} value={m}>{m.toUpperCase()}</option>
                        ))}
                      </select>
                      <select
                        disabled={!canRun}
                        value={holders[l.partyId] !== undefined ? holders[l.partyId] : defaultHolder}
                        onChange={(e) => setHolders((prev) => ({ ...prev, [l.partyId]: e.target.value }))}
                        className="input-field mt-1 w-28 py-1 text-[10px]"
                      >
                        <option value="">No holder</option>
                        {cashHolders.map((h) => (
                          <option key={h.id} value={h.id}>{h.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className={`px-3 py-2.5 text-right font-bold ${l.carryForwardPaise < 0 ? 'text-rose-600' : 'text-orange-700'}`}>
                      <div>{formatINR(l.carryForwardPaise)}</div>
                      <a
                        href={buildWhatsAppShareUrl(
                          formatPaymentSlipWhatsApp({
                            companyName: settings.companyName,
                            weekLabel: `${formatDDMMYYYY(fromDate)} to ${formatDDMMYYYY(toDate)}`,
                            partyName: l.partyName,
                            oldDuePaise: l.oldDuePaise,
                            weekEarnedPaise: l.weekEarnedPaise,
                            weekAdvPaise: l.weekAdvPaise,
                            payablePaise: l.payablePaise,
                            paidPaise: l.paidPaise,
                            mode: l.mode,
                            carryForwardPaise: l.carryForwardPaise,
                          }),
                          parties.find((p) => p.id === l.partyId)?.phone
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="no-print mt-1 inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3 w-3" />
                        WA Slip
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {canRun && calculatedLines.length > 0 && (
        <div className="no-print flex justify-end">
          <button type="button" disabled={busy} onClick={handleSaveRun} className="btn-primary py-3 text-base">
            <Save className="h-4 w-4" />
            {busy ? 'Posting Payments...' : `Post Weekly Payments (${formatINR(totals.paid)})`}
          </button>
        </div>
      )}

      {/* Past payment runs */}
      {paymentRuns.length > 0 && (
        <div className="no-print card overflow-hidden p-0">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-800">
            Past Payment Runs
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {paymentRuns.map((pr) => (
              <div key={pr.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div>
                  <div className="font-semibold text-slate-900">{pr.weekLabel}</div>
                  <div className="text-slate-500">
                    Paid on {formatDDMMYYYY(pr.paymentDate)} · {pr.lines.filter((x) => x.paidPaise > 0).length} payee(s)
                  </div>
                </div>
                <div className="font-bold text-emerald-700">{formatINR(pr.totalPaidPaise)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
