import React, { useState, useMemo } from 'react';
import {
  Fuel,
  Truck,
  Plus,
  Download,
  FileText,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Table2,
  ShieldAlert,
} from 'lucide-react';
import {
  computeMachinePnL,
  computeTankDipGap,
  detectDieselOnZeroHours,
  detectMeterGaps,
} from '../lib/advancedAnalytics';
import { BulkEntryGridModal, type BulkGridColumn } from '../components/BulkEntryGridModal';
import { UndoToast } from '../components/UndoToast';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, formatINRPdf, fromPaise, toPaise } from '../lib/money';
import { formatDDMMYYYY, getFY, todayISO } from '../lib/dates';
import { newClientId } from '../lib/ids';
import { useStableDraftId } from '../lib/useStableDraftId';
import {
  MACHINE_STATUSES,
  type AlertEntry,
  type FuelPurchase,
  type MachineLog,
  type MachineStatus,
} from '../lib/schema';
import {
  calcBalanceMinutes,
  calcFioriBags,
  calcFuelAmountPaise,
  calcHireAmountPaise,
  calcLitresPerHour,
  formatLitres,
  formatMinutesHHMM,
  formatSignedMinutesHHMM,
  fromMl,
  fromReadingTenths,
  hmToMinutes,
  isHighFuelBurn,
  meterTenthsToMinutes,
  readingsOverlap,
  toMl,
  toReadingTenths,
} from '../lib/fleetUtils';
import {
  saveFuelPurchase,
  saveMachineLog,
  softDeleteFuelPurchase,
  softDeleteMachineLog,
  restoreSoftDeletedDoc,
  type TrashCollectionKey,
} from '../lib/firestoreService';
import { exportToExcel, exportToPDF } from '../lib/excel';

export function FleetScreen() {
  const {
    profile,
    settings,
    projects,
    parties,
    assets,
    cashHolders,
    fuelPurchases,
    machineLogs,
    cashEntries,
    selectedProjectId,
  } = useApp();
  const { t } = useI18n();

  const [tab, setTab] = useState<'machines' | 'diesel' | 'summary'>('machines');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const fpDraftId = useStableDraftId('fp');
  const mlDraftId = useStableDraftId('ml');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [dipInput, setDipInput] = useState(() => {
    try { return localStorage.getItem('road_erp_tank_dip_l') || ''; } catch { return ''; }
  });
  const [undoItem, setUndoItem] = useState<{ col: TrashCollectionKey; id: string; label: string } | null>(null);

  // Machine log form state
  const [mDate, setMDate] = useState(todayISO());
  const [mProject, setMProject] = useState(selectedProjectId || projects[0]?.id || '');
  const [mAssetId, setMAssetId] = useState(assets[0]?.id || '');
  const [mStatus, setMStatus] = useState<MachineStatus>('working');
  const [mOpen, setMOpen] = useState('');
  const [mClose, setMClose] = useState('');
  const [mHrs, setMHrs] = useState('');
  const [mMins, setMMins] = useState('');
  const [mDiesel, setMDiesel] = useState('');
  const [mOperator, setMOperator] = useState('');
  const [mRemarks, setMRemarks] = useState('');
  // Fiori fields
  const [fTrips, setFTrips] = useState('');
  const [fBagsPerTrip, setFBagsPerTrip] = useState('');
  // Hire fields
  const [hBasis, setHBasis] = useState<'hour' | 'day' | 'month' | 'trip' | ''>('');
  const [hRate, setHRate] = useState('');
  const [hTrips, setHTrips] = useState('');

  // Fuel purchase form state
  const [fpDate, setFpDate] = useState(todayISO());
  const [fpProject, setFpProject] = useState(selectedProjectId || projects[0]?.id || '');
  const [fpPumpId, setFpPumpId] = useState('');
  const [fpLitres, setFpLitres] = useState('');
  const [fpRate, setFpRate] = useState('');
  const [fpPayType, setFpPayType] = useState<'credit' | 'cash' | 'upi'>('credit');
  const [fpHolder, setFpHolder] = useState(
    profile?.role === 'munshi' && profile.cashHolderId
      ? profile.cashHolderId
      : cashHolders[0]?.id || ''
  );
  const [fpSlip, setFpSlip] = useState('');
  const [fpRemarks, setFpRemarks] = useState('');

  const canDeleteMachine =
    profile?.role === 'owner' ||
    profile?.role === 'accountant' ||
    profile?.role === 'munshi' ||
    profile?.role === 'store' ||
    profile?.role === 'plant';
  const canDeleteFuel =
    profile?.role === 'owner' ||
    profile?.role === 'accountant' ||
    profile?.role === 'munshi' ||
    profile?.role === 'store';

  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(''), 4000);
  };

  const selectedAsset = assets.find((a) => a.id === mAssetId);
  const isFiori = selectedAsset?.type === 'fiori';
  const isHired = selectedAsset?.ownership === 'hired';

  const pumps = useMemo(() => {
    const p = parties.filter((x) => x.type === 'fuel_pump');
    return p.length > 0 ? p : parties;
  }, [parties]);

  const operators = useMemo(() => {
    return parties.filter((x) => x.type === 'staff' || x.type === 'labour');
  }, [parties]);

  const filteredFuel = useMemo(
    () => fuelPurchases.filter((f) => !f.deleted && (!selectedProjectId || f.projectId === selectedProjectId)),
    [fuelPurchases, selectedProjectId]
  );

  const filteredLogs = useMemo(
    () => machineLogs.filter((l) => !l.deleted && (!selectedProjectId || l.projectId === selectedProjectId)),
    [machineLogs, selectedProjectId]
  );

  // Calculated site tank stock strictly from Purchases - Machine Issues
  const tankStats = useMemo(() => {
    const purchasedMl = filteredFuel.reduce((s, f) => s + f.qtyMl, 0);
    const issuedMl = filteredLogs.reduce((s, l) => s + l.dieselMl, 0);
    return { purchasedMl, issuedMl, stockMl: purchasedMl - issuedMl };
  }, [filteredFuel, filteredLogs]);

  // Per-machine fleet summary (L/hr, HH:MM, Balance Hours)
  const fleetSummary = useMemo(() => {
    return assets.map((a) => {
      const logs = filteredLogs.filter((l) => l.assetId === a.id);
      const totalMinutes = logs.reduce((s, l) => s + l.runningMinutes, 0);
      const totalDieselMl = logs.reduce((s, l) => s + l.dieselMl, 0);
      const totalHirePaise = logs.reduce((s, l) => s + (l.hireAmountPaise || 0), 0);
      const totalFioriBags = logs.reduce((s, l) => s + (l.fioriCementBags || 0), 0);
      const lph = calcLitresPerHour(totalDieselMl, totalMinutes);
      const balanceMin = calcBalanceMinutes(totalDieselMl, totalMinutes, a.fuelNormMlPerHr);
      return { asset: a, logsCount: logs.length, totalMinutes, totalDieselMl, totalHirePaise, totalFioriBags, lph, balanceMin };
    });
  }, [assets, filteredLogs]);

  // Live computed running minutes inside form
  const computedMinutes = useMemo(() => {
    const openT = toReadingTenths(mOpen);
    const closeT = toReadingTenths(mClose);
    if (openT !== undefined && closeT !== undefined && closeT > openT) {
      return meterTenthsToMinutes(openT, closeT);
    }
    return hmToMinutes(mHrs, mMins);
  }, [mOpen, mClose, mHrs, mMins]);

  const handleSaveFuel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !fpProject || !fpPumpId) return;
    const qtyMl = toMl(fpLitres);
    const ratePaisePerL = Math.max(0, toPaise(fpRate));
    const amountPaise = calcFuelAmountPaise(qtyMl, ratePaisePerL);
    if (qtyMl <= 0 || amountPaise <= 0) {
      window.alert('Enter valid litres and rate.');
      return;
    }
    const slipClean = fpSlip.trim();
    const dupSlip = slipClean
      ? fuelPurchases.find(
          (f) => !f.deleted && f.pumpPartyId === fpPumpId && (f.slipNo || '').toLowerCase() === slipClean.toLowerCase()
        )
      : undefined;

    setBusy(true);
    try {
      const pump = parties.find((p) => p.id === fpPumpId);
      const fp: FuelPurchase = {
        id: fpDraftId.getId(),
        date: fpDate,
        fy: getFY(fpDate, settings.fyStartMonth),
        projectId: fpProject,
        pumpPartyId: fpPumpId,
        pumpName: pump?.name,
        qtyMl,
        ratePaisePerL,
        amountPaise,
        paymentType: fpPayType,
        paidFromHolderId: fpPayType !== 'credit' && fpHolder ? fpHolder : undefined,
        slipNo: slipClean || undefined,
        remarks: fpRemarks.trim() || undefined,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveFuelPurchase(profile, settings, fp, {
        dupSlipAlert: dupSlip
          ? `Duplicate diesel slip "${slipClean}" from ${pump?.name || 'pump'} (previously ${formatDDMMYYYY(dupSlip.date)})`
          : undefined,
      });
      fpDraftId.rotate();
      setFpLitres('');
      setFpSlip('');
      setFpRemarks('');
      flash(`Saved ${formatLitres(qtyMl)} diesel (${formatINR(amountPaise)})${dupSlip ? ' — Duplicate slip alert raised!' : ''}`);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMachine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !mProject || !selectedAsset) return;
    const openT = toReadingTenths(mOpen);
    const closeT = toReadingTenths(mClose);
    const dieselMl = toMl(mDiesel);

    if (openT !== undefined && closeT !== undefined && closeT < openT) {
      window.alert('Close meter reading cannot be less than Open reading.');
      return;
    }

    const fTripsNum = isFiori ? Math.max(0, Math.round(Number(fTrips) || 0)) : undefined;
    const fBagsNum = isFiori ? Math.max(0, Math.round(Number(fBagsPerTrip) || 0)) : undefined;
    const fTotalBags = isFiori ? calcFioriBags(fTripsNum, fBagsNum) : undefined;

    const effBasis = (hBasis || selectedAsset.hireBasis) as MachineLog['hireBasis'];
    const hireRatePaise = hRate.trim()
      ? Math.max(0, toPaise(hRate))
      : selectedAsset.defaultHireRatePaise;
    const hireTripsNum = hTrips.trim() ? Math.max(0, Math.round(Number(hTrips) || 0)) : undefined;
    const hireAmountPaise =
      isHired && effBasis && hireRatePaise
        ? calcHireAmountPaise(effBasis, hireRatePaise, computedMinutes, hireTripsNum)
        : undefined;

    const alertsToRaise: Array<{ severity: AlertEntry['severity']; type: AlertEntry['type']; message: string }> = [];

    if (dieselMl > 0 && tankStats.stockMl - dieselMl < 0) {
      alertsToRaise.push({
        severity: 'critical',
        type: 'neg_stock',
        message: `Negative diesel tank stock: ${formatLitres(tankStats.stockMl - dieselMl)} after issuing ${formatLitres(dieselMl)} to ${selectedAsset.name}`,
      });
    }

    if (isHighFuelBurn(dieselMl, computedMinutes, selectedAsset.fuelNormMlPerHr, 15)) {
      const lph = calcLitresPerHour(dieselMl, computedMinutes);
      alertsToRaise.push({
        severity: 'warning',
        type: 'high_lph',
        message: `High diesel burn on ${selectedAsset.name} (${selectedAsset.code}): ${lph} L/hr vs norm ${selectedAsset.fuelNormMlPerHr! / 1000} L/hr`,
      });
    }

    const overlap = filteredLogs.find(
      (l) =>
        l.assetId === selectedAsset.id &&
        l.date === mDate &&
        readingsOverlap(openT, closeT, l.openReadingTenths, l.closeReadingTenths)
    );
    if (overlap) {
      alertsToRaise.push({
        severity: 'warning',
        type: 'dup_meter',
        message: `Overlapping meter reading for ${selectedAsset.name} (${selectedAsset.code}) on ${formatDDMMYYYY(mDate)}: ${fromReadingTenths(openT)}–${fromReadingTenths(closeT)}`,
      });
    }

    setBusy(true);
    try {
      const log: MachineLog = {
        id: mlDraftId.getId(),
        date: mDate,
        fy: getFY(mDate, settings.fyStartMonth),
        projectId: mProject,
        assetId: selectedAsset.id,
        assetCode: selectedAsset.code,
        assetName: selectedAsset.name,
        assetType: selectedAsset.type,
        operatorPartyId: mOperator || undefined,
        ownerPartyId: isHired ? selectedAsset.ownerPartyId : undefined,
        status: mStatus,
        openReadingTenths: openT,
        closeReadingTenths: closeT,
        runningMinutes: computedMinutes,
        dieselMl,
        fioriTrips: fTripsNum,
        fioriBagsPerTrip: fBagsNum,
        fioriCementBags: fTotalBags,
        hireBasis: isHired ? effBasis : undefined,
        hireTrips: hireTripsNum,
        hireRatePaise: isHired ? hireRatePaise : undefined,
        hireAmountPaise,
        remarks: mRemarks.trim() || undefined,
        createdBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveMachineLog(profile, settings, log, alertsToRaise);
      mlDraftId.rotate();
      setMOpen('');
      setMClose('');
      setMHrs('');
      setMMins('');
      setMDiesel('');
      setFTrips('');
      setFBagsPerTrip('');
      setMRemarks('');
      flash(
        `Saved ${selectedAsset.name}: ${formatMinutesHHMM(computedMinutes)} hr, ${formatLitres(dieselMl)}${alertsToRaise.length ? ` (${alertsToRaise.length} alert(s))` : ''}`
      );
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExportExcel = () => {
    exportToExcel(`fleet-diesel-${todayISO()}.xlsx`, [
      {
        name: 'Machine Logs',
        rows: filteredLogs.map((l) => ({
          Date: formatDDMMYYYY(l.date),
          Asset: `${l.assetName || ''} (${l.assetCode || ''})`,
          Type: l.assetType || '',
          Status: l.status,
          OpenReading: fromReadingTenths(l.openReadingTenths),
          CloseReading: fromReadingTenths(l.closeReadingTenths),
          Running_HHMM: formatMinutesHHMM(l.runningMinutes),
          Diesel_L: fromMl(l.dieselMl),
          FioriTrips: l.fioriTrips ?? '',
          FioriBags: l.fioriCementBags ?? '',
          Hire_INR: l.hireAmountPaise ? fromPaise(l.hireAmountPaise) : '',
        })),
      },
      {
        name: 'Diesel Purchases',
        rows: filteredFuel.map((f) => ({
          Date: formatDDMMYYYY(f.date),
          Pump: f.pumpName || '',
          SlipNo: f.slipNo || '',
          Litres: fromMl(f.qtyMl),
          Rate_INR: fromPaise(f.ratePaisePerL),
          Amount_INR: fromPaise(f.amountPaise),
          PaymentType: f.paymentType,
        })),
      },
    ]);
  };

  const handleExportPDF = () => {
    exportToPDF({
      title: `${settings.companyName} — Fleet & Diesel Summary`,
      subtitle: `Tank Stock: ${formatLitres(tankStats.stockMl)} | Purchased: ${formatLitres(tankStats.purchasedMl)} | Issued: ${formatLitres(tankStats.issuedMl)}`,
      columns: ['Asset', 'Code', 'Type', 'HH:MM', 'Diesel L', 'L/hr', 'Balance Hrs', 'Hire'],
      rows: fleetSummary.map((f) => [
        f.asset.name,
        f.asset.code,
        f.asset.type.toUpperCase(),
        formatMinutesHHMM(f.totalMinutes),
        fromMl(f.totalDieselMl).toFixed(1),
        f.lph !== null ? f.lph.toFixed(2) : '-',
        f.balanceMin !== null ? formatSignedMinutesHHMM(f.balanceMin) : 'No norm',
        f.totalHirePaise > 0 ? formatINRPdf(f.totalHirePaise) : '-',
      ]),
      filename: `fleet-summary-${todayISO()}.pdf`,
      orientation: 'landscape',
    });
  };

  // #6 Same as Yesterday helper (pre-fills operator, opening meter = last close, hire basis/rate, Fiori bags/trip)
  const applySameAsYesterday = (assetId?: string) => {
    const targetId = assetId || mAssetId;
    if (!targetId) return;
    const prev = machineLogs
      .filter((l) => !l.deleted && l.assetId === targetId)
      .sort((a, b) =>
        a.date !== b.date
          ? b.date.localeCompare(a.date)
          : (b.clientCreatedAt || '').localeCompare(a.clientCreatedAt || '')
      )[0];
    if (!prev) {
      mlDraftId.rotate();
      setMOpen('');
      setHBasis('');
      setHRate('');
      setFBagsPerTrip('');
      flash('No previous log found for this machine (cleared old fields).');
      return;
    }
    setMOpen(prev.closeReadingTenths !== undefined ? fromReadingTenths(prev.closeReadingTenths) : '');
    setHBasis(prev.hireBasis || '');
    setHRate(prev.hireRatePaise ? String(fromPaise(prev.hireRatePaise)) : '');
    setFBagsPerTrip(
      prev.fioriTrips && prev.fioriCementBags
        ? String(Math.round(prev.fioriCementBags / prev.fioriTrips))
        : ''
    );
    flash(`Pre-filled from ${formatDDMMYYYY(prev.date)} (open meter = ${fromReadingTenths(prev.closeReadingTenths) || '—'}).`);
  };

  // #13 Fuel Theft & Meter-Tampering detectors (ANY gap!)
  const meterGaps = useMemo(
    () => detectMeterGaps(assets, machineLogs.filter((l) => !selectedProjectId || l.projectId === selectedProjectId)),
    [assets, machineLogs, selectedProjectId]
  );
  const zeroHrDiesel = useMemo(
    () => detectDieselOnZeroHours(assets, machineLogs.filter((l) => !selectedProjectId || l.projectId === selectedProjectId)),
    [assets, machineLogs, selectedProjectId]
  );
  const tankDipCheck = useMemo(
    () =>
      computeTankDipGap(
        fuelPurchases.filter((f) => !selectedProjectId || f.projectId === selectedProjectId),
        machineLogs.filter((l) => !selectedProjectId || l.projectId === selectedProjectId),
        dipInput.trim() ? Number(dipInput) : null
      ),
    [fuelPurchases, machineLogs, selectedProjectId, dipInput]
  );
  // #14 Machine-level P&L ("Own vs Hire")
  const machinePnL = useMemo(
    () =>
      computeMachinePnL(
        assets,
        machineLogs.filter((l) => !selectedProjectId || l.projectId === selectedProjectId),
        fuelPurchases.filter((f) => !selectedProjectId || f.projectId === selectedProjectId),
        cashEntries
      ),
    [assets, machineLogs, fuelPurchases, cashEntries, selectedProjectId]
  );

  // #8 Bulk Machine / Diesel entry grid config
  const bulkCols: BulkGridColumn[] = useMemo(
    () => [
      { key: 'date', label: 'Date', type: 'date', width: '125px' },
      { key: 'assetId', label: 'Machine', type: 'select', options: assets.map((a) => ({ value: a.id, label: `${a.name} (${a.code})` })), width: '170px' },
      { key: 'status', label: 'Status', type: 'select', options: MACHINE_STATUSES.map((s) => ({ value: s, label: s })), width: '110px' },
      { key: 'open', label: 'Open Mtr', type: 'number', placeholder: '865.1' },
      { key: 'close', label: 'Close Mtr', type: 'number', placeholder: '869.0' },
      { key: 'hrs', label: 'Or Hrs', type: 'number', placeholder: '0' },
      { key: 'diesel', label: 'Diesel (L)', type: 'number', placeholder: '40' },
      { key: 'operator', label: 'Operator', type: 'text', placeholder: 'Name' },
    ],
    [assets]
  );

  const handleBulkSaveMachines = async (rows: Array<Record<string, string>>): Promise<number> => {
    if (!profile) return 0;
    const projId = mProject || selectedProjectId || projects[0]?.id || '';
    if (!projId) throw new Error('Select a project first.');
    let count = 0;
    for (const r of rows) {
      if (!r.assetId) continue;
      const asset = assets.find((a) => a.id === r.assetId);
      if (!asset) continue;
      const dt = r.date || mDate || todayISO();
      const openT = toReadingTenths(r.open || '');
      const closeT = toReadingTenths(r.close || '');
      if (openT !== undefined && closeT !== undefined && closeT < openT) {
        throw new Error(`Close meter (${r.close}) cannot be less than Open meter (${r.open}) for ${asset.name}.`);
      }
      const mins =
        openT !== undefined && closeT !== undefined
          ? meterTenthsToMinutes(openT, closeT)
          : hmToMinutes(r.hrs || '0', '0');
      if (mins > 2880) {
        throw new Error(`Running hours cannot exceed 48:00 for a single log (${asset.name}).`);
      }
      const dMl = toMl(r.diesel || '0');
      if (mins === 0 && dMl === 0 && (r.status || 'working') === 'working') continue;
      await saveMachineLog(
        profile,
        settings,
        {
          id: newClientId('mlog'),
          date: dt,
          fy: getFY(dt, settings.fyStartMonth),
          projectId: projId,
          assetId: asset.id,
          assetName: asset.name,
          assetCode: asset.code,
          assetType: asset.type,
          status: (r.status as MachineStatus) || 'working',
          openReadingTenths: openT,
          closeReadingTenths: closeT,
          runningMinutes: mins,
          dieselMl: dMl,
          remarks: r.operator?.trim() ? `Op: ${r.operator.trim()}` : undefined,
          createdBy: profile.uid,
          deleted: false,
          clientCreatedAt: new Date().toISOString(),
        },
        []
      );
      count++;
    }
    if (count > 0) flash(`Bulk saved ${count} machine/diesel log(s)!`);
    return count;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('fleet')}</h1>
          <p className="text-xs text-slate-500">
            Exact integer minutes &amp; meter tenths (no HH.MM bug). Balance Hours computed only when a norm is set in Masters.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setBulkOpen(true)} className="btn-primary">
            <Table2 className="h-4 w-4" />
            Bulk Grid
          </button>
          <button type="button" onClick={handleExportExcel} className="btn-secondary">
            <Download className="h-4 w-4" />
            {t('exportExcel')}
          </button>
          <button type="button" onClick={handleExportPDF} className="btn-secondary">
            <FileText className="h-4 w-4" />
            {t('exportPdf')}
          </button>
        </div>
      </div>

      {/* Tank Stock Banner */}
      <div className="grid grid-cols-3 gap-2">
        <div className={`card p-3 ${tankStats.stockMl < 0 ? 'border-rose-300 bg-rose-50' : ''}`}>
          <div className="text-[11px] font-medium text-slate-500">{t('tankStock')}</div>
          <div className={`text-lg font-bold ${tankStats.stockMl < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
            {formatLitres(tankStats.stockMl)}
          </div>
        </div>
        <div className="card p-3">
          <div className="text-[11px] font-medium text-slate-500">Purchased</div>
          <div className="text-lg font-bold text-slate-900">{formatLitres(tankStats.purchasedMl)}</div>
        </div>
        <div className="card p-3">
          <div className="text-[11px] font-medium text-slate-500">Issued to Fleet</div>
          <div className="text-lg font-bold text-orange-700">{formatLitres(tankStats.issuedMl)}</div>
        </div>
      </div>

      {/* #13 Fuel Theft, ANY Meter Gap & Tank Dip Banner */}
      {(meterGaps.length > 0 || zeroHrDiesel.length > 0) && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 space-y-1.5">
          <div className="flex items-center gap-1.5 font-bold">
            <ShieldAlert className="h-4 w-4 text-rose-600" />
            Fuel Theft / Meter-Tampering Detector ({meterGaps.length} meter gap, {zeroHrDiesel.length} diesel-on-0-hr)
          </div>
          {meterGaps.slice(0, 4).map((g) => (
            <div key={g.currLogId} className="text-[11px]">
              • <b>{g.assetName} ({g.assetCode})</b> on {formatDDMMYYYY(g.currDate)}: prev close{' '}
              <b>{fromReadingTenths(g.prevCloseTenths)}</b> → open <b>{fromReadingTenths(g.currOpenTenths)}</b>{' '}
              (<span className="font-bold uppercase">{g.kind} {(g.gapTenths / 10).toFixed(1)} hr</span>)
            </div>
          ))}
          {zeroHrDiesel.slice(0, 3).map((z) => (
            <div key={z.logId} className="text-[11px]">
              • <b>{z.assetName} ({z.assetCode})</b> on {formatDDMMYYYY(z.date)}: issued{' '}
              <b>{formatLitres(z.dieselMl)}</b> with <b>0 hr / {z.status}</b>
            </div>
          ))}
        </div>
      )}

      {/* Optional physical tank dip check */}
      <div className="card flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-700">Physical Dip Reading (L, opt):</span>
          <input
            type="number"
            step="0.1"
            value={dipInput}
            onChange={(e) => {
              setDipInput(e.target.value);
              try { localStorage.setItem('road_erp_tank_dip_l', e.target.value); } catch { /* ignore */ }
            }}
            placeholder="e.g. 420"
            className="input-field w-28 py-1 text-xs"
          />
        </div>
        {tankDipCheck.gapL !== null && (
          <div className={`font-bold ${Math.abs(tankDipCheck.gapL) > 5 ? 'text-rose-700' : 'text-emerald-700'}`}>
            Book: {tankDipCheck.bookStockL} L · Dip: {tankDipCheck.physicalDipL} L · Gap: {tankDipCheck.gapL > 0 ? '+' : ''}{tankDipCheck.gapL} L
          </div>
        )}
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          {msg}
        </div>
      )}

      <div className="flex gap-1.5">
        {[
          { key: 'machines', label: 'Machine / Fiori Logs', icon: <Truck className="h-4 w-4" /> },
          { key: 'diesel', label: 'Diesel Purchases', icon: <Fuel className="h-4 w-4" /> },
          { key: 'summary', label: 'Balance Hours & L/hr', icon: <AlertTriangle className="h-4 w-4" /> },
        ].map((tb) => (
          <button
            key={tb.key}
            type="button"
            onClick={() => setTab(tb.key as typeof tab)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
              tab === tb.key ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            {tb.icon}
            {tb.label}
          </button>
        ))}
      </div>

      {/* MACHINE / FIORI LOGS */}
      {tab === 'machines' && (
        <div className="space-y-4">
          {assets.length === 0 ? (
            <div className="card p-6 text-center text-sm text-slate-500">
              Add your vehicles/machines (JCB, Poclain, Fiori, Roller, Tractor, Pump Set) in <b>Masters → Vehicles / Machines</b> first.
            </div>
          ) : (
            <form onSubmit={handleSaveMachine} className="card space-y-3">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <input type="date" value={mDate} onChange={(e) => setMDate(e.target.value)} required className="input-field" />
                <select value={mProject} onChange={(e) => setMProject(e.target.value)} required className="input-field">
                  <option value="">Project *</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <select
                  value={mAssetId}
                  onChange={(e) => {
                    setMAssetId(e.target.value);
                    applySameAsYesterday(e.target.value);
                  }}
                  required
                  className="input-field"
                >
                  <option value="">Vehicle / Machine *</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.code}) — {a.type.toUpperCase()}
                    </option>
                  ))}
                </select>
                <div className="flex gap-1.5">
                  <select value={mStatus} onChange={(e) => setMStatus(e.target.value as MachineStatus)} className="input-field flex-1">
                    {MACHINE_STATUSES.map((st) => <option key={st} value={st}>{t(st)}</option>)}
                  </select>
                  <button
                    type="button"
                    onClick={() => applySameAsYesterday()}
                    className="btn-secondary shrink-0 px-2"
                    title="Same as Yesterday"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
                <input value={mOpen} onChange={(e) => setMOpen(e.target.value)} inputMode="decimal" placeholder="Open Meter (e.g. 865.1)" className="input-field" />
                <input value={mClose} onChange={(e) => setMClose(e.target.value)} inputMode="decimal" placeholder="Close Meter (e.g. 869.0)" className="input-field" />
                <input value={mHrs} onChange={(e) => setMHrs(e.target.value)} inputMode="numeric" placeholder="Or Hrs" className="input-field" />
                <input value={mMins} onChange={(e) => setMMins(e.target.value)} inputMode="numeric" placeholder="Mins" className="input-field" />
                <input value={mDiesel} onChange={(e) => setMDiesel(e.target.value)} inputMode="decimal" placeholder="Diesel Issued (L)" className="input-field font-bold" />
                <div className="flex items-center justify-center rounded-xl bg-slate-100 px-2 text-xs font-bold text-slate-800">
                  Run: {formatMinutesHHMM(computedMinutes)} hr
                </div>
              </div>

              {isFiori && (
                <div className="grid grid-cols-3 gap-2.5 rounded-xl bg-orange-50 p-3">
                  <input value={fTrips} onChange={(e) => setFTrips(e.target.value)} inputMode="numeric" placeholder="Fiori Trips" className="input-field" />
                  <input value={fBagsPerTrip} onChange={(e) => setFBagsPerTrip(e.target.value)} inputMode="numeric" placeholder="Bags / Trip" className="input-field" />
                  <div className="flex items-center justify-center rounded-xl bg-white text-xs font-bold text-orange-700">
                    Cement: {calcFioriBags(Number(fTrips), Number(fBagsPerTrip))} bags
                  </div>
                </div>
              )}

              {isHired && (
                <div className="grid grid-cols-3 gap-2.5 rounded-xl bg-sky-50 p-3">
                  <select value={hBasis} onChange={(e) => setHBasis(e.target.value as typeof hBasis)} className="input-field">
                    <option value="">Hire Basis ({selectedAsset?.hireBasis || 'hour'})</option>
                    <option value="hour">Per Hour</option>
                    <option value="day">Per Day</option>
                    <option value="trip">Per Trip</option>
                    <option value="month">Monthly</option>
                  </select>
                  <input value={hRate} onChange={(e) => setHRate(e.target.value)} inputMode="decimal" placeholder="Hire Rate (₹)" className="input-field" />
                  <input value={hTrips} onChange={(e) => setHTrips(e.target.value)} inputMode="numeric" placeholder="Trips (if per-trip)" className="input-field" />
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                <select value={mOperator} onChange={(e) => setMOperator(e.target.value)} className="input-field">
                  <option value="">Operator (opt)</option>
                  {operators.map((op) => <option key={op.id} value={op.id}>{op.name}</option>)}
                </select>
                <input value={mRemarks} onChange={(e) => setMRemarks(e.target.value)} placeholder="Location / Remarks" className="input-field sm:col-span-2" />
                <button type="submit" disabled={busy} className="btn-primary">
                  <Plus className="h-4 w-4" />
                  Save Log
                </button>
              </div>
            </form>
          )}

          <div className="card overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Machine</th>
                    <th className="px-3 py-2">Meter / Status</th>
                    <th className="px-3 py-2 text-right">HH:MM</th>
                    <th className="px-3 py-2 text-right">Diesel</th>
                    <th className="px-3 py-2 text-right">L/hr</th>
                    <th className="px-3 py-2 text-right">Fiori / Hire</th>
                    <th className="px-3 py-2 text-right">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.slice(0, 100).map((l) => {
                    const lph = calcLitresPerHour(l.dieselMl, l.runningMinutes);
                    return (
                      <tr key={l.id}>
                        <td className="whitespace-nowrap px-3 py-2">{formatDDMMYYYY(l.date)}</td>
                        <td className="px-3 py-2 font-semibold">{l.assetName} ({l.assetCode})</td>
                        <td className="px-3 py-2 text-slate-500">
                          {l.openReadingTenths !== undefined && l.closeReadingTenths !== undefined
                            ? `${fromReadingTenths(l.openReadingTenths)} → ${fromReadingTenths(l.closeReadingTenths)}`
                            : t(l.status)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">{formatMinutesHHMM(l.runningMinutes)}</td>
                        <td className="px-3 py-2 text-right font-semibold">{formatLitres(l.dieselMl)}</td>
                        <td className="px-3 py-2 text-right">{lph !== null ? lph.toFixed(2) : '—'}</td>
                        <td className="px-3 py-2 text-right">
                          {l.fioriCementBags ? `${l.fioriTrips}tr / ${l.fioriCementBags}b ` : ''}
                          {l.hireAmountPaise ? formatINR(l.hireAmountPaise) : ''}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {canDeleteMachine && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!profile) return;
                                const r = window.prompt('Reason for delete:');
                                if (r === null) return;
                                await softDeleteMachineLog(profile, settings, l, r || 'Deleted');
                                setUndoItem({ col: 'machineLogs', id: l.id, label: `${l.assetName || 'Machine'} log` });
                              }}
                              className="rounded p-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* DIESEL PURCHASES */}
      {tab === 'diesel' && (
        <div className="space-y-4">
          {profile?.role !== 'plant' && (
          <form onSubmit={handleSaveFuel} className="card grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <input type="date" value={fpDate} onChange={(e) => setFpDate(e.target.value)} required className="input-field" />
            <select value={fpProject} onChange={(e) => setFpProject(e.target.value)} required className="input-field">
              <option value="">Project *</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={fpPumpId} onChange={(e) => setFpPumpId(e.target.value)} required className="input-field">
              <option value="">Fuel Pump *</option>
              {pumps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input value={fpSlip} onChange={(e) => setFpSlip(e.target.value)} placeholder="Slip / Bill No" className="input-field" />
            <input value={fpLitres} onChange={(e) => setFpLitres(e.target.value)} inputMode="decimal" required placeholder="Litres *" className="input-field font-bold" />
            <input value={fpRate} onChange={(e) => setFpRate(e.target.value)} inputMode="decimal" required placeholder="Rate (₹/L) *" className="input-field" />
            <select value={fpPayType} onChange={(e) => setFpPayType(e.target.value as typeof fpPayType)} className="input-field">
              <option value="credit">Credit (Pump Ledger)</option>
              <option value="cash">Cash (Cashbook)</option>
              <option value="upi">UPI (Cashbook)</option>
            </select>
            {fpPayType !== 'credit' ? (
              <select value={fpHolder} onChange={(e) => setFpHolder(e.target.value)} className="input-field">
                <option value="">Cash Holder</option>
                {(profile?.role === 'munshi' && profile.cashHolderId
                  ? cashHolders.filter((h) => h.id === profile.cashHolderId)
                  : cashHolders
                ).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            ) : (
              <input value={fpRemarks} onChange={(e) => setFpRemarks(e.target.value)} placeholder="Remarks" className="input-field" />
            )}
            <div className="col-span-2 flex items-center justify-between sm:col-span-4">
              <span className="text-sm font-bold text-slate-900">
                Total: {formatINR(calcFuelAmountPaise(toMl(fpLitres), toPaise(fpRate)))}
              </span>
              <button type="submit" disabled={busy} className="btn-primary">
                <Plus className="h-4 w-4" />
                Save Purchase
              </button>
            </div>
          </form>
          )}

          <div className="card divide-y divide-slate-100 p-0 text-xs">
            {filteredFuel.length === 0 ? (
              <div className="p-6 text-center text-slate-400">{t('noRecords')}</div>
            ) : (
              filteredFuel.map((f) => (
                <div key={f.id} className="flex items-center justify-between px-4 py-2.5">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {formatLitres(f.qtyMl)} @ {formatINR(f.ratePaisePerL)}/L — {f.pumpName}
                    </div>
                    <div className="text-slate-500">
                      {formatDDMMYYYY(f.date)} · {f.paymentType.toUpperCase()} {f.slipNo ? `· Slip ${f.slipNo}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-slate-900">{formatINR(f.amountPaise)}</span>
                    {canDeleteFuel && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!profile) return;
                          const r = window.prompt('Reason for delete:');
                          if (r === null) return;
                          await softDeleteFuelPurchase(profile, settings, f, r || 'Deleted');
                          setUndoItem({ col: 'fuelPurchases', id: f.id, label: `Diesel ${formatLitres(f.qtyMl)}` });
                        }}
                        className="rounded p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* FLEET SUMMARY / BALANCE HOURS & #14 MACHINE P&L */}
      {tab === 'summary' && (
        <div className="space-y-4">
        <div className="card overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Machine</th>
                  <th className="px-3 py-2.5 text-right">Logs</th>
                  <th className="px-3 py-2.5 text-right">Running HH:MM</th>
                  <th className="px-3 py-2.5 text-right">Diesel</th>
                  <th className="px-3 py-2.5 text-right">Avg L/hr</th>
                  <th className="px-3 py-2.5 text-right">Norm L/hr</th>
                  <th className="px-3 py-2.5 text-right">{t('balanceHours')}</th>
                  <th className="px-3 py-2.5 text-right">Fiori Bags</th>
                  <th className="px-3 py-2.5 text-right">Hire Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fleetSummary.map((row) => (
                  <tr key={row.asset.id}>
                    <td className="px-3 py-2.5 font-semibold">
                      {row.asset.name} <span className="text-slate-400">({row.asset.code})</span>
                    </td>
                    <td className="px-3 py-2.5 text-right">{row.logsCount}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatMinutesHHMM(row.totalMinutes)}</td>
                    <td className="px-3 py-2.5 text-right">{formatLitres(row.totalDieselMl)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{row.lph !== null ? row.lph.toFixed(2) : '—'}</td>
                    <td className="px-3 py-2.5 text-right text-slate-500">
                      {row.asset.fuelNormMlPerHr ? (row.asset.fuelNormMlPerHr / 1000).toFixed(1) : 'Not set'}
                    </td>
                    <td className={`px-3 py-2.5 text-right font-mono font-bold ${row.balanceMin !== null && row.balanceMin < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {row.balanceMin !== null ? formatSignedMinutesHHMM(row.balanceMin) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">{row.totalFioriBags || '—'}</td>
                    <td className="px-3 py-2.5 text-right">{row.totalHirePaise ? formatINR(row.totalHirePaise) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* #14 Machine-Level P&L ("Own vs Hire") */}
        <div className="card overflow-hidden p-0">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-800">
            Machine-Level P&amp;L — True ₹/Hour Operating Cost (Own vs Hire)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Machine</th>
                  <th className="px-3 py-2">Own/Hire</th>
                  <th className="px-3 py-2 text-right">Hrs</th>
                  <th className="px-3 py-2 text-right">Diesel ₹</th>
                  <th className="px-3 py-2 text-right">Repair ₹</th>
                  <th className="px-3 py-2 text-right">Hire ₹</th>
                  <th className="px-3 py-2 text-right">Total ₹</th>
                  <th className="px-3 py-2 text-right">True ₹/hr</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {machinePnL.map((r) => (
                  <tr key={r.assetId}>
                    <td className="px-3 py-2 font-semibold">{r.assetName} <span className="text-slate-400">({r.assetCode})</span></td>
                    <td className="px-3 py-2 uppercase text-[10px] text-slate-500">{r.ownership}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatMinutesHHMM(r.workingMinutes)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.dieselCostPaise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.repairCashPaise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.hireCostPaise)}</td>
                    <td className="px-3 py-2 text-right font-bold">{formatINR(r.totalCostPaise)}</td>
                    <td className="px-3 py-2 text-right font-bold text-orange-700">
                      {r.costPerHourPaise !== null ? formatINR(r.costPerHourPaise) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      <BulkEntryGridModal
        open={bulkOpen}
        title="Bulk Machine & Diesel Entry Grid"
        columns={bulkCols}
        defaultRow={() => ({ date: mDate || todayISO(), assetId: '', status: 'working', open: '', close: '', hrs: '', diesel: '', operator: '' })}
        onSave={handleBulkSaveMachines}
        onClose={() => setBulkOpen(false)}
      />
      <UndoToast
        message={undoItem ? `Deleted ${undoItem.label}` : null}
        onUndo={async () => {
          if (profile && undoItem) {
            await restoreSoftDeletedDoc(profile, undoItem.col, undoItem.id, 'Undo delete within 10s');
          }
        }}
        onDismiss={() => setUndoItem(null)}
      />
    </div>
  );
}
