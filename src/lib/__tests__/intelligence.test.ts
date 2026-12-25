import { describe, it, expect } from 'vitest';
import {
  findCrossProjectDuplicatePayment,
  buildWhatsAppShareUrl,
  formatPaymentSlipWhatsApp,
  computeRaAgingAndRetention,
  compute30DayCashFlow,
  findIdleHiredMachines,
  findStuckTransfers,
} from '../intelligenceUtils';

describe('Tier 1 & Tier 3 intelligence helpers', () => {
  it('catches cross-project duplicate payments within ±2 days (Kamruddin JCB ₹60k case)', () => {
    const entries = [
      {
        id: 'e1',
        date: '2025-03-27',
        partyId: 'kamruddin',
        projectId: 'wb_a',
        amountPaise: 6000000,
        entryType: 'payment',
        particular: 'JCB payment',
      },
    ];
    // Same party + ₹60,000 on different project 1 day later -> FLAGGED!
    const hit = findCrossProjectDuplicatePayment(entries, {
      date: '2025-03-28',
      partyId: 'kamruddin',
      amountPaise: 6000000,
    });
    expect(hit?.id).toBe('e1');
    // 5 days later -> not flagged
    expect(
      findCrossProjectDuplicatePayment(entries, {
        date: '2025-04-02',
        partyId: 'kamruddin',
        amountPaise: 6000000,
      })
    ).toBeUndefined();
    // Self excluded on edit
    expect(
      findCrossProjectDuplicatePayment(entries, {
        date: '2025-03-27',
        partyId: 'kamruddin',
        amountPaise: 6000000,
        excludeId: 'e1',
      })
    ).toBeUndefined();
  });

  it('builds safe wa.me share URLs and Hindi+EN payment slips', () => {
    const url = buildWhatsAppShareUrl('Hello ₹1,000', '9876543210');
    expect(url).toContain('https://wa.me/919876543210?text=');
    const slip = formatPaymentSlipWhatsApp({
      companyName: 'ABC Roads',
      weekLabel: '01-03 to 07-03',
      partyName: 'Seraj Mistry',
      oldDuePaise: 1000000,
      weekEarnedPaise: 500000,
      weekAdvPaise: 300000,
      payablePaise: 1200000,
      paidPaise: 800000,
      mode: 'cash',
      carryForwardPaise: 400000,
    });
    expect(slip).toContain('Seraj Mistry');
    expect(slip).toContain('₹4,000');
  });

  it('computes RA aging buckets, upcoming retention & 30-day cash-flow gap', () => {
    const aging = computeRaAgingAndRetention(
      [
        { billDate: '2025-04-10', netPaise: 500000, receivedPaise: 200000, retentionPaise: 50000, retentionReleaseDate: '2025-05-10' },
        { billDate: '2025-03-10', netPaise: 400000, receivedPaise: 0, retentionPaise: 0 },
        { billDate: '2025-01-01', netPaise: 800000, receivedPaise: 0, retentionPaise: 0 },
      ],
      '2025-04-25'
    );
    expect(aging.bucket0to30Paise).toBe(300000);
    expect(aging.bucket31to60Paise).toBe(400000);
    expect(aging.bucket60PlusPaise).toBe(800000);
    expect(aging.upcomingRetentionPaise).toBe(50000);

    const cf = compute30DayCashFlow({
      currentCashPaise: 100000,
      partyPayablesPaise: 600000,
      activeMonthlyRentPaise: 50000,
      pendingReceivable0to30Paise: 300000,
      upcomingRetentionPaise: 50000,
    });
    expect(cf.netGapPaise).toBe(-200000); // -₹2,000 cash crunch!
  });

  it('detects idle hired machines (>=2 days) and stuck transfers (>3 days)', () => {
    const idle = findIdleHiredMachines(
      [{ id: 'a1', name: 'Kamruddin JCB', code: '8391', ownership: 'hired', hireBasis: 'day' }],
      [
        { assetId: 'a1', date: '2025-04-20', status: 'no_work', hireAmountPaise: 266600 },
        { assetId: 'a1', date: '2025-04-21', status: 'breakdown', hireAmountPaise: 266600 },
      ]
    );
    expect(idle).toHaveLength(1);
    expect(idle[0].idleDays).toBe(2);
    expect(idle[0].hireCostAccruedPaise).toBe(533200);

    const stuck = findStuckTransfers(
      [
        { status: 'sent', dateSent: '2025-04-18' },
        { status: 'sent', dateSent: '2025-04-24' },
        { status: 'confirmed', dateSent: '2025-04-10' },
      ],
      '2025-04-25',
      3
    );
    expect(stuck).toHaveLength(1);
    expect(stuck[0].daysInTransit).toBe(7);
  });
});
