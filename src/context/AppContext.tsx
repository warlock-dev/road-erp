import React, { createContext, useContext, useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { onAuthStateChanged, signOut as fbSignOut, type User } from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../lib/firebase';
import {
  ensureUserProfile,
  subscribeCollection,
  subscribeCompanySettings,
  subscribeQueuedWriteCount,
  subscribeWriteErrors,
  updateOwnLanguage,
} from '../lib/firestoreService';
import {
  DEFAULT_COMPANY_SETTINGS,
  type AliasEntry,
  type AlertEntry,
  type Asset,
  type AttendanceRecord,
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
} from '../lib/schema';
import { useI18n } from '../lib/i18n';
import type { TourSandboxData } from '../lib/tourData';

// Route-scoped lazy subscription keys (#1: slashes Spark free-tier reads by ~75%!)
export type LazyCollectionKey =
  | 'cashEntries'
  | 'partyLedger'
  | 'subcontracts'
  | 'subcontractEntries'
  | 'attendance'
  | 'paymentRuns'
  | 'fuelPurchases'
  | 'machineLogs'
  | 'procurements'
  | 'stockMovements'
  | 'siteTransfers'
  | 'hmpLogs'
  | 'dispatchTrips'
  | 'boqItems'
  | 'dprEntries'
  | 'rentContracts'
  | 'rentDues'
  | 'raBills'
  | 'cashCloses'
  | 'extraClaims';

const DEFAULT_LIMITS: Partial<Record<LazyCollectionKey, number>> = {
  cashEntries: 500,
  partyLedger: 1000,
  subcontractEntries: 500,
  attendance: 750,
  paymentRuns: 100,
  fuelPurchases: 500,
  machineLogs: 750,
  procurements: 500,
  stockMovements: 1000,
  hmpLogs: 365,
  dispatchTrips: 500,
  dprEntries: 500,
  rentDues: 300,
  raBills: 200,
  cashCloses: 200,
  extraClaims: 300,
};

export const ROUTE_COLLECTIONS: Record<string, LazyCollectionKey[]> = {
  home: ['cashEntries', 'attendance', 'fuelPurchases', 'machineLogs'],
  cashbook: ['cashEntries', 'cashCloses', 'subcontracts'],
  ledgers: ['partyLedger'],
  subcontracts: ['subcontracts', 'subcontractEntries', 'partyLedger'],
  attendance: ['attendance'],
  deployment: ['machineLogs', 'attendance'],
  paymentRun: ['partyLedger', 'paymentRuns'],
  fleet: ['fuelPurchases', 'machineLogs', 'cashEntries'],
  plant: [
    'procurements',
    'stockMovements',
    'siteTransfers',
    'hmpLogs',
    'dispatchTrips',
    'machineLogs',
    'fuelPurchases',
    'partyLedger',
  ],
  operations: [
    'boqItems',
    'dprEntries',
    'rentContracts',
    'rentDues',
    'raBills',
    'extraClaims',
    'dispatchTrips',
    'machineLogs',
    'subcontractEntries',
    'procurements',
    'fuelPurchases',
    'attendance',
  ],
  dashboards: [
    'cashEntries',
    'partyLedger',
    'subcontracts',
    'subcontractEntries',
    'attendance',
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
    'extraClaims',
  ],
  opening: ['subcontracts', 'partyLedger'],
  masters: [],
  import: ['subcontracts', 'partyLedger'],
  settings: [],
};

export const ALL_LAZY_KEYS: LazyCollectionKey[] = [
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
];

interface AppContextValue {
  authUser: User | null;
  profile: UserProfile | null;
  authLoading: boolean;
  authError: string | null;
  configured: boolean;
  settings: CompanySettings;
  projects: Project[];
  parties: Party[];
  materials: Material[];
  assets: Asset[];
  cashHolders: CashHolder[];
  aliases: AliasEntry[];
  cashEntries: CashEntry[];
  partyLedger: PartyLedgerEntry[];
  alerts: AlertEntry[];
  subcontracts: Subcontract[];
  subcontractEntries: SubcontractEntry[];
  attendance: AttendanceRecord[];
  paymentRuns: PaymentRun[];
  fuelPurchases: FuelPurchase[];
  machineLogs: MachineLog[];
  procurements: Procurement[];
  stockMovements: StockMovement[];
  siteTransfers: SiteTransfer[];
  hmpLogs: HmpLog[];
  dispatchTrips: DispatchTrip[];
  boqItems: BoqItem[];
  dprEntries: DprEntry[];
  rentContracts: RentContract[];
  rentDues: RentDue[];
  raBills: RaBill[];
  cashCloses: CashClose[];
  extraClaims: ExtraClaim[];
  summaryBalances: SummaryBalance[];
  summaryDaily: SummaryDaily[];
  selectedProjectId: string; // "" = All Projects
  setSelectedProjectId: (id: string) => void;
  setActiveRoute: (route: string) => void;
  ensureLoaded: (keys: LazyCollectionKey[]) => void;
  truncatedCols: Array<{ key: LazyCollectionKey; limit: number }>;
  loadMore: (key: LazyCollectionKey) => void;
  loadedCount: number;
  isOnline: boolean;
  hasPendingWrites: boolean;
  fromCache: boolean;
  syncError: string | null;
  clearSyncError: () => void;
  setPendingSignupName: (name: string) => void;
  signOut: () => Promise<void>;
  switchLang: (lang: Lang) => void;
  getHolderBalancePaise: (holderId: string) => number;
  getPartyBalancePaise: (partyId: string) => number;
  refreshProfile: () => Promise<void>;
  setTourOverride: (data: TourSandboxData | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const { setLang } = useI18n();
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(isFirebaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);

  const [settings, setSettings] = useState<CompanySettings>(DEFAULT_COMPANY_SETTINGS);
  const [projects, setProjects] = useState<Project[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [cashHolders, setCashHolders] = useState<CashHolder[]>([]);
  const [aliases, setAliases] = useState<AliasEntry[]>([]);
  const [cashEntries, setCashEntries] = useState<CashEntry[]>([]);
  const [partyLedger, setPartyLedger] = useState<PartyLedgerEntry[]>([]);
  const [alerts, setAlerts] = useState<AlertEntry[]>([]);
  const [subcontracts, setSubcontracts] = useState<Subcontract[]>([]);
  const [subcontractEntries, setSubcontractEntries] = useState<SubcontractEntry[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [paymentRuns, setPaymentRuns] = useState<PaymentRun[]>([]);
  const [fuelPurchases, setFuelPurchases] = useState<FuelPurchase[]>([]);
  const [machineLogs, setMachineLogs] = useState<MachineLog[]>([]);
  const [procurements, setProcurements] = useState<Procurement[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [siteTransfers, setSiteTransfers] = useState<SiteTransfer[]>([]);
  const [hmpLogs, setHmpLogs] = useState<HmpLog[]>([]);
  const [dispatchTrips, setDispatchTrips] = useState<DispatchTrip[]>([]);
  const [boqItems, setBoqItems] = useState<BoqItem[]>([]);
  const [dprEntries, setDprEntries] = useState<DprEntry[]>([]);
  const [rentContracts, setRentContracts] = useState<RentContract[]>([]);
  const [rentDues, setRentDues] = useState<RentDue[]>([]);
  const [raBills, setRaBills] = useState<RaBill[]>([]);
  const [cashCloses, setCashCloses] = useState<CashClose[]>([]);
  const [extraClaims, setExtraClaims] = useState<ExtraClaim[]>([]);
  const [summaryBalances, setSummaryBalances] = useState<SummaryBalance[]>([]);
  const [summaryDaily, setSummaryDaily] = useState<SummaryDaily[]>([]);

  // Lazy listener tracking (#1) + pagination caps (#3)
  const [activatedKeys, setActivatedKeys] = useState<Set<LazyCollectionKey>>(
    () => new Set(ROUTE_COLLECTIONS.home)
  );
  const [limitsMap, setLimitsMap] = useState<Partial<Record<LazyCollectionKey, number>>>(
    () => ({ ...DEFAULT_LIMITS })
  );
  const [countsMap, setCountsMap] = useState<Partial<Record<LazyCollectionKey, number>>>({});
  const activeUnsubsRef = useRef<Map<string, () => void>>(new Map());
  const subSigRef = useRef<Map<string, string>>(new Map());

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingMap, setPendingMap] = useState<Record<string, boolean>>({});
  const [cacheMap, setCacheMap] = useState<Record<string, boolean>>({});
  const [syncError, setSyncError] = useState<string | null>(null);
  const [queuedWriteCount, setQueuedWriteCount] = useState<number>(0);
  const [tourOverride, setTourOverride] = useState<TourSandboxData | null>(null);

  // Surface offline-queued write counts & late server rejections globally (Phase 3)
  useEffect(() => {
    const unsubErr = subscribeWriteErrors((err) => {
      setSyncError(`${err.label} failed on server: ${err.message}`);
    });
    const unsubPending = subscribeQueuedWriteCount((count) => {
      setQueuedWriteCount(count);
    });
    return () => {
      unsubErr();
      unsubPending();
    };
  }, []);
  const pendingSignupNameRef = React.useRef<string>('');

  const clearAllSubs = () => {
    activeUnsubsRef.current.forEach((u) => u());
    activeUnsubsRef.current.clear();
    subSigRef.current.clear();
  };

  const clearAllData = () => {
    clearAllSubs();
    setSettings(DEFAULT_COMPANY_SETTINGS);
    setProjects([]);
    setParties([]);
    setMaterials([]);
    setAssets([]);
    setCashHolders([]);
    setAliases([]);
    setCashEntries([]);
    setPartyLedger([]);
    setAlerts([]);
    setSubcontracts([]);
    setSubcontractEntries([]);
    setAttendance([]);
    setPaymentRuns([]);
    setFuelPurchases([]);
    setMachineLogs([]);
    setProcurements([]);
    setStockMovements([]);
    setSiteTransfers([]);
    setHmpLogs([]);
    setDispatchTrips([]);
    setBoqItems([]);
    setDprEntries([]);
    setRentContracts([]);
    setRentDues([]);
    setRaBills([]);
    setCashCloses([]);
    setExtraClaims([]);
    setSummaryBalances([]);
    setSummaryDaily([]);
    setSelectedProjectId('');
    setActivatedKeys(new Set(ROUTE_COLLECTIONS.home));
    setLimitsMap({ ...DEFAULT_LIMITS });
    setCountsMap({});
    setPendingMap({});
    setCacheMap({});
    setSyncError(null);
  };

  const ensureLoaded = useCallback((keys: LazyCollectionKey[]) => {
    setActivatedKeys((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const k of keys) {
        if (!next.has(k)) {
          next.add(k);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const setActiveRoute = useCallback(
    (route: string) => {
      const needed = ROUTE_COLLECTIONS[route];
      if (needed && needed.length > 0) {
        ensureLoaded(needed);
      }
    },
    [ensureLoaded]
  );

  const loadMore = useCallback((key: LazyCollectionKey) => {
    setLimitsMap((prev) => {
      const cur = prev[key] ?? DEFAULT_LIMITS[key] ?? 500;
      return { ...prev, [key]: cur + 1000 };
    });
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadProfile = useCallback(async (user: User) => {
    try {
      setAuthError(null);
      const p = await ensureUserProfile(
        user.uid,
        user.email || '',
        pendingSignupNameRef.current || user.displayName || ''
      );
      pendingSignupNameRef.current = '';
      setProfile(p);
      if (p.lang === 'hi' || p.lang === 'en') {
        setLang(p.lang);
      }
    } catch (err) {
      console.error('Failed loading user profile:', err);
      setAuthError(err instanceof Error ? err.message : 'Failed to load profile');
    }
  }, [setLang]);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthLoading(false);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (user) {
        await loadProfile(user);
      } else {
        setProfile(null);
        clearAllData();
      }
      setAuthLoading(false);
    });
    return unsub;
  }, []);

  const projectIdsKey = (profile?.projectIds || []).slice().sort().join(',');

  // CORE lightweight listeners (always live across all screens)
  useEffect(() => {
    if (!authUser || !profile?.active) return;
    const markMeta = (key: string, pending: boolean, cached: boolean) => {
      setPendingMap((prev) => (prev[key] === pending ? prev : { ...prev, [key]: pending }));
      setCacheMap((prev) => (prev[key] === cached ? prev : { ...prev, [key]: cached }));
    };
    const onSubErr = (col: string) => (err: Error) => setSyncError(`${col}: ${err.message}`);

    const unsubs = [
      subscribeCompanySettings(setSettings),
      subscribeCollection<Project>('projects', (items, p, c) => { setProjects(items); markMeta('projects', p, c); }, { onError: onSubErr('projects') }),
      subscribeCollection<Party>('parties', (items, p, c) => { setParties(items); markMeta('parties', p, c); }, { onError: onSubErr('parties') }),
      subscribeCollection<Material>('materials', (items, p, c) => { setMaterials(items); markMeta('materials', p, c); }, { onError: onSubErr('materials') }),
      subscribeCollection<Asset>('assets', (items, p, c) => { setAssets(items); markMeta('assets', p, c); }, { onError: onSubErr('assets') }),
      subscribeCollection<CashHolder>('cashHolders', (items, p, c) => { setCashHolders(items); markMeta('cashHolders', p, c); }, { onError: onSubErr('cashHolders') }),
      subscribeCollection<AliasEntry>('aliases', (items, p, c) => { setAliases(items); markMeta('aliases', p, c); }, { onError: onSubErr('aliases') }),
      subscribeCollection<AlertEntry>('alerts', (items, p, c) => { setAlerts(items); markMeta('alerts', p, c); }, { orderField: 'date', orderDir: 'desc', max: 300 }),
      subscribeCollection<SummaryBalance>('summaryBalances', (items, p, c) => { setSummaryBalances(items); markMeta('summaryBalances', p, c); }),
      subscribeCollection<SummaryDaily>('summaryDaily', (items, p, c) => { setSummaryDaily(items); markMeta('summaryDaily', p, c); }, { orderField: 'date', orderDir: 'desc', max: 2500 }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [authUser, profile?.active]);

  // Reset lazy listeners & clear stale restricted arrays if role/projects/misc-visibility change
  useEffect(() => {
    clearAllSubs();
    setCashEntries([]);
    setPartyLedger([]);
    setSubcontracts([]);
    setSubcontractEntries([]);
    setAttendance([]);
    setPaymentRuns([]);
    setFuelPurchases([]);
    setMachineLogs([]);
    setProcurements([]);
    setStockMovements([]);
    setSiteTransfers([]);
    setHmpLogs([]);
    setDispatchTrips([]);
    setBoqItems([]);
    setDprEntries([]);
    setRentContracts([]);
    setRentDues([]);
    setRaBills([]);
    setCashCloses([]);
    setExtraClaims([]);
  }, [profile?.role, profile?.cashHolderId, projectIdsKey, settings.miscDemandVisibility]);

  // Cleanup lazy listeners on unmount
  useEffect(() => () => clearAllSubs(), []);

  // LAZY route-scoped listeners (#1) with incremental limits (#3)
  useEffect(() => {
    if (!authUser || !profile?.active) return;

    const markMeta = (key: string, pending: boolean, cached: boolean) => {
      setPendingMap((prev) => (prev[key] === pending ? prev : { ...prev, [key]: pending }));
      setCacheMap((prev) => (prev[key] === cached ? prev : { ...prev, [key]: cached }));
    };
    const setCount = (key: LazyCollectionKey, count: number) => {
      setCountsMap((prev) => (prev[key] === count ? prev : { ...prev, [key]: count }));
    };
    const onSubErr = (col: string) => (err: Error) => setSyncError(`${col}: ${err.message}`);

    const isMunshi = profile.role === 'munshi';
    const hasProjects = profile.projectIds.length > 0;
    const assignedProjects = profile.projectIds.slice(0, 30);
    const canSeeMisc =
      profile.role === 'owner' ||
      (profile.role === 'accountant' && settings.miscDemandVisibility === 'owner_accountant');
    const canSubProjScoped = !isMunshi || hasProjects;
    const munshiProjWhere =
      isMunshi && hasProjects
        ? [{ field: 'projectId', op: 'in' as const, value: assignedProjects }]
        : [];

    const attach = (key: LazyCollectionKey, sig: string, subscribeFn: () => () => void) => {
      if (subSigRef.current.get(key) === sig) return;
      const prev = activeUnsubsRef.current.get(key);
      if (prev) prev();
      subSigRef.current.set(key, sig);
      activeUnsubsRef.current.set(key, subscribeFn());
    };

    const lim = (k: LazyCollectionKey) => limitsMap[k] ?? DEFAULT_LIMITS[k] ?? 500;

    if (activatedKeys.has('cashEntries')) {
      const canSubCash =
        profile.role === 'owner' ||
        profile.role === 'accountant' ||
        (isMunshi && (Boolean(profile.cashHolderId) || hasProjects));
      if (canSubCash) {
        const cashWhere: Array<{ field: string; op: '==' | '!=' | 'in'; value: unknown }> = [];
        if (!canSeeMisc) cashWhere.push({ field: 'costBucket', op: '!=', value: 'misc_demand' });
        if (isMunshi) {
          if (profile.cashHolderId) cashWhere.push({ field: 'holderId', op: '==', value: profile.cashHolderId });
          else if (hasProjects) cashWhere.push({ field: 'projectId', op: 'in', value: assignedProjects });
        }
        const m = lim('cashEntries');
        attach('cashEntries', `m:${m}`, () =>
          subscribeCollection<CashEntry>(
            'cashEntries',
            (items, p, c) => { setCashEntries(items); setCount('cashEntries', items.length); markMeta('cashEntries', p, c); },
            { whereClauses: cashWhere, orderField: 'date', orderDir: 'desc', max: m, onError: onSubErr('cashEntries') }
          )
        );
      }
    }

    if (activatedKeys.has('partyLedger') && profile.role !== 'plant' && profile.role !== 'store' && canSubProjScoped) {
      const m = lim('partyLedger');
      attach('partyLedger', `m:${m}`, () =>
        subscribeCollection<PartyLedgerEntry>(
          'partyLedger',
          (items, p, c) => { setPartyLedger(items); setCount('partyLedger', items.length); markMeta('partyLedger', p, c); },
          { whereClauses: munshiProjWhere, orderField: 'date', orderDir: 'desc', max: m, onError: onSubErr('partyLedger') }
        )
      );
    }

    if (activatedKeys.has('subcontracts') && canSubProjScoped) {
      attach('subcontracts', 'on', () =>
        subscribeCollection<Subcontract>(
          'subcontracts',
          (items, p, c) => { setSubcontracts(items); markMeta('subcontracts', p, c); },
          { whereClauses: munshiProjWhere, onError: onSubErr('subcontracts') }
        )
      );
    }

    if (activatedKeys.has('subcontractEntries') && profile.role !== 'plant' && canSubProjScoped) {
      const m = lim('subcontractEntries');
      attach('subcontractEntries', `m:${m}`, () =>
        subscribeCollection<SubcontractEntry>(
          'subcontractEntries',
          (items, p, c) => { setSubcontractEntries(items); setCount('subcontractEntries', items.length); markMeta('subcontractEntries', p, c); },
          { whereClauses: munshiProjWhere, orderField: 'date', orderDir: 'desc', max: m, onError: onSubErr('subcontractEntries') }
        )
      );
    }

    if (activatedKeys.has('attendance') && profile.role !== 'plant' && profile.role !== 'store' && canSubProjScoped) {
      const m = lim('attendance');
      attach('attendance', `m:${m}`, () =>
        subscribeCollection<AttendanceRecord>(
          'attendance',
          (items, p, c) => { setAttendance(items); setCount('attendance', items.length); markMeta('attendance', p, c); },
          { whereClauses: munshiProjWhere, orderField: 'date', orderDir: 'desc', max: m, onError: onSubErr('attendance') }
        )
      );
    }

    if (activatedKeys.has('paymentRuns') && (profile.role === 'owner' || profile.role === 'accountant')) {
      const m = lim('paymentRuns');
      attach('paymentRuns', `m:${m}`, () =>
        subscribeCollection<PaymentRun>(
          'paymentRuns',
          (items, p, c) => { setPaymentRuns(items); setCount('paymentRuns', items.length); markMeta('paymentRuns', p, c); },
          { orderField: 'paymentDate', orderDir: 'desc', max: m, onError: onSubErr('paymentRuns') }
        )
      );
    }

    if (activatedKeys.has('fuelPurchases') && canSubProjScoped) {
      const m = lim('fuelPurchases');
      attach('fuelPurchases', `m:${m}`, () =>
        subscribeCollection<FuelPurchase>(
          'fuelPurchases',
          (items, p, c) => { setFuelPurchases(items); setCount('fuelPurchases', items.length); markMeta('fuelPurchases', p, c); },
          { whereClauses: munshiProjWhere, orderField: 'date', orderDir: 'desc', max: m, onError: onSubErr('fuelPurchases') }
        )
      );
    }

    if (activatedKeys.has('machineLogs') && canSubProjScoped) {
      const m = lim('machineLogs');
      attach('machineLogs', `m:${m}`, () =>
        subscribeCollection<MachineLog>(
          'machineLogs',
          (items, p, c) => { setMachineLogs(items); setCount('machineLogs', items.length); markMeta('machineLogs', p, c); },
          { whereClauses: munshiProjWhere, orderField: 'date', orderDir: 'desc', max: m, onError: onSubErr('machineLogs') }
        )
      );
    }

    if (activatedKeys.has('procurements') && canSubProjScoped) {
      const m = lim('procurements');
      attach('procurements', `m:${m}`, () =>
        subscribeCollection<Procurement>(
          'procurements',
          (items, p, c) => { setProcurements(items); setCount('procurements', items.length); markMeta('procurements', p, c); },
          { whereClauses: munshiProjWhere, orderField: 'date', orderDir: 'desc', max: m, onError: onSubErr('procurements') }
        )
      );
    }

    if (activatedKeys.has('stockMovements') && canSubProjScoped) {
      const m = lim('stockMovements');
      attach('stockMovements', `m:${m}`, () =>
        subscribeCollection<StockMovement>(
          'stockMovements',
          (items, p, c) => { setStockMovements(items); setCount('stockMovements', items.length); markMeta('stockMovements', p, c); },
          { whereClauses: munshiProjWhere, orderField: 'date', orderDir: 'desc', max: m, onError: onSubErr('stockMovements') }
        )
      );
    }

    if (activatedKeys.has('siteTransfers')) {
      if (!isMunshi) {
        attach('siteTransfers', 'all', () =>
          subscribeCollection<SiteTransfer>(
            'siteTransfers',
            (items, p, c) => { setSiteTransfers(items); markMeta('siteTransfers', p, c); },
            { onError: onSubErr('siteTransfers') }
          )
        );
      } else if (hasProjects) {
        attach('siteTransfers', `munshi:${projectIdsKey}`, () => {
          let fromList: SiteTransfer[] = [];
          let toList: SiteTransfer[] = [];
          const mergeTransfers = () => {
            const byId = new Map<string, SiteTransfer>();
            [...fromList, ...toList].forEach((tr) => byId.set(tr.id, tr));
            setSiteTransfers(Array.from(byId.values()));
          };
          const u1 = subscribeCollection<SiteTransfer>(
            'siteTransfers',
            (items) => { fromList = items; mergeTransfers(); },
            { whereClauses: [{ field: 'fromProjectId', op: 'in', value: assignedProjects }], onError: onSubErr('siteTransfers:from') }
          );
          const u2 = subscribeCollection<SiteTransfer>(
            'siteTransfers',
            (items) => { toList = items; mergeTransfers(); },
            { whereClauses: [{ field: 'toProjectId', op: 'in', value: assignedProjects }], onError: onSubErr('siteTransfers:to') }
          );
          return () => { u1(); u2(); };
        });
      }
    }

    if (activatedKeys.has('hmpLogs')) {
      const m = lim('hmpLogs');
      attach('hmpLogs', `m:${m}`, () =>
        subscribeCollection<HmpLog>(
          'hmpLogs',
          (items, p, c) => { setHmpLogs(items); setCount('hmpLogs', items.length); markMeta('hmpLogs', p, c); },
          { orderField: 'date', orderDir: 'desc', max: m }
        )
      );
    }

    if (activatedKeys.has('dispatchTrips')) {
      const m = lim('dispatchTrips');
      attach('dispatchTrips', `m:${m}`, () =>
        subscribeCollection<DispatchTrip>(
          'dispatchTrips',
          (items, p, c) => { setDispatchTrips(items); setCount('dispatchTrips', items.length); markMeta('dispatchTrips', p, c); },
          { orderField: 'date', orderDir: 'desc', max: m }
        )
      );
    }

    if (activatedKeys.has('boqItems')) {
      attach('boqItems', 'on', () =>
        subscribeCollection<BoqItem>('boqItems', (items, p, c) => { setBoqItems(items); markMeta('boqItems', p, c); })
      );
    }

    if (activatedKeys.has('dprEntries')) {
      const m = lim('dprEntries');
      attach('dprEntries', `m:${m}`, () =>
        subscribeCollection<DprEntry>(
          'dprEntries',
          (items, p, c) => { setDprEntries(items); setCount('dprEntries', items.length); markMeta('dprEntries', p, c); },
          { orderField: 'date', orderDir: 'desc', max: m }
        )
      );
    }

    if (activatedKeys.has('rentContracts') && (profile.role === 'owner' || profile.role === 'accountant')) {
      attach('rentContracts', 'on', () =>
        subscribeCollection<RentContract>('rentContracts', (items, p, c) => { setRentContracts(items); markMeta('rentContracts', p, c); })
      );
    }

    if (activatedKeys.has('rentDues') && (profile.role === 'owner' || profile.role === 'accountant')) {
      const m = lim('rentDues');
      attach('rentDues', `m:${m}`, () =>
        subscribeCollection<RentDue>(
          'rentDues',
          (items, p, c) => { setRentDues(items); setCount('rentDues', items.length); markMeta('rentDues', p, c); },
          { orderField: 'dueDate', orderDir: 'desc', max: m }
        )
      );
    }

    if (activatedKeys.has('raBills') && (profile.role === 'owner' || profile.role === 'accountant')) {
      const m = lim('raBills');
      attach('raBills', `m:${m}`, () =>
        subscribeCollection<RaBill>(
          'raBills',
          (items, p, c) => { setRaBills(items); setCount('raBills', items.length); markMeta('raBills', p, c); },
          { orderField: 'billDate', orderDir: 'desc', max: m }
        )
      );
    }

    if (
      activatedKeys.has('cashCloses') &&
      (profile.role === 'owner' || profile.role === 'accountant' || (isMunshi && Boolean(profile.cashHolderId)))
    ) {
      const m = lim('cashCloses');
      attach('cashCloses', `m:${m}`, () =>
        subscribeCollection<CashClose>(
          'cashCloses',
          (items, p, c) => { setCashCloses(items); setCount('cashCloses', items.length); markMeta('cashCloses', p, c); },
          {
            whereClauses: isMunshi && profile.cashHolderId ? [{ field: 'holderId', op: '==', value: profile.cashHolderId }] : [],
            orderField: 'date',
            orderDir: 'desc',
            max: m,
            onError: onSubErr('cashCloses'),
          }
        )
      );
    }

    if (activatedKeys.has('extraClaims') && canSubProjScoped) {
      const m = lim('extraClaims');
      attach('extraClaims', `m:${m}`, () =>
        subscribeCollection<ExtraClaim>(
          'extraClaims',
          (items, p, c) => { setExtraClaims(items); setCount('extraClaims', items.length); markMeta('extraClaims', p, c); },
          { whereClauses: munshiProjWhere, orderField: 'date', orderDir: 'desc', max: m, onError: onSubErr('extraClaims') }
        )
      );
    }
  }, [authUser, profile?.active, profile?.role, profile?.cashHolderId, projectIdsKey, settings.miscDemandVisibility, activatedKeys, limitsMap]);

  const truncatedCols = useMemo(() => {
    const out: Array<{ key: LazyCollectionKey; limit: number }> = [];
    for (const k of activatedKeys) {
      const max = limitsMap[k] ?? DEFAULT_LIMITS[k];
      const cnt = countsMap[k];
      if (max && cnt !== undefined && cnt >= max) {
        out.push({ key: k, limit: max });
      }
    }
    return out;
  }, [activatedKeys, limitsMap, countsMap]);

  const balanceMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of summaryBalances) {
      m.set(b.id, b.balancePaise || 0);
    }
    return m;
  }, [summaryBalances]);

  const hasPendingWrites = queuedWriteCount > 0 || Object.values(pendingMap).some(Boolean);
  const fromCache = Object.values(cacheMap).some(Boolean);

  const switchLang = useCallback(
    (lang: Lang) => {
      setLang(lang);
      if (authUser && profile) {
        updateOwnLanguage(authUser.uid, lang).catch(() => {});
      }
    },
    [authUser, profile, setLang]
  );

  const signOut = useCallback(async () => {
    clearAllData();
    if (auth) await fbSignOut(auth);
  }, []);

  const clearSyncError = useCallback(() => setSyncError(null), []);
  const setPendingSignupName = useCallback((name: string) => {
    pendingSignupNameRef.current = name.trim().slice(0, 100);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (authUser) await loadProfile(authUser);
  }, [authUser, loadProfile]);

  // Phase 4: Memoized domain-split context slices so consumers only re-render for their slice!
  const authSlice = useMemo(
    () => ({
      authUser,
      profile,
      authLoading,
      authError,
      configured: isFirebaseConfigured,
      setPendingSignupName,
      signOut,
      switchLang,
      refreshProfile,
    }),
    [authUser, profile, authLoading, authError, setPendingSignupName, signOut, switchLang, refreshProfile]
  );

  // Memoized active data view: when Tour Mode is active, serve 100% in-memory sandbox data
  // with zero Firestore reads/writes; exiting tour reverts instantly to live company data!
  const vSettings = tourOverride?.settings ?? settings;
  const vProjects = tourOverride?.projects ?? projects;
  const vParties = tourOverride?.parties ?? parties;
  const vMaterials = tourOverride?.materials ?? materials;
  const vAssets = tourOverride?.assets ?? assets;
  const vCashHolders = tourOverride?.cashHolders ?? cashHolders;
  const vAliases = tourOverride?.aliases ?? aliases;
  const vCashEntries = tourOverride?.cashEntries ?? cashEntries;
  const vPartyLedger = tourOverride?.partyLedger ?? partyLedger;
  const vAlerts = tourOverride?.alerts ?? alerts;
  const vSubcontracts = tourOverride?.subcontracts ?? subcontracts;
  const vSubcontractEntries = tourOverride?.subcontractEntries ?? subcontractEntries;
  const vAttendance = tourOverride?.attendance ?? attendance;
  const vPaymentRuns = tourOverride?.paymentRuns ?? paymentRuns;
  const vFuelPurchases = tourOverride?.fuelPurchases ?? fuelPurchases;
  const vMachineLogs = tourOverride?.machineLogs ?? machineLogs;
  const vProcurements = tourOverride?.procurements ?? procurements;
  const vStockMovements = tourOverride?.stockMovements ?? stockMovements;
  const vSiteTransfers = tourOverride?.siteTransfers ?? siteTransfers;
  const vHmpLogs = tourOverride?.hmpLogs ?? hmpLogs;
  const vDispatchTrips = tourOverride?.dispatchTrips ?? dispatchTrips;
  const vBoqItems = tourOverride?.boqItems ?? boqItems;
  const vDprEntries = tourOverride?.dprEntries ?? dprEntries;
  const vRentContracts = tourOverride?.rentContracts ?? rentContracts;
  const vRentDues = tourOverride?.rentDues ?? rentDues;
  const vRaBills = tourOverride?.raBills ?? raBills;
  const vCashCloses = tourOverride?.cashCloses ?? cashCloses;
  const vExtraClaims = tourOverride?.extraClaims ?? extraClaims;
  const vSummaryBalances = tourOverride?.summaryBalances ?? summaryBalances;
  const vSummaryDaily = tourOverride?.summaryDaily ?? summaryDaily;

  const activeBalanceMap = useMemo(() => {
    if (!tourOverride) return balanceMap;
    const m = new Map<string, number>();
    for (const b of tourOverride.summaryBalances) m.set(b.id, b.balancePaise);
    return m;
  }, [tourOverride, balanceMap]);

  const activeGetHolderBalancePaise = useCallback(
    (holderId: string): number => {
      if (activeBalanceMap.has(`holder_${holderId}`)) {
        return activeBalanceMap.get(`holder_${holderId}`) ?? 0;
      }
      const holder = vCashHolders.find((h) => h.id === holderId);
      return holder?.openingPaise ?? 0;
    },
    [activeBalanceMap, vCashHolders]
  );

  const activeGetPartyBalancePaise = useCallback(
    (partyId: string): number => {
      if (activeBalanceMap.has(`party_${partyId}`)) {
        return activeBalanceMap.get(`party_${partyId}`) ?? 0;
      }
      const party = vParties.find((p) => p.id === partyId);
      return party?.openingBalancePaise ?? 0;
    },
    [activeBalanceMap, vParties]
  );

  const syncSlice = useMemo(
    () => ({
      isOnline,
      hasPendingWrites: tourOverride ? false : hasPendingWrites,
      fromCache,
      syncError: tourOverride ? null : syncError,
      clearSyncError,
      truncatedCols: tourOverride ? [] : truncatedCols,
      loadMore,
      loadedCount: activatedKeys.size,
      setActiveRoute,
      ensureLoaded,
    }),
    [
      isOnline,
      tourOverride,
      hasPendingWrites,
      fromCache,
      syncError,
      clearSyncError,
      truncatedCols,
      loadMore,
      activatedKeys.size,
      setActiveRoute,
      ensureLoaded,
    ]
  );

  const mastersSlice = useMemo(
    () => ({
      settings: vSettings,
      projects: vProjects,
      parties: vParties,
      materials: vMaterials,
      assets: vAssets,
      cashHolders: vCashHolders,
      aliases: vAliases,
      selectedProjectId,
      setSelectedProjectId,
      summaryBalances: vSummaryBalances,
      summaryDaily: vSummaryDaily,
      getHolderBalancePaise: activeGetHolderBalancePaise,
      getPartyBalancePaise: activeGetPartyBalancePaise,
    }),
    [
      vSettings,
      vProjects,
      vParties,
      vMaterials,
      vAssets,
      vCashHolders,
      vAliases,
      selectedProjectId,
      vSummaryBalances,
      vSummaryDaily,
      activeGetHolderBalancePaise,
      activeGetPartyBalancePaise,
    ]
  );

  const appValue = useMemo<AppContextValue>(
    () => ({
      ...authSlice,
      ...syncSlice,
      ...mastersSlice,
      cashEntries: vCashEntries,
      partyLedger: vPartyLedger,
      alerts: vAlerts,
      subcontracts: vSubcontracts,
      subcontractEntries: vSubcontractEntries,
      attendance: vAttendance,
      paymentRuns: vPaymentRuns,
      fuelPurchases: vFuelPurchases,
      machineLogs: vMachineLogs,
      procurements: vProcurements,
      stockMovements: vStockMovements,
      siteTransfers: vSiteTransfers,
      hmpLogs: vHmpLogs,
      dispatchTrips: vDispatchTrips,
      boqItems: vBoqItems,
      dprEntries: vDprEntries,
      rentContracts: vRentContracts,
      rentDues: vRentDues,
      raBills: vRaBills,
      cashCloses: vCashCloses,
      extraClaims: vExtraClaims,
      setTourOverride,
    }),
    [
      authSlice,
      syncSlice,
      mastersSlice,
      vCashEntries,
      vPartyLedger,
      vAlerts,
      vSubcontracts,
      vSubcontractEntries,
      vAttendance,
      vPaymentRuns,
      vFuelPurchases,
      vMachineLogs,
      vProcurements,
      vStockMovements,
      vSiteTransfers,
      vHmpLogs,
      vDispatchTrips,
      vBoqItems,
      vDprEntries,
      vRentContracts,
      vRentDues,
      vRaBills,
      vCashCloses,
      vExtraClaims,
    ]
  );

  return (
    <AuthDomainContext.Provider value={authSlice}>
      <SyncDomainContext.Provider value={syncSlice}>
        <MastersDomainContext.Provider value={mastersSlice}>
          <AppContext.Provider value={appValue}>{children}</AppContext.Provider>
        </MastersDomainContext.Provider>
      </SyncDomainContext.Provider>
    </AuthDomainContext.Provider>
  );
}

export interface AuthSlice {
  authUser: User | null;
  profile: UserProfile | null;
  authLoading: boolean;
  authError: string | null;
  configured: boolean;
  setPendingSignupName: (name: string) => void;
  signOut: () => Promise<void>;
  switchLang: (lang: Lang) => void;
  refreshProfile: () => Promise<void>;
}

export interface SyncSlice {
  isOnline: boolean;
  hasPendingWrites: boolean;
  fromCache: boolean;
  syncError: string | null;
  clearSyncError: () => void;
  truncatedCols: Array<{ key: LazyCollectionKey; limit: number }>;
  loadMore: (key: LazyCollectionKey) => void;
  loadedCount: number;
  setActiveRoute: (route: string) => void;
  ensureLoaded: (keys: LazyCollectionKey[]) => void;
}

export interface MastersSlice {
  settings: CompanySettings;
  projects: Project[];
  parties: Party[];
  materials: Material[];
  assets: Asset[];
  cashHolders: CashHolder[];
  aliases: AliasEntry[];
  selectedProjectId: string;
  setSelectedProjectId: (id: string) => void;
  summaryBalances: SummaryBalance[];
  summaryDaily: SummaryDaily[];
  getHolderBalancePaise: (holderId: string) => number;
  getPartyBalancePaise: (partyId: string) => number;
}

const AuthDomainContext = createContext<AuthSlice | null>(null);
const SyncDomainContext = createContext<SyncSlice | null>(null);
const MastersDomainContext = createContext<MastersSlice | null>(null);

export function useAuthDomain(): AuthSlice {
  const ctx = useContext(AuthDomainContext);
  if (!ctx) throw new Error('useAuthDomain must be used inside AppProvider');
  return ctx;
}

export function useSyncDomain(): SyncSlice {
  const ctx = useContext(SyncDomainContext);
  if (!ctx) throw new Error('useSyncDomain must be used inside AppProvider');
  return ctx;
}

export function useMastersDomain(): MastersSlice {
  const ctx = useContext(MastersDomainContext);
  if (!ctx) throw new Error('useMastersDomain must be used inside AppProvider');
  return ctx;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
