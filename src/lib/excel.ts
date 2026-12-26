import type { AliasCategory, AliasEntry } from './schema';
import { formatDDMMYYYY, todayISO } from './dates';

/**
 * Lazy-load SheetJS & jsPDF only when the user actually exports/imports.
 * Kept out of the initial PWA precache; Workbox caches them CacheFirst after first use
 * so offline export keeps working!
 */
async function loadXlsx() {
  return await import('xlsx');
}

async function loadPdf() {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  return { jsPDF, autoTable };
}

export interface ExcelSheetData {
  name: string;
  rows: Record<string, unknown>[];
}

/**
 * Exports one or more sheets to a downloadable .xlsx file (100% browser-side, zero Firebase cost).
 */
export async function exportToExcel(filename: string, sheets: ExcelSheetData[]): Promise<void> {
  const XLSX = await loadXlsx();
  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const safeName = sheet.name.replace(/[\\/?*[\]]/g, '_').slice(0, 31) || 'Sheet';
    const ws = XLSX.utils.json_to_sheet(sheet.rows.length > 0 ? sheet.rows : [{ Info: 'No data' }]);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }
  const outName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, outName);
}

/**
 * Exports a tabular report to a printable PDF (100% browser-side).
 * Use "Rs. " (formatINRPdf) inside rows so built-in fonts always render cleanly.
 */
export async function exportToPDF(opts: {
  title: string;
  subtitle?: string;
  columns: string[];
  rows: (string | number)[][];
  footerRow?: (string | number)[];
  filename: string;
  orientation?: 'portrait' | 'landscape';
}): Promise<void> {
  const { jsPDF, autoTable } = await loadPdf();
  const doc = new jsPDF({
    orientation: opts.orientation ?? (opts.columns.length > 6 ? 'landscape' : 'portrait'),
    unit: 'pt',
    format: 'a4',
  });

  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(opts.title, 36, 40);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100);
  const sub = opts.subtitle ? `${opts.subtitle}  |  Generated: ${formatDDMMYYYY(todayISO())}` : `Generated: ${formatDDMMYYYY(todayISO())}`;
  doc.text(sub, 36, 56);
  doc.setTextColor(0);

  autoTable(doc, {
    startY: 70,
    head: [opts.columns],
    body: opts.rows,
    foot: opts.footerRow ? [opts.footerRow] : undefined,
    styles: {
      fontSize: 8,
      cellPadding: 4,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: 255,
      fontStyle: 'bold',
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
    },
    margin: { left: 32, right: 32 },
  });

  const outName = opts.filename.endsWith('.pdf') ? opts.filename : `${opts.filename}.pdf`;
  doc.save(outName);
}

/**
 * Downloads a JSON file to the user's device.
 */
export function downloadJson(filename: string, data: unknown): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.json') ? filename : `${filename}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface ParsedWorkbookSheet {
  name: string;
  rowCount: number;
  rawRows: unknown[][]; // 0-indexed rows; Excel row number = index + 1
}

export interface ParsedWorkbook {
  fileName: string;
  sheets: ParsedWorkbookSheet[];
}

/**
 * Parses an uploaded .xlsx, .xls, or .csv file into raw cell grids, preserving Excel row indices.
 */
export async function parseWorkbookFile(file: File): Promise<ParsedWorkbook> {
  const XLSX = await loadXlsx();
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: true });
  const sheets: ParsedWorkbookSheet[] = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: true,
    });
    return {
      name,
      rowCount: rawRows.length,
      rawRows,
    };
  });
  return { fileName: file.name, sheets };
}

/**
 * Detects subtotal, summary, or date-range rows that should NOT be imported as transactions
 * (e.g., "Total", "Grand Total", "Sub Total", "25/01 to 30/01", "Carry Forward").
 */
export function isSubtotalOrSummaryRow(cells: unknown[]): { isSubtotal: boolean; reason?: string } {
  const joined = cells
    .map((c) => String(c ?? '').trim())
    .filter(Boolean)
    .join(' ');
  if (!joined) return { isSubtotal: true, reason: 'Blank row' };

  const lower = joined.toLowerCase();
  if (/\b(grand\s*total|sub\s*total|subtotal|total\s*amount|total\s*exp|closing\s*balance|opening\s*balance|c\/f|b\/f|balance\s*c\/d|balance\s*b\/d)\b/i.test(lower)) {
    return { isSubtotal: true, reason: 'Summary / total row' };
  }
  if (/^\s*total\b/i.test(lower)) {
    return { isSubtotal: true, reason: 'Starts with Total' };
  }
  // Week range rows like "25/01 to 30/01" or "12/04/25 to 18/04/25"
  if (/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\s*(to|-)\s*\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/i.test(lower)) {
    return { isSubtotal: true, reason: 'Date range / weekly subtotal row' };
  }
  return { isSubtotal: false };
}

export function isDittoMark(val: unknown): boolean {
  const s = String(val ?? '').trim();
  return s === '"' || s === '""' || s === "''" || s === '〃' || s === '-do-' || s.toLowerCase() === 'do';
}

export function normalizeAliasKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function findAliasMatch(
  rawText: string,
  aliases: AliasEntry[],
  category?: AliasCategory
): AliasEntry | undefined {
  const key = normalizeAliasKey(rawText);
  if (!key) return undefined;
  return aliases.find(
    (a) =>
      !a.deleted &&
      a.confirmed &&
      (!category || a.category === category) &&
      normalizeAliasKey(a.rawText) === key
  );
}

/**
 * Normalize vehicle last-4 digits (fixes O963 -> 0963 letter-O typo).
 */
export function normalizeVehicleCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const last4 = cleaned.slice(-4).replace(/O/g, '0');
  if (/^\d{1,4}$/.test(last4)) return last4.padStart(4, '0');
  return last4;
}

export function computeReconciliation(
  sourceTotalPaise: number,
  importedTotalPaise: number
): { sourceTotalPaise: number; importedTotalPaise: number; diffPaise: number; matched: boolean } {
  const diffPaise = importedTotalPaise - sourceTotalPaise;
  return {
    sourceTotalPaise,
    importedTotalPaise,
    diffPaise,
    matched: diffPaise === 0,
  };
}
