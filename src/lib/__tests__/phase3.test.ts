import { describe, it, expect } from 'vitest';
import {
  toMl,
  fromMl,
  formatLitres,
  toReadingTenths,
  meterTenthsToMinutes,
  formatMinutesHHMM,
  formatSignedMinutesHHMM,
  calcLitresPerHour,
  calcBalanceMinutes,
  isHighFuelBurn,
  calcFuelAmountPaise,
  calcHireAmountPaise,
  calcFioriBags,
  readingsOverlap,
} from '../fleetUtils';

describe('Phase 3 fleet & diesel math (no HH.MM bug!)', () => {
  it('converts fuel volumes to integer millilitres', () => {
    expect(toMl('45.5')).toBe(45500);
    expect(fromMl(45500)).toBe(45.5);
    expect(formatLitres(45500)).toBe('45.5 L');
    expect(formatLitres(50000)).toBe('50 L');
  });

  it('converts meter tenths to exact HH:MM minutes (fixes WbA/WbB/WbC bug)', () => {
    const open = toReadingTenths('865.1')!;
    const close = toReadingTenths('869.0')!;
    expect(open).toBe(8651);
    expect(close).toBe(8690);
    // 3.9 hours = 234 minutes = 3:54 (NOT 3.54 subtracted from 3.9!)
    expect(meterTenthsToMinutes(open, close)).toBe(234);
    expect(formatMinutesHHMM(234)).toBe('3:54');
    // 6.8 hours = 408 minutes = 6:48
    expect(meterTenthsToMinutes(1000, 1068)).toBe(408);
    expect(formatMinutesHHMM(408)).toBe('6:48');
  });

  it('computes L/hr and balance hours strictly when norm is configured', () => {
    // 22.5 L in 5 hr (300 min) = 4.50 L/hr
    expect(calcLitresPerHour(22500, 300)).toBe(4.5);
    // Norm not set -> null (never invented!)
    expect(calcBalanceMinutes(22500, 300, undefined)).toBeNull();
    expect(isHighFuelBurn(50000, 300, undefined)).toBe(false);

    // With norm = 4.5 L/hr (4500 ml/hr): 27 L allows 6 hr (360 min); ran 5 hr (300 min) -> +1:00 balance
    const bal = calcBalanceMinutes(27000, 300, 4500);
    expect(bal).toBe(60);
    expect(formatSignedMinutesHHMM(bal!)).toBe('+1:00');

    // Ran 7 hr (420 min) on 27 L -> -1:00 over-burn
    expect(formatSignedMinutesHHMM(calcBalanceMinutes(27000, 420, 4500)!)).toBe('-1:00');

    // High fuel burn alert (>15% over 4.5 L/hr = >5.175 L/hr)
    expect(isHighFuelBurn(30000, 300, 4500, 15)).toBe(true); // 6.0 L/hr
    expect(isHighFuelBurn(24000, 300, 4500, 15)).toBe(false); // 4.8 L/hr
  });

  it('calculates fuel cost, hire charges, and Fiori cement bags', () => {
    // 100 L @ ₹98.50/L = ₹9,850 (985000 paise)
    expect(calcFuelAmountPaise(100000, 9850)).toBe(985000);
    // 3.5 hr (210 min) @ ₹820/hr = ₹2,870 (287000 paise)
    expect(calcHireAmountPaise('hour', 82000, 210)).toBe(287000);
    // 4 trips @ ₹250/trip = ₹1,000
    expect(calcHireAmountPaise('trip', 25000, 0, 4)).toBe(100000);
    // Fiori: 5 trips x 18 bags/trip = 90 bags
    expect(calcFioriBags(5, 18)).toBe(90);
  });

  it('detects overlapping machine meter readings (catches JCB/Chotu JCB dupes)', () => {
    expect(readingsOverlap(8651, 8690, 8651, 8690)).toBe(true);
    expect(readingsOverlap(8651, 8690, 8690, 8720)).toBe(false);
  });
});
