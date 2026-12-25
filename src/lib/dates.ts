/**
 * Date utilities:
 * - Stored format: ISO "YYYY-MM-DD"
 * - Displayed format: "DD-MM-YYYY"
 * - Indian Financial Year: April (04) – March (03), e.g., "2024-25"
 * - Never silently "fix" impossible or suspect dates — flag them!
 */

const ISO_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function todayISO(): string {
  const now = new Date();
  return toISODate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function toISODate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function isValidISODate(iso: string): boolean {
  const m = ISO_REGEX.exec(iso);
  if (!m) return false;
  return isValidCalendarDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function formatDDMMYYYY(iso: string | undefined | null): string {
  if (!iso) return '—';
  const m = ISO_REGEX.exec(iso);
  if (!m) return iso;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function getFY(iso: string, fyStartMonth = 4): string {
  const m = ISO_REGEX.exec(iso);
  if (!m) return '';
  const year = Number(m[1]);
  const month = Number(m[2]);
  const startYear = month >= fyStartMonth ? year : year - 1;
  const endYY = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYY}`;
}

export function daysBetween(olderISO: string, newerISO: string): number {
  const a = ISO_REGEX.exec(olderISO);
  const b = ISO_REGEX.exec(newerISO);
  if (!a || !b) return 0;
  const t1 = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  const t2 = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  return Math.round((t2 - t1) / 86400000);
}

export function isDateLocked(dateISO: string, lockedUntilDate: string | undefined): boolean {
  if (!lockedUntilDate) return false;
  return dateISO <= lockedUntilDate;
}

export interface ParsedExcelDate {
  iso: string | null;
  raw: string;
  flagged: boolean;
  flagReason?: string;
}

/**
 * Parses Excel cell date values (serial numbers, JS Dates, DD/MM/YYYY, DD-MM-YY, YYYY-MM-DD).
 * Flags impossible dates (e.g., 30/02/24), extreme years (e.g., 2014, 2055, 2224),
 * and ambiguous DD/MM vs MM/DD strings instead of silently rewriting them.
 */
export function parseExcelDate(
  value: unknown,
  opts?: { minYear?: number; maxYear?: number }
): ParsedExcelDate {
  const currentYear = new Date().getFullYear();
  const minYear = opts?.minYear ?? 2020;
  const maxYear = opts?.maxYear ?? currentYear + 1;

  if (value === null || value === undefined || value === '') {
    return { iso: null, raw: '', flagged: true, flagReason: 'Missing date' };
  }

  // Excel serial number (1900 date system, offset 25569 from Unix epoch).
  // Use Math.floor(value) so fractional evening timestamps (e.g. 45780.75) stay on the SAME calendar day!
  if (typeof value === 'number' && Number.isFinite(value)) {
    const wholeSerial = Math.floor(value);
    if (wholeSerial < 20000 || wholeSerial > 100000) {
      return {
        iso: null,
        raw: String(value),
        flagged: true,
        flagReason: `Unusual Excel date serial: ${value}`,
      };
    }
    const utcMs = (wholeSerial - 25569) * 86400000;
    const dt = new Date(utcMs);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const iso = toISODate(y, m, d);
    if (y < minYear || y > maxYear) {
      return {
        iso,
        raw: formatDDMMYYYY(iso),
        flagged: true,
        flagReason: `Suspect year ${y} (expected ${minYear}–${maxYear})`,
      };
    }
    return { iso, raw: formatDDMMYYYY(iso), flagged: false };
  }

  // JS Date object
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = value.getMonth() + 1;
    const d = value.getDate();
    const iso = toISODate(y, m, d);
    if (y < minYear || y > maxYear) {
      return {
        iso,
        raw: formatDDMMYYYY(iso),
        flagged: true,
        flagReason: `Suspect year ${y} (expected ${minYear}–${maxYear})`,
      };
    }
    return { iso, raw: formatDDMMYYYY(iso), flagged: false };
  }

  const raw = String(value).trim();
  if (!raw) {
    return { iso: null, raw: '', flagged: true, flagReason: 'Empty date' };
  }

  // Strip trailing time part (e.g., "2025-05-10 14:30:00" or "10/05/2025 09:15")
  const datePart = raw.replace(/\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?$/i, '').replace(/\s*([-/.\s])\s*/g, '$1').trim();

  // Month-name format like "10-May-2025" or "10/Mar/25"
  const MONTHS: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  };
  const mNameMatch = /^(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/. ](\d{2,4})$/.exec(raw.replace(/\s+\d{1,2}:\d{2}.*$/, ''));
  if (mNameMatch) {
    const d = Number(mNameMatch[1]);
    const m = MONTHS[mNameMatch[2].toLowerCase()];
    let y = Number(mNameMatch[3]);
    if (y < 100) y += 2000;
    if (m && isValidCalendarDate(y, m, d)) {
      const iso = toISODate(y, m, d);
      if (y < minYear || y > maxYear) {
        return { iso, raw, flagged: true, flagReason: `Suspect year ${y} (expected ${minYear}–${maxYear})` };
      }
      return { iso, raw, flagged: false };
    }
  }

  // YYYY-MM-DD
  const isoMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(datePart);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return { iso: null, raw, flagged: true, flagReason: `Impossible date: ${raw}` };
    }
    const iso = toISODate(y, m, d);
    if (y < minYear || y > maxYear) {
      return {
        iso,
        raw,
        flagged: true,
        flagReason: `Suspect year ${y} (expected ${minYear}–${maxYear})`,
      };
    }
    return { iso, raw, flagged: false };
  }

  // DD/MM/YYYY or DD-MM-YY or DD.MM.YYYY (Indian convention first)
  const dmyMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(datePart);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    let y = Number(dmyMatch[3]);
    if (y < 100) y += 2000;

    if (!isValidCalendarDate(y, second, first)) {
      // Check if it looks like MM/DD/YYYY
      if (isValidCalendarDate(y, first, second)) {
        const iso = toISODate(y, first, second);
        return {
          iso,
          raw,
          flagged: true,
          flagReason: `Possible DD/MM swap (${raw}) — interpreted as ${formatDDMMYYYY(iso)}`,
        };
      }
      return { iso: null, raw, flagged: true, flagReason: `Impossible date: ${raw}` };
    }

    const iso = toISODate(y, second, first);
    if (y < minYear || y > maxYear) {
      return {
        iso,
        raw,
        flagged: true,
        flagReason: `Suspect year ${y} (expected ${minYear}–${maxYear})`,
      };
    }
    return { iso, raw, flagged: false };
  }

  return {
    iso: null,
    raw,
    flagged: true,
    flagReason: `Unrecognized date format: ${raw}`,
  };
}
