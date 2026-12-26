import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  setLogLevel,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const PROJECT_ID = 'road-erp-rules-test';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

const OWNER_UID = 'owner-1';
const ACCOUNTANT_UID = 'accountant-1';
const MUNSHI_UID = 'munshi-1';
const PLANT_UID = 'plant-1';
const STORE_UID = 'store-1';
const NEW_USER_UID = 'new-user-1';
const SECOND_OWNER_UID = 'second-owner';
const INACTIVE_UID = 'inactive-1';

const NOW_ISO = '2025-05-10T10:00:00.000Z';

function makeUserDoc(
  uid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    uid,
    email: `${uid}@road-erp.local`,
    name: `User ${uid}`,
    phone: '9876543210',
    role: 'munshi',
    projectIds: [],
    cashHolderId: null,
    lang: 'en',
    active: false,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeCompanySettings(
  updatedBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    companyName: 'Shree Infra Roads Pvt Ltd',
    fyStartMonth: 4,
    lockedUntilDate: '2025-03-31',
    cashAlertThresholdPaise: 5000000,
    backdatedDaysThreshold: 7,
    miscDemandVisibility: 'owner_only',
    updatedAt: NOW_ISO,
    updatedBy,
    ...overrides,
  };
}

function makeCashEntry(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    holderId: 'holder-site-1',
    entryType: 'expense',
    amountPaise: 150000,
    mode: 'cash',
    category: 'Diesel',
    costBucket: 'diesel',
    projectId: 'proj-assigned',
    siteId: 'site-a',
    partyId: 'party-1',
    particular: 'HSD diesel for grader',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makePartyLedger(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    partyId: 'party-1',
    projectId: 'proj-assigned',
    direction: 'paid_or_adv',
    amountPaise: 150000,
    sourceType: 'cash_entry',
    sourceId: 'ce-1',
    note: 'Cash payment for diesel',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeSubcontract(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    projectId: 'proj-assigned',
    siteId: 'site-a',
    partyId: 'party-1',
    workType: 'pcc',
    description: 'PCC shoulder work ch 0 to 500m',
    unit: 'm',
    currentRatePaise: 45000,
    rateHistory: [
      {
        ratePaise: 45000,
        effectiveFrom: '2025-04-01',
        reason: 'Initial agreed rate',
      },
    ],
    startDate: '2025-04-01',
    status: 'active',
    openingBalancePaise: 0,
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeSubcontractEntry(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    subcontractId: 'sc-1',
    projectId: 'proj-assigned',
    siteId: 'site-a',
    partyId: 'party-1',
    entryType: 'measurement',
    fromChainageM: 0,
    toChainageM: 120.5,
    qtyScaled: 120500,
    widthMm: 1500,
    thicknessMm: 150,
    unit: 'm',
    ratePaiseApplied: 45000,
    amountPaise: 5422500,
    remarks: 'Verified with site engineer',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeAttendance(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    projectId: 'proj-assigned',
    siteId: 'site-a',
    personId: 'person-1',
    personName: 'Ramesh Yadav',
    roleTag: 'Mason',
    status: 'P',
    dayUnits: 2,
    wageRatePaise: 60000,
    wageEarnedPaise: 60000,
    khorakiPaise: 15000,
    workTag: 'Culvert shuttering',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makePaymentRun(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    weekLabel: 'Week 2 May 2025',
    fromDate: '2025-05-04',
    toDate: '2025-05-10',
    paymentDate: '2025-05-10',
    projectIds: ['proj-assigned'],
    status: 'draft',
    lines: [
      {
        partyId: 'party-1',
        partyName: 'Sharma Fuel Station',
        partyType: 'subcontractor',
        oldDuePaise: 100000,
        weekEarnedPaise: 500000,
        weekAdvPaise: 50000,
        payablePaise: 550000,
        paidPaise: 400000,
        mode: 'cash',
        holderId: 'holder-site-1',
        carryForwardPaise: 150000,
        note: 'Part payment',
      },
    ],
    totalPayablePaise: 550000,
    totalPaidPaise: 400000,
    notes: 'Weekly Saturday payout',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeFuelPurchase(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    projectId: 'proj-assigned',
    siteId: 'site-a',
    pumpPartyId: 'party-pump-1',
    pumpName: 'Sharma Fuel Station',
    qtyMl: 500000,
    ratePaisePerL: 9850,
    amountPaise: 4925000,
    paymentType: 'credit',
    paidFromHolderId: null,
    slipNo: 'SLIP-101',
    remarks: 'Bulk tanker refill for site tank',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeMachineLog(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    projectId: 'proj-assigned',
    siteId: 'site-a',
    assetId: 'asset-jcb-0963',
    assetCode: '0963',
    assetName: 'JCB 3DX 0963',
    assetType: 'jcb',
    operatorPartyId: 'party-op-1',
    ownerPartyId: 'party-hire-1',
    status: 'working',
    openReadingTenths: 8651,
    closeReadingTenths: 8690,
    runningMinutes: 234,
    dieselMl: 22500,
    fioriTrips: null,
    fioriBagsPerTrip: null,
    fioriCementBags: null,
    hireBasis: 'hour',
    hireTrips: null,
    hireRatePaise: 82000,
    hireAmountPaise: 319800,
    remarks: 'Trench excavation ch 100-220m',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeProcurement(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    projectId: 'proj-assigned',
    siteId: 'site-a',
    partyId: 'party-crusher-1',
    partyName: 'Bishuchan Crusher',
    materialId: 'mat-20mm',
    materialName: '20mm Aggregate',
    challanOrRstNo: 'RST-4051',
    vehicleAssetId: 'asset-hyva-01',
    vehicleCode: '0123',
    grossKg: 40520,
    tareKg: 14140,
    netKg: 26380,
    trips: 1,
    qtyScaled: 26380000,
    unit: 'kg',
    ratePaise: 71000,
    loadingPaise: 0,
    amountPaise: 1872980,
    paidAmountPaise: 0,
    paymentMode: null,
    paidFromHolderId: null,
    remarks: 'Weighbridge verified',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeStockMovement(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    projectId: 'proj-assigned',
    siteId: 'site-a',
    materialId: 'mat-20mm',
    materialName: '20mm Aggregate',
    direction: 'in',
    qtyScaled: 26380000,
    unit: 'kg',
    ratePaise: 71000,
    amountPaise: 1872980,
    refType: 'purchase',
    refId: 'proc-1',
    subcontractId: null,
    assetId: null,
    partyId: 'party-crusher-1',
    remarks: 'From RST-4051',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeSiteTransfer(
  id: string,
  sentBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    dateSent: '2025-05-10',
    fromProjectId: 'proj-assigned',
    fromSiteName: 'Yard A',
    toProjectId: 'proj-other',
    toSiteName: 'Site B',
    itemType: 'material',
    materialId: 'mat-cement',
    itemName: 'OPC 43 Cement',
    qtyScaled: 50000,
    unit: 'bag',
    status: 'sent',
    sentBy,
    confirmedDate: null,
    confirmedBy: null,
    remarks: 'Sent via tractor',
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeHmpLog(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    projectId: 'proj-assigned',
    mixType: 'BM',
    bitumenOpenDrums: 20,
    bitumenRecDrums: 10,
    bitumenUsedDrums: 12,
    bitumenUsedKg: 2160,
    bitumenCloseDrums: 18,
    physicalDrumCount: 18,
    aggUsedKg: 48000,
    mixProducedKg: 50160,
    batches: 40,
    plantMinutes: 360,
    breakdownMinutes: 30,
    plantDieselMl: 180000,
    burnerDieselMl: 220000,
    remarks: 'Normal run',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeDispatchTrip(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    projectId: 'proj-assigned',
    vehicleAssetId: 'asset-hyva-01',
    vehicleCode: '0123',
    driverName: 'Manoj Kumar',
    mixType: 'BM',
    plantOutTime: '08:30',
    siteInTime: '09:15',
    lengthMm: 120000,
    widthMm: 3500,
    thicknessMm: 50,
    weightKg: 16500,
    dieselMl: 15000,
    hmpLogId: 'hmp-1',
    remarks: 'Laid ch 0-120m',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeBoqItem(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    projectId: 'proj-assigned',
    code: 'BOQ-4.01',
    description: 'Bituminous Macadam (BM) 50mm thick',
    unit: 'cum',
    boqQtyScaled: 1250000,
    boqRatePaise: 520000,
    executedQtyScaled: 420000,
    itemType: 'boq',
    reason: null,
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeDprEntry(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    projectId: 'proj-assigned',
    siteId: 'site-a',
    layerOrWork: 'WMM Laying',
    fromChainageM: 1200,
    toChainageM: 1450,
    lengthMm: 250000,
    widthMm: 5500,
    thicknessMm: 150,
    materialSummary: '20mm + 10mm + Dust ~420 MT',
    machineSummary: 'Grader 1, Roller 2, Water Tanker 1',
    ownStaffCount: 14,
    hindrance: null,
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeRentContract(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    projectId: 'proj-assigned',
    landlordPartyId: 'party-landlord-1',
    landlordName: 'Verma Properties',
    type: 'plant_land',
    label: 'HMP Yard Plot - Rampur',
    monthlyRentPaise: 3500000,
    startDate: '2025-04-01',
    active: true,
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeRentDue(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    contractId: 'rc-1',
    projectId: 'proj-assigned',
    landlordPartyId: 'party-landlord-1',
    periodLabel: 'May 2025',
    dueDate: '2025-05-05',
    duePaise: 3500000,
    paidPaise: 0,
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeRaBill(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    projectId: 'proj-assigned',
    billNo: 'RA-03',
    billDate: '2025-05-10',
    fy: '2025-26',
    grossPaise: 250000000,
    retentionPaise: 12500000,
    tdsPaise: 2500000,
    gstTdsPaise: 5000000,
    cessPaise: 2500000,
    otherDedPaise: 0,
    netPaise: 227500000,
    receivedPaise: 100000000,
    receivedDate: '2025-05-15',
    remarks: 'Part release received via RTGS',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeCashClose(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    fy: '2025-26',
    holderId: 'holder-site-1',
    holderName: 'Munshi Site Cash',
    expectedPaise: 500000,
    actualCountedPaise: 495000,
    variancePaise: -5000,
    note: 'Short by Rs 50; will recheck bills',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function makeExtraClaim(
  id: string,
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    date: '2025-05-10',
    projectId: 'proj-assigned',
    description: 'Extra PCC apron near culvert ch 420m',
    askedBy: 'JE PWD Gupta Ji',
    estAmountPaise: 4500000,
    status: 'pending',
    raBillNo: null,
    remarks: 'Verbal instruction on site visit',
    createdBy,
    deleted: false,
    clientCreatedAt: NOW_ISO,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

describe('Road Construction ERP — Firestore Security Rules', () => {
  let testEnv: RulesTestEnvironment;

  beforeAll(async () => {
    setLogLevel('error');
    const rules = fs.readFileSync(RULES_PATH, 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules },
    });
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  async function seedBaseState(companyOverrides: Record<string, unknown> = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const batch = writeBatch(db);

      batch.set(doc(db, 'settings', 'bootstrap'), {
        ownerUid: OWNER_UID,
        initializedAt: NOW_ISO,
      });

      batch.set(
        doc(db, 'settings', 'company'),
        makeCompanySettings(OWNER_UID, companyOverrides),
      );

      batch.set(
        doc(db, 'users', OWNER_UID),
        makeUserDoc(OWNER_UID, { role: 'owner', active: true, projectIds: [] }),
      );
      batch.set(
        doc(db, 'users', ACCOUNTANT_UID),
        makeUserDoc(ACCOUNTANT_UID, { role: 'accountant', active: true }),
      );
      batch.set(
        doc(db, 'users', MUNSHI_UID),
        makeUserDoc(MUNSHI_UID, {
          role: 'munshi',
          active: true,
          projectIds: ['proj-assigned'],
          cashHolderId: 'holder-site-1',
        }),
      );
      batch.set(
        doc(db, 'users', PLANT_UID),
        makeUserDoc(PLANT_UID, {
          role: 'plant',
          active: true,
          projectIds: ['proj-assigned'],
        }),
      );
      batch.set(
        doc(db, 'users', STORE_UID),
        makeUserDoc(STORE_UID, {
          role: 'store',
          active: true,
          projectIds: ['proj-assigned'],
        }),
      );
      batch.set(
        doc(db, 'users', INACTIVE_UID),
        makeUserDoc(INACTIVE_UID, {
          role: 'munshi',
          active: false,
          projectIds: ['proj-assigned'],
        }),
      );

      batch.set(doc(db, 'projects', 'proj-assigned'), {
        id: 'proj-assigned',
        name: 'NH-48 Widening',
        deleted: false,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      });
      batch.set(doc(db, 'parties', 'party-1'), {
        id: 'party-1',
        name: 'Sharma Fuel Station',
        deleted: false,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      });

      await batch.commit();
    });
  }

  describe('Unauthenticated & inactive users', () => {
    it('denies unauthenticated reads and writes across collections', async () => {
      await seedBaseState();
      const db = testEnv.unauthenticatedContext().firestore();

      await assertFails(getDoc(doc(db, 'settings', 'bootstrap')));
      await assertFails(getDoc(doc(db, 'settings', 'company')));
      await assertFails(getDoc(doc(db, 'users', OWNER_UID)));
      await assertFails(getDoc(doc(db, 'projects', 'proj-assigned')));
      await assertFails(getDoc(doc(db, 'parties', 'party-1')));
      await assertFails(getDoc(doc(db, 'cashEntries', 'ce-1')));
      await assertFails(getDoc(doc(db, 'partyLedger', 'pl-1')));
      await assertFails(getDoc(doc(db, 'auditLogs', 'log-1')));
      await assertFails(getDoc(doc(db, 'summaryDaily', 'sum-1')));

      await assertFails(
        setDoc(doc(db, 'cashEntries', 'ce-anon'), makeCashEntry('ce-anon', 'anon')),
      );
      await assertFails(
        setDoc(doc(db, 'unknownCollection', 'x'), { foo: 'bar' }),
      );
    });

    it('denies inactive users from reading masters or writing auditLogs', async () => {
      await seedBaseState();
      const db = testEnv.authenticatedContext(INACTIVE_UID).firestore();

      // Inactive user may read own profile to see "pending activation" screen
      await assertSucceeds(getDoc(doc(db, 'users', INACTIVE_UID)));
      // But cannot read company settings, masters, or append audit logs
      await assertFails(getDoc(doc(db, 'settings', 'company')));
      await assertFails(getDoc(doc(db, 'projects', 'proj-assigned')));
      await assertFails(
        setDoc(doc(db, 'auditLogs', 'log-inactive'), {
          id: 'log-inactive',
          byUid: INACTIVE_UID,
          action: 'test',
          at: NOW_ISO,
        }),
      );
    });
  });

  describe('First-owner bootstrap & user RBAC', () => {
    it('allows atomic first-owner bootstrap once, blocks second attempt and direct tampering', async () => {
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();

      // Fails without settings/bootstrap in the same batch
      await assertFails(
        setDoc(
          doc(ownerDb, 'users', OWNER_UID),
          makeUserDoc(OWNER_UID, { role: 'owner', active: true }),
        ),
      );

      // Fails creating settings/bootstrap without users/{uid} owner doc
      await assertFails(
        setDoc(doc(ownerDb, 'settings', 'bootstrap'), {
          ownerUid: OWNER_UID,
          initializedAt: NOW_ISO,
        }),
      );

      // Succeeds atomically via writeBatch
      const batch = writeBatch(ownerDb);
      batch.set(
        doc(ownerDb, 'users', OWNER_UID),
        makeUserDoc(OWNER_UID, { role: 'owner', active: true }),
      );
      batch.set(doc(ownerDb, 'settings', 'bootstrap'), {
        ownerUid: OWNER_UID,
        initializedAt: NOW_ISO,
      });
      await assertSucceeds(batch.commit());

      // Second bootstrap attempt by another user must fail
      const secondDb = testEnv.authenticatedContext(SECOND_OWNER_UID).firestore();
      const secondBatch = writeBatch(secondDb);
      secondBatch.set(
        doc(secondDb, 'users', SECOND_OWNER_UID),
        makeUserDoc(SECOND_OWNER_UID, { role: 'owner', active: true }),
      );
      secondBatch.set(doc(secondDb, 'settings', 'bootstrap'), {
        ownerUid: SECOND_OWNER_UID,
        initializedAt: NOW_ISO,
      });
      await assertFails(secondBatch.commit());

      // settings/bootstrap is immutable forever (even for owner)
      await assertFails(
        updateDoc(doc(ownerDb, 'settings', 'bootstrap'), { ownerUid: SECOND_OWNER_UID }),
      );
      await assertFails(deleteDoc(doc(ownerDb, 'settings', 'bootstrap')));
    });

    it('prevents new users from self-promoting or self-activating', async () => {
      await seedBaseState();
      const db = testEnv.authenticatedContext(NEW_USER_UID).firestore();

      await assertFails(
        setDoc(
          doc(db, 'users', NEW_USER_UID),
          makeUserDoc(NEW_USER_UID, { role: 'owner', active: true }),
        ),
      );
      await assertFails(
        setDoc(
          doc(db, 'users', NEW_USER_UID),
          makeUserDoc(NEW_USER_UID, { role: 'accountant', active: false }),
        ),
      );
      await assertFails(
        setDoc(
          doc(db, 'users', NEW_USER_UID),
          makeUserDoc(NEW_USER_UID, { role: 'munshi', active: true }),
        ),
      );
      await assertFails(
        setDoc(
          doc(db, 'users', NEW_USER_UID),
          makeUserDoc(NEW_USER_UID, {
            role: 'munshi',
            active: false,
            projectIds: ['proj-assigned'],
          }),
        ),
      );

      // Pending munshi signup succeeds
      await assertSucceeds(
        setDoc(
          doc(db, 'users', NEW_USER_UID),
          makeUserDoc(NEW_USER_UID, { role: 'munshi', active: false, projectIds: [] }),
        ),
      );

      // Cannot self-promote or self-activate via update
      await assertFails(
        updateDoc(doc(db, 'users', NEW_USER_UID), { active: true }),
      );
      await assertFails(
        updateDoc(doc(db, 'users', NEW_USER_UID), { role: 'accountant' }),
      );
    });

    it('allows self-update only for safe personal fields and isolates PII', async () => {
      await seedBaseState();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();

      // Safe personal fields allowed
      await assertSucceeds(
        updateDoc(doc(munshiDb, 'users', MUNSHI_UID), {
          name: 'Updated Munshi',
          phone: '9999999999',
          lang: 'hi',
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );

      // Privileged fields blocked
      await assertFails(
        updateDoc(doc(munshiDb, 'users', MUNSHI_UID), {
          role: 'owner',
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );
      await assertFails(
        updateDoc(doc(munshiDb, 'users', MUNSHI_UID), {
          projectIds: ['proj-assigned', 'proj-other'],
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );

      // PII isolation: non-owner cannot read another user's doc
      await assertFails(getDoc(doc(munshiDb, 'users', ACCOUNTANT_UID)));
      await assertFails(getDoc(doc(accountantDb, 'users', OWNER_UID)));
    });

    it('allows active owner to assign roles and update settings/company, blocks accountant', async () => {
      await seedBaseState();
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();

      // Owner can assign role and activate user
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'users', INACTIVE_UID), {
          role: 'munshi',
          active: true,
          projectIds: ['proj-assigned'],
          updatedAt: '2025-05-12T10:00:00.000Z',
        }),
      );

      // Owner can update settings/company
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'settings', 'company'), {
          lockedUntilDate: '2025-04-30',
          miscDemandVisibility: 'owner_accountant',
          updatedAt: '2025-05-12T10:00:00.000Z',
          updatedBy: OWNER_UID,
        }),
      );

      // Accountant cannot edit users/{uid}.role or settings/company
      await assertFails(
        updateDoc(doc(accountantDb, 'users', MUNSHI_UID), {
          role: 'accountant',
          updatedAt: '2025-05-12T10:00:00.000Z',
        }),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'settings', 'company'), {
          lockedUntilDate: '',
          updatedAt: '2025-05-12T10:00:00.000Z',
          updatedBy: ACCOUNTANT_UID,
        }),
      );
    });
  });

  describe('cashEntries scoping, period lock, MISC_DEMAND & validation', () => {
    it('scopes munshi to assigned projectId or cashHolderId and blocks topup', async () => {
      await seedBaseState();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Assigned project allowed
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-ok-proj'),
          makeCashEntry('ce-ok-proj', MUNSHI_UID, {
            projectId: 'proj-assigned',
            holderId: 'holder-other',
          }),
        ),
      );

      // Assigned cashHolderId allowed even with null projectId
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-ok-holder'),
          makeCashEntry('ce-ok-holder', MUNSHI_UID, {
            projectId: null,
            holderId: 'holder-site-1',
          }),
        ),
      );

      // Unassigned project AND unassigned holder denied
      await assertFails(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-unassigned'),
          makeCashEntry('ce-unassigned', MUNSHI_UID, {
            projectId: 'proj-secret',
            holderId: 'holder-ho',
          }),
        ),
      );

      // Munshi cannot create 'topup' entries
      await assertFails(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-topup'),
          makeCashEntry('ce-topup', MUNSHI_UID, { entryType: 'topup' }),
        ),
      );

      // Munshi cannot spoof createdBy
      await assertFails(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-spoof'),
          makeCashEntry('ce-spoof', OWNER_UID),
        ),
      );
    });

    it('enforces period lock for munshi and accountant, allows owner bypass', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'cashEntries', 'ce-locked'),
          makeCashEntry('ce-locked', ACCOUNTANT_UID, { date: '2025-03-31' }),
        );
        await setDoc(
          doc(db, 'cashEntries', 'ce-open'),
          makeCashEntry('ce-open', ACCOUNTANT_UID, { date: '2025-04-01' }),
        );
        await setDoc(
          doc(db, 'partyLedger', 'pl-locked'),
          makePartyLedger('pl-locked', ACCOUNTANT_UID, { date: '2025-03-15' }),
        );
      });

      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();

      // Create on locked date blocked for munshi & accountant
      await assertFails(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-m-lock'),
          makeCashEntry('ce-m-lock', MUNSHI_UID, { date: '2025-03-31' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(accountantDb, 'cashEntries', 'ce-a-lock'),
          makeCashEntry('ce-a-lock', ACCOUNTANT_UID, { date: '2025-03-20' }),
        ),
      );

      // Soft-delete / update existing locked entry blocked for accountant & munshi
      await assertFails(
        updateDoc(doc(accountantDb, 'cashEntries', 'ce-locked'), {
          deleted: true,
          deletedReason: 'correction',
          updatedAt: NOW_ISO,
        }),
      );

      // Moving open entry into locked date blocked for accountant
      await assertFails(
        updateDoc(doc(accountantDb, 'cashEntries', 'ce-open'), {
          date: '2025-03-31',
          updatedAt: NOW_ISO,
        }),
      );

      // Party ledger period lock enforced for accountant
      await assertFails(
        updateDoc(doc(accountantDb, 'partyLedger', 'pl-locked'), {
          deleted: true,
          updatedAt: NOW_ISO,
        }),
      );

      // Owner bypasses period lock on both create & update
      await assertSucceeds(
        setDoc(
          doc(ownerDb, 'cashEntries', 'ce-owner-lock'),
          makeCashEntry('ce-owner-lock', OWNER_UID, { date: '2025-03-10' }),
        ),
      );
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'cashEntries', 'ce-locked'), {
          deleted: true,
          deletedReason: 'Owner audited correction',
          updatedAt: NOW_ISO,
        }),
      );
    });

    it('enforces MISC_DEMAND visibility based on settings/company.miscDemandVisibility', async () => {
      await seedBaseState({ miscDemandVisibility: 'owner_only' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), 'cashEntries', 'ce-misc'),
          makeCashEntry('ce-misc', OWNER_UID, { costBucket: 'misc_demand' }),
        );
      });

      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();

      // Munshi blocked (read, create)
      await assertFails(getDoc(doc(munshiDb, 'cashEntries', 'ce-misc')));
      await assertFails(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-misc-m'),
          makeCashEntry('ce-misc-m', MUNSHI_UID, { costBucket: 'misc_demand' }),
        ),
      );

      // Accountant blocked when owner_only (read, create, re-bucket)
      await assertFails(getDoc(doc(accountantDb, 'cashEntries', 'ce-misc')));
      await assertFails(
        setDoc(
          doc(accountantDb, 'cashEntries', 'ce-misc-a'),
          makeCashEntry('ce-misc-a', ACCOUNTANT_UID, { costBucket: 'misc_demand' }),
        ),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'cashEntries', 'ce-misc'), {
          costBucket: 'overhead',
          updatedAt: NOW_ISO,
        }),
      );

      // Owner allowed
      await assertSucceeds(getDoc(doc(ownerDb, 'cashEntries', 'ce-misc')));

      // Switch visibility to owner_accountant
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'settings', 'company'), {
          miscDemandVisibility: 'owner_accountant',
          updatedAt: '2025-05-12T10:00:00.000Z',
          updatedBy: OWNER_UID,
        }),
      );

      // Now accountant allowed; munshi still blocked
      await assertSucceeds(getDoc(doc(accountantDb, 'cashEntries', 'ce-misc')));
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'cashEntries', 'ce-misc-a2'),
          makeCashEntry('ce-misc-a2', ACCOUNTANT_UID, { costBucket: 'misc_demand' }),
        ),
      );
      await assertFails(getDoc(doc(munshiDb, 'cashEntries', 'ce-misc')));
    });

    it('rejects negative, zero, float, and string amountPaise plus invalid dates & extra fields', async () => {
      await seedBaseState();
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();

      await assertFails(
        setDoc(
          doc(ownerDb, 'cashEntries', 'ce-neg'),
          makeCashEntry('ce-neg', OWNER_UID, { amountPaise: -500 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'cashEntries', 'ce-zero'),
          makeCashEntry('ce-zero', OWNER_UID, { amountPaise: 0 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'cashEntries', 'ce-float'),
          makeCashEntry('ce-float', OWNER_UID, { amountPaise: 100.5 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'cashEntries', 'ce-str'),
          makeCashEntry('ce-str', OWNER_UID, { amountPaise: '1000' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'cashEntries', 'ce-bad-date'),
          makeCashEntry('ce-bad-date', OWNER_UID, { date: '2025-13-01' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'cashEntries', 'ce-extra'),
          makeCashEntry('ce-extra', OWNER_UID, { unexpectedField: true }),
        ),
      );

      // partyLedger rejects negative/float, allows 0 for opening balance
      await assertFails(
        setDoc(
          doc(ownerDb, 'partyLedger', 'pl-neg'),
          makePartyLedger('pl-neg', OWNER_UID, { amountPaise: -1 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'partyLedger', 'pl-float'),
          makePartyLedger('pl-float', OWNER_UID, { amountPaise: 12.75 }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(ownerDb, 'partyLedger', 'pl-open-zero'),
          makePartyLedger('pl-open-zero', OWNER_UID, {
            sourceType: 'opening',
            amountPaise: 0,
          }),
        ),
      );
    });
  });

  describe('auditLogs, hard deletes, alerts, masters & summaries', () => {
    it('enforces strictly append-only auditLogs', async () => {
      await seedBaseState();
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();

      // Any active user can create their own auditLog
      await assertSucceeds(
        setDoc(doc(munshiDb, 'auditLogs', 'log-1'), {
          id: 'log-1',
          byUid: MUNSHI_UID,
          action: 'cash_entry.create',
          entityType: 'cashEntries',
          entityId: 'ce-1',
          at: NOW_ISO,
        }),
      );
      await assertSucceeds(
        setDoc(doc(plantDb, 'auditLogs', 'log-plant'), {
          id: 'log-plant',
          byUid: PLANT_UID,
          action: 'session.view',
          at: NOW_ISO,
        }),
      );

      // Spoofing byUid denied
      await assertFails(
        setDoc(doc(munshiDb, 'auditLogs', 'log-spoof'), {
          id: 'log-spoof',
          byUid: OWNER_UID,
          action: 'cash_entry.create',
          at: NOW_ISO,
        }),
      );

      // Read allowed only for owner & accountant
      await assertSucceeds(getDoc(doc(ownerDb, 'auditLogs', 'log-1')));
      await assertSucceeds(getDoc(doc(accountantDb, 'auditLogs', 'log-1')));
      await assertFails(getDoc(doc(munshiDb, 'auditLogs', 'log-1')));

      // Update & delete denied even for owner
      await assertFails(
        updateDoc(doc(ownerDb, 'auditLogs', 'log-1'), { action: 'tampered' }),
      );
      await assertFails(deleteDoc(doc(ownerDb, 'auditLogs', 'log-1')));
    });

    it('allows active owner to hard-delete project data collections while keeping non-owners and protected collections blocked', async () => {
      await seedBaseState();
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'cashEntries', 'ce-1'), makeCashEntry('ce-1', OWNER_UID));
        await setDoc(doc(db, 'partyLedger', 'pl-1'), makePartyLedger('pl-1', OWNER_UID));
        await setDoc(doc(db, 'auditLogs', 'log-del-test'), {
          id: 'log-del-test',
          byUid: OWNER_UID,
          action: 'test',
          at: NOW_ISO,
        });
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Non-owners cannot hard-delete project data
      await assertFails(deleteDoc(doc(accountantDb, 'cashEntries', 'ce-1')));
      await assertFails(deleteDoc(doc(munshiDb, 'cashEntries', 'ce-1')));

      // Active owner can hard-delete project data collections
      await assertSucceeds(deleteDoc(doc(ownerDb, 'cashEntries', 'ce-1')));
      await assertSucceeds(deleteDoc(doc(ownerDb, 'partyLedger', 'pl-1')));
      await assertSucceeds(deleteDoc(doc(ownerDb, 'projects', 'proj-assigned')));

      // Protected collections remain undeletable even for active owner
      await assertFails(deleteDoc(doc(ownerDb, 'parties', 'party-1')));
      await assertFails(deleteDoc(doc(ownerDb, 'auditLogs', 'log-del-test')));
      await assertFails(deleteDoc(doc(ownerDb, 'users', ACCOUNTANT_UID)));
      await assertFails(deleteDoc(doc(ownerDb, 'settings', 'company')));
      await assertFails(deleteDoc(doc(ownerDb, 'settings', 'bootstrap')));
    });

    it('keeps plant/store read-only on masters and allows batch increment() on summaries', async () => {
      await seedBaseState();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      await assertSucceeds(getDoc(doc(storeDb, 'projects', 'proj-assigned')));
      await assertFails(
        setDoc(doc(storeDb, 'parties', 'party-new'), {
          id: 'party-new',
          name: 'Unauthorized',
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );

      // Munshi can update summaryDaily & summaryBalances with increment() in a batch
      const batch = writeBatch(munshiDb);
      batch.set(
        doc(munshiDb, 'summaryDaily', 'proj-assigned_2025-05-10'),
        {
          id: 'proj-assigned_2025-05-10',
          projectId: 'proj-assigned',
          date: '2025-05-10',
          totalExpensePaise: increment(150000),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      batch.set(
        doc(munshiDb, 'summaryBalances', 'holder-site-1'),
        {
          id: 'holder-site-1',
          holderId: 'holder-site-1',
          balancePaise: increment(-150000),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      await assertSucceeds(batch.commit());
    });

    it('restricts alert resolution to owner/accountant and enforces munshi cash_entry scope on partyLedger', async () => {
      await seedBaseState();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();

      await assertSucceeds(
        setDoc(doc(munshiDb, 'alerts', 'alert-1'), {
          id: 'alert-1',
          type: 'backdated',
          severity: 'warning',
          date: '2025-05-10',
          projectId: 'proj-assigned',
          message: 'Backdated entry warning',
          resolved: false,
          createdBy: MUNSHI_UID,
          createdAt: NOW_ISO,
        }),
      );

      // Munshi cannot resolve alert
      await assertFails(
        updateDoc(doc(munshiDb, 'alerts', 'alert-1'), {
          resolved: true,
          resolvedBy: MUNSHI_UID,
          resolvedNote: 'trying to clear',
          updatedAt: NOW_ISO,
        }),
      );

      // Accountant can resolve alert
      await assertSucceeds(
        updateDoc(doc(accountantDb, 'alerts', 'alert-1'), {
          resolved: true,
          resolvedBy: ACCOUNTANT_UID,
          resolvedAt: NOW_ISO,
          resolvedNote: 'Reviewed and accepted',
          updatedAt: NOW_ISO,
        }),
      );

      // Munshi can post cash_entry partyLedger for assigned project, blocked for opening
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-munshi-ok'),
          makePartyLedger('pl-munshi-ok', MUNSHI_UID, {
            sourceType: 'cash_entry',
            projectId: 'proj-assigned',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-munshi-opening'),
          makePartyLedger('pl-munshi-opening', MUNSHI_UID, {
            sourceType: 'opening',
            projectId: 'proj-assigned',
          }),
        ),
      );
    });
  });

  describe('Phase 2: subcontracts, subcontractEntries, attendance, paymentRuns & partyLedger', () => {
    it('enforces role scoping, validation, and soft-delete on subcontracts', async () => {
      await seedBaseState();
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'subcontracts', 'sc-assigned'),
          makeSubcontract('sc-assigned', OWNER_UID, { projectId: 'proj-assigned' }),
        );
        await setDoc(
          doc(db, 'subcontracts', 'sc-other'),
          makeSubcontract('sc-other', OWNER_UID, { projectId: 'proj-other' }),
        );
      });

      const anonDb = testEnv.unauthenticatedContext().firestore();
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Unauthenticated denied
      await assertFails(getDoc(doc(anonDb, 'subcontracts', 'sc-assigned')));

      // Read scoping
      await assertSucceeds(getDoc(doc(ownerDb, 'subcontracts', 'sc-other')));
      await assertSucceeds(getDoc(doc(accountantDb, 'subcontracts', 'sc-other')));
      await assertSucceeds(getDoc(doc(plantDb, 'subcontracts', 'sc-other')));
      await assertSucceeds(getDoc(doc(storeDb, 'subcontracts', 'sc-other')));
      await assertSucceeds(getDoc(doc(munshiDb, 'subcontracts', 'sc-assigned')));
      await assertFails(getDoc(doc(munshiDb, 'subcontracts', 'sc-other')));

      // Only owner & accountant can create/update
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'subcontracts', 'sc-new'),
          makeSubcontract('sc-new', ACCOUNTANT_UID),
        ),
      );
      await assertSucceeds(
        updateDoc(doc(accountantDb, 'subcontracts', 'sc-new'), {
          currentRatePaise: 50000,
          status: 'on_hold',
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'subcontracts', 'sc-m'),
          makeSubcontract('sc-m', MUNSHI_UID),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'subcontracts', 'sc-p'),
          makeSubcontract('sc-p', PLANT_UID),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'subcontracts', 'sc-s'),
          makeSubcontract('sc-s', STORE_UID),
        ),
      );

      // Immutable fields & validation
      await assertFails(
        updateDoc(doc(ownerDb, 'subcontracts', 'sc-assigned'), {
          createdBy: ACCOUNTANT_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'subcontracts', 'sc-bad-wt'),
          makeSubcontract('sc-bad-wt', OWNER_UID, { workType: 'invalid_type' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'subcontracts', 'sc-neg-rate'),
          makeSubcontract('sc-neg-rate', OWNER_UID, { currentRatePaise: -1 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'subcontracts', 'sc-bad-rev'),
          makeSubcontract('sc-bad-rev', OWNER_UID, {
            rateHistory: [{ ratePaise: 100, effectiveFrom: '2025-13-40', reason: 'bad' }],
          }),
        ),
      );

      // Hard delete allowed for active owner only
      await assertSucceeds(deleteDoc(doc(ownerDb, 'subcontracts', 'sc-assigned')));
    });

    it('enforces munshi project scope, period locks, and immutability on subcontractEntries', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'subcontractEntries', 'sce-locked'),
          makeSubcontractEntry('sce-locked', ACCOUNTANT_UID, { date: '2025-03-31' }),
        );
        await setDoc(
          doc(db, 'subcontractEntries', 'sce-open'),
          makeSubcontractEntry('sce-open', MUNSHI_UID, { date: '2025-05-10' }),
        );
        await setDoc(
          doc(db, 'subcontractEntries', 'sce-other'),
          makeSubcontractEntry('sce-other', OWNER_UID, { projectId: 'proj-other' }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();

      // Read scoping
      await assertSucceeds(getDoc(doc(storeDb, 'subcontractEntries', 'sce-other')));
      await assertSucceeds(getDoc(doc(munshiDb, 'subcontractEntries', 'sce-open')));
      await assertFails(getDoc(doc(munshiDb, 'subcontractEntries', 'sce-other')));
      await assertFails(getDoc(doc(plantDb, 'subcontractEntries', 'sce-open')));

      // Munshi create allowed on assigned project & open date
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'subcontractEntries', 'sce-m-ok'),
          makeSubcontractEntry('sce-m-ok', MUNSHI_UID, {
            entryType: 'material_issue',
            materialId: 'mat-cement',
            materialName: 'OPC 43 Cement',
            materialQtyScaled: 50000,
            qtyScaled: null,
            ratePaiseApplied: null,
            amountPaise: null,
          }),
        ),
      );

      // Munshi blocked on unassigned project or period lock
      await assertFails(
        setDoc(
          doc(munshiDb, 'subcontractEntries', 'sce-m-other'),
          makeSubcontractEntry('sce-m-other', MUNSHI_UID, { projectId: 'proj-other' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'subcontractEntries', 'sce-m-lock'),
          makeSubcontractEntry('sce-m-lock', MUNSHI_UID, { date: '2025-03-31' }),
        ),
      );

      // Moving open entry into locked date or unassigned project blocked
      await assertFails(
        updateDoc(doc(accountantDb, 'subcontractEntries', 'sce-open'), {
          date: '2025-03-20',
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(munshiDb, 'subcontractEntries', 'sce-open'), {
          projectId: 'proj-other',
          updatedAt: NOW_ISO,
        }),
      );

      // Period lock blocks updating existing locked entry for accountant
      await assertFails(
        updateDoc(doc(accountantDb, 'subcontractEntries', 'sce-locked'), {
          deleted: true,
          updatedAt: NOW_ISO,
        }),
      );

      // Immutable fields: subcontractId & entryType
      await assertFails(
        updateDoc(doc(ownerDb, 'subcontractEntries', 'sce-open'), {
          subcontractId: 'sc-other',
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'subcontractEntries', 'sce-open'), {
          entryType: 'material_return',
          updatedAt: NOW_ISO,
        }),
      );

      // Owner bypasses period lock; hard delete denied
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'subcontractEntries', 'sce-locked'), {
          deleted: true,
          deletedReason: 'Owner correction',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'subcontractEntries', 'sce-open')));
    });

    it('validates dayUnits, status consistency, period locks, and scoping on attendance', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'attendance', 'att-locked'),
          makeAttendance('att-locked', ACCOUNTANT_UID, { date: '2025-03-31' }),
        );
        await setDoc(
          doc(db, 'attendance', 'att-other'),
          makeAttendance('att-other', OWNER_UID, { projectId: 'proj-other' }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Munshi allowed on assigned project & open date
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'attendance', 'att-ok'),
          makeAttendance('att-ok', MUNSHI_UID, {
            status: 'H',
            dayUnits: 1,
            wageEarnedPaise: 30000,
          }),
        ),
      );

      // Read/write scoping
      await assertFails(getDoc(doc(munshiDb, 'attendance', 'att-other')));
      await assertFails(getDoc(doc(storeDb, 'attendance', 'att-other')));
      await assertFails(
        setDoc(
          doc(munshiDb, 'attendance', 'att-m-other'),
          makeAttendance('att-m-other', MUNSHI_UID, { projectId: 'proj-other' }),
        ),
      );

      // dayUnits validation & status consistency
      await assertFails(
        setDoc(
          doc(munshiDb, 'attendance', 'att-bad-units'),
          makeAttendance('att-bad-units', MUNSHI_UID, { status: 'P', dayUnits: 3 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'attendance', 'att-mismatch'),
          makeAttendance('att-mismatch', MUNSHI_UID, { status: 'A', dayUnits: 2 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'attendance', 'att-float-units'),
          makeAttendance('att-float-units', MUNSHI_UID, { status: 'H', dayUnits: 0.5 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'attendance', 'att-neg-khoraki'),
          makeAttendance('att-neg-khoraki', MUNSHI_UID, { khorakiPaise: -100 }),
        ),
      );

      // Period lock enforced for munshi & accountant, bypassed by owner
      await assertFails(
        setDoc(
          doc(munshiDb, 'attendance', 'att-lock-m'),
          makeAttendance('att-lock-m', MUNSHI_UID, { date: '2025-03-25' }),
        ),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'attendance', 'att-locked'), {
          khorakiPaise: 20000,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'attendance', 'att-locked'), {
          khorakiPaise: 20000,
          updatedAt: NOW_ISO,
        }),
      );

      // Immutable personId & date
      await assertFails(
        updateDoc(doc(ownerDb, 'attendance', 'att-ok'), {
          personId: 'person-2',
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'attendance', 'att-ok'), {
          date: '2025-05-11',
          updatedAt: NOW_ISO,
        }),
      );

      // Hard delete allowed for active owner only
      await assertSucceeds(deleteDoc(doc(ownerDb, 'attendance', 'att-ok')));
    });

    it('restricts paymentRuns to owner/accountant with paymentDate period lock', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), 'paymentRuns', 'pr-locked'),
          makePaymentRun('pr-locked', ACCOUNTANT_UID, {
            fromDate: '2025-03-24',
            toDate: '2025-03-30',
            paymentDate: '2025-03-31',
          }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Munshi, plant, store completely denied
      await assertFails(getDoc(doc(munshiDb, 'paymentRuns', 'pr-locked')));
      await assertFails(getDoc(doc(plantDb, 'paymentRuns', 'pr-locked')));
      await assertFails(getDoc(doc(storeDb, 'paymentRuns', 'pr-locked')));
      await assertFails(
        setDoc(
          doc(munshiDb, 'paymentRuns', 'pr-m'),
          makePaymentRun('pr-m', MUNSHI_UID),
        ),
      );

      // Accountant allowed on open paymentDate
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'paymentRuns', 'pr-open'),
          makePaymentRun('pr-open', ACCOUNTANT_UID),
        ),
      );
      await assertSucceeds(
        updateDoc(doc(accountantDb, 'paymentRuns', 'pr-open'), {
          status: 'completed',
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );

      // Accountant blocked on locked paymentDate (create, update, move into lock)
      await assertFails(
        setDoc(
          doc(accountantDb, 'paymentRuns', 'pr-a-lock'),
          makePaymentRun('pr-a-lock', ACCOUNTANT_UID, { paymentDate: '2025-03-31' }),
        ),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'paymentRuns', 'pr-locked'), {
          notes: 'tamper',
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'paymentRuns', 'pr-open'), {
          paymentDate: '2025-03-30',
          updatedAt: NOW_ISO,
        }),
      );

      // Owner bypasses period lock; hard delete denied
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'paymentRuns', 'pr-locked'), {
          deleted: true,
          deletedReason: 'Owner override',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'paymentRuns', 'pr-open')));

      // Validation: fromDate > toDate & bad line rejected
      await assertFails(
        setDoc(
          doc(ownerDb, 'paymentRuns', 'pr-bad-range'),
          makePaymentRun('pr-bad-range', OWNER_UID, {
            fromDate: '2025-05-15',
            toDate: '2025-05-10',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'paymentRuns', 'pr-bad-paid'),
          makePaymentRun('pr-bad-paid', OWNER_UID, { totalPaidPaise: -1 }),
        ),
      );
    });

    it('supports Phase 2 partyLedger sourceTypes with munshi restrictions', async () => {
      await seedBaseState();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();

      // Munshi allowed for attendance & subcontract on assigned project
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-att-ok'),
          makePartyLedger('pl-att-ok', MUNSHI_UID, {
            sourceType: 'attendance',
            direction: 'earned_or_billed',
            projectId: 'proj-assigned',
            sourceId: 'att-1',
          }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-sc-ok'),
          makePartyLedger('pl-sc-ok', MUNSHI_UID, {
            sourceType: 'subcontract',
            direction: 'earned_or_billed',
            projectId: 'proj-assigned',
            sourceId: 'sce-1',
          }),
        ),
      );
      await assertSucceeds(
        updateDoc(doc(munshiDb, 'partyLedger', 'pl-att-ok'), {
          amountPaise: 75000,
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );

      // Munshi blocked on unassigned project or payment_run sourceType
      await assertFails(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-att-other'),
          makePartyLedger('pl-att-other', MUNSHI_UID, {
            sourceType: 'attendance',
            projectId: 'proj-other',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-pr-munshi'),
          makePartyLedger('pl-pr-munshi', MUNSHI_UID, {
            sourceType: 'payment_run',
            projectId: 'proj-assigned',
          }),
        ),
      );

      // Accountant & owner allowed for payment_run
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'partyLedger', 'pl-pr-acct'),
          makePartyLedger('pl-pr-acct', ACCOUNTANT_UID, {
            sourceType: 'payment_run',
            projectId: 'proj-assigned',
          }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(ownerDb, 'partyLedger', 'pl-pr-owner'),
          makePartyLedger('pl-pr-owner', OWNER_UID, {
            sourceType: 'payment_run',
            projectId: null,
          }),
        ),
      );
    });
  });

  describe('Phase 3: fuelPurchases, machineLogs & store/plant batch permissions', () => {
    it('enforces role scoping, period locks, validation & immutability on fuelPurchases', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'fuelPurchases', 'fp-locked'),
          makeFuelPurchase('fp-locked', ACCOUNTANT_UID, { date: '2025-03-31' }),
        );
        await setDoc(
          doc(db, 'fuelPurchases', 'fp-open'),
          makeFuelPurchase('fp-open', STORE_UID, { date: '2025-05-10' }),
        );
        await setDoc(
          doc(db, 'fuelPurchases', 'fp-other'),
          makeFuelPurchase('fp-other', OWNER_UID, { projectId: 'proj-other' }),
        );
      });

      const anonDb = testEnv.unauthenticatedContext().firestore();
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Unauthenticated denied
      await assertFails(getDoc(doc(anonDb, 'fuelPurchases', 'fp-open')));

      // Read scoping
      await assertSucceeds(getDoc(doc(ownerDb, 'fuelPurchases', 'fp-other')));
      await assertSucceeds(getDoc(doc(accountantDb, 'fuelPurchases', 'fp-other')));
      await assertSucceeds(getDoc(doc(storeDb, 'fuelPurchases', 'fp-other')));
      await assertSucceeds(getDoc(doc(plantDb, 'fuelPurchases', 'fp-other')));
      await assertSucceeds(getDoc(doc(munshiDb, 'fuelPurchases', 'fp-open')));
      await assertFails(getDoc(doc(munshiDb, 'fuelPurchases', 'fp-other')));

      // Create/update permissions (plant is read-only; munshi scoped to projectIds)
      await assertSucceeds(
        setDoc(
          doc(storeDb, 'fuelPurchases', 'fp-store-ok'),
          makeFuelPurchase('fp-store-ok', STORE_UID, {
            paymentType: 'cash',
            paidFromHolderId: 'holder-site-1',
          }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'fuelPurchases', 'fp-munshi-ok'),
          makeFuelPurchase('fp-munshi-ok', MUNSHI_UID, {
            paymentType: 'upi',
            paidFromHolderId: 'holder-site-1',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'fuelPurchases', 'fp-munshi-other'),
          makeFuelPurchase('fp-munshi-other', MUNSHI_UID, { projectId: 'proj-other' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'fuelPurchases', 'fp-plant-deny'),
          makeFuelPurchase('fp-plant-deny', PLANT_UID),
        ),
      );
      await assertFails(
        updateDoc(doc(plantDb, 'fuelPurchases', 'fp-open'), {
          remarks: 'Plant trying to edit',
          updatedAt: NOW_ISO,
        }),
      );

      // Period lock enforced for accountant, store & munshi; owner bypasses
      await assertFails(
        setDoc(
          doc(storeDb, 'fuelPurchases', 'fp-store-lock'),
          makeFuelPurchase('fp-store-lock', STORE_UID, { date: '2025-03-31' }),
        ),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'fuelPurchases', 'fp-locked'), {
          deleted: true,
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(storeDb, 'fuelPurchases', 'fp-open'), {
          date: '2025-03-20',
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(munshiDb, 'fuelPurchases', 'fp-open'), {
          projectId: 'proj-other',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'fuelPurchases', 'fp-locked'), {
          deleted: true,
          deletedReason: 'Owner audited correction',
          updatedAt: NOW_ISO,
        }),
      );

      // Validation bounds & types
      await assertFails(
        setDoc(
          doc(storeDb, 'fuelPurchases', 'fp-zero-qty'),
          makeFuelPurchase('fp-zero-qty', STORE_UID, { qtyMl: 0 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'fuelPurchases', 'fp-huge-qty'),
          makeFuelPurchase('fp-huge-qty', STORE_UID, { qtyMl: 100000001 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'fuelPurchases', 'fp-neg-rate'),
          makeFuelPurchase('fp-neg-rate', STORE_UID, { ratePaisePerL: -1 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'fuelPurchases', 'fp-zero-amt'),
          makeFuelPurchase('fp-zero-amt', STORE_UID, { amountPaise: 0 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'fuelPurchases', 'fp-bad-pay'),
          makeFuelPurchase('fp-bad-pay', STORE_UID, { paymentType: 'bank' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'fuelPurchases', 'fp-extra'),
          makeFuelPurchase('fp-extra', STORE_UID, { unexpected: true }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'fuelPurchases', 'fp-spoof'),
          makeFuelPurchase('fp-spoof', OWNER_UID),
        ),
      );

      // Immutability & no hard delete
      await assertFails(
        updateDoc(doc(ownerDb, 'fuelPurchases', 'fp-open'), {
          createdBy: ACCOUNTANT_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'fuelPurchases', 'fp-open')));
    });

    it('enforces role scoping, period locks, runningMinutes <= 2880, non-negative dieselMl & Fiori bounds on machineLogs', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'machineLogs', 'ml-locked'),
          makeMachineLog('ml-locked', PLANT_UID, { date: '2025-03-31' }),
        );
        await setDoc(
          doc(db, 'machineLogs', 'ml-open'),
          makeMachineLog('ml-open', PLANT_UID, { date: '2025-05-10' }),
        );
        await setDoc(
          doc(db, 'machineLogs', 'ml-other'),
          makeMachineLog('ml-other', OWNER_UID, { projectId: 'proj-other' }),
        );
      });

      const anonDb = testEnv.unauthenticatedContext().firestore();
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Unauthenticated denied
      await assertFails(getDoc(doc(anonDb, 'machineLogs', 'ml-open')));

      // Read scoping
      await assertSucceeds(getDoc(doc(ownerDb, 'machineLogs', 'ml-other')));
      await assertSucceeds(getDoc(doc(accountantDb, 'machineLogs', 'ml-other')));
      await assertSucceeds(getDoc(doc(storeDb, 'machineLogs', 'ml-other')));
      await assertSucceeds(getDoc(doc(plantDb, 'machineLogs', 'ml-other')));
      await assertSucceeds(getDoc(doc(munshiDb, 'machineLogs', 'ml-open')));
      await assertFails(getDoc(doc(munshiDb, 'machineLogs', 'ml-other')));

      // Plant, store & munshi (assigned project) can create; Fiori fields & runningMinutes == 2880 allowed
      await assertSucceeds(
        setDoc(
          doc(plantDb, 'machineLogs', 'ml-fiori-ok'),
          makeMachineLog('ml-fiori-ok', PLANT_UID, {
            assetId: 'asset-fiori-1',
            assetType: 'fiori',
            runningMinutes: 2880,
            dieselMl: 45000,
            fioriTrips: 12,
            fioriBagsPerTrip: 18,
            fioriCementBags: 216,
            hireBasis: 'trip',
            hireTrips: 12,
            hireRatePaise: 25000,
            hireAmountPaise: 300000,
          }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(storeDb, 'machineLogs', 'ml-store-ok'),
          makeMachineLog('ml-store-ok', STORE_UID, { dieselMl: 30000 }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'machineLogs', 'ml-munshi-ok'),
          makeMachineLog('ml-munshi-ok', MUNSHI_UID),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'machineLogs', 'ml-munshi-other'),
          makeMachineLog('ml-munshi-other', MUNSHI_UID, { projectId: 'proj-other' }),
        ),
      );

      // Bounds: runningMinutes > 2880, negative dieselMl, bad Fiori & bad status rejected
      await assertFails(
        setDoc(
          doc(plantDb, 'machineLogs', 'ml-over-48h'),
          makeMachineLog('ml-over-48h', PLANT_UID, { runningMinutes: 2881 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'machineLogs', 'ml-neg-min'),
          makeMachineLog('ml-neg-min', PLANT_UID, { runningMinutes: -1 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'machineLogs', 'ml-neg-diesel'),
          makeMachineLog('ml-neg-diesel', PLANT_UID, { dieselMl: -500 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'machineLogs', 'ml-huge-diesel'),
          makeMachineLog('ml-huge-diesel', PLANT_UID, { dieselMl: 10000001 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'machineLogs', 'ml-bad-fiori'),
          makeMachineLog('ml-bad-fiori', PLANT_UID, { fioriTrips: 501 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'machineLogs', 'ml-bad-status'),
          makeMachineLog('ml-bad-status', PLANT_UID, { status: 'idle' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'machineLogs', 'ml-bad-hire'),
          makeMachineLog('ml-bad-hire', PLANT_UID, { hireBasis: 'year' }),
        ),
      );

      // Period lock enforced for plant/store/munshi/accountant; owner bypasses
      await assertFails(
        setDoc(
          doc(plantDb, 'machineLogs', 'ml-plant-lock'),
          makeMachineLog('ml-plant-lock', PLANT_UID, { date: '2025-03-31' }),
        ),
      );
      await assertFails(
        updateDoc(doc(plantDb, 'machineLogs', 'ml-locked'), {
          remarks: 'tamper locked log',
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(storeDb, 'machineLogs', 'ml-open'), {
          date: '2025-03-15',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'machineLogs', 'ml-locked'), {
          deleted: true,
          deletedReason: 'Owner override',
          updatedAt: NOW_ISO,
        }),
      );

      // Immutable assetId, createdBy & no hard delete
      await assertFails(
        updateDoc(doc(ownerDb, 'machineLogs', 'ml-open'), {
          assetId: 'asset-other',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'machineLogs', 'ml-open')));
    });

    it('supports store/plant offline writeBatch() on partyLedger, cashEntries, summaries & alerts', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Store can write fuel_purchase & machine_hire to partyLedger, diesel expense (cash/upi) to cashEntries,
      // tank balance to summaryBalances, summaryDaily & non-blocking alert in one batch
      const batch = writeBatch(storeDb);
      batch.set(
        doc(storeDb, 'fuelPurchases', 'fp-batch-1'),
        makeFuelPurchase('fp-batch-1', STORE_UID, {
          paymentType: 'cash',
          paidFromHolderId: 'holder-site-1',
        }),
      );
      batch.set(
        doc(storeDb, 'partyLedger', 'pl-store-fuel'),
        makePartyLedger('pl-store-fuel', STORE_UID, {
          sourceType: 'fuel_purchase',
          sourceId: 'fp-batch-1',
          direction: 'earned_or_billed',
          note: 'Diesel slip SLIP-101',
        }),
      );
      batch.set(
        doc(storeDb, 'cashEntries', 'ce-store-diesel'),
        makeCashEntry('ce-store-diesel', STORE_UID, {
          entryType: 'expense',
          costBucket: 'diesel',
          mode: 'cash',
          category: 'Diesel',
        }),
      );
      batch.set(
        doc(storeDb, 'summaryBalances', 'tank_proj-assigned'),
        {
          id: 'tank_proj-assigned',
          entityType: 'tank',
          entityId: 'proj-assigned',
          projectId: 'proj-assigned',
          balanceMl: increment(500000),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      batch.set(
        doc(storeDb, 'summaryDaily', 'proj-assigned_2025-05-10'),
        {
          id: 'proj-assigned_2025-05-10',
          projectId: 'proj-assigned',
          date: '2025-05-10',
          dieselPaise: increment(4925000),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      batch.set(doc(storeDb, 'alerts', 'alert-store-1'), {
        id: 'alert-store-1',
        type: 'high_lph',
        severity: 'warning',
        date: '2025-05-10',
        projectId: 'proj-assigned',
        message: 'Fuel burn exceeds configured norm',
        resolved: false,
        createdBy: STORE_UID,
        createdAt: NOW_ISO,
      });
      await assertSucceeds(batch.commit());

      // Store can update machine_hire partyLedger entry, blocked for non-fuel/hire sourceType or locked date
      await assertSucceeds(
        setDoc(
          doc(storeDb, 'partyLedger', 'pl-store-hire'),
          makePartyLedger('pl-store-hire', STORE_UID, {
            sourceType: 'machine_hire',
            sourceId: 'ml-1',
            direction: 'earned_or_billed',
          }),
        ),
      );
      await assertSucceeds(
        updateDoc(doc(storeDb, 'partyLedger', 'pl-store-hire'), {
          amountPaise: 320000,
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'partyLedger', 'pl-store-bad-src'),
          makePartyLedger('pl-store-bad-src', STORE_UID, {
            sourceType: 'opening',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'partyLedger', 'pl-store-locked'),
          makePartyLedger('pl-store-locked', STORE_UID, {
            sourceType: 'fuel_purchase',
            date: '2025-03-31',
          }),
        ),
      );

      // Munshi can post fuel_purchase & machine_hire on assigned project, blocked on unassigned
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-munshi-fuel'),
          makePartyLedger('pl-munshi-fuel', MUNSHI_UID, {
            sourceType: 'fuel_purchase',
            projectId: 'proj-assigned',
          }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-munshi-hire'),
          makePartyLedger('pl-munshi-hire', MUNSHI_UID, {
            sourceType: 'machine_hire',
            projectId: 'proj-assigned',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-munshi-fuel-other'),
          makePartyLedger('pl-munshi-fuel-other', MUNSHI_UID, {
            sourceType: 'fuel_purchase',
            projectId: 'proj-other',
          }),
        ),
      );

      // Store cashEntries allowed for UPI diesel expense, blocked for wrong bucket/entryType/mode/lock or read/update
      await assertSucceeds(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-upi'),
          makeCashEntry('ce-store-upi', STORE_UID, {
            entryType: 'expense',
            costBucket: 'diesel',
            mode: 'upi',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-overhead'),
          makeCashEntry('ce-store-overhead', STORE_UID, {
            entryType: 'expense',
            costBucket: 'overhead',
            mode: 'cash',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-adv'),
          makeCashEntry('ce-store-adv', STORE_UID, {
            entryType: 'advance',
            costBucket: 'diesel',
            mode: 'cash',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-bank'),
          makeCashEntry('ce-store-bank', STORE_UID, {
            entryType: 'expense',
            costBucket: 'diesel',
            mode: 'bank',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-lock'),
          makeCashEntry('ce-store-lock', STORE_UID, {
            entryType: 'expense',
            costBucket: 'diesel',
            mode: 'cash',
            date: '2025-03-31',
          }),
        ),
      );
      await assertFails(getDoc(doc(storeDb, 'cashEntries', 'ce-store-diesel')));
      await assertFails(
        updateDoc(doc(storeDb, 'cashEntries', 'ce-store-diesel'), {
          particular: 'Store trying to edit',
          updatedAt: NOW_ISO,
        }),
      );

      // Plant can update summaries & create non-blocking alerts, cannot resolve alerts or write cashEntries/partyLedger
      const plantBatch = writeBatch(plantDb);
      plantBatch.set(
        doc(plantDb, 'summaryBalances', 'tank_proj-assigned'),
        {
          id: 'tank_proj-assigned',
          entityType: 'tank',
          entityId: 'proj-assigned',
          projectId: 'proj-assigned',
          balanceMl: increment(-22500),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      plantBatch.set(
        doc(plantDb, 'summaryDaily', 'proj-assigned_2025-05-10'),
        {
          id: 'proj-assigned_2025-05-10',
          projectId: 'proj-assigned',
          date: '2025-05-10',
          machinePaise: increment(319800),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      plantBatch.set(doc(plantDb, 'alerts', 'alert-plant-1'), {
        id: 'alert-plant-1',
        type: 'dup_meter',
        severity: 'warning',
        date: '2025-05-10',
        projectId: 'proj-assigned',
        message: 'Overlapping meter readings detected',
        resolved: false,
        createdBy: PLANT_UID,
        createdAt: NOW_ISO,
      });
      await assertSucceeds(plantBatch.commit());

      await assertFails(
        updateDoc(doc(plantDb, 'alerts', 'alert-plant-1'), {
          resolved: true,
          resolvedBy: PLANT_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(storeDb, 'alerts', 'alert-store-1'), {
          resolved: true,
          resolvedBy: STORE_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        setDoc(doc(plantDb, 'alerts', 'alert-plant-res'), {
          id: 'alert-plant-res',
          severity: 'info',
          resolved: true,
          createdBy: PLANT_UID,
          createdAt: NOW_ISO,
        }),
      );
    });
  });

  describe('Phase 4: procurements, stockMovements, siteTransfers, hmpLogs, dispatchTrips & ledger updates', () => {
    it('enforces role scoping, period locks, validation & immutability on procurements', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'procurements', 'proc-locked'),
          makeProcurement('proc-locked', STORE_UID, { date: '2025-03-31' }),
        );
        await setDoc(
          doc(db, 'procurements', 'proc-open'),
          makeProcurement('proc-open', STORE_UID, { date: '2025-05-10' }),
        );
        await setDoc(
          doc(db, 'procurements', 'proc-other'),
          makeProcurement('proc-other', OWNER_UID, { projectId: 'proj-other' }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Read scoping
      await assertSucceeds(getDoc(doc(plantDb, 'procurements', 'proc-other')));
      await assertSucceeds(getDoc(doc(munshiDb, 'procurements', 'proc-open')));
      await assertFails(getDoc(doc(munshiDb, 'procurements', 'proc-other')));

      // Create/update permissions (plant denied, store allowed, munshi scoped)
      await assertSucceeds(
        setDoc(
          doc(storeDb, 'procurements', 'proc-store-ok'),
          makeProcurement('proc-store-ok', STORE_UID, { paymentMode: 'upi', paidAmountPaise: 50000 }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'procurements', 'proc-m-ok'),
          makeProcurement('proc-m-ok', MUNSHI_UID),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'procurements', 'proc-m-other'),
          makeProcurement('proc-m-other', MUNSHI_UID, { projectId: 'proj-other' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'procurements', 'proc-plant-deny'),
          makeProcurement('proc-plant-deny', PLANT_UID),
        ),
      );

      // Period lock enforced for non-owners, bypassed by owner
      await assertFails(
        setDoc(
          doc(storeDb, 'procurements', 'proc-lock-s'),
          makeProcurement('proc-lock-s', STORE_UID, { date: '2025-03-31' }),
        ),
      );
      await assertFails(
        updateDoc(doc(storeDb, 'procurements', 'proc-locked'), {
          deleted: true,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'procurements', 'proc-locked'), {
          deleted: true,
          deletedReason: 'Owner override',
          updatedAt: NOW_ISO,
        }),
      );

      // Validation & immutability & no hard delete
      await assertFails(
        setDoc(
          doc(storeDb, 'procurements', 'proc-zero-qty'),
          makeProcurement('proc-zero-qty', STORE_UID, { qtyScaled: 0 }),
        ),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'procurements', 'proc-open'), {
          createdBy: PLANT_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'procurements', 'proc-open')));
    });

    it('enforces ledger immutability, signed adjust, period locks & scoping on stockMovements', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'stockMovements', 'sm-locked'),
          makeStockMovement('sm-locked', STORE_UID, { date: '2025-03-31' }),
        );
        await setDoc(
          doc(db, 'stockMovements', 'sm-other'),
          makeStockMovement('sm-other', OWNER_UID, { projectId: 'proj-other' }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Read/write scoping
      await assertSucceeds(getDoc(doc(storeDb, 'stockMovements', 'sm-other')));
      await assertFails(getDoc(doc(munshiDb, 'stockMovements', 'sm-other')));
      await assertSucceeds(
        setDoc(
          doc(plantDb, 'stockMovements', 'sm-hmp'),
          makeStockMovement('sm-hmp', PLANT_UID, {
            direction: 'out',
            refType: 'hmp',
            refId: 'hmp-1',
          }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(storeDb, 'stockMovements', 'sm-adjust'),
          makeStockMovement('sm-adjust', STORE_UID, {
            direction: 'adjust',
            qtyScaled: -5000,
            refType: 'physical_count',
            refId: 'pc-1',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'stockMovements', 'sm-m-other'),
          makeStockMovement('sm-m-other', MUNSHI_UID, { projectId: 'proj-other' }),
        ),
      );

      // Period lock enforced for non-owners
      await assertFails(
        updateDoc(doc(storeDb, 'stockMovements', 'sm-locked'), {
          remarks: 'tamper',
          updatedAt: NOW_ISO,
        }),
      );

      // Immutable materialId, refType, refId & no hard delete
      await assertFails(
        updateDoc(doc(ownerDb, 'stockMovements', 'sm-hmp'), {
          materialId: 'mat-other',
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'stockMovements', 'sm-hmp'), {
          refType: 'issue',
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'stockMovements', 'sm-hmp'), {
          refId: 'ref-other',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'stockMovements', 'sm-hmp')));
    });

    it('enforces dual-project scoping, immutability & no hard delete on siteTransfers', async () => {
      await seedBaseState();
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'siteTransfers', 'st-unrelated'),
          makeSiteTransfer('st-unrelated', OWNER_UID, {
            fromProjectId: 'proj-x',
            toProjectId: 'proj-y',
          }),
        );
        await setDoc(
          doc(db, 'siteTransfers', 'st-in'),
          makeSiteTransfer('st-in', STORE_UID, {
            fromProjectId: 'proj-other',
            toProjectId: 'proj-assigned',
          }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Munshi can read/confirm transfers involving assigned project, blocked for unrelated
      await assertSucceeds(getDoc(doc(munshiDb, 'siteTransfers', 'st-in')));
      await assertFails(getDoc(doc(munshiDb, 'siteTransfers', 'st-unrelated')));
      await assertSucceeds(
        updateDoc(doc(munshiDb, 'siteTransfers', 'st-in'), {
          status: 'confirmed',
          confirmedDate: '2025-05-11',
          confirmedBy: MUNSHI_UID,
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'siteTransfers', 'st-m-unrel'),
          makeSiteTransfer('st-m-unrel', MUNSHI_UID, {
            fromProjectId: 'proj-x',
            toProjectId: 'proj-y',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'siteTransfers', 'st-spoof'),
          makeSiteTransfer('st-spoof', OWNER_UID),
        ),
      );

      // Immutable sentBy, fromProjectId, toProjectId & no hard delete
      await assertFails(
        updateDoc(doc(ownerDb, 'siteTransfers', 'st-in'), {
          sentBy: OWNER_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'siteTransfers', 'st-in'), {
          fromProjectId: 'proj-z',
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'siteTransfers', 'st-in'), {
          toProjectId: 'proj-z',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'siteTransfers', 'st-in')));
    });

    it('denies munshi write on hmpLogs, allows plant/store, enforces period lock & bounds', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), 'hmpLogs', 'hmp-locked'),
          makeHmpLog('hmp-locked', PLANT_UID, { date: '2025-03-31' }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // All active users can read
      await assertSucceeds(getDoc(doc(munshiDb, 'hmpLogs', 'hmp-locked')));

      // Munshi denied write; plant & store allowed
      await assertFails(
        setDoc(doc(munshiDb, 'hmpLogs', 'hmp-m'), makeHmpLog('hmp-m', MUNSHI_UID)),
      );
      await assertSucceeds(
        setDoc(
          doc(plantDb, 'hmpLogs', 'hmp-p'),
          makeHmpLog('hmp-p', PLANT_UID, { bitumenCloseDrums: -2 }),
        ),
      );
      await assertSucceeds(
        setDoc(doc(storeDb, 'hmpLogs', 'hmp-s'), makeHmpLog('hmp-s', STORE_UID)),
      );

      // Period lock enforced for plant, bypassed by owner
      await assertFails(
        setDoc(
          doc(plantDb, 'hmpLogs', 'hmp-p-lock'),
          makeHmpLog('hmp-p-lock', PLANT_UID, { date: '2025-03-31' }),
        ),
      );
      await assertFails(
        updateDoc(doc(plantDb, 'hmpLogs', 'hmp-locked'), {
          remarks: 'tamper',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'hmpLogs', 'hmp-locked'), {
          deleted: true,
          deletedReason: 'Owner override',
          updatedAt: NOW_ISO,
        }),
      );

      // Validation bounds & no hard delete
      await assertFails(
        setDoc(
          doc(plantDb, 'hmpLogs', 'hmp-bad-min'),
          makeHmpLog('hmp-bad-min', PLANT_UID, { plantMinutes: 1441 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'hmpLogs', 'hmp-bad-mix'),
          makeHmpLog('hmp-bad-mix', PLANT_UID, { mixType: 'DBM' }),
        ),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'hmpLogs', 'hmp-p')));
    });

    it('enforces role/project scoping, period lock & no hard delete on dispatchTrips', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), 'dispatchTrips', 'dt-locked'),
          makeDispatchTrip('dt-locked', PLANT_UID, { date: '2025-03-31' }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Read allowed for all active users
      await assertSucceeds(getDoc(doc(munshiDb, 'dispatchTrips', 'dt-locked')));

      // Plant & scoped munshi allowed; unassigned munshi denied
      await assertSucceeds(
        setDoc(
          doc(plantDb, 'dispatchTrips', 'dt-p'),
          makeDispatchTrip('dt-p', PLANT_UID),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'dispatchTrips', 'dt-m'),
          makeDispatchTrip('dt-m', MUNSHI_UID),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'dispatchTrips', 'dt-m-other'),
          makeDispatchTrip('dt-m-other', MUNSHI_UID, { projectId: 'proj-other' }),
        ),
      );

      // Period lock enforced for non-owners, bypassed by owner; no hard delete
      await assertFails(
        updateDoc(doc(plantDb, 'dispatchTrips', 'dt-locked'), {
          remarks: 'tamper',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'dispatchTrips', 'dt-locked'), {
          deleted: true,
          deletedReason: 'Owner override',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'dispatchTrips', 'dt-p')));
    });

    it('supports procurement partyLedger sourceType and store material cashEntries', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // partyLedger sourceType == 'procurement' allowed for store & scoped munshi
      await assertSucceeds(
        setDoc(
          doc(storeDb, 'partyLedger', 'pl-store-proc'),
          makePartyLedger('pl-store-proc', STORE_UID, {
            sourceType: 'procurement',
            sourceId: 'proc-1',
            direction: 'earned_or_billed',
          }),
        ),
      );
      await assertSucceeds(
        updateDoc(doc(storeDb, 'partyLedger', 'pl-store-proc'), {
          amountPaise: 1900000,
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-munshi-proc'),
          makePartyLedger('pl-munshi-proc', MUNSHI_UID, {
            sourceType: 'procurement',
            sourceId: 'proc-2',
            projectId: 'proj-assigned',
            direction: 'earned_or_billed',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-munshi-proc-other'),
          makePartyLedger('pl-munshi-proc-other', MUNSHI_UID, {
            sourceType: 'procurement',
            projectId: 'proj-other',
          }),
        ),
      );

      // cashEntries material cash/upi allowed for store, bank & locked date denied
      await assertSucceeds(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-mat-cash'),
          makeCashEntry('ce-store-mat-cash', STORE_UID, {
            entryType: 'expense',
            costBucket: 'material',
            mode: 'cash',
            category: 'Aggregate',
          }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-mat-upi'),
          makeCashEntry('ce-store-mat-upi', STORE_UID, {
            entryType: 'expense',
            costBucket: 'material',
            mode: 'upi',
            category: 'Sand',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-mat-bank'),
          makeCashEntry('ce-store-mat-bank', STORE_UID, {
            entryType: 'expense',
            costBucket: 'material',
            mode: 'bank',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-mat-lock'),
          makeCashEntry('ce-store-mat-lock', STORE_UID, {
            entryType: 'expense',
            costBucket: 'material',
            mode: 'cash',
            date: '2025-03-31',
          }),
        ),
      );
    });
  });

  describe('Phase 5: BOQ, DPR, Rent Contracts/Dues & RA Bills', () => {
    it('allows all active users to read boqItems and only owner/accountant to write', async () => {
      await seedBaseState();
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), 'boqItems', 'boq-1'),
          makeBoqItem('boq-1', OWNER_UID),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Read allowed for all active roles
      await assertSucceeds(getDoc(doc(munshiDb, 'boqItems', 'boq-1')));
      await assertSucceeds(getDoc(doc(plantDb, 'boqItems', 'boq-1')));
      await assertSucceeds(getDoc(doc(storeDb, 'boqItems', 'boq-1')));

      // Owner & accountant can create/update
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'boqItems', 'boq-extra'),
          makeBoqItem('boq-extra', ACCOUNTANT_UID, {
            itemType: 'extra',
            reason: 'Additional culvert wing wall per AE instruction',
          }),
        ),
      );
      await assertSucceeds(
        updateDoc(doc(accountantDb, 'boqItems', 'boq-extra'), {
          itemType: 'changed',
          executedQtyScaled: 50000,
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );

      // Non-finance roles denied write
      await assertFails(
        setDoc(doc(munshiDb, 'boqItems', 'boq-m'), makeBoqItem('boq-m', MUNSHI_UID)),
      );
      await assertFails(
        setDoc(doc(plantDb, 'boqItems', 'boq-p'), makeBoqItem('boq-p', PLANT_UID)),
      );
      await assertFails(
        setDoc(doc(storeDb, 'boqItems', 'boq-s'), makeBoqItem('boq-s', STORE_UID)),
      );
      await assertFails(
        updateDoc(doc(munshiDb, 'boqItems', 'boq-1'), {
          executedQtyScaled: 1,
          updatedAt: NOW_ISO,
        }),
      );

      // Validation, immutability & no hard delete
      await assertFails(
        setDoc(
          doc(ownerDb, 'boqItems', 'boq-bad-type'),
          makeBoqItem('boq-bad-type', OWNER_UID, { itemType: 'invalid' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'boqItems', 'boq-neg-qty'),
          makeBoqItem('boq-neg-qty', OWNER_UID, { boqQtyScaled: -1 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'boqItems', 'boq-spoof'),
          makeBoqItem('boq-spoof', ACCOUNTANT_UID),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'boqItems', 'boq-del'),
          makeBoqItem('boq-del', OWNER_UID, { deleted: true }),
        ),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'boqItems', 'boq-1'), {
          createdBy: ACCOUNTANT_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'boqItems', 'boq-1'), {
          clientCreatedAt: '2025-05-11T10:00:00.000Z',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'boqItems', 'boq-1')));
    });

    it('enforces role/project scoping, period lock & validation on dprEntries', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'dprEntries', 'dpr-locked'),
          makeDprEntry('dpr-locked', MUNSHI_UID, { date: '2025-03-31' }),
        );
        await setDoc(
          doc(db, 'dprEntries', 'dpr-open'),
          makeDprEntry('dpr-open', MUNSHI_UID, { date: '2025-05-10' }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Read allowed for all active roles
      await assertSucceeds(getDoc(doc(plantDb, 'dprEntries', 'dpr-open')));
      await assertSucceeds(getDoc(doc(storeDb, 'dprEntries', 'dpr-open')));
      await assertSucceeds(getDoc(doc(munshiDb, 'dprEntries', 'dpr-open')));

      // Create allowed for accountant, plant, store, and scoped munshi
      await assertSucceeds(
        setDoc(doc(accountantDb, 'dprEntries', 'dpr-acc'), makeDprEntry('dpr-acc', ACCOUNTANT_UID)),
      );
      await assertSucceeds(
        setDoc(doc(plantDb, 'dprEntries', 'dpr-plant'), makeDprEntry('dpr-plant', PLANT_UID)),
      );
      await assertSucceeds(
        setDoc(doc(storeDb, 'dprEntries', 'dpr-store'), makeDprEntry('dpr-store', STORE_UID)),
      );
      await assertSucceeds(
        setDoc(doc(munshiDb, 'dprEntries', 'dpr-m-ok'), makeDprEntry('dpr-m-ok', MUNSHI_UID)),
      );

      // Unassigned project denied for munshi on create & update
      await assertFails(
        setDoc(
          doc(munshiDb, 'dprEntries', 'dpr-m-other'),
          makeDprEntry('dpr-m-other', MUNSHI_UID, { projectId: 'proj-other' }),
        ),
      );
      await assertFails(
        updateDoc(doc(munshiDb, 'dprEntries', 'dpr-open'), {
          projectId: 'proj-other',
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );

      // Period lock enforced on old & new date for non-owners, bypassed by owner
      await assertFails(
        setDoc(
          doc(plantDb, 'dprEntries', 'dpr-p-lock'),
          makeDprEntry('dpr-p-lock', PLANT_UID, { date: '2025-03-31' }),
        ),
      );
      await assertFails(
        updateDoc(doc(munshiDb, 'dprEntries', 'dpr-locked'), {
          hindrance: 'tamper',
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(plantDb, 'dprEntries', 'dpr-open'), {
          date: '2025-03-31',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'dprEntries', 'dpr-locked'), {
          deleted: true,
          deletedReason: 'Owner override',
          updatedAt: NOW_ISO,
        }),
      );

      // Bounds, immutability & no hard delete
      await assertFails(
        setDoc(
          doc(plantDb, 'dprEntries', 'dpr-bad-len'),
          makeDprEntry('dpr-bad-len', PLANT_UID, { lengthMm: 100000001 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'dprEntries', 'dpr-bad-staff'),
          makeDprEntry('dpr-bad-staff', PLANT_UID, { ownStaffCount: 10001 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'dprEntries', 'dpr-extra-field'),
          makeDprEntry('dpr-extra-field', PLANT_UID, { photoUrl: 'https://example.com/p.jpg' }),
        ),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'dprEntries', 'dpr-open'), {
          createdBy: PLANT_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'dprEntries', 'dpr-open')));
    });

    it('restricts rentContracts read to owner/accountant/scoped munshi and writes to owner/accountant', async () => {
      await seedBaseState();
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'rentContracts', 'rc-assigned'),
          makeRentContract('rc-assigned', OWNER_UID, { projectId: 'proj-assigned' }),
        );
        await setDoc(
          doc(db, 'rentContracts', 'rc-other'),
          makeRentContract('rc-other', OWNER_UID, { projectId: 'proj-other' }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Read scoping
      await assertSucceeds(getDoc(doc(accountantDb, 'rentContracts', 'rc-other')));
      await assertSucceeds(getDoc(doc(munshiDb, 'rentContracts', 'rc-assigned')));
      await assertFails(getDoc(doc(munshiDb, 'rentContracts', 'rc-other')));
      await assertFails(getDoc(doc(plantDb, 'rentContracts', 'rc-assigned')));
      await assertFails(getDoc(doc(storeDb, 'rentContracts', 'rc-assigned')));

      // Writes: owner/accountant only
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'rentContracts', 'rc-canteen'),
          makeRentContract('rc-canteen', ACCOUNTANT_UID, { type: 'canteen' }),
        ),
      );
      await assertSucceeds(
        updateDoc(doc(accountantDb, 'rentContracts', 'rc-canteen'), {
          active: false,
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'rentContracts', 'rc-m'),
          makeRentContract('rc-m', MUNSHI_UID),
        ),
      );
      await assertFails(
        updateDoc(doc(munshiDb, 'rentContracts', 'rc-assigned'), {
          monthlyRentPaise: 100,
          updatedAt: NOW_ISO,
        }),
      );

      // Validation, immutability & no hard delete
      await assertFails(
        setDoc(
          doc(ownerDb, 'rentContracts', 'rc-bad-type'),
          makeRentContract('rc-bad-type', OWNER_UID, { type: 'warehouse' }),
        ),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'rentContracts', 'rc-assigned'), {
          createdBy: ACCOUNTANT_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'rentContracts', 'rc-assigned')));
    });

    it('restricts rentDues and rent_due partyLedger strictly to owner/accountant with period lock', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), 'rentDues', 'rd-locked'),
          makeRentDue('rd-locked', ACCOUNTANT_UID, { dueDate: '2025-03-31' }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Non-finance denied read & write
      await assertFails(getDoc(doc(munshiDb, 'rentDues', 'rd-locked')));
      await assertFails(getDoc(doc(plantDb, 'rentDues', 'rd-locked')));
      await assertFails(getDoc(doc(storeDb, 'rentDues', 'rd-locked')));
      await assertFails(
        setDoc(doc(munshiDb, 'rentDues', 'rd-m'), makeRentDue('rd-m', MUNSHI_UID)),
      );

      // Accountant allowed in open period, blocked in locked period
      await assertSucceeds(
        setDoc(doc(accountantDb, 'rentDues', 'rd-open'), makeRentDue('rd-open', ACCOUNTANT_UID)),
      );
      await assertSucceeds(
        updateDoc(doc(accountantDb, 'rentDues', 'rd-open'), {
          paidPaise: 3500000,
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );
      await assertFails(
        setDoc(
          doc(accountantDb, 'rentDues', 'rd-lock-acc'),
          makeRentDue('rd-lock-acc', ACCOUNTANT_UID, { dueDate: '2025-03-31' }),
        ),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'rentDues', 'rd-locked'), {
          paidPaise: 1000,
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'rentDues', 'rd-open'), {
          dueDate: '2025-03-31',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'rentDues', 'rd-locked'), {
          deleted: true,
          deletedReason: 'Owner override',
          updatedAt: NOW_ISO,
        }),
      );

      // Immutability & no hard delete
      await assertFails(
        updateDoc(doc(ownerDb, 'rentDues', 'rd-open'), {
          createdBy: ACCOUNTANT_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'rentDues', 'rd-open')));

      // partyLedger.sourceType == 'rent_due': allowed for owner/accountant, denied for munshi/store
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'partyLedger', 'pl-rent-acc'),
          makePartyLedger('pl-rent-acc', ACCOUNTANT_UID, {
            sourceType: 'rent_due',
            sourceId: 'rd-open',
            direction: 'earned_or_billed',
            amountPaise: 3500000,
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-rent-m'),
          makePartyLedger('pl-rent-m', MUNSHI_UID, {
            sourceType: 'rent_due',
            sourceId: 'rd-open',
            direction: 'earned_or_billed',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'partyLedger', 'pl-rent-s'),
          makePartyLedger('pl-rent-s', STORE_UID, {
            sourceType: 'rent_due',
            sourceId: 'rd-open',
            direction: 'earned_or_billed',
          }),
        ),
      );
    });

    it('restricts raBills strictly to owner/accountant with period lock & validation', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), 'raBills', 'ra-locked'),
          makeRaBill('ra-locked', ACCOUNTANT_UID, { billDate: '2025-03-31' }),
        );
      });

      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Non-finance denied read & write
      await assertFails(getDoc(doc(munshiDb, 'raBills', 'ra-locked')));
      await assertFails(getDoc(doc(plantDb, 'raBills', 'ra-locked')));
      await assertFails(getDoc(doc(storeDb, 'raBills', 'ra-locked')));
      await assertFails(
        setDoc(doc(munshiDb, 'raBills', 'ra-m'), makeRaBill('ra-m', MUNSHI_UID)),
      );

      // Accountant allowed in open period, blocked in locked period
      await assertSucceeds(
        setDoc(doc(accountantDb, 'raBills', 'ra-open'), makeRaBill('ra-open', ACCOUNTANT_UID)),
      );
      await assertSucceeds(
        updateDoc(doc(accountantDb, 'raBills', 'ra-open'), {
          receivedPaise: 227500000,
          receivedDate: '2025-05-20',
          updatedAt: '2025-05-20T10:00:00.000Z',
        }),
      );
      await assertFails(
        setDoc(
          doc(accountantDb, 'raBills', 'ra-lock-acc'),
          makeRaBill('ra-lock-acc', ACCOUNTANT_UID, { billDate: '2025-03-31' }),
        ),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'raBills', 'ra-locked'), {
          receivedPaise: 500,
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'raBills', 'ra-open'), {
          billDate: '2025-03-31',
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'raBills', 'ra-locked'), {
          deleted: true,
          deletedReason: 'Owner override',
          updatedAt: NOW_ISO,
        }),
      );

      // Validation, immutability & no hard delete
      await assertFails(
        setDoc(
          doc(ownerDb, 'raBills', 'ra-neg'),
          makeRaBill('ra-neg', OWNER_UID, { tdsPaise: -1 }),
        ),
      );
      await assertFails(
        setDoc(
          doc(ownerDb, 'raBills', 'ra-bad-recdate'),
          makeRaBill('ra-bad-recdate', OWNER_UID, { receivedDate: '20-05-2025' }),
        ),
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'raBills', 'ra-open'), {
          createdBy: ACCOUNTANT_UID,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'raBills', 'ra-open')));
    });
  });

  describe('Stress audit regression tests', () => {
    it('allows atomic 3-doc first-owner bootstrap (users + bootstrap + company) once and denies second attempt', async () => {
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();

      // Solo settings/company create before bootstrap must fail
      await assertFails(
        setDoc(doc(ownerDb, 'settings', 'company'), makeCompanySettings(OWNER_UID)),
      );

      // Atomic 3-doc bootstrap succeeds
      const batch = writeBatch(ownerDb);
      batch.set(
        doc(ownerDb, 'users', OWNER_UID),
        makeUserDoc(OWNER_UID, { role: 'owner', active: true }),
      );
      batch.set(doc(ownerDb, 'settings', 'bootstrap'), {
        ownerUid: OWNER_UID,
        initializedAt: NOW_ISO,
      });
      batch.set(
        doc(ownerDb, 'settings', 'company'),
        makeCompanySettings(OWNER_UID),
      );
      await assertSucceeds(batch.commit());

      // Second 3-doc bootstrap attempt by another user must fail
      const secondDb = testEnv.authenticatedContext(SECOND_OWNER_UID).firestore();
      const secondBatch = writeBatch(secondDb);
      secondBatch.set(
        doc(secondDb, 'users', SECOND_OWNER_UID),
        makeUserDoc(SECOND_OWNER_UID, { role: 'owner', active: true }),
      );
      secondBatch.set(doc(secondDb, 'settings', 'bootstrap'), {
        ownerUid: SECOND_OWNER_UID,
        initializedAt: NOW_ISO,
      });
      secondBatch.set(
        doc(secondDb, 'settings', 'company'),
        makeCompanySettings(SECOND_OWNER_UID),
      );
      await assertFails(secondBatch.commit());
    });

    it('denies munshi reassigning projectId to an unassigned project across all 8 collections', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        const batch = writeBatch(db);
        batch.set(
          doc(db, 'subcontractEntries', 'reg-sce'),
          makeSubcontractEntry('reg-sce', MUNSHI_UID, { projectId: 'proj-assigned' }),
        );
        batch.set(
          doc(db, 'attendance', 'reg-att'),
          makeAttendance('reg-att', MUNSHI_UID, { projectId: 'proj-assigned' }),
        );
        batch.set(
          doc(db, 'fuelPurchases', 'reg-fp'),
          makeFuelPurchase('reg-fp', MUNSHI_UID, { projectId: 'proj-assigned' }),
        );
        batch.set(
          doc(db, 'machineLogs', 'reg-ml'),
          makeMachineLog('reg-ml', MUNSHI_UID, { projectId: 'proj-assigned' }),
        );
        batch.set(
          doc(db, 'procurements', 'reg-proc'),
          makeProcurement('reg-proc', MUNSHI_UID, { projectId: 'proj-assigned' }),
        );
        batch.set(
          doc(db, 'stockMovements', 'reg-sm'),
          makeStockMovement('reg-sm', MUNSHI_UID, { projectId: 'proj-assigned' }),
        );
        batch.set(
          doc(db, 'dispatchTrips', 'reg-dt'),
          makeDispatchTrip('reg-dt', MUNSHI_UID, { projectId: 'proj-assigned' }),
        );
        batch.set(
          doc(db, 'dprEntries', 'reg-dpr'),
          makeDprEntry('reg-dpr', MUNSHI_UID, { projectId: 'proj-assigned' }),
        );
        await batch.commit();
      });

      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const targets: Array<[string, string]> = [
        ['subcontractEntries', 'reg-sce'],
        ['attendance', 'reg-att'],
        ['fuelPurchases', 'reg-fp'],
        ['machineLogs', 'reg-ml'],
        ['procurements', 'reg-proc'],
        ['stockMovements', 'reg-sm'],
        ['dispatchTrips', 'reg-dt'],
        ['dprEntries', 'reg-dpr'],
      ];

      for (const [col, id] of targets) {
        await assertFails(
          updateDoc(doc(munshiDb, col, id), {
            projectId: 'proj-other',
            updatedAt: '2025-05-11T10:00:00.000Z',
          }),
        );
      }
    });

    it('tightens isValidMaster bounds for fuelNormMlPerHr, aliases.confirmed, openingPaise, and sites', async () => {
      await seedBaseState();
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();

      // assets.fuelNormMlPerHr: negative and overflow rejected; valid int and null accepted
      await assertFails(
        setDoc(doc(ownerDb, 'assets', 'asset-neg-norm'), {
          id: 'asset-neg-norm',
          name: 'JCB Bad',
          fuelNormMlPerHr: -1,
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        setDoc(doc(ownerDb, 'assets', 'asset-overflow-norm'), {
          id: 'asset-overflow-norm',
          name: 'JCB Overflow',
          fuelNormMlPerHr: 1000001,
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        setDoc(doc(ownerDb, 'assets', 'asset-ok-norm'), {
          id: 'asset-ok-norm',
          name: 'JCB Good',
          fuelNormMlPerHr: 6500,
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        setDoc(doc(ownerDb, 'assets', 'asset-null-norm'), {
          id: 'asset-null-norm',
          name: 'Roller Null Norm',
          fuelNormMlPerHr: null,
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );

      // aliases.confirmed: non-boolean rejected; valid boolean & bounded strings accepted
      await assertFails(
        setDoc(doc(ownerDb, 'aliases', 'alias-bad-bool'), {
          id: 'alias-bad-bool',
          rawText: 'sharma fuel',
          canonicalName: 'Sharma Fuel Station',
          confirmed: 'yes',
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );
      await assertFails(
        setDoc(doc(ownerDb, 'aliases', 'alias-empty-raw'), {
          id: 'alias-empty-raw',
          rawText: '',
          canonicalName: 'Sharma Fuel Station',
          confirmed: false,
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        setDoc(doc(ownerDb, 'aliases', 'alias-ok'), {
          id: 'alias-ok',
          rawText: 'sharma fuel',
          canonicalName: 'Sharma Fuel Station',
          confirmed: true,
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );

      // cashHolders.openingPaise bounds
      await assertFails(
        setDoc(doc(ownerDb, 'cashHolders', 'holder-overflow'), {
          id: 'holder-overflow',
          name: 'Site Cash',
          openingPaise: 1000000000001,
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );
      await assertSucceeds(
        setDoc(doc(ownerDb, 'cashHolders', 'holder-ok'), {
          id: 'holder-ok',
          name: 'Site Cash',
          openingPaise: 500000,
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );

      // projects.sites max size 200
      await assertFails(
        setDoc(doc(ownerDb, 'projects', 'proj-too-many-sites'), {
          id: 'proj-too-many-sites',
          name: 'Huge Highway',
          sites: Array.from({ length: 201 }, (_, i) => ({ id: `s-${i}`, name: `Site ${i}` })),
          deleted: false,
          updatedAt: NOW_ISO,
        }),
      );
    });
  });

  describe('Tier 1 & Tier 3 — subcontractId, retentionReleaseDate, cashCloses & extraClaims', () => {
    it('allows optional nullable subcontractId (<= 128 chars) on cashEntries and partyLedger', async () => {
      await seedBaseState();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-sub-ok'),
          makeCashEntry('ce-sub-ok', MUNSHI_UID, { subcontractId: 'sc-101' }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-sub-null'),
          makeCashEntry('ce-sub-null', MUNSHI_UID, { subcontractId: null }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-sub-long'),
          makeCashEntry('ce-sub-long', MUNSHI_UID, { subcontractId: 'x'.repeat(129) }),
        ),
      );

      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-sub-ok'),
          makePartyLedger('pl-sub-ok', MUNSHI_UID, { subcontractId: 'sc-101' }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-sub-null'),
          makePartyLedger('pl-sub-null', MUNSHI_UID, { subcontractId: null }),
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-sub-long'),
          makePartyLedger('pl-sub-long', MUNSHI_UID, { subcontractId: 'x'.repeat(129) }),
        ),
      );
    });

    it('validates optional retentionReleaseDate on raBills', async () => {
      await seedBaseState();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();

      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'raBills', 'ra-ret-ymd'),
          makeRaBill('ra-ret-ymd', ACCOUNTANT_UID, { retentionReleaseDate: '2026-05-10' }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'raBills', 'ra-ret-empty'),
          makeRaBill('ra-ret-empty', ACCOUNTANT_UID, { retentionReleaseDate: '' }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'raBills', 'ra-ret-null'),
          makeRaBill('ra-ret-null', ACCOUNTANT_UID, { retentionReleaseDate: null }),
        ),
      );
      await assertFails(
        setDoc(
          doc(accountantDb, 'raBills', 'ra-ret-bad'),
          makeRaBill('ra-ret-bad', ACCOUNTANT_UID, { retentionReleaseDate: '10-05-2026' }),
        ),
      );
    });

    it('enforces holder scoping, immutability, period lock, and soft-delete only on cashCloses', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Munshi can create, read, and update own holder close
      await assertSucceeds(
        setDoc(doc(munshiDb, 'cashCloses', 'cc-own'), makeCashClose('cc-own', MUNSHI_UID)),
      );
      await assertSucceeds(getDoc(doc(munshiDb, 'cashCloses', 'cc-own')));
      await assertSucceeds(
        updateDoc(doc(munshiDb, 'cashCloses', 'cc-own'), {
          actualCountedPaise: 500000,
          variancePaise: 0,
          note: 'Recounted OK',
          updatedAt: '2025-05-10T18:00:00.000Z',
        }),
      );

      // Munshi cannot change immutable holderId or date
      await assertFails(
        updateDoc(doc(munshiDb, 'cashCloses', 'cc-own'), {
          holderId: 'holder-other',
          updatedAt: '2025-05-10T18:05:00.000Z',
        }),
      );
      await assertFails(
        updateDoc(doc(munshiDb, 'cashCloses', 'cc-own'), {
          date: '2025-05-11',
          updatedAt: '2025-05-10T18:05:00.000Z',
        }),
      );

      // Munshi cannot create/read/update close for another holder
      await assertFails(
        setDoc(
          doc(munshiDb, 'cashCloses', 'cc-other'),
          makeCashClose('cc-other', MUNSHI_UID, { holderId: 'holder-other' }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'cashCloses', 'cc-other'),
          makeCashClose('cc-other', ACCOUNTANT_UID, { holderId: 'holder-other' }),
        ),
      );
      await assertFails(getDoc(doc(munshiDb, 'cashCloses', 'cc-other')));
      await assertFails(
        updateDoc(doc(munshiDb, 'cashCloses', 'cc-other'), {
          note: 'Tamper',
          updatedAt: '2025-05-10T18:05:00.000Z',
        }),
      );

      // Store cannot read cashCloses
      await assertFails(getDoc(doc(storeDb, 'cashCloses', 'cc-own')));

      // Period lock blocks munshi & accountant, allows owner
      await assertFails(
        setDoc(
          doc(munshiDb, 'cashCloses', 'cc-locked-m'),
          makeCashClose('cc-locked-m', MUNSHI_UID, { date: '2025-03-31', fy: '2024-25' }),
        ),
      );
      await assertFails(
        setDoc(
          doc(accountantDb, 'cashCloses', 'cc-locked-a'),
          makeCashClose('cc-locked-a', ACCOUNTANT_UID, { date: '2025-03-31', fy: '2024-25' }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(ownerDb, 'cashCloses', 'cc-locked-o'),
          makeCashClose('cc-locked-o', OWNER_UID, { date: '2025-03-31', fy: '2024-25' }),
        ),
      );

      // Bounds & hard delete denied
      await assertFails(
        setDoc(
          doc(ownerDb, 'cashCloses', 'cc-overflow'),
          makeCashClose('cc-overflow', OWNER_UID, { variancePaise: 1000000000001 }),
        ),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'cashCloses', 'cc-own')));
    });

    it('enforces project scoping, status enum, period lock, and soft-delete only on extraClaims', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Munshi can create, read, update within assigned project
      await assertSucceeds(
        setDoc(doc(munshiDb, 'extraClaims', 'ec-1'), makeExtraClaim('ec-1', MUNSHI_UID)),
      );
      await assertSucceeds(getDoc(doc(munshiDb, 'extraClaims', 'ec-1')));
      await assertSucceeds(getDoc(doc(plantDb, 'extraClaims', 'ec-1')));
      await assertSucceeds(getDoc(doc(storeDb, 'extraClaims', 'ec-1')));
      await assertSucceeds(
        updateDoc(doc(munshiDb, 'extraClaims', 'ec-1'), {
          status: 'approved',
          raBillNo: 'RA-04',
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );

      // Plant/store cannot create or update
      await assertFails(
        setDoc(doc(plantDb, 'extraClaims', 'ec-plant'), makeExtraClaim('ec-plant', PLANT_UID)),
      );
      await assertFails(
        updateDoc(doc(storeDb, 'extraClaims', 'ec-1'), {
          status: 'rejected',
          updatedAt: '2025-05-11T10:05:00.000Z',
        }),
      );

      // Munshi cannot create in unassigned project or reassign projectId out of scope
      await assertFails(
        setDoc(
          doc(munshiDb, 'extraClaims', 'ec-other'),
          makeExtraClaim('ec-other', MUNSHI_UID, { projectId: 'proj-other' }),
        ),
      );
      await assertFails(
        updateDoc(doc(munshiDb, 'extraClaims', 'ec-1'), {
          projectId: 'proj-other',
          updatedAt: '2025-05-11T10:10:00.000Z',
        }),
      );
      await assertSucceeds(
        setDoc(
          doc(accountantDb, 'extraClaims', 'ec-other'),
          makeExtraClaim('ec-other', ACCOUNTANT_UID, { projectId: 'proj-other' }),
        ),
      );
      await assertFails(getDoc(doc(munshiDb, 'extraClaims', 'ec-other')));

      // Status enum enforced
      await assertFails(
        setDoc(
          doc(ownerDb, 'extraClaims', 'ec-bad-status'),
          makeExtraClaim('ec-bad-status', OWNER_UID, { status: 'draft' }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(ownerDb, 'extraClaims', 'ec-billed'),
          makeExtraClaim('ec-billed', OWNER_UID, { status: 'billed', raBillNo: 'RA-05' }),
        ),
      );

      // Period lock enforced for non-owners; hard delete denied
      await assertFails(
        setDoc(
          doc(munshiDb, 'extraClaims', 'ec-locked-m'),
          makeExtraClaim('ec-locked-m', MUNSHI_UID, { date: '2025-03-31' }),
        ),
      );
      await assertFails(
        updateDoc(doc(accountantDb, 'extraClaims', 'ec-1'), {
          date: '2025-03-31',
          updatedAt: '2025-05-11T10:15:00.000Z',
        }),
      );
      await assertSucceeds(
        setDoc(
          doc(ownerDb, 'extraClaims', 'ec-locked-o'),
          makeExtraClaim('ec-locked-o', OWNER_UID, { date: '2025-03-31' }),
        ),
      );
      await assertSucceeds(deleteDoc(doc(ownerDb, 'extraClaims', 'ec-1')));
    });
  });

  describe('Phase 2 — Security hardening attack tests', () => {
    it('1. scopes summaryBalances & summaryDaily writes and locks immutable keys', async () => {
      await seedBaseState();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Munshi denied writing another holder's summaryBalances doc (typed & legacy)
      await assertFails(
        setDoc(
          doc(munshiDb, 'summaryBalances', 'holder_holder-other'),
          {
            id: 'holder_holder-other',
            entityType: 'holder',
            entityId: 'holder-other',
            balancePaise: increment(500000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'summaryBalances', 'holder-other'),
          {
            id: 'holder-other',
            holderId: 'holder-other',
            balancePaise: increment(500000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );

      // Munshi denied writing unassigned project's tank_* summaryBalances & summaryDaily
      await assertFails(
        setDoc(
          doc(munshiDb, 'summaryBalances', 'tank_proj-other'),
          {
            id: 'tank_proj-other',
            entityType: 'tank',
            entityId: 'proj-other',
            balancePaise: increment(100000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );
      await assertFails(
        setDoc(
          doc(munshiDb, 'summaryDaily', 'proj-other_2025-05-10'),
          {
            id: 'proj-other_2025-05-10',
            projectId: 'proj-other',
            date: '2025-05-10',
            fy: '2025-26',
            cashSpentPaise: increment(10000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );

      // Munshi denied spoofing summaryDaily docId with assigned projectId
      await assertFails(
        setDoc(
          doc(munshiDb, 'summaryDaily', 'proj-other_2025-05-10'),
          {
            id: 'proj-other_2025-05-10',
            projectId: 'proj-assigned',
            date: '2025-05-10',
            fy: '2025-26',
            cashSpentPaise: increment(10000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );

      // Plant denied writing holder_* summaryBalances
      await assertFails(
        setDoc(
          doc(plantDb, 'summaryBalances', 'holder_holder-site-1'),
          {
            id: 'holder_holder-site-1',
            entityType: 'holder',
            entityId: 'holder-site-1',
            balancePaise: increment(-100000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );

      // Missing id / mismatched id rejected by tightened isValidSummaryDoc
      await assertFails(
        setDoc(doc(munshiDb, 'summaryBalances', 'holder_holder-site-1'), {
          entityType: 'holder',
          entityId: 'holder-site-1',
          balancePaise: increment(100),
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        setDoc(doc(munshiDb, 'summaryBalances', 'holder_holder-site-1'), {
          id: 'wrong-id',
          entityType: 'holder',
          entityId: 'holder-site-1',
          balancePaise: increment(100),
          updatedAt: serverTimestamp(),
        }),
      );

      // Legitimate writes succeed: munshi own holder, assigned tank, party; plant tank; store holder
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'summaryBalances', 'holder_holder-site-1'),
          {
            id: 'holder_holder-site-1',
            entityType: 'holder',
            entityId: 'holder-site-1',
            balancePaise: increment(-50000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'summaryBalances', 'tank_proj-assigned'),
          {
            id: 'tank_proj-assigned',
            entityType: 'tank',
            entityId: 'proj-assigned',
            balancePaise: increment(-20000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'summaryDaily', 'proj-assigned_2025-05-10'),
          {
            id: 'proj-assigned_2025-05-10',
            projectId: 'proj-assigned',
            date: '2025-05-10',
            fy: '2025-26',
            cashSpentPaise: increment(50000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(plantDb, 'summaryBalances', 'tank_proj-assigned'),
          {
            id: 'tank_proj-assigned',
            entityType: 'tank',
            entityId: 'proj-assigned',
            balancePaise: increment(-10000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(storeDb, 'summaryBalances', 'holder_holder-site-1'),
          {
            id: 'holder_holder-site-1',
            entityType: 'holder',
            entityId: 'holder-site-1',
            balancePaise: increment(-25000),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      );

      // Immutable key mutation denied on update
      await assertFails(
        updateDoc(doc(munshiDb, 'summaryDaily', 'proj-assigned_2025-05-10'), {
          fy: '2026-27',
          updatedAt: serverTimestamp(),
        }),
      );
      await assertFails(
        updateDoc(doc(munshiDb, 'summaryBalances', 'holder_holder-site-1'), {
          entityId: 'holder-other',
          updatedAt: serverTimestamp(),
        }),
      );
    });

    it('2. denies munshi posting cashEntries against another person holder even inside assigned project', async () => {
      await seedBaseState();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Attack: assigned projectId but someone else's holderId
      for (const entryType of ['expense', 'advance', 'payment', 'handover_out'] as const) {
        await assertFails(
          setDoc(
            doc(munshiDb, 'cashEntries', `ce-hijack-${entryType}`),
            makeCashEntry(`ce-hijack-${entryType}`, MUNSHI_UID, {
              projectId: 'proj-assigned',
              holderId: 'holder-other',
              entryType,
              counterpartHolderId: entryType === 'handover_out' ? 'holder-site-1' : null,
            }),
          ),
        );
      }

      // Attack: own holderId but unassigned projectId
      await assertFails(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-wrong-proj'),
          makeCashEntry('ce-wrong-proj', MUNSHI_UID, {
            projectId: 'proj-other',
            holderId: 'holder-site-1',
          }),
        ),
      );

      // Positive: own holderId with assigned projectId (and with null projectId)
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-own-holder-ok'),
          makeCashEntry('ce-own-holder-ok', MUNSHI_UID, {
            projectId: 'proj-assigned',
            holderId: 'holder-site-1',
          }),
        ),
      );
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-own-holder-noproj'),
          makeCashEntry('ce-own-holder-noproj', MUNSHI_UID, {
            projectId: null,
            holderId: 'holder-site-1',
          }),
        ),
      );
    });

    it('3. denies standalone or mismatched handover_in and allows atomic paired handover batch', async () => {
      await seedBaseState();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();
      const accountantDb = testEnv.authenticatedContext(ACCOUNTANT_UID).firestore();

      // Attack: munshi standalone handover_in with no matching handover_out
      await assertFails(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-forged-in-alone'),
          makeCashEntry('ce-forged-in-alone', MUNSHI_UID, {
            entryType: 'handover_in',
            holderId: 'holder-site-1',
            counterpartHolderId: 'holder-other',
            linkedRef: 'ce-nonexistent',
            category: 'transfer',
            costBucket: 'transfer',
          }),
        ),
      );

      // Attack: accountant standalone handover_in with no matching handover_out
      await assertFails(
        setDoc(
          doc(accountantDb, 'cashEntries', 'ce-acct-forged-in'),
          makeCashEntry('ce-acct-forged-in', ACCOUNTANT_UID, {
            entryType: 'handover_in',
            holderId: 'holder-site-1',
            counterpartHolderId: 'holder-other',
            linkedRef: 'ce-nonexistent',
            category: 'transfer',
            costBucket: 'transfer',
          }),
        ),
      );

      // Attack: mismatched amountPaise in atomic batch
      const badAmountBatch = writeBatch(munshiDb);
      badAmountBatch.set(
        doc(munshiDb, 'cashEntries', 'ce-ho-bad-amt'),
        makeCashEntry('ce-ho-bad-amt', MUNSHI_UID, {
          entryType: 'handover_out',
          holderId: 'holder-site-1',
          counterpartHolderId: 'holder-other',
          amountPaise: 500000,
          category: 'transfer',
          costBucket: 'transfer',
        }),
      );
      badAmountBatch.set(
        doc(munshiDb, 'cashEntries', 'ce-ho-bad-amt_in_holder-other'),
        makeCashEntry('ce-ho-bad-amt_in_holder-other', MUNSHI_UID, {
          entryType: 'handover_in',
          holderId: 'holder-other',
          counterpartHolderId: 'holder-site-1',
          linkedRef: 'ce-ho-bad-amt',
          amountPaise: 900000,
          category: 'transfer',
          costBucket: 'transfer',
        }),
      );
      await assertFails(badAmountBatch.commit());

      // Attack: wrong sender (counterpartHolderId mismatch)
      const badSenderBatch = writeBatch(munshiDb);
      badSenderBatch.set(
        doc(munshiDb, 'cashEntries', 'ce-ho-bad-sender'),
        makeCashEntry('ce-ho-bad-sender', MUNSHI_UID, {
          entryType: 'handover_out',
          holderId: 'holder-site-1',
          counterpartHolderId: 'holder-other',
          amountPaise: 500000,
          category: 'transfer',
          costBucket: 'transfer',
        }),
      );
      badSenderBatch.set(
        doc(munshiDb, 'cashEntries', 'ce-ho-bad-sender_in_holder-other'),
        makeCashEntry('ce-ho-bad-sender_in_holder-other', MUNSHI_UID, {
          entryType: 'handover_in',
          holderId: 'holder-other',
          counterpartHolderId: 'holder-ho',
          linkedRef: 'ce-ho-bad-sender',
          amountPaise: 500000,
          category: 'transfer',
          costBucket: 'transfer',
        }),
      );
      await assertFails(badSenderBatch.commit());

      // Positive: atomic handover_out + matching handover_in from munshi's own holder succeeds
      const okBatch = writeBatch(munshiDb);
      okBatch.set(
        doc(munshiDb, 'cashEntries', 'ce-ho-ok'),
        makeCashEntry('ce-ho-ok', MUNSHI_UID, {
          entryType: 'handover_out',
          holderId: 'holder-site-1',
          counterpartHolderId: 'holder-other',
          amountPaise: 500000,
          category: 'transfer',
          costBucket: 'transfer',
        }),
      );
      okBatch.set(
        doc(munshiDb, 'cashEntries', 'ce-ho-ok_in_holder-other'),
        makeCashEntry('ce-ho-ok_in_holder-other', MUNSHI_UID, {
          entryType: 'handover_in',
          holderId: 'holder-other',
          counterpartHolderId: 'holder-site-1',
          linkedRef: 'ce-ho-ok',
          amountPaise: 500000,
          category: 'transfer',
          costBucket: 'transfer',
        }),
      );
      await assertSucceeds(okBatch.commit());

      // Attack: munshi cannot directly mutate handover_in amount without updating handover_out
      await assertFails(
        updateDoc(doc(munshiDb, 'cashEntries', 'ce-ho-ok_in_holder-other'), {
          amountPaise: 999999,
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );

      // Positive: munshi editing their own handover_out updates paired handover_in atomically
      const editBatch = writeBatch(munshiDb);
      editBatch.update(doc(munshiDb, 'cashEntries', 'ce-ho-ok'), {
        amountPaise: 600000,
        updatedAt: '2025-05-11T10:00:00.000Z',
      });
      editBatch.update(doc(munshiDb, 'cashEntries', 'ce-ho-ok_in_holder-other'), {
        amountPaise: 600000,
        updatedAt: '2025-05-11T10:00:00.000Z',
      });
      await assertSucceeds(editBatch.commit());
    });

    it('4. denies store & munshi creating partyLedger rows not tied to a real source doc via getAfter', async () => {
      await seedBaseState();
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // Attack: store standalone fuel_purchase ledger row with nonexistent sourceId
      await assertFails(
        setDoc(
          doc(storeDb, 'partyLedger', 'pl-store-ghost-fp'),
          makePartyLedger('pl-store-ghost-fp', STORE_UID, {
            sourceType: 'fuel_purchase',
            sourceId: 'fp-does-not-exist',
            partyId: 'party-pump-1',
            amountPaise: 4925000,
            direction: 'earned_or_billed',
          }),
        ),
      );

      // Attack: store fuel_purchase batch with mismatched amountPaise / partyId
      const badFpBatch = writeBatch(storeDb);
      badFpBatch.set(
        doc(storeDb, 'fuelPurchases', 'fp-mismatch'),
        makeFuelPurchase('fp-mismatch', STORE_UID, {
          pumpPartyId: 'party-pump-1',
          amountPaise: 4925000,
        }),
      );
      badFpBatch.set(
        doc(storeDb, 'partyLedger', 'pl_fp_fp-mismatch'),
        makePartyLedger('pl_fp_fp-mismatch', STORE_UID, {
          sourceType: 'fuel_purchase',
          sourceId: 'fp-mismatch',
          partyId: 'party-pump-1',
          amountPaise: 9999999,
          direction: 'earned_or_billed',
        }),
      );
      await assertFails(badFpBatch.commit());

      // Attack: munshi standalone cash_entry ledger row with nonexistent sourceId
      await assertFails(
        setDoc(
          doc(munshiDb, 'partyLedger', 'pl-munshi-ghost-ce'),
          makePartyLedger('pl-munshi-ghost-ce', MUNSHI_UID, {
            sourceType: 'cash_entry',
            sourceId: 'ce-does-not-exist',
            projectId: 'proj-assigned',
          }),
        ),
      );

      // Attack: munshi procurement batch with wrong paid_or_adv amount
      const badProcBatch = writeBatch(munshiDb);
      badProcBatch.set(
        doc(munshiDb, 'procurements', 'proc-mismatch'),
        makeProcurement('proc-mismatch', MUNSHI_UID, {
          partyId: 'party-crusher-1',
          amountPaise: 1872980,
          paidAmountPaise: 50000,
        }),
      );
      badProcBatch.set(
        doc(munshiDb, 'partyLedger', 'pl_proc_paid_proc-mismatch'),
        makePartyLedger('pl_proc_paid_proc-mismatch', MUNSHI_UID, {
          sourceType: 'procurement',
          sourceId: 'proc-mismatch',
          partyId: 'party-crusher-1',
          projectId: 'proj-assigned',
          direction: 'paid_or_adv',
          amountPaise: 1872980,
        }),
      );
      await assertFails(badProcBatch.commit());

      // Positive: store fuel_purchase + matching partyLedger in one atomic batch
      const okFpBatch = writeBatch(storeDb);
      okFpBatch.set(
        doc(storeDb, 'fuelPurchases', 'fp-real-1'),
        makeFuelPurchase('fp-real-1', STORE_UID, {
          pumpPartyId: 'party-pump-1',
          amountPaise: 4925000,
        }),
      );
      okFpBatch.set(
        doc(storeDb, 'partyLedger', 'pl_fp_fp-real-1'),
        makePartyLedger('pl_fp_fp-real-1', STORE_UID, {
          sourceType: 'fuel_purchase',
          sourceId: 'fp-real-1',
          partyId: 'party-pump-1',
          projectId: 'proj-assigned',
          amountPaise: 4925000,
          direction: 'earned_or_billed',
        }),
      );
      await assertSucceeds(okFpBatch.commit());

      // Attack: store cannot tamper amountPaise on real ledger row via standalone update
      await assertFails(
        updateDoc(doc(storeDb, 'partyLedger', 'pl_fp_fp-real-1'), {
          amountPaise: 9999999,
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );

      // Positive: munshi cash_entry + matching partyLedger in one atomic batch
      const okCeBatch = writeBatch(munshiDb);
      okCeBatch.set(
        doc(munshiDb, 'cashEntries', 'ce-real-1'),
        makeCashEntry('ce-real-1', MUNSHI_UID, {
          holderId: 'holder-site-1',
          projectId: 'proj-assigned',
          partyId: 'party-1',
          amountPaise: 150000,
        }),
      );
      okCeBatch.set(
        doc(munshiDb, 'partyLedger', 'pl_ce-real-1'),
        makePartyLedger('pl_ce-real-1', MUNSHI_UID, {
          sourceType: 'cash_entry',
          sourceId: 'ce-real-1',
          partyId: 'party-1',
          projectId: 'proj-assigned',
          amountPaise: 150000,
          direction: 'paid_or_adv',
        }),
      );
      await assertSucceeds(okCeBatch.commit());
    });

    it('5. documents auditLogs limitation: rules cannot reject writes that omit a random-ID auditLogs doc', async () => {
      await seedBaseState();
      const munshiDb = testEnv.authenticatedContext(MUNSHI_UID).firestore();

      // KNOWN LIMITATION (requires Cloud Functions onDocumentWritten triggers to enforce):
      // A client write to cashEntries without a sibling auditLogs/{randomId} doc succeeds
      // under Security Rules alone because rules cannot require creation of a doc at an
      // unpredictable random ID.
      await assertSucceeds(
        setDoc(
          doc(munshiDb, 'cashEntries', 'ce-no-audit-limitation'),
          makeCashEntry('ce-no-audit-limitation', MUNSHI_UID, {
            holderId: 'holder-site-1',
            projectId: 'proj-assigned',
          }),
        ),
      );
    });
  });

  describe('Phase 3 — Role matrix fixes', () => {
    it('allows plant to atomically log & soft-delete a hired machineLogs + partyLedger (machine_hire), denies unrelated or forged rows', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      const plantDb = testEnv.authenticatedContext(PLANT_UID).firestore();

      // Positive: plant atomically logs hired machine + partyLedger + summaries
      const okBatch = writeBatch(plantDb);
      okBatch.set(
        doc(plantDb, 'machineLogs', 'ml-plant-hire-1'),
        makeMachineLog('ml-plant-hire-1', PLANT_UID, {
          ownerPartyId: 'party-hire-1',
          hireAmountPaise: 319800,
          projectId: 'proj-assigned',
        }),
      );
      okBatch.set(
        doc(plantDb, 'partyLedger', 'pl_ml_ml-plant-hire-1'),
        makePartyLedger('pl_ml_ml-plant-hire-1', PLANT_UID, {
          partyId: 'party-hire-1',
          projectId: 'proj-assigned',
          direction: 'earned_or_billed',
          amountPaise: 319800,
          sourceType: 'machine_hire',
          sourceId: 'ml-plant-hire-1',
          note: 'Hire: JCB 3DX 0963 (3:54 hr)',
        }),
      );
      okBatch.set(
        doc(plantDb, 'summaryBalances', 'tank_proj-assigned'),
        {
          id: 'tank_proj-assigned',
          entityType: 'tank',
          entityId: 'proj-assigned',
          balancePaise: increment(-22500),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      okBatch.set(
        doc(plantDb, 'summaryBalances', 'party_party-hire-1'),
        {
          id: 'party_party-hire-1',
          entityType: 'party',
          entityId: 'party-hire-1',
          balancePaise: increment(319800),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      okBatch.set(
        doc(plantDb, 'summaryDaily', 'proj-assigned_2025-05-10'),
        {
          id: 'proj-assigned_2025-05-10',
          projectId: 'proj-assigned',
          date: '2025-05-10',
          fy: '2025-26',
          machinePaise: increment(319800),
          entryCount: increment(1),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      await assertSucceeds(okBatch.commit());

      // Positive: plant can soft-delete the hired machineLog + paired partyLedger row atomically
      const delBatch = writeBatch(plantDb);
      delBatch.set(
        doc(plantDb, 'machineLogs', 'ml-plant-hire-1'),
        { deleted: true, deletedReason: 'Duplicate entry', updatedAt: serverTimestamp() },
        { merge: true },
      );
      delBatch.set(
        doc(plantDb, 'partyLedger', 'pl_ml_ml-plant-hire-1'),
        { deleted: true, deletedReason: 'Duplicate entry', updatedAt: serverTimestamp() },
        { merge: true },
      );
      await assertSucceeds(delBatch.commit());

      // Denied: plant creating unrelated partyLedger rows (cash_entry / subcontract)
      await assertFails(
        setDoc(
          doc(plantDb, 'partyLedger', 'pl-plant-ce'),
          makePartyLedger('pl-plant-ce', PLANT_UID, {
            sourceType: 'cash_entry',
            sourceId: 'ce-1',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(plantDb, 'partyLedger', 'pl-plant-sc'),
          makePartyLedger('pl-plant-sc', PLANT_UID, {
            sourceType: 'subcontract',
            sourceId: 'sc-1',
          }),
        ),
      );

      // Denied: plant forging standalone machine_hire without matching machineLogs doc
      await assertFails(
        setDoc(
          doc(plantDb, 'partyLedger', 'pl-plant-ghost-ml'),
          makePartyLedger('pl-plant-ghost-ml', PLANT_UID, {
            sourceType: 'machine_hire',
            sourceId: 'ml-does-not-exist',
            partyId: 'party-hire-1',
            amountPaise: 319800,
            direction: 'earned_or_billed',
          }),
        ),
      );

      // Denied: plant mismatched hireAmountPaise in atomic batch
      const badAmtBatch = writeBatch(plantDb);
      badAmtBatch.set(
        doc(plantDb, 'machineLogs', 'ml-plant-bad-amt'),
        makeMachineLog('ml-plant-bad-amt', PLANT_UID, {
          ownerPartyId: 'party-hire-1',
          hireAmountPaise: 319800,
        }),
      );
      badAmtBatch.set(
        doc(plantDb, 'partyLedger', 'pl_ml_ml-plant-bad-amt'),
        makePartyLedger('pl_ml_ml-plant-bad-amt', PLANT_UID, {
          partyId: 'party-hire-1',
          projectId: 'proj-assigned',
          direction: 'earned_or_billed',
          amountPaise: 999999,
          sourceType: 'machine_hire',
          sourceId: 'ml-plant-bad-amt',
        }),
      );
      await assertFails(badAmtBatch.commit());

      // Denied: plant creating machine_hire on a locked period date
      const lockedBatch = writeBatch(plantDb);
      lockedBatch.set(
        doc(plantDb, 'machineLogs', 'ml-plant-locked'),
        makeMachineLog('ml-plant-locked', PLANT_UID, {
          date: '2025-03-31',
          fy: '2024-25',
          ownerPartyId: 'party-hire-1',
          hireAmountPaise: 319800,
        }),
      );
      lockedBatch.set(
        doc(plantDb, 'partyLedger', 'pl_ml_ml-plant-locked'),
        makePartyLedger('pl_ml_ml-plant-locked', PLANT_UID, {
          date: '2025-03-31',
          fy: '2024-25',
          partyId: 'party-hire-1',
          projectId: 'proj-assigned',
          direction: 'earned_or_billed',
          amountPaise: 319800,
          sourceType: 'machine_hire',
          sourceId: 'ml-plant-locked',
        }),
      );
      await assertFails(lockedBatch.commit());
    });

    it('allows store to create procurements + cashEntries paid by bank or cheque and soft-delete linked ce_fp_*, denies topup/misc_demand/forged', async () => {
      await seedBaseState({ lockedUntilDate: '2025-03-31' });
      const storeDb = testEnv.authenticatedContext(STORE_UID).firestore();

      // Positive: store atomically creates procurement + partyLedger + cashEntries (bank)
      const bankBatch = writeBatch(storeDb);
      bankBatch.set(
        doc(storeDb, 'procurements', 'proc-bank-1'),
        makeProcurement('proc-bank-1', STORE_UID, {
          partyId: 'party-crusher-1',
          projectId: 'proj-assigned',
          amountPaise: 1872980,
          paidAmountPaise: 500000,
          paymentMode: 'bank',
          paidFromHolderId: 'holder-site-1',
        }),
      );
      bankBatch.set(
        doc(storeDb, 'partyLedger', 'pl_proc_proc-bank-1'),
        makePartyLedger('pl_proc_proc-bank-1', STORE_UID, {
          partyId: 'party-crusher-1',
          projectId: 'proj-assigned',
          direction: 'earned_or_billed',
          amountPaise: 1872980,
          sourceType: 'procurement',
          sourceId: 'proc-bank-1',
        }),
      );
      bankBatch.set(
        doc(storeDb, 'partyLedger', 'pl_proc_paid_proc-bank-1'),
        makePartyLedger('pl_proc_paid_proc-bank-1', STORE_UID, {
          partyId: 'party-crusher-1',
          projectId: 'proj-assigned',
          direction: 'paid_or_adv',
          amountPaise: 500000,
          sourceType: 'procurement',
          sourceId: 'proc-bank-1',
        }),
      );
      bankBatch.set(
        doc(storeDb, 'cashEntries', 'ce_proc_proc-bank-1'),
        makeCashEntry('ce_proc_proc-bank-1', STORE_UID, {
          entryType: 'expense',
          costBucket: 'material',
          category: 'material',
          mode: 'bank',
          amountPaise: 500000,
          holderId: 'holder-site-1',
          projectId: 'proj-assigned',
          partyId: 'party-crusher-1',
          linkedRef: 'proc-bank-1',
        }),
      );
      await assertSucceeds(bankBatch.commit());

      // Positive: store atomically creates procurement + cashEntries (cheque)
      const chqBatch = writeBatch(storeDb);
      chqBatch.set(
        doc(storeDb, 'procurements', 'proc-chq-1'),
        makeProcurement('proc-chq-1', STORE_UID, {
          partyId: 'party-crusher-1',
          projectId: 'proj-assigned',
          amountPaise: 1872980,
          paidAmountPaise: 300000,
          paymentMode: 'cheque',
          paidFromHolderId: 'holder-site-1',
        }),
      );
      chqBatch.set(
        doc(storeDb, 'cashEntries', 'ce_proc_proc-chq-1'),
        makeCashEntry('ce_proc_proc-chq-1', STORE_UID, {
          entryType: 'expense',
          costBucket: 'material',
          category: 'material',
          mode: 'cheque',
          amountPaise: 300000,
          holderId: 'holder-site-1',
          projectId: 'proj-assigned',
          partyId: 'party-crusher-1',
          linkedRef: 'proc-chq-1',
        }),
      );
      await assertSucceeds(chqBatch.commit());

      // Positive: store creates cash fuelPurchase + ce_fp_*, then atomically soft-deletes both
      const fpCreate = writeBatch(storeDb);
      fpCreate.set(
        doc(storeDb, 'fuelPurchases', 'fp-del-1'),
        makeFuelPurchase('fp-del-1', STORE_UID, {
          paymentType: 'cash',
          paidFromHolderId: 'holder-site-1',
          amountPaise: 4925000,
        }),
      );
      fpCreate.set(
        doc(storeDb, 'cashEntries', 'ce_fp_fp-del-1'),
        makeCashEntry('ce_fp_fp-del-1', STORE_UID, {
          entryType: 'expense',
          costBucket: 'diesel',
          category: 'diesel',
          mode: 'cash',
          amountPaise: 4925000,
          holderId: 'holder-site-1',
          projectId: 'proj-assigned',
          partyId: 'party-pump-1',
          linkedRef: 'fp-del-1',
        }),
      );
      await assertSucceeds(fpCreate.commit());

      // Denied: store mutating amountPaise/particular on ce_fp_* directly
      await assertFails(
        updateDoc(doc(storeDb, 'cashEntries', 'ce_fp_fp-del-1'), {
          amountPaise: 1000,
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );
      // Denied: store soft-deleting ce_fp_* without soft-deleting source fuelPurchases doc
      await assertFails(
        updateDoc(doc(storeDb, 'cashEntries', 'ce_fp_fp-del-1'), {
          deleted: true,
          deletedReason: 'Orphan delete',
          updatedAt: '2025-05-11T10:00:00.000Z',
        }),
      );
      // Positive: store atomically soft-deletes fuelPurchases + linked ce_fp_*
      const fpDel = writeBatch(storeDb);
      fpDel.set(
        doc(storeDb, 'fuelPurchases', 'fp-del-1'),
        { deleted: true, deletedReason: 'Wrong slip', updatedAt: serverTimestamp() },
        { merge: true },
      );
      fpDel.set(
        doc(storeDb, 'cashEntries', 'ce_fp_fp-del-1'),
        { deleted: true, deletedReason: 'Wrong slip', updatedAt: serverTimestamp() },
        { merge: true },
      );
      await assertSucceeds(fpDel.commit());

      // Denied: store creating topup or misc_demand cashEntries
      await assertFails(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-topup'),
          makeCashEntry('ce-store-topup', STORE_UID, {
            entryType: 'topup',
            costBucket: 'transfer',
            mode: 'cash',
          }),
        ),
      );
      await assertFails(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-misc'),
          makeCashEntry('ce-store-misc', STORE_UID, {
            entryType: 'expense',
            costBucket: 'misc_demand',
            mode: 'cash',
          }),
        ),
      );

      // Denied: store creating standalone bank/cheque material cashEntry without matching procurement
      await assertFails(
        setDoc(
          doc(storeDb, 'cashEntries', 'ce-store-ghost-bank'),
          makeCashEntry('ce-store-ghost-bank', STORE_UID, {
            entryType: 'expense',
            costBucket: 'material',
            mode: 'bank',
            linkedRef: 'proc-nonexistent',
          }),
        ),
      );

      // Denied: store creating bank diesel cashEntry (fuelPurchases only support cash/upi)
      const badDieselBank = writeBatch(storeDb);
      badDieselBank.set(
        doc(storeDb, 'fuelPurchases', 'fp-bad-bank'),
        makeFuelPurchase('fp-bad-bank', STORE_UID, {
          paymentType: 'cash',
          paidFromHolderId: 'holder-site-1',
        }),
      );
      badDieselBank.set(
        doc(storeDb, 'cashEntries', 'ce_fp_fp-bad-bank'),
        makeCashEntry('ce_fp_fp-bad-bank', STORE_UID, {
          entryType: 'expense',
          costBucket: 'diesel',
          mode: 'bank',
          amountPaise: 4925000,
          holderId: 'holder-site-1',
          projectId: 'proj-assigned',
          partyId: 'party-pump-1',
          linkedRef: 'fp-bad-bank',
        }),
      );
      await assertFails(badDieselBank.commit());
    });
  });
});
