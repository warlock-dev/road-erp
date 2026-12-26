import { describe, expect, it } from 'vitest';
import { computeReconcilePlan, findDamagedRecords } from '../reconcile';
import type { CashEntry, PartyLedgerEntry } from '../schema';

describe('Phase 1 — Damaged Records Report (Items 1–3) & Reconcile Plan', () => {
  it('flags missing handover_in (Item 1), orphan handover_in (Item 2), and dropped linkedRef / dup pl (Item 3)', () => {
    const cashEntries: CashEntry[] = [
      // Item 1: handover_out to hB with no active matching handover_in
      {
        id: 'ce_out_1',
        date: '2026-04-05',
        fy: '2026-27',
        holderId: 'hA',
        entryType: 'handover_out',
        amountPaise: 50000,
        mode: 'cash',
        category: 'transfer',
        costBucket: 'transfer',
        counterpartHolderId: 'hB',
        particular: 'Transfer to B',
        createdBy: 'u1',
        deleted: false,
        clientCreatedAt: '2026-04-05T00:00:00.000Z',
      },
      // Item 2: orphan handover_in pointing to deleted handover_out
      {
        id: 'ce_out_del',
        date: '2026-04-04',
        fy: '2026-27',
        holderId: 'hA',
        entryType: 'handover_out',
        amountPaise: 20000,
        mode: 'cash',
        category: 'transfer',
        costBucket: 'transfer',
        counterpartHolderId: 'hC',
        particular: 'Deleted',
        createdBy: 'u1',
        deleted: true,
        clientCreatedAt: '2026-04-04T00:00:00.000Z',
      },
      {
        id: 'ce_out_del_in',
        date: '2026-04-04',
        fy: '2026-27',
        holderId: 'hC',
        entryType: 'handover_in',
        amountPaise: 20000,
        mode: 'cash',
        category: 'transfer',
        costBucket: 'transfer',
        linkedRef: 'ce_out_del',
        particular: 'Orphan',
        createdBy: 'u1',
        deleted: false,
        clientCreatedAt: '2026-04-04T00:00:00.000Z',
      },
      // Item 3: auto-created ce_fp_* that lost linkedRef and created dup pl_ce_fp_*
      {
        id: 'ce_fp_123',
        date: '2026-04-06',
        fy: '2026-27',
        holderId: 'hA',
        entryType: 'expense',
        amountPaise: 95000,
        mode: 'cash',
        category: 'diesel',
        costBucket: 'diesel',
        partyId: 'pump1',
        particular: 'Diesel',
        createdBy: 'u1',
        deleted: false,
        clientCreatedAt: '2026-04-06T00:00:00.000Z',
      },
    ];
    const partyLedger: PartyLedgerEntry[] = [
      {
        id: 'pl_ce_fp_123',
        date: '2026-04-06',
        fy: '2026-27',
        partyId: 'pump1',
        direction: 'paid_or_adv',
        amountPaise: 95000,
        sourceType: 'cash_entry',
        sourceId: 'ce_fp_123',
        note: 'Dup',
        createdBy: 'u1',
        deleted: false,
        clientCreatedAt: '2026-04-06T00:00:00.000Z',
      },
    ];

    const damaged = findDamagedRecords(cashEntries, partyLedger);
    expect(damaged.some((d) => d.item.startsWith('Item 1') && d.docId === 'ce_out_1')).toBe(true);
    expect(damaged.some((d) => d.item.startsWith('Item 2') && d.docId === 'ce_out_del_in')).toBe(true);
    expect(damaged.filter((d) => d.item.startsWith('Item 3') && d.docId === 'ce_fp_123').length).toBe(2);
  });

  it('computes exact balance and daily diffs in dry-run plan', () => {
    const plan = computeReconcilePlan(
      {
        cashHolders: [
          {
            id: 'h1',
            name: 'Munshi',
            projectIds: ['p1'],
            openingPaise: 100000,
            openingDate: '2026-04-01',
            active: true,
            deleted: false,
            clientCreatedAt: '2026-04-01T00:00:00.000Z',
          },
        ],
        parties: [],
        cashEntries: [
          {
            id: 'ce1',
            date: '2026-04-05',
            fy: '2026-27',
            holderId: 'h1',
            entryType: 'expense',
            amountPaise: 25000,
            mode: 'cash',
            category: 'material',
            costBucket: 'material',
            projectId: 'p1',
            particular: 'Wire',
            createdBy: 'u1',
            deleted: false,
            clientCreatedAt: '2026-04-05T00:00:00.000Z',
          },
        ],
        partyLedger: [],
        fuelPurchases: [],
        machineLogs: [],
        procurements: [],
        subcontractEntries: [],
        attendance: [],
        rentDues: [],
        summaryBalances: [{ id: 'holder_h1', entityType: 'holder', entityId: 'h1', balancePaise: 50000 }],
        summaryDaily: [],
      },
      4
    );

    expect(plan.balanceDiffs).toHaveLength(1);
    expect(plan.balanceDiffs[0]).toMatchObject({
      key: 'holder_h1',
      storedPaise: 50000,
      expectedPaise: 75000,
      diffPaise: 25000,
    });
    expect(plan.dailyDiffs).toHaveLength(1);
    expect(plan.dailyDiffs[0].expected.cashSpentPaise).toBe(25000);
  });
});
