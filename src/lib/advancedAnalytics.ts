/**
 * Advanced Operations & Leakage Analytics (pure functions, unit-tested).
 * Zero invented norms: benchmarks compare against our own historical medians!
 *
 * Covers:
 * - #11 Unit-cost benchmarking (bitumen drums/100m, cement bags/m by subcontractor,
 *       diesel L/hr vs company median, project ₹/km)
 * - #12 Supplier bill vs receipt reconciliation + duplicate challan / vehicle+gross+date slips
 * - #13 Fuel theft & meter-tampering detector (ANY meter gap, diesel on 0 hrs, tank dip gap)
 * - #14 Machine-level P&L ("Own vs Hire" true ₹/hr operating cost)
 */

import { fromQtyScaled } from './subcontractUtils';
import { fromMl, calcLitresPerHour } from './fleetUtils';
import { mmToMetres } from './plantUtils';
import { isCashInflow } from './schema';

export function computeMedian(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 0 ? (clean[mid - 1] + clean[mid]) / 2 : clean[mid];
}

// =========================================================================
// #11 UNIT-COST BENCHMARKING
// =========================================================================

export interface BitumenBenchmark {
  mixType: string;
  drumsUsed: number;
  lengthM: number;
  drumsPer100m: number | null;
}

export function computeBitumenBenchmark(
  hmpLogs: Array<{ mixType: string; bitumenUsedDrums: number; deleted?: boolean }>,
  dispatchTrips: Array<{ mixType: string; lengthMm?: number; deleted?: boolean }>
): BitumenBenchmark[] {
  const mixTypes = Array.from(
    new Set([
      ...hmpLogs.filter((h) => !h.deleted).map((h) => h.mixType),
      ...dispatchTrips.filter((d) => !d.deleted).map((d) => d.mixType),
    ])
  ).sort();

  const out: BitumenBenchmark[] = [];
  for (const mix of mixTypes) {
    const drumsUsed = hmpLogs
      .filter((h) => !h.deleted && h.mixType === mix)
      .reduce((s, h) => s + (h.bitumenUsedDrums || 0), 0);
    const lengthMm = dispatchTrips
      .filter((d) => !d.deleted && d.mixType === mix)
      .reduce((s, d) => s + (d.lengthMm || 0), 0);
    const lengthM = mmToMetres(lengthMm);
    out.push({
      mixType: mix,
      drumsUsed: Math.round(drumsUsed * 100) / 100,
      lengthM: Math.round(lengthM * 100) / 100,
      drumsPer100m: lengthM > 0 && drumsUsed > 0 ? Math.round(((drumsUsed / lengthM) * 100) * 100) / 100 : null,
    });
  }
  return out;
}

export interface SubcontractorCementBenchmark {
  subcontractId: string;
  partyName: string;
  workType: string;
  projectId: string;
  lengthM: number;
  cementBagsNet: number;
  bagsPerM: number;
  isOutlier: boolean; // > 15% above work-type median
  medianBagsPerM: number | null;
}

export function computeCementBenchmarkBySubcontractor(
  subcontracts: Array<{
    id: string;
    partyId?: string;
    partyName?: string;
    workType: string;
    projectId: string;
    unit: string;
    deleted?: boolean;
  }>,
  subcontractEntries: Array<{
    subcontractId: string;
    entryType: string;
    qtyScaled?: number;
    materialName?: string;
    materialQtyScaled?: number;
    unit?: string;
    deleted?: boolean;
  }>,
  parties?: Array<{ id: string; name: string }>
): SubcontractorCementBenchmark[] {
  const partyMap = new Map((parties || []).map((p) => [p.id, p.name]));
  const raw: Array<Omit<SubcontractorCementBenchmark, 'isOutlier' | 'medianBagsPerM'>> = [];

  for (const sc of subcontracts) {
    if (sc.deleted) continue;
    const entries = subcontractEntries.filter((e) => !e.deleted && e.subcontractId === sc.id);
    const qtyScaled = entries
      .filter((e) => e.entryType === 'measurement')
      .reduce((s, e) => s + (e.qtyScaled || 0), 0);
    const rawQty = fromQtyScaled(qtyScaled);
    if (rawQty <= 0) continue;

    let lengthM = 0;
    if (sc.unit === 'm') lengthM = rawQty;
    else if (sc.unit === 'ft') lengthM = rawQty * 0.3048;
    else if (sc.unit === 'km') lengthM = rawQty * 1000;
    else continue; // skip 'nos' / lump units for per-metre benchmark

    let issued = 0;
    let returned = 0;
    for (const e of entries) {
      const mName = (e.materialName || '').toLowerCase();
      if (!mName.includes('cement')) continue;
      if (e.entryType === 'material_issue') issued += fromQtyScaled(e.materialQtyScaled || 0);
      if (e.entryType === 'material_return') returned += fromQtyScaled(e.materialQtyScaled || 0);
    }
    const net = issued - returned;
    if (net <= 0) continue;

    raw.push({
      subcontractId: sc.id,
      partyName: sc.partyName || (sc.partyId ? partyMap.get(sc.partyId) : undefined) || 'Subcontractor',
      workType: sc.workType,
      projectId: sc.projectId,
      lengthM: Math.round(lengthM * 100) / 100,
      cementBagsNet: Math.round(net * 100) / 100,
      bagsPerM: Math.round((net / lengthM) * 100) / 100,
    });
  }

  // Median per workType (zero invented norms!)
  const medians = new Map<string, number>();
  const byType = new Map<string, number[]>();
  for (const r of raw) {
    const arr = byType.get(r.workType) || [];
    arr.push(r.bagsPerM);
    byType.set(r.workType, arr);
  }
  for (const [k, vals] of byType.entries()) {
    const m = computeMedian(vals);
    if (m !== null) medians.set(k, Math.round(m * 100) / 100);
  }

  return raw
    .map((r) => {
      const med = medians.get(r.workType) ?? null;
      return {
        ...r,
        medianBagsPerM: med,
        isOutlier: med !== null && raw.length >= 2 && r.bagsPerM > med * 1.15,
      };
    })
    .sort((a, b) => b.bagsPerM - a.bagsPerM);
}

export interface DieselBenchmarkItem {
  assetId: string;
  assetName: string;
  assetCode: string;
  assetType: string;
  totalMinutes: number;
  totalDieselMl: number;
  lph: number;
  typeMedianLph: number | null;
  isHighVsMedian: boolean; // > 20% above own fleet median for same asset type
}

export function computeDieselBenchmarkByType(
  assets: Array<{ id: string; name: string; code: string; type: string; deleted?: boolean }>,
  machineLogs: Array<{ assetId: string; runningMinutes: number; dieselMl: number; deleted?: boolean }>
): DieselBenchmarkItem[] {
  const rows: Array<Omit<DieselBenchmarkItem, 'typeMedianLph' | 'isHighVsMedian'>> = [];
  for (const a of assets) {
    if (a.deleted) continue;
    const logs = machineLogs.filter((l) => !l.deleted && l.assetId === a.id);
    const totalMinutes = logs.reduce((s, l) => s + (l.runningMinutes || 0), 0);
    const totalDieselMl = logs.reduce((s, l) => s + (l.dieselMl || 0), 0);
    const lph = calcLitresPerHour(totalDieselMl, totalMinutes);
    if (lph === null || lph <= 0) continue;
    rows.push({
      assetId: a.id,
      assetName: a.name,
      assetCode: a.code,
      assetType: a.type,
      totalMinutes,
      totalDieselMl,
      lph,
    });
  }

  const byType = new Map<string, number[]>();
  for (const r of rows) {
    const arr = byType.get(r.assetType) || [];
    arr.push(r.lph);
    byType.set(r.assetType, arr);
  }
  const medians = new Map<string, number>();
  for (const [k, vals] of byType.entries()) {
    const m = computeMedian(vals);
    if (m !== null) medians.set(k, Math.round(m * 100) / 100);
  }

  return rows
    .map((r) => {
      const med = medians.get(r.assetType) ?? null;
      const peersCount = (byType.get(r.assetType) || []).length;
      return {
        ...r,
        typeMedianLph: med,
        isHighVsMedian: med !== null && peersCount >= 2 && r.lph > med * 1.2,
      };
    })
    .sort((a, b) => b.lph - a.lph);
}

// =========================================================================
// #12 SUPPLIER BILL VS RECEIPT RECONCILIATION & DUPLICATE SLIPS
// =========================================================================

export interface SupplierReconRow {
  partyId: string;
  partyName: string;
  partyType: string;
  slipCount: number;
  slipValuePaise: number;
  paidPaise: number;
  netGapPaise: number; // positive = unpaid slips, negative = paid ahead of slips
  flag: 'ok' | 'paid_without_slip' | 'overpaid_vs_slips';
}

export function computeSupplierReconciliation(
  parties: Array<{ id: string; name: string; type: string; openingBalancePaise?: number; deleted?: boolean }>,
  procurements: Array<{ partyId: string; amountPaise: number; deleted?: boolean }>,
  fuelPurchases: Array<{ pumpPartyId?: string; amountPaise: number; deleted?: boolean }>,
  partyLedger: Array<{
    partyId: string;
    direction: string;
    amountPaise: number;
    sourceType: string;
    deleted?: boolean;
  }>
): SupplierReconRow[] {
  const supplierTypes = new Set(['crusher', 'sand', 'cement', 'steel', 'bitumen', 'fuel_pump']);
  const out: SupplierReconRow[] = [];

  for (const p of parties) {
    if (p.deleted || !supplierTypes.has(p.type)) continue;
    const pSlips = procurements.filter((x) => !x.deleted && x.partyId === p.id);
    const fSlips = fuelPurchases.filter((x) => !x.deleted && x.pumpPartyId === p.id);
    const slipCount = pSlips.length + fSlips.length;
    const slipValuePaise =
      pSlips.reduce((s, x) => s + (x.amountPaise || 0), 0) +
      fSlips.reduce((s, x) => s + (x.amountPaise || 0), 0);
    const openingDuePaise = Math.max(0, p.openingBalancePaise || 0);
    const totalBilledPaise = slipValuePaise + openingDuePaise;

    const paidPaise = partyLedger
      .filter((l) => !l.deleted && l.partyId === p.id && l.direction === 'paid_or_adv' && l.sourceType !== 'opening')
      .reduce((s, l) => s + (l.amountPaise || 0), 0);

    if (slipCount === 0 && paidPaise === 0) continue;

    const netGapPaise = totalBilledPaise - paidPaise;
    let flag: SupplierReconRow['flag'] = 'ok';
    if (paidPaise > 0 && slipCount === 0 && openingDuePaise === 0) flag = 'paid_without_slip';
    else if (paidPaise > totalBilledPaise && totalBilledPaise > 0) flag = 'overpaid_vs_slips';

    out.push({
      partyId: p.id,
      partyName: p.name,
      partyType: p.type,
      slipCount,
      slipValuePaise,
      paidPaise,
      netGapPaise,
      flag,
    });
  }

  return out.sort((a, b) => {
    const score = (f: SupplierReconRow['flag']) =>
      f === 'paid_without_slip' ? 0 : f === 'overpaid_vs_slips' ? 1 : 2;
    return score(a.flag) - score(b.flag) || b.slipValuePaise - a.slipValuePaise;
  });
}

export interface DuplicateSlipFlag {
  kind: 'challan' | 'weighbridge';
  key: string;
  count: number;
  dates: string[];
  projects: string[];
  detail: string;
}

export function findDuplicateChallanSlips(
  procurements: Array<{
    date: string;
    projectId: string;
    partyId?: string;
    partyName?: string;
    challanNo?: string;
    challanOrRstNo?: string;
    vehicleCode?: string;
    grossKg?: number;
    deleted?: boolean;
  }>,
  fuelPurchases: Array<{
    date: string;
    projectId: string;
    pumpPartyId?: string;
    pumpName?: string;
    slipNo?: string;
    deleted?: boolean;
  }>
): DuplicateSlipFlag[] {
  const flags: DuplicateSlipFlag[] = [];

  // 1) Duplicate challan / fuel slip numbers PER SUPPLIER across ALL projects (avoids false positives across different crushers/pumps)
  const challanMap = new Map<string, Array<{ date: string; projectId: string; src: string; display: string }>>();
  for (const p of procurements) {
    if (p.deleted) continue;
    const norm = (p.challanOrRstNo || p.challanNo || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!norm) continue;
    const sup = (p.partyId || p.partyName || '').trim().toUpperCase();
    const mapKey = `PROC:${sup}:${norm}`;
    const arr = challanMap.get(mapKey) || [];
    arr.push({ date: p.date, projectId: p.projectId, src: 'Procurement', display: norm });
    challanMap.set(mapKey, arr);
  }
  for (const f of fuelPurchases) {
    if (f.deleted) continue;
    const norm = (f.slipNo || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!norm) continue;
    const pump = (f.pumpPartyId || f.pumpName || '').trim().toUpperCase();
    const mapKey = `FUEL:${pump}:${norm}`;
    const arr = challanMap.get(mapKey) || [];
    arr.push({ date: f.date, projectId: f.projectId, src: 'Fuel', display: norm });
    challanMap.set(mapKey, arr);
  }

  for (const [, list] of challanMap.entries()) {
    if (list.length > 1) {
      flags.push({
        kind: 'challan',
        key: list[0].display,
        count: list.length,
        dates: Array.from(new Set(list.map((x) => x.date))),
        projects: Array.from(new Set(list.map((x) => x.projectId))),
        detail: `${list[0].src} slip/challan used ${list.length}×`,
      });
    }
  }

  // 2) Duplicate weighbridge (vehicleCode + grossKg + date)
  const wbMap = new Map<string, Array<{ date: string; projectId: string; vehicle: string; grossKg: number }>>();
  for (const p of procurements) {
    if (p.deleted || !p.vehicleCode || !p.grossKg) continue;
    const veh = p.vehicleCode.trim().toUpperCase();
    const k = `${p.date}|${veh}|${p.grossKg}`;
    const arr = wbMap.get(k) || [];
    arr.push({ date: p.date, projectId: p.projectId, vehicle: veh, grossKg: p.grossKg });
    wbMap.set(k, arr);
  }
  for (const [, list] of wbMap.entries()) {
    if (list.length > 1) {
      const f = list[0];
      flags.push({
        kind: 'weighbridge',
        key: `${f.vehicle} · ${f.grossKg} kg`,
        count: list.length,
        dates: [f.date],
        projects: Array.from(new Set(list.map((x) => x.projectId))),
        detail: `Identical vehicle + gross wt on ${f.date} (${list.length}×)`,
      });
    }
  }

  return flags;
}

// =========================================================================
// #13 FUEL THEFT & METER-TAMPERING DETECTOR (ANY GAP!)
// =========================================================================

export interface MeterGapFlag {
  assetId: string;
  assetName: string;
  assetCode: string;
  prevDate: string;
  currDate: string;
  prevCloseTenths: number;
  currOpenTenths: number;
  gapTenths: number; // negative = rollback, positive = skipped forward
  kind: 'rollback' | 'jump';
  currLogId: string;
}

/**
 * Flags ANY mismatch between consecutive meter readings for the same asset
 * (even ±0.1 hr: rollback OR skipped forward!).
 */
export function detectMeterGaps(
  assets: Array<{ id: string; name: string; code: string; deleted?: boolean }>,
  machineLogs: Array<{
    id: string;
    assetId: string;
    date: string;
    openReadingTenths?: number;
    closeReadingTenths?: number;
    clientCreatedAt?: string;
    deleted?: boolean;
  }>
): MeterGapFlag[] {
  const flags: MeterGapFlag[] = [];
  for (const a of assets) {
    if (a.deleted) continue;
    const logs = machineLogs
      .filter(
        (l) =>
          !l.deleted &&
          l.assetId === a.id &&
          (l.openReadingTenths !== undefined || l.closeReadingTenths !== undefined)
      )
      .sort((x, y) => {
        if (x.date !== y.date) return x.date.localeCompare(y.date);
        // Sort by creation timestamp first so same-day rollbacks (100->110 then 90->100) are NEVER hidden!
        const tCmp = (x.clientCreatedAt || '').localeCompare(y.clientCreatedAt || '');
        if (tCmp !== 0) return tCmp;
        return (x.openReadingTenths ?? 0) - (y.openReadingTenths ?? 0);
      });

    for (let i = 1; i < logs.length; i++) {
      const prev = logs[i - 1];
      const curr = logs[i];
      if (prev.closeReadingTenths === undefined || curr.openReadingTenths === undefined) continue;
      const gap = curr.openReadingTenths - prev.closeReadingTenths;
      if (gap !== 0) {
        flags.push({
          assetId: a.id,
          assetName: a.name,
          assetCode: a.code,
          prevDate: prev.date,
          currDate: curr.date,
          prevCloseTenths: prev.closeReadingTenths,
          currOpenTenths: curr.openReadingTenths,
          gapTenths: gap,
          kind: gap < 0 ? 'rollback' : 'jump',
          currLogId: curr.id,
        });
      }
    }
  }
  return flags.sort((a, b) => b.currDate.localeCompare(a.currDate));
}

export interface DieselZeroHourFlag {
  logId: string;
  date: string;
  assetId: string;
  assetName: string;
  assetCode: string;
  status: string;
  runningMinutes: number;
  dieselMl: number;
  operatorName?: string;
}

export function detectDieselOnZeroHours(
  assets: Array<{ id: string; name: string; code: string; deleted?: boolean }>,
  machineLogs: Array<{
    id: string;
    date: string;
    assetId: string;
    status: string;
    runningMinutes: number;
    dieselMl: number;
    operatorName?: string;
    deleted?: boolean;
  }>
): DieselZeroHourFlag[] {
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  return machineLogs
    .filter(
      (l) =>
        !l.deleted &&
        l.dieselMl > 0 &&
        (l.runningMinutes <= 0 ||
          l.status === 'no_work' ||
          l.status === 'breakdown' ||
          l.status === 'servicing')
    )
    .map((l) => {
      const a = assetMap.get(l.assetId);
      return {
        logId: l.id,
        date: l.date,
        assetId: l.assetId,
        assetName: a?.name || 'Machine',
        assetCode: a?.code || '',
        status: l.status,
        runningMinutes: l.runningMinutes,
        dieselMl: l.dieselMl,
        operatorName: l.operatorName,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function computeTankDipGap(
  fuelPurchases: Array<{ qtyMl: number; deleted?: boolean }>,
  machineLogs: Array<{ dieselMl: number; deleted?: boolean }>,
  physicalDipL: number | null
): { bookStockL: number; physicalDipL: number | null; gapL: number | null } {
  const boughtMl = fuelPurchases.filter((f) => !f.deleted).reduce((s, f) => s + (f.qtyMl || 0), 0);
  const issuedMl = machineLogs.filter((m) => !m.deleted).reduce((s, m) => s + (m.dieselMl || 0), 0);
  const bookStockL = Math.round(fromMl(boughtMl - issuedMl) * 100) / 100;
  if (physicalDipL === null || !Number.isFinite(physicalDipL)) {
    return { bookStockL, physicalDipL: null, gapL: null };
  }
  const gapL = Math.round((physicalDipL - bookStockL) * 100) / 100;
  return { bookStockL, physicalDipL, gapL };
}

// =========================================================================
// #14 MACHINE-LEVEL P&L ("OWN VS HIRE" TRUE ₹/HR)
// =========================================================================

export interface MachinePnLRow {
  assetId: string;
  assetName: string;
  assetCode: string;
  assetType: string;
  ownership: string;
  workingMinutes: number;
  dieselMl: number;
  dieselCostPaise: number;
  repairCashPaise: number;
  hireCostPaise: number;
  totalCostPaise: number;
  costPerHourPaise: number | null;
  lph: number | null;
}

export function computeMachinePnL(
  assets: Array<{ id: string; name: string; code: string; type: string; ownership: string; deleted?: boolean }>,
  machineLogs: Array<{
    assetId: string;
    projectId: string;
    runningMinutes: number;
    dieselMl: number;
    hireAmountPaise?: number;
    deleted?: boolean;
  }>,
  fuelPurchases: Array<{
    projectId: string;
    qtyMl: number;
    amountPaise: number;
    deleted?: boolean;
  }>,
  cashEntries: Array<{
    entryType: string;
    costBucket: string;
    amountPaise: number;
    particular: string;
    linkedRef?: string;
    deleted?: boolean;
  }>
): MachinePnLRow[] {
  // Compute weighted average diesel ₹/L across active purchases (fallback 0 if none)
  const validFuel = fuelPurchases.filter((f) => !f.deleted && f.qtyMl > 0 && f.amountPaise > 0);
  const totalFuelMl = validFuel.reduce((s, f) => s + f.qtyMl, 0);
  const totalFuelPaise = validFuel.reduce((s, f) => s + f.amountPaise, 0);
  const avgPaisePerMl = totalFuelMl > 0 ? totalFuelPaise / totalFuelMl : 0;

  const machineCash = cashEntries.filter(
    (c) => !c.deleted && !isCashInflow(c.entryType as never) && !c.linkedRef && c.costBucket === 'machine'
  );

  const out: MachinePnLRow[] = [];
  for (const a of assets) {
    if (a.deleted) continue;
    const logs = machineLogs.filter((l) => !l.deleted && l.assetId === a.id);
    const workingMinutes = logs.reduce((s, l) => s + (l.runningMinutes || 0), 0);
    const dieselMl = logs.reduce((s, l) => s + (l.dieselMl || 0), 0);
    const hireCostPaise = logs.reduce((s, l) => s + (l.hireAmountPaise || 0), 0);
    const dieselCostPaise = Math.round(dieselMl * avgPaisePerMl);

    const codeNorm = a.code.trim().toLowerCase();
    const esc = codeNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const codeRe = codeNorm.length >= 3 ? new RegExp(`\\b${esc}\\b`, 'i') : null;
    const repairCashPaise = machineCash
      .filter((c) => {
        const text = c.particular || '';
        return codeRe ? codeRe.test(text) : false;
      })
      .reduce((s, c) => s + (c.amountPaise || 0), 0);

    const totalCostPaise = dieselCostPaise + repairCashPaise + hireCostPaise;
    if (workingMinutes === 0 && totalCostPaise === 0) continue;

    const costPerHourPaise =
      workingMinutes > 0 ? Math.round(totalCostPaise / (workingMinutes / 60)) : null;

    out.push({
      assetId: a.id,
      assetName: a.name,
      assetCode: a.code,
      assetType: a.type,
      ownership: a.ownership,
      workingMinutes,
      dieselMl,
      dieselCostPaise,
      repairCashPaise,
      hireCostPaise,
      totalCostPaise,
      costPerHourPaise,
      lph: calcLitresPerHour(dieselMl, workingMinutes),
    });
  }

  return out.sort((a, b) => b.totalCostPaise - a.totalCostPaise);
}
