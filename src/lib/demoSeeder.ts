/**
 * 1-Click Showcase Demo Company Seeder: Shree Bharat Infra & Roads Pvt. Ltd.
 * Uses the app's REAL save* helpers so every summaryBalance, partyLedger, alert,
 * and auditLog stays 100% consistent and passes every firestore.rules check!
 *
 * Includes ALL 13 showcase red flags:
 * - Cross-project ₹60,000 duplicate payment (Kamruddin JCB Hire)
 * - Munshi daily cash shortage (-₹1,850)
 * - Paid-ahead subcontractor (Raju Yadav PCC)
 * - Cement outlier subcontractor (Seraj 7.6 bags/m vs Ramesh 4.8 bags/m)
 * - Subcontract rate revision (Kundan ₹1,150 → ₹1,280/ft)
 * - ANY meter gap: +0.5 hr jump (0963) & -2.0 hr rollback (1184)
 * - Diesel issued on 0 running hours (Roller 2207, 35 L)
 * - Idle hired machine burn (Poclain 4410, 3 days = ₹42,000)
 * - Duplicate challan CH-4402 & duplicate weighbridge slip (3104 / 37,500 kg)
 * - Supplier paid with NO slips (Maa Durga Sand Traders ₹45,000)
 * - Stuck inter-site transfers (> 3 days in transit)
 * - Bitumen physical drum gap (24 book vs 21 physical = -3 drums)
 * - RA Aging (0–30 / 31–60 / 60+ days) + upcoming Retention Release
 */

import {
  saveAttendanceBatch,
  saveBoqItem,
  saveCashClose,
  saveCashEntry,
  saveCompanySettings,
  saveDispatchTrip,
  saveDprEntry,
  saveExtraClaim,
  saveFuelPurchase,
  saveHmpLog,
  saveMachineLog,
  saveMasterDoc,
  saveProcurement,
  saveRaBill,
  saveRentContract,
  saveRentDue,
  saveSubcontract,
  saveSubcontractEntry,
  createSiteTransfer,
} from './firestoreService';
import type {
  Asset,
  AttendanceRecord,
  CashHolder,
  CompanySettings,
  Material,
  Party,
  Project,
  Subcontract,
  UserProfile,
} from './schema';

export const DEMO_MARKER_PROJECT_ID = 'demo_proj_nh114a';

export async function seedDemoCompany(
  actor: UserProfile,
  settings: CompanySettings,
  onProgress: (msg: string) => void
): Promise<{ created: number }> {
  const nowIso = new Date().toISOString();
  const fy = '2026-27';
  let created = 0;

  // Use safe owner-overridable company name
  if (actor.role === 'owner') {
    onProgress('Updating company profile...');
    await saveCompanySettings(actor, settings, {
      ...settings,
      companyName: 'Shree Bharat Infra & Roads Pvt. Ltd.',
      lockedUntilDate: '',
    });
  }

  // 1. Projects (3 parallel work orders: ₹30Cr, ₹12Cr, ₹10Cr)
  onProgress('1/10 Creating 3 parallel work orders...');
  const projects: Project[] = [
    {
      id: 'demo_proj_nh114a',
      name: 'NH-114A Widening & Strengthening',
      code: 'NH114A',
      workOrderNo: 'PWD/NH/2026/114',
      clientDept: 'NH Division Dumka',
      orderValuePaise: 30000000000, // ₹30 Cr
      plannedLengthM: 18500,
      startDate: '2026-04-01',
      status: 'active',
      sites: [
        { id: 's_hath', name: 'Hathgarh' },
        { id: 's_kath', name: 'Kathikund' },
      ],
      deleted: false,
      clientCreatedAt: nowIso,
    },
    {
      id: 'demo_proj_dpb12',
      name: 'Dumka-Pakuria Bypass Road',
      code: 'DPB12',
      workOrderNo: 'RCD/DMK/2026/048',
      clientDept: 'RCD Jharkhand',
      orderValuePaise: 12000000000, // ₹12 Cr
      plannedLengthM: 8200,
      startDate: '2026-05-15',
      status: 'active',
      sites: [
        { id: 's_pak', name: 'Pakuria Chowk' },
        { id: 's_amr', name: 'Amrapara Plant' },
      ],
      deleted: false,
      clientCreatedAt: nowIso,
    },
    {
      id: 'demo_proj_mcp10',
      name: 'Mahespur Culvert & PCC Package',
      code: 'MCP10',
      workOrderNo: 'REO/PKR/2026/092',
      clientDept: 'REO Pakur',
      orderValuePaise: 10000000000, // ₹10 Cr
      plannedLengthM: 4600,
      startDate: '2026-07-01',
      status: 'active',
      sites: [{ id: 's_mah', name: 'Mahespur Bazar' }],
      deleted: false,
      clientCreatedAt: nowIso,
    },
  ];
  for (const p of projects) {
    await saveMasterDoc('projects', actor, p, null, 'Demo seed');
    created++;
  }

  // 2. Cash Holders
  onProgress('2/10 Creating cash holders, materials & fleet...');
  const holders: CashHolder[] = [
    { id: 'demo_h_ho', name: 'Owner HO Account', projectIds: [], openingPaise: 85000000, openingDate: '2026-12-01', active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_h_ramesh', name: 'Munshi Ramesh (NH-114A)', projectIds: ['demo_proj_nh114a'], openingPaise: 2500000, openingDate: '2026-12-01', active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_h_vikram', name: 'Munshi Vikram (DPB12)', projectIds: ['demo_proj_dpb12'], openingPaise: 3000000, openingDate: '2026-12-01', active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_h_plant', name: 'Plant Manager Suresh (HMP)', projectIds: ['demo_proj_dpb12'], openingPaise: 4000000, openingDate: '2026-12-01', active: true, deleted: false, clientCreatedAt: nowIso },
  ];
  for (const h of holders) {
    await saveMasterDoc('cashHolders', actor, h, null, 'Demo seed');
    created++;
  }

  // 3. Materials
  const materials: Material[] = [
    { id: 'demo_m_bit', name: 'Bitumen VG-30 (Drums)', category: 'bitumen', unit: 'drums', kgPerUnit: 180, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_m_cem', name: 'Cement OPC 53 (50kg)', category: 'cement', unit: 'bags', kgPerUnit: 50, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_m_gsb', name: 'GSB Aggregate', category: 'aggregate', unit: 'MT', kgPerUnit: 1000, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_m_wmm', name: 'WMM Aggregate', category: 'aggregate', unit: 'MT', kgPerUnit: 1000, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_m_chp', name: '10mm / 20mm Chips', category: 'aggregate', unit: 'MT', kgPerUnit: 1000, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_m_st12', name: 'TMT Steel Bar 12mm', category: 'steel', unit: 'MT', kgPerUnit: 1000, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_m_snd', name: 'River Sand', category: 'aggregate', unit: 'cft', active: true, deleted: false, clientCreatedAt: nowIso },
  ];
  for (const m of materials) {
    await saveMasterDoc('materials', actor, m, null, 'Demo seed');
    created++;
  }

  // 4. Assets / Fleet
  const assets: Asset[] = [
    { id: 'demo_a_0963', code: '0963', name: 'JCB 3DX #1', type: 'jcb', ownership: 'own', fuelNormMlPerHr: 5500, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_a_1184', code: '1184', name: 'JCB 3DX #2', type: 'jcb', ownership: 'own', fuelNormMlPerHr: 5500, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_a_4410', code: '4410', name: 'Poclain 210 (Hired)', type: 'poclain', ownership: 'hired', ownerPartyId: 'demo_p_kamru', hireBasis: 'day', defaultHireRatePaise: 1400000, fuelNormMlPerHr: 14000, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_a_7721', code: '7721', name: 'Fiori Mixer', type: 'fiori', ownership: 'own', fuelNormMlPerHr: 6500, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_a_2207', code: '2207', name: 'Tandem Roller HAMM', type: 'roller', ownership: 'own', fuelNormMlPerHr: 7000, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_a_5502', code: '5502', name: 'Sensor Paver Vogele', type: 'paver', ownership: 'own', fuelNormMlPerHr: 10500, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_a_3104', code: '3104', name: 'Hyva Tipper #1', type: 'hyva', ownership: 'own', active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_a_8829', code: '8829', name: 'Hyva Tipper #2 (Hired)', type: 'hyva', ownership: 'hired', ownerPartyId: 'demo_p_vikash', hireBasis: 'trip', defaultHireRatePaise: 180000, active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_a_ps02', code: 'PS02', name: 'Pump Set 10HP', type: 'pump_set', ownership: 'hired', hireBasis: 'hour', defaultHireRatePaise: 18000, fuelNormMlPerHr: 2000, active: true, deleted: false, clientCreatedAt: nowIso },
  ];
  for (const a of assets) {
    await saveMasterDoc('assets', actor, a, null, 'Demo seed');
    created++;
  }

  // 5. Parties
  onProgress('3/10 Creating suppliers, subcontractors & own staff...');
  const parties: Party[] = [
    { id: 'demo_p_bish', name: 'Bishuchan Stone Crusher', type: 'crusher', phone: '9835112201', openingBalancePaise: 18500000, openingDate: '2026-12-01', projectIds: ['demo_proj_nh114a'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_maha', name: 'Mahadev Aggregate Works', type: 'crusher', phone: '9431144502', openingBalancePaise: 6200000, openingDate: '2026-12-01', projectIds: ['demo_proj_dpb12'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_durga', name: 'Maa Durga Sand Traders', type: 'sand', phone: '9122334455', openingBalancePaise: 0, openingDate: '2026-12-01', projectIds: ['demo_proj_mcp10'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_jhc', name: 'Jharkhand Cement Depot', type: 'cement', phone: '9934118822', openingBalancePaise: 9400000, openingDate: '2026-12-01', projectIds: ['demo_proj_mcp10'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_kal', name: 'Kalyani Steel Enterprises', type: 'steel', phone: '9835099881', openingBalancePaise: 14000000, openingDate: '2026-12-01', projectIds: ['demo_proj_mcp10'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_iocl', name: 'IOCL Bitumen Terminal', type: 'bitumen', phone: '9431011223', openingBalancePaise: 0, openingDate: '2026-12-01', projectIds: ['demo_proj_dpb12'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_parw', name: 'Parween HP Fuel Pump', type: 'fuel_pump', phone: '9709223344', openingBalancePaise: 11250000, openingDate: '2026-12-01', projectIds: ['demo_proj_nh114a'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_shan', name: 'Shanti IndianOil Pump', type: 'fuel_pump', phone: '9934567890', openingBalancePaise: 4800000, openingDate: '2026-12-01', projectIds: ['demo_proj_dpb12'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_kamru', name: 'Kamruddin JCB Hire', type: 'hire_owner', phone: '9801445566', openingBalancePaise: 2500000, openingDate: '2026-12-01', projectIds: ['demo_proj_nh114a'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_vikash', name: 'Vikash Transport & Hyva', type: 'hire_owner', phone: '9431887766', openingBalancePaise: 3600000, openingDate: '2026-12-01', projectIds: ['demo_proj_dpb12'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_seraj', name: 'Seraj Ansari', type: 'subcontractor', phone: '9570112233', openingBalancePaise: 4200000, openingDate: '2026-12-01', projectIds: ['demo_proj_nh114a'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_ramesh_sc', name: 'Ramesh Prasad', type: 'subcontractor', phone: '9939223311', openingBalancePaise: 1800000, openingDate: '2026-12-01', projectIds: ['demo_proj_nh114a'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_raju', name: 'Raju Yadav', type: 'subcontractor', phone: '9608334422', openingBalancePaise: -1500000, openingDate: '2026-12-01', projectIds: ['demo_proj_mcp10'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_kundan', name: 'Kundan Kumar', type: 'subcontractor', phone: '9431556677', openingBalancePaise: 5500000, openingDate: '2026-12-01', projectIds: ['demo_proj_dpb12'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_binod', name: 'Binod Hansda (Landlord)', type: 'landlord', phone: '9113445566', openingBalancePaise: 1200000, openingDate: '2026-12-01', projectIds: ['demo_proj_dpb12'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_sunita', name: 'Sunita Devi (Landlord)', type: 'landlord', phone: '9934009911', openingBalancePaise: 600000, openingDate: '2026-12-01', projectIds: ['demo_proj_mcp10'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_st1', name: 'Ramesh Sharma (Munshi)', type: 'staff', phone: '9835443322', openingBalancePaise: 400000, openingDate: '2026-12-01', projectIds: ['demo_proj_nh114a'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_st2', name: 'Manoj Oraon (JCB Op)', type: 'staff', phone: '9546112299', openingBalancePaise: 250000, openingDate: '2026-12-01', projectIds: ['demo_proj_nh114a'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_st3', name: 'Santosh Munda (Fiori Op)', type: 'staff', phone: '9709887711', openingBalancePaise: 150000, openingDate: '2026-12-01', projectIds: ['demo_proj_mcp10'], active: true, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_p_lb1', name: 'Dinesh Tudu (Labour)', type: 'labour', phone: '9608119988', openingBalancePaise: 80000, openingDate: '2026-12-01', projectIds: ['demo_proj_nh114a'], active: true, deleted: false, clientCreatedAt: nowIso },
  ];
  for (const pt of parties) {
    await saveMasterDoc('parties', actor, pt, null, 'Demo seed');
    created++;
  }

  // 6. Subcontracts (with cement outlier, Paid Ahead, and Rate Revision!)
  onProgress('4/10 Creating piece-rate subcontracts & measurements...');
  const subcontracts: Subcontract[] = [
    {
      id: 'demo_sc_01',
      projectId: 'demo_proj_nh114a',
      partyId: 'demo_p_seraj',
      workType: 'guard_wall',
      description: 'NH-114A Guard Wall 0.9m (Seraj)',
      unit: 'm',
      currentRatePaise: 62000,
      rateHistory: [{ ratePaise: 62000, effectiveFrom: '2026-11-01', reason: 'Initial agreement' }],
      startDate: '2026-11-01',
      status: 'active',
      openingBalancePaise: 0,
      createdBy: actor.uid,
      deleted: false,
      clientCreatedAt: nowIso,
    },
    {
      id: 'demo_sc_02',
      projectId: 'demo_proj_nh114a',
      partyId: 'demo_p_ramesh_sc',
      workType: 'guard_wall',
      description: 'NH-114A Guard Wall 0.9m (Ramesh)',
      unit: 'm',
      currentRatePaise: 60000,
      rateHistory: [{ ratePaise: 60000, effectiveFrom: '2026-11-01', reason: 'Initial agreement' }],
      startDate: '2026-11-01',
      status: 'active',
      openingBalancePaise: 0,
      createdBy: actor.uid,
      deleted: false,
      clientCreatedAt: nowIso,
    },
    {
      id: 'demo_sc_03',
      projectId: 'demo_proj_mcp10',
      partyId: 'demo_p_raju',
      workType: 'pcc',
      description: 'Mahespur PCC Side Drain (Paid Ahead)',
      unit: 'm',
      currentRatePaise: 48000,
      rateHistory: [{ ratePaise: 48000, effectiveFrom: '2026-11-10', reason: 'Initial agreement' }],
      startDate: '2026-11-10',
      status: 'active',
      openingBalancePaise: -1500000,
      createdBy: actor.uid,
      deleted: false,
      clientCreatedAt: nowIso,
    },
    {
      id: 'demo_sc_04',
      projectId: 'demo_proj_dpb12',
      partyId: 'demo_p_kundan',
      workType: 'box_culvert',
      description: 'DPB12 Box Culvert Km 4.1 (Rate Revised)',
      unit: 'ft',
      currentRatePaise: 128000,
      rateHistory: [
        { ratePaise: 115000, effectiveFrom: '2026-10-15', reason: 'Original rate' },
        { ratePaise: 128000, effectiveFrom: '2026-11-15', reason: 'Deeper foundation revision' },
      ],
      startDate: '2026-10-15',
      status: 'active',
      openingBalancePaise: 0,
      createdBy: actor.uid,
      deleted: false,
      clientCreatedAt: nowIso,
    },
  ];
  for (const sc of subcontracts) {
    await saveSubcontract(actor, sc, null, 'Demo seed');
    created++;
  }

  const scEntries = [
    // Seraj: 80m, 620 bags issued - 12 returned = 608 bags => 7.6 bags/m (OUTLIER!)
    { id: 'demo_sce_1', date: '2026-12-02', fy, subcontractId: 'demo_sc_01', projectId: 'demo_proj_nh114a', partyId: 'demo_p_seraj', entryType: 'measurement' as const, fromChainageM: 1000, toChainageM: 1080, qtyScaled: 80000, unit: 'm' as const, ratePaiseApplied: 62000, amountPaise: 4960000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_sce_2', date: '2026-12-02', fy, subcontractId: 'demo_sc_01', projectId: 'demo_proj_nh114a', partyId: 'demo_p_seraj', entryType: 'material_issue' as const, materialId: 'demo_m_cem', materialName: 'Cement OPC 53 (50kg)', materialQtyScaled: 620000, unit: 'm' as const, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_sce_3', date: '2026-12-05', fy, subcontractId: 'demo_sc_01', projectId: 'demo_proj_nh114a', partyId: 'demo_p_seraj', entryType: 'material_return' as const, materialId: 'demo_m_cem', materialName: 'Cement OPC 53 (50kg)', materialQtyScaled: 12000, unit: 'm' as const, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    // Ramesh: 100m, 480 bags => 4.8 bags/m (benchmark!)
    { id: 'demo_sce_4', date: '2026-12-04', fy, subcontractId: 'demo_sc_02', projectId: 'demo_proj_nh114a', partyId: 'demo_p_ramesh_sc', entryType: 'measurement' as const, fromChainageM: 2000, toChainageM: 2100, qtyScaled: 100000, unit: 'm' as const, ratePaiseApplied: 60000, amountPaise: 6000000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_sce_5', date: '2026-12-04', fy, subcontractId: 'demo_sc_02', projectId: 'demo_proj_nh114a', partyId: 'demo_p_ramesh_sc', entryType: 'material_issue' as const, materialId: 'demo_m_cem', materialName: 'Cement OPC 53 (50kg)', materialQtyScaled: 480000, unit: 'm' as const, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    // Raju Yadav PCC: 150m earned ₹72,000 (paid ₹1,20,000 + ₹15,000 opening = PAID AHEAD!)
    { id: 'demo_sce_6', date: '2026-12-08', fy, subcontractId: 'demo_sc_03', projectId: 'demo_proj_mcp10', partyId: 'demo_p_raju', entryType: 'measurement' as const, fromChainageM: 100, toChainageM: 250, qtyScaled: 150000, unit: 'm' as const, ratePaiseApplied: 48000, amountPaise: 7200000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    // Kundan: 40ft @ old ₹1,150 + 50ft @ revised ₹1,280
    { id: 'demo_sce_7', date: '2026-11-10', fy, subcontractId: 'demo_sc_04', projectId: 'demo_proj_dpb12', partyId: 'demo_p_kundan', entryType: 'measurement' as const, fromChainageM: 4100, toChainageM: 4140, qtyScaled: 40000, unit: 'ft' as const, ratePaiseApplied: 115000, amountPaise: 4600000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_sce_8', date: '2026-12-14', fy, subcontractId: 'demo_sc_04', projectId: 'demo_proj_dpb12', partyId: 'demo_p_kundan', entryType: 'measurement' as const, fromChainageM: 4140, toChainageM: 4190, qtyScaled: 50000, unit: 'ft' as const, ratePaiseApplied: 128000, amountPaise: 6400000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
  ];
  for (const se of scEntries) {
    await saveSubcontractEntry(actor, settings, se);
    created++;
  }

  // 7. Cashbook Entries (incl. repair cash, Paid w/o slip, cross-project dup ₹60,000, handover, Cash Close variance)
  onProgress('5/10 Creating cashbook entries & cash close variance...');
  const cashData = [
    { id: 'demo_ce_1', date: '2026-12-01', holderId: 'demo_h_ramesh', entryType: 'topup' as const, amountPaise: 15000000, mode: 'upi' as const, category: 'Top-up', costBucket: 'transfer' as const, projectId: 'demo_proj_nh114a', particular: 'Weekly imprest topup from HO' },
    { id: 'demo_ce_2', date: '2026-12-02', holderId: 'demo_h_ho', entryType: 'payment' as const, amountPaise: 25000000, mode: 'bank' as const, category: 'Supplier', costBucket: 'material' as const, projectId: 'demo_proj_nh114a', partyId: 'demo_p_bish', particular: 'NEFT part payment against GSB slips' },
    { id: 'demo_ce_3', date: '2026-12-03', holderId: 'demo_h_ramesh', entryType: 'advance' as const, amountPaise: 4500000, mode: 'upi' as const, category: 'Subcontract', costBucket: 'subcontract' as const, projectId: 'demo_proj_nh114a', partyId: 'demo_p_seraj', subcontractId: 'demo_sc_01', particular: 'Advance for Guard Wall gang' },
    { id: 'demo_ce_4', date: '2026-12-05', holderId: 'demo_h_ho', entryType: 'payment' as const, amountPaise: 4500000, mode: 'upi' as const, category: 'Supplier', costBucket: 'material' as const, projectId: 'demo_proj_mcp10', partyId: 'demo_p_durga', particular: 'Advance paid — NO sand slips logged yet!' },
    { id: 'demo_ce_5', date: '2026-12-06', holderId: 'demo_h_ramesh', entryType: 'expense' as const, amountPaise: 840000, mode: 'cash' as const, category: 'Repair', costBucket: 'machine' as const, projectId: 'demo_proj_nh114a', particular: 'JCB 0963 hydraulic hose & oil filter repair' },
    { id: 'demo_ce_6', date: '2026-12-06', holderId: 'demo_h_plant', entryType: 'expense' as const, amountPaise: 485000, mode: 'cash' as const, category: 'Repair', costBucket: 'machine' as const, projectId: 'demo_proj_dpb12', particular: 'JCB 1184 bucket teeth welding & grease' },
    { id: 'demo_ce_7', date: '2026-12-08', holderId: 'demo_h_ho', entryType: 'advance' as const, amountPaise: 12000000, mode: 'upi' as const, category: 'Subcontract', costBucket: 'subcontract' as const, projectId: 'demo_proj_mcp10', partyId: 'demo_p_raju', subcontractId: 'demo_sc_03', particular: 'Advance for Mahespur PCC (Paid Ahead!)' },
    { id: 'demo_ce_8', date: '2026-12-10', holderId: 'demo_h_ho', entryType: 'payment' as const, amountPaise: 6000000, mode: 'upi' as const, category: 'Hire', costBucket: 'machine' as const, projectId: 'demo_proj_nh114a', partyId: 'demo_p_kamru', particular: 'Poclain hire advance (NH-114A)' },
    { id: 'demo_ce_9', date: '2026-12-11', holderId: 'demo_h_vikram', entryType: 'payment' as const, amountPaise: 6000000, mode: 'upi' as const, category: 'Hire', costBucket: 'machine' as const, projectId: 'demo_proj_dpb12', partyId: 'demo_p_kamru', particular: 'DUPLICATE: Same Rs 60,000 paid next day!' },
    { id: 'demo_ce_10', date: '2026-12-15', holderId: 'demo_h_vikram', entryType: 'advance' as const, amountPaise: 5000000, mode: 'cash' as const, category: 'Subcontract', costBucket: 'subcontract' as const, projectId: 'demo_proj_dpb12', partyId: 'demo_p_kundan', subcontractId: 'demo_sc_04', particular: 'Box culvert running advance' },
    { id: 'demo_ce_11', date: '2026-12-21', holderId: 'demo_h_ho', entryType: 'payment' as const, amountPaise: 3800000, mode: 'upi' as const, category: 'Subcontract', costBucket: 'subcontract' as const, projectId: 'demo_proj_nh114a', partyId: 'demo_p_ramesh_sc', subcontractId: 'demo_sc_02', particular: 'Guard wall weekly settlement' },
    { id: 'demo_ce_12', date: '2026-12-22', holderId: 'demo_h_ramesh', entryType: 'expense' as const, amountPaise: 720000, mode: 'cash' as const, category: 'Repair', costBucket: 'machine' as const, projectId: 'demo_proj_nh114a', particular: 'Tandem Roller 2207 battery replacement' },
    { id: 'demo_ce_13', date: '2026-12-23', holderId: 'demo_h_ramesh', entryType: 'expense' as const, amountPaise: 68000, mode: 'cash' as const, category: 'Tea/Nashta', costBucket: 'overhead' as const, projectId: 'demo_proj_nh114a', particular: 'Tea / Nashta for site crew' },
  ];
  for (const ce of cashData) {
    await saveCashEntry({
      entry: { ...ce, clientCreatedAt: nowIso },
      settings,
      actor,
      currentHolderBalancePaise: 100000000,
      duplicateMatchId: ce.id === 'demo_ce_9' ? 'demo_ce_8' : undefined,
    });
    created++;
  }

  await saveCashClose(actor, settings, {
    id: 'demo_cc_1',
    date: '2026-12-23',
    fy,
    holderId: 'demo_h_ramesh',
    holderName: 'Munshi Ramesh (NH-114A)',
    expectedPaise: 1845000,
    actualCountedPaise: 1660000,
    variancePaise: -185000, // -₹1,850 shortage!
    note: 'Cash shortage flagged during evening count',
    createdBy: actor.uid,
    deleted: false,
    clientCreatedAt: nowIso,
  });
  created++;

  // 8. Own-Staff Attendance (with variable daily khoraki!)
  onProgress('6/10 Creating own-staff attendance & diesel purchases...');
  const attBatch: AttendanceRecord[] = [
    { id: '2026-12-22_demo_p_st1_demo_proj_nh114a', date: '2026-12-22', fy, projectId: 'demo_proj_nh114a', personId: 'demo_p_st1', personName: 'Ramesh Sharma (Munshi)', status: 'P', dayUnits: 2, wageRatePaise: 60000, wageEarnedPaise: 60000, khorakiPaise: 20000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: '2026-12-22_demo_p_st2_demo_proj_nh114a', date: '2026-12-22', fy, projectId: 'demo_proj_nh114a', personId: 'demo_p_st2', personName: 'Manoj Oraon (JCB Op)', status: 'P', dayUnits: 2, wageRatePaise: 55000, wageEarnedPaise: 55000, khorakiPaise: 25000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: '2026-12-22_demo_p_lb1_demo_proj_nh114a', date: '2026-12-22', fy, projectId: 'demo_proj_nh114a', personId: 'demo_p_lb1', personName: 'Dinesh Tudu (Labour)', status: 'P', dayUnits: 2, wageRatePaise: 38000, wageEarnedPaise: 38000, khorakiPaise: 16000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: '2026-12-22_demo_p_st3_demo_proj_mcp10', date: '2026-12-22', fy, projectId: 'demo_proj_mcp10', personId: 'demo_p_st3', personName: 'Santosh Munda (Fiori Op)', status: 'P', dayUnits: 2, wageRatePaise: 55000, wageEarnedPaise: 55000, khorakiPaise: 23000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
  ];
  await saveAttendanceBatch(actor, settings, attBatch, new Map(), []);
  created += attBatch.length;

  // 9. Fuel Purchases
  const fuels = [
    { id: 'demo_fp_1', date: '2026-12-02', fy, projectId: 'demo_proj_nh114a', pumpPartyId: 'demo_p_parw', pumpName: 'Parween HP Fuel Pump', slipNo: 'HP-881', qtyMl: 500000, ratePaisePerL: 9450, amountPaise: 4725000, paymentType: 'credit' as const, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_fp_2', date: '2026-12-05', fy, projectId: 'demo_proj_dpb12', pumpPartyId: 'demo_p_shan', pumpName: 'Shanti IndianOil Pump', slipNo: 'IO-312', qtyMl: 600000, ratePaisePerL: 9480, amountPaise: 5688000, paymentType: 'credit' as const, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_fp_3', date: '2026-12-12', fy, projectId: 'demo_proj_mcp10', pumpPartyId: 'demo_p_parw', pumpName: 'Parween HP Fuel Pump', slipNo: 'HP-910', qtyMl: 300000, ratePaisePerL: 9420, amountPaise: 2826000, paymentType: 'credit' as const, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
  ];
  for (const fp of fuels) {
    await saveFuelPurchase(actor, settings, fp);
    created++;
  }

  // 10. Machine Logs (meter jump +0.5, rollback -2.0, diesel-on-0-hr, idle hired Poclain 3 days, Fiori!)
  onProgress('7/10 Creating fleet logs & meter-gap / theft flags...');
  const mLogs = [
    { id: 'demo_ml_1', date: '2026-12-17', fy, projectId: 'demo_proj_nh114a', assetId: 'demo_a_0963', assetCode: '0963', assetName: 'JCB 3DX #1', assetType: 'jcb' as const, status: 'working' as const, openReadingTenths: 12390, closeReadingTenths: 12455, runningMinutes: 390, dieselMl: 34000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    // +0.5 hr jump!
    { id: 'demo_ml_2', date: '2026-12-18', fy, projectId: 'demo_proj_nh114a', assetId: 'demo_a_0963', assetCode: '0963', assetName: 'JCB 3DX #1', assetType: 'jcb' as const, status: 'working' as const, openReadingTenths: 12460, closeReadingTenths: 12520, runningMinutes: 360, dieselMl: 32000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    // high L/hr JCB #2
    { id: 'demo_ml_3', date: '2026-12-19', fy, projectId: 'demo_proj_dpb12', assetId: 'demo_a_1184', assetCode: '1184', assetName: 'JCB 3DX #2', assetType: 'jcb' as const, status: 'working' as const, openReadingTenths: 8740, closeReadingTenths: 8800, runningMinutes: 360, dieselMl: 52000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    // -2.0 hr rollback!
    { id: 'demo_ml_4', date: '2026-12-20', fy, projectId: 'demo_proj_dpb12', assetId: 'demo_a_1184', assetCode: '1184', assetName: 'JCB 3DX #2', assetType: 'jcb' as const, status: 'working' as const, openReadingTenths: 8780, closeReadingTenths: 8835, runningMinutes: 330, dieselMl: 48000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    // Hired Poclain idle/breakdown 3 days (₹42,000 burn!)
    { id: 'demo_ml_5', date: '2026-12-19', fy, projectId: 'demo_proj_nh114a', assetId: 'demo_a_4410', assetCode: '4410', assetName: 'Poclain 210 (Hired)', assetType: 'poclain' as const, status: 'no_work' as const, openReadingTenths: 4120, closeReadingTenths: 4120, runningMinutes: 0, dieselMl: 0, hireBasis: 'day' as const, hireRatePaise: 1400000, hireAmountPaise: 1400000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_ml_6', date: '2026-12-20', fy, projectId: 'demo_proj_nh114a', assetId: 'demo_a_4410', assetCode: '4410', assetName: 'Poclain 210 (Hired)', assetType: 'poclain' as const, status: 'breakdown' as const, openReadingTenths: 4120, closeReadingTenths: 4120, runningMinutes: 0, dieselMl: 0, hireBasis: 'day' as const, hireRatePaise: 1400000, hireAmountPaise: 1400000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_ml_7', date: '2026-12-21', fy, projectId: 'demo_proj_nh114a', assetId: 'demo_a_4410', assetCode: '4410', assetName: 'Poclain 210 (Hired)', assetType: 'poclain' as const, status: 'no_work' as const, openReadingTenths: 4120, closeReadingTenths: 4120, runningMinutes: 0, dieselMl: 0, hireBasis: 'day' as const, hireRatePaise: 1400000, hireAmountPaise: 1400000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    // Diesel on 0 running hours!
    { id: 'demo_ml_8', date: '2026-12-21', fy, projectId: 'demo_proj_nh114a', assetId: 'demo_a_2207', assetCode: '2207', assetName: 'Tandem Roller HAMM', assetType: 'roller' as const, status: 'no_work' as const, openReadingTenths: 6152, closeReadingTenths: 6152, runningMinutes: 0, dieselMl: 35000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    // Fiori Mixer (trips × bags/trip!)
    { id: 'demo_ml_9', date: '2026-12-20', fy, projectId: 'demo_proj_mcp10', assetId: 'demo_a_7721', assetCode: '7721', assetName: 'Fiori Mixer', assetType: 'fiori' as const, status: 'working' as const, openReadingTenths: 9200, closeReadingTenths: 9260, runningMinutes: 360, dieselMl: 36000, fioriTrips: 14, fioriBagsPerTrip: 12, fioriCementBags: 168, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_ml_10', date: '2026-12-22', fy, projectId: 'demo_proj_dpb12', assetId: 'demo_a_5502', assetCode: '5502', assetName: 'Sensor Paver Vogele', assetType: 'paver' as const, status: 'working' as const, openReadingTenths: 5100, closeReadingTenths: 5175, runningMinutes: 450, dieselMl: 78000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
  ];
  for (const ml of mLogs) {
    await saveMachineLog(actor, settings, ml, []);
    created++;
  }

  // 11. Procurement (duplicate CH-4402 + duplicate vehicle+gross+date!)
  onProgress('8/10 Creating procurement, transfers, HMP & dispatch...');
  const procs = [
    { id: 'demo_po_1', date: '2026-12-05', fy, projectId: 'demo_proj_nh114a', partyId: 'demo_p_bish', partyName: 'Bishuchan Stone Crusher', materialId: 'demo_m_gsb', materialName: 'GSB Aggregate', challanOrRstNo: 'CH-4401', vehicleCode: '3104', grossKg: 38420, tareKg: 12180, netKg: 26240, qtyScaled: 26240, unit: 'MT', ratePaise: 71000, amountPaise: 1863040, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_po_2', date: '2026-12-07', fy, projectId: 'demo_proj_nh114a', partyId: 'demo_p_bish', partyName: 'Bishuchan Stone Crusher', materialId: 'demo_m_wmm', materialName: 'WMM Aggregate', challanOrRstNo: 'CH-4402', vehicleCode: '0963', grossKg: 39100, tareKg: 12200, netKg: 26900, qtyScaled: 26900, unit: 'MT', ratePaise: 78000, amountPaise: 2098200, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_po_3', date: '2026-12-08', fy, projectId: 'demo_proj_dpb12', partyId: 'demo_p_bish', partyName: 'Bishuchan Stone Crusher', materialId: 'demo_m_wmm', materialName: 'WMM Aggregate', challanOrRstNo: 'CH-4402', vehicleCode: '8829', grossKg: 38800, tareKg: 12100, netKg: 26700, qtyScaled: 26700, unit: 'MT', ratePaise: 78000, amountPaise: 2082600, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_po_4', date: '2026-12-16', fy, projectId: 'demo_proj_dpb12', partyId: 'demo_p_maha', partyName: 'Mahadev Aggregate Works', materialId: 'demo_m_chp', materialName: '10mm / 20mm Chips', challanOrRstNo: 'MA-118', vehicleCode: '3104', grossKg: 37500, tareKg: 12000, netKg: 25500, qtyScaled: 25500, unit: 'MT', ratePaise: 92000, amountPaise: 2346000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_po_5', date: '2026-12-16', fy, projectId: 'demo_proj_dpb12', partyId: 'demo_p_maha', partyName: 'Mahadev Aggregate Works', materialId: 'demo_m_chp', materialName: '10mm / 20mm Chips', challanOrRstNo: 'MA-119', vehicleCode: '3104', grossKg: 37500, tareKg: 12000, netKg: 25500, qtyScaled: 25500, unit: 'MT', ratePaise: 92000, amountPaise: 2346000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
    { id: 'demo_po_6', date: '2026-12-12', fy, projectId: 'demo_proj_mcp10', partyId: 'demo_p_jhc', partyName: 'Jharkhand Cement Depot', materialId: 'demo_m_cem', materialName: 'Cement OPC 53 (50kg)', challanOrRstNo: 'JC-550', qtyScaled: 500000, unit: 'bags', ratePaise: 37500, loadingPaise: 300000, amountPaise: 19050000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso },
  ];
  for (const po of procs) {
    await saveProcurement(actor, settings, po, po.id === 'demo_po_3' ? 'Duplicate challan CH-4402!' : undefined);
    created++;
  }

  // Stuck inter-site transfer (> 3 days in transit!)
  await createSiteTransfer(actor, {
    id: 'demo_tr_1',
    dateSent: '2026-12-10',
    fromProjectId: 'demo_proj_nh114a',
    fromSiteName: 'Hathgarh',
    toProjectId: 'demo_proj_mcp10',
    toSiteName: 'Mahespur Bazar',
    itemType: 'tool',
    itemName: 'MS Shuttering Plates (3x2 ft)',
    qtyScaled: 150000,
    unit: 'nos',
    status: 'sent',
    sentBy: actor.uid,
    deleted: false,
    clientCreatedAt: nowIso,
  });
  created++;

  // HMP logs (bitumen physical gap: 24 book vs 21 physical!)
  await saveHmpLog(actor, settings, {
    id: 'demo_hmp_1', date: '2026-12-17', fy, projectId: 'demo_proj_dpb12', mixType: 'BM',
    bitumenOpenDrums: 33, bitumenRecDrums: 0, bitumenUsedDrums: 9, bitumenUsedKg: 1600, bitumenCloseDrums: 24, physicalDrumCount: 24,
    aggUsedKg: 37500, mixProducedKg: 39100, batches: 43, plantMinutes: 375, breakdownMinutes: 0, plantDieselMl: 155000, burnerDieselMl: 230000,
    createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso,
  });
  await saveHmpLog(
    actor,
    settings,
    {
      id: 'demo_hmp_2', date: '2026-12-18', fy, projectId: 'demo_proj_dpb12', mixType: 'BC',
      bitumenOpenDrums: 24, bitumenRecDrums: 12, bitumenUsedDrums: 12, bitumenUsedKg: 2160, bitumenCloseDrums: 24, physicalDrumCount: 21,
      aggUsedKg: 35000, mixProducedKg: 37200, batches: 41, plantMinutes: 405, breakdownMinutes: 15, plantDieselMl: 170000, burnerDieselMl: 255000,
      createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso,
    },
    'Bitumen drum variance: book 24 vs physical 21 (-3 drums!)'
  );
  created += 2;

  await saveDispatchTrip(actor, settings, { id: 'demo_dt_1', date: '2026-12-17', fy, projectId: 'demo_proj_dpb12', vehicleCode: '3104', driverName: 'Raju', mixType: 'BM', plantOutTime: '08:20', siteInTime: '08:55', lengthMm: 300000, weightKg: 13400, dieselMl: 18000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso });
  await saveDispatchTrip(actor, settings, { id: 'demo_dt_2', date: '2026-12-18', fy, projectId: 'demo_proj_dpb12', vehicleCode: '8829', driverName: 'Mukesh', mixType: 'BC', plantOutTime: '09:30', siteInTime: '10:05', lengthMm: 430000, weightKg: 12600, dieselMl: 19000, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso });
  created += 2;

  // 12. BOQ, DPR, Extra Claims, RA Bills & Rent
  onProgress('9/10 Creating BOQ, DPR, Extra Claims & RA Bills...');
  await saveBoqItem(actor, { id: 'demo_boq_1', projectId: 'demo_proj_nh114a', code: 'BOQ-01', description: 'GSB Layer (Crushed Stone)', unit: 'cum', boqQtyScaled: 14500000, boqRatePaise: 165000, executedQtyScaled: 6200000, itemType: 'boq', createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso }, null);
  await saveBoqItem(actor, { id: 'demo_boq_2', projectId: 'demo_proj_dpb12', code: 'EXT-01', description: 'Hard Rock Excavation Km 4.2', unit: 'cum', boqQtyScaled: 0, boqRatePaise: 145000, executedQtyScaled: 420000, itemType: 'non_boq', reason: 'Unexpected rock strata approved verbally by AE', createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso }, null);
  await saveDprEntry(actor, settings, { id: 'demo_dpr_1', date: '2026-12-21', fy, projectId: 'demo_proj_dpb12', layerOrWork: 'BC Laying', fromChainageM: 2100, toChainageM: 2480, lengthMm: 380000, ownStaffCount: 7, hindrance: '30 min rain pause', createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso });
  await saveExtraClaim(actor, settings, { id: 'demo_ec_1', date: '2026-12-12', projectId: 'demo_proj_dpb12', description: 'Hard rock cutting Km 4.2 (80m)', askedBy: 'AE Dumka', estAmountPaise: 60900000, status: 'pending', createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso });
  await saveExtraClaim(actor, settings, { id: 'demo_ec_2', date: '2026-12-15', projectId: 'demo_proj_nh114a', description: 'Electric pole shifting support', askedBy: 'JE NH Div', estAmountPaise: 18500000, status: 'approved', createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso });
  created += 5;

  if (actor.role === 'owner' || actor.role === 'accountant') {
    onProgress('10/10 Creating RA Bills, Retention & Rent Contracts...');
    await saveRaBill(actor, settings, { id: 'demo_ra_1', projectId: 'demo_proj_nh114a', billNo: 'RA-01', billDate: '2026-10-10', fy, grossPaise: 1850000000, retentionPaise: 92500000, tdsPaise: 37000000, gstTdsPaise: 37000000, cessPaise: 18500000, otherDedPaise: 0, netPaise: 1665000000, receivedPaise: 1665000000, retentionReleaseDate: '2027-01-05', createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso }, null);
    await saveRaBill(actor, settings, { id: 'demo_ra_2', projectId: 'demo_proj_nh114a', billNo: 'RA-02', billDate: '2026-10-15', fy, grossPaise: 2200000000, retentionPaise: 110000000, tdsPaise: 44000000, gstTdsPaise: 44000000, cessPaise: 22000000, otherDedPaise: 0, netPaise: 1980000000, receivedPaise: 1500000000, retentionReleaseDate: '2027-04-15', createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso }, null);
    await saveRaBill(actor, settings, { id: 'demo_ra_3', projectId: 'demo_proj_dpb12', billNo: 'RA-01', billDate: '2026-11-10', fy, grossPaise: 950000000, retentionPaise: 47500000, tdsPaise: 19000000, gstTdsPaise: 19000000, cessPaise: 9500000, otherDedPaise: 0, netPaise: 855000000, receivedPaise: 500000000, retentionReleaseDate: '2027-05-10', createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso }, null);
    await saveRaBill(actor, settings, { id: 'demo_ra_4', projectId: 'demo_proj_mcp10', billNo: 'RA-01', billDate: '2026-12-12', fy, grossPaise: 620000000, retentionPaise: 31000000, tdsPaise: 12400000, gstTdsPaise: 12400000, cessPaise: 6200000, otherDedPaise: 0, netPaise: 558000000, receivedPaise: 0, retentionReleaseDate: '2027-06-12', createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso }, null);

    await saveRentContract(actor, { id: 'demo_rc_1', projectId: 'demo_proj_dpb12', landlordPartyId: 'demo_p_binod', landlordName: 'Binod Hansda (Landlord)', type: 'plant_land', label: 'HMP Plant Land', monthlyRentPaise: 1800000, startDate: '2026-04-01', active: true, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso });
    await saveRentDue(actor, settings, { id: 'demo_rd_1', contractId: 'demo_rc_1', projectId: 'demo_proj_dpb12', landlordPartyId: 'demo_p_binod', periodLabel: 'Dec 2026', dueDate: '2026-12-31', duePaise: 1800000, paidPaise: 0, createdBy: actor.uid, deleted: false, clientCreatedAt: nowIso }, 'HMP Plant Land');
    created += 6;
  }

  onProgress('Done! Demo company loaded.');
  return { created };
}
