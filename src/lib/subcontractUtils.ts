/**
 * Phase 2 domain helpers (pure functions, unit-tested):
 * - Scaled integer quantities (thousandths of unit: 12.5 ft -> 12500)
 * - Effective-dated rate lookup for subcontractors (old work keeps old rate!)
 * - Material used per metre / foot calculation
 * - Chainage / length overlap detection
 * - Attendance wage calculation from dayUnits (P=2, H=1, A=0) + daily variable khoraki
 * - Weekly payment run line computation (Old Due + Week Earned - Week Advances = Payable)
 */

export function toQtyScaled(input: string | number): number {
  const n = typeof input === 'number' ? input : Number(String(input).replace(/[,\s]/g, ''));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 1000);
}

export function fromQtyScaled(scaled: number): number {
  return (scaled || 0) / 1000;
}

export function formatQty(scaled: number, unit?: string): string {
  const val = fromQtyScaled(scaled);
  const str = Number.isInteger(val) ? val.toString() : val.toFixed(3).replace(/\.?0+$/, '');
  return unit ? `${str} ${unit}` : str;
}

/**
 * Converts scaled quantity (1000 = 1.000 unit) to metres for standardized material/m comparison.
 */
export function qtyScaledToMetres(qtyScaled: number, unit: string): number {
  const q = fromQtyScaled(qtyScaled);
  switch (unit) {
    case 'm':
      return q;
    case 'ft':
      return q * 0.3048;
    case 'km':
      return q * 1000;
    default:
      return 0;
  }
}

export function calcSubcontractAmountPaise(qtyScaled: number, ratePaisePerUnit: number): number {
  if (qtyScaled <= 0 || ratePaisePerUnit <= 0) return 0;
  return Math.round((qtyScaled * ratePaisePerUnit) / 1000);
}

export interface RateHistoryItem {
  ratePaise: number;
  effectiveFrom: string; // YYYY-MM-DD
  reason?: string;
}

/**
 * Returns the rate effective on `workDateISO`.
 * Old measured work keeps its old rate automatically!
 */
export function getEffectiveRatePaise(
  rateHistory: RateHistoryItem[],
  fallbackRatePaise: number,
  workDateISO: string
): number {
  if (!rateHistory || rateHistory.length === 0) return fallbackRatePaise;
  const eligible = rateHistory
    .filter((r) => r.effectiveFrom <= workDateISO)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  return eligible.length > 0 ? eligible[0].ratePaise : fallbackRatePaise;
}

export function calcMaterialPerLength(
  netMaterialQtyScaled: number,
  measuredQtyScaled: number,
  workUnit: string
): { perUnit: number; perMetre: number } {
  const mat = fromQtyScaled(netMaterialQtyScaled);
  const work = fromQtyScaled(measuredQtyScaled);
  const metres = qtyScaledToMetres(measuredQtyScaled, workUnit);
  return {
    perUnit: work > 0 ? Math.round((mat / work) * 1000) / 1000 : 0,
    perMetre: metres > 0 ? Math.round((mat / metres) * 1000) / 1000 : 0,
  };
}

/**
 * Checks whether two chainage intervals [aStart, aEnd] and [bStart, bEnd] overlap.
 */
export function chainagesOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  const lo1 = Math.min(aStart, aEnd);
  const hi1 = Math.max(aStart, aEnd);
  const lo2 = Math.min(bStart, bEnd);
  const hi2 = Math.max(bStart, bEnd);
  if (hi1 === lo1 || hi2 === lo2) return false;
  return lo1 < hi2 && lo2 < hi1;
}

export type AttendanceCode = 'P' | 'H' | 'A';

export function attendanceCodeToUnits(code: AttendanceCode): 0 | 1 | 2 {
  if (code === 'P') return 2;
  if (code === 'H') return 1;
  return 0;
}

export function parseAttendanceCell(val: unknown): AttendanceCode | null {
  const s = String(val ?? '').trim().toUpperCase();
  if (!s) return null;
  if (s === 'P' || s === '1' || s === 'PRESENT' || s === 'FULL') return 'P';
  if (s === 'H' || s === '0.5' || s === 'HALF' || s === 'HD' || s === 'P/2') return 'H';
  if (s === 'A' || s === '0' || s === 'ABSENT' || s === 'AB' || s === 'X' || s === '-') return 'A';
  return null;
}

export function calcDailyWagePaise(dayUnits: 0 | 1 | 2, wageRatePaise: number): number {
  if (dayUnits === 0 || wageRatePaise <= 0) return 0;
  return Math.round((wageRatePaise * dayUnits) / 2);
}

export interface SimpleLedgerRow {
  date: string;
  direction: 'earned_or_billed' | 'paid_or_adv';
  amountPaise: number;
  sourceType: string;
  deleted?: boolean;
}

/**
 * Computes weekly payable line for a party strictly from partyLedger rows:
 *   Old Due (opening + entries < fromDate) + Week Earned - Week Paid/Adv = Payable
 * Avoids double-counting opening balance whether or not an `opening` ledger doc exists.
 */
export function computeWeeklyPayable(
  openingBalancePaise: number,
  ledgerRows: SimpleLedgerRow[],
  fromDate: string,
  toDate: string
): {
  oldDuePaise: number;
  weekEarnedPaise: number;
  weekAdvPaise: number;
  postToDatePaidPaise: number;
  payablePaise: number;
} {
  const active = ledgerRows.filter((r) => !r.deleted);
  const hasOpeningDoc = active.some((r) => r.sourceType === 'opening');

  let oldDuePaise = hasOpeningDoc ? 0 : openingBalancePaise || 0;
  let weekEarnedPaise = 0;
  let weekAdvPaise = 0;
  let postToDatePaidPaise = 0;

  for (const r of active) {
    const signed = r.direction === 'earned_or_billed' ? r.amountPaise : -r.amountPaise;
    if (r.sourceType === 'opening') {
      oldDuePaise += signed;
      continue;
    }
    if (r.date < fromDate) {
      oldDuePaise += signed;
    } else if (r.date >= fromDate && r.date <= toDate) {
      if (r.direction === 'earned_or_billed') weekEarnedPaise += r.amountPaise;
      else weekAdvPaise += r.amountPaise;
    } else if (r.date > toDate && r.direction === 'paid_or_adv') {
      // Item 5: payments already made after toDate MUST reduce payable so we never pay twice!
      postToDatePaidPaise += r.amountPaise;
    }
  }

  return {
    oldDuePaise,
    weekEarnedPaise,
    weekAdvPaise,
    postToDatePaidPaise,
    payablePaise: oldDuePaise + weekEarnedPaise - weekAdvPaise - postToDatePaidPaise,
  };
}
