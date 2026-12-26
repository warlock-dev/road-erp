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
import {
  diffEffects,
  effectsOf,
  emptyEffects,
  type PostingEffects,
} from './postingEngine';

function requireDb() {
  if (!db) throw new Error('Firebase is not configured yet.');
  return db;
}

// ---------------------------------------------------------------------------
// Offline-Safe Write Queue & Background Rejection Reporter (Phase 3)
// ---------------------------------------------------------------------------

export interface BackgroundWriteError {
  id: string;
  label: string;
  message: string;
  at: string;
}

type WriteErrorListener = (err: BackgroundWriteError) => void;
type PendingListener = (count: number) => void;

const writeErrorListeners = new Set<WriteErrorListener>();
const pendingListeners = new Set<PendingListener>();
let inFlightQueuedWrites = 0;

export function subscribeWriteErrors(listener: WriteErrorListener): () => void {
  writeErrorListeners.add(listener);
  return () => {
    writeErrorListeners.delete(listener);
  };
}

export function subscribeQueuedWriteCount(listener: PendingListener): () => void {
  pendingListeners.add(listener);
  listener(inFlightQueuedWrites);
  return () => {
    pendingListeners.delete(listener);
  };
}

function emitPendingCount() {
  pendingListeners.forEach((fn) => fn(inFlightQueuedWrites));
}

function emitWriteError(label: string, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const payload: BackgroundWriteError = {
    id: newClientId('werr'),
    label,
    message,
    at: new Date().toISOString(),
  };
  writeErrorListeners.forEach((fn) => fn(payload));
}

/**
 * Commits a Firestore WriteBatch without hanging forms while offline or on dead 2G/3G.
 *
 * - Firestore queues writes into IndexedDB synchronously when `batch.commit()` is called.
 * - If offline (`navigator.onLine === false`), resolves immediately with `{ queued: true }`.
 * - If online, waits up to `ackTimeoutMs` (default 1200ms):
 *   - fast ack / Vitest mock -> resolves `{ queued: false }`
 *   - fast server error -> rethrows directly so the form displays it inline
 *   - slow/stalled ack -> resolves `{ queued: true }`, updates pending counter,
 *     and keeps `.catch(...)` armed so any later rejection surfaces in the global sync banner!
 */
let tourWriteInterceptor: ((label: string) => void) | null = null;

/**
 * Registers a hard write block during In-Memory Tour Mode.
 * While active, ZERO Firestore writes can ever execute from any screen.
 */
export function setTourWriteInterceptor(fn: ((label: string) => void) | null): void {
  tourWriteInterceptor = fn;
}

export function isTourModeWriteBlocked(label = 'Action'): boolean {
  if (!tourWriteInterceptor) return false;
  tourWriteInterceptor(label);
  return true;
}

export async function commitBatchSafe(
  batch: ReturnType<typeof writeBatch>,
  label = 'Save',
  ackTimeoutMs = 1200
): Promise<{ queued: boolean }> {
  if (isTourModeWriteBlocked(label)) {
    return { queued: false };
  }
  let settled = false;
  let releasedAsQueued = false;

  const commitPromise = batch.commit().then(
    () => {
      settled = true;
      if (releasedAsQueued) {
        inFlightQueuedWrites = Math.max(0, inFlightQueuedWrites - 1);
        emitPendingCount();
      }
      return { queued: false as const };
    },
    (err: unknown) => {
      settled = true;
      if (releasedAsQueued) {
        inFlightQueuedWrites = Math.max(0, inFlightQueuedWrites - 1);
        emitPendingCount();
        emitWriteError(label, err);
      }
      throw err;
    }
  );

  // Offline browser: queue immediately, never block the form!
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    releasedAsQueued = true;
    inFlightQueuedWrites += 1;
    emitPendingCount();
    commitPromise.catch(() => {
      // Already surfaced via emitWriteError above when releasedAsQueued === true
    });
    return { queued: true };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<{ queued: true }>((resolve) => {
    timer = setTimeout(() => {
      if (!settled) {
        releasedAsQueued = true;
        inFlightQueuedWrites += 1;
        emitPendingCount();
        // Prevent unhandled rejection if server later rejects after form released
        commitPromise.catch(() => {});
        resolve({ queued: true });
      }
    }, ackTimeoutMs);
  });

  try {
    return await Promise.race([commitPromise, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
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
 * Preserves immutable `clientCreatedAt` and `createdBy` on existing derived docs (offline-safe).
 */
async function getExistingDocMeta(
  collectionName: string,
  docId: string,
  fallbackIso: string,
  fallbackUid: string
): Promise<{ exists: boolean; clientCreatedAt: string; createdBy: string }> {
  try {
    const snap = await getDoc(doc(requireDb(), collectionName, docId));
    if (snap.exists()) {
      const data = snap.data();
      const createdAt =
        typeof data?.clientCreatedAt === 'string' && data.clientCreatedAt.length >= 10
          ? data.clientCreatedAt
          : fallbackIso;
      const createdBy =
        typeof data?.createdBy === 'string' && data.createdBy.length > 0
          ? data.createdBy
          : fallbackUid;
      return { exists: true, clientCreatedAt: createdAt, createdBy };
    }
  } catch {
    // Offline miss or permission check fallback
  }
  return { exists: false, clientCreatedAt: fallbackIso, createdBy: fallbackUid };
}

/**
 * Applies a PostingEffects delta atomically onto a Firestore WriteBatch.
 * For active derived docs, preserves immutable `clientCreatedAt` & `createdBy` when updating.
 */
async function applyEffectsToBatch(
  batch: ReturnType<typeof writeBatch>,
  eff: PostingEffects,
  actorUid: string,
  deleteReason = 'Reversed by edit/delete',
  skipMetaLookup = false
): Promise<void> {
  const firestore = requireDb();

  for (const [, b] of eff.balances) {
    if (b.delta === 0) continue;
    batch.set(
      doc(firestore, 'summaryBalances', `${b.entityType}_${b.entityId}`),
      {
        id: `${b.entityType}_${b.entityId}`,
        entityType: b.entityType,
        entityId: b.entityId,
        balancePaise: increment(b.delta),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  for (const [dayId, d] of eff.daily) {
    const patch: Record<string, unknown> = {
      id: dayId,
      projectId: d.projectId,
      date: d.date,
      fy: d.fy,
      updatedAt: serverTimestamp(),
    };
    if (d.cashSpentPaise !== 0) patch.cashSpentPaise = increment(d.cashSpentPaise);
    if (d.cashTopupPaise !== 0) patch.cashTopupPaise = increment(d.cashTopupPaise);
    if (d.materialPaise !== 0) patch.materialPaise = increment(d.materialPaise);
    if (d.dieselPaise !== 0) patch.dieselPaise = increment(d.dieselPaise);
    if (d.machinePaise !== 0) patch.machinePaise = increment(d.machinePaise);
    if (d.labourPaise !== 0) patch.labourPaise = increment(d.labourPaise);
    if (d.subcontractPaise !== 0) patch.subcontractPaise = increment(d.subcontractPaise);
    if (d.overheadPaise !== 0) patch.overheadPaise = increment(d.overheadPaise);
    if (d.entryCount !== 0) patch.entryCount = increment(d.entryCount);
    batch.set(doc(firestore, 'summaryDaily', dayId), patch, { merge: true });
  }

  for (const [, spec] of eff.derived) {
    const ref = doc(firestore, spec.collection, spec.id);
    if (!spec.active) {
      batch.set(
        ref,
        { deleted: true, deletedReason: deleteReason.slice(0, 500), updatedAt: serverTimestamp() },
        { merge: true }
      );
      continue;
    }
    const payload: Record<string, unknown> = { ...spec.data, deleted: false };
    if (!skipMetaLookup) {
      const existing = await getExistingDocMeta(
        spec.collection,
        spec.id,
        typeof payload.clientCreatedAt === 'string' ? payload.clientCreatedAt : new Date().toISOString(),
        typeof payload.createdBy === 'string' ? payload.createdBy : actorUid
      );
      payload.clientCreatedAt = existing.clientCreatedAt;
      payload.createdBy = existing.createdBy;
    }
    batch.set(ref, cleanUndefined({ ...payload, updatedAt: serverTimestamp() }));
  }
}

/**
 * Finds the existing handover_in pair ID (legacy `${outId}_in` or recipient-scoped `${outId}_in_${recipient}`).
 */
async function resolveExistingHandoverPairId(oldEntry: CashEntry | null | undefined): Promise<string | undefined> {
  if (!oldEntry || oldEntry.entryType !== 'handover_out' || !oldEntry.counterpartHolderId) return undefined;
  const firestore = requireDb();
  const scopedId = `${oldEntry.id}_in_${oldEntry.counterpartHolderId}`;
  try {
    const scopedSnap = await getDoc(doc(firestore, 'cashEntries', scopedId));
    if (scopedSnap.exists()) return scopedId;
    const legacyId = `${oldEntry.id}_in`;
    const legacySnap = await getDoc(doc(firestore, 'cashEntries', legacyId));
    if (legacySnap.exists()) return legacyId;
  } catch {
    // offline fallback
  }
  return undefined;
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
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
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

  // Item 3: Auto-created cash entries (fuel, procurement, payment run, handover_in)
  // MUST be edited or deleted through their source record to prevent double-posting.
  if (oldEntry && (oldEntry.linkedRef || oldEntry.entryType === 'handover_in')) {
    throw new Error(
      'This cash entry was auto-created by a fuel purchase, procurement, payment run, or handover. Edit or delete the source record instead.'
    );
  }
  if (!oldEntry && (entry.linkedRef || entry.entryType === 'handover_in')) {
    throw new Error(
      'Linked cash entries and handover_in rows cannot be created manually.'
    );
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

  // 1. Write main cash entry
  batch.set(
    doc(firestore, 'cashEntries', fullEntry.id),
    cleanUndefined({ ...fullEntry, updatedAt: serverTimestamp() })
  );

  // 2. Compute & apply pure diffEffects(next, old) — fixes Items 1, 2, 12 automatically!
  const oldPairId = await resolveExistingHandoverPairId(oldEntry);
  const sameRecipient =
    oldEntry?.entryType === 'handover_out' &&
    fullEntry.entryType === 'handover_out' &&
    oldEntry.counterpartHolderId === fullEntry.counterpartHolderId;

  const oldEff = effectsOf(
    { kind: 'cashEntry', rec: oldEntry && !oldEntry.deleted ? oldEntry : null },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso, legacyHandoverPairId: oldPairId }
  );
  const nextEff = effectsOf(
    { kind: 'cashEntry', rec: fullEntry },
    {
      fyStartMonth: settings.fyStartMonth,
      actorUid: actor.uid,
      nowIso,
      legacyHandoverPairId: sameRecipient ? oldPairId : undefined,
    }
  );
  const diff = diffEffects(nextEff, oldEff);
  await applyEffectsToBatch(batch, diff, actor.uid, input.editReason || 'Edited cash entry');

  const newDelta = isCashInflow(fullEntry.entryType) ? fullEntry.amountPaise : -fullEntry.amountPaise;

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

  await commitBatchSafe(batch, 'Save');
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
  if (entry.linkedRef || entry.entryType === 'handover_in') {
    throw new Error(
      'This cash entry was auto-created by a fuel purchase, procurement, payment run, or handover. Delete the source record instead.'
    );
  }
  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'cashEntries', entry.id),
    { deleted: true, deletedReason: reason, updatedAt: serverTimestamp() },
    { merge: true }
  );
  const oldPairId = await resolveExistingHandoverPairId(entry);
  const oldEff = effectsOf(
    { kind: 'cashEntry', rec: entry },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso: new Date().toISOString(), legacyHandoverPairId: oldPairId }
  );
  const diff = diffEffects(emptyEffects(), oldEff);
  await applyEffectsToBatch(batch, diff, actor.uid, reason);
  appendAudit(batch, actor, 'delete', 'cashEntries', entry.id, entry, { ...entry, deleted: true }, reason);
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
}

// ---------------------------------------------------------------------------
// Repeatable Idempotent Excel Import Commit (chunked for Firestore 500-op batch limit)
// ---------------------------------------------------------------------------

export async function commitCashbookImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  entries: CashEntry[],
  opts?: { fyStartMonth?: number; legacyIdsByNewId?: Record<string, string> }
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  if (isTourModeWriteBlocked('Cashbook Import')) {
    return { importedCount: 0, skippedExistingCount: entries.length };
  }
  const firestore = requireDb();
  const fyStartMonth = opts?.fyStartMonth ?? 4;
  const nowIso = new Date().toISOString();
  let importedCount = 0;
  let skippedExistingCount = 0;

  const existingIds = new Set<string>();
  const existingSnap = await getDocs(
    query(collection(firestore, 'cashEntries'), where('importMeta.fileName', '==', batchMeta.fileName))
  );
  existingSnap.forEach((d) => existingIds.add(d.id));

  const newEntries: CashEntry[] = [];
  for (const e of entries) {
    const legacyId = opts?.legacyIdsByNewId?.[e.id];
    if (existingIds.has(e.id) || (legacyId && existingIds.has(legacyId))) {
      skippedExistingCount++;
      continue;
    }
    const snap = await getDoc(doc(firestore, 'cashEntries', e.id));
    if (snap.exists()) {
      skippedExistingCount++;
      continue;
    }
    if (legacyId) {
      const legacySnap = await getDoc(doc(firestore, 'cashEntries', legacyId));
      if (legacySnap.exists()) {
        skippedExistingCount++;
        continue;
      }
    }
    newEntries.push(e);
  }

  // Apply pure effectsOf() for every imported cash entry (updates holders, partyLedger, handovers, summaryDaily!)
  const chunkSize = 55;
  for (let i = 0; i < newEntries.length; i += chunkSize) {
    const chunk = newEntries.slice(i, i + chunkSize);
    const batch = writeBatch(firestore);
    for (const e of chunk) {
      batch.set(doc(firestore, 'cashEntries', e.id), cleanUndefined({ ...e, updatedAt: serverTimestamp() }));
      const eff = effectsOf(
        { kind: 'cashEntry', rec: e },
        { fyStartMonth, actorUid: actor.uid, nowIso }
      );
      await applyEffectsToBatch(batch, eff, actor.uid, 'Imported cash entry', true);
      importedCount++;
    }
    await batch.commit();
  }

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
  if (isTourModeWriteBlocked('Parties Import')) {
    return { importedCount: 0, skippedExistingCount: parties.length };
  }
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
  reason?: string,
  settings?: CompanySettings
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  const fyStartMonth = settings?.fyStartMonth ?? 4;
  const nowIso = new Date().toISOString();
  batch.set(
    doc(firestore, 'subcontracts', data.id),
    cleanUndefined({ ...data, deleted: false, updatedAt: serverTimestamp() }),
    { merge: true }
  );
  // Item 16: pure diffEffects moves opening balance cleanly on party change,
  // soft-deletes if opening becomes 0, and respects settings.fyStartMonth.
  const oldEff = effectsOf(
    { kind: 'subcontract', rec: oldData && !oldData.deleted ? oldData : null },
    { fyStartMonth, actorUid: actor.uid, nowIso }
  );
  const nextEff = effectsOf(
    { kind: 'subcontract', rec: data },
    { fyStartMonth, actorUid: actor.uid, nowIso }
  );
  const diff = diffEffects(nextEff, oldEff);
  await applyEffectsToBatch(batch, diff, actor.uid, reason || 'Subcontract updated');
  appendAudit(batch, actor, oldData ? 'update' : 'create', 'subcontracts', data.id, oldData, data, reason);
  await commitBatchSafe(batch, 'Save');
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
  const nowIso = new Date().toISOString();

  batch.set(
    doc(firestore, 'subcontractEntries', entry.id),
    cleanUndefined({ ...entry, deleted: false, updatedAt: serverTimestamp() })
  );

  // Item 11: pure diffEffects reverses old project/date summaryDaily even when date changes or amount is 0!
  const oldEff = effectsOf(
    { kind: 'subcontractEntry', rec: old && !old.deleted ? old : null },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso }
  );
  const nextEff = effectsOf(
    { kind: 'subcontractEntry', rec: entry },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso }
  );
  await applyEffectsToBatch(batch, diffEffects(nextEff, oldEff), actor.uid, 'Edited measurement');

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
        createdAt: nowIso,
        updatedAt: serverTimestamp(),
      })
    );
  }

  appendAudit(batch, actor, old ? 'update' : 'create', 'subcontractEntries', entry.id, old ?? null, entry);
  await commitBatchSafe(batch, 'Save');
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
  const oldEff = effectsOf(
    { kind: 'subcontractEntry', rec: entry },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso: new Date().toISOString() }
  );
  await applyEffectsToBatch(batch, diffEffects(emptyEffects(), oldEff), actor.uid, reason);
  appendAudit(batch, actor, 'delete', 'subcontractEntries', entry.id, entry, { ...entry, deleted: true }, reason);
  await commitBatchSafe(batch, 'Save');
}

export async function saveAttendanceBatch(
  actor: UserProfile,
  settings: CompanySettings,
  records: AttendanceRecord[],
  oldById: Map<string, AttendanceRecord>,
  dupSiteAlerts: string[]
): Promise<{ queued: boolean; chunks: number }> {
  const firestore = requireDb();
  for (const r of records) {
    if (actor.role !== 'owner' && isDateLocked(r.date, settings.lockedUntilDate)) {
      throw new Error(`Date ${r.date} is inside the locked period.`);
    }
  }
  const nowIso = new Date().toISOString();
  // Chunk at <= 15 records/batch to stay under Firestore's 20 get/exists/getAfter reads/batch limit
  // (2 auth/settings reads + <= 15 attendance source doc checks <= 17) AND well under 500 ops!
  const CHUNK_SIZE = 15;
  let anyQueued = false;
  let chunks = 0;

  if (records.length === 0) {
    return { queued: false, chunks: 0 };
  }

  for (let i = 0; i < records.length; i += CHUNK_SIZE) {
    const slice = records.slice(i, i + CHUNK_SIZE);
    const isLast = i + CHUNK_SIZE >= records.length;
    const batch = writeBatch(firestore);

    // Phase 4: Batch-fetch any missing `old` attendance docs in ONE parallel round-trip
    // per chunk instead of sequential one-at-a-time getDoc calls inside the loop!
    const missingIds = slice.filter((rec) => !oldById.has(rec.id)).map((rec) => rec.id);
    const fetchedOldMap = new Map<string, AttendanceRecord>();
    if (missingIds.length > 0) {
      try {
        const snaps = await Promise.all(
          missingIds.map((id) => getDoc(doc(firestore, 'attendance', id)))
        );
        for (const s of snaps) {
          if (s.exists()) fetchedOldMap.set(s.id, s.data() as AttendanceRecord);
        }
      } catch {
        // Offline miss — proceed with oldById only
      }
    }

    for (const rec of slice) {
      const old = oldById.get(rec.id) ?? fetchedOldMap.get(rec.id);

      batch.set(
        doc(firestore, 'attendance', rec.id),
        cleanUndefined({ ...rec, deleted: false, updatedAt: serverTimestamp() })
      );

      const oldEff = effectsOf(
        { kind: 'attendance', rec: old && !old.deleted ? old : null },
        { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso }
      );
      const nextEff = effectsOf(
        { kind: 'attendance', rec },
        { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso }
      );
      const diff = diffEffects(nextEff, oldEff);
      // Avoid creating a brand-new partyLedger doc with deleted: true (fails Firestore rule)
      if (!old) {
        for (const [k, spec] of diff.derived) {
          if (!spec.active) diff.derived.delete(k);
        }
      }
      await applyEffectsToBatch(batch, diff, actor.uid, 'Attendance zeroed', true);
    }

    if (isLast) {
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
    }

    const res = await commitBatchSafe(batch, `Attendance chunk ${chunks + 1}`);
    if (res.queued) anyQueued = true;
    chunks += 1;
  }

  return { queued: anyQueued, chunks };
}

export async function savePaymentRun(
  actor: UserProfile,
  settings: CompanySettings,
  run: PaymentRun,
  partyProjectMap?: Record<string, string | undefined>
): Promise<{ cashEntriesCreated: number; queued: boolean; chunks: number }> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(run.paymentDate, settings.lockedUntilDate)) {
    throw new Error(`Payment date ${run.paymentDate} is inside the locked period.`);
  }
  const nowIso = new Date().toISOString();
  const paidLines = run.status === 'completed' ? run.lines.filter((l) => l.paidPaise > 0) : [];
  const CHUNK_SIZE = 80; // max ~4 ops/line = ~320 ops/batch (safe under Firestore 500-op limit)

  if (paidLines.length === 0) {
    const batch = writeBatch(firestore);
    batch.set(
      doc(firestore, 'paymentRuns', run.id),
      cleanUndefined({ ...run, deleted: false, updatedAt: serverTimestamp() })
    );
    appendAudit(batch, actor, 'create', 'paymentRuns', run.id, null, {
      weekLabel: run.weekLabel,
      totalPaidPaise: run.totalPaidPaise,
      status: run.status,
    });
    const res = await commitBatchSafe(batch, 'Payment run');
    return { cashEntriesCreated: 0, queued: res.queued, chunks: 1 };
  }

  let cashEntriesCreated = 0;
  let anyQueued = false;
  let chunks = 0;

  // Multi-chunk safety: write run header as 'draft' first so partial failures stay clearly resumable
  if (paidLines.length > CHUNK_SIZE) {
    const initBatch = writeBatch(firestore);
    initBatch.set(
      doc(firestore, 'paymentRuns', run.id),
      cleanUndefined({ ...run, status: 'draft', deleted: false, updatedAt: serverTimestamp() })
    );
    const res = await commitBatchSafe(initBatch, 'Payment run header');
    if (res.queued) anyQueued = true;
    chunks += 1;
  }

  for (let i = 0; i < paidLines.length; i += CHUNK_SIZE) {
    const slice = paidLines.slice(i, i + CHUNK_SIZE);
    const isLast = i + CHUNK_SIZE >= paidLines.length;
    const batch = writeBatch(firestore);

    // Filter out lines already posted on a previous partial retry (idempotent!)
    const freshLines: typeof slice = [];
    for (const line of slice) {
      const plId = `pl_pr_${run.id}_${line.partyId}`;
      try {
        const existingPl = await getDoc(doc(firestore, 'partyLedger', plId));
        if (existingPl.exists() && existingPl.data()?.deleted !== true) {
          continue; // already posted — safe to skip on retry!
        }
      } catch {
        // Offline miss — proceed
      }
      freshLines.push(line);
    }

    const sliceRun: PaymentRun = { ...run, lines: freshLines, status: 'completed' };
    const eff = effectsOf(
      { kind: 'paymentRun', rec: sliceRun, partyProjectMap },
      { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso }
    );
    await applyEffectsToBatch(batch, eff, actor.uid, 'Payment run updated', true);
    for (const [, spec] of eff.derived) {
      if (spec.collection === 'cashEntries' && spec.active) cashEntriesCreated++;
    }

    if (isLast) {
      batch.set(
        doc(firestore, 'paymentRuns', run.id),
        cleanUndefined({ ...run, deleted: false, updatedAt: serverTimestamp() })
      );
      appendAudit(batch, actor, 'create', 'paymentRuns', run.id, null, {
        weekLabel: run.weekLabel,
        totalPaidPaise: run.totalPaidPaise,
        status: run.status,
      });
    }

    const res = await commitBatchSafe(batch, `Payment run chunk ${chunks + 1}`);
    if (res.queued) anyQueued = true;
    chunks += 1;
  }

  return { cashEntriesCreated, queued: anyQueued, chunks };
}

export async function commitAttendanceImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  records: AttendanceRecord[],
  opts?: { fyStartMonth?: number; legacyIdsByNewId?: Record<string, string> }
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  return commitImportWithEffects('attendance', actor, batchMeta, records, (rec) => ({
    kind: 'attendance',
    rec,
  }), opts);
}

export async function commitSubcontractImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  entries: SubcontractEntry[],
  opts?: { fyStartMonth?: number; legacyIdsByNewId?: Record<string, string> }
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  return commitImportWithEffects('subcontractEntries', actor, batchMeta, entries, (rec) => ({
    kind: 'subcontractEntry',
    rec,
  }), opts);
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
  // Item 15: never silently drop a cash/UPI payment!
  if ((entry.paymentType === 'cash' || entry.paymentType === 'upi') && !entry.paidFromHolderId) {
    throw new Error(
      `A ${entry.paymentType.toUpperCase()} diesel purchase requires selecting the Cash Holder who paid (or select Credit).`
    );
  }
  const nowIso = new Date().toISOString();
  const batch = writeBatch(firestore);

  batch.set(
    doc(firestore, 'fuelPurchases', entry.id),
    cleanUndefined({ ...entry, deleted: false, updatedAt: serverTimestamp() })
  );

  const eff = effectsOf(
    { kind: 'fuelPurchase', rec: entry },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso }
  );
  await applyEffectsToBatch(batch, eff, actor.uid, 'Fuel purchase saved', true);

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
  await commitBatchSafe(batch, 'Save');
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
  const oldEff = effectsOf(
    { kind: 'fuelPurchase', rec: entry },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso: new Date().toISOString() }
  );
  await applyEffectsToBatch(batch, diffEffects(emptyEffects(), oldEff), actor.uid, reason);
  appendAudit(batch, actor, 'delete', 'fuelPurchases', entry.id, entry, { ...entry, deleted: true }, reason);
  await commitBatchSafe(batch, 'Save');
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

  const eff = effectsOf(
    { kind: 'machineLog', rec: log },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso }
  );
  await applyEffectsToBatch(batch, eff, actor.uid, 'Machine log saved', true);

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
  await commitBatchSafe(batch, 'Save');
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
  const oldEff = effectsOf(
    { kind: 'machineLog', rec: log },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso: new Date().toISOString() }
  );
  await applyEffectsToBatch(batch, diffEffects(emptyEffects(), oldEff), actor.uid, reason);
  appendAudit(batch, actor, 'delete', 'machineLogs', log.id, log, { ...log, deleted: true }, reason);
  await commitBatchSafe(batch, 'Save');
}

export async function commitFuelImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  rows: FuelPurchase[],
  opts?: { fyStartMonth?: number; legacyIdsByNewId?: Record<string, string> }
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  return commitImportWithEffects('fuelPurchases', actor, batchMeta, rows, (rec) => ({
    kind: 'fuelPurchase',
    rec,
  }), opts);
}

export async function commitMachineLogsImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  rows: MachineLog[],
  opts?: { fyStartMonth?: number; legacyIdsByNewId?: Record<string, string> }
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  return commitImportWithEffects('machineLogs', actor, batchMeta, rows, (rec) => ({
    kind: 'machineLog',
    rec,
  }), opts);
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

  const eff = effectsOf(
    { kind: 'procurement', rec: proc },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso }
  );
  await applyEffectsToBatch(batch, eff, actor.uid, 'Procurement saved', true);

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
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
}

export async function createSiteTransfer(
  actor: UserProfile,
  transfer: SiteTransfer,
  settings?: CompanySettings
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  const fyStartMonth = settings?.fyStartMonth ?? 4;
  batch.set(doc(firestore, 'siteTransfers', transfer.id), cleanUndefined({ ...transfer, deleted: false, updatedAt: serverTimestamp() }));
  const eff = effectsOf(
    { kind: 'siteTransfer', rec: transfer },
    { fyStartMonth, actorUid: actor.uid, nowIso: new Date().toISOString() }
  );
  await applyEffectsToBatch(batch, eff, actor.uid, 'Transfer sent', true);
  appendAudit(batch, actor, 'create', 'siteTransfers', transfer.id, null, transfer);
  await commitBatchSafe(batch, 'Save');
}

export async function confirmSiteTransfer(
  actor: UserProfile,
  transfer: SiteTransfer,
  status: 'confirmed' | 'disputed',
  confirmedDate: string,
  settings?: CompanySettings
): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  const fyStartMonth = settings?.fyStartMonth ?? 4;
  const nowIso = new Date().toISOString();
  const nextTransfer: SiteTransfer = {
    ...transfer,
    status,
    confirmedDate,
    confirmedBy: actor.uid,
  };
  batch.set(
    doc(firestore, 'siteTransfers', transfer.id),
    { status, confirmedDate, confirmedBy: actor.uid, updatedAt: serverTimestamp() },
    { merge: true }
  );
  // Item 13: disputed transfers emit sm_trret_${id} returning stock to sender!
  const oldEff = effectsOf(
    { kind: 'siteTransfer', rec: transfer },
    { fyStartMonth, actorUid: actor.uid, nowIso }
  );
  const nextEff = effectsOf(
    { kind: 'siteTransfer', rec: nextTransfer },
    { fyStartMonth, actorUid: actor.uid, nowIso }
  );
  await applyEffectsToBatch(batch, diffEffects(nextEff, oldEff), actor.uid, `Transfer ${status}`);
  appendAudit(batch, actor, 'update', 'siteTransfers', transfer.id, transfer, nextTransfer);
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
}

async function commitImportWithEffects<T extends { id: string }>(
  collectionName: string,
  actor: UserProfile,
  batchMeta: ImportBatch,
  rows: T[],
  toPosting: (rec: T) => Parameters<typeof effectsOf>[0],
  opts?: { fyStartMonth?: number; legacyIdsByNewId?: Record<string, string> }
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  if (isTourModeWriteBlocked(`Import ${collectionName}`)) {
    return { importedCount: 0, skippedExistingCount: rows.length };
  }
  const firestore = requireDb();
  const fyStartMonth = opts?.fyStartMonth ?? 4;
  const nowIso = new Date().toISOString();

  const existingIds = new Set<string>();
  const existingSnap = await getDocs(
    query(collection(firestore, collectionName), where('importMeta.fileName', '==', batchMeta.fileName))
  );
  existingSnap.forEach((d) => existingIds.add(d.id));

  const toWrite: T[] = [];
  let skippedExistingCount = 0;
  for (const r of rows) {
    const legacyId = opts?.legacyIdsByNewId?.[r.id];
    if (existingIds.has(r.id) || (legacyId && existingIds.has(legacyId))) {
      skippedExistingCount++;
      continue;
    }
    // Also check direct doc ID so renamed files cannot duplicate already-imported rows (Item 9!)
    const snap = await getDoc(doc(firestore, collectionName, r.id));
    if (snap.exists()) {
      skippedExistingCount++;
      continue;
    }
    if (legacyId) {
      const legacySnap = await getDoc(doc(firestore, collectionName, legacyId));
      if (legacySnap.exists()) {
        skippedExistingCount++;
        continue;
      }
    }
    toWrite.push(r);
  }

  let importedCount = 0;
  // Safe chunk size: max ~6 writes per row = ~270 ops, well under Firestore 500-op hard limit
  const chunkSize = 45;
  for (let i = 0; i < toWrite.length; i += chunkSize) {
    const batch = writeBatch(firestore);
    for (const r of toWrite.slice(i, i + chunkSize)) {
      batch.set(doc(firestore, collectionName, r.id), cleanUndefined({ ...r, updatedAt: serverTimestamp() }));
      const eff = effectsOf(toPosting(r), { fyStartMonth, actorUid: actor.uid, nowIso });
      await applyEffectsToBatch(batch, eff, actor.uid, 'Imported row', true);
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

export async function commitProcurementImport(
  actor: UserProfile,
  batchMeta: ImportBatch,
  rows: Procurement[],
  opts?: { fyStartMonth?: number; legacyIdsByNewId?: Record<string, string> }
): Promise<{ importedCount: number; skippedExistingCount: number }> {
  return commitImportWithEffects('procurements', actor, batchMeta, rows, (rec) => ({
    kind: 'procurement',
    rec,
  }), opts);
}

// ---------------------------------------------------------------------------
// Phase 5: Optional BOQ, DPR, Rent & RA Billing
// ---------------------------------------------------------------------------

export async function saveBoqItem(actor: UserProfile, item: BoqItem, oldItem: BoqItem | null): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'boqItems', item.id), cleanUndefined({ ...item, deleted: false, updatedAt: serverTimestamp() }), { merge: true });
  appendAudit(batch, actor, oldItem ? 'update' : 'create', 'boqItems', item.id, oldItem, item);
  await commitBatchSafe(batch, 'Save');
}

export async function saveDprEntry(actor: UserProfile, settings: CompanySettings, entry: DprEntry): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(entry.date, settings.lockedUntilDate)) {
    throw new Error(`Date ${entry.date} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'dprEntries', entry.id), cleanUndefined({ ...entry, deleted: false, updatedAt: serverTimestamp() }));
  appendAudit(batch, actor, 'create', 'dprEntries', entry.id, null, entry);
  await commitBatchSafe(batch, 'Save');
}

export async function saveRentContract(actor: UserProfile, contract: RentContract): Promise<void> {
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'rentContracts', contract.id), cleanUndefined({ ...contract, deleted: false, updatedAt: serverTimestamp() }));
  appendAudit(batch, actor, 'create', 'rentContracts', contract.id, null, contract);
  await commitBatchSafe(batch, 'Save');
}

export async function saveRentDue(actor: UserProfile, settings: CompanySettings, due: RentDue, label: string): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(due.dueDate, settings.lockedUntilDate)) {
    throw new Error(`Date ${due.dueDate} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'rentDues', due.id), cleanUndefined({ ...due, deleted: false, updatedAt: serverTimestamp() }));
  const eff = effectsOf(
    { kind: 'rentDue', rec: due, label },
    { fyStartMonth: settings.fyStartMonth, actorUid: actor.uid, nowIso: new Date().toISOString() }
  );
  await applyEffectsToBatch(batch, eff, actor.uid, 'Rent due saved', true);
  appendAudit(batch, actor, 'create', 'rentDues', due.id, null, due);
  await commitBatchSafe(batch, 'Save');
}

export async function saveRaBill(actor: UserProfile, settings: CompanySettings, bill: RaBill, oldBill: RaBill | null): Promise<void> {
  const firestore = requireDb();
  if (actor.role !== 'owner' && isDateLocked(bill.billDate, settings.lockedUntilDate)) {
    throw new Error(`Date ${bill.billDate} is inside the locked period.`);
  }
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'raBills', bill.id), cleanUndefined({ ...bill, deleted: false, updatedAt: serverTimestamp() }), { merge: true });
  appendAudit(batch, actor, oldBill ? 'update' : 'create', 'raBills', bill.id, oldBill, bill);
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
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
  await commitBatchSafe(batch, 'Save');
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
  reason = 'Restored from Trash / Undo',
  settings?: CompanySettings
): Promise<void> {
  const firestore = requireDb();
  const ref = doc(firestore, colKey, docId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Record no longer exists.');
  const data = snap.data() as Record<string, unknown>;
  if (data.deleted !== true) return; // already active

  // Phase 3: restore MUST enforce period lock for non-owners (fetching settings/company if omitted)
  let effectiveSettings = settings;
  if (actor.role !== 'owner' && !effectiveSettings) {
    try {
      const cfgSnap = await getDoc(doc(firestore, 'settings', 'company'));
      if (cfgSnap.exists()) {
        effectiveSettings = { ...DEFAULT_COMPANY_SETTINGS, ...(cfgSnap.data() as Partial<CompanySettings>) };
      }
    } catch {
      // Offline miss — fallback to defaults
    }
  }
  const recDate = typeof data.date === 'string' ? data.date : '';
  if (
    actor.role !== 'owner' &&
    effectiveSettings &&
    recDate &&
    isDateLocked(recDate, effectiveSettings.lockedUntilDate)
  ) {
    throw new Error(
      `Cannot restore record dated ${recDate} (period locked up to ${effectiveSettings.lockedUntilDate}).`
    );
  }

  const batch = writeBatch(firestore);
  batch.set(ref, { deleted: false, deletedReason: '', updatedAt: serverTimestamp() }, { merge: true });

  const restored = { ...data, id: docId, deleted: false };
  const fyStartMonth = effectiveSettings?.fyStartMonth ?? 4;
  const nowIso = new Date().toISOString();
  const legacyHandoverPairId =
    colKey === 'cashEntries'
      ? await resolveExistingHandoverPairId(restored as unknown as CashEntry)
      : undefined;

  const postingInput =
    colKey === 'cashEntries'
      ? ({ kind: 'cashEntry', rec: restored as unknown as CashEntry } as const)
      : colKey === 'partyLedger'
        ? ({ kind: 'partyLedger', rec: restored as unknown as PartyLedgerEntry } as const)
        : colKey === 'subcontractEntries'
          ? ({ kind: 'subcontractEntry', rec: restored as unknown as SubcontractEntry } as const)
          : colKey === 'machineLogs'
            ? ({ kind: 'machineLog', rec: restored as unknown as MachineLog } as const)
            : colKey === 'fuelPurchases'
              ? ({ kind: 'fuelPurchase', rec: restored as unknown as FuelPurchase } as const)
              : ({ kind: 'procurement', rec: restored as unknown as Procurement } as const);

  const eff = effectsOf(postingInput, {
    fyStartMonth,
    actorUid: actor.uid,
    nowIso,
    legacyHandoverPairId,
  });
  await applyEffectsToBatch(batch, eff, actor.uid, '');

  appendAudit(batch, actor, 'restore', colKey, docId, { deleted: true }, { deleted: false }, reason);
  await commitBatchSafe(batch, `Restore ${colKey}/${docId}`);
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

  await commitBatchSafe(batch, 'Save');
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

  await commitBatchSafe(batch, 'Save');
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
  if (isTourModeWriteBlocked('Delete All Project Data')) {
    return { deletedCount: 0, breakdown: {} };
  }
  if (actor.role !== 'owner') {
    throw new Error('Only the Owner can permanently delete project data.');
  }
  const firestore = requireDb();
  let deletedCount = 0;
  const breakdown: Record<string, number> = {};
  const affectedParties = new Set<string>();
  const affectedHolders = new Set<string>();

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
      // Track parties/holders impacted so Item 8 recomputes their exact remaining balances
      if (colName === 'cashEntries') {
        snap.docs.forEach((d) => {
          const data = d.data();
          if (typeof data.holderId === 'string' && data.holderId) affectedHolders.add(data.holderId);
          if (typeof data.partyId === 'string' && data.partyId) affectedParties.add(data.partyId);
        });
      } else if (colName === 'partyLedger') {
        snap.docs.forEach((d) => {
          const data = d.data();
          if (typeof data.partyId === 'string' && data.partyId) affectedParties.add(data.partyId);
        });
      }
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

  // Item 8: Recompute summaryBalances for every affected party & cash holder from remaining records!
  if (affectedParties.size > 0 || affectedHolders.size > 0) {
    onProgress?.('Recomputing party & holder balances...');
    const balBatch = writeBatch(firestore);
    for (const partyId of affectedParties) {
      const [pSnap, plSnap] = await Promise.all([
        getDoc(doc(firestore, 'parties', partyId)),
        getDocs(query(collection(firestore, 'partyLedger'), where('partyId', '==', partyId))),
      ]);
      const pData = pSnap.exists() ? (pSnap.data() as Party) : null;
      const activePl = plSnap.docs
        .map((d) => d.data() as PartyLedgerEntry)
        .filter((l) => !l.deleted);
      const hasOpenDoc = activePl.some((l) => l.sourceType === 'opening');
      let bal = !hasOpenDoc && pData && !pData.deleted ? pData.openingBalancePaise || 0 : 0;
      for (const l of activePl) {
        bal += l.direction === 'earned_or_billed' ? l.amountPaise : -l.amountPaise;
      }
      balBatch.set(
        doc(firestore, 'summaryBalances', `party_${partyId}`),
        {
          id: `party_${partyId}`,
          entityType: 'party',
          entityId: partyId,
          balancePaise: bal,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
    for (const holderId of affectedHolders) {
      const [hSnap, ceSnap] = await Promise.all([
        getDoc(doc(firestore, 'cashHolders', holderId)),
        getDocs(query(collection(firestore, 'cashEntries'), where('holderId', '==', holderId))),
      ]);
      const hData = hSnap.exists() ? (hSnap.data() as CashHolder) : null;
      let bal = hData && !hData.deleted ? hData.openingPaise || 0 : 0;
      for (const d of ceSnap.docs) {
        const ce = d.data() as CashEntry;
        if (ce.deleted) continue;
        bal += isCashInflow(ce.entryType) ? ce.amountPaise : -ce.amountPaise;
      }
      balBatch.set(
        doc(firestore, 'summaryBalances', `holder_${holderId}`),
        {
          id: `holder_${holderId}`,
          entityType: 'holder',
          entityId: holderId,
          balancePaise: bal,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
    await balBatch.commit();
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
    {
      purged: true,
      deletedCount: deletedCount + 1,
      breakdown,
      recomputedParties: affectedParties.size,
      recomputedHolders: affectedHolders.size,
    },
    `Owner permanently purged all data for project ${project.name} (${project.code})`
  );
  await finalBatch.commit();
  deletedCount += 1;
  breakdown.projects = 1;

  return { deletedCount, breakdown };
}

export type { Project, Party, Material, Asset, CashHolder, AliasEntry, SummaryDaily, SummaryBalance };
