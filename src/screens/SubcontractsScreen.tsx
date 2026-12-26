import React, { useState, useMemo } from 'react';
import {
  Plus,
  ArrowLeft,
  AlertTriangle,
  Download,
  FileText,
  TrendingUp,
  Package,
  Trash2,
  Clock,
} from 'lucide-react';
import { RecordHistoryModal } from '../components/RecordHistoryModal';
import { UndoToast } from '../components/UndoToast';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, formatINRPdf, fromPaise, toPaise, parseStrictRupeeInput } from '../lib/money';
import { formatDDMMYYYY, getFY, todayISO } from '../lib/dates';
import { newClientId } from '../lib/ids';
import {
  SUBCONTRACT_UNITS,
  SUBCONTRACT_WORK_TYPES,
  type Subcontract,
  type SubcontractEntry,
  type SubcontractEntryType,
  type SubcontractUnit,
  type SubcontractWorkType,
} from '../lib/schema';
import {
  calcMaterialPerLength,
  calcSubcontractAmountPaise,
  chainagesOverlap,
  formatQty,
  fromQtyScaled,
  getEffectiveRatePaise,
  toQtyScaled,
} from '../lib/subcontractUtils';
import {
  saveSubcontract,
  saveSubcontractEntry,
  softDeleteSubcontractEntry,
  restoreSoftDeletedDoc,
} from '../lib/firestoreService';
import { exportToExcel, exportToPDF } from '../lib/excel';

export function SubcontractsScreen() {
  const {
    profile,
    settings,
    projects,
    parties,
    materials,
    subcontracts,
    subcontractEntries,
    partyLedger,
    selectedProjectId,
  } = useApp();
  const { t } = useI18n();

  const [selectedSc, setSelectedSc] = useState<Subcontract | null>(null);
  const [showNewWo, setShowNewWo] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [historyDoc, setHistoryDoc] = useState<{ id: string; label: string } | null>(null);
  const [undoScEntry, setUndoScEntry] = useState<SubcontractEntry | null>(null);

  const canCreateWo = profile?.role === 'owner' || profile?.role === 'accountant';
  const canLogEntry =
    profile?.role === 'owner' ||
    profile?.role === 'accountant' ||
    profile?.role === 'munshi';

  // New work order form
  const [woProject, setWoProject] = useState(selectedProjectId || projects[0]?.id || '');
  const [woParty, setWoParty] = useState('');
  const [woType, setWoType] = useState<SubcontractWorkType>('pcc');
  const [woDesc, setWoDesc] = useState('');
  const [woUnit, setWoUnit] = useState<SubcontractUnit>('ft');
  const [woRate, setWoRate] = useState('');
  const [woStart, setWoStart] = useState(todayISO());
  const [woOpen, setWoOpen] = useState('');

  // Entry form (inside selected work order)
  const [entryType, setEntryType] = useState<SubcontractEntryType>('measurement');
  const [eDate, setEDate] = useState(todayISO());
  const [eQty, setEQty] = useState('');
  const [eFromCh, setEFromCh] = useState('');
  const [eToCh, setEToCh] = useState('');
  const [eWidth, setEWidth] = useState('');
  const [eThick, setEThick] = useState('');
  const [eMatId, setEMatId] = useState('');
  const [eMatQty, setEMatQty] = useState('');
  const [eRemarks, setERemarks] = useState('');

  // Rate revision form
  const [showRateRev, setShowRateRev] = useState(false);
  const [revRate, setRevRate] = useState('');
  const [revDate, setRevDate] = useState(todayISO());
  const [revReason, setRevReason] = useState('');

  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(''), 3500);
  };

  const subcontractorParties = useMemo(() => {
    const subs = parties.filter((p) => p.type === 'subcontractor');
    return subs.length > 0 ? subs : parties;
  }, [parties]);

  const visibleScs = useMemo(() => {
    return subcontracts.filter((s) => !selectedProjectId || s.projectId === selectedProjectId);
  }, [subcontracts, selectedProjectId]);

  const getScStats = (sc: Subcontract) => {
    const entries = subcontractEntries.filter((e) => e.subcontractId === sc.id && !e.deleted);
    const measurements = entries.filter((e) => e.entryType === 'measurement');
    const measuredQtyScaled = measurements.reduce((s, e) => s + (e.qtyScaled || 0), 0);
    const earnedPaise = measurements.reduce((s, e) => s + (e.amountPaise || 0), 0);

    // Paid/advance entries tied to this subcontractor party (excluding subcontract opening docs so we never double-count!)
    // If a payment is tagged with a specific subcontractId, attribute it strictly to that work order!
    const paidPaise = partyLedger
      .filter(
        (l) =>
          !l.deleted &&
          l.partyId === sc.partyId &&
          l.direction === 'paid_or_adv' &&
          l.sourceType !== 'subcontract' &&
          l.sourceType !== 'opening' &&
          l.projectId === sc.projectId &&
          (!l.subcontractId || l.subcontractId === sc.id)
      )
      .reduce((s, l) => s + l.amountPaise, 0);

    const balancePaise = (sc.openingBalancePaise || 0) + earnedPaise - paidPaise;

    // Net material used per material
    const matMap = new Map<string, { name: string; unit: string; issued: number; returned: number }>();
    for (const e of entries) {
      if (e.entryType === 'measurement') continue;
      const key = e.materialId || e.materialName || 'material';
      const cur = matMap.get(key) || {
        name: e.materialName || materials.find((m) => m.id === e.materialId)?.name || 'Material',
        unit: e.unit || materials.find((m) => m.id === e.materialId)?.unit || 'unit',
        issued: 0,
        returned: 0,
      };
      if (e.entryType === 'material_issue') cur.issued += e.materialQtyScaled || 0;
      if (e.entryType === 'material_return') cur.returned += e.materialQtyScaled || 0;
      matMap.set(key, cur);
    }

    const materialStats = Array.from(matMap.values()).map((m) => {
      const net = m.issued - m.returned;
      const ratios = calcMaterialPerLength(net, measuredQtyScaled, sc.unit);
      return { ...m, net, ...ratios };
    });

    return { entries, measurements, measuredQtyScaled, earnedPaise, paidPaise, balancePaise, materialStats };
  };

  const handleCreateWo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !woProject || !woParty || !woDesc.trim()) return;
    const rateParsed = parseStrictRupeeInput(woRate);
    if (!rateParsed.valid || rateParsed.paise < 0) {
      window.alert('Enter a valid agreed rate.');
      return;
    }
    setBusy(true);
    try {
      const wo: Subcontract = {
        id: newClientId('sc'),
        projectId: woProject,
        partyId: woParty,
        workType: woType,
        description: woDesc.trim(),
        unit: woUnit,
        currentRatePaise: rateParsed.paise,
        rateHistory: [
          {
            ratePaise: rateParsed.paise,
            effectiveFrom: woStart,
            reason: 'Initial agreed rate',
          },
        ],
        startDate: woStart,
        status: 'active',
        openingBalancePaise: woOpen.trim() ? toPaise(woOpen) : 0,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveSubcontract(profile, wo, null, undefined, settings);
      setShowNewWo(false);
      setWoDesc('');
      setWoRate('');
      setWoOpen('');
      flash('Subcontract work order created.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedSc) return;
    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      if (entryType === 'measurement') {
        const qtyScaled = toQtyScaled(eQty);
        if (qtyScaled <= 0) {
          window.alert('Enter measured quantity > 0.');
          return;
        }
        const appliedRate = getEffectiveRatePaise(
          selectedSc.rateHistory,
          selectedSc.currentRatePaise,
          eDate
        );
        const amountPaise = calcSubcontractAmountPaise(qtyScaled, appliedRate);
        const fromCh = eFromCh.trim() ? Number(eFromCh) : undefined;
        const toCh = eToCh.trim() ? Number(eToCh) : undefined;

        // Duplicate length / chainage overlap detection
        let dupAlert: string | undefined;
        if (fromCh !== undefined && toCh !== undefined && Number.isFinite(fromCh) && Number.isFinite(toCh)) {
          const hit = subcontractEntries.find(
            (x) =>
              !x.deleted &&
              x.subcontractId === selectedSc.id &&
              x.entryType === 'measurement' &&
              x.fromChainageM !== undefined &&
              x.toChainageM !== undefined &&
              chainagesOverlap(fromCh, toCh, x.fromChainageM, x.toChainageM)
          );
          if (hit) {
            dupAlert = `Possible duplicate length measured on ${selectedSc.description}: ${fromCh}–${toCh}m overlaps ${hit.fromChainageM}–${hit.toChainageM}m (${formatDDMMYYYY(hit.date)})`;
          }
        }

        const entry: SubcontractEntry = {
          id: newClientId('sce'),
          date: eDate,
          fy: getFY(eDate, settings.fyStartMonth),
          subcontractId: selectedSc.id,
          projectId: selectedSc.projectId,
          siteId: selectedSc.siteId,
          partyId: selectedSc.partyId,
          entryType: 'measurement',
          fromChainageM: fromCh,
          toChainageM: toCh,
          qtyScaled,
          widthMm: eWidth.trim() ? Math.round(Number(eWidth)) : undefined,
          thicknessMm: eThick.trim() ? Math.round(Number(eThick)) : undefined,
          unit: selectedSc.unit,
          ratePaiseApplied: appliedRate,
          amountPaise,
          remarks: eRemarks.trim() || undefined,
          createdBy: profile.uid,
          deleted: false,
          clientCreatedAt: nowIso,
        };
        await saveSubcontractEntry(profile, settings, entry, { dupLengthAlert: dupAlert });
        flash(
          `Saved measurement: ${formatQty(qtyScaled, selectedSc.unit)} = ${formatINR(amountPaise)}${dupAlert ? ' (Overlap alert raised!)' : ''}`
        );
        setEQty('');
        setEFromCh('');
        setEToCh('');
        setERemarks('');
      } else {
        const mat = materials.find((m) => m.id === eMatId);
        const mQty = toQtyScaled(eMatQty);
        if (!mat || mQty <= 0) {
          window.alert('Select a material and quantity > 0.');
          return;
        }
        const entry: SubcontractEntry = {
          id: newClientId('sce'),
          date: eDate,
          fy: getFY(eDate, settings.fyStartMonth),
          subcontractId: selectedSc.id,
          projectId: selectedSc.projectId,
          partyId: selectedSc.partyId,
          entryType,
          unit: mat.unit as SubcontractUnit,
          materialId: mat.id,
          materialName: mat.name,
          materialQtyScaled: mQty,
          remarks: eRemarks.trim() || undefined,
          createdBy: profile.uid,
          deleted: false,
          clientCreatedAt: nowIso,
        };
        await saveSubcontractEntry(profile, settings, entry);
        flash(`Recorded ${t(entryType)}: ${formatQty(mQty, mat.unit)} ${mat.name}`);
        setEMatQty('');
        setERemarks('');
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRateRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedSc) return;
    const parsed = parseStrictRupeeInput(revRate);
    if (!parsed.valid || parsed.paise < 0) return;
    setBusy(true);
    try {
      const updated: Subcontract = {
        ...selectedSc,
        currentRatePaise: parsed.paise,
        rateHistory: [
          ...selectedSc.rateHistory,
          { ratePaise: parsed.paise, effectiveFrom: revDate, reason: revReason.trim() || 'Rate revised' },
        ],
      };
      await saveSubcontract(profile, updated, selectedSc, revReason, settings);
      setSelectedSc(updated);
      setShowRateRev(false);
      setRevRate('');
      setRevReason('');
      flash('Rate revision added. Past measured work keeps its old rate.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportList = () => {
    exportToExcel(`subcontracts-${todayISO()}.xlsx`, [
      {
        name: 'Subcontracts',
        rows: visibleScs.map((sc) => {
          const st = getScStats(sc);
          return {
            Project: projects.find((p) => p.id === sc.projectId)?.name ?? '',
            Subcontractor: parties.find((p) => p.id === sc.partyId)?.name ?? '',
            Work: `${sc.workType} — ${sc.description}`,
            Unit: sc.unit,
            Rate_INR: fromPaise(sc.currentRatePaise),
            Measured_Qty: fromQtyScaled(st.measuredQtyScaled),
            Earned_INR: fromPaise(st.earnedPaise),
            Paid_Adv_INR: fromPaise(st.paidPaise),
            Balance_INR: fromPaise(st.balancePaise),
            Status: st.balancePaise < 0 ? 'PAID AHEAD' : 'OK',
          };
        }),
      },
    ]);
  };

  if (selectedSc) {
    const liveSc = subcontracts.find((x) => x.id === selectedSc.id) || selectedSc;
    const st = getScStats(liveSc);
    const partyName = parties.find((p) => p.id === liveSc.partyId)?.name ?? 'Subcontractor';
    const effectiveToday = getEffectiveRatePaise(liveSc.rateHistory, liveSc.currentRatePaise, eDate);

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => setSelectedSc(null)} className="btn-secondary">
            <ArrowLeft className="h-4 w-4" />
            All Subcontracts
          </button>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                exportToPDF({
                  title: `Subcontract: ${liveSc.description}`,
                  subtitle: `${partyName} | Rate: Rs. ${fromPaise(liveSc.currentRatePaise)}/${liveSc.unit} | Bal: ${formatINRPdf(st.balancePaise)}`,
                  columns: ['Date', 'Type', 'Qty / Material', 'Rate', 'Amount'],
                  rows: st.entries.map((x) => [
                    formatDDMMYYYY(x.date),
                    x.entryType,
                    x.entryType === 'measurement'
                      ? formatQty(x.qtyScaled || 0, x.unit)
                      : `${formatQty(x.materialQtyScaled || 0, x.unit)} ${x.materialName || ''}`,
                    x.ratePaiseApplied ? formatINRPdf(x.ratePaiseApplied) : '-',
                    x.amountPaise ? formatINRPdf(x.amountPaise) : '-',
                  ]),
                  filename: `subcontract-${liveSc.id}.pdf`,
                })
              }
              className="btn-secondary"
            >
              <FileText className="h-4 w-4" />
              {t('exportPdf')}
            </button>
            {canCreateWo && (
              <button type="button" onClick={() => setShowRateRev(!showRateRev)} className="btn-secondary">
                <TrendingUp className="h-4 w-4" />
                {t('rateRevision')}
              </button>
            )}
          </div>
        </div>

        <div className={`card ${st.balancePaise < 0 ? 'border-rose-300 bg-rose-50' : ''}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase text-orange-600">{t(liveSc.workType)}</div>
              <h1 className="text-xl font-bold text-slate-900">{liveSc.description}</h1>
              <p className="text-xs text-slate-600">
                Subcontractor: <b>{partyName}</b> · Agreed Rate:{' '}
                <b>{formatINR(liveSc.currentRatePaise)} / {liveSc.unit}</b> · No worker attendance tracked
              </p>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-medium text-slate-500">
                {st.balancePaise < 0 ? t('paidAhead') : 'Balance Payable'}
              </div>
              <div className={`text-2xl font-bold ${st.balancePaise < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                {formatINR(st.balancePaise)}
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200/70 pt-3 text-xs">
            <div>
              <div className="text-slate-500">Measured So Far</div>
              <div className="font-bold text-slate-900">{formatQty(st.measuredQtyScaled, liveSc.unit)}</div>
            </div>
            <div>
              <div className="text-slate-500">Amount Earned</div>
              <div className="font-bold text-emerald-700">{formatINR(st.earnedPaise)}</div>
            </div>
            <div>
              <div className="text-slate-500">Advances / Paid</div>
              <div className="font-bold text-slate-900">{formatINR(st.paidPaise)}</div>
            </div>
          </div>
          {st.balancePaise < 0 && (
            <div className="mt-2 flex items-center gap-1.5 text-xs font-bold text-rose-700">
              <AlertTriangle className="h-4 w-4" />
              WARNING: Paid {formatINR(Math.abs(st.balancePaise))} ahead of measured work!
            </div>
          )}
        </div>

        {msg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            {msg}
          </div>
        )}

        {/* Material per metre/foot comparison */}
        {st.materialStats.length > 0 && (
          <div className="card space-y-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Package className="h-4 w-4 text-orange-600" />
              Material Used &amp; Consumption per Metre / {liveSc.unit}
            </h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {st.materialStats.map((m) => (
                <div key={m.name} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="font-bold text-slate-900">{m.name}</div>
                  <div>
                    Issued: {formatQty(m.issued, m.unit)} · Returned: {formatQty(m.returned, m.unit)} ·{' '}
                    <b>Net: {formatQty(m.net, m.unit)}</b>
                  </div>
                  <div className="mt-1 font-semibold text-orange-700">
                    {m.perUnit > 0 ? `${m.perUnit} ${m.unit}/${liveSc.unit}` : '—'}
                    {m.perMetre > 0 ? ` (${m.perMetre} ${m.unit}/m)` : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Rate revision form */}
        {showRateRev && (
          <form onSubmit={handleRateRevision} className="card space-y-3 border-orange-200 bg-orange-50/40">
            <h3 className="text-sm font-bold">Add Rate Revision (Old measurements keep old rate!)</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input value={revRate} onChange={(e) => setRevRate(e.target.value)} inputMode="decimal" required placeholder={`New ₹ / ${liveSc.unit}`} className="input-field" />
              <input type="date" value={revDate} onChange={(e) => setRevDate(e.target.value)} required className="input-field" />
              <input value={revReason} onChange={(e) => setRevReason(e.target.value)} required placeholder="Reason *" className="input-field" />
              <button type="submit" disabled={busy} className="btn-primary">Save Revision</button>
            </div>
          </form>
        )}

        {/* Quick Entry Form (Measurement / Material Issue / Return) */}
        {canLogEntry && (
          <form onSubmit={handleAddEntry} className="card space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {(['measurement', 'material_issue', 'material_return'] as SubcontractEntryType[]).map((et) => (
                <button
                  key={et}
                  type="button"
                  onClick={() => setEntryType(et)}
                  className={`rounded-xl border py-2 text-xs font-semibold transition sm:text-sm ${
                    entryType === et
                      ? 'border-orange-600 bg-orange-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {t(et)}
                </button>
              ))}
            </div>

            {entryType === 'measurement' ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <input type="date" value={eDate} onChange={(e) => setEDate(e.target.value)} required className="input-field" />
                <input value={eQty} onChange={(e) => setEQty(e.target.value)} inputMode="decimal" required placeholder={`Qty (${liveSc.unit}) *`} className="input-field font-bold" />
                <input value={eFromCh} onChange={(e) => setEFromCh(e.target.value)} inputMode="decimal" placeholder="From Ch m (opt)" className="input-field" />
                <input value={eToCh} onChange={(e) => setEToCh(e.target.value)} inputMode="decimal" placeholder="To Ch m (opt)" className="input-field" />
                <div className="flex items-center rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-700">
                  Rate: {formatINR(effectiveToday)}/{liveSc.unit}
                </div>
                <input value={eWidth} onChange={(e) => setEWidth(e.target.value)} inputMode="numeric" placeholder="Width mm (opt)" className="input-field" />
                <input value={eThick} onChange={(e) => setEThick(e.target.value)} inputMode="numeric" placeholder="Thick mm (opt)" className="input-field" />
                <input value={eRemarks} onChange={(e) => setERemarks(e.target.value)} placeholder="Location / Note" className="input-field sm:col-span-2" />
                <button type="submit" disabled={busy} className="btn-primary">
                  <Plus className="h-4 w-4" />
                  Save
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                <input type="date" value={eDate} onChange={(e) => setEDate(e.target.value)} required className="input-field" />
                <select value={eMatId} onChange={(e) => setEMatId(e.target.value)} required className="input-field">
                  <option value="">Select Material *</option>
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.spec ? `(${m.spec})` : ''} [{m.unit}]
                    </option>
                  ))}
                </select>
                <input value={eMatQty} onChange={(e) => setEMatQty(e.target.value)} inputMode="decimal" required placeholder="Quantity *" className="input-field" />
                <button type="submit" disabled={busy} className="btn-primary">
                  <Plus className="h-4 w-4" />
                  Save
                </button>
              </div>
            )}
          </form>
        )}

        {/* History table */}
        <div className="card overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Details</th>
                  <th className="px-3 py-2 text-right">Rate</th>
                  <th className="px-3 py-2 text-right">Earned</th>
                  {canLogEntry && <th className="px-3 py-2 text-right">Del</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {st.entries.map((x) => (
                  <tr key={x.id}>
                    <td className="whitespace-nowrap px-3 py-2">{formatDDMMYYYY(x.date)}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold">{t(x.entryType)}</td>
                    <td className="px-3 py-2">
                      {x.entryType === 'measurement'
                        ? `${formatQty(x.qtyScaled || 0, x.unit)}${x.fromChainageM !== undefined ? ` (${x.fromChainageM}–${x.toChainageM}m)` : ''}`
                        : `${formatQty(x.materialQtyScaled || 0, x.unit)} ${x.materialName || ''}`}
                      {x.remarks ? <div className="text-[11px] text-slate-400">{x.remarks}</div> : null}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {x.ratePaiseApplied ? formatINR(x.ratePaiseApplied) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-emerald-700">
                      {x.amountPaise ? formatINR(x.amountPaise) : '—'}
                    </td>
                    {canLogEntry && (
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <div className="inline-flex gap-1">
                          {(profile?.role === 'owner' || profile?.role === 'accountant') && (
                            <button
                              type="button"
                              onClick={() => setHistoryDoc({ id: x.id, label: `${formatDDMMYYYY(x.date)} · ${x.entryType}` })}
                              className="rounded p-1 text-slate-400 hover:text-slate-800"
                              title="Edit history"
                            >
                              <Clock className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              if (!profile) return;
                              const r = window.prompt('Reason for delete:');
                              if (r === null) return;
                              await softDeleteSubcontractEntry(profile, settings, x, r || 'Deleted');
                              setUndoScEntry(x);
                            }}
                            className="rounded p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <RecordHistoryModal
          docId={historyDoc?.id ?? null}
          label={historyDoc?.label}
          onClose={() => setHistoryDoc(null)}
        />
        <UndoToast
          message={undoScEntry ? `Deleted ${undoScEntry.entryType} entry` : null}
          onUndo={async () => {
            if (profile && undoScEntry) {
              await restoreSoftDeletedDoc(profile, 'subcontractEntries', undoScEntry.id, 'Undo delete within 10s');
            }
          }}
          onDismiss={() => setUndoScEntry(null)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('subcontracts')}</h1>
          <p className="text-xs text-slate-500">
            Piece-rate work orders (no worker attendance tracked). Click any job to measure work or issue material.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={handleExportList} className="btn-secondary">
            <Download className="h-4 w-4" />
            {t('exportExcel')}
          </button>
          {canCreateWo && (
            <button type="button" onClick={() => setShowNewWo(!showNewWo)} className="btn-primary">
              <Plus className="h-4 w-4" />
              New Work Order
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {msg}
        </div>
      )}

      {showNewWo && (
        <form onSubmit={handleCreateWo} className="card grid grid-cols-1 gap-2.5 border-orange-200 bg-orange-50/40 sm:grid-cols-4">
          <select value={woProject} onChange={(e) => setWoProject(e.target.value)} required className="input-field">
            <option value="">Project *</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={woParty} onChange={(e) => setWoParty(e.target.value)} required className="input-field">
            <option value="">Subcontractor *</option>
            {subcontractorParties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={woType} onChange={(e) => setWoType(e.target.value as SubcontractWorkType)} className="input-field">
            {SUBCONTRACT_WORK_TYPES.map((wt) => <option key={wt} value={wt}>{t(wt)}</option>)}
          </select>
          <input value={woDesc} onChange={(e) => setWoDesc(e.target.value)} required placeholder="Job Description * (e.g. Pakuria 1m Puliya)" className="input-field" />
          <input value={woRate} onChange={(e) => setWoRate(e.target.value)} inputMode="decimal" required placeholder="Agreed Rate (₹) *" className="input-field" />
          <select value={woUnit} onChange={(e) => setWoUnit(e.target.value as SubcontractUnit)} className="input-field">
            {SUBCONTRACT_UNITS.map((u) => <option key={u} value={u}>per {u}</option>)}
          </select>
          <input type="date" value={woStart} onChange={(e) => setWoStart(e.target.value)} required className="input-field" />
          <input value={woOpen} onChange={(e) => setWoOpen(e.target.value)} inputMode="decimal" placeholder="Opening Due ₹ (neg=adv)" className="input-field" />
          <div className="flex justify-end gap-2 sm:col-span-4">
            <button type="button" onClick={() => setShowNewWo(false)} className="btn-secondary">{t('cancel')}</button>
            <button type="submit" disabled={busy} className="btn-primary">Create Work Order</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {visibleScs.length === 0 ? (
          <div className="card col-span-full p-8 text-center text-sm text-slate-400">
            No subcontract work orders yet. Click &ldquo;New Work Order&rdquo; to create one.
          </div>
        ) : (
          visibleScs.map((sc) => {
            const st = getScStats(sc);
            const partyName = parties.find((p) => p.id === sc.partyId)?.name ?? 'Subcontractor';
            const projName = projects.find((p) => p.id === sc.projectId)?.name ?? '';
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => setSelectedSc(sc)}
                className={`card text-left transition hover:border-orange-300 ${
                  st.balancePaise < 0 ? 'border-rose-300 bg-rose-50/60' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold uppercase text-orange-600">
                      {t(sc.workType)} · {projName}
                    </div>
                    <div className="text-base font-bold text-slate-900">{sc.description}</div>
                    <div className="text-xs text-slate-500">
                      {partyName} · {formatINR(sc.currentRatePaise)}/{sc.unit}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={`text-base font-bold ${st.balancePaise < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                      {formatINR(st.balancePaise)}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500">
                      {st.balancePaise < 0 ? t('paidAhead') : 'Payable'}
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-3 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                  <span>Done: <b>{formatQty(st.measuredQtyScaled, sc.unit)}</b></span>
                  <span>Earned: <b>{formatINR(st.earnedPaise)}</b></span>
                  <span>Paid: <b>{formatINR(st.paidPaise)}</b></span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
