/**
 * Independent accounting oracle that recomputes every expected summary balance
 * and daily total strictly from source records in the InMemoryFirestore store.
 *
 * Invariant asserted after every write path:
 * - summaryBalances/holder_{id} == openingPaise + sum(active inflows - outflows)
 * - summaryBalances/party_{id}  == (no opening doc ? openingBalancePaise : 0) + sum(active earned - paid)
 * - summaryBalances/tank_{proj} == sum(active fuelPurchases.qtyMl) - sum(active machineLogs.dieselMl)
 * - summaryDaily/{proj}_{date}  == totals strictly from active source records
 *   (handovers are internal transfers and MUST NOT inflate cashSpentPaise or cashTopupPaise)
 */

import { isCashInflow, type AttendanceRecord, type CashEntry, type CashHolder, type FuelPurchase, type MachineLog, type Party, type PartyLedgerEntry, type Procurement, type RentDue, type SiteTransfer, type StockMovement, type SubcontractEntry, type SummaryBalance, type SummaryDaily } from '../schema';
import type { InMemoryFirestore } from './firestoreMock';

export interface DailyExpected {
  projectId: string;
  date: string;
  cashSpentPaise: number;
  cashTopupPaise: number;
  materialPaise: number;
  dieselPaise: number;
  machinePaise: number;
  labourPaise: number;
  subcontractPaise: number;
  overheadPaise: number;
}

export interface RecomputedState {
  holders: Map<string, number>;
  parties: Map<string, number>;
  tanks: Map<string, number>;
  daily: Map<string, DailyExpected>;
}

export interface InvariantViolation {
  kind: 'holder' | 'party' | 'tank' | 'daily' | 'pair' | 'stock';
  key: string;
  field: string;
  expected: number | string | boolean;
  actual: number | string | boolean;
  message: string;
}

function getDaily(map: Map<string, DailyExpected>, projectId: string, date: string): DailyExpected {
  const key = `${projectId}_${date}`;
  let row = map.get(key);
  if (!row) {
    row = {
      projectId,
      date,
      cashSpentPaise: 0,
      cashTopupPaise: 0,
      materialPaise: 0,
      dieselPaise: 0,
      machinePaise: 0,
      labourPaise: 0,
      subcontractPaise: 0,
      overheadPaise: 0,
    };
    map.set(key, row);
  }
  return row;
}

function addMap(map: Map<string, number>, key: string, delta: number) {
  map.set(key, (map.get(key) || 0) + delta);
}

/**
 * Computes expected balances strictly from source records.
 */
export function recomputeFromSource(store: InMemoryFirestore): RecomputedState {
  const holders = new Map<string, number>();
  const parties = new Map<string, number>();
  const tanks = new Map<string, number>();
  const daily = new Map<string, DailyExpected>();

  // 1) Holders: openingPaise + active cashEntries
  for (const h of store.readAll('cashHolders') as unknown as CashHolder[]) {
    if (!h.deleted) addMap(holders, h.id, h.openingPaise || 0);
  }
  for (const ce of store.readAll('cashEntries') as unknown as CashEntry[]) {
    if (ce.deleted) continue;
    const inflow = isCashInflow(ce.entryType);
    addMap(holders, ce.holderId, inflow ? ce.amountPaise : -ce.amountPaise);

    // Daily summary: exclude internal handovers and owner-only misc_demand
    const isHandover = ce.entryType === 'handover_out' || ce.entryType === 'handover_in';
    if (ce.projectId && !isHandover && ce.costBucket !== 'misc_demand' && !ce.linkedRef) {
      const d = getDaily(daily, ce.projectId, ce.date);
      if (inflow) {
        d.cashTopupPaise += ce.amountPaise;
      } else {
        d.cashSpentPaise += ce.amountPaise;
        if (ce.costBucket === 'material') d.materialPaise += ce.amountPaise;
        else if (ce.costBucket === 'diesel') d.dieselPaise += ce.amountPaise;
        else if (ce.costBucket === 'machine') d.machinePaise += ce.amountPaise;
        else if (ce.costBucket === 'labour') d.labourPaise += ce.amountPaise;
        else if (ce.costBucket === 'subcontract') d.subcontractPaise += ce.amountPaise;
        else if (ce.costBucket === 'overhead') d.overheadPaise += ce.amountPaise;
      }
    }
  }

  // 2) Parties: expected balance directly from source records (opening + active partyLedger)
  const activeLedger = (store.readAll('partyLedger') as unknown as PartyLedgerEntry[]).filter(
    (l) => !l.deleted
  );
  const partiesWithOpenDoc = new Set(
    activeLedger.filter((l) => l.sourceType === 'opening').map((l) => l.partyId)
  );
  for (const p of store.readAll('parties') as unknown as Party[]) {
    if (p.deleted) continue;
    if (!partiesWithOpenDoc.has(p.id) && p.openingBalancePaise) {
      addMap(parties, p.id, p.openingBalancePaise);
    }
  }
  for (const pl of activeLedger) {
    addMap(
      parties,
      pl.partyId,
      pl.direction === 'earned_or_billed' ? pl.amountPaise : -pl.amountPaise
    );
  }

  // 3) Tanks & Daily from fuelPurchases
  for (const fp of store.readAll('fuelPurchases') as unknown as FuelPurchase[]) {
    if (fp.deleted) continue;
    addMap(tanks, fp.projectId, fp.qtyMl);
    const d = getDaily(daily, fp.projectId, fp.date);
    d.dieselPaise += fp.amountPaise;
  }

  // 4) Tanks & Daily from machineLogs
  for (const ml of store.readAll('machineLogs') as unknown as MachineLog[]) {
    if (ml.deleted) continue;
    if (ml.dieselMl > 0) addMap(tanks, ml.projectId, -ml.dieselMl);
    if (ml.ownerPartyId && ml.hireAmountPaise && ml.hireAmountPaise > 0) {
      const d = getDaily(daily, ml.projectId, ml.date);
      d.machinePaise += ml.hireAmountPaise;
    }
  }

  // 5) Daily from procurements
  for (const pr of store.readAll('procurements') as unknown as Procurement[]) {
    if (pr.deleted) continue;
    const d = getDaily(daily, pr.projectId, pr.date);
    d.materialPaise += pr.amountPaise;
  }

  // 6) Daily from subcontractEntries
  for (const se of store.readAll('subcontractEntries') as unknown as SubcontractEntry[]) {
    if (se.deleted) continue;
    if (se.entryType === 'measurement' && se.amountPaise && se.amountPaise > 0) {
      const d = getDaily(daily, se.projectId, se.date);
      d.subcontractPaise += se.amountPaise;
    }
  }

  // 7) Daily from attendance
  for (const att of store.readAll('attendance') as unknown as AttendanceRecord[]) {
    if (att.deleted) continue;
    const total = att.wageEarnedPaise + att.khorakiPaise;
    if (total > 0) {
      const d = getDaily(daily, att.projectId, att.date);
      d.labourPaise += total;
    }
  }

  // 8) Daily from rentDues
  for (const rd of store.readAll('rentDues') as unknown as RentDue[]) {
    if (rd.deleted) continue;
    if (rd.duePaise > 0) {
      const d = getDaily(daily, rd.projectId, rd.dueDate);
      d.overheadPaise += rd.duePaise;
    }
  }

  return { holders, parties, tanks, daily };
}

/**
 * Checks every summary balance, daily total, handover pair, and source-to-ledger link.
 */
export function checkInvariants(store: InMemoryFirestore): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  const expected = recomputeFromSource(store);
  const summaries = store.readAll('summaryBalances') as unknown as Array<
    SummaryBalance & { _id: string }
  >;
  const summaryMap = new Map<string, number>();
  for (const s of summaries) {
    summaryMap.set(s._id, s.balancePaise || 0);
  }

  const checkBalanceMap = (
    kind: 'holder' | 'party' | 'tank',
    prefix: string,
    expMap: Map<string, number>
  ) => {
    const allIds = new Set<string>(expMap.keys());
    for (const s of summaries) {
      if (s._id.startsWith(prefix)) allIds.add(s._id.slice(prefix.length));
    }
    for (const id of allIds) {
      const exp = expMap.get(id) || 0;
      const act = summaryMap.get(`${prefix}${id}`) || 0;
      if (exp !== act) {
        violations.push({
          kind,
          key: `${prefix}${id}`,
          field: 'balancePaise',
          expected: exp,
          actual: act,
          message: `${prefix}${id} mismatch: expected ${exp}, stored ${act}`,
        });
      }
    }
  };

  checkBalanceMap('holder', 'holder_', expected.holders);
  checkBalanceMap('party', 'party_', expected.parties);
  checkBalanceMap('tank', 'tank_', expected.tanks);

  // Daily summaries
  const storedDaily = store.readAll('summaryDaily') as unknown as Array<
    SummaryDaily & { _id: string }
  >;
  const storedDailyMap = new Map<string, SummaryDaily>();
  for (const d of storedDaily) storedDailyMap.set(d._id, d);

  const allDayKeys = new Set<string>([...expected.daily.keys(), ...storedDailyMap.keys()]);
  const dailyFields: Array<keyof DailyExpected & keyof SummaryDaily> = [
    'cashSpentPaise',
    'cashTopupPaise',
    'materialPaise',
    'dieselPaise',
    'machinePaise',
    'labourPaise',
    'subcontractPaise',
    'overheadPaise',
  ];
  for (const key of allDayKeys) {
    const exp = expected.daily.get(key);
    const act = storedDailyMap.get(key);
    for (const f of dailyFields) {
      const ev = exp ? Number(exp[f] || 0) : 0;
      const av = act ? Number(act[f] || 0) : 0;
      if (ev !== av) {
        violations.push({
          kind: 'daily',
          key,
          field: f,
          expected: ev,
          actual: av,
          message: `summaryDaily/${key}.${f} mismatch: expected ${ev}, stored ${av}`,
        });
      }
    }
  }

  // Handover pair parity
  const allCash = store.readAll('cashEntries') as unknown as CashEntry[];
  const activeCash = allCash.filter((c) => !c.deleted);
  const cashById = new Map<string, CashEntry>(allCash.map((c) => [c.id, c]));

  for (const c of activeCash) {
    if (c.entryType === 'handover_out' && c.counterpartHolderId) {
      const matchingActiveIn = activeCash.filter(
        (x) =>
          x.entryType === 'handover_in' &&
          x.linkedRef === c.id &&
          x.holderId === c.counterpartHolderId
      );
      if (matchingActiveIn.length !== 1) {
        violations.push({
          kind: 'pair',
          key: c.id,
          field: 'handover_in',
          expected: 1,
          actual: matchingActiveIn.length,
          message: `handover_out ${c.id} to ${c.counterpartHolderId} expected 1 active handover_in, found ${matchingActiveIn.length}`,
        });
      } else if (matchingActiveIn[0].amountPaise !== c.amountPaise) {
        violations.push({
          kind: 'pair',
          key: c.id,
          field: 'amountPaise',
          expected: c.amountPaise,
          actual: matchingActiveIn[0].amountPaise,
          message: `handover pair ${c.id} amount mismatch`,
        });
      }
    }
    if (c.entryType === 'handover_in' && c.linkedRef) {
      const out = cashById.get(c.linkedRef);
      if (!out || out.deleted || out.counterpartHolderId !== c.holderId) {
        violations.push({
          kind: 'pair',
          key: c.id,
          field: 'handover_out',
          expected: true,
          actual: false,
          message: `orphan handover_in ${c.id} (out=${c.linkedRef})`,
        });
      }
    }
  }

  // Disputed material siteTransfer must return stock to sender (net 0 out+in on fromProjectId)
  const transfers = store.readAll('siteTransfers') as unknown as SiteTransfer[];
  const stockMoves = (store.readAll('stockMovements') as unknown as StockMovement[]).filter(
    (m) => !m.deleted
  );
  for (const tr of transfers) {
    if (!tr.deleted && tr.status === 'disputed' && tr.itemType === 'material' && tr.materialId) {
      const netFrom = stockMoves
        .filter((m) => m.refId === tr.id && m.projectId === tr.fromProjectId)
        .reduce((acc, m) => acc + (m.direction === 'in' ? m.qtyScaled : -m.qtyScaled), 0);
      if (netFrom !== 0) {
        violations.push({
          kind: 'stock',
          key: tr.id,
          field: 'fromProjectStockNet',
          expected: 0,
          actual: netFrom,
          message: `Disputed transfer ${tr.id} left ${netFrom} net stock delta on sender ${tr.fromProjectId}`,
        });
      }
    }
  }

  // Source-to-partyLedger parity checks (detects silent imports & dropped postings)
  const activePl = (store.readAll('partyLedger') as unknown as PartyLedgerEntry[]).filter(
    (l) => !l.deleted
  );
  const plBySourceKey = new Set(activePl.map((l) => `${l.sourceType}:${l.sourceId}:${l.partyId}:${l.direction}`));

  for (const att of store.readAll('attendance') as unknown as AttendanceRecord[]) {
    if (!att.deleted && att.wageEarnedPaise + att.khorakiPaise > 0) {
      const k = `attendance:${att.id}:${att.personId}:earned_or_billed`;
      if (!plBySourceKey.has(k)) {
        violations.push({
          kind: 'party',
          key: att.id,
          field: 'partyLedger',
          expected: true,
          actual: false,
          message: `Active attendance ${att.id} missing partyLedger row`,
        });
      }
    }
  }

  for (const se of store.readAll('subcontractEntries') as unknown as SubcontractEntry[]) {
    if (!se.deleted && se.entryType === 'measurement' && (se.amountPaise || 0) > 0) {
      const k = `subcontract:${se.subcontractId}:${se.partyId}:earned_or_billed`;
      const exact = activePl.some(
        (l) =>
          l.sourceType === 'subcontract' &&
          (l.id === `pl_sc_${se.id}` || l.sourceId === se.id)
      );
      if (!exact && !plBySourceKey.has(k)) {
        violations.push({
          kind: 'party',
          key: se.id,
          field: 'partyLedger',
          expected: true,
          actual: false,
          message: `Active subcontract measurement ${se.id} missing partyLedger row`,
        });
      }
    }
  }

  for (const fp of store.readAll('fuelPurchases') as unknown as FuelPurchase[]) {
    if (fp.deleted) continue;
    if (fp.paymentType === 'credit') {
      const hasPl = activePl.some((l) => l.sourceType === 'fuel_purchase' && l.sourceId === fp.id);
      if (!hasPl) {
        violations.push({
          kind: 'party',
          key: fp.id,
          field: 'partyLedger',
          expected: true,
          actual: false,
          message: `Active credit fuel purchase ${fp.id} missing partyLedger row`,
        });
      }
    } else {
      const hasCe = activeCash.some((c) => c.linkedRef === fp.id);
      if (!hasCe) {
        violations.push({
          kind: 'holder',
          key: fp.id,
          field: 'cashEntry',
          expected: true,
          actual: false,
          message: `Active ${fp.paymentType} fuel purchase ${fp.id} has no cashEntry payment record`,
        });
      }
    }
  }

  for (const pr of store.readAll('procurements') as unknown as Procurement[]) {
    if (pr.deleted) continue;
    const hasPl = activePl.some((l) => l.sourceType === 'procurement' && l.sourceId === pr.id);
    if (!hasPl) {
      violations.push({
        kind: 'party',
        key: pr.id,
        field: 'partyLedger',
        expected: true,
        actual: false,
        message: `Active procurement ${pr.id} missing partyLedger row`,
      });
    }
    const hasSm = stockMoves.some((m) => m.refType === 'purchase' && m.refId === pr.id);
    if (!hasSm) {
      violations.push({
        kind: 'stock',
        key: pr.id,
        field: 'stockMovement',
        expected: true,
        actual: false,
        message: `Active procurement ${pr.id} missing stockMovement row`,
      });
    }
  }

  return violations;
}
