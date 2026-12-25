/**
 * Phase 4 procurement, inventory, Hot Mix Plant & dispatch helpers (pure, unit-tested).
 * Zero JMF calculations — tracks actual drums, kg, bags, and lengths laid!
 */

export interface WeighbridgeCheck {
  computedNetKg: number;
  sourceNetKg?: number;
  diffKg: number;
  mismatch: boolean;
}

/**
 * Computes net weight strictly as grossKg - tareKg and flags any discrepancy against Excel net weight
 * (catches Phase 0 Bishuchan Crusher typos like tare 141,490 or net 20,380 vs 26,380).
 */
export function calcWeighbridgeNet(
  grossKg: number,
  tareKg: number,
  excelNetKg?: number
): WeighbridgeCheck {
  const computedNetKg = Math.round(grossKg - tareKg);
  if (excelNetKg === undefined || !Number.isFinite(excelNetKg)) {
    return { computedNetKg, diffKg: 0, mismatch: false };
  }
  const diffKg = Math.round(excelNetKg - computedNetKg);
  return {
    computedNetKg,
    sourceNetKg: Math.round(excelNetKg),
    diffKg,
    mismatch: Math.abs(diffKg) > 5, // allow tiny 5kg rounding tolerance
  };
}

/**
 * Amount from weight in kg & rate per MT (tonne).
 * e.g. 26,380 kg @ ₹710/MT = ₹18,729.80 (1872980 paise).
 */
export function calcWeightAmountPaise(netKg: number, ratePaisePerMT: number): number {
  if (netKg <= 0 || ratePaisePerMT <= 0) return 0;
  return Math.round((netKg * ratePaisePerMT) / 1000);
}

export function calcBitumenCloseDrums(
  openDrums: number,
  recDrums: number,
  usedDrums: number
): number {
  return Math.round((openDrums || 0) + (recDrums || 0) - (usedDrums || 0));
}

export function calcDrumVariance(
  bookCloseDrums: number,
  physicalDrumCount: number | undefined
): number | null {
  if (physicalDrumCount === undefined || physicalDrumCount === null) return null;
  return Math.round(bookCloseDrums - physicalDrumCount);
}

/**
 * Bitumen days of cover based strictly on actual recent plant usage (never invented norms!).
 */
export function calcBitumenCoverDays(
  closingDrums: number,
  recentDailyDrumsUsed: number[]
): number | null {
  const active = recentDailyDrumsUsed.filter((d) => d > 0);
  if (active.length === 0 || closingDrums <= 0) return null;
  const avg = active.reduce((s, d) => s + d, 0) / active.length;
  return Math.round((closingDrums / avg) * 10) / 10;
}

/**
 * Computes net stock per material from stockMovements (ALWAYS calculated, never overwritten).
 */
export function calcMaterialStockScaled(
  movements: Array<{ direction: 'in' | 'out' | 'adjust'; qtyScaled: number; deleted?: boolean }>
): number {
  let stock = 0;
  for (const m of movements) {
    if (m.deleted) continue;
    if (m.direction === 'in') stock += m.qtyScaled;
    else if (m.direction === 'out') stock -= m.qtyScaled;
    else stock += m.qtyScaled; // adjust can be positive or negative
  }
  return stock;
}

/**
 * Converts length entry in m or ft to integer millimetres for consistent storage.
 */
export function lengthToMm(value: string | number, unit: 'm' | 'ft'): number {
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[,\s]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return unit === 'ft' ? Math.round(n * 304.8) : Math.round(n * 1000);
}

export function mmToMetres(mm: number | undefined): number {
  if (!mm || mm <= 0) return 0;
  return Math.round((mm / 1000) * 100) / 100;
}

export function calcCementFioriGap(cementOutBags: number, fioriBagsTotal: number): number {
  return Math.round((cementOutBags || 0) - (fioriBagsTotal || 0));
}
