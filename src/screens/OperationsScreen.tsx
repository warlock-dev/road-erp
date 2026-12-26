import React, { useState, useMemo } from 'react';
import {
  FileSpreadsheet,
  ClipboardCheck,
  Building2,
  Receipt,
  Plus,
  Download,
  FileText,
  CheckCircle2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, formatINRPdf, fromPaise, toPaise } from '../lib/money';
import { formatDDMMYYYY, getFY, todayISO } from '../lib/dates';
import { newClientId } from '../lib/ids';
import type {
  BoqItem,
  BoqItemType,
  DprEntry,
  ExtraClaim,
  ExtraClaimStatus,
  RaBill,
  RentContract,
  RentDue,
  RentType,
} from '../lib/schema';
import {
  calcBoqValuePaise,
  calcRaNetPaise,
  calcRaPendingPaise,
} from '../lib/billingUtils';
import { lengthToMm, mmToMetres } from '../lib/plantUtils';
import { fromQtyScaled, toQtyScaled } from '../lib/subcontractUtils';
import {
  saveBoqItem,
  saveDprEntry,
  saveExtraClaim,
  saveRaBill,
  saveRentContract,
  saveRentDue,
} from '../lib/firestoreService';
import { exportToExcel, exportToPDF } from '../lib/excel';

type OpsTab = 'dpr' | 'billing' | 'claims' | 'boq' | 'rent';

export function OperationsScreen() {
  const {
    profile,
    settings,
    projects,
    parties,
    boqItems,
    dprEntries,
    rentContracts,
    rentDues,
    raBills,
    extraClaims,
    selectedProjectId,
  } = useApp();
  const { t } = useI18n();

  const [tab, setTab] = useState<OpsTab>('dpr');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const isOwnerOrAcc = profile?.role === 'owner' || profile?.role === 'accountant';
  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(''), 4000);
  };

  // --- DPR state (data only, zero photos) ---
  const [dDate, setDDate] = useState(todayISO());
  const [dProj, setDProj] = useState(selectedProjectId || projects[0]?.id || '');
  const [dLayer, setDLayer] = useState('');
  const [dFromCh, setDFromCh] = useState('');
  const [dToCh, setDToCh] = useState('');
  const [dLen, setDLen] = useState('');
  const [dLenUnit, setDLenUnit] = useState<'m' | 'ft'>('m');
  const [dMat, setDMat] = useState('');
  const [dMach, setDMach] = useState('');
  const [dStaff, setDStaff] = useState('');
  const [dHind, setDHind] = useState('');

  // --- BOQ state (optional!) ---
  const [bProj, setBProj] = useState(selectedProjectId || projects[0]?.id || '');
  const [bCode, setBCode] = useState('');
  const [bDesc, setBDesc] = useState('');
  const [bUnit, setBUnit] = useState('m');
  const [bQty, setBQty] = useState('');
  const [bRate, setBRate] = useState('');
  const [bExec, setBExec] = useState('');
  const [bType, setBType] = useState<BoqItemType>('boq');
  const [bReason, setBReason] = useState('');

  // --- Rent state ---
  const [rProj, setRProj] = useState(selectedProjectId || projects[0]?.id || '');
  const [rLandlord, setRLandlord] = useState('');
  const [rType, setRType] = useState<RentType>('room');
  const [rLabel, setRLabel] = useState('');
  const [rMonthly, setRMonthly] = useState('');
  const [rPeriod, setRPeriod] = useState(() => todayISO().slice(0, 7));

  // --- RA Bill state ---
  const [raProj, setRaProj] = useState(selectedProjectId || projects[0]?.id || '');
  const [raNo, setRaNo] = useState('');
  const [raDate, setRaDate] = useState(todayISO());
  const [raGross, setRaGross] = useState('');
  const [raRet, setRaRet] = useState('');
  const [raTds, setRaTds] = useState('');
  const [raGstTds, setRaGstTds] = useState('');
  const [raCess, setRaCess] = useState('');
  const [raOther, setRaOther] = useState('');
  const [raRec, setRaRec] = useState('');
  const [raRetDate, setRaRetDate] = useState('');

  // Tier 3.5: Extra / Non-BOQ verbal claim capture (3 core fields!)
  const [clDate, setClDate] = useState(todayISO());
  const [clProj, setClProj] = useState(selectedProjectId || projects[0]?.id || '');
  const [clDesc, setClDesc] = useState('');
  const [clAskedBy, setClAskedBy] = useState('');
  const [clEst, setClEst] = useState('');

  const filtDpr = dprEntries.filter((d) => !d.deleted && (!selectedProjectId || d.projectId === selectedProjectId));
  const filtBoq = boqItems.filter((b) => !b.deleted && (!selectedProjectId || b.projectId === selectedProjectId));
  const filtRentC = rentContracts.filter((r) => !r.deleted && (!selectedProjectId || r.projectId === selectedProjectId));
  const filtRentD = rentDues.filter((r) => !r.deleted && (!selectedProjectId || r.projectId === selectedProjectId));
  const filtRa = raBills.filter((r) => !r.deleted && (!selectedProjectId || r.projectId === selectedProjectId));
  const filtClaims = extraClaims.filter((c) => !c.deleted && (!selectedProjectId || c.projectId === selectedProjectId));

  const cumDprLengthM = useMemo(
    () => mmToMetres(filtDpr.reduce((s, d) => s + d.lengthMm, 0)),
    [filtDpr]
  );

  const raLiveNet = calcRaNetPaise({
    grossPaise: toPaise(raGross),
    retentionPaise: toPaise(raRet),
    tdsPaise: toPaise(raTds),
    gstTdsPaise: toPaise(raGstTds),
    cessPaise: toPaise(raCess),
    otherDedPaise: toPaise(raOther),
  });

  const handleSaveDpr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !dProj || !dLayer.trim()) return;
    setBusy(true);
    try {
      const entry: DprEntry = {
        id: newClientId('dpr'),
        date: dDate,
        fy: getFY(dDate, settings.fyStartMonth),
        projectId: dProj,
        layerOrWork: dLayer.trim(),
        fromChainageM: dFromCh.trim() ? Number(dFromCh) : undefined,
        toChainageM: dToCh.trim() ? Number(dToCh) : undefined,
        lengthMm: lengthToMm(dLen, dLenUnit),
        materialSummary: dMat.trim() || undefined,
        machineSummary: dMach.trim() || undefined,
        ownStaffCount: Math.max(0, Math.round(Number(dStaff) || 0)),
        hindrance: dHind.trim() || undefined,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveDprEntry(profile, settings, entry);
      setDLayer('');
      setDLen('');
      setDMat('');
      setDMach('');
      setDHind('');
      flash('Daily Progress Report saved (data only).');
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBoq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !bProj || !bCode.trim() || !bDesc.trim()) return;
    setBusy(true);
    try {
      const item: BoqItem = {
        id: newClientId('boq'),
        projectId: bProj,
        code: bCode.trim(),
        description: bDesc.trim(),
        unit: bUnit.trim() || 'm',
        boqQtyScaled: toQtyScaled(bQty),
        boqRatePaise: Math.max(0, toPaise(bRate)),
        executedQtyScaled: bExec.trim() ? toQtyScaled(bExec) : undefined,
        itemType: bType,
        reason: bReason.trim() || undefined,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveBoqItem(profile, item, null);
      setBCode('');
      setBDesc('');
      setBQty('');
      setBRate('');
      setBExec('');
      setBReason('');
      flash('BOQ / extra item saved (never overwrites field actuals).');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRentContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !rProj || !rLandlord || !rLabel.trim()) return;
    setBusy(true);
    try {
      const landlord = parties.find((p) => p.id === rLandlord);
      const rc: RentContract = {
        id: newClientId('rc'),
        projectId: rProj,
        landlordPartyId: rLandlord,
        landlordName: landlord?.name,
        type: rType,
        label: rLabel.trim(),
        monthlyRentPaise: Math.max(0, toPaise(rMonthly)),
        startDate: todayISO(),
        active: true,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveRentContract(profile, rc);
      setRLabel('');
      setRMonthly('');
      flash('Rent contract saved.');
    } finally {
      setBusy(false);
    }
  };

  const handlePostRentDue = async (rc: RentContract) => {
    if (!profile) return;
    setBusy(true);
    try {
      const due: RentDue = {
        id: `rd_${rc.id}_${rPeriod}`,
        contractId: rc.id,
        projectId: rc.projectId,
        landlordPartyId: rc.landlordPartyId,
        periodLabel: rPeriod,
        dueDate: todayISO(),
        duePaise: rc.monthlyRentPaise,
        paidPaise: 0,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveRentDue(profile, settings, due, rc.label);
      flash(`Posted ${rPeriod} rent due (${formatINR(rc.monthlyRentPaise)}) to ${rc.landlordName}'s ledger.`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRaBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !raProj || !raNo.trim()) return;
    setBusy(true);
    try {
      const gross = Math.max(0, toPaise(raGross));
      const ret = Math.max(0, toPaise(raRet));
      const tds = Math.max(0, toPaise(raTds));
      const gstTds = Math.max(0, toPaise(raGstTds));
      const cess = Math.max(0, toPaise(raCess));
      const other = Math.max(0, toPaise(raOther));
      const net = calcRaNetPaise({
        grossPaise: gross,
        retentionPaise: ret,
        tdsPaise: tds,
        gstTdsPaise: gstTds,
        cessPaise: cess,
        otherDedPaise: other,
      });
      const rec = Math.max(0, toPaise(raRec));
      const bill: RaBill = {
        id: newClientId('ra'),
        projectId: raProj,
        billNo: raNo.trim(),
        billDate: raDate,
        fy: getFY(raDate, settings.fyStartMonth),
        grossPaise: gross,
        retentionPaise: ret,
        tdsPaise: tds,
        gstTdsPaise: gstTds,
        cessPaise: cess,
        otherDedPaise: other,
        netPaise: net,
        receivedPaise: rec,
        retentionReleaseDate: raRetDate || undefined,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveRaBill(profile, settings, bill, null);
      setRaNo('');
      setRaGross('');
      setRaRet('');
      setRaTds('');
      setRaGstTds('');
      setRaCess('');
      setRaOther('');
      setRaRec('');
      setRaRetDate('');
      flash(`RA Bill saved! Net: ${formatINR(net)}, Pending: ${formatINR(calcRaPendingPaise(net, rec))}`);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !clProj || !clDesc.trim() || !clAskedBy.trim()) return;
    setBusy(true);
    try {
      const claim: ExtraClaim = {
        id: newClientId('clm'),
        date: clDate,
        projectId: clProj,
        description: clDesc.trim().slice(0, 500),
        askedBy: clAskedBy.trim().slice(0, 200),
        estAmountPaise: clEst.trim() ? Math.max(0, toPaise(clEst)) : undefined,
        status: 'pending',
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveExtraClaim(profile, settings, claim);
      setClDesc('');
      setClAskedBy('');
      setClEst('');
      flash('Extra / non-BOQ claim captured for final RA bill variation.');
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExportExcel = () => {
    exportToExcel(`operations-billing-${todayISO()}.xlsx`, [
      {
        name: 'DPR',
        rows: filtDpr.map((d) => ({
          Date: formatDDMMYYYY(d.date),
          Work: d.layerOrWork,
          Length_m: mmToMetres(d.lengthMm),
          OwnStaff: d.ownStaffCount,
          Material: d.materialSummary || '',
          Machines: d.machineSummary || '',
          Hindrance: d.hindrance || '',
        })),
      },
      {
        name: 'BOQ Items',
        rows: filtBoq.map((b) => ({
          Code: b.code,
          Type: b.itemType,
          Description: b.description,
          Unit: b.unit,
          BOQ_Qty: fromQtyScaled(b.boqQtyScaled),
          Rate_INR: fromPaise(b.boqRatePaise),
          Executed_Qty: b.executedQtyScaled ? fromQtyScaled(b.executedQtyScaled) : '',
          Reason: b.reason || '',
        })),
      },
      {
        name: 'RA Bills',
        rows: filtRa.map((r) => ({
          BillNo: r.billNo,
          Date: formatDDMMYYYY(r.billDate),
          Gross_INR: fromPaise(r.grossPaise),
          Retention_INR: fromPaise(r.retentionPaise),
          TDS_INR: fromPaise(r.tdsPaise),
          GST_TDS_INR: fromPaise(r.gstTdsPaise),
          Cess_INR: fromPaise(r.cessPaise),
          Net_INR: fromPaise(r.netPaise),
          Received_INR: fromPaise(r.receivedPaise),
          Pending_INR: fromPaise(calcRaPendingPaise(r.netPaise, r.receivedPaise)),
        })),
      },
    ]);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('operations')}</h1>
          <p className="text-xs text-slate-500">
            Data-only Daily Progress, Optional BOQ/Extra items, Rent &amp; Overheads, and RA Billing.
          </p>
        </div>
        <button type="button" onClick={handleExportExcel} className="btn-secondary">
          <Download className="h-4 w-4" />
          {t('exportExcel')}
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
          { key: 'dpr', label: 'Daily Progress (DPR)', icon: <ClipboardCheck className="h-4 w-4" />, show: true },
          { key: 'billing', label: 'RA Billing', icon: <Receipt className="h-4 w-4" />, show: isOwnerOrAcc },
          { key: 'claims', label: `Extra Claims (${filtClaims.length})`, icon: <Plus className="h-4 w-4" />, show: true },
          { key: 'boq', label: 'BOQ (Optional)', icon: <FileSpreadsheet className="h-4 w-4" />, show: true },
          { key: 'rent', label: 'Rent & Overheads', icon: <Building2 className="h-4 w-4" />, show: isOwnerOrAcc },
        ]
          .filter((x) => x.show)
          .map((tb) => (
            <button
              key={tb.key}
              type="button"
              onClick={() => setTab(tb.key as OpsTab)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                tab === tb.key ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'
              }`}
            >
              {tb.icon}
              {tb.label}
            </button>
          ))}
      </div>

      {/* DPR TAB */}
      {tab === 'dpr' && (
        <div className="space-y-4">
          <div className="card flex flex-wrap items-center justify-between gap-2 bg-orange-50/50 p-3 text-xs">
            <span>Cumulative length logged: <b>{cumDprLengthM.toFixed(1)} m</b> ({(cumDprLengthM / 1000).toFixed(3)} km)</span>
            <span className="text-slate-500">Data entry only — no photos</span>
          </div>

          <form onSubmit={handleSaveDpr} className="card grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <input type="date" value={dDate} onChange={(e) => setDDate(e.target.value)} required className="input-field" />
            <select value={dProj} onChange={(e) => setDProj(e.target.value)} required className="input-field">
              <option value="">Project *</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input value={dLayer} onChange={(e) => setDLayer(e.target.value)} required placeholder="Layer / Work * (e.g. GSB, BM, PCC)" className="input-field" />
            <div className="flex gap-1">
              <input value={dLen} onChange={(e) => setDLen(e.target.value)} inputMode="decimal" required placeholder="Length *" className="input-field" />
              <select value={dLenUnit} onChange={(e) => setDLenUnit(e.target.value as 'm' | 'ft')} className="input-field w-16 px-1">
                <option value="m">m</option>
                <option value="ft">ft</option>
              </select>
            </div>
            <input value={dFromCh} onChange={(e) => setDFromCh(e.target.value)} inputMode="decimal" placeholder="From Ch m (opt)" className="input-field" />
            <input value={dToCh} onChange={(e) => setDToCh(e.target.value)} inputMode="decimal" placeholder="To Ch m (opt)" className="input-field" />
            <input value={dStaff} onChange={(e) => setDStaff(e.target.value)} inputMode="numeric" placeholder="Own Staff Count" className="input-field" />
            <input value={dMat} onChange={(e) => setDMat(e.target.value)} placeholder="Material Used (text)" className="input-field" />
            <input value={dMach} onChange={(e) => setDMach(e.target.value)} placeholder="Machines & Hours" className="input-field sm:col-span-2" />
            <input value={dHind} onChange={(e) => setDHind(e.target.value)} placeholder="Hindrance (opt)" className="input-field" />
            <button type="submit" disabled={busy} className="btn-primary">
              <Plus className="h-4 w-4" />
              Save DPR
            </button>
          </form>

          <div className="card divide-y divide-slate-100 p-0 text-xs">
            {filtDpr.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div>
                  <div className="font-semibold text-slate-900">
                    {d.layerOrWork} — {mmToMetres(d.lengthMm)} m
                    {d.fromChainageM !== undefined ? ` (Ch ${d.fromChainageM}–${d.toChainageM}m)` : ''}
                  </div>
                  <div className="text-slate-500">
                    {formatDDMMYYYY(d.date)} · Staff: {d.ownStaffCount}
                    {d.hindrance ? ` · Hindrance: ${d.hindrance}` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* RA BILLING TAB */}
      {tab === 'billing' && isOwnerOrAcc && (
        <div className="space-y-4">
          <form onSubmit={handleSaveRaBill} className="card grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <select value={raProj} onChange={(e) => setRaProj(e.target.value)} required className="input-field">
              <option value="">Project *</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input value={raNo} onChange={(e) => setRaNo(e.target.value)} required placeholder="RA Bill No *" className="input-field" />
            <input type="date" value={raDate} onChange={(e) => setRaDate(e.target.value)} required className="input-field" />
            <input value={raGross} onChange={(e) => setRaGross(e.target.value)} inputMode="decimal" required placeholder="Gross Bill (₹) *" className="input-field font-bold" />
            <input value={raRet} onChange={(e) => setRaRet(e.target.value)} inputMode="decimal" placeholder="Retention (₹)" className="input-field" />
            <input value={raTds} onChange={(e) => setRaTds(e.target.value)} inputMode="decimal" placeholder="TDS (₹)" className="input-field" />
            <input value={raGstTds} onChange={(e) => setRaGstTds(e.target.value)} inputMode="decimal" placeholder="GST-TDS (₹)" className="input-field" />
            <input value={raCess} onChange={(e) => setRaCess(e.target.value)} inputMode="decimal" placeholder="Labour Cess (₹)" className="input-field" />
            <input value={raOther} onChange={(e) => setRaOther(e.target.value)} inputMode="decimal" placeholder="Other Ded (₹)" className="input-field" />
            <input value={raRec} onChange={(e) => setRaRec(e.target.value)} inputMode="decimal" placeholder="Received (₹)" className="input-field" />
            <div>
              <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">Retention Release Date (opt)</label>
              <input type="date" value={raRetDate} onChange={(e) => setRaRetDate(e.target.value)} className="input-field" />
            </div>
            <div className="col-span-2 flex items-center justify-between sm:col-span-4">
              <div className="text-xs font-bold text-slate-700">
                Net Certified: {formatINR(raLiveNet)} | Pending: {formatINR(calcRaPendingPaise(raLiveNet, toPaise(raRec)))}
              </div>
              <button type="submit" disabled={busy} className="btn-primary">Save RA Bill</button>
            </div>
          </form>

          <div className="card divide-y divide-slate-100 p-0 text-xs">
            {filtRa.map((b) => {
              const pending = calcRaPendingPaise(b.netPaise, b.receivedPaise);
              return (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {b.billNo} — Gross {formatINR(b.grossPaise)} → Net {formatINR(b.netPaise)}
                    </div>
                    <div className="text-slate-500">
                      {formatDDMMYYYY(b.billDate)} · Received: {formatINR(b.receivedPaise)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`font-bold ${pending > 0 ? 'text-orange-700' : 'text-emerald-700'}`}>
                      Pending: {formatINR(pending)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        exportToPDF({
                          title: `RA Bill ${b.billNo}`,
                          subtitle: `Date: ${formatDDMMYYYY(b.billDate)}`,
                          columns: ['Gross', 'Retention', 'TDS', 'GST-TDS', 'Cess', 'Net', 'Received', 'Pending'],
                          rows: [[
                            formatINRPdf(b.grossPaise),
                            formatINRPdf(b.retentionPaise),
                            formatINRPdf(b.tdsPaise),
                            formatINRPdf(b.gstTdsPaise),
                            formatINRPdf(b.cessPaise),
                            formatINRPdf(b.netPaise),
                            formatINRPdf(b.receivedPaise),
                            formatINRPdf(pending),
                          ]],
                          filename: `ra-bill-${b.billNo}.pdf`,
                          orientation: 'landscape',
                        })
                      }
                      className="rounded-lg border p-1.5 text-slate-600 hover:bg-slate-50"
                    >
                      <FileText className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* EXTRA / NON-BOQ CLAIMS TAB (Tier 3.5) */}
      {tab === 'claims' && (
        <div className="space-y-4">
          {(profile?.role === 'owner' || profile?.role === 'accountant' || profile?.role === 'munshi') && (
          <form onSubmit={handleSaveClaim} className="card grid grid-cols-1 gap-2.5 sm:grid-cols-5">
            <div className="text-xs text-slate-600 sm:col-span-5">
              Quick 3-field capture for verbal extra / non-BOQ work requested at site so nothing is lost before the final RA bill.
            </div>
            <select value={clProj} onChange={(e) => setClProj(e.target.value)} required className="input-field">
              <option value="">Project *</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input type="date" value={clDate} onChange={(e) => setClDate(e.target.value)} required className="input-field" />
            <input value={clDesc} onChange={(e) => setClDesc(e.target.value)} required placeholder="Extra work done *" className="input-field sm:col-span-2" />
            <input value={clAskedBy} onChange={(e) => setClAskedBy(e.target.value)} required placeholder="Who asked? (e.g. JE / SDO) *" className="input-field" />
            <input value={clEst} onChange={(e) => setClEst(e.target.value)} inputMode="decimal" placeholder="Est. Amount ₹ (opt)" className="input-field" />
            <button type="submit" disabled={busy} className="btn-primary sm:col-span-4">
              <Plus className="h-4 w-4" />
              Save Extra Claim
            </button>
          </form>
          )}

          <div className="card divide-y divide-slate-100 p-0 text-xs">
            {filtClaims.length === 0 ? (
              <div className="p-6 text-center text-slate-400">No extra/non-BOQ claims logged yet.</div>
            ) : (
              filtClaims.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div>
                    <div className="font-semibold text-slate-900">{c.description}</div>
                    <div className="text-slate-500">
                      {formatDDMMYYYY(c.date)} · Asked by: <b>{c.askedBy}</b>
                      {c.estAmountPaise ? ` · Est: ${formatINR(c.estAmountPaise)}` : ''}
                    </div>
                  </div>
                  {isOwnerOrAcc ? (
                    <select
                      value={c.status}
                      onChange={(e) =>
                        saveExtraClaim(profile!, settings, { ...c, status: e.target.value as ExtraClaimStatus }, c).catch((err) =>
                          window.alert(err instanceof Error ? err.message : 'Update failed')
                        )
                      }
                      className="input-field w-28 py-1 text-xs"
                    >
                      <option value="pending">Pending</option>
                      <option value="approved">Approved</option>
                      <option value="billed">Billed</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold uppercase text-slate-600">{c.status}</span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* OPTIONAL BOQ TAB */}
      {tab === 'boq' && (
        <div className="space-y-4">
          {isOwnerOrAcc && (
            <form onSubmit={handleSaveBoq} className="card grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="col-span-2 text-xs text-slate-500 sm:col-span-4">
                BOQ is <b>completely optional</b>. Keep DPR/BOQ items separate from subcontractor rates and actual site cost.
              </div>
              <select value={bProj} onChange={(e) => setBProj(e.target.value)} required className="input-field">
                <option value="">Project *</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input value={bCode} onChange={(e) => setBCode(e.target.value)} required placeholder="Item Code *" className="input-field" />
              <select value={bType} onChange={(e) => setBType(e.target.value as BoqItemType)} className="input-field">
                <option value="boq">BOQ</option>
                <option value="extra">Extra</option>
                <option value="reduced">Reduced</option>
                <option value="changed">Changed</option>
                <option value="non_boq">Non-BOQ</option>
              </select>
              <input value={bUnit} onChange={(e) => setBUnit(e.target.value)} placeholder="Unit" className="input-field" />
              <input value={bDesc} onChange={(e) => setBDesc(e.target.value)} required placeholder="Description *" className="input-field sm:col-span-2" />
              <input value={bQty} onChange={(e) => setBQty(e.target.value)} inputMode="decimal" required placeholder="BOQ Qty *" className="input-field" />
              <input value={bRate} onChange={(e) => setBRate(e.target.value)} inputMode="decimal" required placeholder="DPR/BOQ Rate (₹) *" className="input-field" />
              <input value={bExec} onChange={(e) => setBExec(e.target.value)} inputMode="decimal" placeholder="Executed Qty (opt)" className="input-field" />
              <input value={bReason} onChange={(e) => setBReason(e.target.value)} placeholder="Reason (for extra/changed)" className="input-field sm:col-span-2" />
              <button type="submit" disabled={busy} className="btn-primary">Save Item</button>
            </form>
          )}
          <div className="card divide-y divide-slate-100 p-0 text-xs">
            {filtBoq.map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div>
                  <div className="font-semibold text-slate-900">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase">{b.itemType}</span> {b.code} — {b.description}
                  </div>
                  <div className="text-slate-500">
                    BOQ: {fromQtyScaled(b.boqQtyScaled)} {b.unit} @ {formatINR(b.boqRatePaise)}
                    {b.executedQtyScaled ? ` · Exec: ${fromQtyScaled(b.executedQtyScaled)} ${b.unit}` : ''}
                    {b.reason ? ` · Reason: ${b.reason}` : ''}
                  </div>
                </div>
                <div className="font-bold text-slate-900">
                  {formatINR(calcBoqValuePaise(b.executedQtyScaled ?? b.boqQtyScaled, b.boqRatePaise))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* RENT & OVERHEADS TAB */}
      {tab === 'rent' && isOwnerOrAcc && (
        <div className="space-y-4">
          <form onSubmit={handleSaveRentContract} className="card grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <select value={rProj} onChange={(e) => setRProj(e.target.value)} required className="input-field">
              <option value="">Project *</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={rLandlord} onChange={(e) => setRLandlord(e.target.value)} required className="input-field">
              <option value="">Landlord / Party *</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={rType} onChange={(e) => setRType(e.target.value as RentType)} className="input-field">
              <option value="room">Room Rent</option>
              <option value="cement_store">Cement Store</option>
              <option value="plant_land">Plant Land</option>
              <option value="canteen">Canteen</option>
            </select>
            <input value={rLabel} onChange={(e) => setRLabel(e.target.value)} required placeholder="Description *" className="input-field" />
            <input value={rMonthly} onChange={(e) => setRMonthly(e.target.value)} inputMode="decimal" required placeholder="Monthly ₹ *" className="input-field" />
            <div className="col-span-2 flex items-center justify-between gap-2 sm:col-span-5">
              <div className="flex items-center gap-2 text-xs">
                <span>Post month:</span>
                <input type="month" value={rPeriod} onChange={(e) => setRPeriod(e.target.value)} className="input-field w-40 py-1" />
              </div>
              <button type="submit" disabled={busy} className="btn-primary">Add Contract</button>
            </div>
          </form>

          <div className="card divide-y divide-slate-100 p-0 text-xs">
            {filtRentC.map((rc) => (
              <div key={rc.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div>
                  <div className="font-semibold text-slate-900">{rc.label} ({rc.type})</div>
                  <div className="text-slate-500">{rc.landlordName} · {formatINR(rc.monthlyRentPaise)}/month</div>
                </div>
                <button type="button" disabled={busy} onClick={() => handlePostRentDue(rc)} className="btn-secondary text-xs">
                  Post {rPeriod} Due
                </button>
              </div>
            ))}
          </div>

          {filtRentD.length > 0 && (
            <div className="card divide-y divide-slate-100 p-0 text-xs">
              <div className="bg-slate-50 px-4 py-2 font-bold">Posted Monthly Dues</div>
              {filtRentD.map((d) => (
                <div key={d.id} className="flex justify-between px-4 py-2">
                  <span>{d.periodLabel} · {formatDDMMYYYY(d.dueDate)}</span>
                  <span className="font-bold">{formatINR(d.duePaise)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
