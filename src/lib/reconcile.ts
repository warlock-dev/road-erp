/**
 * Owner-only Balance Reconciliation (Dry Run + Apply) & Damaged Records Report (Items 1–3).
 *
 * Recomputes every `summaryBalances` (holders, parties, tanks) and `summaryDaily`
 * strictly from source records via the pure `effectsOf` posting engine.
 */

import { collection, doc, getDocs, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { effectsOf, type DailyDelta } from './postingEngine';
import type {
  AttendanceRecord,
  CashEntry,
  CashHolder,
  CompanySettings,
  FuelPurchase,
  MachineLog,
  Party,
  PartyLedgerEntry,
  Procurement,
  RentDue,
  SubcontractEntry,
  SummaryBalance,
  SummaryDaily,
  UserProfile,
} from './schema';
import { newClientId } from './ids';
import { isTourModeWriteBlocked } from './firestoreService';

export interface BalanceDiffRow {
  key: string; // e.g. "holder_h1", "party_p1", "tank_proj1"
  entityType: 'holder' | 'party' | 'tank';
  entityId: string;
  storedPaise: number;
  expectedPaise: number;
  diffPaise: number;
}

export interface DailyDiffRow {
  key: string;
  projectId: string;
  date: string;
  fy: string;
  stored: Partial<SummaryDaily>;
  expected: DailyDelta;
  changedFields: string[];
}

export interface DamagedRecordItem {
  item: 'Item 1 (missing handover_in)' | 'Item 2 (orphan/mismatched handover_in)' | 'Item 3 (dropped linkedRef / double partyLedger)';
  docId: string;
  date: string;
  amountPaise: number;
  detail: string;
}

export interface ReconcileReport {
  dryRun: boolean;
  balanceDiffs: BalanceDiffRow[];
  dailyDiffs: DailyDiffRow[];
  damaged: DamagedRecordItem[];
  appliedCount: number;
}

export interface ReconcileSourceSnapshot {
  cashHolders: CashHolder[];
  parties: Party[];
  cashEntries: CashEntry[];
  partyLedger: PartyLedgerEntry[];
  fuelPurchases: FuelPurchase[];
  machineLogs: MachineLog[];
  procurements: Procurement[];
  subcontractEntries: SubcontractEntry[];
  attendance: AttendanceRecord[];
  rentDues: RentDue[];
  summaryBalances: SummaryBalance[];
  summaryDaily: SummaryDaily[];
}

/**
 * Pure scanner detecting records damaged by historical Phase 1 bugs (Items 1, 2, 3).
 */
export function findDamagedRecords(
  cashEntries: CashEntry[],
  partyLedger: PartyLedgerEntry[]
): DamagedRecordItem[] {
  const damaged: DamagedRecordItem[] = [];
  const activeCash = cashEntries.filter((c) => !c.deleted);
  const cashById = new Map(cashEntries.map((c) => [c.id, c]));
  const activePlIds = new Set(partyLedger.filter((l) => !l.deleted).map((l) => l.id));

  for (const ce of activeCash) {
    // Item 1: handover_out with no matching active handover_in for current counterpartHolderId
    if (ce.entryType === 'handover_out' && ce.counterpartHolderId) {
      const pairs = activeCash.filter(
        (x) =>
          x.entryType === 'handover_in' &&
          x.linkedRef === ce.id &&
          x.holderId === ce.counterpartHolderId
      );
      if (pairs.length !== 1) {
        damaged.push({
          item: 'Item 1 (missing handover_in)',
          docId: ce.id,
          date: ce.date,
          amountPaise: ce.amountPaise,
          detail: `handover_out to ${ce.counterpartHolderId} has ${pairs.length} active matching handover_in row(s).`,
        });
      }
    }

    // Item 2: orphan or recipient-mismatched handover_in
    if (ce.entryType === 'handover_in' && ce.linkedRef) {
      const out = cashById.get(ce.linkedRef);
      if (!out || out.deleted || out.counterpartHolderId !== ce.holderId) {
        damaged.push({
          item: 'Item 2 (orphan/mismatched handover_in)',
          docId: ce.id,
          date: ce.date,
          amountPaise: ce.amountPaise,
          detail: !out
            ? `Linked handover_out ${ce.linkedRef} does not exist.`
            : out.deleted
              ? `Linked handover_out ${ce.linkedRef} is deleted.`
              : `Recipient mismatch: out targets ${out.counterpartHolderId}, in belongs to ${ce.holderId}.`,
        });
      }
    }

    // Item 3: auto-created cash entry ID that lost linkedRef OR produced a duplicate pl_ce_* ledger row
    const isAutoId =
      ce.id.startsWith('ce_fp_') ||
      ce.id.startsWith('ce_proc_') ||
      ce.id.startsWith('ce_pr_');
    if (isAutoId && !ce.linkedRef) {
      damaged.push({
        item: 'Item 3 (dropped linkedRef / double partyLedger)',
        docId: ce.id,
        date: ce.date,
        amountPaise: ce.amountPaise,
        detail: `Auto-created cash entry is missing linkedRef (may have double-posted on edit).`,
      });
    }
    if (isAutoId && activePlIds.has(`pl_${ce.id}`)) {
      damaged.push({
        item: 'Item 3 (dropped linkedRef / double partyLedger)',
        docId: ce.id,
        date: ce.date,
        amountPaise: ce.amountPaise,
        detail: `Duplicate manual ledger doc pl_${ce.id} exists alongside source posting.`,
      });
    }
  }

  return damaged;
}

/**
 * Pure computation of balance & daily summary diffs from an in-memory snapshot.
 */
export function computeReconcilePlan(
  snap: ReconcileSourceSnapshot,
  fyStartMonth: number
): Omit<ReconcileReport, 'dryRun' | 'appliedCount'> {
  const ctx = { fyStartMonth, actorUid: 'system', nowIso: new Date().toISOString() };
  const expBalances = new Map<string, { entityType: 'holder' | 'party' | 'tank'; entityId: string; balancePaise: number }>();
  const expDaily = new Map<string, DailyDelta>();

  const addBal = (entityType: 'holder' | 'party' | 'tank', entityId: string, delta: number) => {
    if (!entityId || delta === 0) return;
    const key = `${entityType}_${entityId}`;
    const cur = expBalances.get(key);
    if (cur) cur.balancePaise += delta;
    else expBalances.set(key, { entityType, entityId, balancePaise: delta });
  };

  const mergeDaily = (d: DailyDelta) => {
    const key = `${d.projectId}_${d.date}`;
    const cur = expDaily.get(key);
    if (!cur) {
      expDaily.set(key, { ...d });
      return;
    }
    cur.cashSpentPaise += d.cashSpentPaise;
    cur.cashTopupPaise += d.cashTopupPaise;
    cur.materialPaise += d.materialPaise;
    cur.dieselPaise += d.dieselPaise;
    cur.machinePaise += d.machinePaise;
    cur.labourPaise += d.labourPaise;
    cur.subcontractPaise += d.subcontractPaise;
    cur.overheadPaise += d.overheadPaise;
    cur.entryCount += d.entryCount;
  };

  // Opening balances from holders
  for (const h of snap.cashHolders) {
    if (!h.deleted) addBal('holder', h.id, h.openingPaise || 0);
  }
  // Opening balances from parties (only when no active opening doc exists in partyLedger)
  const partiesWithOpenDoc = new Set(
    snap.partyLedger
      .filter((l) => !l.deleted && l.sourceType === 'opening')
      .map((l) => l.partyId)
  );
  for (const p of snap.parties) {
    if (!p.deleted && !partiesWithOpenDoc.has(p.id) && p.openingBalancePaise) {
      addBal('party', p.id, p.openingBalancePaise);
    }
  }

  // Feed every active source record through pure effectsOf()
  for (const ce of snap.cashEntries) {
    const eff = effectsOf({ kind: 'cashEntry', rec: ce }, ctx);
    // Count only holder balance directly from cashEntries (partyLedger is counted below)
    if (!ce.deleted) {
      const own = eff.balances.get(`holder_${ce.holderId}`);
      if (own) addBal('holder', ce.holderId, own.delta);
    }
    for (const [, d] of eff.daily) mergeDaily(d);
  }
  for (const pl of snap.partyLedger) {
    const eff = effectsOf({ kind: 'partyLedger', rec: pl }, ctx);
    for (const [, b] of eff.balances) addBal(b.entityType, b.entityId, b.delta);
  }
  for (const fp of snap.fuelPurchases) {
    const eff = effectsOf({ kind: 'fuelPurchase', rec: fp }, ctx);
    const tk = eff.balances.get(`tank_${fp.projectId}`);
    if (tk) addBal('tank', fp.projectId, tk.delta);
    for (const [, d] of eff.daily) mergeDaily(d);
  }
  for (const ml of snap.machineLogs) {
    const eff = effectsOf({ kind: 'machineLog', rec: ml }, ctx);
    const tk = eff.balances.get(`tank_${ml.projectId}`);
    if (tk) addBal('tank', ml.projectId, tk.delta);
    for (const [, d] of eff.daily) mergeDaily(d);
  }
  for (const pr of snap.procurements) {
    const eff = effectsOf({ kind: 'procurement', rec: pr }, ctx);
    for (const [, d] of eff.daily) mergeDaily(d);
  }
  for (const se of snap.subcontractEntries) {
    const eff = effectsOf({ kind: 'subcontractEntry', rec: se }, ctx);
    for (const [, d] of eff.daily) mergeDaily(d);
  }
  for (const att of snap.attendance) {
    const eff = effectsOf({ kind: 'attendance', rec: att }, ctx);
    for (const [, d] of eff.daily) mergeDaily(d);
  }
  for (const rd of snap.rentDues) {
    const eff = effectsOf({ kind: 'rentDue', rec: rd }, ctx);
    for (const [, d] of eff.daily) mergeDaily(d);
  }

  // Diff summaryBalances
  const storedBalMap = new Map<string, SummaryBalance>();
  for (const s of snap.summaryBalances) storedBalMap.set(s.id, s);

  const allBalKeys = new Set<string>([...expBalances.keys(), ...storedBalMap.keys()]);
  const balanceDiffs: BalanceDiffRow[] = [];
  for (const key of allBalKeys) {
    const expObj = expBalances.get(key);
    const actObj = storedBalMap.get(key);
    const expectedPaise = expObj?.balancePaise || 0;
    const storedPaise = actObj?.balancePaise || 0;
    if (expectedPaise !== storedPaise) {
      const entityType =
        expObj?.entityType ||
        actObj?.entityType ||
        (key.startsWith('holder_') ? 'holder' : key.startsWith('tank_') ? 'tank' : 'party');
      const entityId = expObj?.entityId || actObj?.entityId || key.slice(entityType.length + 1);
      balanceDiffs.push({
        key,
        entityType,
        entityId,
        storedPaise,
        expectedPaise,
        diffPaise: expectedPaise - storedPaise,
      });
    }
  }
  balanceDiffs.sort((a, b) => Math.abs(b.diffPaise) - Math.abs(a.diffPaise));

  // Diff summaryDaily
  const storedDailyMap = new Map<string, SummaryDaily>();
  for (const d of snap.summaryDaily) storedDailyMap.set(d.id, d);

  const dailyFields: Array<keyof DailyDelta & keyof SummaryDaily> = [
    'cashSpentPaise',
    'cashTopupPaise',
    'materialPaise',
    'dieselPaise',
    'machinePaise',
    'labourPaise',
    'subcontractPaise',
    'overheadPaise',
    'entryCount',
  ];

  const allDayKeys = new Set<string>([...expDaily.keys(), ...storedDailyMap.keys()]);
  const dailyDiffs: DailyDiffRow[] = [];
  for (const key of allDayKeys) {
    const exp = expDaily.get(key) || {
      projectId: storedDailyMap.get(key)?.projectId || '',
      date: storedDailyMap.get(key)?.date || '',
      fy: storedDailyMap.get(key)?.fy || '',
      cashSpentPaise: 0,
      cashTopupPaise: 0,
      materialPaise: 0,
      dieselPaise: 0,
      machinePaise: 0,
      labourPaise: 0,
      subcontractPaise: 0,
      overheadPaise: 0,
      entryCount: 0,
    };
    const act: Partial<SummaryDaily> = storedDailyMap.get(key) || {};
    const changedFields = dailyFields.filter((f) => Number(act[f] || 0) !== Number(exp[f] || 0));
    if (changedFields.length > 0 && exp.projectId && exp.date) {
      dailyDiffs.push({
        key,
        projectId: exp.projectId,
        date: exp.date,
        fy: exp.fy,
        stored: act,
        expected: exp,
        changedFields,
      });
    }
  }

  return {
    balanceDiffs,
    dailyDiffs,
    damaged: findDamagedRecords(snap.cashEntries, snap.partyLedger),
  };
}

/**
 * Owner-only live Firestore runner.
 * `dryRun: true` scans everything without writing a single byte.
 * `dryRun: false` writes ONLY the differing summaryBalances & summaryDaily docs (chunked <=400 ops).
 */
export async function recalculateAllBalances(
  actor: UserProfile,
  settings: CompanySettings,
  dryRun: boolean
): Promise<ReconcileReport> {
  if (isTourModeWriteBlocked('Recalculate Balances')) {
    return { dryRun: true, balanceDiffs: [], dailyDiffs: [], damaged: [], appliedCount: 0 };
  }
  if (actor.role !== 'owner') {
    throw new Error('Only the Owner can run balance recalculation.');
  }
  if (!db) throw new Error('Firebase is not configured yet.');

  const fetchCol = async <T,>(name: string): Promise<T[]> => {
    const s = await getDocs(collection(db!, name));
    return s.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
  };

  const [
    cashHolders,
    parties,
    cashEntries,
    partyLedger,
    fuelPurchases,
    machineLogs,
    procurements,
    subcontractEntries,
    attendance,
    rentDues,
    summaryBalances,
    summaryDaily,
  ] = await Promise.all([
    fetchCol<CashHolder>('cashHolders'),
    fetchCol<Party>('parties'),
    fetchCol<CashEntry>('cashEntries'),
    fetchCol<PartyLedgerEntry>('partyLedger'),
    fetchCol<FuelPurchase>('fuelPurchases'),
    fetchCol<MachineLog>('machineLogs'),
    fetchCol<Procurement>('procurements'),
    fetchCol<SubcontractEntry>('subcontractEntries'),
    fetchCol<AttendanceRecord>('attendance'),
    fetchCol<RentDue>('rentDues'),
    fetchCol<SummaryBalance>('summaryBalances'),
    fetchCol<SummaryDaily>('summaryDaily'),
  ]);

  const plan = computeReconcilePlan(
    {
      cashHolders,
      parties,
      cashEntries,
      partyLedger,
      fuelPurchases,
      machineLogs,
      procurements,
      subcontractEntries,
      attendance,
      rentDues,
      summaryBalances,
      summaryDaily,
    },
    settings.fyStartMonth
  );

  if (dryRun) {
    return { ...plan, dryRun: true, appliedCount: 0 };
  }

  let appliedCount = 0;
  const writes: Array<{ col: string; id: string; data: Record<string, unknown> }> = [];

  for (const b of plan.balanceDiffs) {
    writes.push({
      col: 'summaryBalances',
      id: b.key,
      data: {
        id: b.key,
        entityType: b.entityType,
        entityId: b.entityId,
        balancePaise: b.expectedPaise,
        updatedAt: serverTimestamp(),
      },
    });
  }
  for (const d of plan.dailyDiffs) {
    writes.push({
      col: 'summaryDaily',
      id: d.key,
      data: {
        id: d.key,
        projectId: d.projectId,
        date: d.date,
        fy: d.fy,
        cashSpentPaise: d.expected.cashSpentPaise,
        cashTopupPaise: d.expected.cashTopupPaise,
        materialPaise: d.expected.materialPaise,
        dieselPaise: d.expected.dieselPaise,
        machinePaise: d.expected.machinePaise,
        labourPaise: d.expected.labourPaise,
        subcontractPaise: d.expected.subcontractPaise,
        overheadPaise: d.expected.overheadPaise,
        entryCount: d.expected.entryCount,
        updatedAt: serverTimestamp(),
      },
    });
  }

  for (let i = 0; i < writes.length; i += 350) {
    const batch = writeBatch(db);
    for (const w of writes.slice(i, i + 350)) {
      batch.set(doc(db, w.col, w.id), w.data, { merge: true });
      appliedCount++;
    }
    await batch.commit();
  }

  const auditId = newClientId('aud');
  const auditBatch = writeBatch(db);
  auditBatch.set(doc(db, 'auditLogs', auditId), {
    id: auditId,
    at: serverTimestamp(),
    byUid: actor.uid,
    byName: (actor.name || 'Owner').slice(0, 100),
    action: 'update',
    collection: 'summaryBalances',
    docId: 'recalculate_all',
    before: { balanceDiffs: plan.balanceDiffs.length, dailyDiffs: plan.dailyDiffs.length },
    after: { appliedCount, damagedFound: plan.damaged.length },
    reason: 'Owner balance recalculation',
  });
  await auditBatch.commit();

  return { ...plan, dryRun: false, appliedCount };
}
