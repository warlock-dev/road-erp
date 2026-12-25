import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { onAuthStateChanged, signOut as fbSignOut, type User } from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../lib/firebase';
import {
  ensureUserProfile,
  subscribeCollection,
  subscribeCompanySettings,
  updateOwnLanguage,
} from '../lib/firestoreService';
import {
  DEFAULT_COMPANY_SETTINGS,
  type AliasEntry,
  type AlertEntry,
  type Asset,
  type AttendanceRecord,
  type BoqItem,
  type CashEntry,
  type CashHolder,
  type CompanySettings,
  type DispatchTrip,
  type DprEntry,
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
  summaryBalances: SummaryBalance[];
  summaryDaily: SummaryDaily[];
  selectedProjectId: string; // "" = All Projects
  setSelectedProjectId: (id: string) => void;
  isOnline: boolean;
  hasPendingWrites: boolean;
  fromCache: boolean;
  signOut: () => Promise<void>;
  switchLang: (lang: Lang) => void;
  getHolderBalancePaise: (holderId: string) => number;
  getPartyBalancePaise: (partyId: string) => number;
  refreshProfile: () => Promise<void>;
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
  const [summaryBalances, setSummaryBalances] = useState<SummaryBalance[]>([]);
  const [summaryDaily, setSummaryDaily] = useState<SummaryDaily[]>([]);

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingMap, setPendingMap] = useState<Record<string, boolean>>({});
  const [cacheMap, setCacheMap] = useState<Record<string, boolean>>({});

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

  const loadProfile = async (user: User) => {
    try {
      setAuthError(null);
      const p = await ensureUserProfile(
        user.uid,
        user.email || '',
        user.displayName || ''
      );
      setProfile(p);
      if (p.lang === 'hi' || p.lang === 'en') {
        setLang(p.lang);
      }
    } catch (err) {
      console.error('Failed loading user profile:', err);
      setAuthError(err instanceof Error ? err.message : 'Failed to load profile');
    }
  };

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
      }
      setAuthLoading(false);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authUser || !profile?.active) return;

    const markMeta = (key: string, pending: boolean, cached: boolean) => {
      setPendingMap((prev) => (prev[key] === pending ? prev : { ...prev, [key]: pending }));
      setCacheMap((prev) => (prev[key] === cached ? prev : { ...prev, [key]: cached }));
    };

    const canSeeMisc =
      profile.role === 'owner' ||
      (profile.role === 'accountant' && settings.miscDemandVisibility === 'owner_accountant');

    const cashWhere: Array<{ field: string; op: '==' | '!=' | 'in'; value: unknown }> = [];
    if (!canSeeMisc) {
      cashWhere.push({ field: 'costBucket', op: '!=', value: 'misc_demand' });
    }
    if (profile.role === 'munshi') {
      if (profile.cashHolderId) {
        cashWhere.push({ field: 'holderId', op: '==', value: profile.cashHolderId });
      } else if (profile.projectIds.length > 0) {
        cashWhere.push({ field: 'projectId', op: 'in', value: profile.projectIds.slice(0, 10) });
      }
    }

    const ledgerWhere: Array<{ field: string; op: '==' | '!=' | 'in'; value: unknown }> = [];
    if (profile.role === 'munshi' && profile.projectIds.length > 0) {
      ledgerWhere.push({ field: 'projectId', op: 'in', value: profile.projectIds.slice(0, 10) });
    }

    const unsubs = [
      subscribeCompanySettings(setSettings),
      subscribeCollection<Project>('projects', (items, p, c) => {
        setProjects(items);
        markMeta('projects', p, c);
      }),
      subscribeCollection<Party>('parties', (items, p, c) => {
        setParties(items);
        markMeta('parties', p, c);
      }),
      subscribeCollection<Material>('materials', (items, p, c) => {
        setMaterials(items);
        markMeta('materials', p, c);
      }),
      subscribeCollection<Asset>('assets', (items, p, c) => {
        setAssets(items);
        markMeta('assets', p, c);
      }),
      subscribeCollection<CashHolder>('cashHolders', (items, p, c) => {
        setCashHolders(items);
        markMeta('cashHolders', p, c);
      }),
      subscribeCollection<AliasEntry>('aliases', (items, p, c) => {
        setAliases(items);
        markMeta('aliases', p, c);
      }),
      ...(profile.role === 'plant' || profile.role === 'store'
        ? []
        : [
            subscribeCollection<CashEntry>(
              'cashEntries',
              (items, p, c) => {
                setCashEntries(items);
                markMeta('cashEntries', p, c);
              },
              {
                whereClauses: cashWhere,
                orderField: 'date',
                orderDir: 'desc',
                max: 1000,
              }
            ),
            subscribeCollection<PartyLedgerEntry>(
              'partyLedger',
              (items, p, c) => {
                setPartyLedger(items);
                markMeta('partyLedger', p, c);
              },
              {
                whereClauses: ledgerWhere,
                orderField: 'date',
                orderDir: 'desc',
                max: 2000,
              }
            ),
          ]),
      subscribeCollection<AlertEntry>(
        'alerts',
        (items, p, c) => {
          setAlerts(items);
          markMeta('alerts', p, c);
        },
        { orderField: 'date', orderDir: 'desc', max: 300 }
      ),
      subscribeCollection<SummaryBalance>('summaryBalances', (items, p, c) => {
        setSummaryBalances(items);
        markMeta('summaryBalances', p, c);
      }),
      subscribeCollection<SummaryDaily>(
        'summaryDaily',
        (items, p, c) => {
          setSummaryDaily(items);
          markMeta('summaryDaily', p, c);
        },
        { orderField: 'date', orderDir: 'desc', max: 365 }
      ),
      subscribeCollection<Subcontract>(
        'subcontracts',
        (items, p, c) => {
          setSubcontracts(items);
          markMeta('subcontracts', p, c);
        },
        {
          whereClauses:
            profile.role === 'munshi' && profile.projectIds.length > 0
              ? [{ field: 'projectId', op: 'in', value: profile.projectIds.slice(0, 10) }]
              : [],
        }
      ),
      ...(profile.role === 'plant'
        ? []
        : [
            subscribeCollection<SubcontractEntry>(
              'subcontractEntries',
              (items, p, c) => {
                setSubcontractEntries(items);
                markMeta('subcontractEntries', p, c);
              },
              {
                whereClauses:
                  profile.role === 'munshi' && profile.projectIds.length > 0
                    ? [{ field: 'projectId', op: 'in', value: profile.projectIds.slice(0, 10) }]
                    : [],
                orderField: 'date',
                orderDir: 'desc',
                max: 1000,
              }
            ),
          ]),
      ...(profile.role === 'plant' || profile.role === 'store'
        ? []
        : [
            subscribeCollection<AttendanceRecord>(
              'attendance',
              (items, p, c) => {
                setAttendance(items);
                markMeta('attendance', p, c);
              },
              {
                whereClauses:
                  profile.role === 'munshi' && profile.projectIds.length > 0
                    ? [{ field: 'projectId', op: 'in', value: profile.projectIds.slice(0, 10) }]
                    : [],
                orderField: 'date',
                orderDir: 'desc',
                max: 1500,
              }
            ),
          ]),
      ...(profile.role === 'owner' || profile.role === 'accountant'
        ? [
            subscribeCollection<PaymentRun>(
              'paymentRuns',
              (items, p, c) => {
                setPaymentRuns(items);
                markMeta('paymentRuns', p, c);
              },
              { orderField: 'paymentDate', orderDir: 'desc', max: 100 }
            ),
          ]
        : []),
      subscribeCollection<FuelPurchase>(
        'fuelPurchases',
        (items, p, c) => {
          setFuelPurchases(items);
          markMeta('fuelPurchases', p, c);
        },
        {
          whereClauses:
            profile.role === 'munshi' && profile.projectIds.length > 0
              ? [{ field: 'projectId', op: 'in', value: profile.projectIds.slice(0, 10) }]
              : [],
          orderField: 'date',
          orderDir: 'desc',
          max: 1000,
        }
      ),
      subscribeCollection<MachineLog>(
        'machineLogs',
        (items, p, c) => {
          setMachineLogs(items);
          markMeta('machineLogs', p, c);
        },
        {
          whereClauses:
            profile.role === 'munshi' && profile.projectIds.length > 0
              ? [{ field: 'projectId', op: 'in', value: profile.projectIds.slice(0, 10) }]
              : [],
          orderField: 'date',
          orderDir: 'desc',
          max: 1500,
        }
      ),
      subscribeCollection<Procurement>(
        'procurements',
        (items, p, c) => {
          setProcurements(items);
          markMeta('procurements', p, c);
        },
        {
          whereClauses:
            profile.role === 'munshi' && profile.projectIds.length > 0
              ? [{ field: 'projectId', op: 'in', value: profile.projectIds.slice(0, 10) }]
              : [],
          orderField: 'date',
          orderDir: 'desc',
          max: 1000,
        }
      ),
      subscribeCollection<StockMovement>(
        'stockMovements',
        (items, p, c) => {
          setStockMovements(items);
          markMeta('stockMovements', p, c);
        },
        {
          whereClauses:
            profile.role === 'munshi' && profile.projectIds.length > 0
              ? [{ field: 'projectId', op: 'in', value: profile.projectIds.slice(0, 10) }]
              : [],
          orderField: 'date',
          orderDir: 'desc',
          max: 2000,
        }
      ),
      subscribeCollection<SiteTransfer>('siteTransfers', (items, p, c) => {
        setSiteTransfers(items);
        markMeta('siteTransfers', p, c);
      }),
      subscribeCollection<HmpLog>(
        'hmpLogs',
        (items, p, c) => {
          setHmpLogs(items);
          markMeta('hmpLogs', p, c);
        },
        { orderField: 'date', orderDir: 'desc', max: 365 }
      ),
      subscribeCollection<DispatchTrip>(
        'dispatchTrips',
        (items, p, c) => {
          setDispatchTrips(items);
          markMeta('dispatchTrips', p, c);
        },
        { orderField: 'date', orderDir: 'desc', max: 1000 }
      ),
      subscribeCollection<BoqItem>('boqItems', (items, p, c) => {
        setBoqItems(items);
        markMeta('boqItems', p, c);
      }),
      subscribeCollection<DprEntry>(
        'dprEntries',
        (items, p, c) => {
          setDprEntries(items);
          markMeta('dprEntries', p, c);
        },
        { orderField: 'date', orderDir: 'desc', max: 500 }
      ),
      ...(profile.role === 'owner' || profile.role === 'accountant'
        ? [
            subscribeCollection<RentContract>('rentContracts', (items, p, c) => {
              setRentContracts(items);
              markMeta('rentContracts', p, c);
            }),
            subscribeCollection<RentDue>(
              'rentDues',
              (items, p, c) => {
                setRentDues(items);
                markMeta('rentDues', p, c);
              },
              { orderField: 'dueDate', orderDir: 'desc', max: 300 }
            ),
            subscribeCollection<RaBill>(
              'raBills',
              (items, p, c) => {
                setRaBills(items);
                markMeta('raBills', p, c);
              },
              { orderField: 'billDate', orderDir: 'desc', max: 200 }
            ),
          ]
        : []),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authUser, profile?.active, profile?.role, profile?.cashHolderId, settings.miscDemandVisibility]);

  const balanceMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of summaryBalances) {
      m.set(b.id, b.balancePaise || 0);
    }
    return m;
  }, [summaryBalances]);

  const getHolderBalancePaise = (holderId: string): number => {
    if (balanceMap.has(`holder_${holderId}`)) {
      return balanceMap.get(`holder_${holderId}`) ?? 0;
    }
    const holder = cashHolders.find((h) => h.id === holderId);
    return holder?.openingPaise ?? 0;
  };

  const getPartyBalancePaise = (partyId: string): number => {
    if (balanceMap.has(`party_${partyId}`)) {
      return balanceMap.get(`party_${partyId}`) ?? 0;
    }
    const party = parties.find((p) => p.id === partyId);
    return party?.openingBalancePaise ?? 0;
  };

  const hasPendingWrites = Object.values(pendingMap).some(Boolean);
  const fromCache = Object.values(cacheMap).some(Boolean);

  const switchLang = (lang: Lang) => {
    setLang(lang);
    if (authUser && profile) {
      updateOwnLanguage(authUser.uid, lang).catch(() => {});
    }
  };

  const signOut = async () => {
    if (auth) await fbSignOut(auth);
  };

  const refreshProfile = async () => {
    if (authUser) await loadProfile(authUser);
  };

  return (
    <AppContext.Provider
      value={{
        authUser,
        profile,
        authLoading,
        authError,
        configured: isFirebaseConfigured,
        settings,
        projects,
        parties,
        materials,
        assets,
        cashHolders,
        aliases,
        cashEntries,
        partyLedger,
        alerts,
        subcontracts,
        subcontractEntries,
        attendance,
        paymentRuns,
        fuelPurchases,
        machineLogs,
        procurements,
        stockMovements,
        siteTransfers,
        hmpLogs,
        dispatchTrips,
        boqItems,
        dprEntries,
        rentContracts,
        rentDues,
        raBills,
        summaryBalances,
        summaryDaily,
        selectedProjectId,
        setSelectedProjectId,
        isOnline,
        hasPendingWrites,
        fromCache,
        signOut,
        switchLang,
        getHolderBalancePaise,
        getPartyBalancePaise,
        refreshProfile,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
