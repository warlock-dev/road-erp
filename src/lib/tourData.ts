/**
 * Lazy-loaded, 100% in-memory sandbox dataset for Interactive Tour Mode.
 * ZERO Firestore reads, ZERO Firestore writes, ZERO audit logs.
 * Balances & daily totals are computed through the real pure `effectsOf()` engine
 * so every single number shown during the tour reconciles accurately.
 */

import { effectsOf } from './postingEngine';
import type {
  AliasEntry,
  AlertEntry,
  Asset,
  AttendanceRecord,
  BoqItem,
  CashClose,
  CashEntry,
  CashHolder,
  CompanySettings,
  DispatchTrip,
  DprEntry,
  ExtraClaim,
  FuelPurchase,
  HmpLog,
  MachineLog,
  Material,
  Party,
  PartyLedgerEntry,
  PaymentRun,
  Procurement,
  Project,
  RaBill,
  RentContract,
  RentDue,
  SiteTransfer,
  StockMovement,
  Subcontract,
  SubcontractEntry,
  SummaryBalance,
  SummaryDaily,
} from './schema';

export interface TourSandboxData {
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
}

export function buildTourSandboxData(): TourSandboxData {
  const now = '2026-12-26T09:00:00.000Z';
  const fy = '2026-27';
  const uid = 'tour_user';
  const ctx = { fyStartMonth: 4, actorUid: uid, nowIso: now };

  const settings: CompanySettings = {
    companyName: 'Bharat Infra Roads (Tour Sample)',
    fyStartMonth: 4,
    lockedUntilDate: '2026-11-30',
    cashAlertThresholdPaise: 5000000,
    backdatedDaysThreshold: 14,
    miscDemandVisibility: 'owner_only',
  };

  const projects: Project[] = [
    {
      id: 'tour_p1',
      name: 'NH-114A Widening (Pkg 1)',
      code: 'NH114A',
      workOrderNo: 'RCD/2026/114',
      clientDept: 'RCD Jharkhand',
      orderValuePaise: 1200000000, // ₹1.2 Cr
      plannedLengthM: 4200,
      startDate: '2026-12-01',
      status: 'active',
      sites: [{ id: 's1', name: 'Km 0–2' }, { id: 's2', name: 'Km 2–4.2' }],
      deleted: false,
      clientCreatedAt: now,
    },
    {
      id: 'tour_p2',
      name: 'Mahespur Culvert & PCC',
      code: 'MCP10',
      workOrderNo: 'REO/2026/089',
      clientDept: 'REO Dumka',
      orderValuePaise: 450000000, // ₹45 L
      plannedLengthM: 1800,
      startDate: '2026-12-01',
      status: 'active',
      sites: [{ id: 's3', name: 'Main Stretch' }],
      deleted: false,
      clientCreatedAt: now,
    },
  ];

  const cashHolders: CashHolder[] = [
    { id: 'tour_h_ho', name: 'Head Office (UPI/Bank)', projectIds: ['tour_p1', 'tour_p2'], openingPaise: 120000000, openingDate: '2026-12-01', active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_h_ramesh', name: 'Munshi Ramesh (NH-114A)', projectIds: ['tour_p1'], openingPaise: 8500000, openingDate: '2026-12-01', active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_h_vikram', name: 'Munshi Vikram (Mahespur)', projectIds: ['tour_p2'], openingPaise: 4500000, openingDate: '2026-12-01', active: true, deleted: false, clientCreatedAt: now },
  ];

  const parties: Party[] = [
    { id: 'tour_pt_bish', name: 'Bishuchan Stone Crusher', type: 'crusher', phone: '9835112201', openingBalancePaise: 12000000, openingDate: '2026-12-01', projectIds: ['tour_p1'], active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_pt_cem', name: 'Jharkhand Cement Depot', type: 'cement', phone: '9934118822', openingBalancePaise: 4500000, openingDate: '2026-12-01', projectIds: ['tour_p1', 'tour_p2'], active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_pt_pump', name: 'Parween HP Fuel Pump', type: 'fuel_pump', phone: '9709223344', openingBalancePaise: 6200000, openingDate: '2026-12-01', projectIds: ['tour_p1'], active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_pt_hire', name: 'Kamruddin Poclain Hire', type: 'hire_owner', phone: '9801445566', openingBalancePaise: 1800000, openingDate: '2026-12-01', projectIds: ['tour_p1'], active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_pt_seraj', name: 'Seraj Ansari (Guard Wall)', type: 'subcontractor', phone: '9570112233', openingBalancePaise: 2500000, openingDate: '2026-12-01', projectIds: ['tour_p1'], active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_pt_raju', name: 'Raju Yadav (PCC)', type: 'subcontractor', phone: '9608334422', openingBalancePaise: 0, openingDate: '2026-12-01', projectIds: ['tour_p2'], active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_pt_land', name: 'Binod Hansda (Plant Land)', type: 'landlord', phone: '9113445566', openingBalancePaise: 0, openingDate: '2026-12-01', projectIds: ['tour_p1'], active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_pt_st1', name: 'Manoj Oraon (JCB Op)', type: 'staff', phone: '9546112299', openingBalancePaise: 0, openingDate: '2026-12-01', projectIds: ['tour_p1'], currentProjectId: 'tour_p1', deployedSince: '2026-12-01', active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_pt_st2', name: 'Suresh Murmu (Driver)', type: 'staff', phone: '9431223344', openingBalancePaise: 0, openingDate: '2026-12-01', projectIds: ['tour_p2'], currentProjectId: 'tour_p2', deployedSince: '2026-12-05', active: true, deleted: false, clientCreatedAt: now },
  ];

  const materials: Material[] = [
    { id: 'tour_m_gsb', name: 'GSB Aggregate', category: 'aggregate', unit: 'kg', active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_m_cem', name: 'Cement OPC 53 (50kg)', category: 'cement', unit: 'bag', kgPerUnit: 50, active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_m_bit', name: 'Bitumen VG-30 Drum', category: 'bitumen', unit: 'drum', kgPerUnit: 200, active: true, deleted: false, clientCreatedAt: now },
  ];

  const assets: Asset[] = [
    { id: 'tour_a_jcb', code: '0963', name: 'JCB 3DX (Own)', type: 'jcb', ownership: 'own', fuelNormMlPerHr: 5500, currentProjectId: 'tour_p1', deployedSince: '2026-12-01', active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_a_fiori', code: '3104', name: 'Fiori Mixer 4.0', type: 'fiori', ownership: 'own', fuelNormMlPerHr: 6000, currentProjectId: 'tour_p2', deployedSince: '2026-12-03', active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_a_poc', code: '4410', name: 'Poclain 210 (Hired)', type: 'poclain', ownership: 'hired', ownerPartyId: 'tour_pt_hire', hireBasis: 'hour', defaultHireRatePaise: 180000, fuelNormMlPerHr: 12000, currentProjectId: 'tour_p1', deployedSince: '2026-12-10', active: true, deleted: false, clientCreatedAt: now },
    { id: 'tour_a_rol', code: '2207', name: 'Tandem Roller', type: 'roller', ownership: 'own', fuelNormMlPerHr: 7500, currentProjectId: 'tour_p1', deployedSince: '2026-12-01', active: true, deleted: false, clientCreatedAt: now },
  ];

  const subcontracts: Subcontract[] = [
    {
      id: 'tour_sc_1',
      projectId: 'tour_p1',
      partyId: 'tour_pt_seraj',
      workType: 'guard_wall',
      description: 'Toe & Guard Wall Km 0.5–1.0',
      unit: 'ft',
      currentRatePaise: 34000,
      rateHistory: [
        { ratePaise: 30000, effectiveFrom: '2026-12-01', reason: 'Initial work order' },
        { ratePaise: 34000, effectiveFrom: '2026-12-15', reason: 'Hard rock excavation revised rate' },
      ],
      startDate: '2026-12-01',
      status: 'active',
      openingBalancePaise: 0,
      createdBy: uid,
      deleted: false,
      clientCreatedAt: now,
    },
    {
      id: 'tour_sc_2',
      projectId: 'tour_p2',
      partyId: 'tour_pt_raju',
      workType: 'pcc',
      description: 'PCC Drain Lining (Mahespur)',
      unit: 'm',
      currentRatePaise: 48000,
      rateHistory: [{ ratePaise: 48000, effectiveFrom: '2026-12-01', reason: 'Initial' }],
      startDate: '2026-12-01',
      status: 'active',
      openingBalancePaise: 0,
      createdBy: uid,
      deleted: false,
      clientCreatedAt: now,
    },
  ];

  const subcontractEntries: SubcontractEntry[] = [
    { id: 'tour_sce_1', date: '2026-12-10', fy, subcontractId: 'tour_sc_1', projectId: 'tour_p1', partyId: 'tour_pt_seraj', entryType: 'measurement', fromChainageM: 500, toChainageM: 700, qtyScaled: 200000, unit: 'ft', ratePaiseApplied: 30000, amountPaise: 6000000, createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_sce_2', date: '2026-12-20', fy, subcontractId: 'tour_sc_1', projectId: 'tour_p1', partyId: 'tour_pt_seraj', entryType: 'measurement', fromChainageM: 700, toChainageM: 880, qtyScaled: 180000, unit: 'ft', ratePaiseApplied: 34000, amountPaise: 6120000, createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_sce_3', date: '2026-12-12', fy, subcontractId: 'tour_sc_1', projectId: 'tour_p1', partyId: 'tour_pt_seraj', entryType: 'material_issue', materialId: 'tour_m_cem', materialName: 'Cement OPC 53 (50kg)', materialQtyScaled: 140000, unit: 'ft', createdBy: uid, deleted: false, clientCreatedAt: now },
    // Raju PCC earned ₹48,000, paid ₹90,000 -> PAID AHEAD (−₹42,000)!
    { id: 'tour_sce_4', date: '2026-12-18', fy, subcontractId: 'tour_sc_2', projectId: 'tour_p2', partyId: 'tour_pt_raju', entryType: 'measurement', fromChainageM: 100, toChainageM: 200, qtyScaled: 100000, unit: 'm', ratePaiseApplied: 48000, amountPaise: 4800000, createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const attendance: AttendanceRecord[] = [
    { id: 'tour_att_1', date: '2026-12-24', fy, projectId: 'tour_p1', personId: 'tour_pt_st1', personName: 'Manoj Oraon (JCB Op)', roleTag: 'Operator', status: 'P', dayUnits: 2, wageRatePaise: 65000, wageEarnedPaise: 65000, khorakiPaise: 15000, createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_att_2', date: '2026-12-25', fy, projectId: 'tour_p1', personId: 'tour_pt_st1', personName: 'Manoj Oraon (JCB Op)', roleTag: 'Operator', status: 'P', dayUnits: 2, wageRatePaise: 65000, wageEarnedPaise: 65000, khorakiPaise: 18000, createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_att_3', date: '2026-12-25', fy, projectId: 'tour_p2', personId: 'tour_pt_st2', personName: 'Suresh Murmu (Driver)', roleTag: 'Driver', status: 'H', dayUnits: 1, wageRatePaise: 50000, wageEarnedPaise: 25000, khorakiPaise: 10000, createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const fuelPurchases: FuelPurchase[] = [
    { id: 'tour_fp_1', date: '2026-12-18', fy, projectId: 'tour_p1', pumpPartyId: 'tour_pt_pump', pumpName: 'Parween HP Fuel Pump', slipNo: 'HP-4402', qtyMl: 400000, ratePaisePerL: 9450, amountPaise: 3780000, paymentType: 'credit', createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_fp_2', date: '2026-12-22', fy, projectId: 'tour_p2', pumpPartyId: 'tour_pt_pump', pumpName: 'Parween HP Fuel Pump', slipNo: 'HP-4489', qtyMl: 120000, ratePaisePerL: 9450, amountPaise: 1134000, paymentType: 'upi', paidFromHolderId: 'tour_h_vikram', createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const machineLogs: MachineLog[] = [
    { id: 'tour_ml_1', date: '2026-12-22', fy, projectId: 'tour_p1', assetId: 'tour_a_jcb', assetCode: '0963', assetName: 'JCB 3DX (Own)', assetType: 'jcb', operatorPartyId: 'tour_pt_st1', status: 'working', openReadingTenths: 14200, closeReadingTenths: 14275, runningMinutes: 450, dieselMl: 42000, createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_ml_2', date: '2026-12-23', fy, projectId: 'tour_p2', assetId: 'tour_a_fiori', assetCode: '3104', assetName: 'Fiori Mixer 4.0', assetType: 'fiori', status: 'working', openReadingTenths: 8100, closeReadingTenths: 8155, runningMinutes: 330, dieselMl: 34000, fioriTrips: 14, fioriBagsPerTrip: 8, fioriCementBags: 112, createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_ml_3', date: '2026-12-24', fy, projectId: 'tour_p1', assetId: 'tour_a_poc', assetCode: '4410', assetName: 'Poclain 210 (Hired)', assetType: 'poclain', ownerPartyId: 'tour_pt_hire', status: 'working', openReadingTenths: 3200, closeReadingTenths: 3280, runningMinutes: 480, dieselMl: 98000, hireBasis: 'hour', hireRatePaise: 180000, hireAmountPaise: 1440000, createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const procurements: Procurement[] = [
    { id: 'tour_po_1', date: '2026-12-19', fy, projectId: 'tour_p1', partyId: 'tour_pt_bish', partyName: 'Bishuchan Stone Crusher', materialId: 'tour_m_gsb', materialName: 'GSB Aggregate', challanOrRstNo: 'RST-901', vehicleCode: '8829', grossKg: 28400, tareKg: 10200, netKg: 18200, qtyScaled: 18200000, unit: 'kg', ratePaise: 78000, amountPaise: 1419600, createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_po_2', date: '2026-12-20', fy, projectId: 'tour_p2', partyId: 'tour_pt_cem', partyName: 'Jharkhand Cement Depot', materialId: 'tour_m_cem', materialName: 'Cement OPC 53 (50kg)', challanOrRstNo: 'JC-312', qtyScaled: 200000, unit: 'bag', ratePaise: 37500, amountPaise: 7500000, paidAmountPaise: 2500000, paymentMode: 'bank', paidFromHolderId: 'tour_h_ho', createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const siteTransfers: SiteTransfer[] = [
    { id: 'tour_tr_1', dateSent: '2026-12-21', fromProjectId: 'tour_p2', fromSiteName: 'Mahespur', toProjectId: 'tour_p1', toSiteName: 'NH-114A', itemType: 'material', materialId: 'tour_m_cem', itemName: 'Cement OPC 53 (50kg)', qtyScaled: 40000, unit: 'bag', status: 'confirmed', sentBy: uid, confirmedDate: '2026-12-21', confirmedBy: uid, createdBy: uid, deleted: false, clientCreatedAt: now } as SiteTransfer,
  ];

  const hmpLogs: HmpLog[] = [
    { id: 'tour_hmp_1', date: '2026-12-23', fy, projectId: 'tour_p1', mixType: 'BM', bitumenOpenDrums: 48, bitumenRecDrums: 10, bitumenUsedDrums: 14, bitumenUsedKg: 2800, bitumenCloseDrums: 44, physicalDrumCount: 43, aggUsedKg: 62000, mixProducedKg: 64800, batches: 42, plantMinutes: 390, breakdownMinutes: 25, plantDieselMl: 92000, burnerDieselMl: 185000, remarks: '1-drum variance vs physical count — flagged', createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const dispatchTrips: DispatchTrip[] = [
    { id: 'tour_dt_1', date: '2026-12-23', fy, projectId: 'tour_p1', vehicleCode: '5502', driverName: 'Dinesh Yadav', mixType: 'BM', plantOutTime: '08:40', siteInTime: '09:15', lengthMm: 320000, widthMm: 3750, thicknessMm: 50, weightKg: 14200, dieselMl: 18000, hmpLogId: 'tour_hmp_1', createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const manualCashEntries: CashEntry[] = [
    { id: 'tour_ce_1', date: '2026-12-12', fy, holderId: 'tour_h_ramesh', entryType: 'topup', amountPaise: 5000000, mode: 'upi', category: 'transfer', costBucket: 'transfer', projectId: 'tour_p1', particular: 'Weekly site imprest top-up', createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_ce_2', date: '2026-12-14', fy, holderId: 'tour_h_ramesh', entryType: 'advance', amountPaise: 3500000, mode: 'upi', category: 'subcontract', costBucket: 'subcontract', projectId: 'tour_p1', partyId: 'tour_pt_seraj', subcontractId: 'tour_sc_1', particular: 'Guard wall advance', createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_ce_3', date: '2026-12-16', fy, holderId: 'tour_h_ho', entryType: 'advance', amountPaise: 9000000, mode: 'upi', category: 'subcontract', costBucket: 'subcontract', projectId: 'tour_p2', partyId: 'tour_pt_raju', subcontractId: 'tour_sc_2', particular: 'PCC advance (paid ahead!)', createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_ce_4', date: '2026-12-20', fy, holderId: 'tour_h_ramesh', entryType: 'expense', amountPaise: 620000, mode: 'cash', category: 'machine', costBucket: 'machine', projectId: 'tour_p1', particular: 'JCB 0963 hydraulic hose replacement', createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_ce_5', date: '2026-12-21', fy, holderId: 'tour_h_ho', entryType: 'handover_out', amountPaise: 2500000, mode: 'cash', category: 'transfer', costBucket: 'transfer', projectId: 'tour_p1', counterpartHolderId: 'tour_h_ramesh', particular: 'Cash handed to Munshi Ramesh', createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_ce_6', date: '2026-12-23', fy, holderId: 'tour_h_ramesh', entryType: 'expense', amountPaise: 85000, mode: 'cash', category: 'overhead', costBucket: 'overhead', projectId: 'tour_p1', particular: 'Site tea, water & stationery', createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const boqItems: BoqItem[] = [
    { id: 'tour_boq_1', projectId: 'tour_p1', code: 'BOQ-4.01', description: 'GSB Laying & Compaction', unit: 'm3', boqQtyScaled: 1800000, boqRatePaise: 215000, executedQtyScaled: 920000, itemType: 'boq', createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_boq_2', projectId: 'tour_p1', code: 'EX-01', description: 'Extra Toe Wall near Culvert', unit: 'm', boqQtyScaled: 120000, boqRatePaise: 320000, executedQtyScaled: 80000, itemType: 'extra', reason: 'Soil slip requested by JE', createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const dprEntries: DprEntry[] = [
    { id: 'tour_dpr_1', date: '2026-12-23', fy, projectId: 'tour_p1', layerOrWork: 'Bituminous Macadam (BM)', fromChainageM: 1200, toChainageM: 1520, lengthMm: 320000, widthMm: 3750, thicknessMm: 50, materialSummary: '14 drums VG-30, 62 MT agg', machineSummary: 'HMP, Paver, Tandem Roller', ownStaffCount: 9, hindrance: '25 min burner halt', createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const rentContracts: RentContract[] = [
    { id: 'tour_rc_1', projectId: 'tour_p1', landlordPartyId: 'tour_pt_land', landlordName: 'Binod Hansda (Plant Land)', type: 'plant_land', label: 'HMP Plant Yard (2 Acres)', monthlyRentPaise: 1800000, startDate: '2026-12-01', active: true, createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const rentDues: RentDue[] = [
    { id: 'tour_rd_1', contractId: 'tour_rc_1', projectId: 'tour_p1', landlordPartyId: 'tour_pt_land', periodLabel: 'Dec 2026', dueDate: '2026-12-01', duePaise: 1800000, paidPaise: 0, createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const raBills: RaBill[] = [
    { id: 'tour_ra_1', projectId: 'tour_p1', billNo: 'RA-01', billDate: '2026-12-10', fy, grossPaise: 320000000, retentionPaise: 16000000, tdsPaise: 6400000, gstTdsPaise: 6400000, cessPaise: 3200000, otherDedPaise: 0, netPaise: 288000000, receivedPaise: 210000000, receivedDate: '2026-12-19', retentionReleaseDate: '2027-06-10', createdBy: uid, deleted: false, clientCreatedAt: now },
    { id: 'tour_ra_2', projectId: 'tour_p2', billNo: 'RA-01', billDate: '2026-12-15', fy, grossPaise: 110000000, retentionPaise: 5500000, tdsPaise: 2200000, gstTdsPaise: 2200000, cessPaise: 1100000, otherDedPaise: 0, netPaise: 99000000, receivedPaise: 99000000, receivedDate: '2026-12-22', createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const cashCloses: CashClose[] = [
    { id: 'tour_cc_1', date: '2026-12-23', fy, holderId: 'tour_h_ramesh', holderName: 'Munshi Ramesh (NH-114A)', expectedPaise: 11795000, actualCountedPaise: 11680000, variancePaise: -115000, note: 'Short Rs. 1,150 — pending petty tea bill', createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const extraClaims: ExtraClaim[] = [
    { id: 'tour_ec_1', date: '2026-12-22', projectId: 'tour_p1', description: 'Extra side-berm soil cutting near temple turn', askedBy: 'JE Mr. Sinha', estAmountPaise: 14500000, status: 'pending', remarks: 'Awaiting written MB approval', createdBy: uid, deleted: false, clientCreatedAt: now },
  ];

  const alerts: AlertEntry[] = [
    { id: 'tour_alr_1', date: '2026-12-18', severity: 'warning', type: 'paid_ahead', projectId: 'tour_p2', entityType: 'parties', entityId: 'tour_pt_raju', message: 'Raju Yadav (PCC) paid Rs. 42,000 ahead of measured work', resolved: false, createdBy: uid, createdAt: now },
    { id: 'tour_alr_2', date: '2026-12-23', severity: 'critical', type: 'bitumen_gap', projectId: 'tour_p1', entityType: 'hmpLogs', entityId: 'tour_hmp_1', message: 'Bitumen physical count (43) is 1 drum below book closing (44)', resolved: false, createdBy: uid, createdAt: now },
    { id: 'tour_alr_3', date: '2026-12-23', severity: 'critical', type: 'neg_cash', entityType: 'cashCloses', entityId: 'tour_cc_1', message: 'Daily cash close mismatch (Munshi Ramesh): -Rs. 1,150', resolved: false, createdBy: uid, createdAt: now },
  ];

  // Derive ALL cashEntries, partyLedger, stockMovements, summaryBalances, summaryDaily via pure effectsOf()!
  const cashEntries: CashEntry[] = [...manualCashEntries];
  const partyLedger: PartyLedgerEntry[] = [];
  const stockMovements: StockMovement[] = [];
  const balMap = new Map<string, SummaryBalance>();
  const dayMap = new Map<string, SummaryDaily>();

  const addBal = (entityType: 'holder' | 'party' | 'tank', entityId: string, delta: number) => {
    const id = `${entityType}_${entityId}`;
    const cur = balMap.get(id);
    if (cur) cur.balancePaise += delta;
    else balMap.set(id, { id, entityType: entityType as SummaryBalance['entityType'], entityId, balancePaise: delta });
  };
  const mergeEff = (eff: ReturnType<typeof effectsOf>) => {
    for (const [, b] of eff.balances) addBal(b.entityType, b.entityId, b.delta);
    for (const [dayId, d] of eff.daily) {
      const cur = dayMap.get(dayId);
      if (cur) {
        cur.cashSpentPaise += d.cashSpentPaise;
        cur.cashTopupPaise += d.cashTopupPaise;
        cur.materialPaise = (cur.materialPaise || 0) + d.materialPaise;
        cur.dieselPaise = (cur.dieselPaise || 0) + d.dieselPaise;
        cur.machinePaise = (cur.machinePaise || 0) + d.machinePaise;
        cur.labourPaise = (cur.labourPaise || 0) + d.labourPaise;
        cur.subcontractPaise = (cur.subcontractPaise || 0) + d.subcontractPaise;
        cur.overheadPaise = (cur.overheadPaise || 0) + d.overheadPaise;
        cur.entryCount += d.entryCount;
      } else {
        dayMap.set(dayId, { id: dayId, ...d });
      }
    }
    for (const [, spec] of eff.derived) {
      if (!spec.active) continue;
      if (spec.collection === 'cashEntries') cashEntries.push(spec.data as unknown as CashEntry);
      else if (spec.collection === 'partyLedger') partyLedger.push(spec.data as unknown as PartyLedgerEntry);
      else if (spec.collection === 'stockMovements') stockMovements.push(spec.data as unknown as StockMovement);
    }
  };

  for (const h of cashHolders) addBal('holder', h.id, h.openingPaise);
  for (const p of parties) addBal('party', p.id, p.openingBalancePaise);
  for (const ce of manualCashEntries) mergeEff(effectsOf({ kind: 'cashEntry', rec: ce }, ctx));
  for (const se of subcontractEntries) mergeEff(effectsOf({ kind: 'subcontractEntry', rec: se }, ctx));
  for (const att of attendance) mergeEff(effectsOf({ kind: 'attendance', rec: att }, ctx));
  for (const fp of fuelPurchases) mergeEff(effectsOf({ kind: 'fuelPurchase', rec: fp }, ctx));
  for (const ml of machineLogs) mergeEff(effectsOf({ kind: 'machineLog', rec: ml }, ctx));
  for (const pr of procurements) mergeEff(effectsOf({ kind: 'procurement', rec: pr }, ctx));
  for (const tr of siteTransfers) mergeEff(effectsOf({ kind: 'siteTransfer', rec: tr }, ctx));
  for (const rd of rentDues) mergeEff(effectsOf({ kind: 'rentDue', rec: rd, label: 'HMP Plant Yard' }, ctx));

  return {
    settings,
    projects,
    parties,
    materials,
    assets,
    cashHolders,
    aliases: [],
    cashEntries: cashEntries.sort((a, b) => b.date.localeCompare(a.date)),
    partyLedger: partyLedger.sort((a, b) => b.date.localeCompare(a.date)),
    alerts,
    subcontracts,
    subcontractEntries,
    attendance,
    paymentRuns: [],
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
    cashCloses,
    extraClaims,
    summaryBalances: Array.from(balMap.values()),
    summaryDaily: Array.from(dayMap.values()),
  };
}
