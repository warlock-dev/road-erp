import { useMemo } from 'react';
import {
  TrendingUp,
  AlertTriangle,
  Wallet,
  Flame,
  Truck,
  Download,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import {
  compute30DayCashFlow,
  computeRaAgingAndRetention,
  findIdleHiredMachines,
  findStuckTransfers,
} from '../lib/intelligenceUtils';
import { useApp } from '../context/AppContext';
import { formatINR, fromPaise } from '../lib/money';
import { todayISO } from '../lib/dates';
import { isCashInflow, canAccessMiscDemand } from '../lib/schema';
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
    getHolderBalancePaise,
    getPartyBalancePaise,
  } = useApp();

  const canSeeMisc = canAccessMiscDemand(profile?.role, settings);

  // Side-by-side multi-project profitability & progress summary
  const projectCards = useMemo(() => {
    return projects.map((proj) => {
      const directCashMat = cashEntries
        .filter((x) => !x.deleted && x.projectId === proj.id && !isCashInflow(x.entryType) && !x.linkedRef && x.costBucket === 'material')
        .reduce((s, x) => s + x.amountPaise, 0);
      const directCashDiesel = cashEntries
        .filter((x) => !x.deleted && x.projectId === proj.id && !isCashInflow(x.entryType) && !x.linkedRef && x.costBucket === 'diesel')
        .reduce((s, x) => s + x.amountPaise, 0);
      const directCashMachine = cashEntries
        .filter((x) => !x.deleted && x.projectId === proj.id && !isCashInflow(x.entryType) && !x.linkedRef && x.costBucket === 'machine')
        .reduce((s, x) => s + x.amountPaise, 0);
      const directCashLabour = cashEntries
        .filter((x) => !x.deleted && x.projectId === proj.id && !isCashInflow(x.entryType) && !x.linkedRef && x.costBucket === 'labour')
        .reduce((s, x) => s + x.amountPaise, 0);
      const matCost = procurements
        .filter((x) => !x.deleted && x.projectId === proj.id)
        .reduce((s, x) => s + x.amountPaise, 0) + directCashMat;
      const dieselCost = fuelPurchases
        .filter((x) => !x.deleted && x.projectId === proj.id)
        .reduce((s, x) => s + x.amountPaise, 0) + directCashDiesel;
      const machineCost = machineLogs
        .filter((x) => !x.deleted && x.projectId === proj.id)
        .reduce((s, x) => s + (x.hireAmountPaise || 0), 0) + directCashMachine;
      const labourCost = attendance
        .filter((x) => !x.deleted && x.projectId === proj.id)
        .reduce((s, x) => s + x.wageEarnedPaise + x.khorakiPaise, 0) + directCashLabour;
      const subcontractCost = subcontractEntries
        .filter((x) => !x.deleted && x.projectId === proj.id && x.entryType === 'measurement')
        .reduce((s, x) => s + (x.amountPaise || 0), 0);
      const overheadCash = cashEntries
        .filter(
          (x) =>
            !x.deleted &&
            x.projectId === proj.id &&
            !isCashInflow(x.entryType) &&
            x.costBucket === 'overhead'
        )
        .reduce((s, x) => s + x.amountPaise, 0);
      const rentCost = rentDues
        .filter((x) => !x.deleted && x.projectId === proj.id)
        .reduce((s, x) => s + x.duePaise, 0);
      const miscCost = canSeeMisc
        ? cashEntries
            .filter(
              (x) =>
                !x.deleted &&
                x.projectId === proj.id &&
                !isCashInflow(x.entryType) &&
                x.costBucket === 'misc_demand'
            )
            .reduce((s, x) => s + x.amountPaise, 0)
        : 0;

      const totalCost =
        matCost +
        dieselCost +
        machineCost +
        labourCost +
        subcontractCost +
        overheadCash +
        rentCost +
        miscCost;

      const pBills = raBills.filter((b) => !b.deleted && b.projectId === proj.id);
      const grossBilled = pBills.reduce((s, b) => s + b.grossPaise, 0);
      const netBilled = pBills.reduce((s, b) => s + b.netPaise, 0);
      const received = pBills.reduce((s, b) => s + b.receivedPaise, 0);
      const receivable = calcRaPendingPaise(netBilled, received);

      // Avoid double-counting road length: use DPR length if present, otherwise fall back to dispatchTrips length!
      const dprLengthMm = dprEntries
        .filter((d) => !d.deleted && d.projectId === proj.id)
        .reduce((s, d) => s + d.lengthMm, 0);
      const dispatchLengthMm = dispatchTrips
        .filter((d) => !d.deleted && d.projectId === proj.id)
        .reduce((s, d) => s + (d.lengthMm || 0), 0);
      const cumLengthMm = dprLengthMm > 0 ? dprLengthMm : dispatchLengthMm;

      const boqValue = boqItems
        .filter((b) => !b.deleted && b.projectId === proj.id)
        .reduce((s, b) => s + calcBoqValuePaise(b.executedQtyScaled || 0, b.boqRatePaise), 0);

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
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <TrendingUp className="h-4 w-4 text-orange-600" />
          All Projects Side by Side ({projectCards.length})
        </h2>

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
    </div>
  );
}
