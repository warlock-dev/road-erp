import { describe, it, expect } from 'vitest';
import {
  calcWeighbridgeNet,
  calcWeightAmountPaise,
  calcBitumenCloseDrums,
  calcDrumVariance,
  calcBitumenCoverDays,
  calcMaterialStockScaled,
  lengthToMm,
  mmToMetres,
  calcCementFioriGap,
} from '../plantUtils';

describe('Phase 4 procurement & weighbridge math', () => {
  it('computes net weight strictly and catches Bishuchan Crusher style typos', () => {
    // Normal slip
    expect(calcWeighbridgeNet(39940, 13560)).toEqual({
      computedNetKg: 26380,
      diffKg: 0,
      mismatch: false,
    });
    // Row 34 defect: net typed 20,380 instead of 26,380 (-6,000 kg!)
    const bad = calcWeighbridgeNet(39940, 13560, 20380);
    expect(bad.computedNetKg).toBe(26380);
    expect(bad.diffKg).toBe(-6000);
    expect(bad.mismatch).toBe(true);
  });

  it('computes crusher amount in integer paise from kg & rate/MT', () => {
    // 26,380 kg @ ₹710/MT (71000 paise) = ₹18,729.80 (1872980 paise)
    expect(calcWeightAmountPaise(26380, 71000)).toBe(1872980);
  });
});

describe('Phase 4 inventory, bitumen & dispatch math', () => {
  it('calculates stock strictly from movements (in / out / adjust)', () => {
    const stock = calcMaterialStockScaled([
      { direction: 'in', qtyScaled: 100000 }, // 100 bags
      { direction: 'out', qtyScaled: 40000 }, // 40 bags
      { direction: 'adjust', qtyScaled: -5000 }, // -5 bags physical shortage
      { direction: 'out', qtyScaled: 999000, deleted: true }, // deleted ignored
    ]);
    expect(stock).toBe(55000);
  });

  it('computes bitumen closing drums, variance & days of cover from actual history', () => {
    expect(calcBitumenCloseDrums(50, 20, 14)).toBe(56);
    expect(calcDrumVariance(56, 54)).toBe(2); // 2 drums short
    expect(calcDrumVariance(56, undefined)).toBeNull();
    // Avg usage 14 drums/day -> 56 / 14 = 4.0 days cover
    expect(calcBitumenCoverDays(56, [12, 16, 14, 0])).toBe(4);
    expect(calcBitumenCoverDays(56, [])).toBeNull();
  });

  it('converts laid lengths and checks cement vs Fiori gap', () => {
    expect(mmToMetres(lengthToMm(100, 'm'))).toBe(100);
    expect(mmToMetres(lengthToMm(100, 'ft'))).toBeCloseTo(30.48, 2);
    expect(calcCementFioriGap(95, 90)).toBe(5);
  });
});
