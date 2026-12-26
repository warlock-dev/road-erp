import React, { useState, useMemo, useEffect } from 'react';
import { Upload, AlertTriangle, CheckCircle2, ArrowRight, FileSpreadsheet, Sparkles } from 'lucide-react';
import { DEMO_MARKER_PROJECT_ID, seedDemoCompany } from '../lib/demoSeeder';
import { useApp } from '../context/AppContext';
import {
  normalizeVehicleCode,
  parseWorkbookFile,
  isSubtotalOrSummaryRow,
  isDittoMark,
  findAliasMatch,
  computeReconciliation,
  type ParsedWorkbook,
} from '../lib/excel';
import { calcFuelAmountPaise, meterTenthsToMinutes, toMl, toReadingTenths } from '../lib/fleetUtils';
import { calcWeighbridgeNet, calcWeightAmountPaise } from '../lib/plantUtils';
import { parseExcelDate, getFY, formatDDMMYYYY, toISODate, isValidCalendarDate, todayISO } from '../lib/dates';
import { toPaise, formatINR } from '../lib/money';
import { makeImportDocId, newClientId } from '../lib/ids';
import {
  attendanceCodeToUnits,
  calcDailyWagePaise,
  calcSubcontractAmountPaise,
  parseAttendanceCell,
  toQtyScaled,
} from '../lib/subcontractUtils';
import {
  type Asset,
  type AttendanceRecord,
  type CashEntry,
  type CostBucket,
  type FuelPurchase,
  type ImportBatch,
  type MachineLog,
  type Material,
  type Party,
  type PartyType,
  type PaymentMode,
  type Procurement,
  type SubcontractEntry,
} from '../lib/schema';
import {
  commitAttendanceImport,
  commitCashbookImport,
  commitFuelImport,
  commitMachineLogsImport,
  commitPartiesImport,
  commitProcurementImport,
  commitSubcontractImport,
  saveMasterDoc,
  subscribeCollection,
} from '../lib/firestoreService';

type ImportKind = 'cashbook' | 'parties' | 'attendance' | 'subcontract' | 'fuel' | 'machines' | 'procurement';

interface PreviewRow {
  excelRow: number; // 1-based
  raw: unknown[];
  skipReason?: string;
  flagReason?: string;
  dateISO?: string;
  particular?: string;
  partyText?: string;
  partyId?: string;
  amountPaise?: number;
  isInflow?: boolean;
  mode?: PaymentMode;
  dupId?: string;
}

export function ImportScreen() {
  const { profile, settings, projects, parties, cashHolders, aliases, subcontracts, assets, materials } = useApp();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [headerRow, setHeaderRow] = useState(1); // 1-based
  const [importKind, setImportKind] = useState<ImportKind>('cashbook');

  // Column mapping (0-based index, -1 = unmapped)
  const [colDate, setColDate] = useState(-1);
  const [colParticular, setColParticular] = useState(-1);
  const [colParty, setColParty] = useState(-1);
  const [colOutflow, setColOutflow] = useState(-1);
  const [colInflow, setColInflow] = useState(-1);
  const [colMode, setColMode] = useState(-1);
  const [colPartyType, setColPartyType] = useState(-1);
  const [colPhone, setColPhone] = useState(-1);
  const [colOpening, setColOpening] = useState(-1);
  // Phase 2 Attendance Grid & Subcontract history mapping
  const [attMonth, setAttMonth] = useState(() => todayISO().slice(0, 7)); // IST-safe YYYY-MM
  const [colDayStart, setColDayStart] = useState(1); // 0-based column index of Day 1
  const [colWage, setColWage] = useState(-1);
  const [targetSubcontractId, setTargetSubcontractId] = useState('');
  const [colQty, setColQty] = useState(-1);
  const [colRate, setColRate] = useState(-1);
  // Phase 3 Fuel & Machine log mapping
  const [colOpenMeter, setColOpenMeter] = useState(-1);
  const [colCloseMeter, setColCloseMeter] = useState(-1);
  const [colDiesel, setColDiesel] = useState(-1);

  const [targetHolderId, setTargetHolderId] = useState(cashHolders[0]?.id || '');
  const [targetProjectId, setTargetProjectId] = useState(projects[0]?.id || '');
  const [defaultCostBucket, setDefaultCostBucket] = useState<CostBucket>('overhead');

  const [importing, setImporting] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [demoProgress, setDemoProgress] = useState('');
  const [resultMsg, setResultMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [history, setHistory] = useState<ImportBatch[]>([]);
  const demoAlreadyLoaded = projects.some((p) => p.id === DEMO_MARKER_PROJECT_ID);

  const handleLoadDemoCompany = async () => {
    if (!profile) return;
    if (demoAlreadyLoaded) {
      setResultMsg('Demo company (Shree Bharat Infra & Roads) is already loaded! Open Owner Dashboards, Fleet, Subcontracts, or click Binder PDF to showcase.');
      return;
    }
    setErrorMsg('');
    setResultMsg('');
    setSeedingDemo(true);
    try {
      const res = await seedDemoCompany(profile, settings, setDemoProgress);
      setResultMsg(`Demo company loaded (${res.created} records across ALL modules & 13 planted red flags)! Open Owner Dashboards, Fleet, Subcontracts, Plant, or click Binder PDF.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Demo load failed');
    } finally {
      setSeedingDemo(false);
      setDemoProgress('');
    }
  };

  // Smart auto-detect importKind + column mapping from sheet name & header row
  const autoMapSheet = (sheet: { name: string; rawRows: unknown[][] }, hRow = 1) => {
    const sName = sheet.name.toLowerCase();
    const detectedKind: ImportKind = sName.includes('part')
      ? 'parties'
      : sName.includes('attend')
        ? 'attendance'
        : sName.includes('subcontract')
          ? 'subcontract'
          : sName.includes('fuel') || sName.includes('diesel')
            ? 'fuel'
            : sName.includes('machine') || sName.includes('jcb') || sName.includes('fleet')
              ? 'machines'
              : sName.includes('procure') || sName.includes('weigh') || sName.includes('crusher')
                ? 'procurement'
                : 'cashbook';
    setImportKind(detectedKind);
    const hdr = (sheet.rawRows[Math.max(0, hRow - 1)] || []).map((c) =>
      String(c ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
    );
    const find = (...keys: string[]) => hdr.findIndex((h) => keys.some((k) => h === k || h.includes(k)));
    setColDate(find('date'));
    setColParticular(find('particular', 'note', 'desc', 'remark', 'material'));
    setColParty(
      detectedKind === 'parties' || detectedKind === 'attendance'
        ? find('name', 'party', 'person', 'worker')
        : detectedKind === 'fuel'
          ? find('pump', 'party', 'supplier')
          : detectedKind === 'machines'
            ? find('machine', 'asset', 'vehicle', 'code')
            : find('party', 'supplier', 'subcontractor', 'name')
    );
    setColOutflow(find('outflow', 'paid', 'debit', 'amountinr', 'amount'));
    setColInflow(find('inflow', 'credit', 'received'));
    setColMode(find('mode', 'paytype', 'paymenttype'));
    setColPartyType(find('type', 'role', 'category'));
    setColPhone(find('phone', 'mobile'));
    setColOpening(find('opening', 'balance'));
    setColQty(find('qty', 'litres', 'netkg', 'gross'));
    setColRate(find('rate', 'wage'));
    setColOpenMeter(find('openmeter', 'open'));
    setColCloseMeter(find('closemeter', 'close'));
    setColDiesel(find('diesel', 'fuel'));
    setColWage(find('dailywage', 'wage'));
    const d1 = hdr.findIndex((h) => h === 'd1' || h === '1');
    if (d1 >= 0) setColDayStart(d1);
  };

  // 1-Click Auto-Import ALL sheets from uploaded Excel (skips README/summary, auto-maps columns!)
  const handleAutoImportAllSheets = async () => {
    if (!workbook || !profile) return;
    setErrorMsg('');
    setResultMsg('');
    setImporting(true);
    const nowIso = new Date().toISOString();
    const defaultProj = targetProjectId || projects[0]?.id || '';
    const defaultHolder = targetHolderId || cashHolders[0]?.id || '';
    const summary: string[] = [];

    try {
      const sheetKind = (name: string): ImportKind | null => {
        const s = name.toLowerCase();
        if (s.includes('readme') || s.includes('intro') || s.includes('master') || s.includes('boq') || s.includes('project') || s.includes('transfer') || s.includes('hmp') || s.includes('dispatch') || s.includes('dpr') || s.includes('ra_bill') || s.includes('rent') || s.includes('cash_close')) return null;
        if (s.includes('part')) return 'parties';
        if (s.includes('cash')) return 'cashbook';
        if (s.includes('fuel') || s.includes('diesel')) return 'fuel';
        if (s.includes('machine') || s.includes('jcb') || s.includes('fleet')) return 'machines';
        if (s.includes('procure') || s.includes('weigh') || s.includes('crusher')) return 'procurement';
        return null;
      };

      // Local party lookup map updated immediately as parties are imported (avoids stale React state closure!)
      const partyLookup = new Map<string, string>();
      for (const p of parties) partyLookup.set(p.name.trim().toLowerCase(), p.id);

      // Order: parties first so names exist, then cashbook / fuel / machines / procurement
      const order: ImportKind[] = ['parties', 'cashbook', 'fuel', 'machines', 'procurement'];
      for (const wanted of order) {
        for (const sh of workbook.sheets) {
          if (sheetKind(sh.name) !== wanted) continue;
          const hdr = (sh.rawRows[0] || []).map((c) => String(c ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
          const col = (...keys: string[]) => hdr.findIndex((h) => keys.some((k) => h === k || h.includes(k)));
          const batchId = newClientId('impb');
          const batchMeta: ImportBatch = {
            id: batchId,
            fileName: workbook.fileName,
            sheetName: sh.name,
            importType: wanted,
            status: 'completed',
            totalRows: Math.max(0, sh.rawRows.length - 1),
            importedRows: 0,
            skippedRows: 0,
            errorRows: 0,
            summary: { sourceTotalPaise: 0, importedTotalPaise: 0, diffPaise: 0 },
            createdBy: profile.uid,
            createdAt: nowIso,
            updatedAt: nowIso,
            completedAt: nowIso,
          };

          if (wanted === 'parties') {
            const cName = col('name', 'party');
            const cType = col('type', 'role');
            const cPhone = col('phone', 'mobile');
            const cOpen = col('opening', 'balance');
            const list: Party[] = [];
            for (let i = 1; i < sh.rawRows.length; i++) {
              const r = sh.rawRows[i] || [];
              if (isSubtotalOrSummaryRow(r).isSubtotal) continue;
              const name = String(cName >= 0 ? r[cName] : r[0] ?? '').trim();
              if (!name) continue;
              const rt = String(cType >= 0 ? r[cType] : '').toLowerCase();
              const pType: PartyType = rt.includes('crush') ? 'crusher' : rt.includes('sand') ? 'sand' : rt.includes('cement') ? 'cement' : rt.includes('steel') ? 'steel' : rt.includes('bitu') ? 'bitumen' : rt.includes('pump') || rt.includes('fuel') ? 'fuel_pump' : rt.includes('hire') ? 'hire_owner' : rt.includes('sub') ? 'subcontractor' : rt.includes('land') ? 'landlord' : rt.includes('staff') ? 'staff' : rt.includes('labour') ? 'labour' : 'other';
              const newP: Party = {
                id: makeImportDocId('party', workbook.fileName, sh.name, i + 1, name),
                name,
                type: pType,
                phone: cPhone >= 0 ? String(r[cPhone] ?? '').trim() || undefined : undefined,
                openingBalancePaise: cOpen >= 0 ? toPaise(r[cOpen] as string | number) : 0,
                openingDate: '',
                projectIds: defaultProj ? [defaultProj] : [],
                active: true,
                deleted: false,
                importMeta: { batchId, fileName: workbook.fileName, sheetName: sh.name, rowNumber: i + 1, importedAt: nowIso, importedBy: profile.uid },
                clientCreatedAt: nowIso,
              };
              list.push(newP);
              partyLookup.set(name.toLowerCase(), newP.id);
            }
            if (list.length > 0) {
              batchMeta.importedRows = list.length;
              const res = await commitPartiesImport(profile, batchMeta, list);
              summary.push(`Parties: +${res.importedCount}`);
            }
          } else if (wanted === 'cashbook' && defaultHolder) {
            const cDate = col('date');
            const cPart = col('particular', 'note', 'desc');
            const cOut = col('outflow', 'paid', 'debit');
            const cIn = col('inflow', 'received', 'credit');
            const cMode = col('mode');
            const list: CashEntry[] = [];
            for (let i = 1; i < sh.rawRows.length; i++) {
              const r = sh.rawRows[i] || [];
              if (isSubtotalOrSummaryRow(r).isSubtotal) continue;
              const pd = parseExcelDate(cDate >= 0 ? r[cDate] : '');
              if (!pd.iso) continue;
              const outP = cOut >= 0 ? toPaise(r[cOut] as string | number) : 0;
              const inP = cIn >= 0 ? toPaise(r[cIn] as string | number) : 0;
              const isIn = inP > 0 && outP <= 0;
              const amt = isIn ? inP : outP;
              if (amt <= 0) continue;
              const mRaw = String(cMode >= 0 ? r[cMode] : '').toLowerCase();
              const mode: PaymentMode = mRaw.includes('upi') ? 'upi' : mRaw.includes('bank') ? 'bank' : mRaw.includes('cheq') ? 'cheque' : 'cash';
              list.push({
                id: makeImportDocId('cashbook', workbook.fileName, sh.name, i + 1, `${pd.iso}|${amt}`),
                date: pd.iso,
                fy: getFY(pd.iso, settings.fyStartMonth),
                holderId: defaultHolder,
                entryType: isIn ? 'topup' : 'expense',
                amountPaise: amt,
                mode,
                category: isIn ? 'Top-up' : defaultCostBucket,
                costBucket: isIn ? 'transfer' : defaultCostBucket,
                projectId: defaultProj || undefined,
                particular: String(cPart >= 0 ? r[cPart] : 'Imported row').trim().slice(0, 500) || 'Imported row',
                createdBy: profile.uid,
                deleted: false,
                importMeta: { batchId, fileName: workbook.fileName, sheetName: sh.name, rowNumber: i + 1, importedAt: nowIso, importedBy: profile.uid },
                clientCreatedAt: nowIso,
              });
            }
            if (list.length > 0) {
              batchMeta.importedRows = list.length;
              const res = await commitCashbookImport(profile, batchMeta, list);
              summary.push(`Cashbook: +${res.importedCount}`);
            }
          } else if (wanted === 'fuel' && defaultProj) {
            const cDate = col('date');
            const cLit = col('litres', 'qty');
            const cRate = col('rate');
            const cPump = col('pump', 'party');
            const cSlip = col('slip');
            const list: FuelPurchase[] = [];
            for (let i = 1; i < sh.rawRows.length; i++) {
              const r = sh.rawRows[i] || [];
              if (isSubtotalOrSummaryRow(r).isSubtotal) continue;
              const pd = parseExcelDate(cDate >= 0 ? r[cDate] : '');
              const qtyMl = toMl(cLit >= 0 ? (r[cLit] as string | number) : 0);
              const rateP = toPaise(cRate >= 0 ? (r[cRate] as string | number) : 0);
              const amtP = calcFuelAmountPaise(qtyMl, rateP);
              // Firestore rules require amountPaise > 0 — skip zero-rate fuel rows cleanly!
              if (!pd.iso || qtyMl <= 0 || amtP <= 0) continue;
              const pumpName = String(cPump >= 0 ? r[cPump] : 'Fuel Pump').trim() || 'Fuel Pump';
              const matchedPumpId =
                partyLookup.get(pumpName.toLowerCase()) ||
                makeImportDocId('party', workbook.fileName, 'auto_pump', 0, pumpName);
              list.push({
                id: makeImportDocId('fuel', workbook.fileName, sh.name, i + 1, `${pd.iso}|${qtyMl}`),
                date: pd.iso,
                fy: getFY(pd.iso, settings.fyStartMonth),
                projectId: defaultProj,
                pumpPartyId: matchedPumpId,
                pumpName,
                slipNo: cSlip >= 0 ? String(r[cSlip] ?? '').trim() || undefined : undefined,
                qtyMl,
                ratePaisePerL: rateP,
                amountPaise: amtP,
                paymentType: 'credit',
                createdBy: profile.uid,
                deleted: false,
                importMeta: { batchId, fileName: workbook.fileName, sheetName: sh.name, rowNumber: i + 1, importedAt: nowIso, importedBy: profile.uid },
                clientCreatedAt: nowIso,
              });
            }
            // Item 10: auto-create missing pump party masters referenced by imported fuel rows
            const createdPumpIds = new Set<string>();
            for (const row of list) {
              if (
                !createdPumpIds.has(row.pumpPartyId) &&
                !parties.some((p) => p.id === row.pumpPartyId) &&
                !Array.from(partyLookup.values()).includes(row.pumpPartyId)
              ) {
                createdPumpIds.add(row.pumpPartyId);
                await saveMasterDoc<Party>(
                  'parties',
                  profile,
                  {
                    id: row.pumpPartyId,
                    name: row.pumpName || 'Fuel Pump',
                    type: 'fuel_pump',
                    projectIds: [defaultProj],
                    openingBalancePaise: 0,
                    openingDate: row.date,
                    active: true,
                    deleted: false,
                    clientCreatedAt: nowIso,
                  },
                  null,
                  'Auto-created during Excel fuel import'
                );
                partyLookup.set((row.pumpName || 'fuel pump').toLowerCase(), row.pumpPartyId);
              }
            }
            if (list.length > 0) {
              batchMeta.importedRows = list.length;
              const res = await commitFuelImport(profile, batchMeta, list, { fyStartMonth: settings.fyStartMonth });
              summary.push(`Fuel: +${res.importedCount}`);
            }
          } else if (wanted === 'machines' && defaultProj) {
            const cDate = col('date');
            const cMach = col('machine', 'code', 'asset');
            const cOpen = col('openmeter', 'open');
            const cClose = col('closemeter', 'close');
            const cHrs = col('runninghrs', 'hrs');
            const cDsl = col('diesel');
            const list: MachineLog[] = [];
            for (let i = 1; i < sh.rawRows.length; i++) {
              const r = sh.rawRows[i] || [];
              if (isSubtotalOrSummaryRow(r).isSubtotal) continue;
              const pd = parseExcelDate(cDate >= 0 ? r[cDate] : '');
              if (!pd.iso) continue;
              const mName = String(cMach >= 0 ? r[cMach] : 'Machine').trim() || 'Machine';
              const openT = cOpen >= 0 ? toReadingTenths(r[cOpen] as string | number) : undefined;
              const closeT = cClose >= 0 ? toReadingTenths(r[cClose] as string | number) : undefined;
              const hrs = cHrs >= 0 ? Number(r[cHrs]) || 0 : 0;
              const mins = openT !== undefined && closeT !== undefined && closeT > openT ? meterTenthsToMinutes(openT, closeT) : Math.round(hrs * 60);
              const dMl = toMl(cDsl >= 0 ? (r[cDsl] as string | number) : 0);
              const matched = assets.find((a) => mName.toLowerCase().includes(a.code.toLowerCase()) || mName.toLowerCase().includes(a.name.toLowerCase()));
              const normVeh = matched?.code || normalizeVehicleCode(mName);
              list.push({
                id: makeImportDocId('mlog', workbook.fileName, sh.name, i + 1, `${pd.iso}|${mName}`),
                date: pd.iso,
                fy: getFY(pd.iso, settings.fyStartMonth),
                projectId: defaultProj,
                assetId: matched?.id || makeImportDocId('asset', workbook.fileName, 'auto_asset', 0, normVeh || mName),
                assetName: matched?.name || mName,
                assetCode: normVeh,
                status: mins > 0 ? 'working' : 'no_work',
                openReadingTenths: openT,
                closeReadingTenths: closeT,
                runningMinutes: mins,
                dieselMl: dMl,
                createdBy: profile.uid,
                deleted: false,
                importMeta: { batchId, fileName: workbook.fileName, sheetName: sh.name, rowNumber: i + 1, importedAt: nowIso, importedBy: profile.uid },
                clientCreatedAt: nowIso,
              });
            }
            // Item 10: auto-create missing asset masters referenced by imported machine logs
            const knownAssetIds = new Set(assets.map((a) => a.id));
            for (const row of list) {
              if (!knownAssetIds.has(row.assetId)) {
                knownAssetIds.add(row.assetId);
                await saveMasterDoc<Asset>(
                  'assets',
                  profile,
                  {
                    id: row.assetId,
                    code: row.assetCode || 'UNIT',
                    name: row.assetName || 'Imported Machine',
                    type: 'other',
                    ownership: 'own',
                    currentProjectId: defaultProj,
                    deployedSince: row.date,
                    active: true,
                    deleted: false,
                    clientCreatedAt: nowIso,
                  },
                  null,
                  'Auto-created during Excel machine import'
                );
              }
            }
            if (list.length > 0) {
              batchMeta.importedRows = list.length;
              const res = await commitMachineLogsImport(profile, batchMeta, list, { fyStartMonth: settings.fyStartMonth });
              summary.push(`Machines: +${res.importedCount}`);
            }
          } else if (wanted === 'procurement' && defaultProj) {
            const cDate = col('date');
            const cSup = col('supplier', 'party');
            const cMat = col('material', 'item');
            const cCh = col('challan');
            const cVeh = col('vehicle');
            const cGr = col('gross');
            const cTa = col('tare');
            const cQty = col('qty');
            const cRate = col('rate');
            const list: Procurement[] = [];
            for (let i = 1; i < sh.rawRows.length; i++) {
              const r = sh.rawRows[i] || [];
              if (isSubtotalOrSummaryRow(r).isSubtotal) continue;
              const pd = parseExcelDate(cDate >= 0 ? r[cDate] : '');
              if (!pd.iso) continue;
              const gross = Math.round(Number(cGr >= 0 ? r[cGr] : 0) || 0);
              const tare = Math.round(Number(cTa >= 0 ? r[cTa] : 0) || 0);
              const netKg = gross > tare ? calcWeighbridgeNet(gross, tare).computedNetKg : 0;
              const rateP = toPaise(cRate >= 0 ? (r[cRate] as string | number) : 0);
              const qtyVal = netKg > 0 ? netKg / 1000 : Number(cQty >= 0 ? r[cQty] : 0) || 0;
              if (qtyVal <= 0) continue;
              const matName = String(cMat >= 0 ? r[cMat] : 'Material').trim() || 'Material';
              const supName = String(cSup >= 0 ? r[cSup] : 'Supplier').trim() || 'Supplier';
              const qtyScaledVal = netKg > 0 ? netKg * 1000 : toQtyScaled(qtyVal);
              const amtP = netKg > 0 ? calcWeightAmountPaise(netKg, rateP) : Math.round(qtyVal * rateP);
              if (amtP <= 0) continue;
              list.push({
                id: makeImportDocId('proc', workbook.fileName, sh.name, i + 1, `${pd.iso}|${qtyVal}`),
                date: pd.iso,
                fy: getFY(pd.iso, settings.fyStartMonth),
                projectId: defaultProj,
                partyId: partyLookup.get(supName.toLowerCase()) || makeImportDocId('party', workbook.fileName, 'auto_sup', 0, supName),
                partyName: supName,
                materialId: materials.find((m) => m.name.toLowerCase() === matName.toLowerCase())?.id || makeImportDocId('material', workbook.fileName, 'auto_mat', 0, matName),
                materialName: matName,
                challanOrRstNo: cCh >= 0 ? String(r[cCh] ?? '').trim() || undefined : undefined,
                vehicleCode: cVeh >= 0 ? normalizeVehicleCode(String(r[cVeh] ?? '')) || undefined : undefined,
                grossKg: gross || undefined,
                tareKg: tare || undefined,
                netKg: netKg || undefined,
                qtyScaled: qtyScaledVal,
                unit: netKg > 0 ? 'kg' : 'unit',
                ratePaise: rateP,
                amountPaise: amtP,
                createdBy: profile.uid,
                deleted: false,
                importMeta: { batchId, fileName: workbook.fileName, sheetName: sh.name, rowNumber: i + 1, importedAt: nowIso, importedBy: profile.uid },
                clientCreatedAt: nowIso,
              });
            }
            // Item 10: auto-create missing supplier parties & materials referenced by imported procurements
            const knownMatIds = new Set(materials.map((m) => m.id));
            const knownPartyIds = new Set([...parties.map((p) => p.id), ...partyLookup.values()]);
            for (const row of list) {
              if (!knownPartyIds.has(row.partyId)) {
                knownPartyIds.add(row.partyId);
                await saveMasterDoc<Party>(
                  'parties',
                  profile,
                  {
                    id: row.partyId,
                    name: row.partyName || 'Supplier',
                    type: 'other',
                    projectIds: [defaultProj],
                    openingBalancePaise: 0,
                    openingDate: row.date,
                    active: true,
                    deleted: false,
                    clientCreatedAt: nowIso,
                  },
                  null,
                  'Auto-created during Excel procurement import'
                );
                partyLookup.set((row.partyName || 'supplier').toLowerCase(), row.partyId);
              }
              if (!knownMatIds.has(row.materialId)) {
                knownMatIds.add(row.materialId);
                await saveMasterDoc<Material>(
                  'materials',
                  profile,
                  {
                    id: row.materialId,
                    name: row.materialName || 'Material',
                    category: 'consumable',
                    unit: row.unit || 'unit',
                    active: true,
                    deleted: false,
                    clientCreatedAt: nowIso,
                  },
                  null,
                  'Auto-created during Excel procurement import'
                );
              }
            }
            if (list.length > 0) {
              batchMeta.importedRows = list.length;
              const res = await commitProcurementImport(profile, batchMeta, list, { fyStartMonth: settings.fyStartMonth });
              summary.push(`Procurement: +${res.importedCount}`);
            }
          }
        }
      }

      setResultMsg(
        summary.length > 0
          ? `Auto-Imported ALL matching sheets! ${summary.join(' · ')}`
          : 'No importable sheets found (check sheet names or use manual mapping below).'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Auto-import failed');
    } finally {
      setImporting(false);
    }
  };

  useEffect(() => {
    if (profile?.role === 'owner' || profile?.role === 'accountant') {
      return subscribeCollection<ImportBatch>('importBatches', setHistory, {
        orderField: 'createdAt',
        orderDir: 'desc',
        max: 25,
      });
    }
  }, [profile?.role]);

  const currentSheet = workbook?.sheets[sheetIdx];
  const headerCells = useMemo(() => {
    if (!currentSheet) return [];
    const r = currentSheet.rawRows[Math.max(0, headerRow - 1)] || [];
    return r.map((c, idx) => ({
      idx,
      label: String(c ?? '').trim() || `Col ${idx + 1}`,
    }));
  }, [currentSheet, headerRow]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setResultMsg('');
    try {
      const parsed = await parseWorkbookFile(file);
      setWorkbook(parsed);
      // Automatically skip README / intro sheets when selecting default tab
      let startIdx = parsed.sheets.findIndex(
        (s) => !s.name.toLowerCase().includes('readme') && !s.name.toLowerCase().includes('intro')
      );
      if (startIdx < 0) startIdx = 0;
      setSheetIdx(startIdx);
      setHeaderRow(1);
      autoMapSheet(parsed.sheets[startIdx], 1);
      setStep(2);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse workbook');
    }
  };

  // Build preview rows with error/flag/subtotal/ditto/alias checks
  const preview = useMemo(() => {
    if (!currentSheet || !workbook) return { rows: [] as PreviewRow[], sourceTotalPaise: 0, importableTotalPaise: 0, skippedCount: 0, flaggedCount: 0 };
    const rows: PreviewRow[] = [];
    let lastDateISO = '';
    let lastParticular = '';
    let sourceTotalPaise = 0;
    let importableTotalPaise = 0;
    let skippedCount = 0;
    let flaggedCount = 0;

    for (let i = headerRow; i < currentSheet.rawRows.length; i++) {
      const raw = currentSheet.rawRows[i] || [];
      const excelRow = i + 1;
      const sub = isSubtotalOrSummaryRow(raw);
      if (sub.isSubtotal) {
        if (sub.reason !== 'Blank row') {
          rows.push({ excelRow, raw, skipReason: sub.reason });
          skippedCount++;
        }
        continue;
      }

      if (importKind === 'cashbook') {
        const rawDateCell = colDate >= 0 ? raw[colDate] : '';
        let dateISO = '';
        let flagReason = '';
        if (isDittoMark(rawDateCell) && lastDateISO) {
          dateISO = lastDateISO;
        } else {
          const pd = parseExcelDate(rawDateCell);
          if (pd.flagged) {
            flagReason = pd.flagReason || 'Suspect date';
            flaggedCount++;
          }
          if (pd.iso) {
            dateISO = pd.iso;
            lastDateISO = pd.iso;
          }
        }

        const outVal = colOutflow >= 0 ? toPaise(raw[colOutflow] as string | number) : 0;
        const inVal = colInflow >= 0 ? toPaise(raw[colInflow] as string | number) : 0;
        const isInflow = inVal > 0 && outVal <= 0;
        const amountPaise = isInflow ? inVal : outVal > 0 ? outVal : Math.abs(inVal);
        sourceTotalPaise += amountPaise;

        let part = colParticular >= 0 ? String(raw[colParticular] ?? '').trim() : '';
        if (isDittoMark(part) && lastParticular) part = lastParticular;
        else if (part) lastParticular = part;

        const rawParty = colParty >= 0 ? String(raw[colParty] ?? '').trim() : '';
        const aliasMatch = rawParty ? findAliasMatch(rawParty, aliases, 'party') : undefined;
        const resolvedPartyName = aliasMatch?.canonicalName || rawParty;
        const matchedParty = resolvedPartyName
          ? parties.find((p) => p.name.trim().toLowerCase() === resolvedPartyName.toLowerCase())
          : undefined;

        const modeRaw = colMode >= 0 ? String(raw[colMode] ?? '').toLowerCase() : '';
        const mode: PaymentMode = modeRaw.includes('upi')
          ? 'upi'
          : modeRaw.includes('bank') || modeRaw.includes('neft')
            ? 'bank'
            : modeRaw.includes('cheq') || modeRaw.includes('chq')
              ? 'cheque'
              : 'cash';

        if (!dateISO || amountPaise <= 0) {
          rows.push({
            excelRow,
            raw,
            skipReason: !dateISO ? `Bad/missing date: ${flagReason}` : 'Zero or missing amount',
            flagReason,
          });
          skippedCount++;
          continue;
        }

        const dupId = makeImportDocId(
          'cashbook',
          workbook.fileName,
          currentSheet.name,
          excelRow,
          `${dateISO}|${amountPaise}`
        );
        importableTotalPaise += amountPaise;
        rows.push({
          excelRow,
          raw,
          dateISO,
          particular: part || 'Imported cash row',
          partyText: aliasMatch ? `${rawParty} → ${aliasMatch.canonicalName}` : rawParty,
          partyId: matchedParty?.id,
          amountPaise,
          isInflow,
          mode,
          flagReason: flagReason || undefined,
          dupId,
        });
      } else if (importKind === 'attendance') {
        // Attendance Grid: Days 1–31 across -> expand into one daily record per person per date!
        const [yyStr, mmStr] = attMonth.split('-');
        const yy = Number(yyStr);
        const mm = Number(mmStr);
        const rawName = colParty >= 0 ? String(raw[colParty] ?? '').trim() : String(raw[0] ?? '').trim();
        if (!rawName) {
          rows.push({ excelRow, raw, skipReason: 'Missing person name' });
          skippedCount++;
          continue;
        }
        const aliasMatch = findAliasMatch(rawName, aliases, 'party');
        const resolvedName = aliasMatch?.canonicalName || rawName;
        const matchedParty = parties.find((p) => p.name.trim().toLowerCase() === resolvedName.toLowerCase());
        const wagePaise = colWage >= 0 ? Math.max(0, toPaise(raw[colWage] as string | number)) : 0;

        let personDays = 0;
        for (let day = 1; day <= 31; day++) {
          if (!isValidCalendarDate(yy, mm, day)) break;
          const cellVal = raw[colDayStart + day - 1];
          const code = parseAttendanceCell(cellVal);
          if (!code || code === 'A') continue;
          const units = attendanceCodeToUnits(code);
          const dISO = toISODate(yy, mm, day);
          const earned = calcDailyWagePaise(units, wagePaise);
          personDays += units / 2;
          sourceTotalPaise += earned;
          importableTotalPaise += earned;
          rows.push({
            excelRow,
            raw,
            dateISO: dISO,
            partyText: aliasMatch ? `${rawName} → ${resolvedName}` : resolvedName,
            partyId: matchedParty?.id,
            particular: `${code} (${units / 2}d)`,
            amountPaise: earned,
            dupId: makeImportDocId('attendance', workbook.fileName, currentSheet.name, excelRow, `${dISO}|${resolvedName}`),
          });
        }
        if (personDays === 0) {
          rows.push({ excelRow, raw, partyText: resolvedName, skipReason: 'No P/H days found in row' });
          skippedCount++;
        }
      } else if (importKind === 'subcontract') {
        const rawDateCell = colDate >= 0 ? raw[colDate] : '';
        const pd = parseExcelDate(rawDateCell);
        const qtyVal = colQty >= 0 ? toQtyScaled(raw[colQty] as string | number) : 0;
        const scObj = subcontracts.find((s) => s.id === targetSubcontractId);
        const ratePaise =
          colRate >= 0 && raw[colRate] !== ''
            ? Math.max(0, toPaise(raw[colRate] as string | number))
            : scObj?.currentRatePaise || 0;
        const amt = calcSubcontractAmountPaise(qtyVal, ratePaise);
        sourceTotalPaise += amt;
        if (!pd.iso || qtyVal <= 0) {
          rows.push({ excelRow, raw, skipReason: !pd.iso ? `Bad date: ${pd.flagReason}` : 'Zero qty' });
          skippedCount++;
          continue;
        }
        importableTotalPaise += amt;
        rows.push({
          excelRow,
          raw,
          dateISO: pd.iso,
          particular: colParticular >= 0 ? String(raw[colParticular] ?? '') : `${qtyVal / 1000} ${scObj?.unit || ''}`,
          partyText: scObj?.description || 'Subcontract',
          amountPaise: amt,
          flagReason: pd.flagged ? pd.flagReason : undefined,
          dupId: makeImportDocId('subcontract', workbook.fileName, currentSheet.name, excelRow, `${pd.iso}|${qtyVal}`),
        });
      } else if (importKind === 'fuel') {
        const pd = parseExcelDate(colDate >= 0 ? raw[colDate] : '');
        const qtyMl = colQty >= 0 ? toMl(raw[colQty] as string | number) : 0;
        const ratePaise = colRate >= 0 ? Math.max(0, toPaise(raw[colRate] as string | number)) : 0;
        const amt = calcFuelAmountPaise(qtyMl, ratePaise);
        sourceTotalPaise += amt;
        if (!pd.iso || qtyMl <= 0) {
          rows.push({ excelRow, raw, skipReason: !pd.iso ? `Bad date: ${pd.flagReason}` : 'Zero litres' });
          skippedCount++;
          continue;
        }
        importableTotalPaise += amt;
        rows.push({
          excelRow,
          raw,
          dateISO: pd.iso,
          partyText: colParty >= 0 ? String(raw[colParty] ?? '') : 'Pump',
          particular: `${qtyMl / 1000} L`,
          amountPaise: amt,
          flagReason: pd.flagged ? pd.flagReason : undefined,
          dupId: makeImportDocId('fuel', workbook.fileName, currentSheet.name, excelRow, `${pd.iso}|${qtyMl}`),
        });
      } else if (importKind === 'machines') {
        const pd = parseExcelDate(colDate >= 0 ? raw[colDate] : '');
        const rawCode = colParty >= 0 ? String(raw[colParty] ?? '').trim() : '';
        const normCode = rawCode ? normalizeVehicleCode(rawCode) : '';
        const matchedAsset = assets.find((a) => a.code === normCode);
        const openT = colOpenMeter >= 0 ? toReadingTenths(raw[colOpenMeter] as string | number) : undefined;
        const closeT = colCloseMeter >= 0 ? toReadingTenths(raw[colCloseMeter] as string | number) : undefined;
        const dieselMl = colDiesel >= 0 ? toMl(raw[colDiesel] as string | number) : 0;
        if (!pd.iso || (!normCode && dieselMl <= 0 && openT === undefined)) {
          rows.push({ excelRow, raw, skipReason: !pd.iso ? `Bad date: ${pd.flagReason}` : 'Empty machine row' });
          skippedCount++;
          continue;
        }
        rows.push({
          excelRow,
          raw,
          dateISO: pd.iso,
          partyText: matchedAsset ? `${rawCode} → ${matchedAsset.name} (${matchedAsset.code})` : `${rawCode} (${normCode})`,
          particular: `${openT ?? '?'} → ${closeT ?? '?'} | ${dieselMl / 1000} L`,
          amountPaise: dieselMl,
          flagReason: pd.flagged ? pd.flagReason : undefined,
          dupId: makeImportDocId('machines', workbook.fileName, currentSheet.name, excelRow, `${pd.iso}|${normCode}|${dieselMl}`),
        });
      } else if (importKind === 'procurement') {
        const pd = parseExcelDate(colDate >= 0 ? raw[colDate] : '');
        const gross = colOpenMeter >= 0 ? Number(raw[colOpenMeter]) || 0 : 0;
        const tare = colCloseMeter >= 0 ? Number(raw[colCloseMeter]) || 0 : 0;
        const excelNet = colQty >= 0 && raw[colQty] !== '' ? Number(raw[colQty]) : undefined;
        const wb = calcWeighbridgeNet(gross, tare, excelNet);
        const ratePaise = colRate >= 0 ? Math.max(0, toPaise(raw[colRate] as string | number)) : 0;
        const amt = calcWeightAmountPaise(wb.computedNetKg, ratePaise);
        sourceTotalPaise += amt;
        if (!pd.iso || wb.computedNetKg <= 0) {
          rows.push({ excelRow, raw, skipReason: !pd.iso ? `Bad date: ${pd.flagReason}` : 'Zero net weight' });
          skippedCount++;
          continue;
        }
        importableTotalPaise += amt;
        const flag = wb.mismatch
          ? `NET MISMATCH: Excel ${wb.sourceNetKg}kg vs Gross−Tare ${wb.computedNetKg}kg (diff ${wb.diffKg}kg)`
          : pd.flagged
            ? pd.flagReason
            : undefined;
        if (wb.mismatch) flaggedCount++;
        rows.push({
          excelRow,
          raw,
          dateISO: pd.iso,
          partyText: colParty >= 0 ? String(raw[colParty] ?? '') : 'Supplier',
          particular: `Gross ${gross} − Tare ${tare} = ${wb.computedNetKg} kg`,
          amountPaise: amt,
          flagReason: flag,
          dupId: makeImportDocId('procurement', workbook.fileName, currentSheet.name, excelRow, `${pd.iso}|${wb.computedNetKg}`),
        });
      } else {
        // Parties import
        const rawName = colParty >= 0 ? String(raw[colParty] ?? '').trim() : String(raw[0] ?? '').trim();
        if (!rawName) {
          rows.push({ excelRow, raw, skipReason: 'Missing party name' });
          skippedCount++;
          continue;
        }
        const aliasMatch = findAliasMatch(rawName, aliases, 'party');
        const openingPaise = colOpening >= 0 ? toPaise(raw[colOpening] as string | number) : 0;
        sourceTotalPaise += openingPaise;
        importableTotalPaise += openingPaise;
        rows.push({
          excelRow,
          raw,
          partyText: aliasMatch ? `${rawName} → ${aliasMatch.canonicalName}` : rawName,
          amountPaise: openingPaise,
          dupId: makeImportDocId('parties', workbook.fileName, currentSheet.name, excelRow, aliasMatch?.canonicalName || rawName),
        });
      }
    }

    return { rows, sourceTotalPaise, importableTotalPaise, skippedCount, flaggedCount };
  }, [currentSheet, workbook, headerRow, importKind, colDate, colOutflow, colInflow, colParticular, colParty, colMode, colOpening, colDayStart, colWage, attMonth, colQty, colRate, colOpenMeter, colCloseMeter, colDiesel, targetSubcontractId, subcontracts, aliases, parties, assets]);

  const reconciliation = computeReconciliation(preview.sourceTotalPaise, preview.importableTotalPaise);

  const handleConfirmImport = async () => {
    if (!profile || !workbook || !currentSheet) return;
    setErrorMsg('');
    if (importKind === 'cashbook' && !targetHolderId) {
      setErrorMsg('Select a Cash Holder to attach imported rows.');
      return;
    }

    setImporting(true);
    try {
      const batchId = newClientId('impb');
      const nowIso = new Date().toISOString();
      const validRows = preview.rows.filter((r) => !r.skipReason);

      const batchMeta: ImportBatch = {
        id: batchId,
        fileName: workbook.fileName,
        sheetName: currentSheet.name,
        importType: importKind,
        status: preview.flaggedCount > 0 || !reconciliation.matched ? 'partial' : 'completed',
        totalRows: preview.rows.length,
        importedRows: validRows.length,
        skippedRows: preview.skippedCount,
        errorRows: preview.flaggedCount,
        summary: {
          sourceTotalPaise: reconciliation.sourceTotalPaise,
          importedTotalPaise: reconciliation.importedTotalPaise,
          diffPaise: reconciliation.diffPaise,
        },
        createdBy: profile.uid,
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: nowIso,
      };

      if (importKind === 'cashbook') {
        const entries: CashEntry[] = validRows.map((r) => ({
          id: r.dupId || newClientId('imp'),
          date: r.dateISO!,
          fy: getFY(r.dateISO!, settings.fyStartMonth),
          holderId: targetHolderId,
          entryType: r.isInflow ? 'topup' : 'expense',
          amountPaise: r.amountPaise!,
          mode: r.mode || 'cash',
          category: r.isInflow ? 'Top-up' : defaultCostBucket,
          costBucket: r.isInflow ? 'transfer' : defaultCostBucket,
          projectId: targetProjectId || undefined,
          partyId: r.partyId,
          particular: (r.particular || 'Imported row').slice(0, 500),
          createdBy: profile.uid,
          deleted: false,
          importMeta: {
            batchId,
            fileName: workbook.fileName,
            sheetName: currentSheet.name,
            rowNumber: r.excelRow,
            importedAt: nowIso,
            importedBy: profile.uid,
          },
          clientCreatedAt: nowIso,
        }));
        const res = await commitCashbookImport(profile, batchMeta, entries);
        setResultMsg(
          `Done! Imported ${res.importedCount} rows, skipped ${res.skippedExistingCount} already-imported duplicates. Variance: ${formatINR(reconciliation.diffPaise)}`
        );
      } else if (importKind === 'attendance') {
        if (!targetProjectId) {
          setErrorMsg('Select a Project for attendance import.');
          setImporting(false);
          return;
        }
        const recs: AttendanceRecord[] = validRows.map((r) => {
          const cleanName = (r.partyText || '').includes('→')
            ? (r.partyText || '').split('→')[1].trim()
            : r.partyText || 'Worker';
          const code = (r.particular || '').startsWith('H') ? 'H' : 'P';
          const units = attendanceCodeToUnits(code);
          const pid = r.partyId || makeImportDocId('person', cleanName, 'att', 0, cleanName);
          return {
            id: `${r.dateISO}_${pid}_${targetProjectId}`,
            date: r.dateISO!,
            fy: getFY(r.dateISO!, settings.fyStartMonth),
            projectId: targetProjectId,
            personId: pid,
            personName: cleanName,
            status: code,
            dayUnits: units,
            wageRatePaise: units === 1 ? (r.amountPaise || 0) * 2 : r.amountPaise || 0,
            wageEarnedPaise: r.amountPaise || 0,
            khorakiPaise: 0,
            createdBy: profile.uid,
            deleted: false,
            importMeta: {
              batchId,
              fileName: workbook.fileName,
              sheetName: currentSheet.name,
              rowNumber: r.excelRow,
              importedAt: nowIso,
              importedBy: profile.uid,
            },
            clientCreatedAt: nowIso,
          };
        });
        const res = await commitAttendanceImport(profile, batchMeta, recs);
        setResultMsg(
          `Done! Expanded & imported ${res.importedCount} daily attendance rows (skipped ${res.skippedExistingCount} duplicates).`
        );
      } else if (importKind === 'subcontract') {
        const scObj = subcontracts.find((s) => s.id === targetSubcontractId);
        if (!scObj) {
          setErrorMsg('Select a target Subcontract Work Order.');
          setImporting(false);
          return;
        }
        const entries: SubcontractEntry[] = validRows.map((r) => {
          const qtyVal = colQty >= 0 ? toQtyScaled(r.raw[colQty] as string | number) : 0;
          const ratePaise =
            colRate >= 0 && r.raw[colRate] !== ''
              ? Math.max(0, toPaise(r.raw[colRate] as string | number))
              : scObj.currentRatePaise;
          return {
            id: r.dupId || newClientId('sce'),
            date: r.dateISO!,
            fy: getFY(r.dateISO!, settings.fyStartMonth),
            subcontractId: scObj.id,
            projectId: scObj.projectId,
            partyId: scObj.partyId,
            entryType: 'measurement',
            qtyScaled: qtyVal,
            unit: scObj.unit,
            ratePaiseApplied: ratePaise,
            amountPaise: calcSubcontractAmountPaise(qtyVal, ratePaise),
            remarks: r.particular || undefined,
            createdBy: profile.uid,
            deleted: false,
            importMeta: {
              batchId,
              fileName: workbook.fileName,
              sheetName: currentSheet.name,
              rowNumber: r.excelRow,
              importedAt: nowIso,
              importedBy: profile.uid,
            },
            clientCreatedAt: nowIso,
          };
        });
        const res = await commitSubcontractImport(profile, batchMeta, entries);
        setResultMsg(
          `Done! Imported ${res.importedCount} historical measurement rows (skipped ${res.skippedExistingCount} duplicates).`
        );
      } else if (importKind === 'fuel') {
        if (!targetProjectId) {
          setErrorMsg('Select a Project for diesel import.');
          setImporting(false);
          return;
        }
        const fpRows: FuelPurchase[] = validRows.map((r) => {
          const qtyMl = colQty >= 0 ? toMl(r.raw[colQty] as string | number) : 0;
          const ratePaisePerL = colRate >= 0 ? Math.max(0, toPaise(r.raw[colRate] as string | number)) : 0;
          return {
            id: r.dupId || newClientId('fp'),
            date: r.dateISO!,
            fy: getFY(r.dateISO!, settings.fyStartMonth),
            projectId: targetProjectId,
            pumpPartyId: makeImportDocId('pump', r.partyText || 'pump', 'fuel', 0, r.partyText || 'pump'),
            pumpName: r.partyText || 'Pump',
            qtyMl,
            ratePaisePerL,
            amountPaise: Math.max(1, calcFuelAmountPaise(qtyMl, ratePaisePerL)),
            paymentType: 'credit',
            createdBy: profile.uid,
            deleted: false,
            importMeta: {
              batchId,
              fileName: workbook.fileName,
              sheetName: currentSheet.name,
              rowNumber: r.excelRow,
              importedAt: nowIso,
              importedBy: profile.uid,
            },
            clientCreatedAt: nowIso,
          };
        });
        const res = await commitFuelImport(profile, batchMeta, fpRows);
        setResultMsg(`Done! Imported ${res.importedCount} diesel rows (skipped ${res.skippedExistingCount} duplicates).`);
      } else if (importKind === 'machines') {
        if (!targetProjectId) {
          setErrorMsg('Select a Project for machine log import.');
          setImporting(false);
          return;
        }
        const mlRows: MachineLog[] = validRows.map((r) => {
          const rawCode = colParty >= 0 ? String(r.raw[colParty] ?? '').trim() : '';
          const normCode = normalizeVehicleCode(rawCode || '0000');
          const matchedAsset = assets.find((a) => a.code === normCode);
          const openT = colOpenMeter >= 0 ? toReadingTenths(r.raw[colOpenMeter] as string | number) : undefined;
          const closeT = colCloseMeter >= 0 ? toReadingTenths(r.raw[colCloseMeter] as string | number) : undefined;
          const runningMinutes = openT !== undefined && closeT !== undefined && closeT > openT ? meterTenthsToMinutes(openT, closeT) : 0;
          const dieselMl = colDiesel >= 0 ? toMl(r.raw[colDiesel] as string | number) : 0;
          return {
            id: r.dupId || newClientId('ml'),
            date: r.dateISO!,
            fy: getFY(r.dateISO!, settings.fyStartMonth),
            projectId: targetProjectId,
            assetId: matchedAsset?.id || makeImportDocId('asset', normCode, 'fleet', 0, normCode),
            assetCode: normCode,
            assetName: matchedAsset?.name || rawCode || normCode,
            assetType: matchedAsset?.type,
            status: 'working',
            openReadingTenths: openT,
            closeReadingTenths: closeT,
            runningMinutes,
            dieselMl,
            createdBy: profile.uid,
            deleted: false,
            importMeta: {
              batchId,
              fileName: workbook.fileName,
              sheetName: currentSheet.name,
              rowNumber: r.excelRow,
              importedAt: nowIso,
              importedBy: profile.uid,
            },
            clientCreatedAt: nowIso,
          };
        });
        const res = await commitMachineLogsImport(profile, batchMeta, mlRows);
        setResultMsg(`Done! Imported ${res.importedCount} machine log rows (skipped ${res.skippedExistingCount} duplicates).`);
      } else if (importKind === 'procurement') {
        if (!targetProjectId) {
          setErrorMsg('Select a Project for procurement import.');
          setImporting(false);
          return;
        }
        const defaultMat = materials[0];
        const procRows: Procurement[] = validRows.map((r) => {
          const grossKg = colOpenMeter >= 0 ? Math.round(Number(r.raw[colOpenMeter]) || 0) : 0;
          const tareKg = colCloseMeter >= 0 ? Math.round(Number(r.raw[colCloseMeter]) || 0) : 0;
          const netKg = Math.max(0, grossKg - tareKg);
          const ratePaise = colRate >= 0 ? Math.max(0, toPaise(r.raw[colRate] as string | number)) : 0;
          return {
            id: r.dupId || newClientId('prc'),
            date: r.dateISO!,
            fy: getFY(r.dateISO!, settings.fyStartMonth),
            projectId: targetProjectId,
            partyId: makeImportDocId('supplier', r.partyText || 'sup', 'prc', 0, r.partyText || 'sup'),
            partyName: r.partyText || 'Supplier',
            materialId: defaultMat?.id || 'imported_agg',
            materialName: defaultMat?.name || 'Aggregate',
            grossKg,
            tareKg,
            netKg,
            qtyScaled: netKg * 1000,
            unit: 'kg',
            ratePaise,
            amountPaise: calcWeightAmountPaise(netKg, ratePaise),
            createdBy: profile.uid,
            deleted: false,
            importMeta: {
              batchId,
              fileName: workbook.fileName,
              sheetName: currentSheet.name,
              rowNumber: r.excelRow,
              importedAt: nowIso,
              importedBy: profile.uid,
            },
            clientCreatedAt: nowIso,
          };
        });
        const res = await commitProcurementImport(profile, batchMeta, procRows);
        setResultMsg(`Done! Imported ${res.importedCount} weighbridge rows (skipped ${res.skippedExistingCount} duplicates).`);
      } else {
        const newParties: Party[] = validRows.map((r) => {
          const cleanName = (r.partyText || '').includes('→')
            ? (r.partyText || '').split('→')[1].trim()
            : r.partyText || 'Party';
          const rawType = colPartyType >= 0 ? String(r.raw[colPartyType] ?? '').toLowerCase() : 'other';
          const pType: PartyType = rawType.includes('crush')
            ? 'crusher'
            : rawType.includes('sand') || rawType.includes('balu')
              ? 'sand'
              : rawType.includes('cement')
                ? 'cement'
                : rawType.includes('sub') || rawType.includes('peti')
                  ? 'subcontractor'
                  : rawType.includes('pump') || rawType.includes('fuel')
                    ? 'fuel_pump'
                    : rawType.includes('staff') || rawType.includes('munshi')
                      ? 'staff'
                      : 'other';
          return {
            id: r.dupId || newClientId('pty'),
            name: cleanName,
            type: pType,
            phone: colPhone >= 0 ? String(r.raw[colPhone] ?? '').trim() || undefined : undefined,
            openingBalancePaise: r.amountPaise || 0,
            openingDate: '',
            projectIds: targetProjectId ? [targetProjectId] : [],
            active: true,
            deleted: false,
            importMeta: {
              batchId,
              fileName: workbook.fileName,
              sheetName: currentSheet.name,
              rowNumber: r.excelRow,
              importedAt: nowIso,
              importedBy: profile.uid,
            },
            clientCreatedAt: nowIso,
          };
        });
        const res = await commitPartiesImport(profile, batchMeta, newParties);
        setResultMsg(
          `Done! Imported ${res.importedCount} parties, skipped ${res.skippedExistingCount} existing duplicates.`
        );
      }
      setStep(4);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Import &amp; Quick Demo Setup</h1>
        <p className="text-xs text-slate-500">
          Load a complete showcase company in <b>1 click</b>, OR upload any Excel sheet (columns auto-detect automatically).
        </p>
      </div>

      {/* 1-Click Demo Company Seeder Card */}
      {(profile?.role === 'owner' || profile?.role === 'accountant') && (
        <div className="card flex flex-wrap items-center justify-between gap-3 border-orange-300 bg-gradient-to-r from-orange-50 to-amber-50">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-orange-600" />
              1-Click Demo Company: Shree Bharat Infra &amp; Roads Pvt. Ltd.
            </div>
            <p className="text-xs text-slate-600">
              Skips manual Excel mapping &amp; populates <b>all modules instantly</b> (3 projects worth ₹52 Cr, 20 parties, Cashbook, Subcontracts, Fleet, HMP, RA Bills, plus 13 real red flags!).
            </p>
            {demoProgress && <p className="text-xs font-semibold text-orange-700">{demoProgress}</p>}
          </div>
          <button
            type="button"
            disabled={seedingDemo}
            onClick={handleLoadDemoCompany}
            className="btn-primary shrink-0"
          >
            <Sparkles className="h-4 w-4" />
            {seedingDemo ? 'Loading Demo...' : demoAlreadyLoaded ? 'Demo Already Loaded' : 'Load Demo Company Now'}
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-700">{errorMsg}</div>
      )}
      {resultMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          {resultMsg}
        </div>
      )}

      {/* Step 1: Upload */}
      <div className="card space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <FileSpreadsheet className="h-4 w-4 text-orange-600" />
          Step 1: Choose .xlsx / .xls / .csv file
        </div>
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center transition hover:border-orange-400 hover:bg-orange-50/40">
          <Upload className="mb-2 h-6 w-6 text-slate-500" />
          <span className="text-sm font-semibold text-slate-700">
            {workbook ? `Loaded: ${workbook.fileName} (${workbook.sheets.length} sheets)` : 'Click to select Excel file'}
          </span>
          <span className="mt-1 text-xs text-slate-400">Parsed locally in your browser — nothing uploaded to Storage</span>
          <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} className="hidden" />
        </label>
        {workbook && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
            <span className="text-xs font-medium text-emerald-900">
              Skip manual mapping? Import <b>Parties, Cashbook, Fuel, Machines &amp; Procurement</b> sheets all at once!
            </span>
            <button
              type="button"
              disabled={importing}
              onClick={handleAutoImportAllSheets}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {importing ? 'Importing...' : 'Auto-Import ALL Sheets'}
            </button>
          </div>
        )}
      </div>

      {/* Step 2: Sheet & Mapping */}
      {workbook && step >= 2 && (
        <div className="card space-y-3">
          <h2 className="text-sm font-bold text-slate-900">Step 2: Select Sheet &amp; Map Columns</h2>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Import Type</label>
              <select
                value={importKind}
                onChange={(e) => {
                  setImportKind(e.target.value as ImportKind);
                  setColDate(-1);
                  setColParticular(-1);
                  setColParty(-1);
                  setColOutflow(-1);
                  setColInflow(-1);
                  setColMode(-1);
                  setColQty(-1);
                  setColRate(-1);
                  setColOpenMeter(-1);
                  setColCloseMeter(-1);
                  setColDiesel(-1);
                }}
                className="input-field"
              >
                <option value="cashbook">Cashbook Rows</option>
                <option value="parties">Parties / People List</option>
                <option value="attendance">Attendance Grid (Days 1–31)</option>
                <option value="subcontract">Subcontract Measurements</option>
                <option value="fuel">Diesel Purchases</option>
                <option value="machines">Machine / JCB / Fiori Logs</option>
                <option value="procurement">Crusher Weighbridge (Gross/Tare/Net)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Sheet</label>
              <select
                value={sheetIdx}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setSheetIdx(idx);
                  if (workbook.sheets[idx]) autoMapSheet(workbook.sheets[idx], headerRow);
                }}
                className="input-field"
              >
                {workbook.sheets.map((s, idx) => (
                  <option key={s.name} value={idx}>
                    {s.name} ({s.rowCount} rows)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Header Row #</label>
              <input
                type="number"
                min={1}
                value={headerRow}
                onChange={(e) => setHeaderRow(Math.max(1, Number(e.target.value) || 1))}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Project (optional)</label>
              <select value={targetProjectId} onChange={(e) => setTargetProjectId(e.target.value)} className="input-field">
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>

          {importKind === 'cashbook' ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <select value={targetHolderId} onChange={(e) => setTargetHolderId(e.target.value)} className="input-field">
                <option value="">Target Cash Holder *</option>
                {cashHolders.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
              <select value={defaultCostBucket} onChange={(e) => setDefaultCostBucket(e.target.value as CostBucket)} className="input-field">
                <option value="overhead">Default: Overhead</option>
                <option value="material">Default: Material</option>
                <option value="diesel">Default: Diesel</option>
                <option value="machine">Default: Machine</option>
                <option value="labour">Default: Labour</option>
                <option value="subcontract">Default: Subcontract</option>
              </select>
              <select value={colDate} onChange={(e) => setColDate(Number(e.target.value))} className="input-field">
                <option value={-1}>Date column *</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colOutflow} onChange={(e) => setColOutflow(Number(e.target.value))} className="input-field">
                <option value={-1}>Outflow / Exp (₹) col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colInflow} onChange={(e) => setColInflow(Number(e.target.value))} className="input-field">
                <option value={-1}>Inflow / Topup (₹) col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colParticular} onChange={(e) => setColParticular(Number(e.target.value))} className="input-field">
                <option value={-1}>Particular / Note col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colParty} onChange={(e) => setColParty(Number(e.target.value))} className="input-field">
                <option value={-1}>Party / Payee col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colMode} onChange={(e) => setColMode(Number(e.target.value))} className="input-field">
                <option value={-1}>Mode (Cash/UPI) col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
            </div>
          ) : importKind === 'attendance' ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">Month (YYYY-MM)</label>
                <input type="month" value={attMonth} onChange={(e) => setAttMonth(e.target.value)} className="input-field" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">Name Column</label>
                <select value={colParty} onChange={(e) => setColParty(Number(e.target.value))} className="input-field">
                  <option value={-1}>Col 1 (default)</option>
                  {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">Day 1 Column</label>
                <select value={colDayStart} onChange={(e) => setColDayStart(Number(e.target.value))} className="input-field">
                  {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label} (Col {c.idx + 1})</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">Daily Wage Col (opt)</label>
                <select value={colWage} onChange={(e) => setColWage(Number(e.target.value))} className="input-field">
                  <option value={-1}>None</option>
                  {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
                </select>
              </div>
            </div>
          ) : importKind === 'subcontract' ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <select value={targetSubcontractId} onChange={(e) => setTargetSubcontractId(e.target.value)} className="input-field">
                <option value="">Target Work Order *</option>
                {subcontracts.map((s) => <option key={s.id} value={s.id}>{s.description}</option>)}
              </select>
              <select value={colDate} onChange={(e) => setColDate(Number(e.target.value))} className="input-field">
                <option value={-1}>Date column *</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colQty} onChange={(e) => setColQty(Number(e.target.value))} className="input-field">
                <option value={-1}>Measured Qty col *</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colRate} onChange={(e) => setColRate(Number(e.target.value))} className="input-field">
                <option value={-1}>Rate col (opt)</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colParticular} onChange={(e) => setColParticular(Number(e.target.value))} className="input-field">
                <option value={-1}>Remarks col (opt)</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
            </div>
          ) : importKind === 'fuel' ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <select value={colDate} onChange={(e) => setColDate(Number(e.target.value))} className="input-field">
                <option value={-1}>Date column *</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colParty} onChange={(e) => setColParty(Number(e.target.value))} className="input-field">
                <option value={-1}>Pump Name col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colQty} onChange={(e) => setColQty(Number(e.target.value))} className="input-field">
                <option value={-1}>Litres col *</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colRate} onChange={(e) => setColRate(Number(e.target.value))} className="input-field">
                <option value={-1}>Rate (₹/L) col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
            </div>
          ) : importKind === 'machines' ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <select value={colDate} onChange={(e) => setColDate(Number(e.target.value))} className="input-field">
                <option value={-1}>Date column *</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colParty} onChange={(e) => setColParty(Number(e.target.value))} className="input-field">
                <option value={-1}>Vehicle Code col (O963→0963)</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colOpenMeter} onChange={(e) => setColOpenMeter(Number(e.target.value))} className="input-field">
                <option value={-1}>Open Meter col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colCloseMeter} onChange={(e) => setColCloseMeter(Number(e.target.value))} className="input-field">
                <option value={-1}>Close Meter col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colDiesel} onChange={(e) => setColDiesel(Number(e.target.value))} className="input-field">
                <option value={-1}>Diesel (L) col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
            </div>
          ) : importKind === 'procurement' ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
              <select value={colDate} onChange={(e) => setColDate(Number(e.target.value))} className="input-field">
                <option value={-1}>Date column *</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colParty} onChange={(e) => setColParty(Number(e.target.value))} className="input-field">
                <option value={-1}>Supplier col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colOpenMeter} onChange={(e) => setColOpenMeter(Number(e.target.value))} className="input-field">
                <option value={-1}>Gross kg col *</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colCloseMeter} onChange={(e) => setColCloseMeter(Number(e.target.value))} className="input-field">
                <option value={-1}>Tare kg col *</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colQty} onChange={(e) => setColQty(Number(e.target.value))} className="input-field">
                <option value={-1}>Excel Net kg (check)</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colRate} onChange={(e) => setColRate(Number(e.target.value))} className="input-field">
                <option value={-1}>Rate ₹/MT col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <select value={colParty} onChange={(e) => setColParty(Number(e.target.value))} className="input-field">
                <option value={-1}>Party Name column *</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colPartyType} onChange={(e) => setColPartyType(Number(e.target.value))} className="input-field">
                <option value={-1}>Type column</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colPhone} onChange={(e) => setColPhone(Number(e.target.value))} className="input-field">
                <option value={-1}>Phone column</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
              <select value={colOpening} onChange={(e) => setColOpening(Number(e.target.value))} className="input-field">
                <option value={-1}>Opening Balance (₹) col</option>
                {headerCells.map((c) => <option key={c.idx} value={c.idx}>{c.label}</option>)}
              </select>
            </div>
          )}

          <div className="flex justify-end">
            <button type="button" onClick={() => setStep(3)} className="btn-primary">
              Preview &amp; Check Errors
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Preview, Errors & Reconciliation */}
      {workbook && step >= 3 && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="card p-3">
              <div className="text-[11px] text-slate-500">Importable Rows</div>
              <div className="text-lg font-bold text-emerald-700">
                {preview.rows.filter((r) => !r.skipReason).length}
              </div>
            </div>
            <div className="card p-3">
              <div className="text-[11px] text-slate-500">Skipped (Subtotals / Bad)</div>
              <div className="text-lg font-bold text-slate-700">{preview.skippedCount}</div>
            </div>
            <div className="card p-3">
              <div className="text-[11px] text-slate-500">Flagged Dates / Issues</div>
              <div className={`text-lg font-bold ${preview.flaggedCount > 0 ? 'text-amber-600' : 'text-emerald-700'}`}>
                {preview.flaggedCount}
              </div>
            </div>
            <div className="card p-3">
              <div className="text-[11px] text-slate-500">Reconciliation Diff</div>
              <div className={`text-lg font-bold ${reconciliation.matched ? 'text-emerald-700' : 'text-rose-600'}`}>
                {formatINR(reconciliation.diffPaise)}
              </div>
            </div>
          </div>

          <div className="card overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div className="text-xs font-semibold text-slate-700">
                Preview (first 50 rows) — Source Total: <b>{formatINR(reconciliation.sourceTotalPaise)}</b> | Importable: <b>{formatINR(reconciliation.importedTotalPaise)}</b>
              </div>
              <button
                type="button"
                disabled={importing || preview.rows.filter((r) => !r.skipReason).length === 0}
                onClick={handleConfirmImport}
                className="btn-primary text-xs"
              >
                {importing ? 'Importing...' : `Confirm Import (${preview.rows.filter((r) => !r.skipReason).length} rows)`}
              </button>
            </div>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Party / Alias</th>
                    <th className="px-3 py-2">Particular</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2">Status / Flag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.rows.slice(0, 50).map((r, idx) => (
                    <tr
                      key={`${r.excelRow}_${idx}`}
                      className={
                        r.skipReason ? 'bg-slate-50 text-slate-400' : r.flagReason ? 'bg-amber-50' : ''
                      }
                    >
                      <td className="px-3 py-2 font-mono">{r.excelRow}</td>
                      <td className="whitespace-nowrap px-3 py-2">{r.dateISO ? formatDDMMYYYY(r.dateISO) : '—'}</td>
                      <td className="px-3 py-2">{r.partyText || '—'}</td>
                      <td className="px-3 py-2">{r.particular || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">
                        {r.amountPaise
                          ? importKind === 'machines'
                            ? `${r.amountPaise / 1000} L`
                            : `${r.isInflow ? '+' : ''}${formatINR(r.amountPaise)}`
                          : ''}
                      </td>
                      <td className="px-3 py-2">
                        {r.skipReason ? (
                          <span className="text-[11px] font-medium text-slate-500">Skip: {r.skipReason}</span>
                        ) : r.flagReason ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800">
                            <AlertTriangle className="h-3 w-3" />
                            {r.flagReason}
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-emerald-700">Ready</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Import History */}
      {history.length > 0 && (
        <div className="card overflow-hidden p-0">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-800">
            Import Reconciliation History
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {history.map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div>
                  <div className="font-semibold text-slate-900">
                    {b.fileName} — <span className="text-slate-500">{b.sheetName}</span> ({b.importType})
                  </div>
                  <div className="text-slate-500">
                    Imported: {b.importedRows} · Skipped: {b.skippedRows} · Flagged: {b.errorRows}
                  </div>
                </div>
                <span className={`rounded-full px-2 py-0.5 font-semibold ${b.status === 'completed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                  {b.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
