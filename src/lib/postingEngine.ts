/**
 * Pure Accounting Posting Engine — Single Source of Truth for ALL side effects.
 *
 * Every create, edit, soft-delete, restore, import, and balance reconciliation
 * computes:
 *   effects = diffEffects(effectsOf(next), effectsOf(old))
 *
 * Zero Firebase imports: returns pure, deterministic delta objects so every
 * posting rule is unit-testable and impossible to drift between screens.
 */

import { getFY } from './dates';
import { formatINR } from './money';
import {
  isCashInflow,
  type AttendanceRecord,
  type CashEntry,
  type FuelPurchase,
  type MachineLog,
  type PartyLedgerEntry,
  type PaymentRun,
  type Procurement,
  type RentDue,
  type SiteTransfer,
  type StockMovement,
  type Subcontract,
  type SubcontractEntry,
} from './schema';

export interface DailyDelta {
  projectId: string;
  date: string;
  fy: string;
  cashSpentPaise: number;
  cashTopupPaise: number;
  materialPaise: number;
  dieselPaise: number;
  machinePaise: number;
  labourPaise: number;
  subcontractPaise: number;
  overheadPaise: number;
  entryCount: number;
}

export interface DerivedDocSpec {
  collection: 'partyLedger' | 'cashEntries' | 'stockMovements';
  id: string;
  active: boolean;
  data: Record<string, unknown>;
}

export interface PostingEffects {
  /** key = `${entityType}_${entityId}`, value = signed delta (paise, or ml for tank) */
  balances: Map<string, { entityType: 'holder' | 'party' | 'tank'; entityId: string; delta: number }>;
  /** key = `${projectId}_${date}` */
  daily: Map<string, DailyDelta>;
  /** key = `${collection}/${id}` */
  derived: Map<string, DerivedDocSpec>;
}

export interface PostingContext {
  fyStartMonth: number;
  actorUid: string;
  nowIso: string;
  /** Optional legacy pair ID override for existing handover_in docs */
  legacyHandoverPairId?: string;
}

export type PostingRecord =
  | { kind: 'cashEntry'; rec: CashEntry | null | undefined }
  | { kind: 'partyLedger'; rec: PartyLedgerEntry | null | undefined }
  | { kind: 'subcontract'; rec: Subcontract | null | undefined }
  | { kind: 'subcontractEntry'; rec: SubcontractEntry | null | undefined }
  | { kind: 'attendance'; rec: AttendanceRecord | null | undefined }
  | { kind: 'fuelPurchase'; rec: FuelPurchase | null | undefined }
  | { kind: 'machineLog'; rec: MachineLog | null | undefined }
  | { kind: 'procurement'; rec: Procurement | null | undefined }
  | { kind: 'siteTransfer'; rec: SiteTransfer | null | undefined }
  | { kind: 'rentDue'; rec: RentDue | null | undefined; label?: string }
  | { kind: 'paymentRun'; rec: PaymentRun | null | undefined; partyProjectMap?: Record<string, string | undefined> };

export function emptyEffects(): PostingEffects {
  return {
    balances: new Map(),
    daily: new Map(),
    derived: new Map(),
  };
}

function addBalance(
  eff: PostingEffects,
  entityType: 'holder' | 'party' | 'tank',
  entityId: string,
  delta: number
) {
  if (!entityId || delta === 0) return;
  const key = `${entityType}_${entityId}`;
  const prev = eff.balances.get(key);
  if (prev) {
    prev.delta += delta;
    if (prev.delta === 0) eff.balances.delete(key);
  } else {
    eff.balances.set(key, { entityType, entityId, delta });
  }
}

function addDaily(
  eff: PostingEffects,
  projectId: string | undefined,
  date: string,
  fy: string,
  patch: Partial<Omit<DailyDelta, 'projectId' | 'date' | 'fy'>>
) {
  if (!projectId || !date) return;
  const key = `${projectId}_${date}`;
  let row = eff.daily.get(key);
  if (!row) {
    row = {
      projectId,
      date,
      fy,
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
    eff.daily.set(key, row);
  }
  row.cashSpentPaise += patch.cashSpentPaise || 0;
  row.cashTopupPaise += patch.cashTopupPaise || 0;
  row.materialPaise += patch.materialPaise || 0;
  row.dieselPaise += patch.dieselPaise || 0;
  row.machinePaise += patch.machinePaise || 0;
  row.labourPaise += patch.labourPaise || 0;
  row.subcontractPaise += patch.subcontractPaise || 0;
  row.overheadPaise += patch.overheadPaise || 0;
  row.entryCount += patch.entryCount || 0;
}

function setDerived(eff: PostingEffects, spec: DerivedDocSpec) {
  eff.derived.set(`${spec.collection}/${spec.id}`, spec);
}

/**
 * Returns deterministic pair doc ID for a handover_out -> handover_in.
 * Recipient-scoped IDs guarantee changing recipient creates a clean new doc
 * and soft-deletes the old holder's doc instead of mutating across holders.
 */
export function handoverPairId(outId: string, recipientHolderId: string, legacyPairId?: string): string {
  if (legacyPairId) return legacyPairId;
  return `${outId}_in_${recipientHolderId}`;
}

export function isHandoverType(entryType: CashEntry['entryType']): boolean {
  return entryType === 'handover_out' || entryType === 'handover_in';
}

/**
 * Computes ALL side effects of a single ACTIVE record.
 * Soft-deleted or null records produce emptyEffects().
 */
export function effectsOf(input: PostingRecord, ctx: PostingContext): PostingEffects {
  const eff = emptyEffects();
  if (!input.rec || input.rec.deleted) return eff;

  switch (input.kind) {
    case 'cashEntry': {
      const ce = input.rec;
      const inflow = isCashInflow(ce.entryType);
      const fy = ce.fy || getFY(ce.date, ctx.fyStartMonth);
      addBalance(eff, 'holder', ce.holderId, inflow ? ce.amountPaise : -ce.amountPaise);

      // Daily totals: exclude internal handovers, owner-only misc_demand, and auto-created linkedRef entries
      // (auto-created cash entries belong to fuelPurchase/procurement/paymentRun which own their own daily bucket).
      if (ce.projectId && !isHandoverType(ce.entryType) && ce.costBucket !== 'misc_demand' && !ce.linkedRef) {
        const patch: Partial<Omit<DailyDelta, 'projectId' | 'date' | 'fy'>> = {
          cashSpentPaise: inflow ? 0 : ce.amountPaise,
          cashTopupPaise: inflow ? ce.amountPaise : 0,
          entryCount: 1,
        };
        if (!inflow && ce.costBucket !== 'transfer') {
          const field = `${ce.costBucket}Paise` as keyof typeof patch;
          if (field in { materialPaise: 1, dieselPaise: 1, machinePaise: 1, labourPaise: 1, subcontractPaise: 1, overheadPaise: 1 }) {
            patch[field] = ce.amountPaise;
          }
        }
        addDaily(eff, ce.projectId, ce.date, fy, patch);
      }

      // Unlinked outflow to a party auto-posts to partyLedger
      if (ce.partyId && !ce.linkedRef && !inflow) {
        const plId = `pl_${ce.id}`;
        const pl: PartyLedgerEntry = {
          id: plId,
          date: ce.date,
          fy,
          partyId: ce.partyId,
          projectId: ce.projectId,
          subcontractId: ce.subcontractId,
          direction: 'paid_or_adv',
          amountPaise: ce.amountPaise,
          sourceType: ce.importMeta ? 'import' : 'cash_entry',
          sourceId: ce.id,
          note: `${ce.entryType.toUpperCase()} (${ce.mode.toUpperCase()}): ${ce.particular || ce.category}`.slice(0, 500),
          createdBy: ce.createdBy || ctx.actorUid,
          deleted: false,
          importMeta: ce.importMeta,
          clientCreatedAt: ce.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'partyLedger',
          id: plId,
          active: true,
          data: pl as unknown as Record<string, unknown>,
        });
        addBalance(eff, 'party', ce.partyId, -ce.amountPaise);
      }

      // Handover out creates paired handover_in for recipient holder
      if (ce.entryType === 'handover_out' && ce.counterpartHolderId) {
        const pairId = handoverPairId(ce.id, ce.counterpartHolderId, ctx.legacyHandoverPairId);
        const pair: CashEntry = {
          id: pairId,
          date: ce.date,
          fy,
          holderId: ce.counterpartHolderId,
          entryType: 'handover_in',
          amountPaise: ce.amountPaise,
          mode: ce.mode,
          category: 'transfer',
          costBucket: 'transfer',
          projectId: ce.projectId,
          counterpartHolderId: ce.holderId,
          linkedRef: ce.id,
          particular: (ce.particular || 'Cash handover received').slice(0, 500),
          createdBy: ce.createdBy || ctx.actorUid,
          deleted: false,
          clientCreatedAt: ce.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'cashEntries',
          id: pairId,
          active: true,
          data: pair as unknown as Record<string, unknown>,
        });
        addBalance(eff, 'holder', ce.counterpartHolderId, ce.amountPaise);
      }
      return eff;
    }

    case 'partyLedger': {
      const pl = input.rec;
      const delta = pl.direction === 'earned_or_billed' ? pl.amountPaise : -pl.amountPaise;
      addBalance(eff, 'party', pl.partyId, delta);
      return eff;
    }

    case 'subcontract': {
      const sc = input.rec;
      if ((sc.openingBalancePaise || 0) !== 0) {
        const fy = getFY(sc.startDate, ctx.fyStartMonth);
        const plId = `pl_scopen_${sc.id}`;
        const pl: PartyLedgerEntry = {
          id: plId,
          date: sc.startDate,
          fy,
          partyId: sc.partyId,
          projectId: sc.projectId,
          subcontractId: sc.id,
          direction: sc.openingBalancePaise >= 0 ? 'earned_or_billed' : 'paid_or_adv',
          amountPaise: Math.abs(sc.openingBalancePaise),
          sourceType: 'subcontract',
          sourceId: sc.id,
          note: `Subcontract opening: ${sc.description}`.slice(0, 500),
          createdBy: sc.createdBy || ctx.actorUid,
          deleted: false,
          clientCreatedAt: sc.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'partyLedger',
          id: plId,
          active: true,
          data: pl as unknown as Record<string, unknown>,
        });
        addBalance(eff, 'party', sc.partyId, sc.openingBalancePaise);
      }
      return eff;
    }

    case 'subcontractEntry': {
      const se = input.rec;
      if (se.entryType === 'measurement' && se.amountPaise && se.amountPaise > 0) {
        const fy = se.fy || getFY(se.date, ctx.fyStartMonth);
        const plId = `pl_sc_${se.id}`;
        const pl: PartyLedgerEntry = {
          id: plId,
          date: se.date,
          fy,
          partyId: se.partyId,
          projectId: se.projectId,
          subcontractId: se.subcontractId,
          direction: 'earned_or_billed',
          amountPaise: se.amountPaise,
          sourceType: 'subcontract',
          sourceId: se.subcontractId,
          note: `Work measured: ${(se.qtyScaled || 0) / 1000} ${se.unit || ''} @ ${formatINR(se.ratePaiseApplied || 0)}`.slice(0, 500),
          createdBy: se.createdBy || ctx.actorUid,
          deleted: false,
          importMeta: se.importMeta,
          clientCreatedAt: se.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'partyLedger',
          id: plId,
          active: true,
          data: pl as unknown as Record<string, unknown>,
        });
        addBalance(eff, 'party', se.partyId, se.amountPaise);
        addDaily(eff, se.projectId, se.date, fy, {
          subcontractPaise: se.amountPaise,
          entryCount: 1,
        });
      }
      return eff;
    }

    case 'attendance': {
      const att = input.rec;
      const total = att.wageEarnedPaise + att.khorakiPaise;
      if (total > 0) {
        const fy = att.fy || getFY(att.date, ctx.fyStartMonth);
        const plId = `pl_att_${att.id}`;
        const pl: PartyLedgerEntry = {
          id: plId,
          date: att.date,
          fy,
          partyId: att.personId,
          projectId: att.projectId,
          direction: 'earned_or_billed',
          amountPaise: total,
          sourceType: 'attendance',
          sourceId: att.id,
          note: `Attendance ${att.status} (Wage ${formatINR(att.wageEarnedPaise)} + Khoraki ${formatINR(att.khorakiPaise)})`.slice(0, 500),
          createdBy: att.createdBy || ctx.actorUid,
          deleted: false,
          importMeta: att.importMeta,
          clientCreatedAt: att.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'partyLedger',
          id: plId,
          active: true,
          data: pl as unknown as Record<string, unknown>,
        });
        addBalance(eff, 'party', att.personId, total);
        addDaily(eff, att.projectId, att.date, fy, {
          labourPaise: total,
          entryCount: 1,
        });
      }
      return eff;
    }

    case 'fuelPurchase': {
      const fp = input.rec;
      const fy = fp.fy || getFY(fp.date, ctx.fyStartMonth);
      addBalance(eff, 'tank', fp.projectId, fp.qtyMl);
      addDaily(eff, fp.projectId, fp.date, fy, {
        dieselPaise: fp.amountPaise,
        entryCount: 1,
      });
      if (fp.paymentType === 'credit') {
        const plId = `pl_fp_${fp.id}`;
        const pl: PartyLedgerEntry = {
          id: plId,
          date: fp.date,
          fy,
          partyId: fp.pumpPartyId,
          projectId: fp.projectId,
          direction: 'earned_or_billed',
          amountPaise: fp.amountPaise,
          sourceType: 'fuel_purchase',
          sourceId: fp.id,
          note: `Diesel ${fp.qtyMl / 1000} L @ ${formatINR(fp.ratePaisePerL)}/L${fp.slipNo ? ` (Slip ${fp.slipNo})` : ''}`.slice(0, 500),
          createdBy: fp.createdBy || ctx.actorUid,
          deleted: false,
          importMeta: fp.importMeta,
          clientCreatedAt: fp.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'partyLedger',
          id: plId,
          active: true,
          data: pl as unknown as Record<string, unknown>,
        });
        addBalance(eff, 'party', fp.pumpPartyId, fp.amountPaise);
      } else if (fp.paidFromHolderId) {
        const ceId = `ce_fp_${fp.id}`;
        const ce: CashEntry = {
          id: ceId,
          date: fp.date,
          fy,
          holderId: fp.paidFromHolderId,
          entryType: 'expense',
          amountPaise: fp.amountPaise,
          mode: fp.paymentType === 'upi' ? 'upi' : 'cash',
          category: 'diesel',
          costBucket: 'diesel',
          projectId: fp.projectId,
          partyId: fp.pumpPartyId,
          linkedRef: fp.id,
          particular: `Diesel ${fp.qtyMl / 1000} L (${fp.pumpName || 'Pump'})${fp.slipNo ? ` Slip ${fp.slipNo}` : ''}`.slice(0, 500),
          createdBy: fp.createdBy || ctx.actorUid,
          deleted: false,
          importMeta: fp.importMeta,
          clientCreatedAt: fp.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'cashEntries',
          id: ceId,
          active: true,
          data: ce as unknown as Record<string, unknown>,
        });
        addBalance(eff, 'holder', fp.paidFromHolderId, -fp.amountPaise);
      }
      return eff;
    }

    case 'machineLog': {
      const ml = input.rec;
      const fy = ml.fy || getFY(ml.date, ctx.fyStartMonth);
      if (ml.dieselMl > 0) {
        addBalance(eff, 'tank', ml.projectId, -ml.dieselMl);
      }
      if (ml.ownerPartyId && ml.hireAmountPaise && ml.hireAmountPaise > 0) {
        const plId = `pl_ml_${ml.id}`;
        const pl: PartyLedgerEntry = {
          id: plId,
          date: ml.date,
          fy,
          partyId: ml.ownerPartyId,
          projectId: ml.projectId,
          direction: 'earned_or_billed',
          amountPaise: ml.hireAmountPaise,
          sourceType: 'machine_hire',
          sourceId: ml.id,
          note: `Hire: ${ml.assetName || ml.assetCode || 'Machine'} (${Math.floor(ml.runningMinutes / 60)}:${String(ml.runningMinutes % 60).padStart(2, '0')} hr)`.slice(0, 500),
          createdBy: ml.createdBy || ctx.actorUid,
          deleted: false,
          importMeta: ml.importMeta,
          clientCreatedAt: ml.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'partyLedger',
          id: plId,
          active: true,
          data: pl as unknown as Record<string, unknown>,
        });
        addBalance(eff, 'party', ml.ownerPartyId, ml.hireAmountPaise);
        addDaily(eff, ml.projectId, ml.date, fy, {
          machinePaise: ml.hireAmountPaise,
          entryCount: 1,
        });
      }
      return eff;
    }

    case 'procurement': {
      const pr = input.rec;
      const fy = pr.fy || getFY(pr.date, ctx.fyStartMonth);
      const smId = `sm_proc_${pr.id}`;
      const sm: StockMovement = {
        id: smId,
        date: pr.date,
        fy,
        projectId: pr.projectId,
        materialId: pr.materialId,
        materialName: pr.materialName,
        direction: 'in',
        qtyScaled: pr.qtyScaled,
        unit: pr.unit,
        ratePaise: pr.ratePaise,
        amountPaise: pr.amountPaise,
        refType: 'purchase',
        refId: pr.id,
        partyId: pr.partyId,
        remarks: (pr.challanOrRstNo ? `Challan/RST ${pr.challanOrRstNo}` : pr.remarks || '').slice(0, 500) || undefined,
        createdBy: pr.createdBy || ctx.actorUid,
        deleted: false,
        clientCreatedAt: pr.clientCreatedAt || ctx.nowIso,
      };
      setDerived(eff, {
        collection: 'stockMovements',
        id: smId,
        active: true,
        data: sm as unknown as Record<string, unknown>,
      });

      const plId = `pl_proc_${pr.id}`;
      const pl: PartyLedgerEntry = {
        id: plId,
        date: pr.date,
        fy,
        partyId: pr.partyId,
        projectId: pr.projectId,
        direction: 'earned_or_billed',
        amountPaise: pr.amountPaise,
        sourceType: 'procurement',
        sourceId: pr.id,
        note: `${pr.materialName || 'Material'} ${pr.qtyScaled / 1000} ${pr.unit}${pr.challanOrRstNo ? ` (RST ${pr.challanOrRstNo})` : ''}`.slice(0, 500),
        createdBy: pr.createdBy || ctx.actorUid,
        deleted: false,
        importMeta: pr.importMeta,
        clientCreatedAt: pr.clientCreatedAt || ctx.nowIso,
      };
      setDerived(eff, {
        collection: 'partyLedger',
        id: plId,
        active: true,
        data: pl as unknown as Record<string, unknown>,
      });

      const paid = pr.paidAmountPaise || 0;
      addBalance(eff, 'party', pr.partyId, pr.amountPaise - paid);
      if (paid > 0) {
        const plPaidId = `pl_proc_paid_${pr.id}`;
        const plPaid: PartyLedgerEntry = {
          id: plPaidId,
          date: pr.date,
          fy,
          partyId: pr.partyId,
          projectId: pr.projectId,
          direction: 'paid_or_adv',
          amountPaise: paid,
          sourceType: 'procurement',
          sourceId: pr.id,
          note: `Spot paid (${(pr.paymentMode || 'cash').toUpperCase()}): ${pr.materialName || 'Material'}`.slice(0, 500),
          createdBy: pr.createdBy || ctx.actorUid,
          deleted: false,
          importMeta: pr.importMeta,
          clientCreatedAt: pr.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'partyLedger',
          id: plPaidId,
          active: true,
          data: plPaid as unknown as Record<string, unknown>,
        });
        if (pr.paidFromHolderId) {
          const ceId = `ce_proc_${pr.id}`;
          const ce: CashEntry = {
            id: ceId,
            date: pr.date,
            fy,
            holderId: pr.paidFromHolderId,
            entryType: 'expense',
            amountPaise: paid,
            mode: pr.paymentMode || 'cash',
            category: 'material',
            costBucket: 'material',
            projectId: pr.projectId,
            partyId: pr.partyId,
            linkedRef: pr.id,
            particular: `Paid on receipt: ${pr.materialName || 'Material'} (${pr.partyName || ''})`.slice(0, 500),
            createdBy: pr.createdBy || ctx.actorUid,
            deleted: false,
            importMeta: pr.importMeta,
            clientCreatedAt: pr.clientCreatedAt || ctx.nowIso,
          };
          setDerived(eff, {
            collection: 'cashEntries',
            id: ceId,
            active: true,
            data: ce as unknown as Record<string, unknown>,
          });
          addBalance(eff, 'holder', pr.paidFromHolderId, -paid);
        }
      }
      addDaily(eff, pr.projectId, pr.date, fy, {
        materialPaise: pr.amountPaise,
        entryCount: 1,
      });
      return eff;
    }

    case 'siteTransfer': {
      const tr = input.rec;
      if (tr.itemType === 'material' && tr.materialId) {
        const smOutId = `sm_trout_${tr.id}`;
        const smOut: StockMovement = {
          id: smOutId,
          date: tr.dateSent,
          fy: getFY(tr.dateSent, ctx.fyStartMonth),
          projectId: tr.fromProjectId,
          materialId: tr.materialId,
          materialName: tr.itemName,
          direction: 'out',
          qtyScaled: tr.qtyScaled,
          unit: tr.unit,
          refType: 'transfer_out',
          refId: tr.id,
          remarks: `Sent to ${tr.toSiteName || tr.toProjectId}`.slice(0, 500),
          createdBy: tr.sentBy || ctx.actorUid,
          deleted: false,
          clientCreatedAt: tr.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'stockMovements',
          id: smOutId,
          active: true,
          data: smOut as unknown as Record<string, unknown>,
        });

        if (tr.status === 'confirmed') {
          const cDate = tr.confirmedDate || tr.dateSent;
          const smInId = `sm_trin_${tr.id}`;
          const smIn: StockMovement = {
            id: smInId,
            date: cDate,
            fy: getFY(cDate, ctx.fyStartMonth),
            projectId: tr.toProjectId,
            materialId: tr.materialId,
            materialName: tr.itemName,
            direction: 'in',
            qtyScaled: tr.qtyScaled,
            unit: tr.unit,
            refType: 'transfer_in',
            refId: tr.id,
            remarks: `Received from ${tr.fromSiteName || tr.fromProjectId}`.slice(0, 500),
            createdBy: tr.confirmedBy || ctx.actorUid,
            deleted: false,
            clientCreatedAt: ctx.nowIso,
          };
          setDerived(eff, {
            collection: 'stockMovements',
            id: smInId,
            active: true,
            data: smIn as unknown as Record<string, unknown>,
          });
        } else if (tr.status === 'disputed') {
          // Return disputed stock back to sender project
          const dDate = tr.confirmedDate || tr.dateSent;
          const smRetId = `sm_trret_${tr.id}`;
          const smRet: StockMovement = {
            id: smRetId,
            date: dDate,
            fy: getFY(dDate, ctx.fyStartMonth),
            projectId: tr.fromProjectId,
            materialId: tr.materialId,
            materialName: tr.itemName,
            direction: 'in',
            qtyScaled: tr.qtyScaled,
            unit: tr.unit,
            refType: 'transfer_in',
            refId: tr.id,
            remarks: `Returned (disputed transfer from ${tr.toSiteName || tr.toProjectId})`.slice(0, 500),
            createdBy: tr.confirmedBy || ctx.actorUid,
            deleted: false,
            clientCreatedAt: ctx.nowIso,
          };
          setDerived(eff, {
            collection: 'stockMovements',
            id: smRetId,
            active: true,
            data: smRet as unknown as Record<string, unknown>,
          });
        }
      }
      return eff;
    }

    case 'rentDue': {
      const rd = input.rec;
      const fy = getFY(rd.dueDate, ctx.fyStartMonth);
      const plId = `pl_rent_${rd.id}`;
      const pl: PartyLedgerEntry = {
        id: plId,
        date: rd.dueDate,
        fy,
        partyId: rd.landlordPartyId,
        projectId: rd.projectId,
        direction: 'earned_or_billed',
        amountPaise: rd.duePaise,
        sourceType: 'rent_due',
        sourceId: rd.id,
        note: `Rent (${rd.periodLabel}): ${input.label || rd.contractId}`.slice(0, 500),
        createdBy: rd.createdBy || ctx.actorUid,
        deleted: false,
        clientCreatedAt: rd.clientCreatedAt || ctx.nowIso,
      };
      setDerived(eff, {
        collection: 'partyLedger',
        id: plId,
        active: true,
        data: pl as unknown as Record<string, unknown>,
      });
      addBalance(eff, 'party', rd.landlordPartyId, rd.duePaise);
      addDaily(eff, rd.projectId, rd.dueDate, fy, {
        overheadPaise: rd.duePaise,
        entryCount: 1,
      });
      return eff;
    }

    case 'paymentRun': {
      const run = input.rec;
      if (run.status !== 'completed') return eff;
      const fy = getFY(run.paymentDate, ctx.fyStartMonth);
      for (const line of run.lines) {
        if (line.paidPaise <= 0) continue;
        const lineRefId = `pr_${run.id}_${line.partyId}`;
        const inferredProj =
          run.projectIds.length === 1
            ? run.projectIds[0]
            : input.partyProjectMap?.[line.partyId] || undefined;
        const pl: PartyLedgerEntry = {
          id: `pl_${lineRefId}`,
          date: run.paymentDate,
          fy,
          partyId: line.partyId,
          projectId: inferredProj,
          direction: 'paid_or_adv',
          amountPaise: line.paidPaise,
          sourceType: 'payment_run',
          sourceId: run.id,
          note: `Weekly Pay (${run.weekLabel}) ${line.mode.toUpperCase()}${line.note ? `: ${line.note}` : ''}`.slice(0, 500),
          createdBy: run.createdBy || ctx.actorUid,
          deleted: false,
          clientCreatedAt: run.clientCreatedAt || ctx.nowIso,
        };
        setDerived(eff, {
          collection: 'partyLedger',
          id: `pl_${lineRefId}`,
          active: true,
          data: pl as unknown as Record<string, unknown>,
        });
        addBalance(eff, 'party', line.partyId, -line.paidPaise);

        if (line.holderId) {
          const bucket =
            line.partyType === 'subcontractor'
              ? 'subcontract'
              : line.partyType === 'staff' || line.partyType === 'labour'
                ? 'labour'
                : line.partyType === 'fuel_pump'
                  ? 'diesel'
                  : line.partyType === 'hire_owner'
                    ? 'machine'
                    : line.partyType === 'landlord'
                      ? 'overhead'
                      : 'material';
          const ce: CashEntry = {
            id: `ce_${lineRefId}`,
            date: run.paymentDate,
            fy,
            holderId: line.holderId,
            entryType: 'payment',
            amountPaise: line.paidPaise,
            mode: line.mode,
            category: bucket,
            costBucket: bucket,
            projectId: inferredProj,
            partyId: line.partyId,
            linkedRef: run.id,
            particular: `Weekly pay to ${line.partyName} (${run.weekLabel})`.slice(0, 500),
            createdBy: run.createdBy || ctx.actorUid,
            deleted: false,
            clientCreatedAt: run.clientCreatedAt || ctx.nowIso,
          };
          setDerived(eff, {
            collection: 'cashEntries',
            id: `ce_${lineRefId}`,
            active: true,
            data: ce as unknown as Record<string, unknown>,
          });
          addBalance(eff, 'holder', line.holderId, -line.paidPaise);
        }
      }
      return eff;
    }
  }
}

/**
 * Computes net delta: `next - prev`.
 * Any derived doc present in `prev` but absent in `next` is emitted with `active: false`
 * (so the caller soft-deletes it in Firestore).
 */
export function diffEffects(next: PostingEffects, prev: PostingEffects): PostingEffects {
  const out = emptyEffects();

  for (const [, v] of next.balances) {
    addBalance(out, v.entityType, v.entityId, v.delta);
  }
  for (const [, v] of prev.balances) {
    addBalance(out, v.entityType, v.entityId, -v.delta);
  }

  for (const [, d] of next.daily) {
    addDaily(out, d.projectId, d.date, d.fy, d);
  }
  for (const [, d] of prev.daily) {
    addDaily(out, d.projectId, d.date, d.fy, {
      cashSpentPaise: -d.cashSpentPaise,
      cashTopupPaise: -d.cashTopupPaise,
      materialPaise: -d.materialPaise,
      dieselPaise: -d.dieselPaise,
      machinePaise: -d.machinePaise,
      labourPaise: -d.labourPaise,
      subcontractPaise: -d.subcontractPaise,
      overheadPaise: -d.overheadPaise,
      entryCount: -d.entryCount,
    });
  }
  // Drop zeroed-out daily entries
  for (const [k, d] of out.daily) {
    if (
      d.cashSpentPaise === 0 &&
      d.cashTopupPaise === 0 &&
      d.materialPaise === 0 &&
      d.dieselPaise === 0 &&
      d.machinePaise === 0 &&
      d.labourPaise === 0 &&
      d.subcontractPaise === 0 &&
      d.overheadPaise === 0 &&
      d.entryCount === 0
    ) {
      out.daily.delete(k);
    }
  }

  for (const [k, spec] of prev.derived) {
    if (!next.derived.has(k)) {
      out.derived.set(k, { ...spec, active: false });
    }
  }
  for (const [k, spec] of next.derived) {
    out.derived.set(k, spec);
  }

  return out;
}

/**
 * Pure helper to categorize legacy/current cash entry category strings.
 * Stores stable key (`costBucket`); translates on display.
 */
export function normalizeCashCategoryKey(category: string, costBucket: string): string {
  const validKeys = new Set([
    'material',
    'diesel',
    'machine',
    'labour',
    'subcontract',
    'overhead',
    'misc_demand',
    'transfer',
  ]);
  if (validKeys.has(category)) return category;
  if (validKeys.has(costBucket)) return costBucket;
  return 'overhead';
}
