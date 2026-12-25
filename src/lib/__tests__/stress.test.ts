import { describe, it, expect } from 'vitest';
import { toPaise, parseStrictRupeeInput, formatINR } from '../money';
import { parseExcelDate } from '../dates';

describe('Stress audit regression tests', () => {
  it('avoids IEEE-754 float rounding bugs and -0 in money helpers', () => {
    expect(toPaise('1.005')).toBe(101); // previously Math.round(1.005 * 100) === 100!
    expect(toPaise(1.005)).toBe(101);
    expect(Object.is(toPaise('-0'), 0)).toBe(true);
    expect(Object.is(toPaise('-0.001'), 0)).toBe(true);
    expect(toPaise('100/-')).toBe(10000);
    expect(parseStrictRupeeInput('.50')).toEqual({ valid: true, paise: 50 });
    expect(parseStrictRupeeInput('100.')).toEqual({ valid: true, paise: 10000 });
    expect(parseStrictRupeeInput('100/-')).toEqual({ valid: true, paise: 10000 });
    expect(formatINR(toPaise('123456.78'))).toBe('₹1,23,456.78');
  });

  it('handles fractional Excel datetime serials, timestamps & month-name dates', () => {
    // 45743 = 2025-03-27; 45743.85 = evening of 2025-03-27 (MUST NOT round to 2025-03-28!)
    expect(parseExcelDate(45743.85).iso).toBe('2025-03-27');
    expect(parseExcelDate('2025-05-10 14:30:00').iso).toBe('2025-05-10');
    expect(parseExcelDate('10-May-2025').iso).toBe('2025-05-10');
    expect(parseExcelDate('10 / 05 / 2025').iso).toBe('2025-05-10');
    expect(parseExcelDate('30/02/24').flagged).toBe(true);
  });
});
