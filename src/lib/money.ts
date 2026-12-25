/**
 * Money helpers: ALL stored currency values are integer PAISE (1 INR = 100 paise).
 * Never store floating-point rupees in Firestore.
 */

export function toPaise(input: string | number | null | undefined): number {
  if (input === null || input === undefined) return 0;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return 0;
    return Math.round(input * 100);
  }
  const cleaned = input
    .toString()
    .replace(/[₹,\s]/g, '')
    .replace(/^Rs\.?/i, '')
    .replace(/^INR/i, '')
    .trim();
  if (!cleaned || cleaned === '-') return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 100);
}

export function fromPaise(paise: number): number {
  return (paise || 0) / 100;
}

/**
 * Formats integer paise using Indian numbering system (e.g., ₹12,34,567.00).
 */
export function formatINR(
  paise: number,
  options?: { showDecimals?: boolean; symbol?: string; showPlus?: boolean }
): string {
  const showDecimals = options?.showDecimals ?? false;
  const symbol = options?.symbol ?? '₹';
  const showPlus = options?.showPlus ?? false;

  const safePaise = Number.isFinite(paise) ? Math.round(paise) : 0;
  const isNeg = safePaise < 0;
  const absPaise = Math.abs(safePaise);

  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;

  const intStr = formatIndianInteger(rupees);
  const decStr =
    showDecimals || remPaise !== 0
      ? `.${remPaise.toString().padStart(2, '0')}`
      : '';

  const sign = isNeg ? '-' : showPlus && safePaise > 0 ? '+' : '';
  return `${sign}${symbol}${intStr}${decStr}`;
}

/**
 * PDF-safe Indian formatted string (uses "Rs. " because jsPDF built-in Helvetica lacks ₹ glyph).
 */
export function formatINRPdf(paise: number, showDecimals = false): string {
  return formatINR(paise, { symbol: 'Rs. ', showDecimals });
}

export function formatIndianInteger(n: number): string {
  const s = Math.abs(Math.trunc(n)).toString();
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  const formattedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${formattedRest},${last3}`;
}

export function parseStrictRupeeInput(input: string): {
  valid: boolean;
  paise: number;
} {
  const cleaned = input.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return { valid: false, paise: 0 };
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    return { valid: false, paise: 0 };
  }
  const paise = Math.round(Number(cleaned) * 100);
  return { valid: Number.isSafeInteger(paise), paise };
}
