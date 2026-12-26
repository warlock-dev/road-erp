import { describe, it, expect } from 'vitest';
import {
  computeBitumenBenchmark,
  computeCementBenchmarkBySubcontractor,
  computeDieselBenchmarkByType,
  computeMachinePnL,
  computeMedian,
  computeSupplierReconciliation,
  computeTankDipGap,
  detectDieselOnZeroHours,
  detectMeterGaps,
  findDuplicateChallanSlips,
} from '../advancedAnalytics';

describe('advancedAnalytics (#11, #12, #13, #14)', () => {
  it('computes medians accurately', () => {
    expect(computeMedian([])).toBeNull();
    expect(computeMedian([10])).toBe(10);
    expect(computeMedian([10, 30, 20])).toBe(20);
    expect(computeMedian([10, 20, 30, 40])).toBe(25);
  });

  it('#11 benchmarks bitumen drums per 100m, cement bags/m (ft→m normalized), and diesel L/hr vs median', () => {
    const bit = computeBitumenBenchmark(
      [{ mixType: 'BM', bitumenUsedDrums: 12 }],
      [{ mixType: 'BM', lengthMm: 400000 }] // 400m
    );
    expect(bit[0].drumsPer100m).toBe(3);

    const cem = computeCementBenchmarkBySubcontractor(
      [
        { id: 's1', partyName: 'Ramesh', workType: 'pcc', projectId: 'p1', unit: 'm' },
        { id: 's2', partyName: 'Seraj', workType: 'pcc', projectId: 'p1', unit: 'm' },
        { id: 's3', partyName: 'Ali', workType: 'pcc', projectId: 'p1', unit: 'ft' },
      ],
      [
        { subcontractId: 's1', entryType: 'measurement', qtyScaled: 10000 }, // 10m
        { subcontractId: 's1', entryType: 'material_issue', materialName: 'Cement', materialQtyScaled: 50000 }, // 50 bags = 5/m
        { subcontractId: 's2', entryType: 'measurement', qtyScaled: 10000 }, // 10m
        { subcontractId: 's2', entryType: 'material_issue', materialName: 'Cement', materialQtyScaled: 80000 }, // 80 bags = 8/m (outlier!)
        { subcontractId: 's3', entryType: 'measurement', qtyScaled: 32808 }, // ~10m in ft
        { subcontractId: 's3', entryType: 'material_issue', materialName: 'Cement', materialQtyScaled: 50000 }, // ~5/m
      ]
    );
    expect(cem.find((x) => x.partyName === 'Seraj')?.isOutlier).toBe(true);
    expect(cem.find((x) => x.partyName === 'Ramesh')?.isOutlier).toBe(false);

    const diesel = computeDieselBenchmarkByType(
      [
        { id: 'a1', name: 'JCB 1', code: '0001', type: 'jcb' },
        { id: 'a2', name: 'JCB 2', code: '0002', type: 'jcb' },
        { id: 'a3', name: 'JCB 3', code: '0003', type: 'jcb' },
      ],
      [
        { assetId: 'a1', runningMinutes: 60, dieselMl: 5000 }, // 5 L/hr
        { assetId: 'a2', runningMinutes: 60, dieselMl: 5000 }, // 5 L/hr
        { assetId: 'a3', runningMinutes: 60, dieselMl: 8000 }, // 8 L/hr (> 6.0)
      ]
    );
    expect(diesel.find((x) => x.assetId === 'a3')?.isHighVsMedian).toBe(true);
    expect(diesel.find((x) => x.assetId === 'a1')?.isHighVsMedian).toBe(false);
  });

  it('#12 reconciles supplier bills vs payments and catches duplicate challans & weighbridge slips', () => {
    const recon = computeSupplierReconciliation(
      [
        { id: 'p1', name: 'Bishuchan Crusher', type: 'crusher' },
        { id: 'p2', name: 'Ghost Supplier', type: 'cement' },
      ],
      [{ partyId: 'p1', amountPaise: 500000 }],
      [],
      [
        { partyId: 'p1', direction: 'paid_or_adv', amountPaise: 600000, sourceType: 'cash_entry' },
        { partyId: 'p2', direction: 'paid_or_adv', amountPaise: 100000, sourceType: 'cash_entry' },
      ]
    );
    expect(recon.find((r) => r.partyId === 'p2')?.flag).toBe('paid_without_slip');
    expect(recon.find((r) => r.partyId === 'p1')?.flag).toBe('overpaid_vs_slips');

    const dups = findDuplicateChallanSlips(
      [
        { date: '2026-01-10', projectId: 'pr1', challanNo: 'ch-101', vehicleCode: '0963', grossKg: 25000 },
        { date: '2026-01-10', projectId: 'pr2', challanNo: 'CH-101 ', vehicleCode: '0963', grossKg: 25000 },
      ],
      []
    );
    expect(dups.some((d) => d.kind === 'challan')).toBe(true);
    expect(dups.some((d) => d.kind === 'weighbridge')).toBe(true);
  });

  it('#13 detects ANY meter gap (rollback OR +0.1 hr jump), diesel on 0 hrs, and tank dip gap', () => {
    const assets = [{ id: 'a1', name: 'JCB', code: '0963' }];
    const gaps = detectMeterGaps(assets, [
      { id: 'l1', assetId: 'a1', date: '2026-01-01', openReadingTenths: 1000, closeReadingTenths: 1050 },
      { id: 'l2', assetId: 'a1', date: '2026-01-02', openReadingTenths: 1051, closeReadingTenths: 1100 }, // +0.1 jump!
      { id: 'l3', assetId: 'a1', date: '2026-01-03', openReadingTenths: 1090, closeReadingTenths: 1120 }, // -1.0 rollback!
    ]);
    expect(gaps.length).toBe(2);
    expect(gaps.some((g) => g.kind === 'jump' && g.gapTenths === 1)).toBe(true);
    expect(gaps.some((g) => g.kind === 'rollback' && g.gapTenths === -10)).toBe(true);

    const zero = detectDieselOnZeroHours(assets, [
      { id: 'z1', date: '2026-01-04', assetId: 'a1', status: 'no_work', runningMinutes: 0, dieselMl: 20000 },
      { id: 'z2', date: '2026-01-05', assetId: 'a1', status: 'working', runningMinutes: 180, dieselMl: 15000 },
    ]);
    expect(zero.length).toBe(1);
    expect(zero[0].logId).toBe('z1');

    const dip = computeTankDipGap([{ qtyMl: 500000 }], [{ dieselMl: 100000 }], 385);
    expect(dip.bookStockL).toBe(400);
    expect(dip.gapL).toBe(-15);
  });

  it('#14 computes Machine P&L true ₹/hour operating cost', () => {
    const pnl = computeMachinePnL(
      [{ id: 'a1', name: 'JCB', code: '0963', type: 'jcb', ownership: 'hired' }],
      [{ assetId: 'a1', projectId: 'p1', runningMinutes: 120, dieselMl: 10000, hireAmountPaise: 200000 }],
      [{ projectId: 'p1', qtyMl: 100000, amountPaise: 950000 }], // ₹95/L
      [{ entryType: 'expense', costBucket: 'machine', amountPaise: 50000, particular: 'JCB 0963 oil filter' }]
    );
    // diesel = 10L * ₹95 = ₹950 (95000) + repair ₹500 (50000) + hire ₹2000 (200000) = ₹3450 / 2 hrs = ₹1725/hr
    expect(pnl[0].dieselCostPaise).toBe(95000);
    expect(pnl[0].repairCashPaise).toBe(50000);
    expect(pnl[0].hireCostPaise).toBe(200000);
    expect(pnl[0].totalCostPaise).toBe(345000);
    expect(pnl[0].costPerHourPaise).toBe(172500);
  });

  it('regression: catches same-day meter rollback, scopes dup challans per supplier, respects opening balance, and uses word-boundary code', () => {
    // 1) Same-day rollback (morning 100->110, afternoon 90->100) MUST NOT be hidden by openReading sorting!
    const sameDayGaps = detectMeterGaps(
      [{ id: 'a1', name: 'JCB', code: '0963' }],
      [
        { id: 'm1', assetId: 'a1', date: '2026-02-01', openReadingTenths: 1000, closeReadingTenths: 1100, clientCreatedAt: '2026-02-01T08:00:00Z' },
        { id: 'm2', assetId: 'a1', date: '2026-02-01', openReadingTenths: 900, closeReadingTenths: 1000, clientCreatedAt: '2026-02-01T16:00:00Z' },
      ]
    );
    expect(sameDayGaps.length).toBe(1);
    expect(sameDayGaps[0].kind).toBe('rollback');
    expect(sameDayGaps[0].gapTenths).toBe(-200);

    // 2) Two DIFFERENT crushers reusing challan "101" must NOT falsely flag duplicate!
    const crossSup = findDuplicateChallanSlips(
      [
        { date: '2026-02-01', projectId: 'p1', partyId: 'supA', challanOrRstNo: '101' },
        { date: '2026-02-01', projectId: 'p1', partyId: 'supB', challanOrRstNo: '101' },
      ],
      []
    );
    expect(crossSup.filter((f) => f.kind === 'challan').length).toBe(0);

    // 3) Paying an opening balance supplier with 0 new slips must NOT falsely flag 'paid_without_slip'!
    const recon = computeSupplierReconciliation(
      [{ id: 's1', name: 'Old Crusher', type: 'crusher', openingBalancePaise: 500000 }],
      [],
      [],
      [{ partyId: 's1', direction: 'paid_or_adv', amountPaise: 300000, sourceType: 'cash_entry' }]
    );
    expect(recon[0].flag).toBe('ok');

    // 4) Generic name "JCB" repair cash must NOT double-count onto JCB #2 (code 1184)!
    const pnl = computeMachinePnL(
      [
        { id: 'a1', name: 'JCB', code: '0963', type: 'jcb', ownership: 'own' },
        { id: 'a2', name: 'JCB', code: '1184', type: 'jcb', ownership: 'own' },
      ],
      [
        { assetId: 'a1', projectId: 'p1', runningMinutes: 60, dieselMl: 5000 },
        { assetId: 'a2', projectId: 'p1', runningMinutes: 60, dieselMl: 5000 },
      ],
      [],
      [{ entryType: 'expense', costBucket: 'machine', amountPaise: 40000, particular: 'JCB 0963 hose repair' }]
    );
    expect(pnl.find((x) => x.assetId === 'a1')?.repairCashPaise).toBe(40000);
    expect(pnl.find((x) => x.assetId === 'a2')?.repairCashPaise).toBe(0);
  });
});
