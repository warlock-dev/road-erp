/**
 * Money helpers: ALL stored currency values are integer PAISE (1 INR = 100 paise).
 * Uses string-level decimal scaling to avoid IEEE-754 float bugs like Math.round(1.005 * 100) === 100.
 */

function normalizePaiseZero(n: number): number {
  return n === 0 ? 0 : n;
}

/**
 * Parses a decimal string like "123.45", "1.005", "-0.001", "100/-", ".50", "100."
 * into exact rounded integer paise (half away from zero).
 */
function decimalStringToPaise(raw: string): number | null {
  const cleaned = raw
    .replace(/[₹,\s]/g, '')
    .replace(/^Rs\.?/i, '')
    .replace(/^INR/i, '')
    .replace(/\/-$/, '')
    .trim();

  if (!cleaned || cleaned === '-' || cleaned === '+') return 0;

  // Handle standard decimal notation
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(cleaned);
  if (m && (m[2] || m[3])) {
    const sign = m[1] === '-' ? -1 : 1;
    const intPart = m[2] || '0';
    const fracPart = m[3] || '';
    const fracPadded = (fracPart + '000').slice(0, 3);
    const paiseTwo = Number(fracPadded.slice(0, 2));
    const thirdDigit = Number(fracPadded[2]);
    let absPaise = Number(intPart) * 100 + paiseTwo;
    if (thirdDigit >= 5) absPaise += 1;
    if (!Number.isSafeInteger(absPaise)) return null;
    return normalizePaiseZero(sign * absPaise);
  }

  // Fallback for scientific notation numbers
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  const paise = Math.round(n * 100);
  return Number.isSafeInteger(paise) ? normalizePaiseZero(paise) : null;
}

export function toPaise(input: string | number | null | undefined): number {
  if (input === null || input === undefined) return 0;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return 0;
    const res = decimalStringToPaise(input.toString());
    return res ?? 0;
  }
  return decimalStringToPaise(input.toString()) ?? 0;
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

  const safePaise = Number.isFinite(paise) ? normalizePaiseZero(Math.round(paise)) : 0;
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
  const cleaned = input
    .replace(/[₹,\s]/g, '')
    .replace(/\/-$/, '')
    .trim();
  if (!cleaned) return { valid: false, paise: 0 };
  if (!/^-?(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(cleaned)) {
    return { valid: false, paise: 0 };
  }
  const paise = decimalStringToPaise(cleaned);
  if (paise === null) return { valid: false, paise: 0 };
  return { valid: Number.isSafeInteger(paise), paise };
}
