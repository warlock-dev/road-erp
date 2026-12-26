/**
 * On-demand Printable Site Audit Binder PDF (#18 generalized for ANY date range).
 * 100% browser-side using jsPDF + autoTable — zero server cost.
 */
import { formatDDMMYYYY, todayISO } from './dates';
import { formatINRPdf } from './money';
import { formatLitres, formatMinutesHHMM, fromReadingTenths } from './fleetUtils';
import { fromQtyScaled } from './subcontractUtils';
import {
  computeMachinePnL,
  computeSupplierReconciliation,
  detectDieselOnZeroHours,
  detectMeterGaps,
  findDuplicateChallanSlips,
} from './advancedAnalytics';
import { computeRaAgingAndRetention } from './intelligenceUtils';
import {
  isCashInflow,
  type AlertEntry,
  type Asset,
  type CashEntry,
  type CashHolder,
  type FuelPurchase,
  type MachineLog,
  type Party,
  type PartyLedgerEntry,
  type Procurement,
  type Project,
  type RaBill,
  type Subcontract,
  type SubcontractEntry,
} from './schema';

export interface SiteBinderSections {
  cash: boolean;
  parties: boolean;
  subcontracts: boolean;
  fleet: boolean;
  procurement: boolean;
  billing: boolean;
  alerts: boolean;
}

export interface SiteBinderInput {
  companyName: string;
  projectLabel: string;
  projectId: string; // "" = all projects
  fromDate: string;
  toDate: string;
  sections: SiteBinderSections;
  projects: Project[];
  parties: Party[];
  assets: Asset[];
  cashHolders: CashHolder[];
  cashEntries: CashEntry[];
  partyLedger: PartyLedgerEntry[];
  subcontracts: Subcontract[];
  subcontractEntries: SubcontractEntry[];
  fuelPurchases: FuelPurchase[];
  machineLogs: MachineLog[];
  procurements: Procurement[];
  raBills: RaBill[];
  alerts: AlertEntry[];
  getHolderBalancePaise: (id: string) => number;
  getPartyBalancePaise: (id: string) => number;
}

export async function generateSiteBinderPdf(input: SiteBinderInput): Promise<void> {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const {
    companyName,
    projectLabel,
    projectId,
    fromDate,
    toDate,
    sections,
  } = input;

  const inRange = (d: string) => (!fromDate || d >= fromDate) && (!toDate || d <= toDate);
  const inProj = (pid?: string) => !projectId || pid === projectId;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  let y = 44;

  const ensureHeading = (title: string, spaceNeeded = 120) => {
    if (y + spaceNeeded > doc.internal.pageSize.getHeight() - 48) {
      doc.addPage();
      y = 44;
    }
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(title, 34, y);
    y += 8;
    doc.setDrawColor(234, 88, 12);
    doc.setLineWidth(1.2);
    doc.line(34, y, pageW - 34, y);
    y += 10;
  };

  // --- Cover / Header ---
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 92, 'F');
  doc.setTextColor(255);
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text(`${companyName} — Site Audit Binder`, 34, 38);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(`Project: ${projectLabel}`, 34, 58);
  doc.text(
    `Period: ${fromDate ? formatDDMMYYYY(fromDate) : 'Start'} to ${toDate ? formatDDMMYYYY(toDate) : 'Today'}  |  Generated: ${formatDDMMYYYY(todayISO())}`,
    34,
    74
  );
  doc.setTextColor(0);
  y = 114;

  // Filtered subsets
  const cash = input.cashEntries.filter((e) => !e.deleted && inProj(e.projectId) && inRange(e.date));
  const ledger = input.partyLedger.filter((l) => !l.deleted && inProj(l.projectId) && inRange(l.date));
  const scs = input.subcontracts.filter((s) => !s.deleted && inProj(s.projectId));
  const scEntries = input.subcontractEntries.filter((e) => !e.deleted && inProj(e.projectId) && inRange(e.date));
  const fuels = input.fuelPurchases.filter((f) => !f.deleted && inProj(f.projectId) && inRange(f.date));
  const mLogs = input.machineLogs.filter((m) => !m.deleted && inProj(m.projectId) && inRange(m.date));
  const procs = input.procurements.filter((p) => !p.deleted && inProj(p.projectId) && inRange(p.date));
  const bills = input.raBills.filter((b) => !b.deleted && inProj(b.projectId) && inRange(b.billDate));
  const openAlerts = input.alerts.filter((a) => !a.resolved && inProj(a.projectId));

  // Executive KPI Summary
  const cashSpent = cash.filter((e) => !isCashInflow(e.entryType)).reduce((s, e) => s + e.amountPaise, 0);
  const cashIn = cash.filter((e) => isCashInflow(e.entryType)).reduce((s, e) => s + e.amountPaise, 0);
  const procTotal = procs.reduce((s, p) => s + p.amountPaise, 0);
  const fuelTotal = fuels.reduce((s, f) => s + f.amountPaise, 0);
  const totalPayable = input.parties.reduce((s, p) => {
    const b = input.getPartyBalancePaise(p.id);
    return b > 0 ? s + b : s;
  }, 0);
  const meterGaps = detectMeterGaps(input.assets, mLogs);
  const zeroHrDiesel = detectDieselOnZeroHours(input.assets, mLogs);
  const dupSlips = findDuplicateChallanSlips(procs, fuels);

  ensureHeading('1. Executive Snapshot (Selected Period)');
  autoTable(doc, {
    startY: y,
    head: [['Metric', 'Value', 'Metric', 'Value']],
    body: [
      ['Cash Outflow (Period)', formatINRPdf(cashSpent), 'Cash Inflow (Period)', formatINRPdf(cashIn)],
      ['Procurement Value', formatINRPdf(procTotal), 'Fuel Purchases', formatINRPdf(fuelTotal)],
      ['Current Party Payables', formatINRPdf(totalPayable), 'Open Alerts', String(openAlerts.length)],
      ['Meter Gaps Detected', String(meterGaps.length), 'Diesel-on-0-Hr Flags', String(zeroHrDiesel.length)],
      ['Duplicate Challans/Slips', String(dupSlips.length), 'Active Machine Logs', String(mLogs.length)],
    ],
    styles: { fontSize: 8.5, cellPadding: 4 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255 },
    margin: { left: 34, right: 34 },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;

  // 2. Cash Summary
  if (sections.cash) {
    ensureHeading('2. Cash Holders & Period Cash Entries');
    autoTable(doc, {
      startY: y,
      head: [['Cash Holder', 'Current Balance', 'Period In', 'Period Out']],
      body: input.cashHolders.map((h) => {
        const hIn = cash.filter((e) => e.holderId === h.id && isCashInflow(e.entryType)).reduce((s, e) => s + e.amountPaise, 0);
        const hOut = cash.filter((e) => e.holderId === h.id && !isCashInflow(e.entryType)).reduce((s, e) => s + e.amountPaise, 0);
        return [h.name, formatINRPdf(input.getHolderBalancePaise(h.id)), formatINRPdf(hIn), formatINRPdf(hOut)];
      }),
      styles: { fontSize: 8, cellPadding: 3.5 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      margin: { left: 34, right: 34 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;

    if (cash.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [['Date', 'Type', 'Head', 'Particular', 'Amount']],
        body: cash.slice(0, 60).map((e) => [
          formatDDMMYYYY(e.date),
          e.entryType,
          e.costBucket,
          e.particular.slice(0, 45),
          formatINRPdf(e.amountPaise),
        ]),
        styles: { fontSize: 7.5, cellPadding: 3 },
        headStyles: { fillColor: [71, 85, 105], textColor: 255 },
        margin: { left: 34, right: 34 },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
    }
  }

  // 3. Party Payables
  if (sections.parties) {
    ensureHeading('3. Party Balances (Non-Zero)');
    const nonZero = input.parties
      .map((p) => ({ p, bal: input.getPartyBalancePaise(p.id) }))
      .filter((x) => x.bal !== 0)
      .sort((a, b) => Math.abs(b.bal) - Math.abs(a.bal))
      .slice(0, 50);
    autoTable(doc, {
      startY: y,
      head: [['Party', 'Type', 'Phone', 'Balance', 'Status']],
      body: nonZero.length
        ? nonZero.map(({ p, bal }) => [
            p.name,
            p.type,
            p.phone || '-',
            formatINRPdf(bal),
            bal > 0 ? 'We Owe' : 'Paid Ahead',
          ])
        : [['No non-zero party balances', '', '', '', '']],
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      margin: { left: 34, right: 34 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
  }

  // 4. Subcontracts
  if (sections.subcontracts) {
    ensureHeading('4. Subcontractor Works & Period Activity');
    autoTable(doc, {
      startY: y,
      head: [['Subcontractor', 'Work', 'Unit', 'Period Qty', 'Period Earned']],
      body: scs.length
        ? scs.map((sc) => {
            const meas = scEntries.filter((e) => e.subcontractId === sc.id && e.entryType === 'measurement');
            const qty = fromQtyScaled(meas.reduce((s, e) => s + (e.qtyScaled || 0), 0));
            const earned = meas.reduce((s, e) => s + (e.amountPaise || 0), 0);
            const pName = input.parties.find((p) => p.id === sc.partyId)?.name || 'Subcontractor';
            return [pName, sc.workType, sc.unit, String(qty), formatINRPdf(earned)];
          })
        : [['No active subcontracts', '', '', '', '']],
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      margin: { left: 34, right: 34 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
  }

  // 5. Fleet, Machine P&L & Fuel Theft / Meter Gaps
  if (sections.fleet) {
    const pnl = computeMachinePnL(input.assets, mLogs, fuels, cash);
    ensureHeading('5. Machine Hours, True Rs/hr P&L & Meter Gaps');
    autoTable(doc, {
      startY: y,
      head: [['Machine', 'Own/Hire', 'Hrs', 'Diesel', 'Diesel+Repair+Hire', 'Rs/hr']],
      body: pnl.length
        ? pnl.map((r) => [
            `${r.assetName} (${r.assetCode})`,
            r.ownership,
            formatMinutesHHMM(r.workingMinutes),
            formatLitres(r.dieselMl),
            formatINRPdf(r.totalCostPaise),
            r.costPerHourPaise !== null ? formatINRPdf(r.costPerHourPaise) : '-',
          ])
        : [['No machine logs in selected period', '', '', '', '', '']],
      styles: { fontSize: 7.5, cellPadding: 3 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      margin: { left: 34, right: 34 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;

    if (meterGaps.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [['Machine', 'Prev Close', 'Curr Open', 'Gap (hr)', 'Type', 'Date']],
        body: meterGaps.slice(0, 25).map((g) => [
          `${g.assetName} (${g.assetCode})`,
          fromReadingTenths(g.prevCloseTenths),
          fromReadingTenths(g.currOpenTenths),
          (g.gapTenths / 10).toFixed(1),
          g.kind.toUpperCase(),
          formatDDMMYYYY(g.currDate),
        ]),
        styles: { fontSize: 7.5, cellPadding: 3 },
        headStyles: { fillColor: [185, 28, 28], textColor: 255 },
        margin: { left: 34, right: 34 },
      });
      y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
    } else {
      y += 8;
    }
  }

  // 6. Procurement & Supplier Reconciliation
  if (sections.procurement) {
    const recon = computeSupplierReconciliation(input.parties, procs, fuels, ledger);
    ensureHeading('6. Supplier Bill vs Receipt Reconciliation');
    autoTable(doc, {
      startY: y,
      head: [['Supplier', 'Type', 'Slips', 'Slip Value', 'Paid (Period)', 'Flag']],
      body: recon.length
        ? recon.slice(0, 40).map((r) => [
            r.partyName,
            r.partyType,
            String(r.slipCount),
            formatINRPdf(r.slipValuePaise),
            formatINRPdf(r.paidPaise),
            r.flag === 'ok' ? 'OK' : r.flag.replace(/_/g, ' ').toUpperCase(),
          ])
        : [['No supplier activity in period', '', '', '', '', '']],
      styles: { fontSize: 7.5, cellPadding: 3 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      margin: { left: 34, right: 34 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
  }

  // 7. Billing, Aging & Retention
  if (sections.billing) {
    const aging = computeRaAgingAndRetention(bills, toDate || todayISO());
    ensureHeading('7. RA Billing, Aging & Retention');
    autoTable(doc, {
      startY: y,
      head: [['Bill No', 'Date', 'Net Bill', 'Received', 'Pending', 'Retention Due']],
      body: bills.length
        ? bills.map((b) => [
            b.billNo,
            formatDDMMYYYY(b.billDate),
            formatINRPdf(b.netPaise),
            formatINRPdf(b.receivedPaise),
            formatINRPdf(Math.max(0, b.netPaise - b.receivedPaise)),
            b.retentionReleaseDate ? `${formatDDMMYYYY(b.retentionReleaseDate)} (${formatINRPdf(b.retentionPaise)})` : formatINRPdf(b.retentionPaise),
          ])
        : [['No RA bills in selected period', '', '', '', '', '']],
      foot: [
        [
          'Aging',
          `0-30d: ${formatINRPdf(aging.bucket0to30Paise)}`,
          `31-60d: ${formatINRPdf(aging.bucket31to60Paise)}`,
          `60+d: ${formatINRPdf(aging.bucket60PlusPaise)}`,
          formatINRPdf(aging.totalReceivablePaise),
          '',
        ],
      ],
      styles: { fontSize: 7.5, cellPadding: 3 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      margin: { left: 34, right: 34 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
  }

  // 8. Open Alerts
  if (sections.alerts) {
    ensureHeading('8. Open Alerts & Exceptions');
    autoTable(doc, {
      startY: y,
      head: [['Date', 'Severity', 'Type', 'Message']],
      body: openAlerts.length
        ? openAlerts.slice(0, 40).map((a) => [
            formatDDMMYYYY(a.date),
            a.severity.toUpperCase(),
            a.type,
            a.message,
          ])
        : [['Zero open alerts!', '', '', '']],
      styles: { fontSize: 7.5, cellPadding: 3 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      margin: { left: 34, right: 34 },
    });
  }

  // Page numbering footer
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(
      `${companyName} · ${projectLabel} · Page ${i} of ${pages}`,
      34,
      doc.internal.pageSize.getHeight() - 20
    );
  }

  const safeProj = projectLabel.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 28);
  doc.save(`Site-Binder-${safeProj}-${fromDate || 'all'}-to-${toDate || todayISO()}.pdf`);
}
