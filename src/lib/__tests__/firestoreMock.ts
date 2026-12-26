/**
 * In-memory Firestore write-batch simulator for deterministic accounting invariant tests.
 *
 * Implements the subset of `firebase/firestore` used by `src/lib/firestoreService.ts`:
 * - doc, collection, query, where (==, !=, in, dot-paths), orderBy, limit
 * - getDoc, getDocs, setDoc, writeBatch (set w/ or w/o merge, delete, atomic commit)
 * - increment(), serverTimestamp()
 * - Strict checks matching real Firestore: rejects `undefined` field values and >500 ops/batch.
 *
 * NOTE: This does NOT evaluate `firestore.rules`. Rule enforcement requires the real
 * Firestore Emulator (`npm run test:rules`, Java 11+/21).
 */

export type DocData = Record<string, unknown>;

const SERVER_TS_SENTINEL = { __firestoreSentinel: 'serverTimestamp' } as const;
const INCREMENT_SENTINEL = '__firestoreIncrement' as const;

interface IncrementValue {
  [INCREMENT_SENTINEL]: number;
}

function isIncrement(v: unknown): v is IncrementValue {
  return typeof v === 'object' && v !== null && INCREMENT_SENTINEL in v;
}

function isServerTs(v: unknown): boolean {
  return (
    typeof v === 'object' &&
    v !== null &&
    (v as { __firestoreSentinel?: string }).__firestoreSentinel === 'serverTimestamp'
  );
}

function deepClone<T>(val: T): T {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (isIncrement(val) || isServerTs(val)) return val;
  if (val instanceof Date) return new Date(val.getTime()) as unknown as T;
  if (Array.isArray(val)) return val.map(deepClone) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    out[k] = deepClone(v);
  }
  return out as T;
}

function assertNoUndefined(val: unknown, path = 'root'): void {
  if (val === undefined) {
    throw new Error(`Firestore mock: unsupported field value undefined at ${path}`);
  }
  if (val === null || typeof val !== 'object') return;
  if (isIncrement(val) || isServerTs(val) || val instanceof Date) return;
  if (Array.isArray(val)) {
    val.forEach((item, idx) => assertNoUndefined(item, `${path}[${idx}]`));
    return;
  }
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    assertNoUndefined(v, `${path}.${k}`);
  }
}

function getNested(obj: DocData, fieldPath: string): unknown {
  const parts = fieldPath.split('.');
  let cur: unknown = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

function resolveFieldValues(
  incoming: DocData,
  existing: DocData | undefined,
  merge: boolean,
  nowIso: string
): DocData {
  const applyValue = (v: unknown, prev: unknown): unknown => {
    if (isServerTs(v)) return nowIso;
    if (isIncrement(v)) {
      const base = typeof prev === 'number' ? prev : 0;
      return base + v[INCREMENT_SENTINEL];
    }
    if (v === null || typeof v !== 'object' || v instanceof Date) return deepClone(v);
    if (Array.isArray(v)) {
      return v.map((item) => applyValue(item, undefined));
    }
    const baseObj =
      merge && typeof prev === 'object' && prev !== null && !Array.isArray(prev)
        ? { ...(prev as DocData) }
        : {};
    for (const [k, val] of Object.entries(v as DocData)) {
      baseObj[k] = applyValue(val, baseObj[k]);
    }
    return baseObj;
  };

  if (!merge || !existing) {
    const out: DocData = {};
    for (const [k, v] of Object.entries(incoming)) {
      out[k] = applyValue(v, existing?.[k]);
    }
    return out;
  }

  const out: DocData = deepClone(existing);
  for (const [k, v] of Object.entries(incoming)) {
    out[k] = applyValue(v, out[k]);
  }
  return out;
}

export interface MockDocRef {
  __kind: 'docRef';
  path: string;
  collectionName: string;
  id: string;
}

export interface MockCollectionRef {
  __kind: 'collectionRef';
  name: string;
}

interface MockWhere {
  __kind: 'where';
  field: string;
  op: '==' | '!=' | 'in' | '<' | '<=' | '>' | '>=';
  value: unknown;
}

interface MockOrderBy {
  __kind: 'orderBy';
  field: string;
  dir: 'asc' | 'desc';
}

interface MockLimit {
  __kind: 'limit';
  count: number;
}

type MockConstraint = MockWhere | MockOrderBy | MockLimit;

export interface MockQuery {
  __kind: 'query';
  col: MockCollectionRef;
  constraints: MockConstraint[];
}

export class InMemoryFirestore {
  private cols = new Map<string, Map<string, DocData>>();
  private tick = 0;

  reset(): void {
    this.cols.clear();
    this.tick = 0;
  }

  private nextIso(): string {
    this.tick += 1;
    const base = Date.UTC(2026, 0, 1, 0, 0, 0) + this.tick * 1000;
    return new Date(base).toISOString();
  }

  private getCol(name: string): Map<string, DocData> {
    let m = this.cols.get(name);
    if (!m) {
      m = new Map();
      this.cols.set(name, m);
    }
    return m;
  }

  seed(collectionName: string, id: string, data: DocData): void {
    assertNoUndefined(data, `${collectionName}/${id}`);
    this.getCol(collectionName).set(id, deepClone(data));
  }

  read(collectionName: string, id: string): DocData | undefined {
    const d = this.cols.get(collectionName)?.get(id);
    return d ? deepClone(d) : undefined;
  }

  readAll(collectionName: string): Array<DocData & { _id: string }> {
    const m = this.cols.get(collectionName);
    if (!m) return [];
    return Array.from(m.entries()).map(([_id, data]) => ({ _id, ...deepClone(data) }));
  }

  applySet(collectionName: string, id: string, data: DocData, merge = false): void {
    assertNoUndefined(data, `${collectionName}/${id}`);
    const col = this.getCol(collectionName);
    const existing = col.get(id);
    const resolved = resolveFieldValues(data, existing, merge, this.nextIso());
    col.set(id, resolved);
  }

  applyDelete(collectionName: string, id: string): void {
    this.cols.get(collectionName)?.delete(id);
  }

  runQuery(q: MockQuery): Array<{ id: string; ref: MockDocRef; data: () => DocData }> {
    const col = this.cols.get(q.col.name);
    let entries: Array<[string, DocData]> = col ? Array.from(col.entries()) : [];

    for (const c of q.constraints) {
      if (c.__kind === 'where') {
        entries = entries.filter(([, d]) => {
          const v = getNested(d, c.field);
          switch (c.op) {
            case '==':
              return v === c.value;
            case '!=':
              return v !== c.value;
            case 'in':
              return Array.isArray(c.value) && c.value.includes(v);
            case '<':
              return typeof v === 'string' && typeof c.value === 'string'
                ? v < c.value
                : Number(v) < Number(c.value);
            case '<=':
              return typeof v === 'string' && typeof c.value === 'string'
                ? v <= c.value
                : Number(v) <= Number(c.value);
            case '>':
              return typeof v === 'string' && typeof c.value === 'string'
                ? v > c.value
                : Number(v) > Number(c.value);
            case '>=':
              return typeof v === 'string' && typeof c.value === 'string'
                ? v >= c.value
                : Number(v) >= Number(c.value);
            default:
              return false;
          }
        });
      }
    }

    const order = q.constraints.find((c): c is MockOrderBy => c.__kind === 'orderBy');
    if (order) {
      entries.sort(([, a], [, b]) => {
        const av = String(getNested(a, order.field) ?? '');
        const bv = String(getNested(b, order.field) ?? '');
        return order.dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }

    const lim = q.constraints.find((c): c is MockLimit => c.__kind === 'limit');
    if (lim) {
      entries = entries.slice(0, lim.count);
    }

    return entries.map(([id, data]) => ({
      id,
      ref: { __kind: 'docRef', path: `${q.col.name}/${id}`, collectionName: q.col.name, id },
      data: () => deepClone(data),
    }));
  }
}

export const mockStore = new InMemoryFirestore();

export function createFirestoreModuleMock() {
  return {
    collection: (_db: unknown, name: string): MockCollectionRef => ({
      __kind: 'collectionRef',
      name,
    }),
    doc: (_db: unknown, collectionName: string, id: string): MockDocRef => ({
      __kind: 'docRef',
      path: `${collectionName}/${id}`,
      collectionName,
      id,
    }),
    query: (col: MockCollectionRef, ...constraints: MockConstraint[]): MockQuery => ({
      __kind: 'query',
      col,
      constraints,
    }),
    where: (field: string, op: MockWhere['op'], value: unknown): MockWhere => ({
      __kind: 'where',
      field,
      op,
      value,
    }),
    orderBy: (field: string, dir: 'asc' | 'desc' = 'asc'): MockOrderBy => ({
      __kind: 'orderBy',
      field,
      dir,
    }),
    limit: (count: number): MockLimit => ({
      __kind: 'limit',
      count,
    }),
    increment: (n: number): IncrementValue => ({ [INCREMENT_SENTINEL]: n }),
    serverTimestamp: () => SERVER_TS_SENTINEL,
    getDoc: async (ref: MockDocRef) => {
      const data = mockStore.read(ref.collectionName, ref.id);
      return {
        id: ref.id,
        ref,
        exists: () => data !== undefined,
        data: () => (data !== undefined ? deepClone(data) : undefined),
      };
    },
    getDocs: async (target: MockCollectionRef | MockQuery) => {
      const q: MockQuery =
        target.__kind === 'collectionRef'
          ? { __kind: 'query', col: target, constraints: [] }
          : target;
      const docs = mockStore.runQuery(q);
      return {
        empty: docs.length === 0,
        size: docs.length,
        docs,
        forEach: (cb: (d: (typeof docs)[number]) => void) => docs.forEach(cb),
      };
    },
    setDoc: async (ref: MockDocRef, data: DocData, opts?: { merge?: boolean }) => {
      mockStore.applySet(ref.collectionName, ref.id, data, opts?.merge === true);
    },
    writeBatch: (_db: unknown) => {
      const ops: Array<
        | { kind: 'set'; ref: MockDocRef; data: DocData; merge: boolean }
        | { kind: 'delete'; ref: MockDocRef }
      > = [];
      return {
        set(ref: MockDocRef, data: DocData, opts?: { merge?: boolean }) {
          assertNoUndefined(data, ref.path);
          ops.push({ kind: 'set', ref, data: deepClone(data), merge: opts?.merge === true });
        },
        delete(ref: MockDocRef) {
          ops.push({ kind: 'delete', ref });
        },
        async commit() {
          if (ops.length > 500) {
            throw new Error(`Firestore batch limit exceeded: ${ops.length} ops (max 500)`);
          }
          // Apply sequentially against mockStore (atomic for unit tests)
          for (const op of ops) {
            if (op.kind === 'set') {
              mockStore.applySet(op.ref.collectionName, op.ref.id, op.data, op.merge);
            } else {
              mockStore.applyDelete(op.ref.collectionName, op.ref.id);
            }
          }
        },
      };
    },
    onSnapshot: () => () => {},
  };
}
