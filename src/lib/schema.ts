export type UserRole = 'owner' | 'accountant' | 'plant' | 'munshi' | 'store';

export type Lang = 'en' | 'hi';

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  phone?: string;
  role: UserRole;
  projectIds: string[];
  cashHolderId?: string;
  lang: Lang;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CompanySettings {
  companyName: string;
  fyStartMonth: number; // 4 = April
  lockedUntilDate: string; // "" or "YYYY-MM-DD"
  cashAlertThresholdPaise: number; // configurable soft alert threshold
  backdatedDaysThreshold: number; // configurable soft alert threshold
  miscDemandVisibility: 'owner_only' | 'owner_accountant';
  updatedAt?: unknown;
  updatedBy?: string;
}

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  companyName: 'Road Construction ERP',
  fyStartMonth: 4,
  lockedUntilDate: '',
  cashAlertThresholdPaise: 1000000, // ₹10,000 editable default
  backdatedDaysThreshold: 3, // 3 days editable default
  miscDemandVisibility: 'owner_only',
};

export interface SiteRef {
  id: string;
  name: string;
}

export interface Project {
  id: string;
  name: string;
  code: string;
  workOrderNo?: string;
  clientDept?: string;
  orderValuePaise?: number;
  plannedLengthM?: number;
  startDate?: string;
  status: 'active' | 'closed';
  sites: SiteRef[];
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type PartyType =
  | 'crusher'
  | 'sand'
  | 'cement'
  | 'steel'
  | 'bitumen'
  | 'fuel_pump'
  | 'hire_owner'
  | 'subcontractor'
  | 'landlord'
  | 'staff'
  | 'labour'
  | 'other';

export const PARTY_TYPES: PartyType[] = [
  'subcontractor',
  'crusher',
  'sand',
  'cement',
  'steel',
  'bitumen',
  'fuel_pump',
  'hire_owner',
  'landlord',
  'staff',
  'labour',
  'other',
];

export interface Party {
  id: string;
  name: string;
  type: PartyType;
  phone?: string;
  gstin?: string;
  openingBalancePaise: number; // positive = we owe party, negative = advance paid ahead
  openingDate: string; // YYYY-MM-DD or ""
  projectIds: string[];
  currentProjectId?: string; // Live Deployment Board: current site (staff/labour)
  deployedSince?: string; // YYYY-MM-DD
  active: boolean;
  deleted: boolean;
  deletedReason?: string;
  notes?: string;
  importMeta?: ImportMeta;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type MaterialCategory =
  | 'aggregate'
  | 'cement'
  | 'steel'
  | 'bitumen'
  | 'fuel'
  | 'consumable'
  | 'tool';

export const MATERIAL_CATEGORIES: MaterialCategory[] = [
  'aggregate',
  'cement',
  'steel',
  'bitumen',
  'fuel',
  'consumable',
  'tool',
];

export interface Material {
  id: string;
  name: string;
  category: MaterialCategory;
  unit: string;
  spec?: string;
  kgPerUnit?: number;
  active: boolean;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type AssetType =
  | 'jcb'
  | 'poclain'
  | 'fiori'
  | 'grader'
  | 'roller'
  | 'tandem'
  | 'paver'
  | 'hyva'
  | 'tractor'
  | 'tanker'
  | 'pump_set'
  | 'vibrator'
  | 'other';

export const ASSET_TYPES: AssetType[] = [
  'jcb',
  'poclain',
  'fiori',
  'grader',
  'roller',
  'tandem',
  'paver',
  'hyva',
  'tractor',
  'tanker',
  'pump_set',
  'vibrator',
  'other',
];

export interface Asset {
  id: string;
  code: string; // canonical last-4 digits e.g. "0963"
  regNo?: string;
  name: string;
  type: AssetType;
  ownership: 'own' | 'hired';
  ownerPartyId?: string;
  fuelNormMlPerHr?: number; // optional — never invented
  hireBasis?: 'hour' | 'day' | 'month' | 'trip';
  defaultHireRatePaise?: number;
  currentProjectId?: string; // Live Deployment Board: current site
  deployedSince?: string; // YYYY-MM-DD
  active: boolean;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export interface CashHolder {
  id: string;
  name: string;
  userId?: string;
  projectIds: string[];
  openingPaise: number;
  openingDate: string; // YYYY-MM-DD or ""
  active: boolean;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type AliasCategory = 'party' | 'site' | 'material' | 'asset' | 'work_type';

export interface AliasEntry {
  id: string;
  category: AliasCategory;
  rawText: string; // lowercase trimmed
  canonicalId?: string;
  canonicalName: string;
  confirmed: boolean;
  confirmedBy?: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type CashEntryType =
  | 'topup'
  | 'expense'
  | 'advance'
  | 'payment'
  | 'handover_out'
  | 'handover_in';

export const CASH_ENTRY_TYPES: CashEntryType[] = [
  'expense',
  'advance',
  'payment',
  'topup',
  'handover_out',
  'handover_in',
];

export type PaymentMode = 'cash' | 'upi' | 'bank' | 'cheque';
export const PAYMENT_MODES: PaymentMode[] = ['cash', 'upi', 'bank', 'cheque'];

export type CostBucket =
  | 'material'
  | 'diesel'
  | 'machine'
  | 'labour'
  | 'subcontract'
  | 'overhead'
  | 'misc_demand'
  | 'transfer';

export const COST_BUCKETS: CostBucket[] = [
  'material',
  'diesel',
  'machine',
  'labour',
  'subcontract',
  'overhead',
  'misc_demand',
  'transfer',
];

export interface ImportMeta {
  batchId: string;
  fileName?: string;
  sourceFile?: string;
  sheetName?: string;
  rowNumber?: number;
  rowIndex?: number;
  importedAt: string;
  importedBy: string;
}

export interface CashEntry {
  id: string;
  date: string; // YYYY-MM-DD
  fy: string; // "2024-25"
  holderId: string;
  entryType: CashEntryType;
  amountPaise: number; // integer > 0
  mode: PaymentMode;
  category: string;
  costBucket: CostBucket;
  projectId?: string;
  siteId?: string;
  partyId?: string;
  subcontractId?: string;
  counterpartHolderId?: string;
  linkedRef?: string;
  particular: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  importMeta?: ImportMeta;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type LedgerDirection = 'earned_or_billed' | 'paid_or_adv';
export type LedgerSourceType =
  | 'opening'
  | 'cash_entry'
  | 'manual_bill'
  | 'manual_payment'
  | 'import'
  | 'attendance'
  | 'subcontract'
  | 'payment_run'
  | 'fuel_purchase'
  | 'machine_hire'
  | 'procurement'
  | 'rent_due';

export interface PartyLedgerEntry {
  id: string;
  date: string;
  fy: string;
  partyId: string;
  projectId?: string;
  subcontractId?: string;
  direction: LedgerDirection;
  amountPaise: number; // integer >= 0
  sourceType: LedgerSourceType;
  sourceId: string;
  note: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  importMeta?: ImportMeta;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export interface AlertEntry {
  id: string;
  date: string;
  severity: 'info' | 'warning' | 'critical';
  type:
    | 'high_cash'
    | 'backdated'
    | 'neg_cash'
    | 'dup_entry'
    | 'paid_ahead'
    | 'suspect_date'
    | 'import_diff'
    | 'dup_attendance'
    | 'dup_length'
    | 'high_lph'
    | 'neg_stock'
    | 'dup_challan'
    | 'dup_meter'
    | 'bitumen_gap'
    | 'cement_fiori_gap';
  projectId?: string;
  entityType: string;
  entityId: string;
  message: string;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: unknown;
  resolvedNote?: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  at?: unknown;
  byUid: string;
  byName: string;
  action: 'create' | 'update' | 'delete' | 'restore' | 'lock' | 'import' | 'opening_balance';
  collection: string;
  docId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason?: string;
}

export interface ImportBatch {
  id: string;
  fileName: string;
  sheetName: string;
  importType: 'cashbook' | 'parties' | 'opening_balances' | 'attendance' | 'subcontract' | 'fuel' | 'machines' | 'procurement';
  status: 'pending' | 'preview' | 'running' | 'completed' | 'failed' | 'rolled_back' | 'partial';
  totalRows: number;
  importedRows: number;
  skippedRows: number;
  errorRows: number;
  summary: {
    sourceTotalPaise: number;
    importedTotalPaise: number;
    diffPaise: number;
  };
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

// ---------------------------------------------------------------------------
// Phase 2: Subcontracts, Own-Staff Attendance & Weekly Payment Runs
// ---------------------------------------------------------------------------

export type SubcontractWorkType =
  | 'pcc'
  | 'guard_wall'
  | 'culvert'
  | 'box_culvert'
  | 'bridge'
  | 'earthwork'
  | 'marking'
  | 'other';

export const SUBCONTRACT_WORK_TYPES: SubcontractWorkType[] = [
  'pcc',
  'guard_wall',
  'culvert',
  'box_culvert',
  'bridge',
  'earthwork',
  'marking',
  'other',
];

export type SubcontractUnit = 'ft' | 'm' | 'km' | 'nos' | 'lump';
export const SUBCONTRACT_UNITS: SubcontractUnit[] = ['ft', 'm', 'km', 'nos', 'lump'];

export interface SubcontractRateRevision {
  ratePaise: number;
  effectiveFrom: string; // YYYY-MM-DD
  reason: string;
}

export interface Subcontract {
  id: string;
  projectId: string;
  siteId?: string;
  partyId: string;
  workType: SubcontractWorkType;
  description: string;
  unit: SubcontractUnit;
  currentRatePaise: number;
  rateHistory: SubcontractRateRevision[];
  startDate: string;
  status: 'active' | 'completed' | 'on_hold';
  openingBalancePaise: number; // positive = we owe, negative = paid ahead
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type SubcontractEntryType = 'measurement' | 'material_issue' | 'material_return';

export interface SubcontractEntry {
  id: string;
  date: string;
  fy: string;
  subcontractId: string;
  projectId: string;
  siteId?: string;
  partyId: string;
  entryType: SubcontractEntryType;
  fromChainageM?: number;
  toChainageM?: number;
  qtyScaled?: number; // integer thousandths (1000 = 1.000 unit)
  widthMm?: number;
  thicknessMm?: number;
  unit?: SubcontractUnit;
  ratePaiseApplied?: number;
  amountPaise?: number;
  materialId?: string;
  materialName?: string;
  materialQtyScaled?: number; // integer thousandths
  remarks?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  importMeta?: ImportMeta;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export interface AttendanceRecord {
  id: string; // deterministic `${date}_${personId}_${projectId}`
  date: string;
  fy: string;
  projectId: string;
  siteId?: string;
  personId: string;
  personName: string;
  roleTag?: string;
  status: 'P' | 'H' | 'A';
  dayUnits: 0 | 1 | 2; // 2=P, 1=H, 0=A
  wageRatePaise: number;
  wageEarnedPaise: number;
  khorakiPaise: number; // actual daily variable amount entered per person
  workTag?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  importMeta?: ImportMeta;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export interface PaymentRunLine {
  partyId: string;
  partyName: string;
  partyType: PartyType;
  oldDuePaise: number;
  weekEarnedPaise: number;
  weekAdvPaise: number;
  payablePaise: number;
  paidPaise: number;
  mode: PaymentMode;
  holderId?: string;
  carryForwardPaise: number;
  note?: string;
}

export interface PaymentRun {
  id: string;
  weekLabel: string;
  fromDate: string;
  toDate: string;
  paymentDate: string;
  projectIds: string[];
  status: 'draft' | 'completed';
  lines: PaymentRunLine[];
  totalPayablePaise: number;
  totalPaidPaise: number;
  notes?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

// ---------------------------------------------------------------------------
// Phase 3: Diesel Purchases, Tank Stock, Machine Logs, Fiori & Hire
// ---------------------------------------------------------------------------

export interface FuelPurchase {
  id: string;
  date: string;
  fy: string;
  projectId: string;
  siteId?: string;
  pumpPartyId: string;
  pumpName?: string;
  qtyMl: number; // integer millilitres (1000 = 1 L)
  ratePaisePerL: number;
  amountPaise: number;
  paymentType: 'cash' | 'credit' | 'upi';
  paidFromHolderId?: string;
  slipNo?: string;
  remarks?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  importMeta?: ImportMeta;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type MachineStatus = 'working' | 'no_work' | 'breakdown' | 'servicing' | 'travel';
export const MACHINE_STATUSES: MachineStatus[] = [
  'working',
  'no_work',
  'breakdown',
  'servicing',
  'travel',
];

export interface MachineLog {
  id: string;
  date: string;
  fy: string;
  projectId: string;
  siteId?: string;
  assetId: string;
  assetCode?: string;
  assetName?: string;
  assetType?: AssetType;
  operatorPartyId?: string;
  ownerPartyId?: string;
  status: MachineStatus;
  openReadingTenths?: number; // integer tenths (3522.7 -> 35227)
  closeReadingTenths?: number;
  runningMinutes: number; // integer minutes (fixes HH.MM bug!)
  dieselMl: number; // integer ml issued from site tank
  fioriTrips?: number;
  fioriBagsPerTrip?: number;
  fioriCementBags?: number;
  hireBasis?: 'hour' | 'day' | 'month' | 'trip';
  hireTrips?: number;
  hireRatePaise?: number;
  hireAmountPaise?: number;
  remarks?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  importMeta?: ImportMeta;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

// ---------------------------------------------------------------------------
// Phase 4: Procurement, Stock Ledger, Site Transfers, HMP & Dispatch Trips
// ---------------------------------------------------------------------------

export interface Procurement {
  id: string;
  date: string;
  fy: string;
  projectId: string;
  siteId?: string;
  partyId: string;
  partyName?: string;
  materialId: string;
  materialName?: string;
  challanOrRstNo?: string;
  vehicleAssetId?: string;
  vehicleCode?: string;
  grossKg?: number;
  tareKg?: number;
  netKg?: number;
  trips?: number;
  qtyScaled: number; // integer thousandths
  unit: string;
  ratePaise: number;
  loadingPaise?: number;
  amountPaise: number;
  paidAmountPaise?: number;
  paymentMode?: PaymentMode;
  paidFromHolderId?: string;
  remarks?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  importMeta?: ImportMeta;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type StockDirection = 'in' | 'out' | 'adjust';
export type StockRefType =
  | 'opening'
  | 'purchase'
  | 'issue'
  | 'hmp'
  | 'fiori'
  | 'transfer_out'
  | 'transfer_in'
  | 'physical_count';

export interface StockMovement {
  id: string;
  date: string;
  fy: string;
  projectId: string;
  siteId?: string;
  materialId: string;
  materialName?: string;
  direction: StockDirection;
  qtyScaled: number;
  unit: string;
  ratePaise?: number;
  amountPaise?: number;
  refType: StockRefType;
  refId: string;
  subcontractId?: string;
  assetId?: string;
  partyId?: string;
  remarks?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export interface SiteTransfer {
  id: string;
  dateSent: string;
  fromProjectId: string;
  fromSiteName?: string;
  toProjectId: string;
  toSiteName?: string;
  itemType: 'material' | 'tool';
  materialId?: string;
  itemName: string;
  qtyScaled: number;
  unit: string;
  status: 'sent' | 'confirmed' | 'disputed';
  sentBy: string;
  confirmedDate?: string;
  confirmedBy?: string;
  remarks?: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type MixType = 'BM' | 'BC' | 'other';

export interface HmpLog {
  id: string;
  date: string;
  fy: string;
  projectId: string;
  mixType: MixType;
  bitumenOpenDrums: number;
  bitumenRecDrums: number;
  bitumenUsedDrums: number;
  bitumenUsedKg: number;
  bitumenCloseDrums: number;
  physicalDrumCount?: number;
  aggUsedKg: number;
  mixProducedKg: number;
  batches: number;
  plantMinutes: number;
  breakdownMinutes: number;
  plantDieselMl: number;
  burnerDieselMl: number;
  remarks?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export interface DispatchTrip {
  id: string;
  date: string;
  fy: string;
  projectId: string;
  vehicleAssetId?: string;
  vehicleCode: string;
  driverName?: string;
  mixType: MixType;
  plantOutTime: string;
  siteInTime?: string;
  lengthMm?: number;
  widthMm?: number;
  thicknessMm?: number;
  weightKg?: number;
  dieselMl?: number;
  hmpLogId?: string;
  remarks?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  importMeta?: ImportMeta;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

// ---------------------------------------------------------------------------
// Phase 5: Optional BOQ, Daily Progress Report (DPR), Rent & RA Billing
// ---------------------------------------------------------------------------

export type BoqItemType = 'boq' | 'extra' | 'reduced' | 'changed' | 'non_boq';

export interface BoqItem {
  id: string;
  projectId: string;
  code: string;
  description: string;
  unit: string;
  boqQtyScaled: number;
  boqRatePaise: number;
  executedQtyScaled?: number;
  itemType: BoqItemType;
  reason?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export interface DprEntry {
  id: string;
  date: string;
  fy: string;
  projectId: string;
  siteId?: string;
  layerOrWork: string;
  fromChainageM?: number;
  toChainageM?: number;
  lengthMm: number;
  widthMm?: number;
  thicknessMm?: number;
  materialSummary?: string;
  machineSummary?: string;
  ownStaffCount: number;
  hindrance?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type RentType = 'room' | 'cement_store' | 'plant_land' | 'canteen';

export interface RentContract {
  id: string;
  projectId: string;
  landlordPartyId: string;
  landlordName?: string;
  type: RentType;
  label: string;
  monthlyRentPaise: number;
  startDate: string;
  active: boolean;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export interface RentDue {
  id: string;
  contractId: string;
  projectId: string;
  landlordPartyId: string;
  periodLabel: string;
  dueDate: string;
  duePaise: number;
  paidPaise: number;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export interface RaBill {
  id: string;
  projectId: string;
  billNo: string;
  billDate: string;
  fy: string;
  grossPaise: number;
  retentionPaise: number;
  tdsPaise: number;
  gstTdsPaise: number;
  cessPaise: number;
  otherDedPaise: number;
  netPaise: number;
  receivedPaise: number;
  receivedDate?: string;
  retentionReleaseDate?: string; // optional DLP / retention release date (YYYY-MM-DD)
  remarks?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

// ---------------------------------------------------------------------------
// Tier 1 & Tier 3: Daily Cash Close & Extra/Non-BOQ Verbal Claims
// ---------------------------------------------------------------------------

export interface CashClose {
  id: string;
  date: string;
  fy: string;
  holderId: string;
  holderName?: string;
  expectedPaise: number;
  actualCountedPaise: number;
  variancePaise: number; // actual - expected (negative = cash short!)
  note?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export type ExtraClaimStatus = 'pending' | 'approved' | 'billed' | 'rejected';

export interface ExtraClaim {
  id: string;
  date: string;
  projectId: string;
  description: string;
  askedBy: string;
  estAmountPaise?: number;
  status: ExtraClaimStatus;
  raBillNo?: string;
  remarks?: string;
  createdBy: string;
  deleted: boolean;
  deletedReason?: string;
  clientCreatedAt: string;
  updatedAt?: unknown;
}

export interface SummaryDaily {
  id: string; // `${projectId}_${date}`
  projectId: string;
  date: string;
  fy: string;
  cashSpentPaise: number;
  cashTopupPaise: number;
  materialPaise?: number;
  dieselPaise?: number;
  machinePaise?: number;
  labourPaise?: number;
  subcontractPaise?: number;
  overheadPaise?: number;
  entryCount: number;
  updatedAt?: unknown;
}

export interface SummaryBalance {
  id: string; // `holder_${id}` or `party_${id}`
  entityType: 'holder' | 'party';
  entityId: string;
  balancePaise: number;
  updatedAt?: unknown;
}

export const ROLES: UserRole[] = ['owner', 'accountant', 'plant', 'munshi', 'store'];

export function isCashInflow(type: CashEntryType): boolean {
  return type === 'topup' || type === 'handover_in';
}

export function canAccessMiscDemand(
  role: UserRole | undefined,
  settings: CompanySettings
): boolean {
  if (role === 'owner') return true;
  if (role === 'accountant' && settings.miscDemandVisibility === 'owner_accountant') {
    return true;
  }
  return false;
}
