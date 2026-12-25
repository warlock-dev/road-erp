import { describe, it, expect } from 'vitest';
import {
  calcRaNetPaise,
  calcRaPendingPaise,
  calcBoqValuePaise,
  calcPhysicalProgressPct,
  calcBilledPct,
  calcProjectMarginPaise,
} from '../billingUtils';

describe('Phase 5 & 6 billing, BOQ, progress & profitability math', () => {
  it('computes RA bill net & pending receivable after statutory deductions', () => {
    const net = calcRaNetPaise({
      grossPaise: 100000000, // ₹10,00,000
      retentionPaise: 5000000, // ₹50,000 (5%)
      tdsPaise: 2000000, // ₹20,000 (2%)
      gstTdsPaise: 2000000, // ₹20,000 (2%)
      cessPaise: 1000000, // ₹10,000 (1%)
      otherDedPaise: 0,
    });
    expect(net).toBe(90000000); // ₹9,00,000
    expect(calcRaPendingPaise(net, 60000000)).toBe(30000000); // ₹3,00,000 pending
  });

  it('computes BOQ value, physical progress %, billed % and margin cleanly', () => {
    expect(calcBoqValuePaise(250000, 50000)).toBe(12500000); // 250 * ₹500 = ₹1,25,000
    expect(calcPhysicalProgressPct(2500000, 5000)).toBe(50); // 2,500m / 5,000m
    expect(calcPhysicalProgressPct(2500000, undefined)).toBeNull();
    expect(calcBilledPct(50000000, 100000000)).toBe(50);
    expect(calcBilledPct(50000000, undefined)).toBeNull();
    expect(calcProjectMarginPaise(0, 500000)).toBeNull(); // no BOQ entered -> cost only
    expect(calcProjectMarginPaise(10000000, 7500000)).toBe(2500000); // ₹25,000 profit
  });
});
