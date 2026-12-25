import { describe, it, expect } from 'vitest';
import { toPaise, fromPaise, formatINR, formatINRPdf, parseStrictRupeeInput } from '../money';
import { formatDDMMYYYY, getFY, isDateLocked, parseExcelDate, daysBetween } from '../dates';
import { makeImportDocId } from '../ids';
import {
  isSubtotalOrSummaryRow,
  isDittoMark,
  normalizeVehicleCode,
  computeReconciliation,
  findAliasMatch,
} from '../excel';
import type { AliasEntry } from '../schema';

describe('money helpers (integer paise)', () => {
  it('converts strings and numbers to exact integer paise', () => {
    expect(toPaise('₹1,23,456.78')).toBe(12345678);
    expect(toPaise('Rs. 500')).toBe(50000);
    expect(toPaise(19.99)).toBe(1999);
    expect(toPaise('-21,000.50')).toBe(-2100050);
    expect(fromPaise(125050)).toBe(1250.5);
  });

  it('formats Indian numbering system correctly', () => {
    expect(formatINR(123456700)).toBe('₹12,34,567');
    expect(formatINR(123456750)).toBe('₹12,34,567.50');
    expect(formatINR(-2100000)).toBe('-₹21,000');
    expect(formatINR(50000, { showDecimals: true })).toBe('₹500.00');
    expect(formatINRPdf(10000000)).toBe('Rs. 1,00,000');
  });

  it('strictly validates rupee input', () => {
    expect(parseStrictRupeeInput('1,250.50')).toEqual({ valid: true, paise: 125050 });
    expect(parseStrictRupeeInput('abc').valid).toBe(false);
    expect(parseStrictRupeeInput('10.123').valid).toBe(false);
  });
});

describe('date & FY helpers', () => {
  it('calculates Indian April-March FY correctly', () => {
    expect(getFY('2025-03-31')).toBe('2024-25');
    expect(getFY('2025-04-01')).toBe('2025-26');
    expect(getFY('2024-12-15')).toBe('2024-25');
  });

  it('formats DD-MM-YYYY and checks period lock', () => {
    expect(formatDDMMYYYY('2025-03-27')).toBe('27-03-2025');
    expect(isDateLocked('2025-03-31', '2025-03-31')).toBe(true);
    expect(isDateLocked('2025-04-01', '2025-03-31')).toBe(false);
    expect(isDateLocked('2025-01-01', '')).toBe(false);
    expect(daysBetween('2025-03-20', '2025-03-25')).toBe(5);
  });

  it('flags impossible and suspect Excel dates instead of silently fixing them', () => {
    expect(parseExcelDate('30/02/24').flagged).toBe(true);
    expect(parseExcelDate('30/02/24').iso).toBeNull();

    const yr2224 = parseExcelDate('11/12/2224');
    expect(yr2224.flagged).toBe(true);
    expect(yr2224.flagReason).toContain('2224');

    const yr2055 = parseExcelDate('3/6/2055');
    expect(yr2055.flagged).toBe(true);

    const yr2014 = parseExcelDate('15/08/2014');
    expect(yr2014.flagged).toBe(true);

    const valid = parseExcelDate('27/03/2025');
    expect(valid.flagged).toBe(false);
    expect(valid.iso).toBe('2025-03-27');

    // Excel serial for 2025-03-27
    const serial = parseExcelDate(45743);
    expect(serial.flagged).toBe(false);
    expect(serial.iso).toBe('2025-03-27');
  });
});

describe('excel import, alias & idempotency helpers', () => {
  it('generates repeatable deterministic doc IDs', () => {
    const a = makeImportDocId('cashbook', 'Amrapara11_(2).xlsx', 'Cash Book', 42, '2025-03-27|500000');
    const b = makeImportDocId('cashbook', 'amrapara11_(2).xlsx', 'cash book', 42, '2025-03-27|500000');
    const c = makeImportDocId('cashbook', 'Amrapara11_(2).xlsx', 'Cash Book', 43, '2025-03-27|500000');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('detects subtotal and week-range rows', () => {
    expect(isSubtotalOrSummaryRow(['Total', '', 15000]).isSubtotal).toBe(true);
    expect(isSubtotalOrSummaryRow(['25/01 to 30/01', 'Week exp', 4200]).isSubtotal).toBe(true);
    expect(isSubtotalOrSummaryRow(['27/03/2025', 'Diesel Kamruddin', 5000]).isSubtotal).toBe(false);
  });

  it('detects ditto marks and normalizes vehicle codes like O963 -> 0963', () => {
    expect(isDittoMark('"')).toBe(true);
    expect(isDittoMark('-do-')).toBe(true);
    expect(isDittoMark('Diesel')).toBe(false);
    expect(normalizeVehicleCode('O963')).toBe('0963');
    expect(normalizeVehicleCode('JH04S8391')).toBe('8391');
  });

  it('matches only confirmed aliases', () => {
    const aliases: AliasEntry[] = [
      {
        id: '1',
        category: 'party',
        rawText: 'siraj',
        canonicalName: 'Seraj Mistry',
        confirmed: true,
        deleted: false,
        clientCreatedAt: '',
      },
      {
        id: '2',
        category: 'party',
        rawText: 'binus',
        canonicalName: 'Binsu Tudu',
        confirmed: false,
        deleted: false,
        clientCreatedAt: '',
      },
    ];
    expect(findAliasMatch('Siraj', aliases, 'party')?.canonicalName).toBe('Seraj Mistry');
    expect(findAliasMatch('binus', aliases, 'party')).toBeUndefined();
  });

  it('computes exact import reconciliation diff', () => {
    expect(computeReconciliation(100000, 100000)).toEqual({
      sourceTotalPaise: 100000,
      importedTotalPaise: 100000,
      diffPaise: 0,
      matched: true,
    });
    expect(computeReconciliation(100000, 99500).diffPaise).toBe(-500);
  });
});
