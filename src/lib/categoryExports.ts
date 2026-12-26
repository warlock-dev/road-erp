/**
 * One-click PDF & Excel exports for EVERY category in Road ERP.
 * 100% browser-side (jsPDF + autoTable + xlsx) — ₹0 server cost.
 * Uses `formatINRPdf` ("Rs. ") so built-in PDF fonts always render cleanly.
 */
import { exportToExcel, exportToPDF } from './excel';
import { formatDDMMYYYY, todayISO } from './dates';
import { formatINRPdf, fromPaise } from './money';
import { formatLitres, formatMinutesHHMM, fromMl, fromReadingTenths } from './fleetUtils';
import { fromQtyScaled } from './subcontractUtils';
import { mmToMetres } from './plantUtils';
import {
  isCashInflow,
  type Asset,
  type AttendanceRecord,
  type BoqItem,
  type CashEntry,
  type CashHolder,
  type DispatchTrip,
  type DprEntry,
  type ExtraClaim,
  type FuelPurchase,
  type HmpLog,
  type MachineLog,
  type Material,
  type Party,
  type PartyLedgerEntry,
  type Procurement,
  type Project,
  type RaBill,
  type RentDue,
  type SiteTransfer,
  type StockMovement,
  type Subcontract,
  type SubcontractEntry,
} from './schema';

export interface ExportFilter {
  companyName: string;
  projectLabel: string;
  projectId: string;
  fromDate: string;
  toDate: string;
}

const matchesDate = (d: string, f: ExportFilter) =>
  (!f.fromDate || d >= f.fromDate) && (!f.toDate || d <= f.toDate);
const matchesProj = (pid: string | undefined, f: ExportFilter) =>
  !f.projectId || pid === f.projectId;
const rangeLabel = (f: ExportFilter) =>
  `${f.projectLabel} | ${f.fromDate ? formatDDMMYYYY(f.fromDate) : 'Start'} to ${f.toDate ? formatDDMMYYYY(f.toDate) : 'Today'}`;
const fileStamp = (f: ExportFilter) =>
  `${f.projectLabel.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 20)}-${f.toDate || todayISO()}`;

export function exportCashbookReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  cashEntries: CashEntry[],
  cashHolders: CashHolder[],
  parties: Party[]
) {
  const rows = cashEntries
    .filter((e) => !e.deleted && matchesProj(e.projectId, f) && matchesDate(e.date, f))
    .sort((a, b) => a.date.localeCompare(b.date));
  const totalIn = rows.filter((r) => isCashInflow(r.entryType)).reduce((s, r) => s + r.amountPaise, 0);
  const totalOut = rows.filter((r) => !isCashInflow(r.entryType)).reduce((s, r) => s + r.amountPaise, 0);

  if (format === 'excel') {
    exportToExcel(`cashbook-${fileStamp(f)}.xlsx`, [
      {
        name: 'Cashbook',
        rows: rows.map((e) => ({
          Date: formatDDMMYYYY(e.date),
          Holder: cashHolders.find((h) => h.id === e.holderId)?.name || '',
          Type: e.entryType,
          Head: e.costBucket,
          Party: parties.find((p) => p.id === e.partyId)?.name || '',
          Mode: e.mode.toUpperCase(),
          Particular: e.particular,
          In_INR: isCashInflow(e.entryType) ? fromPaise(e.amountPaise) : 0,
          Out_INR: !isCashInflow(e.entryType) ? fromPaise(e.amountPaise) : 0,
        })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Cashbook Report`,
    subtitle: `${rangeLabel(f)} | In: ${formatINRPdf(totalIn)} | Out: ${formatINRPdf(totalOut)}`,
    columns: ['Date', 'Holder', 'Type', 'Head', 'Particular', 'Mode', 'In', 'Out'],
    rows: rows.map((e) => [
      formatDDMMYYYY(e.date),
      cashHolders.find((h) => h.id === e.holderId)?.name || '-',
      e.entryType,
      e.costBucket,
      e.particular.slice(0, 42),
      e.mode.toUpperCase(),
      isCashInflow(e.entryType) ? formatINRPdf(e.amountPaise) : '',
      !isCashInflow(e.entryType) ? formatINRPdf(e.amountPaise) : '',
    ]),
    footerRow: ['Total', '', '', '', `${rows.length} entries`, '', formatINRPdf(totalIn), formatINRPdf(totalOut)],
    filename: `cashbook-${fileStamp(f)}.pdf`,
    orientation: 'landscape',
  });
}

export function exportPartywiseReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  parties: Party[],
  getPartyBalancePaise: (id: string) => number
) {
  const rows = [...parties]
    .filter((p) => !p.deleted)
    .sort((a, b) => Math.abs(getPartyBalancePaise(b.id)) - Math.abs(getPartyBalancePaise(a.id)));
  const totalPayable = rows.reduce((s, p) => s + Math.max(0, getPartyBalancePaise(p.id)), 0);
  const totalAdv = rows.reduce((s, p) => s + Math.max(0, -getPartyBalancePaise(p.id)), 0);

  if (format === 'excel') {
    exportToExcel(`partywise-balances-${fileStamp(f)}.xlsx`, [
      {
        name: 'Party Balances',
        rows: rows.map((p) => {
          const b = getPartyBalancePaise(p.id);
          return {
            Party: p.name,
            Type: p.type,
            Phone: p.phone || '',
            Opening_INR: fromPaise(p.openingBalancePaise),
            Balance_INR: fromPaise(b),
            Status: b > 0 ? 'We Owe' : b < 0 ? 'Paid Ahead' : 'Settled',
          };
        }),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Party-Wise Balances`,
    subtitle: `${f.projectLabel} | We Owe: ${formatINRPdf(totalPayable)} | Paid Ahead: ${formatINRPdf(totalAdv)}`,
    columns: ['Party', 'Type', 'Phone', 'Opening', 'Current Balance', 'Status'],
    rows: rows.map((p) => {
      const b = getPartyBalancePaise(p.id);
      return [
        p.name,
        p.type,
        p.phone || '-',
        formatINRPdf(p.openingBalancePaise),
        formatINRPdf(b),
        b > 0 ? 'We Owe' : b < 0 ? 'Paid Ahead' : 'Settled',
      ];
    }),
    footerRow: ['Total', `${rows.length} parties`, '', '', formatINRPdf(totalPayable - totalAdv), 'Net'],
    filename: `partywise-balances-${fileStamp(f)}.pdf`,
  });
}

export function exportDieselReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  fuelPurchases: FuelPurchase[],
  machineLogs: MachineLog[]
) {
  const fuels = fuelPurchases
    .filter((x) => !x.deleted && matchesProj(x.projectId, f) && matchesDate(x.date, f))
    .sort((a, b) => a.date.localeCompare(b.date));
  const issuedMl = machineLogs
    .filter((x) => !x.deleted && matchesProj(x.projectId, f) && matchesDate(x.date, f))
    .reduce((s, x) => s + (x.dieselMl || 0), 0);
  const boughtMl = fuels.reduce((s, x) => s + x.qtyMl, 0);
  const totalAmt = fuels.reduce((s, x) => s + x.amountPaise, 0);

  if (format === 'excel') {
    exportToExcel(`diesel-report-${fileStamp(f)}.xlsx`, [
      {
        name: 'Diesel Purchases',
        rows: fuels.map((x) => ({
          Date: formatDDMMYYYY(x.date),
          Pump: x.pumpName || '',
          SlipNo: x.slipNo || '',
          Litres: fromMl(x.qtyMl),
          Rate_INR: fromPaise(x.ratePaisePerL),
          Amount_INR: fromPaise(x.amountPaise),
          PaymentType: x.paymentType,
        })),
      },
      {
        name: 'Diesel Issues',
        rows: machineLogs
          .filter((x) => !x.deleted && x.dieselMl > 0 && matchesProj(x.projectId, f) && matchesDate(x.date, f))
          .map((m) => ({
            Date: formatDDMMYYYY(m.date),
            Machine: `${m.assetName || ''} (${m.assetCode || ''})`,
            Running_HHMM: formatMinutesHHMM(m.runningMinutes),
            Diesel_L: fromMl(m.dieselMl),
          })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Diesel Purchase & Stock Report`,
    subtitle: `${rangeLabel(f)} | Bought: ${formatLitres(boughtMl)} | Issued: ${formatLitres(issuedMl)} | Stock: ${formatLitres(boughtMl - issuedMl)}`,
    columns: ['Date', 'Fuel Pump', 'Slip No', 'Litres', 'Rate/L', 'Payment', 'Amount'],
    rows: fuels.map((x) => [
      formatDDMMYYYY(x.date),
      x.pumpName || '-',
      x.slipNo || '-',
      fromMl(x.qtyMl).toFixed(1),
      formatINRPdf(x.ratePaisePerL),
      x.paymentType.toUpperCase(),
      formatINRPdf(x.amountPaise),
    ]),
    footerRow: ['Total', `${fuels.length} slips`, '', fromMl(boughtMl).toFixed(1), '', '', formatINRPdf(totalAmt)],
    filename: `diesel-report-${fileStamp(f)}.pdf`,
  });
}

export function exportMachinesReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  machineLogs: MachineLog[]
) {
  const logs = machineLogs
    .filter((x) => !x.deleted && matchesProj(x.projectId, f) && matchesDate(x.date, f))
    .sort((a, b) => a.date.localeCompare(b.date));
  const totalMin = logs.reduce((s, x) => s + x.runningMinutes, 0);
  const totalMl = logs.reduce((s, x) => s + x.dieselMl, 0);
  const totalHire = logs.reduce((s, x) => s + (x.hireAmountPaise || 0), 0);

  if (format === 'excel') {
    exportToExcel(`machines-fleet-${fileStamp(f)}.xlsx`, [
      {
        name: 'Machine Logs',
        rows: logs.map((l) => ({
          Date: formatDDMMYYYY(l.date),
          Machine: `${l.assetName || ''} (${l.assetCode || ''})`,
          Status: l.status,
          OpenMtr: fromReadingTenths(l.openReadingTenths),
          CloseMtr: fromReadingTenths(l.closeReadingTenths),
          Running_HHMM: formatMinutesHHMM(l.runningMinutes),
          Diesel_L: fromMl(l.dieselMl),
          FioriTrips: l.fioriTrips ?? '',
          FioriBags: l.fioriCementBags ?? '',
          Hire_INR: l.hireAmountPaise ? fromPaise(l.hireAmountPaise) : 0,
        })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Machine / JCB / Fiori Logs`,
    subtitle: `${rangeLabel(f)} | Total: ${formatMinutesHHMM(totalMin)} hr | Diesel: ${formatLitres(totalMl)}`,
    columns: ['Date', 'Machine', 'Status', 'Open->Close', 'HH:MM', 'Diesel L', 'Fiori Bags', 'Hire'],
    rows: logs.map((l) => [
      formatDDMMYYYY(l.date),
      `${l.assetName || ''} (${l.assetCode || ''})`,
      l.status,
      l.openReadingTenths !== undefined && l.closeReadingTenths !== undefined
        ? `${fromReadingTenths(l.openReadingTenths)}->${fromReadingTenths(l.closeReadingTenths)}`
        : '-',
      formatMinutesHHMM(l.runningMinutes),
      fromMl(l.dieselMl).toFixed(1),
      l.fioriCementBags ? `${l.fioriTrips || 0}tr/${l.fioriCementBags}b` : '-',
      l.hireAmountPaise ? formatINRPdf(l.hireAmountPaise) : '-',
    ]),
    footerRow: ['Total', `${logs.length} logs`, '', '', formatMinutesHHMM(totalMin), fromMl(totalMl).toFixed(1), '', formatINRPdf(totalHire)],
    filename: `machines-fleet-${fileStamp(f)}.pdf`,
    orientation: 'landscape',
  });
}

export function exportCementReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  procurements: Procurement[],
  subcontractEntries: SubcontractEntry[],
  machineLogs: MachineLog[],
  parties: Party[]
) {
  const isCement = (name?: string) => (name || '').toLowerCase().includes('cement');
  const buys = procurements.filter(
    (p) => !p.deleted && isCement(p.materialName) && matchesProj(p.projectId, f) && matchesDate(p.date, f)
  );
  const issues = subcontractEntries.filter(
    (e) =>
      !e.deleted &&
      e.entryType !== 'measurement' &&
      isCement(e.materialName) &&
      matchesProj(e.projectId, f) &&
      matchesDate(e.date, f)
  );
  const fioriBags = machineLogs
    .filter((m) => !m.deleted && (m.fioriCementBags || 0) > 0 && matchesProj(m.projectId, f) && matchesDate(m.date, f))
    .reduce((s, m) => s + (m.fioriCementBags || 0), 0);

  const boughtBags = buys.reduce((s, b) => s + fromQtyScaled(b.qtyScaled), 0);
  const issuedBags = issues.filter((i) => i.entryType === 'material_issue').reduce((s, i) => s + fromQtyScaled(i.materialQtyScaled || 0), 0);
  const retBags = issues.filter((i) => i.entryType === 'material_return').reduce((s, i) => s + fromQtyScaled(i.materialQtyScaled || 0), 0);
  const buyAmt = buys.reduce((s, b) => s + b.amountPaise, 0);

  const combinedRows = [
    ...buys.map((b) => ({
      date: b.date,
      type: 'PURCHASE',
      party: b.partyName || parties.find((p) => p.id === b.partyId)?.name || '-',
      ref: b.challanOrRstNo || '-',
      bagsIn: fromQtyScaled(b.qtyScaled),
      bagsOut: 0,
      amountPaise: b.amountPaise,
    })),
    ...issues.map((i) => ({
      date: i.date,
      type: i.entryType === 'material_issue' ? 'ISSUED' : 'RETURN',
      party: parties.find((p) => p.id === i.partyId)?.name || '-',
      ref: i.remarks || '-',
      bagsIn: i.entryType === 'material_return' ? fromQtyScaled(i.materialQtyScaled || 0) : 0,
      bagsOut: i.entryType === 'material_issue' ? fromQtyScaled(i.materialQtyScaled || 0) : 0,
      amountPaise: 0,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  if (format === 'excel') {
    exportToExcel(`cement-report-${fileStamp(f)}.xlsx`, [
      {
        name: 'Cement Ledger',
        rows: combinedRows.map((r) => ({
          Date: formatDDMMYYYY(r.date),
          Type: r.type,
          Party: r.party,
          Ref: r.ref,
          Bags_In: r.bagsIn,
          Bags_Out: r.bagsOut,
          Amount_INR: fromPaise(r.amountPaise),
        })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Cement Ledger & Fiori Check`,
    subtitle: `${rangeLabel(f)} | Bought: ${boughtBags}b | Net Out: ${issuedBags - retBags}b | Fiori Logs: ${fioriBags}b`,
    columns: ['Date', 'Type', 'Party / Subcontractor', 'Challan / Note', 'In (Bags)', 'Out (Bags)', 'Amount'],
    rows: combinedRows.map((r) => [
      formatDDMMYYYY(r.date),
      r.type,
      r.party,
      r.ref.slice(0, 30),
      r.bagsIn || '',
      r.bagsOut || '',
      r.amountPaise ? formatINRPdf(r.amountPaise) : '-',
    ]),
    footerRow: ['Total', '', '', '', boughtBags + retBags, issuedBags, formatINRPdf(buyAmt)],
    filename: `cement-report-${fileStamp(f)}.pdf`,
  });
}

export function exportProcurementReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  procurements: Procurement[]
) {
  const rows = procurements
    .filter((p) => !p.deleted && matchesProj(p.projectId, f) && matchesDate(p.date, f))
    .sort((a, b) => a.date.localeCompare(b.date));
  const totalAmt = rows.reduce((s, r) => s + r.amountPaise, 0);

  if (format === 'excel') {
    exportToExcel(`procurement-${fileStamp(f)}.xlsx`, [
      {
        name: 'Procurement',
        rows: rows.map((p) => ({
          Date: formatDDMMYYYY(p.date),
          Supplier: p.partyName || '',
          Material: p.materialName || '',
          Challan: p.challanOrRstNo || '',
          Vehicle: p.vehicleCode || '',
          Gross_kg: p.grossKg ?? '',
          Tare_kg: p.tareKg ?? '',
          Net_kg: p.netKg ?? '',
          Qty: fromQtyScaled(p.qtyScaled),
          Unit: p.unit,
          Rate_INR: fromPaise(p.ratePaise),
          Amount_INR: fromPaise(p.amountPaise),
        })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Crusher / Weighbridge & Material Procurement`,
    subtitle: rangeLabel(f),
    columns: ['Date', 'Supplier', 'Material', 'Challan', 'Veh', 'Net kg', 'Qty', 'Amount'],
    rows: rows.map((p) => [
      formatDDMMYYYY(p.date),
      p.partyName || '-',
      p.materialName || '-',
      p.challanOrRstNo || '-',
      p.vehicleCode || '-',
      p.netKg ?? '-',
      `${fromQtyScaled(p.qtyScaled)} ${p.unit}`,
      formatINRPdf(p.amountPaise),
    ]),
    footerRow: ['Total', `${rows.length} slips`, '', '', '', '', '', formatINRPdf(totalAmt)],
    filename: `procurement-${fileStamp(f)}.pdf`,
    orientation: 'landscape',
  });
}

export function exportHmpReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  hmpLogs: HmpLog[]
) {
  const rows = hmpLogs
    .filter((h) => !h.deleted && matchesProj(h.projectId, f) && matchesDate(h.date, f))
    .sort((a, b) => a.date.localeCompare(b.date));
  const usedDr = rows.reduce((s, r) => s + r.bitumenUsedDrums, 0);
  const mixKg = rows.reduce((s, r) => s + r.mixProducedKg, 0);

  if (format === 'excel') {
    exportToExcel(`bitumen-hmp-${fileStamp(f)}.xlsx`, [
      {
        name: 'HMP Logs',
        rows: rows.map((h) => ({
          Date: formatDDMMYYYY(h.date),
          Mix: h.mixType,
          OpenDrums: h.bitumenOpenDrums,
          RecDrums: h.bitumenRecDrums,
          UsedDrums: h.bitumenUsedDrums,
          CloseDrums: h.bitumenCloseDrums,
          Physical: h.physicalDrumCount ?? '',
          Mix_kg: h.mixProducedKg,
          Batches: h.batches,
          PlantDiesel_L: fromMl(h.plantDieselMl),
          BurnerDiesel_L: fromMl(h.burnerDieselMl),
        })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Bitumen & Hot Mix Plant (HMP) Log`,
    subtitle: `${rangeLabel(f)} | Used: ${usedDr} drums | Mix: ${(mixKg / 1000).toFixed(2)} MT`,
    columns: ['Date', 'Mix', 'Open', 'Rec', 'Used', 'Close', 'Phys', 'Mix kg', 'Batches'],
    rows: rows.map((h) => [
      formatDDMMYYYY(h.date),
      h.mixType,
      h.bitumenOpenDrums,
      h.bitumenRecDrums,
      h.bitumenUsedDrums,
      h.bitumenCloseDrums,
      h.physicalDrumCount ?? '-',
      h.mixProducedKg,
      h.batches,
    ]),
    footerRow: ['Total', '', '', '', usedDr, '', '', mixKg, ''],
    filename: `bitumen-hmp-${fileStamp(f)}.pdf`,
  });
}

export function exportDispatchReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  dispatchTrips: DispatchTrip[]
) {
  const rows = dispatchTrips
    .filter((d) => !d.deleted && matchesProj(d.projectId, f) && matchesDate(d.date, f))
    .sort((a, b) => a.date.localeCompare(b.date));
  const totalM = mmToMetres(rows.reduce((s, r) => s + (r.lengthMm || 0), 0));

  if (format === 'excel') {
    exportToExcel(`dispatch-trips-${fileStamp(f)}.xlsx`, [
      {
        name: 'Dispatch Trips',
        rows: rows.map((d) => ({
          Date: formatDDMMYYYY(d.date),
          Vehicle: d.vehicleCode,
          Driver: d.driverName || '',
          Mix: d.mixType,
          Out: d.plantOutTime,
          In: d.siteInTime || '',
          Length_m: mmToMetres(d.lengthMm),
          Weight_kg: d.weightKg ?? '',
        })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Hot Mix Dispatch Trips`,
    subtitle: `${rangeLabel(f)} | Total Laid: ${totalM.toFixed(1)} m`,
    columns: ['Date', 'Vehicle', 'Driver', 'Mix', 'Out', 'In', 'Length (m)', 'Wt (kg)'],
    rows: rows.map((d) => [
      formatDDMMYYYY(d.date),
      d.vehicleCode,
      d.driverName || '-',
      d.mixType,
      d.plantOutTime,
      d.siteInTime || '-',
      mmToMetres(d.lengthMm).toFixed(1),
      d.weightKg ?? '-',
    ]),
    footerRow: ['Total', `${rows.length} trips`, '', '', '', '', totalM.toFixed(1), ''],
    filename: `dispatch-trips-${fileStamp(f)}.pdf`,
  });
}

export function exportSubcontractsReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  subcontracts: Subcontract[],
  subcontractEntries: SubcontractEntry[],
  partyLedger: PartyLedgerEntry[],
  parties: Party[]
) {
  const scs = subcontracts.filter((s) => !s.deleted && matchesProj(s.projectId, f));
  const computed = scs.map((sc) => {
    const meas = subcontractEntries.filter((e) => !e.deleted && e.subcontractId === sc.id && e.entryType === 'measurement' && matchesDate(e.date, f));
    const qty = fromQtyScaled(meas.reduce((s, e) => s + (e.qtyScaled || 0), 0));
    const earned = meas.reduce((s, e) => s + (e.amountPaise || 0), 0);
    const paid = partyLedger
      .filter((l) => !l.deleted && l.partyId === sc.partyId && l.direction === 'paid_or_adv' && l.sourceType !== 'subcontract' && l.sourceType !== 'opening' && l.projectId === sc.projectId && (!l.subcontractId || l.subcontractId === sc.id) && matchesDate(l.date, f))
      .reduce((s, l) => s + l.amountPaise, 0);
    const bal = (sc.openingBalancePaise || 0) + earned - paid;
    return { sc, pName: parties.find((p) => p.id === sc.partyId)?.name || 'Subcontractor', qty, earned, paid, bal };
  });

  if (format === 'excel') {
    exportToExcel(`subcontracts-${fileStamp(f)}.xlsx`, [
      {
        name: 'Subcontracts',
        rows: computed.map((r) => ({
          Subcontractor: r.pName,
          Work: r.sc.workType,
          Description: r.sc.description,
          Rate_INR: fromPaise(r.sc.currentRatePaise),
          Unit: r.sc.unit,
          Qty_Done: r.qty,
          Earned_INR: fromPaise(r.earned),
          Paid_INR: fromPaise(r.paid),
          Balance_INR: fromPaise(r.bal),
          Status: r.bal < 0 ? 'PAID AHEAD' : 'Payable',
        })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Subcontractor Summary`,
    subtitle: rangeLabel(f),
    columns: ['Subcontractor', 'Work', 'Description', 'Rate', 'Qty', 'Earned', 'Paid', 'Balance'],
    rows: computed.map((r) => [
      r.pName,
      r.sc.workType,
      r.sc.description.slice(0, 28),
      `${formatINRPdf(r.sc.currentRatePaise)}/${r.sc.unit}`,
      r.qty,
      formatINRPdf(r.earned),
      formatINRPdf(r.paid),
      `${formatINRPdf(r.bal)}${r.bal < 0 ? ' (ADV)' : ''}`,
    ]),
    footerRow: [
      'Total',
      '',
      '',
      '',
      '',
      formatINRPdf(computed.reduce((s, r) => s + r.earned, 0)),
      formatINRPdf(computed.reduce((s, r) => s + r.paid, 0)),
      formatINRPdf(computed.reduce((s, r) => s + r.bal, 0)),
    ],
    filename: `subcontracts-${fileStamp(f)}.pdf`,
    orientation: 'landscape',
  });
}

export function exportAttendanceReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  attendance: AttendanceRecord[]
) {
  const rows = attendance
    .filter((a) => !a.deleted && matchesProj(a.projectId, f) && matchesDate(a.date, f))
    .sort((a, b) => a.date.localeCompare(b.date));
  const totalWage = rows.reduce((s, r) => s + r.wageEarnedPaise, 0);
  const totalKho = rows.reduce((s, r) => s + r.khorakiPaise, 0);

  if (format === 'excel') {
    exportToExcel(`attendance-khoraki-${fileStamp(f)}.xlsx`, [
      {
        name: 'Attendance',
        rows: rows.map((a) => ({
          Date: formatDDMMYYYY(a.date),
          Person: a.personName,
          Status: a.status,
          Days: a.dayUnits / 2,
          Wage_INR: fromPaise(a.wageEarnedPaise),
          Khoraki_INR: fromPaise(a.khorakiPaise),
          Total_INR: fromPaise(a.wageEarnedPaise + a.khorakiPaise),
        })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Own-Staff Attendance & Daily Khoraki`,
    subtitle: `${rangeLabel(f)} | Wage: ${formatINRPdf(totalWage)} | Khoraki: ${formatINRPdf(totalKho)}`,
    columns: ['Date', 'Person', 'Status', 'Days', 'Wage', 'Khoraki', 'Total'],
    rows: rows.map((a) => [
      formatDDMMYYYY(a.date),
      a.personName,
      a.status,
      a.dayUnits / 2,
      formatINRPdf(a.wageEarnedPaise),
      formatINRPdf(a.khorakiPaise),
      formatINRPdf(a.wageEarnedPaise + a.khorakiPaise),
    ]),
    footerRow: ['Total', `${rows.length} rows`, '', '', formatINRPdf(totalWage), formatINRPdf(totalKho), formatINRPdf(totalWage + totalKho)],
    filename: `attendance-khoraki-${fileStamp(f)}.pdf`,
  });
}

export function exportBillingReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  raBills: RaBill[],
  projects: Project[]
) {
  const rows = raBills.filter((b) => !b.deleted && matchesProj(b.projectId, f) && matchesDate(b.billDate, f));
  const net = rows.reduce((s, r) => s + r.netPaise, 0);
  const rec = rows.reduce((s, r) => s + r.receivedPaise, 0);

  if (format === 'excel') {
    exportToExcel(`ra-billing-${fileStamp(f)}.xlsx`, [
      {
        name: 'RA Bills',
        rows: rows.map((b) => ({
          Project: projects.find((p) => p.id === b.projectId)?.name || '',
          BillNo: b.billNo,
          Date: formatDDMMYYYY(b.billDate),
          Gross_INR: fromPaise(b.grossPaise),
          Retention_INR: fromPaise(b.retentionPaise),
          TDS_INR: fromPaise(b.tdsPaise),
          GST_TDS_INR: fromPaise(b.gstTdsPaise),
          Cess_INR: fromPaise(b.cessPaise),
          Net_INR: fromPaise(b.netPaise),
          Received_INR: fromPaise(b.receivedPaise),
          Pending_INR: fromPaise(Math.max(0, b.netPaise - b.receivedPaise)),
          RetentionRelease: b.retentionReleaseDate ? formatDDMMYYYY(b.retentionReleaseDate) : '',
        })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — RA Billing & Retention Report`,
    subtitle: `${rangeLabel(f)} | Net: ${formatINRPdf(net)} | Received: ${formatINRPdf(rec)} | Pending: ${formatINRPdf(net - rec)}`,
    columns: ['Bill', 'Date', 'Gross', 'Retention', 'TDS+GST+Cess', 'Net', 'Received', 'Pending'],
    rows: rows.map((b) => [
      b.billNo,
      formatDDMMYYYY(b.billDate),
      formatINRPdf(b.grossPaise),
      formatINRPdf(b.retentionPaise),
      formatINRPdf(b.tdsPaise + b.gstTdsPaise + b.cessPaise),
      formatINRPdf(b.netPaise),
      formatINRPdf(b.receivedPaise),
      formatINRPdf(Math.max(0, b.netPaise - b.receivedPaise)),
    ]),
    footerRow: ['Total', '', '', '', '', formatINRPdf(net), formatINRPdf(rec), formatINRPdf(net - rec)],
    filename: `ra-billing-${fileStamp(f)}.pdf`,
    orientation: 'landscape',
  });
}

export function exportStockTransfersReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  siteTransfers: SiteTransfer[],
  stockMovements: StockMovement[],
  materials: Material[]
) {
  const trs = siteTransfers.filter(
    (t) =>
      !t.deleted &&
      matchesDate(t.dateSent, f) &&
      (!f.projectId || t.fromProjectId === f.projectId || t.toProjectId === f.projectId)
  );
  if (format === 'excel') {
    exportToExcel(`stock-transfers-${fileStamp(f)}.xlsx`, [
      {
        name: 'Transfers',
        rows: trs.map((t) => ({
          SentDate: formatDDMMYYYY(t.dateSent),
          Item: t.itemName,
          Qty: fromQtyScaled(t.qtyScaled),
          Unit: t.unit,
          From: t.fromSiteName || t.fromProjectId,
          To: t.toSiteName || t.toProjectId,
          Status: t.status,
        })),
      },
      {
        name: 'Stock Movements',
        rows: stockMovements
          .filter((s) => !s.deleted && matchesProj(s.projectId, f) && matchesDate(s.date, f))
          .map((s) => ({
            Date: formatDDMMYYYY(s.date),
            Material: materials.find((m) => m.id === s.materialId)?.name || s.materialId,
            Direction: s.direction,
            Qty: fromQtyScaled(s.qtyScaled),
            Unit: s.unit,
            RefType: s.refType,
          })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Inter-Site Transfers & Stock`,
    subtitle: rangeLabel(f),
    columns: ['Date Sent', 'Item', 'Qty', 'From', 'To', 'Status'],
    rows: trs.map((t) => [
      formatDDMMYYYY(t.dateSent),
      t.itemName,
      `${fromQtyScaled(t.qtyScaled)} ${t.unit}`,
      t.fromSiteName || t.fromProjectId,
      t.toSiteName || t.toProjectId,
      t.status.toUpperCase(),
    ]),
    filename: `stock-transfers-${fileStamp(f)}.pdf`,
  });
}

export function exportDprClaimsReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  dprEntries: DprEntry[],
  boqItems: BoqItem[],
  extraClaims: ExtraClaim[]
) {
  const dprs = dprEntries.filter((d) => !d.deleted && matchesProj(d.projectId, f) && matchesDate(d.date, f));
  const claims = extraClaims.filter((c) => !c.deleted && matchesProj(c.projectId, f) && matchesDate(c.date, f));

  if (format === 'excel') {
    exportToExcel(`dpr-boq-claims-${fileStamp(f)}.xlsx`, [
      {
        name: 'DPR',
        rows: dprs.map((d) => ({ Date: formatDDMMYYYY(d.date), Layer: d.layerOrWork, Length_m: mmToMetres(d.lengthMm), Staff: d.ownStaffCount, Hindrance: d.hindrance || '' })),
      },
      {
        name: 'BOQ',
        rows: boqItems.filter((b) => !b.deleted && matchesProj(b.projectId, f)).map((b) => ({ Code: b.code, Description: b.description, Type: b.itemType, Unit: b.unit, BOQ_Qty: fromQtyScaled(b.boqQtyScaled), Rate_INR: fromPaise(b.boqRatePaise), Executed: fromQtyScaled(b.executedQtyScaled || 0) })),
      },
      {
        name: 'Extra Claims',
        rows: claims.map((c) => ({ Date: formatDDMMYYYY(c.date), Description: c.description, AskedBy: c.askedBy, Est_INR: c.estAmountPaise ? fromPaise(c.estAmountPaise) : 0, Status: c.status })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — DPR & Extra / Non-BOQ Claims`,
    subtitle: rangeLabel(f),
    columns: ['Type', 'Date', 'Work / Claim', 'Length / Asked By', 'Amount / Staff', 'Status / Note'],
    rows: [
      ...dprs.map((d) => ['DPR', formatDDMMYYYY(d.date), d.layerOrWork, `${mmToMetres(d.lengthMm)} m`, `${d.ownStaffCount} staff`, d.hindrance || '-']),
      ...claims.map((c) => ['CLAIM', formatDDMMYYYY(c.date), c.description, c.askedBy, c.estAmountPaise ? formatINRPdf(c.estAmountPaise) : '-', c.status.toUpperCase()]),
    ],
    filename: `dpr-claims-${fileStamp(f)}.pdf`,
    orientation: 'landscape',
  });
}

export function exportRentReport(
  format: 'pdf' | 'excel',
  f: ExportFilter,
  rentDues: RentDue[],
  parties: Party[]
) {
  const rows = rentDues.filter((r) => !r.deleted && matchesProj(r.projectId, f) && matchesDate(r.dueDate, f));
  const dueSum = rows.reduce((s, r) => s + r.duePaise, 0);
  const paidSum = rows.reduce((s, r) => s + r.paidPaise, 0);

  if (format === 'excel') {
    exportToExcel(`rent-overheads-${fileStamp(f)}.xlsx`, [
      {
        name: 'Rent Dues',
        rows: rows.map((r) => ({
          Period: r.periodLabel,
          DueDate: formatDDMMYYYY(r.dueDate),
          Landlord: parties.find((p) => p.id === r.landlordPartyId)?.name || '',
          Due_INR: fromPaise(r.duePaise),
          Paid_INR: fromPaise(r.paidPaise),
          Balance_INR: fromPaise(r.duePaise - r.paidPaise),
        })),
      },
    ]);
    return;
  }

  exportToPDF({
    title: `${f.companyName} — Rent & Overheads Report`,
    subtitle: `${rangeLabel(f)} | Due: ${formatINRPdf(dueSum)} | Paid: ${formatINRPdf(paidSum)}`,
    columns: ['Period', 'Due Date', 'Landlord', 'Due', 'Paid', 'Balance'],
    rows: rows.map((r) => [
      r.periodLabel,
      formatDDMMYYYY(r.dueDate),
      parties.find((p) => p.id === r.landlordPartyId)?.name || '-',
      formatINRPdf(r.duePaise),
      formatINRPdf(r.paidPaise),
      formatINRPdf(r.duePaise - r.paidPaise),
    ]),
    footerRow: ['Total', '', '', formatINRPdf(dueSum), formatINRPdf(paidSum), formatINRPdf(dueSum - paidSum)],
    filename: `rent-overheads-${fileStamp(f)}.pdf`,
  });
}

// Re-export Asset type usage helper if needed
export type { Asset };
