import { describe, it, expect } from 'vitest';
import {
  toQtyScaled,
  fromQtyScaled,
  formatQty,
  qtyScaledToMetres,
  calcSubcontractAmountPaise,
  getEffectiveRatePaise,
  calcMaterialPerLength,
  chainagesOverlap,
  attendanceCodeToUnits,
  parseAttendanceCell,
  calcDailyWagePaise,
  computeWeeklyPayable,
} from '../subcontractUtils';

describe('Phase 2 subcontractor math', () => {
  it('scales quantities accurately to thousandths', () => {
    expect(toQtyScaled('100.5')).toBe(100500);
    expect(fromQtyScaled(100500)).toBe(100.5);
    expect(formatQty(100500, 'ft')).toBe('100.5 ft');
    expect(formatQty(50000, 'm')).toBe('50 m');
  });

  it('calculates piece-rate earned amounts in integer paise', () => {
    // 100 ft @ ₹300/ft = ₹30,000 (3000000 paise)
    expect(calcSubcontractAmountPaise(100000, 30000)).toBe(3000000);
    // 12.5 ft @ ₹360/ft = ₹4,500 (450000 paise)
    expect(calcSubcontractAmountPaise(12500, 36000)).toBe(450000);
  });

  it('keeps old rate for old measured work after rate revisions', () => {
    const history = [
      { ratePaise: 30000, effectiveFrom: '2025-01-01', reason: 'Initial' },
      { ratePaise: 36000, effectiveFrom: '2025-04-01', reason: 'Revised' },
    ];
    expect(getEffectiveRatePaise(history, 30000, '2025-03-15')).toBe(30000);
    expect(getEffectiveRatePaise(history, 30000, '2025-04-01')).toBe(36000);
    expect(getEffectiveRatePaise(history, 30000, '2025-06-01')).toBe(36000);
  });

  it('computes material used per unit and per metre', () => {
    // 20 bags across 100 ft (30.48 m)
    const res = calcMaterialPerLength(20000, 100000, 'ft');
    expect(res.perUnit).toBe(0.2);
    expect(res.perMetre).toBeCloseTo(0.656, 2);
    expect(qtyScaledToMetres(1000, 'km')).toBe(1000);
  });

  it('detects overlapping chainages to prevent double measurement', () => {
    expect(chainagesOverlap(100, 200, 150, 250)).toBe(true);
    expect(chainagesOverlap(100, 200, 200, 300)).toBe(false);
    expect(chainagesOverlap(0, 50, 100, 150)).toBe(false);
  });
});

describe('Phase 2 attendance & weekly payment run math', () => {
  it('parses attendance cells (P=2, H=1, A=0) and calculates daily wages', () => {
    expect(parseAttendanceCell('P')).toBe('P');
    expect(parseAttendanceCell('0.5')).toBe('H');
    expect(parseAttendanceCell('Half')).toBe('H');
    expect(parseAttendanceCell('a')).toBe('A');
    expect(parseAttendanceCell('')).toBeNull();

    expect(attendanceCodeToUnits('P')).toBe(2);
    expect(attendanceCodeToUnits('H')).toBe(1);
    expect(attendanceCodeToUnits('A')).toBe(0);

    // ₹500/day (50000 paise)
    expect(calcDailyWagePaise(2, 50000)).toBe(50000);
    expect(calcDailyWagePaise(1, 50000)).toBe(25000);
    expect(calcDailyWagePaise(0, 50000)).toBe(0);
  });

  it('computes weekly payable strictly without double-counting opening', () => {
    const res = computeWeeklyPayable(
      100000, // fallback opening ₹1,000 (should be ignored because opening doc exists)
      [
        { date: '2025-03-01', direction: 'earned_or_billed', amountPaise: 200000, sourceType: 'opening' },
        { date: '2025-03-10', direction: 'earned_or_billed', amountPaise: 50000, sourceType: 'attendance' },
        { date: '2025-03-12', direction: 'paid_or_adv', amountPaise: 100000, sourceType: 'cash_entry' },
        { date: '2025-03-17', direction: 'earned_or_billed', amountPaise: 150000, sourceType: 'subcontract' },
        { date: '2025-03-19', direction: 'paid_or_adv', amountPaise: 80000, sourceType: 'cash_entry' },
      ],
      '2025-03-16',
      '2025-03-22'
    );
    expect(res.oldDuePaise).toBe(150000); // 2000 + 500 - 1000
    expect(res.weekEarnedPaise).toBe(150000);
    expect(res.weekAdvPaise).toBe(80000);
    expect(res.payablePaise).toBe(220000); // 1500 + 1500 - 800
  });

  it('shows negative payable clearly when paid ahead of work', () => {
    const res = computeWeeklyPayable(
      0,
      [
        { date: '2025-03-10', direction: 'earned_or_billed', amountPaise: 1600000, sourceType: 'subcontract' },
        { date: '2025-03-18', direction: 'paid_or_adv', amountPaise: 3700000, sourceType: 'cash_entry' },
      ],
      '2025-03-16',
      '2025-03-22'
    );
    expect(res.payablePaise).toBe(-2100000); // -₹21,000 paid ahead!
  });
});
