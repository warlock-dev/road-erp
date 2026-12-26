/**
 * Phase 0 Accounting Invariant Test Harness
 *
 * Exercises the real `src/lib/firestoreService.ts` write functions against the
 * in-memory Firestore batch simulator and asserts `checkInvariants(mockStore) === []`.
 *
 * Tests marked `it.fails(...)` assert the TRUE invariant for bugs verified in the
 * current codebase (Phase 1 items 1–16 + bonus findings). They MUST genuinely fail
 * today; in Phase 1, fixing each bug flips its test from `it.fails` to `it`.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFirestoreModuleMock, mockStore } from './firestoreMock';

vi.mock('firebase/firestore', () => createFirestoreModuleMock());
vi.mock('../firebase', () => ({ db: { __mockDb: true }, auth: null, isFirebaseConfigured: true }));

import {
  commitAttendanceImport,
  commitCashbookImport,
  commitFuelImport,
  commitMachineLogsImport,
  commitProcurementImport,
  commitSubcontractImport,
  confirmSiteTransfer,
  createSiteTransfer,
  purgeProjectData,
  restoreSoftDeletedDoc,
  saveAttendanceBatch,
  saveCashEntry,
  saveFuelPurchase,
  saveHolderOpeningBalance,
  saveMachineLog,
  saveManualPartyLedgerEntry,
  savePartyOpeningBalance,
  savePaymentRun,
  saveProcurement,
  saveRentDue,
  saveSubcontract,
  saveSubcontractEntry,
  softDeleteCashEntry,
  softDeleteFuelPurchase,
  softDeleteMachineLog,
  softDeleteSubcontractEntry,
} from '../firestoreService';
import { checkInvariants } from './invariants';
import { makeImportDocId } from '../ids';
import { computeWeeklyPayable } from '../subcontractUtils';
import type {
  AttendanceRecord,
  CashEntry,
  CashHolder,
  CompanySettings,
  FuelPurchase,
  ImportBatch,
  MachineLog,
  Party,
  PaymentRun,
  Procurement,
  Project,
  RentDue,
  SiteTransfer,
  Subcontract,
  SubcontractEntry,
  UserProfile,
} from '../schema';

const owner: UserProfile = {
  uid: 'u_owner',
  email: 'owner@test.in',
  name: 'Owner',
  role: 'owner',
  projectIds: ['p1', 'p2'],
  lang: 'en',
  active: true,
};

const settings: CompanySettings = {
  companyName: 'Test Roads',
  fyStartMonth: 4,
  lockedUntilDate: '',
  cashAlertThresholdPaise: 5000000,
  backdatedDaysThreshold: 30,
  miscDemandVisibility: 'owner_only',
};

const p1: Project = {
  id: 'p1',
  code: 'P1',
  name: 'Pakuria Road',
  status: 'active',
  orderValuePaise: 100000000,
  sites: [],
  deleted: false,
  clientCreatedAt: '2026-04-01T00:00:00.000Z',
};

const hA: CashHolder = {
  id: 'hA',
  name: 'Munshi A',
  projectIds: ['p1'],
  openingPaise: 100000, // ₹1,000
  openingDate: '2026-04-01',
  active: true,
  deleted: false,
  clientCreatedAt: '2026-04-01T00:00:00.000Z',
};

const hB: CashHolder = {
  id: 'hB',
  name: 'Munshi B',
  projectIds: ['p1'],
  openingPaise: 50000, // ₹500
  openingDate: '2026-04-01',
  active: true,
  deleted: false,
  clientCreatedAt: '2026-04-01T00:00:00.000Z',
};

const hC: CashHolder = {
  id: 'hC',
  name: 'Munshi C',
  projectIds: ['p1'],
  openingPaise: 0,
  openingDate: '2026-04-01',
  active: true,
  deleted: false,
  clientCreatedAt: '2026-04-01T00:00:00.000Z',
};

const party1: Party = {
  id: 'pty1',
  name: 'Subcontractor 1',
  type: 'subcontractor',
  projectIds: ['p1'],
  openingBalancePaise: 0,
  openingDate: '2026-04-01',
  active: true,
  deleted: false,
  clientCreatedAt: '2026-04-01T00:00:00.000Z',
};

const party2: Party = {
  id: 'pty2',
  name: 'Subcontractor 2',
  type: 'subcontractor',
  projectIds: ['p1'],
  openingBalancePaise: 0,
  openingDate: '2026-04-01',
  active: true,
  deleted: false,
  clientCreatedAt: '2026-04-01T00:00:00.000Z',
};

const pump1: Party = {
  id: 'pump1',
  name: 'Highway Pump',
  type: 'fuel_pump',
  projectIds: ['p1'],
  openingBalancePaise: 0,
  openingDate: '2026-04-01',
  active: true,
  deleted: false,
  clientCreatedAt: '2026-04-01T00:00:00.000Z',
};

function seedBase() {
  mockStore.reset();
  mockStore.seed('projects', p1.id, p1 as unknown as Record<string, unknown>);
  mockStore.seed('cashHolders', hA.id, hA as unknown as Record<string, unknown>);
  mockStore.seed('cashHolders', hB.id, hB as unknown as Record<string, unknown>);
  mockStore.seed('cashHolders', hC.id, hC as unknown as Record<string, unknown>);
  mockStore.seed('parties', party1.id, party1 as unknown as Record<string, unknown>);
  mockStore.seed('parties', party2.id, party2 as unknown as Record<string, unknown>);
  mockStore.seed('parties', pump1.id, pump1 as unknown as Record<string, unknown>);
  // Seed initial opening summaryBalances matching cashHolders
  mockStore.seed('summaryBalances', 'holder_hA', {
    id: 'holder_hA',
    entityType: 'holder',
    entityId: 'hA',
    balancePaise: hA.openingPaise,
  });
  mockStore.seed('summaryBalances', 'holder_hB', {
    id: 'holder_hB',
    entityType: 'holder',
    entityId: 'hB',
    balancePaise: hB.openingPaise,
  });
  mockStore.seed('summaryBalances', 'holder_hC', {
    id: 'holder_hC',
    entityType: 'holder',
    entityId: 'hC',
    balancePaise: hC.openingPaise,
  });
}

function makeBatchMeta(
  id: string,
  importType: ImportBatch['importType'],
  fileName: string,
  sheetName: string
): ImportBatch {
  return {
    id,
    fileName,
    sheetName,
    importType,
    status: 'completed',
    totalRows: 1,
    importedRows: 1,
    skippedRows: 0,
    errorRows: 0,
    summary: {
      sourceTotalPaise: 0,
      importedTotalPaise: 0,
      diffPaise: 0,
    },
    createdBy: owner.uid,
    createdAt: '2026-04-10T00:00:00.000Z',
    updatedAt: '2026-04-10T00:00:00.000Z',
  };
}

function makeImportMeta(batchId: string, fileName: string, sheetName: string, rowNumber: number) {
  return {
    batchId,
    fileName,
    sheetName,
    rowNumber,
    importedAt: '2026-04-10T00:00:00.000Z',
    importedBy: owner.uid,
  };
}

describe('Phase 0 — Healthy Baseline Accounting Invariants', () => {
  beforeEach(seedBase);

  it('cash expense create, soft-delete, and restore preserve all invariants', async () => {
    await saveCashEntry({
      entry: {
        id: 'ce1',
        date: '2026-04-05',
        holderId: 'hA',
        entryType: 'expense',
        amountPaise: 25000,
        mode: 'cash',
        category: 'material',
        costBucket: 'material',
        projectId: 'p1',
        partyId: 'pty1',
        particular: 'Binding wire',
      },
      settings,
      actor: owner,
      currentHolderBalancePaise: 100000,
    });
    expect(checkInvariants(mockStore)).toEqual([]);

    const saved = mockStore.read('cashEntries', 'ce1') as unknown as CashEntry;
    await softDeleteCashEntry(owner, saved, settings, 'Typo');
    expect(checkInvariants(mockStore)).toEqual([]);

    await restoreSoftDeletedDoc(owner, 'cashEntries', 'ce1', 'Undo');
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it('holder and party opening balance updates preserve invariants', async () => {
    await saveHolderOpeningBalance(owner, hA, 150000, '2026-04-01');
    await savePartyOpeningBalance(owner, settings, party1, 80000, '2026-04-01');
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it('credit fuel purchase create, delete, and restore preserve invariants', async () => {
    const fp: FuelPurchase = {
      id: 'fp1',
      date: '2026-04-06',
      fy: '2026-27',
      projectId: 'p1',
      pumpPartyId: 'pump1',
      pumpName: 'Highway Pump',
      qtyMl: 100000,
      ratePaisePerL: 9500,
      amountPaise: 950000,
      paymentType: 'credit',
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-06T00:00:00.000Z',
    };
    await saveFuelPurchase(owner, settings, fp);
    expect(checkInvariants(mockStore)).toEqual([]);

    await softDeleteFuelPurchase(owner, settings, fp, 'Wrong qty');
    expect(checkInvariants(mockStore)).toEqual([]);

    await restoreSoftDeletedDoc(owner, 'fuelPurchases', 'fp1');
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it('machine log create, delete, and restore preserve invariants', async () => {
    const ml: MachineLog = {
      id: 'ml1',
      date: '2026-04-06',
      fy: '2026-27',
      projectId: 'p1',
      assetId: 'ast1',
      ownerPartyId: 'pty1',
      status: 'working',
      runningMinutes: 240,
      dieselMl: 30000,
      hireAmountPaise: 400000,
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-06T00:00:00.000Z',
    };
    await saveMachineLog(owner, settings, ml, []);
    expect(checkInvariants(mockStore)).toEqual([]);

    await softDeleteMachineLog(owner, settings, ml, 'Mistake');
    expect(checkInvariants(mockStore)).toEqual([]);

    await restoreSoftDeletedDoc(owner, 'machineLogs', 'ml1');
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it('procurement create preserves party, stock, and daily invariants', async () => {
    const proc: Procurement = {
      id: 'proc1',
      date: '2026-04-07',
      fy: '2026-27',
      projectId: 'p1',
      partyId: 'pty1',
      partyName: 'Subcontractor 1',
      materialId: 'mat1',
      materialName: 'Cement',
      qtyScaled: 50000,
      unit: 'bag',
      ratePaise: 38000,
      amountPaise: 1900000,
      paidAmountPaise: 500000,
      paymentMode: 'cash',
      paidFromHolderId: 'hA',
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-07T00:00:00.000Z',
    };
    await saveProcurement(owner, settings, proc);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it('attendance batch save preserves party and daily invariants', async () => {
    const rec: AttendanceRecord = {
      id: 'att1',
      date: '2026-04-07',
      fy: '2026-27',
      projectId: 'p1',
      personId: 'pty1',
      personName: 'Worker 1',
      status: 'P',
      dayUnits: 2,
      wageRatePaise: 50000,
      wageEarnedPaise: 50000,
      khorakiPaise: 10000,
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-07T00:00:00.000Z',
    };
    await saveAttendanceBatch(owner, settings, [rec], new Map(), []);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it('subcontract measurement create, delete, and restore preserve invariants', async () => {
    const se: SubcontractEntry = {
      id: 'se1',
      date: '2026-04-08',
      fy: '2026-27',
      subcontractId: 'sc1',
      projectId: 'p1',
      partyId: 'pty1',
      entryType: 'measurement',
      qtyScaled: 10000,
      unit: 'm',
      ratePaiseApplied: 50000,
      amountPaise: 500000,
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-08T00:00:00.000Z',
    };
    await saveSubcontractEntry(owner, settings, se);
    expect(checkInvariants(mockStore)).toEqual([]);

    await softDeleteSubcontractEntry(owner, settings, se, 'Re-measure');
    expect(checkInvariants(mockStore)).toEqual([]);

    await restoreSoftDeletedDoc(owner, 'subcontractEntries', 'se1');
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it('rent due create preserves party and daily invariants', async () => {
    const rd: RentDue = {
      id: 'rd1',
      contractId: 'rc1',
      projectId: 'p1',
      landlordPartyId: 'pty1',
      periodLabel: 'Apr 2026',
      dueDate: '2026-04-01',
      duePaise: 1500000,
      paidPaise: 0,
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-01T00:00:00.000Z',
    };
    await saveRentDue(owner, settings, rd, 'Plant Land');
    expect(checkInvariants(mockStore)).toEqual([]);
  });
});

describe('Phase 0 — Confirmed Phase 1 Bug Repros (must fail until fixed in Phase 1)', () => {
  beforeEach(seedBase);

  // Item 1: Editing an expense into handover_out creates no handover_in
  it.fails('Item 1: editing an expense into handover_out must create paired handover_in', async () => {
    await saveCashEntry({
      entry: {
        id: 'ce_e1',
        date: '2026-04-05',
        holderId: 'hA',
        entryType: 'expense',
        amountPaise: 20000,
        mode: 'cash',
        category: 'misc',
        costBucket: 'overhead',
        projectId: 'p1',
        particular: 'Initial expense',
      },
      settings,
      actor: owner,
      currentHolderBalancePaise: 100000,
    });
    const oldEntry = mockStore.read('cashEntries', 'ce_e1') as unknown as CashEntry;
    await saveCashEntry({
      entry: {
        id: 'ce_e1',
        date: '2026-04-05',
        holderId: 'hA',
        entryType: 'handover_out',
        amountPaise: 20000,
        mode: 'cash',
        category: 'transfer',
        costBucket: 'transfer',
        projectId: 'p1',
        counterpartHolderId: 'hB',
        particular: 'Changed to handover',
      },
      oldEntry,
      settings,
      actor: owner,
      currentHolderBalancePaise: 80000,
    });
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  // Item 2: Changing a handover recipient leaves the pair under the old holder, marked deleted
  it.fails('Item 2: changing handover recipient must create active handover_in for new holder', async () => {
    await saveCashEntry({
      entry: {
        id: 'ce_h1',
        date: '2026-04-05',
        holderId: 'hA',
        entryType: 'handover_out',
        amountPaise: 15000,
        mode: 'cash',
        category: 'transfer',
        costBucket: 'transfer',
        counterpartHolderId: 'hB',
        particular: 'Handover to B',
      },
      settings,
      actor: owner,
      currentHolderBalancePaise: 100000,
    });
    const oldOut = mockStore.read('cashEntries', 'ce_h1') as unknown as CashEntry;
    await saveCashEntry({
      entry: {
        id: 'ce_h1',
        date: '2026-04-05',
        holderId: 'hA',
        entryType: 'handover_out',
        amountPaise: 15000,
        mode: 'cash',
        category: 'transfer',
        costBucket: 'transfer',
        counterpartHolderId: 'hC',
        particular: 'Fixed recipient to C',
      },
      oldEntry: oldOut,
      settings,
      actor: owner,
      currentHolderBalancePaise: 85000,
    });
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  // Item 3: Editing a linked auto-created cash entry drops linkedRef and double-posts party payment
  it.fails('Item 3: editing an auto-created cash entry must preserve linkedRef or be rejected', async () => {
    const fp: FuelPurchase = {
      id: 'fp_link1',
      date: '2026-04-06',
      fy: '2026-27',
      projectId: 'p1',
      pumpPartyId: 'pump1',
      qtyMl: 20000,
      ratePaisePerL: 9500,
      amountPaise: 190000,
      paymentType: 'cash',
      paidFromHolderId: 'hA',
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-06T00:00:00.000Z',
    };
    await saveFuelPurchase(owner, settings, fp);
    const autoCe = mockStore.read('cashEntries', 'ce_fp_fp_link1') as unknown as CashEntry;
    expect(autoCe.linkedRef).toBe('fp_link1');

    // Simulate editing from CashbookScreen (which does not pass linkedRef)
    await expect(
      saveCashEntry({
        entry: {
          id: autoCe.id,
          date: autoCe.date,
          holderId: autoCe.holderId,
          entryType: autoCe.entryType,
          amountPaise: autoCe.amountPaise,
          mode: autoCe.mode,
          category: autoCe.category,
          costBucket: autoCe.costBucket,
          projectId: autoCe.projectId,
          partyId: autoCe.partyId,
          particular: 'Edited memo',
        },
        oldEntry: autoCe,
        settings,
        actor: owner,
        currentHolderBalancePaise: -90000,
      })
    ).rejects.toThrow();
  });

  // Item 4: Imports of attendance, subcontract, fuel, machine, procurement write NO effects
  it.fails('Item 4a: commitAttendanceImport must post partyLedger, summaryBalances, summaryDaily', async () => {
    const rec: AttendanceRecord = {
      id: 'imp_att_1',
      date: '2026-04-06',
      fy: '2026-27',
      projectId: 'p1',
      personId: 'pty1',
      personName: 'Worker',
      status: 'P',
      dayUnits: 2,
      wageRatePaise: 50000,
      wageEarnedPaise: 50000,
      khorakiPaise: 10000,
      createdBy: owner.uid,
      deleted: false,
      importMeta: makeImportMeta('b_att', 'att.xlsx', 'S1', 2),
      clientCreatedAt: '2026-04-06T00:00:00.000Z',
    };
    await commitAttendanceImport(owner, makeBatchMeta('b_att', 'attendance', 'att.xlsx', 'S1'), [rec]);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it.fails('Item 4b: commitSubcontractImport must post partyLedger, summaryBalances, summaryDaily', async () => {
    const se: SubcontractEntry = {
      id: 'imp_sc_1',
      date: '2026-04-06',
      fy: '2026-27',
      subcontractId: 'sc1',
      projectId: 'p1',
      partyId: 'pty1',
      entryType: 'measurement',
      qtyScaled: 5000,
      unit: 'm',
      ratePaiseApplied: 50000,
      amountPaise: 250000,
      createdBy: owner.uid,
      deleted: false,
      importMeta: makeImportMeta('b_sc', 'sc.xlsx', 'S1', 2),
      clientCreatedAt: '2026-04-06T00:00:00.000Z',
    };
    await commitSubcontractImport(owner, makeBatchMeta('b_sc', 'subcontract', 'sc.xlsx', 'S1'), [se]);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it.fails('Item 4c: commitFuelImport must post tank, partyLedger/cash, summaryBalances, summaryDaily', async () => {
    const fp: FuelPurchase = {
      id: 'imp_fp_1',
      date: '2026-04-06',
      fy: '2026-27',
      projectId: 'p1',
      pumpPartyId: 'pump1',
      qtyMl: 50000,
      ratePaisePerL: 9500,
      amountPaise: 475000,
      paymentType: 'credit',
      createdBy: owner.uid,
      deleted: false,
      importMeta: makeImportMeta('b_fp', 'fuel.xlsx', 'S1', 2),
      clientCreatedAt: '2026-04-06T00:00:00.000Z',
    };
    await commitFuelImport(owner, makeBatchMeta('b_fp', 'fuel', 'fuel.xlsx', 'S1'), [fp]);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it.fails('Item 4d: commitMachineLogsImport must post tank, hire ledger, summaryBalances, summaryDaily', async () => {
    const ml: MachineLog = {
      id: 'imp_ml_1',
      date: '2026-04-06',
      fy: '2026-27',
      projectId: 'p1',
      assetId: 'ast1',
      ownerPartyId: 'pty1',
      status: 'working',
      runningMinutes: 120,
      dieselMl: 20000,
      hireAmountPaise: 300000,
      createdBy: owner.uid,
      deleted: false,
      importMeta: makeImportMeta('b_ml', 'ml.xlsx', 'S1', 2),
      clientCreatedAt: '2026-04-06T00:00:00.000Z',
    };
    await commitMachineLogsImport(owner, makeBatchMeta('b_ml', 'machines', 'ml.xlsx', 'S1'), [ml]);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it.fails('Item 4e: commitProcurementImport must post stockMovements, partyLedger, summaryBalances, summaryDaily', async () => {
    const pr: Procurement = {
      id: 'imp_pr_1',
      date: '2026-04-06',
      fy: '2026-27',
      projectId: 'p1',
      partyId: 'pty1',
      materialId: 'mat1',
      qtyScaled: 10000,
      unit: 'bag',
      ratePaise: 40000,
      amountPaise: 400000,
      createdBy: owner.uid,
      deleted: false,
      importMeta: makeImportMeta('b_pr', 'proc.xlsx', 'S1', 2),
      clientCreatedAt: '2026-04-06T00:00:00.000Z',
    };
    await commitProcurementImport(owner, makeBatchMeta('b_pr', 'procurement', 'proc.xlsx', 'S1'), [pr]);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  // Bonus: commitCashbookImport never updates summaryDaily
  it.fails('Bonus (Item 4f): commitCashbookImport must update summaryDaily for project cash entries', async () => {
    const ce: CashEntry = {
      id: 'imp_ce_1',
      date: '2026-04-06',
      fy: '2026-27',
      holderId: 'hA',
      entryType: 'expense',
      amountPaise: 12000,
      mode: 'cash',
      category: 'material',
      costBucket: 'material',
      projectId: 'p1',
      particular: 'Imported wire',
      createdBy: owner.uid,
      deleted: false,
      importMeta: makeImportMeta('b_cb', 'cb.xlsx', 'S1', 2),
      clientCreatedAt: '2026-04-06T00:00:00.000Z',
    };
    await commitCashbookImport(owner, makeBatchMeta('b_cb', 'cashbook', 'cb.xlsx', 'S1'), [ce]);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  // Item 5: A payment dated after toDate still shows as payable
  it.fails('Item 5: computeWeeklyPayable must account for payments dated after toDate', () => {
    const res = computeWeeklyPayable(
      0,
      [
        { date: '2026-04-05', direction: 'earned_or_billed', amountPaise: 100000, sourceType: 'subcontract' },
        { date: '2026-04-12', direction: 'paid_or_adv', amountPaise: 100000, sourceType: 'payment_run' },
      ],
      '2026-04-01',
      '2026-04-07'
    );
    expect(res.payablePaise).toBe(0);
  });

  // Item 7: All-project payment runs save no projectId
  it.fails('Item 7: all-project payment run ledger rows must still be visible when filtered by project', async () => {
    const run: PaymentRun = {
      id: 'pr1',
      weekLabel: '01-04 to 07-04',
      fromDate: '2026-04-01',
      toDate: '2026-04-07',
      paymentDate: '2026-04-08',
      projectIds: [],
      status: 'completed',
      lines: [
        {
          partyId: 'pty1',
          partyName: 'Subcontractor 1',
          partyType: 'subcontractor',
          oldDuePaise: 100000,
          weekEarnedPaise: 0,
          weekAdvPaise: 0,
          payablePaise: 100000,
          paidPaise: 100000,
          mode: 'cash',
          holderId: 'hA',
          carryForwardPaise: 0,
        },
      ],
      totalPayablePaise: 100000,
      totalPaidPaise: 100000,
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-08T00:00:00.000Z',
    };
    await savePaymentRun(owner, settings, run);
    const pl = mockStore.read('partyLedger', 'pl_pr_pr1_pty1');
    expect(pl?.projectId).toBeTruthy();
  });

  // Item 8: Project purge leaves party and holder balances unchanged
  it.fails('Item 8: purgeProjectData must recompute affected party and holder summaryBalances', async () => {
    await saveCashEntry({
      entry: {
        id: 'ce_purge1',
        date: '2026-04-05',
        holderId: 'hA',
        entryType: 'expense',
        amountPaise: 30000,
        mode: 'cash',
        category: 'material',
        costBucket: 'material',
        projectId: 'p1',
        partyId: 'pty1',
        particular: 'Site cement',
      },
      settings,
      actor: owner,
      currentHolderBalancePaise: 100000,
    });
    await purgeProjectData(owner, p1);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  // Item 9: Import IDs include filename so renaming duplicates every row
  it.fails('Item 9: makeImportDocId must not change when workbook file is renamed', () => {
    const id1 = makeImportDocId('cashbook', 'Amrapara_v1.xlsx', 'Cash', 5, '2026-04-05|10000');
    const id2 = makeImportDocId('cashbook', 'Amrapara_v2.xlsx', 'Cash', 5, '2026-04-05|10000');
    expect(id1).toBe(id2);
  });

  // Item 11: Changing measurement date or zeroing amount does not reverse old daily total
  it.fails('Item 11: editing measurement date or zeroing amount must reverse old summaryDaily', async () => {
    const oldSe: SubcontractEntry = {
      id: 'se_dt1',
      date: '2026-04-05',
      fy: '2026-27',
      subcontractId: 'sc1',
      projectId: 'p1',
      partyId: 'pty1',
      entryType: 'measurement',
      qtyScaled: 10000,
      unit: 'm',
      ratePaiseApplied: 50000,
      amountPaise: 500000,
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-05T00:00:00.000Z',
    };
    await saveSubcontractEntry(owner, settings, oldSe);
    await saveSubcontractEntry(
      owner,
      settings,
      { ...oldSe, date: '2026-04-09', amountPaise: 600000 },
      { oldEntry: oldSe }
    );
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  // Item 12: Handovers inflate cashSpentPaise in daily totals
  it.fails('Item 12: handover_out must not inflate summaryDaily cashSpentPaise', async () => {
    await saveCashEntry({
      entry: {
        id: 'ce_ho_daily',
        date: '2026-04-05',
        holderId: 'hA',
        entryType: 'handover_out',
        amountPaise: 40000,
        mode: 'cash',
        category: 'transfer',
        costBucket: 'transfer',
        projectId: 'p1',
        counterpartHolderId: 'hB',
        particular: 'Transfer to B',
      },
      settings,
      actor: owner,
      currentHolderBalancePaise: 100000,
    });
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  // Item 13: Disputed transfers never return stock to sender
  it.fails('Item 13: disputed material siteTransfer must return stock to sender project', async () => {
    const tr: SiteTransfer = {
      id: 'tr1',
      dateSent: '2026-04-05',
      fromProjectId: 'p1',
      toProjectId: 'p2',
      itemType: 'material',
      materialId: 'mat1',
      itemName: 'Cement',
      qtyScaled: 20000,
      unit: 'bag',
      status: 'sent',
      sentBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-05T00:00:00.000Z',
    };
    await createSiteTransfer(owner, tr);
    await confirmSiteTransfer(owner, tr, 'disputed', '2026-04-06');
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  // Item 15: Cash or UPI diesel purchase with no holder records no payment
  it.fails('Item 15: cash/UPI fuel purchase without holder must record payment or reject', async () => {
    const fp: FuelPurchase = {
      id: 'fp_noholder',
      date: '2026-04-06',
      fy: '2026-27',
      projectId: 'p1',
      pumpPartyId: 'pump1',
      qtyMl: 10000,
      ratePaisePerL: 9500,
      amountPaise: 95000,
      paymentType: 'cash',
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-06T00:00:00.000Z',
    };
    await saveFuelPurchase(owner, settings, fp);
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  // Item 16: Subcontract opening balance does not move when party changes
  it.fails('Item 16: changing subcontract partyId must move opening balance to new party', async () => {
    const sc: Subcontract = {
      id: 'sc_move',
      projectId: 'p1',
      partyId: 'pty1',
      workType: 'pcc',
      description: 'PCC Drain',
      unit: 'm',
      currentRatePaise: 50000,
      rateHistory: [],
      startDate: '2026-04-01',
      status: 'active',
      openingBalancePaise: 250000,
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-01T00:00:00.000Z',
    };
    await saveSubcontract(owner, sc, null);
    await saveSubcontract(owner, { ...sc, partyId: 'pty2' }, sc);
    expect(checkInvariants(mockStore)).toEqual([]);
    expect(mockStore.read('partyLedger', 'pl_scopen_sc_move')?.partyId).toBe('pty2');
    expect(mockStore.read('summaryBalances', 'party_pty2')?.balancePaise).toBe(250000);
    expect(mockStore.read('summaryBalances', 'party_pty1')?.balancePaise || 0).toBe(0);
  });

  // Bonus: restoreSoftDeletedDoc skips partyLedger and procurements side-effects
  it.fails('Bonus: restoring soft-deleted partyLedger must restore summaryBalances', async () => {
    await saveManualPartyLedgerEntry(owner, settings, {
      id: 'pl_m1',
      date: '2026-04-05',
      partyId: 'pty1',
      projectId: 'p1',
      direction: 'earned_or_billed',
      amountPaise: 100000,
      sourceType: 'manual_bill',
      sourceId: 'bill1',
      note: 'Manual bill',
    });
    mockStore.applySet('partyLedger', 'pl_m1', { deleted: true }, true);
    mockStore.applySet('summaryBalances', 'party_pty1', { balancePaise: 0 }, true);
    await restoreSoftDeletedDoc(owner, 'partyLedger', 'pl_m1');
    expect(checkInvariants(mockStore)).toEqual([]);
  });

  it.fails('Bonus: restoring soft-deleted procurement must restore stock, party, holder, and daily', async () => {
    const proc: Procurement = {
      id: 'proc_r1',
      date: '2026-04-07',
      fy: '2026-27',
      projectId: 'p1',
      partyId: 'pty1',
      materialId: 'mat1',
      qtyScaled: 10000,
      unit: 'bag',
      ratePaise: 40000,
      amountPaise: 400000,
      createdBy: owner.uid,
      deleted: false,
      clientCreatedAt: '2026-04-07T00:00:00.000Z',
    };
    await saveProcurement(owner, settings, proc);
    // Simulate soft-deleted state before restore
    mockStore.applySet('procurements', 'proc_r1', { deleted: true }, true);
    mockStore.applySet('stockMovements', 'sm_proc_proc_r1', { deleted: true }, true);
    mockStore.applySet('partyLedger', 'pl_proc_proc_r1', { deleted: true }, true);
    mockStore.applySet('summaryBalances', 'party_pty1', { balancePaise: 0 }, true);
    mockStore.applySet('summaryDaily', 'p1_2026-04-07', { materialPaise: 0 }, true);

    await restoreSoftDeletedDoc(owner, 'procurements', 'proc_r1');
    expect(checkInvariants(mockStore)).toEqual([]);
  });
});
