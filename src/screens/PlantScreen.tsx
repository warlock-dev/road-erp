import React, { useState, useMemo } from 'react';
import {
  Package,
  Truck,
  ArrowLeftRight,
  Flame,
  Plus,
  Download,
  CheckCircle2,
  AlertTriangle,
  Table2,
  Copy,
  FileText,
} from 'lucide-react';
import {
  exportCementReport,
  exportHmpReport,
  exportProcurementReport,
} from '../lib/categoryExports';
import { findDuplicateChallanSlips } from '../lib/advancedAnalytics';
import { BulkEntryGridModal, type BulkGridColumn } from '../components/BulkEntryGridModal';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, fromPaise, toPaise } from '../lib/money';
import { formatDDMMYYYY, getFY, todayISO } from '../lib/dates';
import { newClientId } from '../lib/ids';
import { useStableDraftId } from '../lib/useStableDraftId';
import type {
  DispatchTrip,
  HmpLog,
  MixType,
  PaymentMode,
  Procurement,
  SiteTransfer,
  StockMovement,
} from '../lib/schema';
import {
  calcBitumenCloseDrums,
  calcBitumenCoverDays,
  calcCementFioriGap,
  calcDrumVariance,
  calcMaterialStockScaled,
  calcWeighbridgeNet,
  calcWeightAmountPaise,
  lengthToMm,
  mmToMetres,
} from '../lib/plantUtils';
import { formatQty, fromQtyScaled, toQtyScaled } from '../lib/subcontractUtils';
import { formatMinutesHHMM, hmToMinutes, toMl } from '../lib/fleetUtils';
import {
  confirmSiteTransfer,
  createSiteTransfer,
  saveDispatchTrip,
  saveHmpLog,
  saveProcurement,
  saveStockMovement,
} from '../lib/firestoreService';
import { exportToExcel, normalizeVehicleCode } from '../lib/excel';

type PlantTab = 'procurement' | 'stock' | 'hmp' | 'dispatch';

export function PlantScreen() {
  const {
    profile,
    settings,
    projects,
    parties,
    materials,
    assets,
    cashHolders,
    procurements,
    stockMovements,
    siteTransfers,
    hmpLogs,
    dispatchTrips,
    machineLogs,
    fuelPurchases,
    subcontractEntries,
    selectedProjectId,
  } = useApp();
  const { t } = useI18n();

  const [tab, setTab] = useState<PlantTab>('procurement');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const prcDraftId = useStableDraftId('prc');
  const [bulkMode, setBulkMode] = useState<'procurement' | 'dispatch' | null>(null);

  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(''), 4500);
  };

  // --- Procurement state ---
  const [pDate, setPDate] = useState(todayISO());
  const [pProject, setPProject] = useState(selectedProjectId || projects[0]?.id || '');
  const [pParty, setPParty] = useState('');
  const [pMat, setPMat] = useState('');
  const [pChallan, setPChallan] = useState('');
  const [pVehicle, setPVehicle] = useState('');
  const [pGross, setPGross] = useState('');
  const [pTare, setPTare] = useState('');
  const [pQty, setPQty] = useState('');
  const [pRate, setPRate] = useState('');
  const [pLoading, setPLoading] = useState('');
  const [pPaid, setPPaid] = useState('');
  const [pMode, setPMode] = useState<PaymentMode>('cash');
  const [pHolder, setPHolder] = useState(
    profile?.role === 'munshi' && profile.cashHolderId
      ? profile.cashHolderId
      : cashHolders[0]?.id || ''
  );
  const [pRemarks, setPRemarks] = useState('');

  // --- Stock & Transfer state ---
  const [trFrom, setTrFrom] = useState(selectedProjectId || projects[0]?.id || '');
  const [trTo, setTrTo] = useState(projects[1]?.id || '');
  const [trItemType, setTrItemType] = useState<'material' | 'tool'>('material');
  const [trMatId, setTrMatId] = useState('');
  const [trItemName, setTrItemName] = useState('');
  const [trQty, setTrQty] = useState('');
  const [trUnit, setTrUnit] = useState('nos');
  const [trRemarks, setTrRemarks] = useState('');

  // --- Physical count state ---
  const [physMatId, setPhysMatId] = useState('');
  const [physQty, setPhysQty] = useState('');

  // --- HMP log state (NO JMF!) ---
  const [hDate, setHDate] = useState(todayISO());
  const [hProject, setHProject] = useState(selectedProjectId || projects[0]?.id || '');
  const [hMix, setHMix] = useState<MixType>('BM');
  const [hOpenDr, setHOpenDr] = useState('');
  const [hRecDr, setHRecDr] = useState('');
  const [hUsedDr, setHUsedDr] = useState('');
  const [hUsedKg, setHUsedKg] = useState('');
  const [hPhysDr, setHPhysDr] = useState('');
  const [hAggKg, setHAggKg] = useState('');
  const [hMixKg, setHMixKg] = useState('');
  const [hBatches, setHBatches] = useState('');
  const [hRunH, setHRunH] = useState('');
  const [hRunM, setHRunM] = useState('');
  const [hBreakM, setHBreakM] = useState('');
  const [hPlantD, setHPlantD] = useState('');
  const [hBurnerD, setHBurnerD] = useState('');

  // --- Dispatch trip state ---
  const [dDate, setDDate] = useState(todayISO());
  const [dProject, setDProject] = useState(selectedProjectId || projects[0]?.id || '');
  const [dVehicle, setDVehicle] = useState('');
  const [dDriver, setDDriver] = useState('');
  const [dMix, setDMix] = useState<MixType>('BM');
  const [dOutTime, setDOutTime] = useState('09:00');
  const [dInTime, setDInTime] = useState('');
  const [dLen, setDLen] = useState('');
  const [dLenUnit, setDLenUnit] = useState<'m' | 'ft'>('m');
  const [dWidth, setDWidth] = useState('');
  const [dThick, setDThick] = useState('');
  const [dWeight, setDWeight] = useState('');
  const [dDiesel, setDDiesel] = useState('');

  const filtProc = procurements.filter((p) => !p.deleted && (!selectedProjectId || p.projectId === selectedProjectId));
  const filtMoves = stockMovements.filter((m) => !m.deleted && (!selectedProjectId || m.projectId === selectedProjectId));
  const filtHmp = hmpLogs.filter((h) => !h.deleted && (!selectedProjectId || h.projectId === selectedProjectId));
  const filtDispatch = dispatchTrips.filter((d) => !d.deleted && (!selectedProjectId || d.projectId === selectedProjectId));

  // Calculated Stock per Material
  const stockByMaterial = useMemo(() => {
    return materials.map((mat) => {
      const moves = filtMoves.filter((m) => m.materialId === mat.id);
      const stockScaled = calcMaterialStockScaled(moves);
      return { mat, stockScaled, moveCount: moves.length };
    });
  }, [materials, filtMoves]);

  // Cement vs Fiori cross-check
  const cementFioriCheck = useMemo(() => {
    const cementMat = materials.find((m) => m.category === 'cement');
    const cementOutBags = cementMat
      ? filtMoves
          .filter((m) => m.materialId === cementMat.id && m.direction === 'out')
          .reduce((s, m) => s + fromQtyScaled(m.qtyScaled), 0)
      : 0;
    const fioriBags = machineLogs
      .filter((l) => !l.deleted && (!selectedProjectId || l.projectId === selectedProjectId))
      .reduce((s, l) => s + (l.fioriCementBags || 0), 0);
    return {
      cementOutBags: Math.round(cementOutBags),
      fioriBags,
      gap: calcCementFioriGap(cementOutBags, fioriBags),
    };
  }, [materials, filtMoves, machineLogs, selectedProjectId]);

  // Bitumen Cover Days from actual HMP history
  const bitumenCover = useMemo(() => {
    const latest = filtHmp[0];
    if (!latest) return null;
    const recent = filtHmp.slice(0, 7).map((h) => h.bitumenUsedDrums);
    return {
      closingDrums: latest.bitumenCloseDrums,
      daysCover: calcBitumenCoverDays(latest.bitumenCloseDrums, recent),
    };
  }, [filtHmp]);

  // Live weighbridge net calculation
  const wbNet =
    pGross.trim() && pTare.trim()
      ? calcWeighbridgeNet(Number(pGross) || 0, Number(pTare) || 0).computedNetKg
      : 0;

  const handleSaveProcurement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !pProject || !pParty || !pMat) return;
    const mat = materials.find((m) => m.id === pMat);
    const party = parties.find((p) => p.id === pParty);
    if (!mat || !party) return;

    const grossKg = pGross.trim() ? Math.round(Number(pGross)) : undefined;
    const tareKg = pTare.trim() ? Math.round(Number(pTare)) : undefined;
    if (grossKg !== undefined && tareKg !== undefined && tareKg > grossKg) {
      window.alert('Tare weight cannot be greater than Gross weight.');
      return;
    }
    const netKg = grossKg !== undefined && tareKg !== undefined ? grossKg - tareKg : undefined;
    const qtyScaled = netKg !== undefined && netKg > 0 ? netKg * 1000 : toQtyScaled(pQty);
    const unit = netKg !== undefined && netKg > 0 ? 'kg' : mat.unit;
    const ratePaise = Math.max(0, toPaise(pRate));
    const loadingPaise = pLoading.trim() ? Math.max(0, toPaise(pLoading)) : 0;
    const baseAmt =
      netKg !== undefined && netKg > 0
        ? calcWeightAmountPaise(netKg, ratePaise) // crusher rate is per MT!
        : Math.round((qtyScaled * ratePaise) / 1000);
    const amountPaise = baseAmt + loadingPaise;

    if (qtyScaled <= 0) {
      window.alert('Enter gross/tare weights OR quantity > 0.');
      return;
    }

    const challan = pChallan.trim();
    const dup = challan
      ? procurements.find(
          (x) => !x.deleted && x.partyId === party.id && (x.challanOrRstNo || '').toLowerCase() === challan.toLowerCase()
        )
      : undefined;

    setBusy(true);
    try {
      const proc: Procurement = {
        id: prcDraftId.getId(),
        date: pDate,
        fy: getFY(pDate, settings.fyStartMonth),
        projectId: pProject,
        partyId: party.id,
        partyName: party.name,
        materialId: mat.id,
        materialName: mat.name,
        challanOrRstNo: challan || undefined,
        vehicleCode: pVehicle.trim() ? normalizeVehicleCode(pVehicle) : undefined,
        grossKg,
        tareKg,
        netKg,
        qtyScaled,
        unit,
        ratePaise,
        loadingPaise: loadingPaise || undefined,
        amountPaise,
        paidAmountPaise: pPaid.trim() ? Math.max(0, toPaise(pPaid)) : undefined,
        paymentMode: pPaid.trim() ? pMode : undefined,
        paidFromHolderId: pPaid.trim() && pHolder ? pHolder : undefined,
        remarks: pRemarks.trim() || undefined,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveProcurement(
        profile,
        settings,
        proc,
        dup ? `Duplicate challan/RST "${challan}" from ${party.name} (${formatDDMMYYYY(dup.date)})` : undefined
      );
      prcDraftId.rotate();
      setPChallan('');
      setPGross('');
      setPTare('');
      setPQty('');
      setPPaid('');
      setPRemarks('');
      flash(`Saved receipt: ${formatQty(qtyScaled, unit)} = ${formatINR(amountPaise)}${dup ? ' (Duplicate RST alert raised!)' : ''}`);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handlePhysicalAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !physMatId) return;
    if (!selectedProjectId) {
      window.alert('Select a specific Project in the top dropdown before posting a physical stock adjustment.');
      return;
    }
    const mat = materials.find((m) => m.id === physMatId);
    if (!mat) return;
    const projId = selectedProjectId;
    const bookScaled = stockByMaterial.find((s) => s.mat.id === mat.id)?.stockScaled || 0;
    const physScaled = toQtyScaled(physQty);
    const diffScaled = physScaled - bookScaled;
    if (diffScaled === 0) {
      flash('Physical count matches book stock exactly!');
      return;
    }
    setBusy(true);
    try {
      const move: StockMovement = {
        id: newClientId('sm'),
        date: todayISO(),
        fy: getFY(todayISO(), settings.fyStartMonth),
        projectId: projId,
        materialId: mat.id,
        materialName: mat.name,
        direction: 'adjust',
        qtyScaled: diffScaled,
        unit: mat.unit,
        refType: 'physical_count',
        refId: `phys_${todayISO()}`,
        remarks: `Physical count ${fromQtyScaled(physScaled)} vs book ${fromQtyScaled(bookScaled)} (var ${fromQtyScaled(diffScaled)})`,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveStockMovement(
        profile,
        settings,
        move,
        diffScaled < 0
          ? `Stock shortage on physical count: ${mat.name} short by ${Math.abs(fromQtyScaled(diffScaled))} ${mat.unit}`
          : undefined
      );
      setPhysQty('');
      flash(`Adjusted ${mat.name} by ${fromQtyScaled(diffScaled)} ${mat.unit} (logged in Audit Log).`);
    } finally {
      setBusy(false);
    }
  };

  const handleSendTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !trFrom || !trTo || trFrom === trTo) {
      window.alert('Select two different projects.');
      return;
    }
    const mat = materials.find((m) => m.id === trMatId);
    const itemName = trItemType === 'material' ? mat?.name || trItemName : trItemName.trim();
    const qtyScaled = toQtyScaled(trQty);
    if (!itemName || qtyScaled <= 0) return;

    setBusy(true);
    try {
      const tr: SiteTransfer = {
        id: newClientId('tr'),
        dateSent: todayISO(),
        fromProjectId: trFrom,
        fromSiteName: projects.find((p) => p.id === trFrom)?.name,
        toProjectId: trTo,
        toSiteName: projects.find((p) => p.id === trTo)?.name,
        itemType: trItemType,
        materialId: trItemType === 'material' ? mat?.id : undefined,
        itemName,
        qtyScaled,
        unit: trItemType === 'material' ? mat?.unit || trUnit : trUnit,
        status: 'sent',
        sentBy: profile.uid,
        remarks: trRemarks.trim() || undefined,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await createSiteTransfer(profile, tr, settings);
      setTrQty('');
      setTrItemName('');
      setTrRemarks('');
      flash('Transfer sent — awaiting destination site confirmation.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveHmp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !hProject) return;
    const open = Math.max(0, Math.round(Number(hOpenDr) || 0));
    const rec = Math.max(0, Math.round(Number(hRecDr) || 0));
    const used = Math.max(0, Math.round(Number(hUsedDr) || 0));
    const close = calcBitumenCloseDrums(open, rec, used);
    const phys = hPhysDr.trim() ? Math.max(0, Math.round(Number(hPhysDr))) : undefined;
    const variance = calcDrumVariance(close, phys);

    setBusy(true);
    try {
      const log: HmpLog = {
        id: newClientId('hmp'),
        date: hDate,
        fy: getFY(hDate, settings.fyStartMonth),
        projectId: hProject,
        mixType: hMix,
        bitumenOpenDrums: open,
        bitumenRecDrums: rec,
        bitumenUsedDrums: used,
        bitumenUsedKg: Math.max(0, Math.round(Number(hUsedKg) || 0)),
        bitumenCloseDrums: close,
        physicalDrumCount: phys,
        aggUsedKg: Math.max(0, Math.round(Number(hAggKg) || 0)),
        mixProducedKg: Math.max(0, Math.round(Number(hMixKg) || 0)),
        batches: Math.max(0, Math.round(Number(hBatches) || 0)),
        plantMinutes: hmToMinutes(hRunH, hRunM),
        breakdownMinutes: Math.max(0, Math.round(Number(hBreakM) || 0)),
        plantDieselMl: toMl(hPlantD),
        burnerDieselMl: toMl(hBurnerD),
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveHmpLog(
        profile,
        settings,
        log,
        variance !== null && variance !== 0
          ? `Bitumen drum variance on ${formatDDMMYYYY(hDate)}: book ${close} vs physical ${phys} (diff ${variance})`
          : undefined
      );
      setHOpenDr(String(close));
      setHRecDr('');
      setHUsedDr('');
      setHUsedKg('');
      setHPhysDr('');
      flash(`HMP log saved. Closing bitumen: ${close} drums${variance ? ` (Variance: ${variance} drums!)` : ''}`);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !dProject || !dVehicle.trim()) return;
    setBusy(true);
    try {
      const code = normalizeVehicleCode(dVehicle);
      const matchedAsset = assets.find((a) => a.code === code);
      const trip: DispatchTrip = {
        id: newClientId('dsp'),
        date: dDate,
        fy: getFY(dDate, settings.fyStartMonth),
        projectId: dProject,
        vehicleAssetId: matchedAsset?.id,
        vehicleCode: code,
        driverName: dDriver.trim() || undefined,
        mixType: dMix,
        plantOutTime: dOutTime,
        siteInTime: dInTime || undefined,
        lengthMm: dLen.trim() ? lengthToMm(dLen, dLenUnit) : undefined,
        widthMm: dWidth.trim() ? Math.round(Number(dWidth)) : undefined,
        thicknessMm: dThick.trim() ? Math.round(Number(dThick)) : undefined,
        weightKg: dWeight.trim() ? Math.round(Number(dWeight)) : undefined,
        dieselMl: dDiesel.trim() ? toMl(dDiesel) : undefined,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveDispatchTrip(profile, settings, trip);
      setDLen('');
      setDWeight('');
      setDDiesel('');
      flash(`Saved dispatch trip for ${code}.`);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExportAll = () => {
    exportToExcel(`plant-material-${todayISO()}.xlsx`, [
      {
        name: 'Procurements',
        rows: filtProc.map((p) => ({
          Date: formatDDMMYYYY(p.date),
          Supplier: p.partyName || '',
          Material: p.materialName || '',
          RST: p.challanOrRstNo || '',
          GrossKg: p.grossKg ?? '',
          TareKg: p.tareKg ?? '',
          NetKg: p.netKg ?? '',
          Qty: fromQtyScaled(p.qtyScaled),
          Unit: p.unit,
          Amount_INR: fromPaise(p.amountPaise),
        })),
      },
      {
        name: 'Stock Balance',
        rows: stockByMaterial.map((s) => ({
          Material: s.mat.name,
          Spec: s.mat.spec || '',
          Unit: s.mat.unit,
          Stock: fromQtyScaled(s.stockScaled),
        })),
      },
      {
        name: 'HMP Logs',
        rows: filtHmp.map((h) => ({
          Date: formatDDMMYYYY(h.date),
          Mix: h.mixType,
          OpenDrums: h.bitumenOpenDrums,
          RecDrums: h.bitumenRecDrums,
          UsedDrums: h.bitumenUsedDrums,
          CloseDrums: h.bitumenCloseDrums,
          Physical: h.physicalDrumCount ?? '',
          MixKg: h.mixProducedKg,
          Batches: h.batches,
        })),
      },
      {
        name: 'Dispatch Trips',
        rows: filtDispatch.map((d) => ({
          Date: formatDDMMYYYY(d.date),
          Vehicle: d.vehicleCode,
          Mix: d.mixType,
          Out: d.plantOutTime,
          In: d.siteInTime || '',
          Length_m: mmToMetres(d.lengthMm),
          Weight_kg: d.weightKg ?? '',
        })),
      },
    ]);
  };

  const dupSlipFlags = useMemo(
    () => findDuplicateChallanSlips(procurements, fuelPurchases),
    [procurements, fuelPurchases]
  );

  const copyLastHmpOpen = () => {
    const prev = hmpLogs
      .filter((h) => !h.deleted && (!hProject || h.projectId === hProject))
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (!prev) {
      flash('No previous HMP log found.');
      return;
    }
    const close = prev.physicalDrumCount ?? prev.bitumenCloseDrums;
    setHOpenDr(String(close));
    setHMix(prev.mixType);
    flash(`Pre-filled opening drums = ${close} (${prev.physicalDrumCount !== undefined ? 'physical' : 'book'} close of ${formatDDMMYYYY(prev.date)}).`);
  };

  const bulkProcCols: BulkGridColumn[] = useMemo(
    () => [
      { key: 'date', label: 'Date', type: 'date', width: '125px' },
      { key: 'partyId', label: 'Supplier', type: 'select', options: parties.map((p) => ({ value: p.id, label: p.name })), width: '150px' },
      { key: 'materialId', label: 'Material', type: 'select', options: materials.map((m) => ({ value: m.id, label: `${m.name} (${m.unit})` })), width: '150px' },
      { key: 'challanNo', label: 'Challan #', type: 'text', placeholder: 'CH-101' },
      { key: 'vehicle', label: 'Vehicle', type: 'text', placeholder: '0963' },
      { key: 'gross', label: 'Gross kg', type: 'number' },
      { key: 'tare', label: 'Tare kg', type: 'number' },
      { key: 'qty', label: 'Or Qty', type: 'number' },
      { key: 'rate', label: 'Rate ₹', type: 'number' },
    ],
    [parties, materials]
  );

  const bulkDispatchCols: BulkGridColumn[] = useMemo(
    () => [
      { key: 'date', label: 'Date', type: 'date', width: '125px' },
      { key: 'vehicle', label: 'Vehicle *', type: 'text', placeholder: '0963' },
      { key: 'mixType', label: 'Mix', type: 'select', options: [{ value: 'BM', label: 'BM' }, { value: 'BC', label: 'BC' }, { value: 'other', label: 'Other' }] },
      { key: 'outTime', label: 'Out Time', type: 'text', placeholder: '08:30' },
      { key: 'lengthM', label: 'Length (m)', type: 'number' },
      { key: 'weightKg', label: 'Wt (kg)', type: 'number' },
      { key: 'dieselL', label: 'Diesel (L)', type: 'number' },
    ],
    []
  );

  const handleBulkSave = async (rows: Array<Record<string, string>>): Promise<number> => {
    if (!profile) return 0;
    const projId = selectedProjectId || pProject || dProject || projects[0]?.id || '';
    if (!projId) throw new Error('Select a project first.');
    let saved = 0;

    if (bulkMode === 'procurement') {
      for (const r of rows) {
        if (!r.partyId || !r.materialId) continue;
        const party = parties.find((p) => p.id === r.partyId);
        const mat = materials.find((m) => m.id === r.materialId);
        if (!party || !mat) continue;
        const dt = r.date || todayISO();
        const gross = Math.round(Number(r.gross) || 0);
        const tare = Math.round(Number(r.tare) || 0);
        const wb = gross > 0 && tare >= 0 ? calcWeighbridgeNet(gross, tare) : null;
        const netKg = wb && wb.computedNetKg > 0 ? wb.computedNetKg : 0;
        const ratePaise = toPaise(r.rate || '0');
        // Standardize weighbridge qty to kg * 1000 (matches handleSaveProcurement — prevents 1000x mismatch!)
        const qtyScaledVal = netKg > 0 ? netKg * 1000 : toQtyScaled(r.qty || '0');
        if (qtyScaledVal <= 0 || ratePaise <= 0) continue;
        const amt = netKg > 0 ? calcWeightAmountPaise(netKg, ratePaise) : Math.round((Number(r.qty) || 0) * ratePaise);
        const proc: Procurement = {
          id: newClientId('proc'),
          date: dt,
          fy: getFY(dt, settings.fyStartMonth),
          projectId: projId,
          partyId: party.id,
          partyName: party.name,
          materialId: mat.id,
          materialName: mat.name,
          unit: netKg > 0 ? 'kg' : mat.unit,
          challanOrRstNo: r.challanNo?.trim() || undefined,
          vehicleCode: r.vehicle ? normalizeVehicleCode(r.vehicle) : undefined,
          grossKg: gross || undefined,
          tareKg: tare || undefined,
          netKg: netKg || undefined,
          qtyScaled: qtyScaledVal,
          ratePaise,
          loadingPaise: 0,
          amountPaise: amt,
          paidAmountPaise: 0,
          createdBy: profile.uid,
          deleted: false,
          clientCreatedAt: new Date().toISOString(),
        };
        await saveProcurement(profile, settings, proc);
        saved++;
      }
      if (saved > 0) flash(`Bulk saved ${saved} weighbridge / procurement slip(s)!`);
    } else if (bulkMode === 'dispatch') {
      for (const r of rows) {
        if (!r.vehicle?.trim()) continue;
        const dt = r.date || todayISO();
        const code = normalizeVehicleCode(r.vehicle);
        const trip: DispatchTrip = {
          id: newClientId('dsp'),
          date: dt,
          fy: getFY(dt, settings.fyStartMonth),
          projectId: projId,
          vehicleCode: code,
          mixType: (r.mixType as MixType) || 'BM',
          plantOutTime: r.outTime || '08:00',
          lengthMm: r.lengthM ? lengthToMm(r.lengthM, 'm') : undefined,
          weightKg: r.weightKg ? Math.round(Number(r.weightKg)) : undefined,
          dieselMl: r.dieselL ? toMl(r.dieselL) : undefined,
          createdBy: profile.uid,
          deleted: false,
          clientCreatedAt: new Date().toISOString(),
        };
        await saveDispatchTrip(profile, settings, trip);
        saved++;
      }
      if (saved > 0) flash(`Bulk saved ${saved} dispatch trip(s)!`);
    }
    return saved;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('plant')}</h1>
          <p className="text-xs text-slate-500">
            Crusher weighbridge auto-calc, calculated stock ledger, 2-step transfers, HMP (no JMF) &amp; length-first dispatch trips.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {profile?.role !== 'plant' && (
            <button type="button" onClick={() => setBulkMode('procurement')} className="btn-primary">
              <Table2 className="h-4 w-4" /> Bulk Slips
            </button>
          )}
          <button type="button" onClick={() => setBulkMode('dispatch')} className="btn-secondary">
            <Table2 className="h-4 w-4" /> Bulk Dispatch
          </button>
          <button type="button" onClick={handleExportAll} className="btn-secondary">
            <Download className="h-4 w-4" />
            {t('exportExcel')}
          </button>
          <button
            type="button"
            onClick={() => {
              const f = {
                companyName: settings.companyName,
                projectLabel: selectedProjectId ? projects.find((p) => p.id === selectedProjectId)?.name || 'Project' : 'All Projects',
                projectId: selectedProjectId,
                fromDate: '',
                toDate: todayISO(),
              };
              if (tab === 'hmp') exportHmpReport('pdf', f, hmpLogs);
              else if (tab === 'stock') exportCementReport('pdf', f, procurements, subcontractEntries, machineLogs, parties);
              else exportProcurementReport('pdf', f, procurements);
            }}
            className="btn-secondary"
          >
            <FileText className="h-4 w-4" /> PDF
          </button>
        </div>
      </div>

      {/* #12 Duplicate Challan & Weighbridge Slip Warnings */}
      {dupSlipFlags.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
          <div className="flex items-center gap-1.5 font-bold">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Duplicate Challan / Weighbridge Slips Detected ({dupSlipFlags.length})
          </div>
          {dupSlipFlags.slice(0, 4).map((f) => (
            <div key={`${f.kind}_${f.key}`} className="text-[11px]">
              • <b>{f.key}</b> — {f.detail}
            </div>
          ))}
        </div>
      )}

      {/* Top quick control strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="card p-3">
          <div className="text-[11px] text-slate-500">Bitumen Cover</div>
          <div className="text-base font-bold text-slate-900">
            {bitumenCover ? `${bitumenCover.closingDrums} drums (${bitumenCover.daysCover ?? '—'} days)` : 'No HMP logs'}
          </div>
        </div>
        <div className={`card p-3 ${Math.abs(cementFioriCheck.gap) > 0 ? 'border-amber-300 bg-amber-50' : ''}`}>
          <div className="text-[11px] text-slate-500">Cement Out vs Fiori Bags</div>
          <div className="text-base font-bold text-slate-900">
            {cementFioriCheck.cementOutBags} vs {cementFioriCheck.fioriBags} (gap {cementFioriCheck.gap})
          </div>
        </div>
        <div className="card col-span-2 p-3 sm:col-span-1">
          <div className="text-[11px] text-slate-500">Pending Transfers</div>
          <div className="text-base font-bold text-orange-700">
            {siteTransfers.filter((tr) => !tr.deleted && tr.status === 'sent').length} in transit
          </div>
        </div>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          {msg}
        </div>
      )}

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[
          { key: 'procurement', label: 'Crusher & Receipts', icon: <Package className="h-4 w-4" /> },
          { key: 'stock', label: 'Stock & Transfers', icon: <ArrowLeftRight className="h-4 w-4" /> },
          { key: 'hmp', label: 'Hot Mix Plant', icon: <Flame className="h-4 w-4" /> },
          { key: 'dispatch', label: 'Dispatch Trips', icon: <Truck className="h-4 w-4" /> },
        ].map((tb) => (
          <button
            key={tb.key}
            type="button"
            onClick={() => setTab(tb.key as PlantTab)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
              tab === tb.key ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            {tb.icon}
            {tb.label}
          </button>
        ))}
      </div>

      {/* TAB 1: PROCUREMENT */}
      {tab === 'procurement' && (
        <div className="space-y-4">
          {profile?.role === 'plant' ? (
            <div className="card bg-amber-50 p-4 text-xs font-medium text-amber-900">
              Material procurement receipts are entered by <b>Store</b>, <b>Munshi</b>, <b>Accountant</b>, or <b>Owner</b>. You can view all receipts below.
            </div>
          ) : (
          <form onSubmit={handleSaveProcurement} className="card space-y-3">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <input type="date" value={pDate} onChange={(e) => setPDate(e.target.value)} required className="input-field" />
              <select value={pProject} onChange={(e) => setPProject(e.target.value)} required className="input-field">
                <option value="">Project *</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select value={pParty} onChange={(e) => setPParty(e.target.value)} required className="input-field">
                <option value="">Supplier *</option>
                {parties.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.type})</option>)}
              </select>
              <select value={pMat} onChange={(e) => setPMat(e.target.value)} required className="input-field">
                <option value="">Material *</option>
                {materials.map((m) => <option key={m.id} value={m.id}>{m.name} {m.spec ? `(${m.spec})` : ''}</option>)}
              </select>
              <input value={pChallan} onChange={(e) => setPChallan(e.target.value)} placeholder="Challan / RST Slip No" className="input-field" />
              <input value={pVehicle} onChange={(e) => setPVehicle(e.target.value)} placeholder="Vehicle (e.g. O963)" className="input-field" />
              <input value={pGross} onChange={(e) => setPGross(e.target.value)} inputMode="numeric" placeholder="Gross kg (opt)" className="input-field" />
              <input value={pTare} onChange={(e) => setPTare(e.target.value)} inputMode="numeric" placeholder="Tare kg (opt)" className="input-field" />
              {wbNet > 0 ? (
                <div className="flex items-center rounded-xl bg-emerald-50 px-3 text-xs font-bold text-emerald-800">
                  Net: {wbNet} kg ({(wbNet / 1000).toFixed(3)} MT)
                </div>
              ) : (
                <input value={pQty} onChange={(e) => setPQty(e.target.value)} inputMode="decimal" placeholder="Or Qty (bags/trips)" className="input-field" />
              )}
              <input value={pRate} onChange={(e) => setPRate(e.target.value)} inputMode="decimal" required placeholder="Rate (₹/MT or unit) *" className="input-field" />
              <input value={pLoading} onChange={(e) => setPLoading(e.target.value)} inputMode="decimal" placeholder="Loading ₹ (opt)" className="input-field" />
              <input value={pPaid} onChange={(e) => setPPaid(e.target.value)} inputMode="decimal" placeholder="Paid Now ₹ (opt)" className="input-field" />
            </div>
            {pPaid.trim() && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <select value={pMode} onChange={(e) => setPMode(e.target.value as PaymentMode)} className="input-field">
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank">Bank</option>
                  <option value="cheque">Cheque</option>
                </select>
                <select value={pHolder} onChange={(e) => setPHolder(e.target.value)} className="input-field">
                  <option value="">Cash Holder</option>
                  {cashHolders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                </select>
              </div>
            )}
            <div className="flex justify-end">
              <button type="submit" disabled={busy} className="btn-primary">
                <Plus className="h-4 w-4" />
                Save Receipt
              </button>
            </div>
          </form>
          )}

          <div className="card divide-y divide-slate-100 p-0 text-xs">
            {filtProc.length === 0 ? (
              <div className="p-6 text-center text-slate-400">{t('noRecords')}</div>
            ) : (
              filtProc.slice(0, 60).map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {p.materialName} — {p.partyName} {p.challanOrRstNo ? `(RST ${p.challanOrRstNo})` : ''}
                    </div>
                    <div className="text-slate-500">
                      {formatDDMMYYYY(p.date)} · {formatQty(p.qtyScaled, p.unit)}
                      {p.netKg ? ` (Gross ${p.grossKg} − Tare ${p.tareKg})` : ''}
                      {p.vehicleCode ? ` · Veh ${p.vehicleCode}` : ''}
                    </div>
                  </div>
                  <div className="text-right font-bold text-slate-900">{formatINR(p.amountPaise)}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: STOCK & TWO-STEP TRANSFERS */}
      {tab === 'stock' && (
        <div className="space-y-4">
          <div className="card overflow-hidden p-0">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-bold">
              Calculated Stock Ledger (Never Overwritten)
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {stockByMaterial.map((s) => (
                <div key={s.mat.id} className={`flex items-center justify-between px-4 py-2.5 ${s.stockScaled < 0 ? 'bg-rose-50' : ''}`}>
                  <div>
                    <div className="font-semibold text-slate-900">
                      {s.mat.name} {s.mat.spec ? `(${s.mat.spec})` : ''}
                    </div>
                    <div className="text-slate-400">{s.mat.category} · {s.moveCount} movement(s)</div>
                  </div>
                  <div className={`text-sm font-bold ${s.stockScaled < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                    {formatQty(s.stockScaled, s.mat.unit)}
                    {s.stockScaled < 0 && <AlertTriangle className="ml-1 inline h-3.5 w-3.5" />}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handlePhysicalAdjust} className="card grid grid-cols-1 gap-2 sm:grid-cols-4">
            <div className="text-xs font-bold text-slate-700 sm:col-span-4">Physical Count Check (flags shortage automatically)</div>
            <select value={physMatId} onChange={(e) => setPhysMatId(e.target.value)} required className="input-field sm:col-span-2">
              <option value="">Select Material *</option>
              {materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}
            </select>
            <input value={physQty} onChange={(e) => setPhysQty(e.target.value)} inputMode="decimal" required placeholder="Physical count" className="input-field" />
            <button type="submit" disabled={busy} className="btn-secondary">Post Adjustment</button>
          </form>

          <form onSubmit={handleSendTransfer} className="card grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="col-span-2 text-xs font-bold text-slate-700 sm:col-span-4">Send Inter-Site Transfer (Materials or Tools/Shuttering)</div>
            <select value={trFrom} onChange={(e) => setTrFrom(e.target.value)} required className="input-field">
              <option value="">From Project *</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={trTo} onChange={(e) => setTrTo(e.target.value)} required className="input-field">
              <option value="">To Project *</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={trItemType} onChange={(e) => setTrItemType(e.target.value as 'material' | 'tool')} className="input-field">
              <option value="material">Material</option>
              <option value="tool">Tool / Shuttering</option>
            </select>
            {trItemType === 'material' ? (
              <select value={trMatId} onChange={(e) => setTrMatId(e.target.value)} required className="input-field">
                <option value="">Material *</option>
                {materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}
              </select>
            ) : (
              <input value={trItemName} onChange={(e) => setTrItemName(e.target.value)} required placeholder="Tool / Shuttering name *" className="input-field" />
            )}
            <input value={trQty} onChange={(e) => setTrQty(e.target.value)} inputMode="decimal" required placeholder="Qty *" className="input-field" />
            <input value={trUnit} onChange={(e) => setTrUnit(e.target.value)} placeholder="Unit" className="input-field" />
            <input value={trRemarks} onChange={(e) => setTrRemarks(e.target.value)} placeholder="Remarks" className="input-field" />
            <button type="submit" disabled={busy} className="btn-primary">Send Transfer</button>
          </form>

          <div className="card divide-y divide-slate-100 p-0 text-xs">
            {siteTransfers.filter((tr) => !tr.deleted).map((tr) => (
              <div key={tr.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div>
                  <div className="font-semibold text-slate-900">
                    {tr.itemName} — {formatQty(tr.qtyScaled, tr.unit)} ({tr.fromSiteName || tr.fromProjectId} → {tr.toSiteName || tr.toProjectId})
                  </div>
                  <div className="text-slate-500">Sent {formatDDMMYYYY(tr.dateSent)} · {tr.status.toUpperCase()}</div>
                </div>
                {tr.status === 'sent' &&
                  (profile?.role !== 'munshi' || profile.projectIds.includes(tr.toProjectId)) && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await confirmSiteTransfer(profile!, tr, 'confirmed', todayISO(), settings);
                          flash('Transfer confirmed.');
                        } catch (err) {
                          window.alert(err instanceof Error ? err.message : 'Confirm failed');
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white"
                    >
                      Confirm Receipt
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await confirmSiteTransfer(profile!, tr, 'disputed', todayISO(), settings);
                          flash('Transfer marked disputed.');
                        } catch (err) {
                          window.alert(err instanceof Error ? err.message : 'Update failed');
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="rounded-lg bg-rose-100 px-2.5 py-1 font-semibold text-rose-700"
                    >
                      Dispute
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: HOT MIX PLANT (NO JMF) */}
      {tab === 'hmp' && (
        <div className="space-y-4">
          {profile?.role === 'munshi' ? (
            <div className="card bg-amber-50 p-4 text-xs font-medium text-amber-900">
              Hot Mix Plant logs are entered by <b>Plant in-charge</b>, <b>Store</b>, <b>Accountant</b>, or <b>Owner</b>. You can view all logs below.
            </div>
          ) : (
          <form onSubmit={handleSaveHmp} className="card grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="col-span-2 flex items-center justify-between sm:col-span-4">
              <span className="text-xs font-bold text-slate-700">Hot Mix Plant Daily Log (No JMF)</span>
              <button type="button" onClick={copyLastHmpOpen} className="btn-secondary !py-1 !text-[11px]">
                <Copy className="h-3.5 w-3.5" /> Same Open Drums as Yesterday
              </button>
            </div>
            <input type="date" value={hDate} onChange={(e) => setHDate(e.target.value)} required className="input-field" />
            <select value={hProject} onChange={(e) => setHProject(e.target.value)} required className="input-field">
              <option value="">Project *</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={hMix} onChange={(e) => setHMix(e.target.value as MixType)} className="input-field">
              <option value="BM">BM</option>
              <option value="BC">BC</option>
              <option value="other">Other</option>
            </select>
            <input value={hBatches} onChange={(e) => setHBatches(e.target.value)} inputMode="numeric" placeholder="Batches" className="input-field" />
            <input value={hOpenDr} onChange={(e) => setHOpenDr(e.target.value)} inputMode="numeric" placeholder="Open Drums" className="input-field" />
            <input value={hRecDr} onChange={(e) => setHRecDr(e.target.value)} inputMode="numeric" placeholder="Received Drums" className="input-field" />
            <input value={hUsedDr} onChange={(e) => setHUsedDr(e.target.value)} inputMode="numeric" placeholder="Used Drums" className="input-field" />
            <input value={hPhysDr} onChange={(e) => setHPhysDr(e.target.value)} inputMode="numeric" placeholder="Physical Count (opt)" className="input-field" />
            <input value={hUsedKg} onChange={(e) => setHUsedKg(e.target.value)} inputMode="numeric" placeholder="Bitumen Used kg" className="input-field" />
            <input value={hAggKg} onChange={(e) => setHAggKg(e.target.value)} inputMode="numeric" placeholder="Aggregates Used kg" className="input-field" />
            <input value={hMixKg} onChange={(e) => setHMixKg(e.target.value)} inputMode="numeric" placeholder="Mix Produced kg" className="input-field" />
            <input value={hRunH} onChange={(e) => setHRunH(e.target.value)} inputMode="numeric" placeholder="Plant Run Hrs" className="input-field" />
            <input value={hRunM} onChange={(e) => setHRunM(e.target.value)} inputMode="numeric" placeholder="Plant Run Mins" className="input-field" />
            <input value={hBreakM} onChange={(e) => setHBreakM(e.target.value)} inputMode="numeric" placeholder="Breakdown Mins" className="input-field" />
            <input value={hPlantD} onChange={(e) => setHPlantD(e.target.value)} inputMode="decimal" placeholder="Plant Diesel (L)" className="input-field" />
            <input value={hBurnerD} onChange={(e) => setHBurnerD(e.target.value)} inputMode="decimal" placeholder="Burner Diesel (L)" className="input-field" />
            <div className="col-span-2 flex items-center justify-between sm:col-span-4">
              <span className="text-xs font-bold text-slate-700">
                Calc Closing: {calcBitumenCloseDrums(Number(hOpenDr), Number(hRecDr), Number(hUsedDr))} drums (No JMF calculations)
              </span>
              <button type="submit" disabled={busy} className="btn-primary">Save HMP Log</button>
            </div>
          </form>
          )}

          <div className="card overflow-hidden p-0 text-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b bg-slate-50 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Mix</th>
                    <th className="px-3 py-2 text-right">Open/Rec/Used/Close</th>
                    <th className="px-3 py-2 text-right">Physical</th>
                    <th className="px-3 py-2 text-right">Mix (MT)</th>
                    <th className="px-3 py-2 text-right">Batches</th>
                    <th className="px-3 py-2 text-right">Run HH:MM</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtHmp.map((h) => (
                    <tr key={h.id}>
                      <td className="px-3 py-2">{formatDDMMYYYY(h.date)}</td>
                      <td className="px-3 py-2 font-bold">{h.mixType}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {h.bitumenOpenDrums} / {h.bitumenRecDrums} / {h.bitumenUsedDrums} / <b>{h.bitumenCloseDrums}</b>
                      </td>
                      <td className="px-3 py-2 text-right">{h.physicalDrumCount ?? '—'}</td>
                      <td className="px-3 py-2 text-right">{(h.mixProducedKg / 1000).toFixed(2)}</td>
                      <td className="px-3 py-2 text-right">{h.batches}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatMinutesHHMM(h.plantMinutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: DISPATCH TRIPS */}
      {tab === 'dispatch' && (
        <div className="space-y-4">
          <form onSubmit={handleSaveDispatch} className="card grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <input type="date" value={dDate} onChange={(e) => setDDate(e.target.value)} required className="input-field" />
            <select value={dProject} onChange={(e) => setDProject(e.target.value)} required className="input-field">
              <option value="">Project *</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input value={dVehicle} onChange={(e) => setDVehicle(e.target.value)} required placeholder="Vehicle (e.g. O963) *" className="input-field" />
            <select value={dMix} onChange={(e) => setDMix(e.target.value as MixType)} className="input-field">
              <option value="BM">BM</option>
              <option value="BC">BC</option>
              <option value="other">Other</option>
            </select>
            <input type="time" value={dOutTime} onChange={(e) => setDOutTime(e.target.value)} required className="input-field" />
            <input type="time" value={dInTime} onChange={(e) => setDInTime(e.target.value)} className="input-field" />
            <div className="flex gap-1">
              <input value={dLen} onChange={(e) => setDLen(e.target.value)} inputMode="decimal" placeholder="Length laid" className="input-field" />
              <select value={dLenUnit} onChange={(e) => setDLenUnit(e.target.value as 'm' | 'ft')} className="input-field w-16 px-1">
                <option value="m">m</option>
                <option value="ft">ft</option>
              </select>
            </div>
            <input value={dDriver} onChange={(e) => setDDriver(e.target.value)} placeholder="Driver (opt)" className="input-field" />
            <input value={dWidth} onChange={(e) => setDWidth(e.target.value)} inputMode="numeric" placeholder="Width mm (opt)" className="input-field" />
            <input value={dThick} onChange={(e) => setDThick(e.target.value)} inputMode="numeric" placeholder="Thick mm (opt)" className="input-field" />
            <input value={dWeight} onChange={(e) => setDWeight(e.target.value)} inputMode="numeric" placeholder="Weight kg (opt)" className="input-field" />
            <input value={dDiesel} onChange={(e) => setDDiesel(e.target.value)} inputMode="decimal" placeholder="Diesel L (opt)" className="input-field" />
            <div className="col-span-2 flex justify-end sm:col-span-4">
              <button type="submit" disabled={busy} className="btn-primary">Save Trip</button>
            </div>
          </form>

          <div className="card divide-y divide-slate-100 p-0 text-xs">
            {filtDispatch.map((d) => (
              <div key={d.id} className="flex items-center justify-between px-4 py-2.5">
                <div>
                  <div className="font-semibold text-slate-900">
                    {d.vehicleCode} · {d.mixType} · Out {d.plantOutTime}{d.siteInTime ? ` → In ${d.siteInTime}` : ''}
                  </div>
                  <div className="text-slate-500">
                    {formatDDMMYYYY(d.date)} {d.driverName ? `· ${d.driverName}` : ''}
                  </div>
                </div>
                <div className="text-right font-bold text-orange-700">
                  {d.lengthMm ? `${mmToMetres(d.lengthMm)} m laid` : '—'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <BulkEntryGridModal
        open={bulkMode !== null}
        title={bulkMode === 'procurement' ? 'Bulk Weighbridge / Procurement Slips' : 'Bulk Dispatch Trips Grid'}
        columns={bulkMode === 'procurement' ? bulkProcCols : bulkDispatchCols}
        defaultRow={(): Record<string, string> =>
          bulkMode === 'procurement'
            ? { date: todayISO(), partyId: '', materialId: '', challanNo: '', vehicle: '', gross: '', tare: '', qty: '', rate: '' }
            : { date: todayISO(), vehicle: '', mixType: 'BM', outTime: '08:00', lengthM: '', weightKg: '', dieselL: '' }
        }
        onSave={handleBulkSave}
        onClose={() => setBulkMode(null)}
      />
    </div>
  );
}
