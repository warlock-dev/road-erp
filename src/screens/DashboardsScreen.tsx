import { useMemo, useState } from 'react';
import {
  TrendingUp,
  AlertTriangle,
  Wallet,
  Flame,
  Truck,
  Download,
  Clock,
  ShieldAlert,
  FileDown,
} from 'lucide-react';
import {
  computeBitumenBenchmark,
  computeCementBenchmarkBySubcontractor,
  computeDieselBenchmarkByType,
  computeMachinePnL,
  computeSupplierReconciliation,
  detectDieselOnZeroHours,
  detectMeterGaps,
  findDuplicateChallanSlips,
} from '../lib/advancedAnalytics';
import { SiteBinderModal } from '../components/SiteBinderModal';
import {
  compute30DayCashFlow,
  computeRaAgingAndRetention,
  findIdleHiredMachines,
  findStuckTransfers,
} from '../lib/intelligenceUtils';
import { useApp } from '../context/AppContext';
import { formatINR, fromPaise } from '../lib/money';
import { todayISO } from '../lib/dates';
import { canAccessMiscDemand } from '../lib/schema';
import {
  calcBilledPct,
  calcBoqValuePaise,
  calcPhysicalProgressPct,
  calcProjectMarginPaise,
  calcRaPendingPaise,
} from '../lib/billingUtils';
import { calcBitumenCoverDays, mmToMetres } from '../lib/plantUtils';
import { formatLitres, formatMinutesHHMM } from '../lib/fleetUtils';
import { exportToExcel } from '../lib/excel';
import type { RouteKey } from '../components/Layout';

export function DashboardsScreen({ setRoute }: { setRoute: (r: RouteKey) => void }) {
  const {
    profile,
    settings,
    projects,
    parties,
    assets,
    cashHolders,
    cashEntries,
    subcontracts,
    subcontractEntries,
    attendance,
    fuelPurchases,
    machineLogs,
    procurements,
    siteTransfers,
    hmpLogs,
    dispatchTrips,
    dprEntries,
    boqItems,
    raBills,
    rentContracts,
    rentDues,
    alerts,
    partyLedger,
    getHolderBalancePaise,
    getPartyBalancePaise,
  } = useApp();

  const canSeeMisc = canAccessMiscDemand(profile?.role, settings);
  const [binderOpen, setBinderOpen] = useState(false);

  // #11 Unit-Cost Benchmarking (zero invented norms — historical medians!)
  const bitumenBench = useMemo(() => computeBitumenBenchmark(hmpLogs, dispatchTrips), [hmpLogs, dispatchTrips]);
  const cementBench = useMemo(
    () => computeCementBenchmarkBySubcontractor(subcontracts, subcontractEntries, parties),
    [subcontracts, subcontractEntries, parties]
  );
  const dieselBench = useMemo(() => computeDieselBenchmarkByType(assets, machineLogs), [assets, machineLogs]);

  // #12 Supplier Bill vs Receipt Reconciliation & Duplicate Slips
  const supplierRecon = useMemo(
    () => computeSupplierReconciliation(parties, procurements, fuelPurchases, partyLedger),
    [parties, procurements, fuelPurchases, partyLedger]
  );
  const dupSlips = useMemo(() => findDuplicateChallanSlips(procurements, fuelPurchases), [procurements, fuelPurchases]);

  // #13 Fuel Theft & ANY Meter-Gap Detector
  const meterGaps = useMemo(() => detectMeterGaps(assets, machineLogs), [assets, machineLogs]);
  const zeroHrDiesel = useMemo(() => detectDieselOnZeroHours(assets, machineLogs), [assets, machineLogs]);

  // #14 Machine-Level P&L ("Own vs Hire")
  const machinePnL = useMemo(
    () => computeMachinePnL(assets, machineLogs, fuelPurchases, cashEntries),
    [assets, machineLogs, fuelPurchases, cashEntries]
  );

  // Phase 4: Single-pass per-project aggregation — O(P + sum(collections)) instead of O(P * 14 * N)!
  const projectCards = useMemo(() => {
    type Agg = {
      mat: number;
      diesel: number;
      machine: number;
      labour: number;
      subcontract: number;
      overheadCash: number;
      rent: number;
      misc: number;
      grossBilled: number;
      netBilled: number;
      received: number;
      dprLengthMm: number;
      dispatchLengthMm: number;
      boqValue: number;
    };
    const aggMap = new Map<string, Agg>();
    const getAgg = (projectId: string | undefined): Agg | null => {
      if (!projectId) return null;
      let a = aggMap.get(projectId);
      if (!a) {
        a = {
          mat: 0,
          diesel: 0,
          machine: 0,
          labour: 0,
          subcontract: 0,
          overheadCash: 0,
          rent: 0,
          misc: 0,
          grossBilled: 0,
          netBilled: 0,
          received: 0,
          dprLengthMm: 0,
          dispatchLengthMm: 0,
          boqValue: 0,
        };
        aggMap.set(projectId, a);
      }
      return a;
    };

    for (const x of cashEntries) {
      if (x.deleted || x.entryType !== 'expense' || x.linkedRef) continue;
      const a = getAgg(x.projectId);
      if (!a) continue;
      if (x.costBucket === 'material') a.mat += x.amountPaise;
      else if (x.costBucket === 'diesel') a.diesel += x.amountPaise;
      else if (x.costBucket === 'machine') a.machine += x.amountPaise;
      else if (x.costBucket === 'labour') a.labour += x.amountPaise;
      else if (x.costBucket === 'overhead') a.overheadCash += x.amountPaise;
      else if (x.costBucket === 'misc_demand' && canSeeMisc) a.misc += x.amountPaise;
    }
    for (const x of procurements) {
      if (x.deleted) continue;
      const a = getAgg(x.projectId);
      if (a) a.mat += x.amountPaise;
    }
    for (const x of fuelPurchases) {
      if (x.deleted) continue;
      const a = getAgg(x.projectId);
      if (a) a.diesel += x.amountPaise;
    }
    for (const x of machineLogs) {
      if (x.deleted) continue;
      const a = getAgg(x.projectId);
      if (a) a.machine += x.hireAmountPaise || 0;
    }
    for (const x of attendance) {
      if (x.deleted) continue;
      const a = getAgg(x.projectId);
      if (a) a.labour += x.wageEarnedPaise + x.khorakiPaise;
    }
    for (const x of subcontractEntries) {
      if (x.deleted || x.entryType !== 'measurement') continue;
      const a = getAgg(x.projectId);
      if (a) a.subcontract += x.amountPaise || 0;
    }
    for (const x of rentDues) {
      if (x.deleted) continue;
      const a = getAgg(x.projectId);
      if (a) a.rent += x.duePaise;
    }
    for (const b of raBills) {
      if (b.deleted) continue;
      const a = getAgg(b.projectId);
      if (!a) continue;
      a.grossBilled += b.grossPaise;
      a.netBilled += b.netPaise;
      a.received += b.receivedPaise;
    }
    for (const d of dprEntries) {
      if (d.deleted) continue;
      const a = getAgg(d.projectId);
      if (a) a.dprLengthMm += d.lengthMm;
    }
    for (const d of dispatchTrips) {
      if (d.deleted) continue;
      const a = getAgg(d.projectId);
      if (a) a.dispatchLengthMm += d.lengthMm || 0;
    }
    for (const b of boqItems) {
      if (b.deleted) continue;
      const a = getAgg(b.projectId);
      if (a) a.boqValue += calcBoqValuePaise(b.executedQtyScaled || 0, b.boqRatePaise);
    }

    return projects.map((proj) => {
      const a = aggMap.get(proj.id);
      const matCost = a?.mat || 0;
      const dieselCost = a?.diesel || 0;
      const machineCost = a?.machine || 0;
      const labourCost = a?.labour || 0;
      const subcontractCost = a?.subcontract || 0;
      const overheadCash = a?.overheadCash || 0;
      const rentCost = a?.rent || 0;
      const miscCost = a?.misc || 0;
      const totalCost =
        matCost +
        dieselCost +
        machineCost +
        labourCost +
        subcontractCost +
        overheadCash +
        rentCost +
        miscCost;

      const grossBilled = a?.grossBilled || 0;
      const netBilled = a?.netBilled || 0;
      const received = a?.received || 0;
      const receivable = calcRaPendingPaise(netBilled, received);

      // Avoid double-counting road length: use DPR length if present, otherwise fall back to dispatchTrips length!
      const cumLengthMm = (a?.dprLengthMm || 0) > 0 ? (a?.dprLengthMm || 0) : (a?.dispatchLengthMm || 0);
      const boqValue = a?.boqValue || 0;

      return {
        proj,
        matCost,
        dieselCost,
        machineCost,
        labourCost,
        subcontractCost,
        overheadCost: overheadCash + rentCost,
        miscCost,
        totalCost,
        grossBilled,
        received,
        receivable,
        cumLengthM: mmToMetres(cumLengthMm),
        progressPct: calcPhysicalProgressPct(cumLengthMm, proj.plannedLengthM),
        billedPct: calcBilledPct(grossBilled, proj.orderValuePaise),
        boqValue,
        margin: calcProjectMarginPaise(boqValue, totalCost),
        openAlerts: alerts.filter((a) => !a.resolved && a.projectId === proj.id).length,
      };
    });
  }, [
    projects,
    procurements,
    fuelPurchases,
    machineLogs,
    attendance,
    subcontractEntries,
    cashEntries,
    rentDues,
    raBills,
    dprEntries,
    dispatchTrips,
    boqItems,
    alerts,
    canSeeMisc,
  ]);

  // Global cash & payable snapshots
  const totalCashWithHolders = cashHolders.reduce((s, h) => s + getHolderBalancePaise(h.id), 0);
  const totalWeOwe = parties.reduce((s, p) => {
    const b = getPartyBalancePaise(p.id);
    return b > 0 ? s + b : s;
  }, 0);
  const cashNeededThisWeek = Math.max(0, totalWeOwe - totalCashWithHolders);

  const latestHmp = hmpLogs.find((h) => !h.deleted);
  const bitumenCoverDays = latestHmp
    ? calcBitumenCoverDays(
        latestHmp.bitumenCloseDrums,
        hmpLogs.filter((h) => !h.deleted).slice(0, 7).map((h) => h.bitumenUsedDrums)
      )
    : null;

  const totalRunMinutes = machineLogs.filter((l) => !l.deleted).reduce((s, l) => s + l.runningMinutes, 0);
  const totalFleetDieselMl = machineLogs.filter((l) => !l.deleted).reduce((s, l) => s + l.dieselMl, 0);
  const totalOpenAlerts = alerts.filter((a) => !a.resolved).length;

  // Tier 3.2: 30-Day Cash-Flow Forecast & RA Aging + Retention Release
  const today = todayISO();
  const raAging = useMemo(() => computeRaAgingAndRetention(raBills, today), [raBills, today]);
  const activeMonthlyRentPaise = useMemo(
    () => rentContracts.filter((r) => !r.deleted && r.active).reduce((s, r) => s + r.monthlyRentPaise, 0),
    [rentContracts]
  );
  const cashFlow30d = useMemo(
    () =>
      compute30DayCashFlow({
        currentCashPaise: totalCashWithHolders,
        partyPayablesPaise: totalWeOwe,
        activeMonthlyRentPaise,
        pendingReceivable0to30Paise: raAging.bucket0to30Paise,
        upcomingRetentionPaise: raAging.upcomingRetentionPaise,
      }),
    [totalCashWithHolders, totalWeOwe, activeMonthlyRentPaise, raAging]
  );

  // Tier 3.3: Idle / Breakdown Hire-Burn Alert
  const idleHired = useMemo(() => findIdleHiredMachines(assets, machineLogs), [assets, machineLogs]);

  // Tier 3.4: Stuck Inter-Site Transfers (> 3 days) & Shrinkage Watchlist
  const stuckTransfers = useMemo(() => findStuckTransfers(siteTransfers, today, 3), [siteTransfers, today]);
  const shrinkageAlerts = useMemo(
    () =>
      alerts.filter(
        (a) => !a.resolved && (a.type === 'neg_stock' || a.type === 'bitumen_gap' || a.type === 'cement_fiori_gap')
      ),
    [alerts]
  );

  const handleExport = () => {
    exportToExcel(`owner-profitability-${todayISO()}.xlsx`, [
      {
        name: 'Projects Summary',
        rows: projectCards.map((c) => ({
          Project: c.proj.name,
          OrderValue_INR: c.proj.orderValuePaise ? fromPaise(c.proj.orderValuePaise) : '',
          Material_INR: fromPaise(c.matCost),
          Diesel_INR: fromPaise(c.dieselCost),
          Machine_INR: fromPaise(c.machineCost),
          Labour_INR: fromPaise(c.labourCost),
          Subcontract_INR: fromPaise(c.subcontractCost),
          Overhead_Rent_INR: fromPaise(c.overheadCost),
          ...(canSeeMisc ? { Misc_Demand_INR: fromPaise(c.miscCost) } : {}),
          TotalCost_INR: fromPaise(c.totalCost),
          GrossBilled_INR: fromPaise(c.grossBilled),
          Received_INR: fromPaise(c.received),
          Receivable_INR: fromPaise(c.receivable),
          Length_m: c.cumLengthM,
          Margin_vs_BOQ_INR: c.margin !== null ? fromPaise(c.margin) : 'No BOQ',
          OpenAlerts: c.openAlerts,
        })),
      },
    ]);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Owner Profitability &amp; Control Dashboards</h1>
          <p className="text-xs text-slate-500">
            Click any section to drill down into the underlying entries. Live calculated — zero invented figures.
          </p>
        </div>
        <button type="button" onClick={handleExport} className="btn-secondary">
          <Download className="h-4 w-4" />
          Export Report
        </button>
      </div>

      {/* Top Executive Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button type="button" onClick={() => setRoute('paymentRun')} className="card text-left hover:border-orange-300">
          <div className="mb-1 flex items-center gap-1.5 text-xs text-slate-500">
            <Wallet className="h-4 w-4 text-emerald-600" />
            Cash Needed This Week
          </div>
          <div className="text-xl font-bold text-orange-700">{formatINR(cashNeededThisWeek)}</div>
          <div className="text-[11px] text-slate-400">
            Payables {formatINR(totalWeOwe)} − Cash {formatINR(totalCashWithHolders)}
          </div>
        </button>

        <button type="button" onClick={() => setRoute('plant')} className="card text-left hover:border-orange-300">
          <div className="mb-1 flex items-center gap-1.5 text-xs text-slate-500">
            <Flame className="h-4 w-4 text-orange-600" />
            Plant Bitumen Cover
          </div>
          <div className="text-xl font-bold text-slate-900">
            {latestHmp ? `${latestHmp.bitumenCloseDrums} drums` : '—'}
          </div>
          <div className="text-[11px] text-slate-400">
            {bitumenCoverDays !== null ? `${bitumenCoverDays} days cover (last 7d avg)` : 'Log HMP days to compute'}
          </div>
        </button>

        <button type="button" onClick={() => setRoute('fleet')} className="card text-left hover:border-orange-300">
          <div className="mb-1 flex items-center gap-1.5 text-xs text-slate-500">
            <Truck className="h-4 w-4 text-sky-600" />
            Fleet Utilisation
          </div>
          <div className="text-xl font-bold text-slate-900">{formatMinutesHHMM(totalRunMinutes)} hr</div>
          <div className="text-[11px] text-slate-400">Diesel issued: {formatLitres(totalFleetDieselMl)}</div>
        </button>

        <button type="button" onClick={() => setRoute('settings')} className="card text-left hover:border-rose-300">
          <div className="mb-1 flex items-center gap-1.5 text-xs text-slate-500">
            <AlertTriangle className="h-4 w-4 text-rose-600" />
            Open Red-Flag Alerts
          </div>
          <div className={`text-xl font-bold ${totalOpenAlerts > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
            {totalOpenAlerts}
          </div>
          <div className="text-[11px] text-slate-400">Click to review &amp; resolve</div>
        </button>
      </div>

      {/* Tier 3.2 / 3.3 / 3.4: Executive Intelligence Strip */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {/* 30-Day Cash Flow & RA Aging */}
        <div className={`card space-y-2 ${cashFlow30d.netGapPaise < 0 ? 'border-rose-300 bg-rose-50/40' : ''}`}>
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <Clock className="h-4 w-4 text-orange-600" />
            30-Day Cash-Flow &amp; RA Aging
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            <div className="rounded-lg bg-white p-1.5">
              <div className="text-slate-400">0–30d</div>
              <div className="font-bold">{formatINR(raAging.bucket0to30Paise)}</div>
            </div>
            <div className="rounded-lg bg-white p-1.5">
              <div className="text-slate-400">31–60d</div>
              <div className="font-bold text-amber-700">{formatINR(raAging.bucket31to60Paise)}</div>
            </div>
            <div className="rounded-lg bg-white p-1.5">
              <div className="text-slate-400">60+d</div>
              <div className="font-bold text-rose-700">{formatINR(raAging.bucket60PlusPaise)}</div>
            </div>
          </div>
          <div className="text-[11px] text-slate-600">
            Retention releasing soon: <b>{formatINR(raAging.upcomingRetentionPaise)}</b> ({raAging.upcomingRetentionCount} bill(s))<br />
            Monthly rent due: <b>{formatINR(activeMonthlyRentPaise)}</b><br />
            Projected 30d gap:{' '}
            <b className={cashFlow30d.netGapPaise < 0 ? 'text-rose-700' : 'text-emerald-700'}>
              {formatINR(cashFlow30d.netGapPaise)}
            </b>
          </div>
        </div>

        {/* Idle / Breakdown Hire-Burn Alert */}
        <div className={`card space-y-2 ${idleHired.length > 0 ? 'border-amber-300 bg-amber-50/40' : ''}`}>
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <Truck className="h-4 w-4 text-amber-600" />
            Idle / Breakdown Hire-Burn ({idleHired.length})
          </div>
          {idleHired.length === 0 ? (
            <div className="text-xs text-slate-500">No hired machines idle ≥2 days.</div>
          ) : (
            <div className="space-y-1 text-[11px]">
              {idleHired.slice(0, 4).map((m) => (
                <div key={m.assetId} className="flex items-center justify-between rounded-lg bg-white px-2 py-1.5">
                  <span>
                    <b>{m.assetName}</b> ({m.assetCode}) · {m.idleDays}d {m.lastStatus}
                  </span>
                  <span className="font-bold text-amber-800">{formatINR(m.hireCostAccruedPaise)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Stuck Transfers & Shrinkage Watchlist */}
        <div className={`card space-y-2 ${stuckTransfers.length + shrinkageAlerts.length > 0 ? 'border-rose-300 bg-rose-50/40' : ''}`}>
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <ShieldAlert className="h-4 w-4 text-rose-600" />
            In-Transit &amp; Shrinkage Watchlist
          </div>
          <div className="text-[11px] text-slate-600">
            Transfers stuck &gt;3 days: <b className={stuckTransfers.length > 0 ? 'text-rose-700' : ''}>{stuckTransfers.length}</b><br />
            Open stock / bitumen gaps: <b className={shrinkageAlerts.length > 0 ? 'text-rose-700' : ''}>{shrinkageAlerts.length}</b>
          </div>
          {stuckTransfers.slice(0, 3).map((tr) => (
            <div key={tr.id} className="rounded-lg bg-white px-2 py-1 text-[11px]">
              <b>{tr.itemName}</b> — {tr.daysInTransit}d in transit ({tr.fromSiteName} → {tr.toSiteName})
            </div>
          ))}
        </div>
      </div>

      {/* All Projects Side-by-Side */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <TrendingUp className="h-4 w-4 text-orange-600" />
            All Projects Side by Side ({projectCards.length})
          </h2>
          <button type="button" onClick={() => setBinderOpen(true)} className="btn-primary !py-1.5 !text-xs">
            <FileDown className="h-4 w-4" /> Printable Site Binder (Any Date Range)
          </button>
        </div>

        {projectCards.length === 0 ? (
          <div className="card p-8 text-center text-sm text-slate-400">
            No projects yet. Add projects in Masters to see profitability here.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {projectCards.map((c) => (
              <div key={c.proj.id} className="card space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-base font-bold text-slate-900">{c.proj.name}</div>
                    <div className="text-xs text-slate-500">
                      {c.proj.orderValuePaise ? `Order: ${formatINR(c.proj.orderValuePaise)}` : 'Order value not set'}
                      {c.billedPct !== null ? ` · Billed ${c.billedPct}%` : ''}
                      {c.progressPct !== null ? ` · Phys ${c.progressPct}%` : ` · ${c.cumLengthM} m logged`}
                    </div>
                  </div>
                  {c.openAlerts > 0 && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                      {c.openAlerts} alerts
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl bg-slate-50 p-2">
                    <div className="text-slate-500">Total Cost</div>
                    <div className="font-bold text-slate-900">{formatINR(c.totalCost)}</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2">
                    <div className="text-slate-500">Received</div>
                    <div className="font-bold text-emerald-700">{formatINR(c.received)}</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2">
                    <div className="text-slate-500">Receivable</div>
                    <div className="font-bold text-orange-700">{formatINR(c.receivable)}</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-600 sm:grid-cols-6">
                  <div>Mat: <b>{formatINR(c.matCost)}</b></div>
                  <div>Diesel: <b>{formatINR(c.dieselCost)}</b></div>
                  <div>Mach: <b>{formatINR(c.machineCost)}</b></div>
                  <div>Lab: <b>{formatINR(c.labourCost)}</b></div>
                  <div>Sub: <b>{formatINR(c.subcontractCost)}</b></div>
                  <div>OH: <b>{formatINR(c.overheadCost)}</b></div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                  <span className="text-slate-500">
                    Margin vs Executed BOQ:{' '}
                    {c.margin !== null ? (
                      <b className={c.margin < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                        {formatINR(c.margin)}
                      </b>
                    ) : (
                      <span className="italic text-slate-400">BOQ not entered (cost tracked)</span>
                    )}
                  </span>
                  <span className="text-slate-400">
                    {subcontracts.filter((s) => s.projectId === c.proj.id).length} subcontract(s)
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* #11 UNIT-COST BENCHMARKING */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="card space-y-2">
          <h3 className="text-xs font-bold text-slate-900">Bitumen Drums / 100 m (BM/BC)</h3>
          {bitumenBench.length === 0 ? (
            <p className="text-[11px] text-slate-400">Add HMP logs &amp; dispatch lengths to benchmark.</p>
          ) : (
            <div className="space-y-1 text-xs">
              {bitumenBench.map((b) => (
                <div key={b.mixType} className="flex justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                  <span className="font-semibold">{b.mixType} ({b.lengthM} m)</span>
                  <span className="font-bold text-orange-700">
                    {b.drumsPer100m !== null ? `${b.drumsPer100m} dr/100m` : `${b.drumsUsed} dr`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card space-y-2">
          <h3 className="text-xs font-bold text-slate-900">Cement Bags / Metre (Subcontractors)</h3>
          {cementBench.length === 0 ? (
            <p className="text-[11px] text-slate-400">Log cement issue + measurements in Subcontracts.</p>
          ) : (
            <div className="max-h-44 space-y-1 overflow-y-auto text-xs">
              {cementBench.slice(0, 8).map((c) => (
                <div key={c.subcontractId} className={`flex justify-between rounded-lg px-2.5 py-1.5 ${c.isOutlier ? 'bg-rose-50 text-rose-900' : 'bg-slate-50'}`}>
                  <span className="truncate font-medium">{c.partyName} · {c.workType}</span>
                  <span className="shrink-0 font-bold">{c.bagsPerM} b/m {c.isOutlier ? '⚠' : ''}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card space-y-2">
          <h3 className="text-xs font-bold text-slate-900">Diesel L/hr vs Own Fleet Median</h3>
          {dieselBench.length === 0 ? (
            <p className="text-[11px] text-slate-400">Log machine hours &amp; diesel to auto-calibrate medians.</p>
          ) : (
            <div className="max-h-44 space-y-1 overflow-y-auto text-xs">
              {dieselBench.slice(0, 8).map((d) => (
                <div key={d.assetId} className={`flex justify-between rounded-lg px-2.5 py-1.5 ${d.isHighVsMedian ? 'bg-amber-50 text-amber-900' : 'bg-slate-50'}`}>
                  <span className="truncate font-medium">{d.assetName} ({d.assetCode})</span>
                  <span className="shrink-0 font-bold">{d.lph} L/hr {d.typeMedianLph ? `(med ${d.typeMedianLph})` : ''}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* #12 SUPPLIER RECONCILIATION & DUPLICATE SLIPS + #13 METER-GAP / FUEL THEFT */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="card space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">Supplier Bill vs Receipt Reconciliation</h3>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${dupSlips.length > 0 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>
              {dupSlips.length} dup slip(s)
            </span>
          </div>
          {supplierRecon.length === 0 ? (
            <p className="text-[11px] text-slate-400">No supplier slips or payments logged yet.</p>
          ) : (
            <div className="max-h-52 overflow-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-slate-200 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="py-1.5 pr-2">Supplier</th>
                    <th className="py-1.5 text-right">Slips</th>
                    <th className="py-1.5 text-right">Paid</th>
                    <th className="py-1.5 text-right">Flag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supplierRecon.slice(0, 12).map((r) => (
                    <tr key={r.partyId} className={r.flag !== 'ok' ? 'bg-rose-50/60' : ''}>
                      <td className="py-1.5 pr-2 font-medium">{r.partyName}</td>
                      <td className="py-1.5 text-right">{formatINR(r.slipValuePaise)}</td>
                      <td className="py-1.5 text-right">{formatINR(r.paidPaise)}</td>
                      <td className="py-1.5 text-right font-bold text-rose-700">
                        {r.flag === 'ok' ? <span className="text-emerald-700">OK</span> : r.flag === 'paid_without_slip' ? 'NO SLIP' : 'OVERPAID'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900">Fuel Theft &amp; ANY Meter-Gap Detector</h3>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${meterGaps.length + zeroHrDiesel.length > 0 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
              {meterGaps.length} gaps · {zeroHrDiesel.length} 0-hr diesel
            </span>
          </div>
          {meterGaps.length === 0 && zeroHrDiesel.length === 0 ? (
            <p className="text-[11px] text-emerald-700">Clean — zero meter gaps or diesel-on-0-hr logs detected!</p>
          ) : (
            <div className="max-h-52 space-y-1 overflow-y-auto text-[11px]">
              {meterGaps.slice(0, 8).map((g) => (
                <div key={g.currLogId} className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-rose-900">
                  <b>{g.assetName} ({g.assetCode})</b> · {(g.prevCloseTenths / 10).toFixed(1)} → {(g.currOpenTenths / 10).toFixed(1)} (<b>{g.kind.toUpperCase()} {(g.gapTenths / 10).toFixed(1)}h</b>)
                </div>
              ))}
              {zeroHrDiesel.slice(0, 6).map((z) => (
                <div key={z.logId} className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-amber-900">
                  <b>{z.assetName}</b> · {formatLitres(z.dieselMl)} issued on 0 hr / {z.status}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* #14 MACHINE P&L ("OWN VS HIRE") */}
      {machinePnL.length > 0 && (
        <div className="card overflow-hidden p-0">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-900">
            Machine-Level P&amp;L — Own vs Hire (True ₹/hr)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Machine</th>
                  <th className="px-3 py-2">Own/Hire</th>
                  <th className="px-3 py-2 text-right">Hrs</th>
                  <th className="px-3 py-2 text-right">Diesel</th>
                  <th className="px-3 py-2 text-right">Repair</th>
                  <th className="px-3 py-2 text-right">Hire</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2 text-right">True ₹/hr</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {machinePnL.slice(0, 15).map((r) => (
                  <tr key={r.assetId}>
                    <td className="px-3 py-2 font-semibold">{r.assetName} ({r.assetCode})</td>
                    <td className="px-3 py-2 uppercase text-[10px] text-slate-500">{r.ownership}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatMinutesHHMM(r.workingMinutes)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.dieselCostPaise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.repairCashPaise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.hireCostPaise)}</td>
                    <td className="px-3 py-2 text-right font-bold">{formatINR(r.totalCostPaise)}</td>
                    <td className="px-3 py-2 text-right font-bold text-orange-700">
                      {r.costPerHourPaise !== null ? formatINR(r.costPerHourPaise) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <SiteBinderModal open={binderOpen} onClose={() => setBinderOpen(false)} />
    </div>
  );
}
