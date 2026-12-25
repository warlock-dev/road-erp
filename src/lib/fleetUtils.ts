/**
 * Phase 3 fleet & diesel math helpers (pure functions, unit-tested).
 *
 * Fixes the systemic Phase 0 Excel HH.MM vs decimal hours bug:
 * - Meter readings stored strictly as integer `readingTenths` (3522.7 -> 35227)
 * - Running duration stored strictly as integer `runningMinutes` (6 hr 48 min -> 408)
 * - Fuel volumes stored strictly as integer `ml` (45.5 L -> 45500)
 * - Never invents a diesel norm! Balance hours return null when norm is not set.
 */

export function toMl(litresInput: string | number): number {
  const n = typeof litresInput === 'number' ? litresInput : Number(String(litresInput).replace(/[,\s]/g, ''));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 1000);
}

export function fromMl(ml: number): number {
  return (ml || 0) / 1000;
}

export function formatLitres(ml: number): string {
  const l = fromMl(ml);
  return `${Number.isInteger(l) ? l : l.toFixed(2).replace(/\.?0+$/, '')} L`;
}

export function toReadingTenths(input: string | number): number | undefined {
  if (input === '' || input === null || input === undefined) return undefined;
  const n = typeof input === 'number' ? input : Number(String(input).replace(/[,\s]/g, ''));
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n * 10);
}

export function fromReadingTenths(tenths: number | undefined): string {
  if (tenths === undefined || tenths === null) return '';
  return (tenths / 10).toFixed(1);
}

/**
 * Converts meter open/close tenths into exact integer minutes.
 * e.g. 865.1 (8651) -> 869.0 (8690) = 39 tenths = 3.9 hr = 234 minutes (3:54).
 */
export function meterTenthsToMinutes(openTenths: number, closeTenths: number): number {
  const diff = closeTenths - openTenths;
  if (diff <= 0) return 0;
  return Math.round(diff * 6);
}

export function hmToMinutes(hours: string | number, minutes: string | number): number {
  const h = Math.max(0, Math.floor(Number(hours) || 0));
  const m = Math.max(0, Math.floor(Number(minutes) || 0));
  return h * 60 + m;
}

export function formatMinutesHHMM(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

export function formatSignedMinutesHHMM(totalMinutes: number): string {
  const sign = totalMinutes < 0 ? '-' : '+';
  return `${sign}${formatMinutesHHMM(Math.abs(totalMinutes))}`;
}

/**
 * Litres per hour (L/hr) from integer ml & integer minutes.
 * Returns null if runningMinutes <= 0.
 */
export function calcLitresPerHour(dieselMl: number, runningMinutes: number): number | null {
  if (runningMinutes <= 0 || dieselMl < 0) return null;
  const lph = (dieselMl / 1000) / (runningMinutes / 60);
  return Math.round(lph * 100) / 100;
}

/**
 * Balance hours (in signed MINUTES to avoid floating errors):
 *   Allowed Minutes = (dieselL / normLPerHr) * 60
 *   Balance Minutes = Allowed Minutes - Actual Running Minutes
 * Positive = fuel credit remaining; Negative = over-consumed fuel vs norm!
 * Returns null if normMlPerHr is missing/0 (NEVER invent a norm!).
 */
export function calcBalanceMinutes(
  dieselMl: number,
  runningMinutes: number,
  normMlPerHr: number | undefined
): number | null {
  if (!normMlPerHr || normMlPerHr <= 0) return null;
  const allowedMinutes = (dieselMl / normMlPerHr) * 60;
  return Math.round(allowedMinutes - runningMinutes);
}

/**
 * Checks whether fuel consumption exceeds the machine's configured norm by > thresholdPct%.
 * Returns false if norm is not set.
 */
export function isHighFuelBurn(
  dieselMl: number,
  runningMinutes: number,
  normMlPerHr: number | undefined,
  thresholdPct = 15
): boolean {
  if (!normMlPerHr || normMlPerHr <= 0 || runningMinutes <= 0 || dieselMl <= 0) return false;
  const actualLph = (dieselMl / 1000) / (runningMinutes / 60);
  const normLph = normMlPerHr / 1000;
  return actualLph > normLph * (1 + thresholdPct / 100);
}

export function calcFuelAmountPaise(qtyMl: number, ratePaisePerL: number): number {
  if (qtyMl <= 0 || ratePaisePerL <= 0) return 0;
  return Math.round((qtyMl * ratePaisePerL) / 1000);
}

export function calcHireAmountPaise(
  basis: 'hour' | 'day' | 'month' | 'trip' | undefined,
  ratePaise: number | undefined,
  runningMinutes: number,
  trips?: number
): number {
  if (!basis || !ratePaise || ratePaise <= 0) return 0;
  if (basis === 'hour') {
    return Math.round((ratePaise * runningMinutes) / 60);
  }
  if (basis === 'trip') {
    return Math.round(ratePaise * Math.max(0, trips || 0));
  }
  if (basis === 'day') {
    return ratePaise;
  }
  return 0; // monthly billed once per month manually
}

export function calcFioriBags(trips: number | undefined, bagsPerTrip: number | undefined): number {
  return Math.max(0, Math.round(trips || 0)) * Math.max(0, Math.round(bagsPerTrip || 0));
}

export function readingsOverlap(
  aOpen: number | undefined,
  aClose: number | undefined,
  bOpen: number | undefined,
  bClose: number | undefined
): boolean {
  if (aOpen === undefined || aClose === undefined || bOpen === undefined || bClose === undefined) {
    return false;
  }
  if (aClose <= aOpen || bClose <= bOpen) return false;
  return aOpen < bClose && bOpen < aClose;
}
