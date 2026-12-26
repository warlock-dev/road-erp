import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFirestoreModuleMock, mockStore } from './firestoreMock';

vi.mock('firebase/firestore', () => createFirestoreModuleMock());
vi.mock('../firebase', () => ({ db: { __mockDb: true }, auth: null, isFirebaseConfigured: true }));

import {
  commitBatchSafe,
  restoreSoftDeletedDoc,
  saveAttendanceBatch,
  savePaymentRun,
  subscribeWriteErrors,
} from '../firestoreService';
import { checkInvariants } from './invariants';
import type { AttendanceRecord, CashHolder, CompanySettings, Party, PaymentRun, UserProfile } from '../schema';

const owner: UserProfile = {
  uid: 'u_owner',
  email: 'o@test.in',
  name: 'Owner',
  role: 'owner',
  projectIds: ['p1'],
  lang: 'en',
  active: true,
};

const munshi: UserProfile = {
  uid: 'u_munshi',
  email: 'm@test.in',
  name: 'Munshi',
  role: 'munshi',
  projectIds: ['p1'],
  cashHolderId: 'h1',
  lang: 'en',
  active: true,
};

const settingsLocked: CompanySettings = {
  companyName: 'Test Roads',
  fyStartMonth: 4,
  lockedUntilDate: '2026-04-10',
  cashAlertThresholdPaise: 5000000,
  backdatedDaysThreshold: 30,
  miscDemandVisibility: 'owner_only',
};

const settingsOpen: CompanySettings = { ...settingsLocked, lockedUntilDate: '' };

function seed() {
  mockStore.reset();
  const h: CashHolder = {
    id: 'h1',
    name: 'Holder 1',
    projectIds: ['p1'],
    openingPaise: 100000000,
    openingDate: '2026-04-01',
    active: true,
    deleted: false,
    clientCreatedAt: '2026-04-01T00:00:00.000Z',
  };
  mockStore.seed('cashHolders', h.id, h as unknown as Record<string, unknown>);
  mockStore.seed('summaryBalances', 'holder_h1', {
    id: 'holder_h1',
    entityType: 'holder',
    entityId: 'h1',
    balancePaise: h.openingPaise,
  });
  mockStore.seed('settings', 'company', settingsLocked as unknown as Record<string, unknown>);
}

describe('Phase 3 — Reliability tests', () => {
  beforeEach(seed);

  it('commitBatchSafe releases immediately on timeout and surfaces late rejection', async () => {
    let rejectFn!: (err: Error) => void;
    const stalledBatch = {
      set: () => {},
      delete: () => {},
      commit: () =>
        new Promise<void>((_res, rej) => {
          rejectFn = rej;
        }),
    } as unknown as Parameters<typeof commitBatchSafe>[0];

    const seenErrors: string[] = [];
    const unsub = subscribeWriteErrors((e) => seenErrors.push(`${e.label}: ${e.message}`));

    const res = await commitBatchSafe(stalledBatch, 'Cash entry', 25);
    expect(res.queued).toBe(true);
    expect(seenErrors).toEqual([]);

    rejectFn(new Error('permission-denied'));
    await new Promise((r) => setTimeout(r, 15));
    expect(seenErrors).toEqual(['Cash entry: permission-denied']);
    unsub();
  });

  it('saveAttendanceBatch chunks >15 records per batch and is safe to retry', async () => {
    const recs: AttendanceRecord[] = Array.from({ length: 34 }, (_, idx) => {
      const pid = `w_${idx + 1}`;
      const p: Party = {
        id: pid,
        name: `Worker ${idx + 1}`,
        type: 'labour',
        projectIds: ['p1'],
        openingBalancePaise: 0,
        openingDate: '2026-04-01',
        active: true,
        deleted: false,
        clientCreatedAt: '2026-04-01T00:00:00.000Z',
      };
      mockStore.seed('parties', pid, p as unknown as Record<string, unknown>);
      return {
        id: `att_${idx + 1}`,
        date: '2026-04-12',
        fy: '2026-27',
        projectId: 'p1',
        personId: pid,
        personName: p.name,
        status: 'P',
        dayUnits: 2,
        wageRatePaise: 50000,
        wageEarnedPaise: 50000,
        khorakiPaise: 10000,
        createdBy: owner.uid,
        deleted: false,
        clientCreatedAt: '2026-04-12T00:00:00.000Z',
      };
    });

    const first = await saveAttendanceBatch(owner, settingsOpen, recs, new Map(), []);
    expect(first.chunks).toBe(3); // 15 + 15 + 4
    expect(checkInvariants(mockStore)).toEqual([]);

    // Retry with empty oldById must NOT double-post balances
    const retry = await saveAttendanceBatch(owner, settingsOpen, recs, new Map(), []);
    expect(retry.chunks).toBe(3);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it('savePaymentRun chunks >80 paid lines and skips already-posted lines on retry', async () => {
    const lines = Array.from({ length: 95 }, (_, idx) => {
      const pid = `pty_${idx + 1}`;
      mockStore.seed('parties', pid, {
        id: pid,
        name: `Payee ${idx + 1}`,
        type: 'subcontractor',
        projectIds: ['p1'],
        openingBalancePaise: 0,
        openingDate: '2026-04-01',
        active: true,
        deleted: false,
        clientCreatedAt: '2026-04-01T00:00:00.000Z',
      });
      return {
        partyId: pid,
        partyName: `Payee ${idx + 1}`,
        partyType: 'subcontractor' as const,
        oldDuePaise: 10000,
        weekEarnedPaise: 0,
        weekAdvPaise: 0,
        payablePaise: 10000,
        paidPaise: 10000,
        mode: 'cash' as const,
        holderId: 'h1',
        carryForwardPaise: 0,
      };
    });

    const run: PaymentRun = {
      id: 'pr_big',
      weekLabel: '01-04 to 07-04',
      fromDate: '2026-04-01',
      toDate: '2026-04-07',
      paymentDate: '2026-04-12',
      projectIds: ['p1'],
      status: 'completed',
      lines,
      totalPayablePaise: 950000,
      totalPaidPaise: 950000,
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-12T00:00:00.000Z',
    };

    const res1 = await savePaymentRun(owner, settingsOpen, run);
    expect(res1.chunks).toBe(3); // draft header + 80 + 15
    expect(res1.cashEntriesCreated).toBe(95);
    expect(checkInvariants(mockStore)).toEqual([]);

    // Retry must skip all 95 already-posted lines and leave balances exact
    const res2 = await savePaymentRun(owner, settingsOpen, run);
    expect(res2.cashEntriesCreated).toBe(0);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it('restoreSoftDeletedDoc enforces period lock for non-owners (even when settings arg omitted)', async () => {
    mockStore.seed('cashEntries', 'ce_locked', {
      id: 'ce_locked',
      date: '2026-04-05', // <= lockedUntilDate 2026-04-10
      fy: '2026-27',
      holderId: 'h1',
      entryType: 'expense',
      amountPaise: 10000,
      mode: 'cash',
      category: 'material',
      costBucket: 'material',
      projectId: 'p1',
      particular: 'Old item',
      createdBy: munshi.uid,
      deleted: true,
      clientCreatedAt: '2026-04-05T00:00:00.000Z',
    });

    await expect(restoreSoftDeletedDoc(munshi, 'cashEntries', 'ce_locked')).rejects.toThrow(/locked/i);
    await restoreSoftDeletedDoc(owner, 'cashEntries', 'ce_locked', 'Owner unlock', settingsLocked);
    expect(mockStore.read('cashEntries', 'ce_locked')?.deleted).toBe(false);
  });
});
