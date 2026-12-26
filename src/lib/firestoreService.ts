import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  setDoc,
  writeBatch,
  increment,
  serverTimestamp,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  DEFAULT_COMPANY_SETTINGS,
  isCashInflow,
  type AliasEntry,
  type AlertEntry,
  type Asset,
  type AttendanceRecord,
  type AuditLogEntry,
  type BoqItem,
  type CashClose,
  type CashEntry,
  type CashHolder,
  type CompanySettings,
  type DispatchTrip,
  type DprEntry,
  type ExtraClaim,
  type FuelPurchase,
  type HmpLog,
  type ImportBatch,
  type Lang,
  type MachineLog,
  type Material,
  type Party,
  type PartyLedgerEntry,
  type PaymentRun,
  type Procurement,
  type Project,
  type RaBill,
  type RentContract,
  type RentDue,
  type SiteTransfer,
  type StockMovement,
  type Subcontract,
  type SubcontractEntry,
  type SummaryBalance,
  type SummaryDaily,
  type UserProfile,
} from './schema';
import { daysBetween, getFY, isDateLocked, todayISO } from './dates';
import { formatINR } from './money';
import { newClientId } from './ids';

function requireDb() {
  if (!db) throw new Error('Firebase is not configured yet.');
  return db;
}

/**
 * Strips `undefined` keys recursively ONLY inside plain objects & arrays.
 * Preserves Firebase FieldValue instances (serverTimestamp(), increment(), deleteField()),
 * Date, Timestamp, and any other class instances intact!
 */
export function cleanUndefined<T>(obj: T): T {
  if (obj === null || obj === undefined || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(cleanUndefined) as unknown as T;
  const proto = Object.getPrototypeOf(obj);
  if (proto !== Object.prototype && proto !== null) {
    return obj;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = cleanUndefined(v);
    }
  }
  return out as T;
}

function toSafeAuditMap(val: unknown): Record<string, unknown> | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  const entries = Object.entries(val as Record<string, unknown>).slice(0, 25);
  return Object.fromEntries(entries);
}

/**
 * Preserves immutable `clientCreatedAt` on existing docs (offline-safe via Firestore local cache).
 */
async function getExistingClientCreatedAt(
  collectionName: string,
  docId: string,
  fallbackIso: string
): Promise<{ exists: boolean; clientCreatedAt: string }> {
  try {
    const snap = await getDoc(doc(requireDb(), collectionName, docId));
    if (snap.exists()) {
      const val = snap.data()?.clientCreatedAt;
      if (typeof val === 'string' && val.length >= 10) {
        return { exists: true, clientCreatedAt: val };
      }
      return { exists: true, clientCreatedAt: fallbackIso };
    }
  } catch {
    // Offline miss or permission check fallback
  }
  return { exists: false, clientCreatedAt: fallbackIso };
}

function serializeTimestamps(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object') {
    const maybeTs = val as { toDate?: () => Date };
    if (typeof maybeTs.toDate === 'function') {
      try {
        return maybeTs.toDate().toISOString();
      } catch {
        return String(val);
      }
    }
    if (Array.isArray(val)) return val.map(serializeTimestamps);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = serializeTimestamps(v);
    }
    return out;
  }
  return val;
}

function appendAudit(
  batch: ReturnType<typeof writeBatch>,
  actor: Pick<UserProfile, 'uid' | 'name'>,
  action: AuditLogEntry['action'],
  collectionName: string,
  docId: string,
  oldValue: unknown,
  newValue: unknown,
  reason?: string
) {
  const firestore = requireDb();
  const auditId = newClientId('aud');
  batch.set(
    doc(firestore, 'auditLogs', auditId),
    cleanUndefined({
      id: auditId,
      at: serverTimestamp(),
      byUid: actor.uid,
      byName: (actor.name || 'User').slice(0, 100),
      action,
      collection: collectionName,
      docId,
      before: toSafeAuditMap(oldValue),
      after: toSafeAuditMap(newValue),
      reason: (reason || '').slice(0, 500),
    })
  );
}

// ---------------------------------------------------------------------------
// Auth & User Profile Bootstrap
// ---------------------------------------------------------------------------

export async function ensureUserProfile(
  uid: string,
  email: string,
  displayName: string
): Promise<UserProfile> {
  const firestore = requireDb();
  const userRef = doc(firestore, 'users', uid);
  const existing = await getDoc(userRef);
  if (existing.exists()) {
    return existing.data() as UserProfile;
  }

  const bootstrapRef = doc(firestore, 'settings', 'bootstrap');
  const bootstrapSnap = await getDoc(bootstrapRef);
  const isFirstOwner = !bootstrapSnap.exists();

  const profile: UserProfile = {
    uid,
    email,
    name: (displayName || email.split('@')[0] || 'User').trim().slice(0, 100) || 'User',
    role: isFirstOwner ? 'owner' : 'munshi',
    projectIds: [],
    lang: 'en',
    active: isFirstOwner,
  };

  const batch = writeBatch(firestore);
  batch.set(
    userRef,
    cleanUndefined({
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  if (isFirstOwner) {
    batch.set(bootstrapRef, {
      ownerUid: uid,
      initializedAt: serverTimestamp(),
    });
    batch.set(doc(firestore, 'settings', 'company'), {
      ...DEFAULT_COMPANY_SETTINGS,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  }

  await batch.commit();
  return profile;
}

export async function updateOwnLanguage(uid: string, lang: Lang): Promise<void> {
  const firestore = requireDb();
  await setDoc(
    doc(firestore, 'users', uid),
    { lang, updatedAt: serverTimestamp() },
    { merge: true }
  );
}

export async function updateOwnProfileName(uid: string, name: string, phone?: string): Promise<void> {
  const firestore = requireDb();
  await setDoc(
    doc(firestore, 'users', uid),
    cleanUndefined({ name, phone: phone ?? '', updatedAt: serverTimestamp() }),
    { merge: true }
  );
}

export async function updateUserByOwner(
  actor: UserProfile,
  targetUid: string,
  oldProfile: UserProfile,
  patch: Partial<Pick<UserProfile, 'role' | 'active' | 'projectIds' | 'name'>> & {
    cashHolderId?: string | null;
  }
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'users', targetUid),
    cleanUndefined({ ...patch, updatedAt: serverTimestamp() }),
    { merge: true }
  );
  appendAudit(batch, actor, 'update', 'users', targetUid, oldProfile, { ...oldProfile, ...patch }, 'Role/access update');
  await batch.commit();
}

export async function saveCompanySettings(
  actor: UserProfile,
  oldSettings: CompanySettings,
  nextSettings: CompanySettings
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'settings', 'company'),
    cleanUndefined({
      ...nextSettings,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    }),
    { merge: true }
  );
  const action =
    oldSettings.lockedUntilDate !== nextSettings.lockedUntilDate ? 'lock' : 'update';
  appendAudit(batch, actor, action, 'settings', 'company', oldSettings, nextSettings);
  await batch.commit();
}

// ---------------------------------------------------------------------------
// Generic Masters CRUD (Soft-delete + Audit Log)
// ---------------------------------------------------------------------------

export async function saveMasterDoc<T extends { id: string; deleted?: boolean }>(
  collectionName: 'projects' | 'parties' | 'materials' | 'assets' | 'cashHolders' | 'aliases',
  actor: UserProfile,
  data: T,
  oldData: T | null,
  reason?: string
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  const payload = cleanUndefined({
    ...data,
    deleted: data.deleted ?? false,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(firestore, collectionName, data.id), payload, { merge: true });
  appendAudit(
    batch,
    actor,
    oldData ? 'update' : 'create',
    collectionName,
    data.id,
    oldData,
    data,
    reason
  );
  await batch.commit();
}

export async function softDeleteMasterDoc<T extends { id: string }>(
  collectionName: 'projects' | 'parties' | 'materials' | 'assets' | 'cashHolders' | 'aliases',
  actor: UserProfile,
  item: T,
  reason: string
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, collectionName, item.id),
    { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
    { merge: true }
  );
  appendAudit(batch, actor, 'delete', collectionName, item.id, item, { ...item, deleted: true }, reason);
  await batch.commit();
}

export async function seedAliasSuggestions(
  actor: UserProfile,
  suggestions: Array<{ category: AliasEntry['category']; rawText: string; canonicalName: string }>,
  existingAliases: AliasEntry[]
): Promise<number> {
  const firestore = requireDb();
  const existingKeys = new Set(
    existingAliases.filter((a) => !a.deleted).map((a) => `${a.category}:${a.rawText.toLowerCase()}`)
  );
  const batch = writeBatch(firestore);
  let added = 0;
  for (const s of suggestions) {
    const rawText = s.rawText.trim().toLowerCase();
    const key = `${s.category}:${rawText}`;
    if (existingKeys.has(key)) continue;
    const id = newClientId('al');
    const docData: AliasEntry = {
      id,
      category: s.category,
      rawText,
      canonicalName: s.canonicalName,
      confirmed: false,
      deleted: false,
      clientCreatedAt: new Date().toISOString(),
    };
    batch.set(doc(firestore, 'aliases', id), cleanUndefined({ ...docData, updatedAt: serverTimestamp() }));
    added++;
  }
  if (added > 0) {
    appendAudit(batch, actor, 'create', 'aliases', 'phase0_seed', null, { count: added }, 'Loaded unconfirmed Phase 0 spelling suggestions');
    await batch.commit();
  }
  return added;
}

// ---------------------------------------------------------------------------
// Cashbook Entry (Single-Entry Source of Truth -> Cash + Party Ledger + Alerts + Summaries)
// ---------------------------------------------------------------------------

export interface SaveCashEntryInput {
  entry: Omit<CashEntry, 'fy' | 'createdBy' | 'deleted' | 'clientCreatedAt' | 'updatedAt'> & {
    clientCreatedAt?: string;
  };
  oldEntry?: CashEntry | null;
  settings: CompanySettings;
  actor: UserProfile;
  currentHolderBalancePaise: number;
  currentPartyBalancePaise?: number;
  duplicateMatchId?: string;
  editReason?: string;
}

export async function saveCashEntry(input: SaveCashEntryInput): Promise<{ alertMessages: string[] }> {
  const firestore = requireDb();
  const { entry, oldEntry, settings, actor } = input;

  // Enforce period lock on client (also enforced server-side in firestore.rules!)
  if (actor.role !== 'owner') {
    if (isDateLocked(entry.date, settings.lockedUntilDate)) {
      throw new Error(`Date ${entry.date} is inside the locked period (up to ${settings.lockedUntilDate}).`);
    }
    if (oldEntry && isDateLocked(oldEntry.date, settings.lockedUntilDate)) {
      throw new Error(`Cannot edit entry dated ${oldEntry.date} (period locked up to ${settings.lockedUntilDate}).`);
    }
  }

  const nowIso = new Date().toISOString();
  const fy = getFY(entry.date, settings.fyStartMonth);
  const fullEntry: CashEntry = {
    ...entry,
    fy,
    createdBy: oldEntry?.createdBy || actor.uid,
    deleted: false,
    clientCreatedAt: oldEntry?.clientCreatedAt || entry.clientCreatedAt || nowIso,
  };

  const batch = writeBatch(firestore);
  const alertMessages: string[] = [];

  // 1. Reverse old entry deltas if editing
  if (oldEntry && !oldEntry.deleted) {
    const oldDelta = isCashInflow(oldEntry.entryType) ? -oldEntry.amountPaise : oldEntry.amountPaise;
    batch.set(
      doc(firestore, 'summaryBalances', `holder_${oldEntry.holderId}`),
      {
        id: `holder_${oldEntry.holderId}`,
        entityType: 'holder',
        entityId: oldEntry.holderId,
        balancePaise: increment(oldDelta),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    if (oldEntry.projectId && oldEntry.costBucket !== 'misc_demand') {
      const oldDayId = `${oldEntry.projectId}_${oldEntry.date}`;
      const oldIsIn = isCashInflow(oldEntry.entryType);
      const oldDailyPatch: Record<string, unknown> = {
        id: oldDayId,
        projectId: oldEntry.projectId,
        date: oldEntry.date,
        fy: oldEntry.fy,
        cashSpentPaise: increment(oldIsIn ? 0 : -oldEntry.amountPaise),
        cashTopupPaise: increment(oldIsIn ? -oldEntry.amountPaise : 0),
        entryCount: increment(-1),
        updatedAt: serverTimestamp(),
      };
      if (!oldIsIn && oldEntry.costBucket !== 'transfer') {
        oldDailyPatch[`${oldEntry.costBucket}Paise`] = increment(-oldEntry.amountPaise);
      }
      batch.set(doc(firestore, 'summaryDaily', oldDayId), oldDailyPatch, { merge: true });
    }
    if (oldEntry.partyId && !oldEntry.linkedRef && !isCashInflow(oldEntry.entryType)) {
      // Soft-delete previous linked partyLedger entry and reverse party balance delta
      batch.set(
        doc(firestore, 'partyLedger', `pl_${oldEntry.id}`),
        { deleted: true, deletedReason: 'Edited cash entry', updatedAt: serverTimestamp() },
        { merge: true }
      );
      batch.set(
        doc(firestore, 'summaryBalances', `party_${oldEntry.partyId}`),
        {
          id: `party_${oldEntry.partyId}`,
          entityType: 'party',
          entityId: oldEntry.partyId,
          balancePaise: increment(oldEntry.amountPaise),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  }

  // 2. Write main cash entry
  batch.set(
    doc(firestore, 'cashEntries', fullEntry.id),
    cleanUndefined({ ...fullEntry, updatedAt: serverTimestamp() })
  );

  // 3. Update holder summaryBalance
  const newDelta = isCashInflow(fullEntry.entryType) ? fullEntry.amountPaise : -fullEntry.amountPaise;
  batch.set(
    doc(firestore, 'summaryBalances', `holder_${fullEntry.holderId}`),
    {
      id: `holder_${fullEntry.holderId}`,
      entityType: 'holder',
      entityId: fullEntry.holderId,
      balancePaise: increment(newDelta),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // 4. Update daily summary if project linked
  if (fullEntry.projectId) {
    const dayId = `${fullEntry.projectId}_${fullEntry.date}`;
    const inflow = isCashInflow(fullEntry.entryType);
    const bucketField = `${fullEntry.costBucket}Paise`;
    const dailyUpdate: Record<string, unknown> = {
      id: dayId,
      projectId: fullEntry.projectId,
      date: fullEntry.date,
      fy,
      cashSpentPaise: increment(inflow ? 0 : fullEntry.amountPaise),
      cashTopupPaise: increment(inflow ? fullEntry.amountPaise : 0),
      entryCount: increment(1),
      updatedAt: serverTimestamp(),
    };
    if (!inflow && fullEntry.costBucket !== 'transfer' && fullEntry.costBucket !== 'misc_demand') {
      dailyUpdate[bucketField] = increment(fullEntry.amountPaise);
    }
    if (fullEntry.costBucket !== 'misc_demand') {
      batch.set(doc(firestore, 'summaryDaily', dayId), dailyUpdate, { merge: true });
    }
  }

  // 5. Auto-post to partyLedger if a party is attached on an outflow (expense / advance / payment, unlinked)
  if (fullEntry.partyId && !fullEntry.linkedRef && !isCashInflow(fullEntry.entryType)) {
    const ledgerId = `pl_${fullEntry.id}`;
    const existingPl = oldEntry
      ? await getExistingClientCreatedAt('partyLedger', ledgerId, fullEntry.clientCreatedAt)
      : { exists: false, clientCreatedAt: nowIso };
    const ledgerEntry: PartyLedgerEntry = {
      id: ledgerId,
      date: fullEntry.date,
      fy,
      partyId: fullEntry.partyId,
      projectId: fullEntry.projectId,
      direction: 'paid_or_adv',
      amountPaise: fullEntry.amountPaise,
      subcontractId: fullEntry.subcontractId,
      sourceType: 'cash_entry',
      sourceId: fullEntry.id,
      note: `${fullEntry.entryType.toUpperCase()} (${fullEntry.mode.toUpperCase()}): ${fullEntry.particular || fullEntry.category}`.slice(0, 500),
      createdBy: existingPl.exists && oldEntry ? oldEntry.createdBy : actor.uid,
      deleted: false,
      clientCreatedAt: existingPl.clientCreatedAt,
    };
    batch.set(
      doc(firestore, 'partyLedger', ledgerId),
      cleanUndefined({ ...ledgerEntry, updatedAt: serverTimestamp() })
    );
    batch.set(
      doc(firestore, 'summaryBalances', `party_${fullEntry.partyId}`),
      {
        id: `party_${fullEntry.partyId}`,
        entityType: 'party',
        entityId: fullEntry.partyId,
        balancePaise: increment(-fullEntry.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  // 6. Auto-create or sync paired handover_in entry if handover_out between cash holders
  if (fullEntry.entryType === 'handover_out' && fullEntry.counterpartHolderId) {
    const pairId = `${fullEntry.id}_in`;
    if (!oldEntry) {
      const pairEntry: CashEntry = {
        id: pairId,
        date: fullEntry.date,
        fy,
        holderId: fullEntry.counterpartHolderId,
        entryType: 'handover_in',
        amountPaise: fullEntry.amountPaise,
        mode: fullEntry.mode,
        category: 'Cash Handover',
        costBucket: 'transfer',
        projectId: fullEntry.projectId,
        counterpartHolderId: fullEntry.holderId,
        linkedRef: fullEntry.id,
        particular: (fullEntry.particular || 'Cash handover received').slice(0, 500),
        createdBy: actor.uid,
        deleted: false,
        clientCreatedAt: nowIso,
      };
      batch.set(
        doc(firestore, 'cashEntries', pairId),
        cleanUndefined({ ...pairEntry, updatedAt: serverTimestamp() })
      );
      batch.set(
        doc(firestore, 'summaryBalances', `holder_${fullEntry.counterpartHolderId}`),
        {
          id: `holder_${fullEntry.counterpartHolderId}`,
          entityType: 'holder',
          entityId: fullEntry.counterpartHolderId,
          balancePaise: increment(fullEntry.amountPaise),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else if (oldEntry.entryType === 'handover_out' && oldEntry.counterpartHolderId) {
      if (oldEntry.counterpartHolderId !== fullEntry.counterpartHolderId) {
        batch.set(
          doc(firestore, 'cashEntries', pairId),
          { deleted: true, deletedReason: 'Handover recipient changed', updatedAt: serverTimestamp() },
          { merge: true }
        );
        batch.set(
          doc(firestore, 'summaryBalances', `holder_${oldEntry.counterpartHolderId}`),
          {
            id: `holder_${oldEntry.counterpartHolderId}`,
            entityType: 'holder',
            entityId: oldEntry.counterpartHolderId,
            balancePaise: increment(-oldEntry.amountPaise),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        batch.set(
          doc(firestore, 'summaryBalances', `holder_${fullEntry.counterpartHolderId}`),
          {
            id: `holder_${fullEntry.counterpartHolderId}`,
            entityType: 'holder',
            entityId: fullEntry.counterpartHolderId,
            balancePaise: increment(fullEntry.amountPaise),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        const amtDiff = fullEntry.amountPaise - oldEntry.amountPaise;
        batch.set(
          doc(firestore, 'cashEntries', pairId),
          cleanUndefined({
            date: fullEntry.date,
            fy,
            amountPaise: fullEntry.amountPaise,
            mode: fullEntry.mode,
            particular: (fullEntry.particular || 'Cash handover received').slice(0, 500),
            updatedAt: serverTimestamp(),
          }),
          { merge: true }
        );
        if (amtDiff !== 0) {
          batch.set(
            doc(firestore, 'summaryBalances', `holder_${oldEntry.counterpartHolderId}`),
            {
              id: `holder_${oldEntry.counterpartHolderId}`,
              entityType: 'holder',
              entityId: oldEntry.counterpartHolderId,
              balancePaise: increment(amtDiff),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      }
    }
  } else if (oldEntry?.entryType === 'handover_out' && oldEntry.counterpartHolderId) {
    const oldPairId = `${oldEntry.id}_in`;
    batch.set(
      doc(firestore, 'cashEntries', oldPairId),
      { deleted: true, deletedReason: 'Entry type changed from handover_out', updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryBalances', `holder_${oldEntry.counterpartHolderId}`),
      {
        id: `holder_${oldEntry.counterpartHolderId}`,
        entityType: 'holder',
        entityId: oldEntry.counterpartHolderId,
        balancePaise: increment(-oldEntry.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  // 7. Automated NON-BLOCKING red-flag alerts
  const createAlert = (
    severity: AlertEntry['severity'],
    type: AlertEntry['type'],
    message: string
  ) => {
    const alertId = newClientId('alr');
    const alert: AlertEntry = {
      id: alertId,
      date: fullEntry.date,
      severity,
      type,
      projectId: fullEntry.projectId,
      entityType: 'cashEntries',
      entityId: fullEntry.id,
      message,
      resolved: false,
      createdBy: actor.uid,
      createdAt: nowIso,
    };
    batch.set(doc(firestore, 'alerts', alertId), cleanUndefined({ ...alert, updatedAt: serverTimestamp() }));
    alertMessages.push(message);
  };

  if (
    !isCashInflow(fullEntry.entryType) &&
    settings.cashAlertThresholdPaise > 0 &&
    fullEntry.amountPaise > settings.cashAlertThresholdPaise
  ) {
    createAlert(
      'warning',
      'high_cash',
      `High cash entry ${formatINR(fullEntry.amountPaise)} (threshold ${formatINR(settings.cashAlertThresholdPaise)}) — ${fullEntry.particular || fullEntry.category}`
    );
  }

  const backDays = daysBetween(fullEntry.date, todayISO());
  if (settings.backdatedDaysThreshold > 0 && backDays > settings.backdatedDaysThreshold) {
    createAlert(
      'warning',
      'backdated',
      `Back-dated entry by ${backDays} days (${fullEntry.date}) — ${formatINR(fullEntry.amountPaise)}`
    );
  }

  const projectedHolderBalance = input.currentHolderBalancePaise + newDelta + (oldEntry ? (isCashInflow(oldEntry.entryType) ? -oldEntry.amountPaise : oldEntry.amountPaise) : 0);
  if (!isCashInflow(fullEntry.entryType) && projectedHolderBalance < 0) {
    createAlert(
      'critical',
      'neg_cash',
      `Negative cash holder balance: ${formatINR(projectedHolderBalance)} after ${formatINR(fullEntry.amountPaise)} entry`
    );
  }

  if (input.duplicateMatchId) {
    createAlert(
      'warning',
      'dup_entry',
      `Possible duplicate cash entry (${formatINR(fullEntry.amountPaise)} on ${fullEntry.date}, matches ${input.duplicateMatchId})`
    );
  }

  if (
    fullEntry.partyId &&
    !isCashInflow(fullEntry.entryType) &&
    typeof input.currentPartyBalancePaise === 'number' &&
    input.currentPartyBalancePaise - fullEntry.amountPaise < 0
  ) {
    createAlert(
      'warning',
      'paid_ahead',
      `Party paid ahead of billed/earned work: projected balance ${formatINR(input.currentPartyBalancePaise - fullEntry.amountPaise)}`
    );
  }

  // 8. Immutable audit log
  appendAudit(
    batch,
    actor,
    oldEntry ? 'update' : 'create',
    'cashEntries',
    fullEntry.id,
    oldEntry ?? null,
    fullEntry,
    input.editReason
  );

  await batch.commit();
  return { alertMessages };
}

export async function softDeleteCashEntry(
  actor: UserProfile,
  entry: CashEntry,
  settings: CompanySettings,
  reason: string
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(entry.date, settings.lockedUntilDate)) {
    throw new Error(`Cannot delete entry dated ${entry.date} (period locked up to ${settings.lockedUntilDate}).`);
  }
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'cashEntries', entry.id),
    { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
    { merge: true }
  );
  const reverseDelta = isCashInflow(entry.entryType) ? -entry.amountPaise : entry.amountPaise;
  batch.set(
    doc(firestore, 'summaryBalances', `holder_${entry.holderId}`),
    {
      id: `holder_${entry.holderId}`,
      entityType: 'holder',
      entityId: entry.holderId,
      balancePaise: increment(reverseDelta),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  if (entry.projectId && entry.costBucket !== 'misc_demand') {
    const dayId = `${entry.projectId}_${entry.date}`;
    const inflow = isCashInflow(entry.entryType);
    const dailyPatch: Record<string, unknown> = {
      id: dayId,
      projectId: entry.projectId,
      date: entry.date,
      fy: entry.fy,
      cashSpentPaise: increment(inflow ? 0 : -entry.amountPaise),
      cashTopupPaise: increment(inflow ? -entry.amountPaise : 0),
      entryCount: increment(-1),
      updatedAt: serverTimestamp(),
    };
    if (!inflow && entry.costBucket !== 'transfer') {
      dailyPatch[`${entry.costBucket}Paise`] = increment(-entry.amountPaise);
    }
    batch.set(doc(firestore, 'summaryDaily', dayId), dailyPatch, { merge: true });
  }
  if (entry.entryType === 'handover_out' && entry.counterpartHolderId) {
    const pairId = `${entry.id}_in`;
    batch.set(
      doc(firestore, 'cashEntries', pairId),
      { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryBalances', `holder_${entry.counterpartHolderId}`),
      {
        id: `holder_${entry.counterpartHolderId}`,
        entityType: 'holder',
        entityId: entry.counterpartHolderId,
        balancePaise: increment(-entry.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  if (entry.partyId && !entry.linkedRef && !isCashInflow(entry.entryType)) {
    batch.set(
      doc(firestore, 'partyLedger', `pl_${entry.id}`),
      { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryBalances', `party_${entry.partyId}`),
      {
        id: `party_${entry.partyId}`,
        entityType: 'party',
        entityId: entry.partyId,
        balancePaise: increment(entry.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  appendAudit(batch, actor, 'delete', 'cashEntries', entry.id, entry, { ...entry, deleted: true }, reason);
  await batch.commit();
}

// ---------------------------------------------------------------------------
// Direct Party Ledger Entry (Bill / Earned / Manual Adjustment)
// ---------------------------------------------------------------------------

export async function saveManualPartyLedgerEntry(
  actor: UserProfile,
  settings: CompanySettings,
  entry: Omit<PartyLedgerEntry, 'fy' | 'createdBy' | 'deleted' | 'clientCreatedAt' | 'updatedAt'>
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(entry.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${entry.date} is inside the locked period.`);
  }
  const nowIso = new Date().toISOString();
  const full: PartyLedgerEntry = {
    ...entry,
    fy: getFY(entry.date, settings.fyStartMonth),
    createdBy: actor.uid,
    deleted: false,
    clientCreatedAt: nowIso,
  };
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'partyLedger', full.id), cleanUndefined({ ...full, updatedAt: serverTimestamp() }));
  const delta = full.direction === 'earned_or_billed' ? full.amountPaise : -full.amountPaise;
  batch.set(
    doc(firestore, 'summaryBalances', `party_${full.partyId}`),
    {
      id: `party_${full.partyId}`,
      entityType: 'party',
      entityId: full.partyId,
      balancePaise: increment(delta),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  appendAudit(batch, actor, 'create', 'partyLedger', full.id, null, full);
  await batch.commit();
}

// ---------------------------------------------------------------------------
// Opening Balances (Cash Holders + Parties)
// ---------------------------------------------------------------------------

export async function saveHolderOpeningBalance(
  actor: UserProfile,
  holder: CashHolder,
  newOpeningPaise: number,
  openingDate: string
): Promise<void> {
  const firestore = requireDb();
  const diff = newOpeningPaise - (holder.openingPaise || 0);
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'cashHolders', holder.id),
    { openingPaise: newOpeningPaise, openingDate, updatedAt: serverTimestamp() },
    { merge: true }
  );
  if (diff !== 0) {
    batch.set(
      doc(firestore, 'summaryBalances', `holder_${holder.id}`),
      {
        id: `holder_${holder.id}`,
        entityType: 'holder',
        entityId: holder.id,
        balancePaise: increment(diff),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  appendAudit(
    batch,
    actor,
    'opening_balance',
    'cashHolders',
    holder.id,
    { openingPaise: holder.openingPaise, openingDate: holder.openingDate },
    { openingPaise: newOpeningPaise, openingDate }
  );
  await batch.commit();
}

export async function savePartyOpeningBalance(
  actor: UserProfile,
  settings: CompanySettings,
  party: Party,
  newOpeningPaise: number,
  openingDate: string
): Promise<void> {
  const firestore = requireDb();
  const diff = newOpeningPaise - (party.openingBalancePaise || 0);
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'parties', party.id),
    { openingBalancePaise: newOpeningPaise, openingDate, updatedAt: serverTimestamp() },
    { merge: true }
  );
  const openingLedgerId = `pl_open_${party.id}`;
  const existingOpen = await getExistingClientCreatedAt(
    'partyLedger',
    openingLedgerId,
    new Date().toISOString()
  );
  const existingOpenSnap = existingOpen.exists
    ? await getDoc(doc(firestore, 'partyLedger', openingLedgerId))
    : null;
  const openCreator =
    existingOpenSnap?.exists() && typeof existingOpenSnap.data()?.createdBy === 'string'
      ? (existingOpenSnap.data()!.createdBy as string)
      : actor.uid;
  batch.set(
    doc(firestore, 'partyLedger', openingLedgerId),
    cleanUndefined({
      id: openingLedgerId,
      date: openingDate,
      fy: getFY(openingDate, settings.fyStartMonth),
      partyId: party.id,
      direction: newOpeningPaise >= 0 ? 'earned_or_billed' : 'paid_or_adv',
      amountPaise: Math.abs(newOpeningPaise),
      sourceType: 'opening',
      sourceId: party.id,
      note: `Opening balance as on ${openingDate}`,
      createdBy: openCreator,
      deleted: false,
      clientCreatedAt: existingOpen.clientCreatedAt,
      updatedAt: serverTimestamp(),
    })
  );
  if (diff !== 0) {
    batch.set(
      doc(firestore, 'summaryBalances', `party_${party.id}`),
      {
        id: `party_${party.id}`,
        entityType: 'party',
        entityId: party.id,
        balancePaise: increment(diff),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  appendAudit(
    batch,
    actor,
    'opening_balance',
    'parties',
    party.id,
    { openingBalancePaise: party.openingBalancePaise, openingDate: party.openingDate },
    { openingBalancePaise: newOpeningPaise, openingDate }
  );
  await batch.commit();
}

// ---------------------------------------------------------------------------
// Alerts Resolution
// ---------------------------------------------------------------------------

export async function resolveAlert(
  actor: UserProfile,
  alert: AlertEntry,
  note: string
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'alerts', alert.id),
    {
      resolved: true,
      resolvedBy: actor.uid,
      resolvedAt: new Date().toISOString(),
      resolvedNote: note,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  appendAudit(batch, actor, 'update', 'alerts', alert.id, alert, { ...alert, resolved: true, resolvedNote: note }, note);
  await batch.commit();
}

// ---------------------------------------------------------------------------
// Repeatable Idempotent Excel Import Commit (chunked for Firestore 500-op batch limit)
// ---------------------------------------------------------------------------

export async function commitCashbookImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  entries: CashEntry[]
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  const firestore = requireDb();
  let importedCount = 0;
  let skippedExistingCount = 0;

  // Check existing deterministic doc IDs to guarantee idempotency across repeated imports
  const existingIds = new Set<string>();
  const existingSnap = await getDocs(
    query(collection(firestore, 'cashEntries'), where('importMeta.fileName', '==', batchMeta.fileName))
  );
  existingSnap.forEach((d) => existingIds.add(d.id));

  const newEntries = entries.filter((e) => {
    if (existingIds.has(e.id)) {
      skippedExistingCount++;
      return false;
    }
    return true;
  });

  // Chunk writes into batches of 90 entries (max ~360 ops, safely under Firestore's 500-op hard limit!)
  const chunkSize = 90;
  for (let i = 0; i < newEntries.length; i += chunkSize) {
    const chunk = newEntries.slice(i, i + chunkSize);
    const batch = writeBatch(firestore);
    for (const e of chunk) {
      batch.set(doc(firestore, 'cashEntries', e.id), cleanUndefined({ ...e, updatedAt: serverTimestamp() }));
      const delta = isCashInflow(e.entryType) ? e.amountPaise : -e.amountPaise;
      batch.set(
        doc(firestore, 'summaryBalances', `holder_${e.holderId}`),
        {
          id: `holder_${e.holderId}`,
          entityType: 'holder',
          entityId: e.holderId,
          balancePaise: increment(delta),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      if (e.partyId && !isCashInflow(e.entryType)) {
        batch.set(
          doc(firestore, 'partyLedger', `pl_${e.id}`),
          cleanUndefined({
            id: `pl_${e.id}`,
            date: e.date,
            fy: e.fy,
            partyId: e.partyId,
            projectId: e.projectId,
            direction: 'paid_or_adv',
            amountPaise: e.amountPaise,
            sourceType: 'import',
            sourceId: e.id,
            note: `Imported (${batchMeta.sheetName} R${e.importMeta?.rowNumber ?? ''}): ${e.particular}`.slice(0, 500),
            createdBy: actor.uid,
            deleted: false,
            importMeta: e.importMeta,
            clientCreatedAt: e.clientCreatedAt,
            updatedAt: serverTimestamp(),
          })
        );
        batch.set(
          doc(firestore, 'summaryBalances', `party_${e.partyId}`),
          {
            id: `party_${e.partyId}`,
            entityType: 'party',
            entityId: e.partyId,
            balancePaise: increment(-e.amountPaise),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
      importedCount++;
    }
    await batch.commit();
  }

  // Write importBatch reconciliation record + audit log
  const finalBatch = writeBatch(firestore);
  const fullBatchMeta: ImportBatch = {
    ...batchMeta,
    importedRows: importedCount,
    skippedRows: batchMeta.skippedRows + skippedExistingCount,
  };
  finalBatch.set(doc(firestore, 'importBatches', batchMeta.id), cleanUndefined(fullBatchMeta));
  appendAudit(
    finalBatch,
    actor,
    'import',
    'importBatches',
    batchMeta.id,
    null,
    fullBatchMeta,
    `Imported ${importedCount} rows from ${batchMeta.fileName} / ${batchMeta.sheetName}`
  );
  await finalBatch.commit();

  return { importedCount, skippedExistingCount };
}

export async function commitPartiesImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  parties: Party[]
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  const firestore = requireDb();
  let importedCount = 0;
  let skippedExistingCount = 0;
  const existingSnap = await getDocs(collection(firestore, 'parties'));
  const existingIds = new Set<string>();
  const existingNames = new Set<string>();
  existingSnap.forEach((d) => {
    existingIds.add(d.id);
    const data = d.data() as Party;
    if (!data.deleted) existingNames.add(data.name.trim().toLowerCase());
  });

  const toWrite = parties.filter((p) => {
    if (existingIds.has(p.id) || existingNames.has(p.name.trim().toLowerCase())) {
      skippedExistingCount++;
      return false;
    }
    return true;
  });

  const chunkSize = 200;
  for (let i = 0; i < toWrite.length; i += chunkSize) {
    const batch = writeBatch(firestore);
    for (const p of toWrite.slice(i, i + chunkSize)) {
      batch.set(doc(firestore, 'parties', p.id), cleanUndefined({ ...p, updatedAt: serverTimestamp() }));
      if (p.openingBalancePaise !== 0) {
        batch.set(
          doc(firestore, 'summaryBalances', `party_${p.id}`),
          {
            id: `party_${p.id}`,
            entityType: 'party',
            entityId: p.id,
            balancePaise: increment(p.openingBalancePaise),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
      importedCount++;
    }
    await batch.commit();
  }

  const finalBatch = writeBatch(firestore);
  finalBatch.set(
    doc(firestore, 'importBatches', batchMeta.id),
    cleanUndefined({
      ...batchMeta,
      importedRows: importedCount,
      skippedRows: batchMeta.skippedRows + skippedExistingCount,
    })
  );
  appendAudit(finalBatch, actor, 'import', 'importBatches', batchMeta.id, null, { importedCount, skippedExistingCount });
  await finalBatch.commit();

  return { importedCount, skippedExistingCount };
}

// ---------------------------------------------------------------------------
// Live Subscriptions (includeMetadataChanges for honest offline/sync status!)
// ---------------------------------------------------------------------------

export interface SyncStatusMeta {
  pendingWrites: number;
  fromCache: boolean;
}

export interface WhereClause {
  field: string;
  op: '==' | '!=' | 'in';
  value: unknown;
}

export function subscribeCollection<T>(
  name: string,
  onData: (items: T[], hasPendingWrites: boolean, fromCache: boolean) => void,
  options?: {
    whereClauses?: WhereClause[];
    orderField?: string;
    orderDir?: 'asc' | 'desc';
    max?: number;
    includeDeleted?: boolean;
    onError?: (err: Error) => void;
  }
): Unsubscribe {
  const firestore = requireDb();
  const constraints = [];
  if (options?.whereClauses) {
    for (const wc of options.whereClauses) {
      constraints.push(where(wc.field, wc.op, wc.value));
    }
  }
  if (options?.orderField) {
    constraints.push(orderBy(options.orderField, options.orderDir ?? 'desc'));
  }
  if (options?.max) {
    constraints.push(limit(options.max));
  }
  const q = query(collection(firestore, name), ...constraints);
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const items: T[] = [];
      snap.forEach((d) => {
        const data = d.data() as T & { deleted?: boolean };
        if (options?.includeDeleted || !data.deleted) {
          items.push(data);
        }
      });
      onData(items, snap.metadata.hasPendingWrites, snap.metadata.fromCache);
    },
    (err) => {
      console.error(`Snapshot error on ${name}:`, err);
      options?.onError?.(err);
    }
  );
}

export function subscribeCompanySettings(
  onData: (settings: CompanySettings) => void
): Unsubscribe {
  const firestore = requireDb();
  return onSnapshot(doc(firestore, 'settings', 'company'), (snap) => {
    if (snap.exists()) {
      onData({ ...DEFAULT_COMPANY_SETTINGS, ...(snap.data() as Partial<CompanySettings>) });
    } else {
      onData(DEFAULT_COMPANY_SETTINGS);
    }
  });
}

// ---------------------------------------------------------------------------
// Full Backup Export Reader
// ---------------------------------------------------------------------------

export async function fetchAllDataForBackup(includeAuditLogs: boolean): Promise<Record<string, Record<string, unknown>[]>> {
  const firestore = requireDb();
  const names = [
    'projects',
    'parties',
    'materials',
    'assets',
    'cashHolders',
    'aliases',
    'cashEntries',
    'partyLedger',
    'subcontracts',
    'subcontractEntries',
    'attendance',
    'paymentRuns',
    'fuelPurchases',
    'machineLogs',
    'procurements',
    'stockMovements',
    'siteTransfers',
    'hmpLogs',
    'dispatchTrips',
    'boqItems',
    'dprEntries',
    'rentContracts',
    'rentDues',
    'raBills',
    'cashCloses',
    'extraClaims',
    'alerts',
    'importBatches',
    'summaryDaily',
    'summaryBalances',
  ];
  if (includeAuditLogs) names.push('auditLogs', 'users');

  const out: Record<string, Record<string, unknown>[]> = {};
  const errors: Record<string, unknown>[] = [];
  for (const name of names) {
    try {
      const snap = await getDocs(collection(firestore, name));
      out[name] = snap.docs.map((d) =>
        serializeTimestamps({ _docId: d.id, ...d.data() }) as Record<string, unknown>
      );
    } catch (err) {
      out[name] = [];
      errors.push({ collection: name, error: err instanceof Error ? err.message : String(err) });
    }
  }
  try {
    const cfg = await getDoc(doc(firestore, 'settings', 'company'));
    if (cfg.exists()) {
      out.settings = [serializeTimestamps({ _docId: 'company', ...cfg.data() }) as Record<string, unknown>];
    }
  } catch (err) {
    errors.push({ collection: 'settings/company', error: err instanceof Error ? err.message : String(err) });
  }
  if (errors.length > 0) {
    out._backupErrors = errors;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Phase 2: Subcontracts, Attendance & Weekly Payment Runs
// ---------------------------------------------------------------------------

export async function saveSubcontract(
  actor: UserProfile,
  data: Subcontract,
  oldData: Subcontract | null,
  reason?: string
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'subcontracts', data.id),
    cleanUndefined({ ...data, deleted: false, updatedAt: serverTimestamp() }),
    { merge: true }
  );
  // Post opening balance diff to partyLedger if changed on creation/edit
  const openDiff = (data.openingBalancePaise || 0) - (oldData?.openingBalancePaise || 0);
  if (openDiff !== 0) {
    const openId = `pl_scopen_${data.id}`;
    const existingScOpen = await getExistingClientCreatedAt(
      'partyLedger',
      openId,
      new Date().toISOString()
    );
    batch.set(
      doc(firestore, 'partyLedger', openId),
      cleanUndefined({
        id: openId,
        date: data.startDate,
        fy: getFY(data.startDate, 4),
        partyId: data.partyId,
        projectId: data.projectId,
        direction: data.openingBalancePaise >= 0 ? 'earned_or_billed' : 'paid_or_adv',
        amountPaise: Math.abs(data.openingBalancePaise),
        sourceType: 'subcontract',
        sourceId: data.id,
        note: `Subcontract opening: ${data.description}`.slice(0, 500),
        createdBy: oldData?.createdBy || actor.uid,
        deleted: false,
        clientCreatedAt: existingScOpen.clientCreatedAt,
        updatedAt: serverTimestamp(),
      })
    );
    batch.set(
      doc(firestore, 'summaryBalances', `party_${data.partyId}`),
      {
        id: `party_${data.partyId}`,
        entityType: 'party',
        entityId: data.partyId,
        balancePaise: increment(openDiff),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  appendAudit(batch, actor, oldData ? 'update' : 'create', 'subcontracts', data.id, oldData, data, reason);
  await batch.commit();
}

export async function saveSubcontractEntry(
  actor: UserProfile,
  settings: CompanySettings,
  entry: SubcontractEntry,
  opts?: { oldEntry?: SubcontractEntry | null; dupLengthAlert?: string }
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner') {
    if (isDateLocked(entry.date, settings.lockedUntilDate)) {
      throw new Error(`Date ${entry.date} is inside the locked period.`);
    }
    if (opts?.oldEntry && isDateLocked(opts.oldEntry.date, settings.lockedUntilDate)) {
      throw new Error(`Cannot edit entry dated ${opts.oldEntry.date} (period locked).`);
    }
  }
  const batch = writeBatch(firestore);
  const old = opts?.oldEntry;

  // Reverse old measurement ledger impact if editing
  if (old && !old.deleted && old.entryType === 'measurement' && old.amountPaise) {
    batch.set(
      doc(firestore, 'partyLedger', `pl_sc_${old.id}`),
      { deleted: true, deletedReason: 'Edited measurement', updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryBalances', `party_${old.partyId}`),
      {
        id: `party_${old.partyId}`,
        entityType: 'party',
        entityId: old.partyId,
        balancePaise: increment(-old.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  batch.set(
    doc(firestore, 'subcontractEntries', entry.id),
    cleanUndefined({ ...entry, deleted: false, updatedAt: serverTimestamp() })
  );

  // Auto-post earned amount to partyLedger on measurement
  if (entry.entryType === 'measurement' && entry.amountPaise && entry.amountPaise > 0) {
    const ledgerId = `pl_sc_${entry.id}`;
    batch.set(
      doc(firestore, 'partyLedger', ledgerId),
      cleanUndefined({
        id: ledgerId,
        date: entry.date,
        fy: entry.fy,
        partyId: entry.partyId,
        projectId: entry.projectId,
        direction: 'earned_or_billed',
        amountPaise: entry.amountPaise,
        sourceType: 'subcontract',
        sourceId: entry.subcontractId,
        note: `Work measured: ${(entry.qtyScaled || 0) / 1000} ${entry.unit || ''} @ ${formatINR(entry.ratePaiseApplied || 0)}`,
        createdBy: actor.uid,
        deleted: false,
        clientCreatedAt: entry.clientCreatedAt,
        updatedAt: serverTimestamp(),
      })
    );
    batch.set(
      doc(firestore, 'summaryBalances', `party_${entry.partyId}`),
      {
        id: `party_${entry.partyId}`,
        entityType: 'party',
        entityId: entry.partyId,
        balancePaise: increment(entry.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryDaily', `${entry.projectId}_${entry.date}`),
      {
        id: `${entry.projectId}_${entry.date}`,
        projectId: entry.projectId,
        date: entry.date,
        fy: entry.fy,
        subcontractPaise: increment(entry.amountPaise - (old?.amountPaise || 0)),
        entryCount: increment(old ? 0 : 1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  if (opts?.dupLengthAlert) {
    const alertId = newClientId('alr');
    batch.set(
      doc(firestore, 'alerts', alertId),
      cleanUndefined({
        id: alertId,
        date: entry.date,
        severity: 'warning',
        type: 'dup_length',
        projectId: entry.projectId,
        entityType: 'subcontractEntries',
        entityId: entry.id,
        message: opts.dupLengthAlert,
        resolved: false,
        createdBy: actor.uid,
        createdAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      })
    );
  }

  appendAudit(batch, actor, old ? 'update' : 'create', 'subcontractEntries', entry.id, old ?? null, entry);
  await batch.commit();
}

export async function softDeleteSubcontractEntry(
  actor: UserProfile,
  settings: CompanySettings,
  entry: SubcontractEntry,
  reason: string
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(entry.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${entry.date} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'subcontractEntries', entry.id),
    { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
    { merge: true }
  );
  if (entry.entryType === 'measurement' && entry.amountPaise) {
    batch.set(
      doc(firestore, 'partyLedger', `pl_sc_${entry.id}`),
      { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryBalances', `party_${entry.partyId}`),
      {
        id: `party_${entry.partyId}`,
        entityType: 'party',
        entityId: entry.partyId,
        balancePaise: increment(-entry.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryDaily', `${entry.projectId}_${entry.date}`),
      {
        id: `${entry.projectId}_${entry.date}`,
        projectId: entry.projectId,
        date: entry.date,
        fy: entry.fy,
        subcontractPaise: increment(-entry.amountPaise),
        entryCount: increment(-1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  appendAudit(batch, actor, 'delete', 'subcontractEntries', entry.id, entry, { ...entry, deleted: true }, reason);
  await batch.commit();
}

export async function saveAttendanceBatch(
  actor: UserProfile,
  settings: CompanySettings,
  records: AttendanceRecord[],
  oldById: Map<string, AttendanceRecord>,
  dupSiteAlerts: string[]
): Promise<void> {
  const firestore = requireDb();
  for (const r of records) {
    if (actor.role !== 'owner' && isDateLocked(r.date, settings.lockedUntilDate)) {
      throw new Error(`Date ${r.date} is inside the locked period.`);
    }
  }
  const nowIso = new Date().toISOString();
  const batch = writeBatch(firestore);

  for (const rec of records) {
    const old = oldById.get(rec.id);
    const oldTotal = old && !old.deleted ? old.wageEarnedPaise + old.khorakiPaise : 0;
    const newTotal = rec.wageEarnedPaise + rec.khorakiPaise;
    const delta = newTotal - oldTotal;

    batch.set(
      doc(firestore, 'attendance', rec.id),
      cleanUndefined({ ...rec, deleted: false, updatedAt: serverTimestamp() })
    );

    const plAttId = `pl_att_${rec.id}`;
    const existingAttPl = await getExistingClientCreatedAt(
      'partyLedger',
      plAttId,
      old?.clientCreatedAt || rec.clientCreatedAt || nowIso
    );
    // Never try to CREATE a partyLedger doc with deleted: true (fails Firestore rule!)
    if (newTotal > 0 || existingAttPl.exists) {
      batch.set(
        doc(firestore, 'partyLedger', plAttId),
        cleanUndefined({
          id: plAttId,
          date: rec.date,
          fy: rec.fy,
          partyId: rec.personId,
          projectId: rec.projectId,
          direction: 'earned_or_billed',
          amountPaise: newTotal,
          sourceType: 'attendance',
          sourceId: rec.id,
          note: `Attendance ${rec.status} (Wage ${formatINR(rec.wageEarnedPaise)} + Khoraki ${formatINR(rec.khorakiPaise)})`.slice(0, 500),
          createdBy: existingAttPl.exists && old ? old.createdBy : actor.uid,
          deleted: newTotal === 0,
          clientCreatedAt: existingAttPl.clientCreatedAt,
          updatedAt: serverTimestamp(),
        })
      );
    }

    if (delta !== 0) {
      batch.set(
        doc(firestore, 'summaryBalances', `party_${rec.personId}`),
        {
          id: `party_${rec.personId}`,
          entityType: 'party',
          entityId: rec.personId,
          balancePaise: increment(delta),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(
        doc(firestore, 'summaryDaily', `${rec.projectId}_${rec.date}`),
        {
          id: `${rec.projectId}_${rec.date}`,
          projectId: rec.projectId,
          date: rec.date,
          fy: rec.fy,
          labourPaise: increment(delta),
          entryCount: increment(old ? 0 : 1),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  }

  for (const msg of dupSiteAlerts) {
    const alertId = newClientId('alr');
    batch.set(
      doc(firestore, 'alerts', alertId),
      cleanUndefined({
        id: alertId,
        date: records[0]?.date || todayISO(),
        severity: 'critical',
        type: 'dup_attendance',
        projectId: records[0]?.projectId,
        entityType: 'attendance',
        entityId: records[0]?.id || 'batch',
        message: msg,
        resolved: false,
        createdBy: actor.uid,
        createdAt: nowIso,
        updatedAt: serverTimestamp(),
      })
    );
  }

  appendAudit(
    batch,
    actor,
    'create',
    'attendance',
    records[0]?.date || 'batch',
    null,
    { count: records.length, projectId: records[0]?.projectId, date: records[0]?.date }
  );
  await batch.commit();
}

export async function savePaymentRun(
  actor: UserProfile,
  settings: CompanySettings,
  run: PaymentRun
): Promise<{ cashEntriesCreated: number }> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(run.paymentDate, settings.lockedUntilDate)) {
    throw new Error(`Payment date ${run.paymentDate} is inside the locked period.`);
  }
  const nowIso = new Date().toISOString();
  const fy = getFY(run.paymentDate, settings.fyStartMonth);
  const batch = writeBatch(firestore);
  let cashEntriesCreated = 0;

  batch.set(
    doc(firestore, 'paymentRuns', run.id),
    cleanUndefined({ ...run, deleted: false, updatedAt: serverTimestamp() })
  );

  if (run.status === 'completed') {
    for (const line of run.lines) {
      if (line.paidPaise <= 0) continue;
      const lineRefId = `pr_${run.id}_${line.partyId}`;

      // Post to partyLedger (single source of truth)
      batch.set(
        doc(firestore, 'partyLedger', `pl_${lineRefId}`),
        cleanUndefined({
          id: `pl_${lineRefId}`,
          date: run.paymentDate,
          fy,
          partyId: line.partyId,
          projectId: run.projectIds[0] || undefined,
          direction: 'paid_or_adv',
          amountPaise: line.paidPaise,
          sourceType: 'payment_run',
          sourceId: run.id,
          note: `Weekly Pay (${run.weekLabel}) ${line.mode.toUpperCase()}${line.note ? `: ${line.note}` : ''}`,
          createdBy: actor.uid,
          deleted: false,
          clientCreatedAt: nowIso,
          updatedAt: serverTimestamp(),
        })
      );

      batch.set(
        doc(firestore, 'summaryBalances', `party_${line.partyId}`),
        {
          id: `party_${line.partyId}`,
          entityType: 'party',
          entityId: line.partyId,
          balancePaise: increment(-line.paidPaise),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      // Deduct from Cash Holder cashbook if a holder was chosen for this payment line
      if (line.holderId) {
        const ceId = `ce_${lineRefId}`;
        batch.set(
          doc(firestore, 'cashEntries', ceId),
          cleanUndefined({
            id: ceId,
            date: run.paymentDate,
            fy,
            holderId: line.holderId,
            entryType: 'payment',
            amountPaise: line.paidPaise,
            mode: line.mode,
            category: 'Weekly Payment Run',
            costBucket:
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
                        : 'material',
            projectId: run.projectIds[0] || undefined,
            partyId: line.partyId,
            linkedRef: run.id,
            particular: `Weekly pay to ${line.partyName} (${run.weekLabel})`.slice(0, 500),
            createdBy: actor.uid,
            deleted: false,
            clientCreatedAt: nowIso,
            updatedAt: serverTimestamp(),
          })
        );
        batch.set(
          doc(firestore, 'summaryBalances', `holder_${line.holderId}`),
          {
            id: `holder_${line.holderId}`,
            entityType: 'holder',
            entityId: line.holderId,
            balancePaise: increment(-line.paidPaise),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        cashEntriesCreated++;
      }
    }
  }

  appendAudit(batch, actor, 'create', 'paymentRuns', run.id, null, {
    weekLabel: run.weekLabel,
    totalPaidPaise: run.totalPaidPaise,
    status: run.status,
  });
  await batch.commit();
  return { cashEntriesCreated };
}

export async function commitAttendanceImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  records: AttendanceRecord[]
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  const firestore = requireDb();
  const existingSnap = await getDocs(
    query(collection(firestore, 'attendance'), where('importMeta.fileName', '==', batchMeta.fileName))
  );
  const existingIds = new Set<string>();
  existingSnap.forEach((d) => existingIds.add(d.id));

  const toWrite = records.filter((r) => !existingIds.has(r.id));
  const skippedExistingCount = records.length - toWrite.length;

  let importedCount = 0;
  const chunkSize = 150;
  for (let i = 0; i < toWrite.length; i += chunkSize) {
    const batch = writeBatch(firestore);
    for (const r of toWrite.slice(i, i + chunkSize)) {
      batch.set(doc(firestore, 'attendance', r.id), cleanUndefined({ ...r, updatedAt: serverTimestamp() }));
      importedCount++;
    }
    await batch.commit();
  }

  const finalBatch = writeBatch(firestore);
  finalBatch.set(
    doc(firestore, 'importBatches', batchMeta.id),
    cleanUndefined({
      ...batchMeta,
      importedRows: importedCount,
      skippedRows: batchMeta.skippedRows + skippedExistingCount,
    })
  );
  appendAudit(finalBatch, actor, 'import', 'importBatches', batchMeta.id, null, { importedCount, skippedExistingCount });
  await finalBatch.commit();
  return { importedCount, skippedExistingCount };
}

export async function commitSubcontractImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  entries: SubcontractEntry[]
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  const firestore = requireDb();
  const existingSnap = await getDocs(
    query(collection(firestore, 'subcontractEntries'), where('importMeta.fileName', '==', batchMeta.fileName))
  );
  const existingIds = new Set<string>();
  existingSnap.forEach((d) => existingIds.add(d.id));

  const toWrite = entries.filter((e) => !existingIds.has(e.id));
  const skippedExistingCount = entries.length - toWrite.length;

  let importedCount = 0;
  const chunkSize = 150;
  for (let i = 0; i < toWrite.length; i += chunkSize) {
    const batch = writeBatch(firestore);
    for (const e of toWrite.slice(i, i + chunkSize)) {
      batch.set(doc(firestore, 'subcontractEntries', e.id), cleanUndefined({ ...e, updatedAt: serverTimestamp() }));
      importedCount++;
    }
    await batch.commit();
  }

  const finalBatch = writeBatch(firestore);
  finalBatch.set(
    doc(firestore, 'importBatches', batchMeta.id),
    cleanUndefined({
      ...batchMeta,
      importedRows: importedCount,
      skippedRows: batchMeta.skippedRows + skippedExistingCount,
    })
  );
  appendAudit(finalBatch, actor, 'import', 'importBatches', batchMeta.id, null, { importedCount, skippedExistingCount });
  await finalBatch.commit();
  return { importedCount, skippedExistingCount };
}

// ---------------------------------------------------------------------------
// Phase 3: Diesel Purchases, Tank Stock, Machine Logs, Fiori & Hire
// ---------------------------------------------------------------------------

export async function saveFuelPurchase(
  actor: UserProfile,
  settings: CompanySettings,
  entry: FuelPurchase,
  opts?: { dupSlipAlert?: string }
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(entry.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${entry.date} is inside the locked period.`);
  }
  const nowIso = new Date().toISOString();
  const batch = writeBatch(firestore);

  batch.set(
    doc(firestore, 'fuelPurchases', entry.id),
    cleanUndefined({ ...entry, deleted: false, updatedAt: serverTimestamp() })
  );

  // Add fuel to project site tank stock (always calculated from movements)
  batch.set(
    doc(firestore, 'summaryBalances', `tank_${entry.projectId}`),
    {
      id: `tank_${entry.projectId}`,
      entityType: 'tank',
      entityId: entry.projectId,
      balancePaise: increment(entry.qtyMl), // stored in ml for exact integer balance!
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Single-entry financial posting: credit -> pump ledger; cash/upi -> cashbook expense
  if (entry.paymentType === 'credit') {
    const plId = `pl_fp_${entry.id}`;
    batch.set(
      doc(firestore, 'partyLedger', plId),
      cleanUndefined({
        id: plId,
        date: entry.date,
        fy: entry.fy,
        partyId: entry.pumpPartyId,
        projectId: entry.projectId,
        direction: 'earned_or_billed',
        amountPaise: entry.amountPaise,
        sourceType: 'fuel_purchase',
        sourceId: entry.id,
        note: `Diesel ${entry.qtyMl / 1000} L @ ${formatINR(entry.ratePaisePerL)}/L${entry.slipNo ? ` (Slip ${entry.slipNo})` : ''}`,
        createdBy: actor.uid,
        deleted: false,
        clientCreatedAt: entry.clientCreatedAt,
        updatedAt: serverTimestamp(),
      })
    );
    batch.set(
      doc(firestore, 'summaryBalances', `party_${entry.pumpPartyId}`),
      {
        id: `party_${entry.pumpPartyId}`,
        entityType: 'party',
        entityId: entry.pumpPartyId,
        balancePaise: increment(entry.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } else if (entry.paidFromHolderId) {
    const ceId = `ce_fp_${entry.id}`;
    batch.set(
      doc(firestore, 'cashEntries', ceId),
      cleanUndefined({
        id: ceId,
        date: entry.date,
        fy: entry.fy,
        holderId: entry.paidFromHolderId,
        entryType: 'expense',
        amountPaise: entry.amountPaise,
        mode: entry.paymentType === 'upi' ? 'upi' : 'cash',
        category: 'Diesel',
        costBucket: 'diesel',
        projectId: entry.projectId,
        partyId: entry.pumpPartyId,
        linkedRef: entry.id,
        particular: `Diesel ${entry.qtyMl / 1000} L (${entry.pumpName || 'Pump'})${entry.slipNo ? ` Slip ${entry.slipNo}` : ''}`.slice(0, 500),
        createdBy: actor.uid,
        deleted: false,
        clientCreatedAt: entry.clientCreatedAt,
        updatedAt: serverTimestamp(),
      })
    );
    batch.set(
      doc(firestore, 'summaryBalances', `holder_${entry.paidFromHolderId}`),
      {
        id: `holder_${entry.paidFromHolderId}`,
        entityType: 'holder',
        entityId: entry.paidFromHolderId,
        balancePaise: increment(-entry.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  batch.set(
    doc(firestore, 'summaryDaily', `${entry.projectId}_${entry.date}`),
    {
      id: `${entry.projectId}_${entry.date}`,
      projectId: entry.projectId,
      date: entry.date,
      fy: entry.fy,
      dieselPaise: increment(entry.amountPaise),
      entryCount: increment(1),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  if (opts?.dupSlipAlert) {
    const alertId = newClientId('alr');
    batch.set(
      doc(firestore, 'alerts', alertId),
      cleanUndefined({
        id: alertId,
        date: entry.date,
        severity: 'warning',
        type: 'dup_challan',
        projectId: entry.projectId,
        entityType: 'fuelPurchases',
        entityId: entry.id,
        message: opts.dupSlipAlert,
        resolved: false,
        createdBy: actor.uid,
        createdAt: nowIso,
        updatedAt: serverTimestamp(),
      })
    );
  }

  appendAudit(batch, actor, 'create', 'fuelPurchases', entry.id, null, entry);
  await batch.commit();
}

export async function softDeleteFuelPurchase(
  actor: UserProfile,
  settings: CompanySettings,
  entry: FuelPurchase,
  reason: string
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(entry.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${entry.date} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'fuelPurchases', entry.id),
    { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
    { merge: true }
  );
  batch.set(
    doc(firestore, 'summaryBalances', `tank_${entry.projectId}`),
    {
      id: `tank_${entry.projectId}`,
      entityType: 'tank',
      entityId: entry.projectId,
      balancePaise: increment(-entry.qtyMl),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  if (entry.paymentType === 'credit') {
    batch.set(
      doc(firestore, 'partyLedger', `pl_fp_${entry.id}`),
      { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryBalances', `party_${entry.pumpPartyId}`),
      {
        id: `party_${entry.pumpPartyId}`,
        entityType: 'party',
        entityId: entry.pumpPartyId,
        balancePaise: increment(-entry.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } else if (entry.paidFromHolderId) {
    batch.set(
      doc(firestore, 'cashEntries', `ce_fp_${entry.id}`),
      { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryBalances', `holder_${entry.paidFromHolderId}`),
      {
        id: `holder_${entry.paidFromHolderId}`,
        entityType: 'holder',
        entityId: entry.paidFromHolderId,
        balancePaise: increment(entry.amountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  batch.set(
    doc(firestore, 'summaryDaily', `${entry.projectId}_${entry.date}`),
    {
      id: `${entry.projectId}_${entry.date}`,
      projectId: entry.projectId,
      date: entry.date,
      fy: entry.fy,
      dieselPaise: increment(-entry.amountPaise),
      entryCount: increment(-1),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  appendAudit(batch, actor, 'delete', 'fuelPurchases', entry.id, entry, { ...entry, deleted: true }, reason);
  await batch.commit();
}

export async function saveMachineLog(
  actor: UserProfile,
  settings: CompanySettings,
  log: MachineLog,
  alertsToRaise: Array<{ severity: AlertEntry['severity']; type: AlertEntry['type']; message: string }>
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(log.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${log.date} is inside the locked period.`);
  }
  const nowIso = new Date().toISOString();
  const batch = writeBatch(firestore);

  batch.set(
    doc(firestore, 'machineLogs', log.id),
    cleanUndefined({ ...log, deleted: false, updatedAt: serverTimestamp() })
  );

  // Deduct diesel issued from site tank stock
  if (log.dieselMl > 0) {
    batch.set(
      doc(firestore, 'summaryBalances', `tank_${log.projectId}`),
      {
        id: `tank_${log.projectId}`,
        entityType: 'tank',
        entityId: log.projectId,
        balancePaise: increment(-log.dieselMl),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  // Auto-post hire charge to owner's partyLedger if hired machine
  if (log.ownerPartyId && log.hireAmountPaise && log.hireAmountPaise > 0) {
    const plId = `pl_ml_${log.id}`;
    batch.set(
      doc(firestore, 'partyLedger', plId),
      cleanUndefined({
        id: plId,
        date: log.date,
        fy: log.fy,
        partyId: log.ownerPartyId,
        projectId: log.projectId,
        direction: 'earned_or_billed',
        amountPaise: log.hireAmountPaise,
        sourceType: 'machine_hire',
        sourceId: log.id,
        note: `Hire: ${log.assetName || log.assetCode || 'Machine'} (${Math.floor(log.runningMinutes / 60)}:${String(log.runningMinutes % 60).padStart(2, '0')} hr)`,
        createdBy: actor.uid,
        deleted: false,
        clientCreatedAt: log.clientCreatedAt,
        updatedAt: serverTimestamp(),
      })
    );
    batch.set(
      doc(firestore, 'summaryBalances', `party_${log.ownerPartyId}`),
      {
        id: `party_${log.ownerPartyId}`,
        entityType: 'party',
        entityId: log.ownerPartyId,
        balancePaise: increment(log.hireAmountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryDaily', `${log.projectId}_${log.date}`),
      {
        id: `${log.projectId}_${log.date}`,
        projectId: log.projectId,
        date: log.date,
        fy: log.fy,
        machinePaise: increment(log.hireAmountPaise),
        entryCount: increment(1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  for (const al of alertsToRaise) {
    const alertId = newClientId('alr');
    batch.set(
      doc(firestore, 'alerts', alertId),
      cleanUndefined({
        id: alertId,
        date: log.date,
        severity: al.severity,
        type: al.type,
        projectId: log.projectId,
        entityType: 'machineLogs',
        entityId: log.id,
        message: al.message,
        resolved: false,
        createdBy: actor.uid,
        createdAt: nowIso,
        updatedAt: serverTimestamp(),
      })
    );
  }

  appendAudit(batch, actor, 'create', 'machineLogs', log.id, null, log);
  await batch.commit();
}

export async function softDeleteMachineLog(
  actor: UserProfile,
  settings: CompanySettings,
  log: MachineLog,
  reason: string
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(log.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${log.date} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'machineLogs', log.id),
    { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
    { merge: true }
  );
  if (log.dieselMl > 0) {
    batch.set(
      doc(firestore, 'summaryBalances', `tank_${log.projectId}`),
      {
        id: `tank_${log.projectId}`,
        entityType: 'tank',
        entityId: log.projectId,
        balancePaise: increment(log.dieselMl),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  if (log.ownerPartyId && log.hireAmountPaise) {
    batch.set(
      doc(firestore, 'partyLedger', `pl_ml_${log.id}`),
      { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryBalances', `party_${log.ownerPartyId}`),
      {
        id: `party_${log.ownerPartyId}`,
        entityType: 'party',
        entityId: log.ownerPartyId,
        balancePaise: increment(-log.hireAmountPaise),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    batch.set(
      doc(firestore, 'summaryDaily', `${log.projectId}_${log.date}`),
      {
        id: `${log.projectId}_${log.date}`,
        projectId: log.projectId,
        date: log.date,
        fy: log.fy,
        machinePaise: increment(-log.hireAmountPaise),
        entryCount: increment(-1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  appendAudit(batch, actor, 'delete', 'machineLogs', log.id, log, { ...log, deleted: true }, reason);
  await batch.commit();
}

export async function commitFuelImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  rows: FuelPurchase[]
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  const firestore = requireDb();
  const existingSnap = await getDocs(
    query(collection(firestore, 'fuelPurchases'), where('importMeta.fileName', '==', batchMeta.fileName))
  );
  const existingIds = new Set<string>();
  existingSnap.forEach((d) => existingIds.add(d.id));
  const toWrite = rows.filter((r) => !existingIds.has(r.id));
  const skippedExistingCount = rows.length - toWrite.length;

  let importedCount = 0;
  for (let i = 0; i < toWrite.length; i += 150) {
    const batch = writeBatch(firestore);
    for (const r of toWrite.slice(i, i + 150)) {
      batch.set(doc(firestore, 'fuelPurchases', r.id), cleanUndefined({ ...r, updatedAt: serverTimestamp() }));
      importedCount++;
    }
    await batch.commit();
  }
  const finalBatch = writeBatch(firestore);
  finalBatch.set(
    doc(firestore, 'importBatches', batchMeta.id),
    cleanUndefined({
      ...batchMeta,
      importedRows: importedCount,
      skippedRows: batchMeta.skippedRows + skippedExistingCount,
    })
  );
  appendAudit(finalBatch, actor, 'import', 'importBatches', batchMeta.id, null, { importedCount, skippedExistingCount });
  await finalBatch.commit();
  return { importedCount, skippedExistingCount };
}

export async function commitMachineLogsImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  rows: MachineLog[]
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  const firestore = requireDb();
  const existingSnap = await getDocs(
    query(collection(firestore, 'machineLogs'), where('importMeta.fileName', '==', batchMeta.fileName))
  );
  const existingIds = new Set<string>();
  existingSnap.forEach((d) => existingIds.add(d.id));
  const toWrite = rows.filter((r) => !existingIds.has(r.id));
  const skippedExistingCount = rows.length - toWrite.length;

  let importedCount = 0;
  for (let i = 0; i < toWrite.length; i += 150) {
    const batch = writeBatch(firestore);
    for (const r of toWrite.slice(i, i + 150)) {
      batch.set(doc(firestore, 'machineLogs', r.id), cleanUndefined({ ...r, updatedAt: serverTimestamp() }));
      importedCount++;
    }
    await batch.commit();
  }
  const finalBatch = writeBatch(firestore);
  finalBatch.set(
    doc(firestore, 'importBatches', batchMeta.id),
    cleanUndefined({
      ...batchMeta,
      importedRows: importedCount,
      skippedRows: batchMeta.skippedRows + skippedExistingCount,
    })
  );
  appendAudit(finalBatch, actor, 'import', 'importBatches', batchMeta.id, null, { importedCount, skippedExistingCount });
  await finalBatch.commit();
  return { importedCount, skippedExistingCount };
}

// ---------------------------------------------------------------------------
// Phase 4: Procurement, Stock Ledger, Site Transfers, HMP & Dispatch Trips
// ---------------------------------------------------------------------------

export async function saveProcurement(
  actor: UserProfile,
  settings: CompanySettings,
  proc: Procurement,
  dupAlert?: string
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(proc.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${proc.date} is inside the locked period.`);
  }
  const nowIso = new Date().toISOString();
  const batch = writeBatch(firestore);

  batch.set(doc(firestore, 'procurements', proc.id), cleanUndefined({ ...proc, deleted: false, updatedAt: serverTimestamp() }));

  // Auto-post stock IN movement
  const smId = `sm_proc_${proc.id}`;
  batch.set(
    doc(firestore, 'stockMovements', smId),
    cleanUndefined({
      id: smId,
      date: proc.date,
      fy: proc.fy,
      projectId: proc.projectId,
      materialId: proc.materialId,
      materialName: proc.materialName,
      direction: 'in',
      qtyScaled: proc.qtyScaled,
      unit: proc.unit,
      ratePaise: proc.ratePaise,
      amountPaise: proc.amountPaise,
      refType: 'purchase',
      refId: proc.id,
      partyId: proc.partyId,
      remarks: proc.challanOrRstNo ? `Challan/RST ${proc.challanOrRstNo}` : proc.remarks,
      createdBy: actor.uid,
      deleted: false,
      clientCreatedAt: proc.clientCreatedAt,
      updatedAt: serverTimestamp(),
    })
  );

  // Auto-post billed amount to supplier ledger
  const plId = `pl_proc_${proc.id}`;
  batch.set(
    doc(firestore, 'partyLedger', plId),
    cleanUndefined({
      id: plId,
      date: proc.date,
      fy: proc.fy,
      partyId: proc.partyId,
      projectId: proc.projectId,
      direction: 'earned_or_billed',
      amountPaise: proc.amountPaise,
      sourceType: 'procurement',
      sourceId: proc.id,
      note: `${proc.materialName || 'Material'} ${proc.qtyScaled / 1000} ${proc.unit}${proc.challanOrRstNo ? ` (RST ${proc.challanOrRstNo})` : ''}`,
      createdBy: actor.uid,
      deleted: false,
      clientCreatedAt: proc.clientCreatedAt,
      updatedAt: serverTimestamp(),
    })
  );

  const paid = proc.paidAmountPaise || 0;
  batch.set(
    doc(firestore, 'summaryBalances', `party_${proc.partyId}`),
    {
      id: `party_${proc.partyId}`,
      entityType: 'party',
      entityId: proc.partyId,
      balancePaise: increment(proc.amountPaise - paid),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Post spot payment to partyLedger too so LedgersScreen & PaymentRunScreen match summaryBalances 100%!
  if (paid > 0) {
    const plPaidId = `pl_proc_paid_${proc.id}`;
    batch.set(
      doc(firestore, 'partyLedger', plPaidId),
      cleanUndefined({
        id: plPaidId,
        date: proc.date,
        fy: proc.fy,
        partyId: proc.partyId,
        projectId: proc.projectId,
        direction: 'paid_or_adv',
        amountPaise: paid,
        sourceType: 'procurement',
        sourceId: proc.id,
        note: `Spot paid (${(proc.paymentMode || 'cash').toUpperCase()}): ${proc.materialName || 'Material'}`.slice(0, 500),
        createdBy: actor.uid,
        deleted: false,
        clientCreatedAt: proc.clientCreatedAt,
        updatedAt: serverTimestamp(),
      })
    );
  }

  if (paid > 0 && proc.paidFromHolderId) {
    const ceId = `ce_proc_${proc.id}`;
    batch.set(
      doc(firestore, 'cashEntries', ceId),
      cleanUndefined({
        id: ceId,
        date: proc.date,
        fy: proc.fy,
        holderId: proc.paidFromHolderId,
        entryType: 'expense',
        amountPaise: paid,
        mode: proc.paymentMode || 'cash',
        category: 'Material',
        costBucket: 'material',
        projectId: proc.projectId,
        partyId: proc.partyId,
        linkedRef: proc.id,
        particular: `Paid on receipt: ${proc.materialName || 'Material'} (${proc.partyName || ''})`.slice(0, 500),
        createdBy: actor.uid,
        deleted: false,
        clientCreatedAt: proc.clientCreatedAt,
        updatedAt: serverTimestamp(),
      })
    );
    batch.set(
      doc(firestore, 'summaryBalances', `holder_${proc.paidFromHolderId}`),
      {
        id: `holder_${proc.paidFromHolderId}`,
        entityType: 'holder',
        entityId: proc.paidFromHolderId,
        balancePaise: increment(-paid),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  batch.set(
    doc(firestore, 'summaryDaily', `${proc.projectId}_${proc.date}`),
    {
      id: `${proc.projectId}_${proc.date}`,
      projectId: proc.projectId,
      date: proc.date,
      fy: proc.fy,
      materialPaise: increment(proc.amountPaise),
      entryCount: increment(1),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  if (dupAlert) {
    const alertId = newClientId('alr');
    batch.set(
      doc(firestore, 'alerts', alertId),
      cleanUndefined({
        id: alertId,
        date: proc.date,
        severity: 'warning',
        type: 'dup_challan',
        projectId: proc.projectId,
        entityType: 'procurements',
        entityId: proc.id,
        message: dupAlert,
        resolved: false,
        createdBy: actor.uid,
        createdAt: nowIso,
        updatedAt: serverTimestamp(),
      })
    );
  }

  appendAudit(batch, actor, 'create', 'procurements', proc.id, null, proc);
  await batch.commit();
}

export async function saveStockMovement(
  actor: UserProfile,
  settings: CompanySettings,
  move: StockMovement,
  negStockAlert?: string
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(move.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${move.date} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'stockMovements', move.id), cleanUndefined({ ...move, deleted: false, updatedAt: serverTimestamp() }));
  if (negStockAlert) {
    const alertId = newClientId('alr');
    batch.set(
      doc(firestore, 'alerts', alertId),
      cleanUndefined({
        id: alertId,
        date: move.date,
        severity: 'critical',
        type: 'neg_stock',
        projectId: move.projectId,
        entityType: 'stockMovements',
        entityId: move.id,
        message: negStockAlert,
        resolved: false,
        createdBy: actor.uid,
        createdAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  appendAudit(batch, actor, 'create', 'stockMovements', move.id, null, move);
  await batch.commit();
}

export async function createSiteTransfer(
  actor: UserProfile,
  transfer: SiteTransfer
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'siteTransfers', transfer.id), cleanUndefined({ ...transfer, deleted: false, updatedAt: serverTimestamp() }));
  if (transfer.itemType === 'material' && transfer.materialId) {
    const smId = `sm_trout_${transfer.id}`;
    batch.set(
      doc(firestore, 'stockMovements', smId),
      cleanUndefined({
        id: smId,
        date: transfer.dateSent,
        fy: getFY(transfer.dateSent, 4),
        projectId: transfer.fromProjectId,
        materialId: transfer.materialId,
        materialName: transfer.itemName,
        direction: 'out',
        qtyScaled: transfer.qtyScaled,
        unit: transfer.unit,
        refType: 'transfer_out',
        refId: transfer.id,
        remarks: `Sent to ${transfer.toSiteName || transfer.toProjectId}`,
        createdBy: actor.uid,
        deleted: false,
        clientCreatedAt: transfer.clientCreatedAt,
        updatedAt: serverTimestamp(),
      })
    );
  }
  appendAudit(batch, actor, 'create', 'siteTransfers', transfer.id, null, transfer);
  await batch.commit();
}

export async function confirmSiteTransfer(
  actor: UserProfile,
  transfer: SiteTransfer,
  status: 'confirmed' | 'disputed',
  confirmedDate: string
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'siteTransfers', transfer.id),
    { status, confirmedDate, confirmedBy: actor.uid, updatedAt: serverTimestamp() },
    { merge: true }
  );
  if (status === 'confirmed' && transfer.itemType === 'material' && transfer.materialId) {
    const smId = `sm_trin_${transfer.id}`;
    batch.set(
      doc(firestore, 'stockMovements', smId),
      cleanUndefined({
        id: smId,
        date: confirmedDate,
        fy: getFY(confirmedDate, 4),
        projectId: transfer.toProjectId,
        materialId: transfer.materialId,
        materialName: transfer.itemName,
        direction: 'in',
        qtyScaled: transfer.qtyScaled,
        unit: transfer.unit,
        refType: 'transfer_in',
        refId: transfer.id,
        remarks: `Received from ${transfer.fromSiteName || transfer.fromProjectId}`,
        createdBy: actor.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  appendAudit(batch, actor, 'update', 'siteTransfers', transfer.id, transfer, { ...transfer, status, confirmedDate });
  await batch.commit();
}

export async function saveHmpLog(
  actor: UserProfile,
  settings: CompanySettings,
  log: HmpLog,
  bitumenAlert?: string
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(log.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${log.date} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'hmpLogs', log.id), cleanUndefined({ ...log, deleted: false, updatedAt: serverTimestamp() }));
  if (bitumenAlert) {
    const alertId = newClientId('alr');
    batch.set(
      doc(firestore, 'alerts', alertId),
      cleanUndefined({
        id: alertId,
        date: log.date,
        severity: 'critical',
        type: 'bitumen_gap',
        projectId: log.projectId,
        entityType: 'hmpLogs',
        entityId: log.id,
        message: bitumenAlert,
        resolved: false,
        createdBy: actor.uid,
        createdAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  appendAudit(batch, actor, 'create', 'hmpLogs', log.id, null, log);
  await batch.commit();
}

export async function saveDispatchTrip(
  actor: UserProfile,
  settings: CompanySettings,
  trip: DispatchTrip
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(trip.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${trip.date} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'dispatchTrips', trip.id), cleanUndefined({ ...trip, deleted: false, updatedAt: serverTimestamp() }));
  appendAudit(batch, actor, 'create', 'dispatchTrips', trip.id, null, trip);
  await batch.commit();
}

export async function commitProcurementImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  rows: Procurement[]
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  const firestore = requireDb();
  const existingSnap = await getDocs(
    query(collection(firestore, 'procurements'), where('importMeta.fileName', '==', batchMeta.fileName))
  );
  const existingIds = new Set<string>();
  existingSnap.forEach((d) => existingIds.add(d.id));
  const toWrite = rows.filter((r) => !existingIds.has(r.id));
  const skippedExistingCount = rows.length - toWrite.length;

  let importedCount = 0;
  for (let i = 0; i < toWrite.length; i += 150) {
    const batch = writeBatch(firestore);
    for (const r of toWrite.slice(i, i + 150)) {
      batch.set(doc(firestore, 'procurements', r.id), cleanUndefined({ ...r, updatedAt: serverTimestamp() }));
      importedCount++;
    }
    await batch.commit();
  }
  const finalBatch = writeBatch(firestore);
  finalBatch.set(
    doc(firestore, 'importBatches', batchMeta.id),
    cleanUndefined({
      ...batchMeta,
      importedRows: importedCount,
      skippedRows: batchMeta.skippedRows + skippedExistingCount,
    })
  );
  appendAudit(finalBatch, actor, 'import', 'importBatches', batchMeta.id, null, { importedCount, skippedExistingCount });
  await finalBatch.commit();
  return { importedCount, skippedExistingCount };
}

// ---------------------------------------------------------------------------
// Phase 5: Optional BOQ, DPR, Rent & RA Billing
// ---------------------------------------------------------------------------

export async function saveBoqItem(actor: UserProfile, item: BoqItem, oldItem: BoqItem | null): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'boqItems', item.id), cleanUndefined({ ...item, deleted: false, updatedAt: serverTimestamp() }), { merge: true });
  appendAudit(batch, actor, oldItem ? 'update' : 'create', 'boqItems', item.id, oldItem, item);
  await batch.commit();
}

export async function saveDprEntry(actor: UserProfile, settings: CompanySettings, entry: DprEntry): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(entry.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${entry.date} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'dprEntries', entry.id), cleanUndefined({ ...entry, deleted: false, updatedAt: serverTimestamp() }));
  appendAudit(batch, actor, 'create', 'dprEntries', entry.id, null, entry);
  await batch.commit();
}

export async function saveRentContract(actor: UserProfile, contract: RentContract): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'rentContracts', contract.id), cleanUndefined({ ...contract, deleted: false, updatedAt: serverTimestamp() }));
  appendAudit(batch, actor, 'create', 'rentContracts', contract.id, null, contract);
  await batch.commit();
}

export async function saveRentDue(actor: UserProfile, settings: CompanySettings, due: RentDue, label: string): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(due.dueDate, settings.lockedUntilDate)) {
    throw new Error(`Date ${due.dueDate} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'rentDues', due.id), cleanUndefined({ ...due, deleted: false, updatedAt: serverTimestamp() }));
  const plId = `pl_rent_${due.id}`;
  batch.set(
    doc(firestore, 'partyLedger', plId),
    cleanUndefined({
      id: plId,
      date: due.dueDate,
      fy: getFY(due.dueDate, settings.fyStartMonth),
      partyId: due.landlordPartyId,
      projectId: due.projectId,
      direction: 'earned_or_billed',
      amountPaise: due.duePaise,
      sourceType: 'rent_due',
      sourceId: due.id,
      note: `Rent (${due.periodLabel}): ${label}`,
      createdBy: actor.uid,
      deleted: false,
      clientCreatedAt: due.clientCreatedAt,
      updatedAt: serverTimestamp(),
    })
  );
  batch.set(
    doc(firestore, 'summaryBalances', `party_${due.landlordPartyId}`),
    {
      id: `party_${due.landlordPartyId}`,
      entityType: 'party',
      entityId: due.landlordPartyId,
      balancePaise: increment(due.duePaise),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  batch.set(
    doc(firestore, 'summaryDaily', `${due.projectId}_${due.dueDate}`),
    {
      id: `${due.projectId}_${due.dueDate}`,
      projectId: due.projectId,
      date: due.dueDate,
      fy: getFY(due.dueDate, settings.fyStartMonth),
      overheadPaise: increment(due.duePaise),
      entryCount: increment(1),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  appendAudit(batch, actor, 'create', 'rentDues', due.id, null, due);
  await batch.commit();
}

export async function saveRaBill(actor: UserProfile, settings: CompanySettings, bill: RaBill, oldBill: RaBill | null): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(bill.billDate, settings.lockedUntilDate)) {
    throw new Error(`Date ${bill.billDate} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'raBills', bill.id), cleanUndefined({ ...bill, deleted: false, updatedAt: serverTimestamp() }), { merge: true });
  appendAudit(batch, actor, oldBill ? 'update' : 'create', 'raBills', bill.id, oldBill, bill);
  await batch.commit();
}

// ---------------------------------------------------------------------------
// Tier 1.3: Munshi "Actual Cash in Pocket" Daily Close
// Tier 3.5: Extra / Non-BOQ Verbal Claim Capture
// ---------------------------------------------------------------------------

export async function saveCashClose(
  actor: UserProfile,
  settings: CompanySettings,
  close: CashClose,
  oldClose?: CashClose | null
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(close.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${close.date} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'cashCloses', close.id),
    cleanUndefined({ ...close, deleted: false, updatedAt: serverTimestamp() }),
    { merge: true }
  );
  if (close.variancePaise !== 0) {
    const alertId = newClientId('alr');
    batch.set(
      doc(firestore, 'alerts', alertId),
      cleanUndefined({
        id: alertId,
        date: close.date,
        severity: close.variancePaise < 0 ? 'critical' : 'warning',
        type: 'neg_cash',
        entityType: 'cashCloses',
        entityId: close.id,
        message: `Daily cash count mismatch (${close.holderName || close.holderId}): expected ${formatINR(close.expectedPaise)} vs counted ${formatINR(close.actualCountedPaise)} (diff ${formatINR(close.variancePaise)})`,
        resolved: false,
        createdBy: actor.uid,
        createdAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  appendAudit(batch, actor, oldClose ? 'update' : 'create', 'cashCloses', close.id, oldClose ?? null, close);
  await batch.commit();
}

export async function saveExtraClaim(
  actor: UserProfile,
  settings: CompanySettings,
  claim: ExtraClaim,
  oldClaim?: ExtraClaim | null
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(claim.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${claim.date} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'extraClaims', claim.id),
    cleanUndefined({ ...claim, deleted: false, updatedAt: serverTimestamp() }),
    { merge: true }
  );
  appendAudit(batch, actor, oldClaim ? 'update' : 'create', 'extraClaims', claim.id, oldClaim ?? null, claim);
  await batch.commit();
}

// =========================================================================
// #17 INLINE RECORD HISTORY, TRASH & RESTORE (ON-DEMAND READS — ₹0 STARTUP)
// =========================================================================

export async function fetchDocAuditHistory(docId: string): Promise<AuditLogEntry[]> {
  const firestore = requireDb();
  const q = query(
    collection(firestore, 'auditLogs'),
    where('docId', '==', docId),
    limit(40)
  );
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ ...(d.data() as AuditLogEntry), id: d.id }));
  return items.sort((a, b) => {
    const ta = typeof a.at === 'string' ? a.at : (a.at as { toDate?: () => Date })?.toDate?.()?.toISOString?.() || '';
    const tb = typeof b.at === 'string' ? b.at : (b.at as { toDate?: () => Date })?.toDate?.()?.toISOString?.() || '';
    return tb.localeCompare(ta);
  });
}

export type TrashCollectionKey =
  | 'cashEntries'
  | 'partyLedger'
  | 'subcontractEntries'
  | 'machineLogs'
  | 'fuelPurchases'
  | 'procurements';

export async function fetchDeletedDocs(
  colKey: TrashCollectionKey
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const firestore = requireDb();
  const q = query(
    collection(firestore, colKey),
    where('deleted', '==', true),
    limit(100)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id }));
}

export async function restoreSoftDeletedDoc(
  actor: UserProfile,
  colKey: TrashCollectionKey,
  docId: string,
  reason = 'Restored from Trash / Undo'
): Promise<void> {
  const firestore = requireDb();
  const ref = doc(firestore, colKey, docId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Record no longer exists.');
  const data = snap.data() as Record<string, unknown>;
  if (data.deleted !== true) return; // already active

  const batch = writeBatch(firestore);
  batch.set(ref, { deleted: false, deletedReason: '', updatedAt: serverTimestamp() }, { merge: true });

  if (colKey === 'cashEntries') {
    const ce = data as unknown as CashEntry;
    const inflow = isCashInflow(ce.entryType);
    const applyDelta = inflow ? ce.amountPaise : -ce.amountPaise;
    batch.set(
      doc(firestore, 'summaryBalances', `holder_${ce.holderId}`),
      {
        id: `holder_${ce.holderId}`,
        entityType: 'holder',
        entityId: ce.holderId,
        balancePaise: increment(applyDelta),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    if (ce.projectId && ce.costBucket !== 'misc_demand') {
      const dayId = `${ce.projectId}_${ce.date}`;
      const dailyPatch: Record<string, unknown> = {
        id: dayId,
        projectId: ce.projectId,
        date: ce.date,
        fy: ce.fy,
        cashSpentPaise: increment(inflow ? 0 : ce.amountPaise),
        cashTopupPaise: increment(inflow ? ce.amountPaise : 0),
        entryCount: increment(1),
        updatedAt: serverTimestamp(),
      };
      if (!inflow && ce.costBucket !== 'transfer') {
        dailyPatch[`${ce.costBucket}Paise`] = increment(ce.amountPaise);
      }
      batch.set(doc(firestore, 'summaryDaily', dayId), dailyPatch, { merge: true });
    }
    if (ce.entryType === 'handover_out' && ce.counterpartHolderId) {
      batch.set(
        doc(firestore, 'cashEntries', `${ce.id}_in`),
        { deleted: false, deletedReason: '', updatedAt: serverTimestamp() },
        { merge: true }
      );
      batch.set(
        doc(firestore, 'summaryBalances', `holder_${ce.counterpartHolderId}`),
        {
          id: `holder_${ce.counterpartHolderId}`,
          entityType: 'holder',
          entityId: ce.counterpartHolderId,
          balancePaise: increment(ce.amountPaise),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
    if (ce.partyId && !ce.linkedRef && !inflow) {
      batch.set(
        doc(firestore, 'partyLedger', `pl_${ce.id}`),
        { deleted: false, deletedReason: '', updatedAt: serverTimestamp() },
        { merge: true }
      );
      batch.set(
        doc(firestore, 'summaryBalances', `party_${ce.partyId}`),
        {
          id: `party_${ce.partyId}`,
          entityType: 'party',
          entityId: ce.partyId,
          balancePaise: increment(-ce.amountPaise),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } else if (colKey === 'fuelPurchases') {
    const fp = data as unknown as FuelPurchase;
    batch.set(
      doc(firestore, 'summaryBalances', `tank_${fp.projectId}`),
      {
        id: `tank_${fp.projectId}`,
        entityType: 'tank',
        entityId: fp.projectId,
        balancePaise: increment(fp.qtyMl),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    if (fp.paymentType === 'credit' && fp.pumpPartyId) {
      batch.set(
        doc(firestore, 'partyLedger', `pl_fp_${fp.id}`),
        { deleted: false, deletedReason: '', updatedAt: serverTimestamp() },
        { merge: true }
      );
      batch.set(
        doc(firestore, 'summaryBalances', `party_${fp.pumpPartyId}`),
        {
          id: `party_${fp.pumpPartyId}`,
          entityType: 'party',
          entityId: fp.pumpPartyId,
          balancePaise: increment(fp.amountPaise),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else if (fp.paidFromHolderId) {
      batch.set(
        doc(firestore, 'cashEntries', `ce_fp_${fp.id}`),
        { deleted: false, deletedReason: '', updatedAt: serverTimestamp() },
        { merge: true }
      );
      batch.set(
        doc(firestore, 'summaryBalances', `holder_${fp.paidFromHolderId}`),
        {
          id: `holder_${fp.paidFromHolderId}`,
          entityType: 'holder',
          entityId: fp.paidFromHolderId,
          balancePaise: increment(-fp.amountPaise),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
    batch.set(
      doc(firestore, 'summaryDaily', `${fp.projectId}_${fp.date}`),
      {
        id: `${fp.projectId}_${fp.date}`,
        projectId: fp.projectId,
        date: fp.date,
        fy: fp.fy,
        dieselPaise: increment(fp.amountPaise),
        entryCount: increment(1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } else if (colKey === 'machineLogs') {
    const ml = data as unknown as MachineLog;
    if (ml.dieselMl > 0) {
      batch.set(
        doc(firestore, 'summaryBalances', `tank_${ml.projectId}`),
        {
          id: `tank_${ml.projectId}`,
          entityType: 'tank',
          entityId: ml.projectId,
          balancePaise: increment(-ml.dieselMl),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
    if (ml.ownerPartyId && ml.hireAmountPaise) {
      batch.set(
        doc(firestore, 'partyLedger', `pl_ml_${ml.id}`),
        { deleted: false, deletedReason: '', updatedAt: serverTimestamp() },
        { merge: true }
      );
      batch.set(
        doc(firestore, 'summaryBalances', `party_${ml.ownerPartyId}`),
        {
          id: `party_${ml.ownerPartyId}`,
          entityType: 'party',
          entityId: ml.ownerPartyId,
          balancePaise: increment(ml.hireAmountPaise),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(
        doc(firestore, 'summaryDaily', `${ml.projectId}_${ml.date}`),
        {
          id: `${ml.projectId}_${ml.date}`,
          projectId: ml.projectId,
          date: ml.date,
          fy: ml.fy,
          machinePaise: increment(ml.hireAmountPaise),
          entryCount: increment(1),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } else if (colKey === 'subcontractEntries') {
    const se = data as unknown as SubcontractEntry;
    if (se.entryType === 'measurement' && se.amountPaise && se.amountPaise > 0) {
      batch.set(
        doc(firestore, 'partyLedger', `pl_sc_${se.id}`),
        { deleted: false, deletedReason: '', updatedAt: serverTimestamp() },
        { merge: true }
      );
      batch.set(
        doc(firestore, 'summaryBalances', `party_${se.partyId}`),
        {
          id: `party_${se.partyId}`,
          entityType: 'party',
          entityId: se.partyId,
          balancePaise: increment(se.amountPaise),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(
        doc(firestore, 'summaryDaily', `${se.projectId}_${se.date}`),
        {
          id: `${se.projectId}_${se.date}`,
          projectId: se.projectId,
          date: se.date,
          fy: se.fy,
          subcontractPaise: increment(se.amountPaise),
          entryCount: increment(1),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  }

  appendAudit(batch, actor, 'restore', colKey, docId, { deleted: true }, { deleted: false }, reason);
  await batch.commit();
}

// =========================================================================
// LIVE DEPLOYMENT BOARD: 1-Click Shift Machine / Staff Between Projects
// =========================================================================

export async function shiftAssetDeployment(
  actor: UserProfile,
  settings: CompanySettings,
  opts: {
    asset: Asset;
    fromProjectId: string;
    fromProjectName: string;
    toProjectId: string;
    toProjectName: string;
    moveDate: string;
    openReadingTenths?: number;
    closeReadingTenths?: number;
    transitDieselMl?: number;
    dieselTankProjectId?: string; // which project tank supplied transit diesel
    reason: string;
  }
): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(opts.moveDate, settings.lockedUntilDate)) {
    throw new Error(`Date ${opts.moveDate} is inside the locked period.`);
  }
  const nowIso = new Date().toISOString();
  const batch = writeBatch(firestore);

  // 1) Update asset's live deployment pointer
  batch.set(
    doc(firestore, 'assets', opts.asset.id),
    cleanUndefined({
      ...opts.asset,
      currentProjectId: opts.toProjectId,
      deployedSince: opts.moveDate,
      deleted: false,
      updatedAt: serverTimestamp(),
    }),
    { merge: true }
  );

  // 2) Record a travel MachineLog capturing the exact shift + meter continuity + transit diesel
  const logId = newClientId('mlog');
  const dieselMl = Math.max(0, Math.round(opts.transitDieselMl || 0));
  const runningMinutes =
    opts.openReadingTenths !== undefined &&
    opts.closeReadingTenths !== undefined &&
    opts.closeReadingTenths > opts.openReadingTenths
      ? Math.round((opts.closeReadingTenths - opts.openReadingTenths) * 6)
      : 0;
  const remark = `SHIFT: ${opts.fromProjectName} -> ${opts.toProjectName}${opts.reason.trim() ? ` | ${opts.reason.trim()}` : ''}`.slice(0, 500);

  const shiftLog: MachineLog = {
    id: logId,
    date: opts.moveDate,
    fy: getFY(opts.moveDate, settings.fyStartMonth),
    projectId: opts.toProjectId,
    assetId: opts.asset.id,
    assetCode: opts.asset.code,
    assetName: opts.asset.name,
    assetType: opts.asset.type,
    status: 'travel',
    openReadingTenths: opts.openReadingTenths,
    closeReadingTenths: opts.closeReadingTenths ?? opts.openReadingTenths,
    runningMinutes,
    dieselMl,
    remarks: remark,
    createdBy: actor.uid,
    deleted: false,
    clientCreatedAt: nowIso,
  };
  batch.set(
    doc(firestore, 'machineLogs', logId),
    cleanUndefined({ ...shiftLog, updatedAt: serverTimestamp() })
  );

  // 3) Deduct transit diesel from selected tank (old site or new site)
  if (dieselMl > 0) {
    const tankProj = opts.dieselTankProjectId || opts.fromProjectId || opts.toProjectId;
    batch.set(
      doc(firestore, 'summaryBalances', `tank_${tankProj}`),
      {
        id: `tank_${tankProj}`,
        entityType: 'tank',
        entityId: tankProj,
        balancePaise: increment(-dieselMl),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  // 4) Full audit history on the asset
  appendAudit(
    batch,
    actor,
    'update',
    'assets',
    opts.asset.id,
    { currentProjectId: opts.asset.currentProjectId || opts.fromProjectId, deployedSince: opts.asset.deployedSince || '' },
    { currentProjectId: opts.toProjectId, deployedSince: opts.moveDate, transitDieselMl: dieselMl },
    remark
  );

  await batch.commit();
}

export async function shiftStaffDeployment(
  actor: UserProfile,
  opts: {
    person: Party;
    fromProjectName: string;
    toProjectId: string;
    toProjectName: string;
    moveDate: string;
    reason: string;
  }
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  const nextProjectIds = Array.from(new Set([...(opts.person.projectIds || []), opts.toProjectId]));
  const remark = `SHIFT: ${opts.fromProjectName} -> ${opts.toProjectName}${opts.reason.trim() ? ` | ${opts.reason.trim()}` : ''}`.slice(0, 500);

  batch.set(
    doc(firestore, 'parties', opts.person.id),
    cleanUndefined({
      ...opts.person,
      projectIds: nextProjectIds,
      currentProjectId: opts.toProjectId,
      deployedSince: opts.moveDate,
      deleted: false,
      updatedAt: serverTimestamp(),
    }),
    { merge: true }
  );

  appendAudit(
    batch,
    actor,
    'update',
    'parties',
    opts.person.id,
    { currentProjectId: opts.person.currentProjectId || '', deployedSince: opts.person.deployedSince || '' },
    { currentProjectId: opts.toProjectId, deployedSince: opts.moveDate },
    remark
  );

  await batch.commit();
}

// =========================================================================
// OWNER-ONLY: Permanently Delete All Data Belonging to One Project
// Keeps users, settings, auditLogs, and all other projects untouched!
// =========================================================================

const PROJECT_SCOPED_COLLECTIONS = [
  'cashEntries',
  'partyLedger',
  'subcontracts',
  'subcontractEntries',
  'attendance',
  'fuelPurchases',
  'machineLogs',
  'procurements',
  'stockMovements',
  'hmpLogs',
  'dispatchTrips',
  'boqItems',
  'dprEntries',
  'extraClaims',
  'raBills',
  'rentContracts',
  'rentDues',
  'alerts',
  'summaryDaily',
] as const;

export async function purgeProjectData(
  actor: UserProfile,
  project: Project,
  onProgress?: (msg: string) => void
): Promise<{ deletedCount: number; breakdown: Record<string, number> }> {
  if (actor.role !== 'owner') {
    throw new Error('Only the Owner can permanently delete project data.');
  }
  const firestore = requireDb();
  let deletedCount = 0;
  const breakdown: Record<string, number> = {};

  const deleteRefsInChunks = async (refs: Array<ReturnType<typeof doc>>) => {
    for (let i = 0; i < refs.length; i += 400) {
      const slice = refs.slice(i, i + 400);
      const batch = writeBatch(firestore);
      slice.forEach((r) => batch.delete(r));
      await batch.commit();
      deletedCount += slice.length;
    }
  };

  for (const colName of PROJECT_SCOPED_COLLECTIONS) {
    onProgress?.(`Deleting ${colName}...`);
    const snap = await getDocs(
      query(collection(firestore, colName), where('projectId', '==', project.id))
    );
    if (!snap.empty) {
      await deleteRefsInChunks(snap.docs.map((d) => d.ref));
      breakdown[colName] = snap.size;
    }
  }

  // Delete siteTransfers where project is sender OR receiver
  onProgress?.('Deleting siteTransfers...');
  const [trFrom, trTo] = await Promise.all([
    getDocs(query(collection(firestore, 'siteTransfers'), where('fromProjectId', '==', project.id))),
    getDocs(query(collection(firestore, 'siteTransfers'), where('toProjectId', '==', project.id))),
  ]);
  const trMap = new Map<string, ReturnType<typeof doc>>();
  trFrom.docs.forEach((d) => trMap.set(d.id, d.ref));
  trTo.docs.forEach((d) => trMap.set(d.id, d.ref));
  if (trMap.size > 0) {
    await deleteRefsInChunks(Array.from(trMap.values()));
    breakdown.siteTransfers = trMap.size;
  }

  // Delete project's diesel tank summary balance
  onProgress?.('Cleaning project tank balance...');
  const tankRef = doc(firestore, 'summaryBalances', `tank_${project.id}`);
  const tankSnap = await getDoc(tankRef);
  if (tankSnap.exists()) {
    await deleteRefsInChunks([tankRef]);
    breakdown.summaryBalances = 1;
  }

  // Delete project doc itself + write immutable audit log entry
  onProgress?.('Removing project & writing audit log...');
  const finalBatch = writeBatch(firestore);
  finalBatch.delete(doc(firestore, 'projects', project.id));
  appendAudit(
    finalBatch,
    actor,
    'delete',
    'projects',
    project.id,
    { name: project.name, code: project.code },
    { purged: true, deletedCount: deletedCount + 1, breakdown },
    `Owner permanently purged all data for project ${project.name} (${project.code})`
  );
  await finalBatch.commit();
  deletedCount += 1;
  breakdown.projects = 1;

  return { deletedCount, breakdown };
}

export type { Project, Party, Material, Asset, CashHolder, AliasEntry, SummaryDaily, SummaryBalance };
