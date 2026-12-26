/**
 * Tier 1 & Tier 3 intelligence helpers (pure functions, unit-tested):
 * - Cross-project duplicate payment guard (±2 days, same party & amount)
 * - WhatsApp wa.me deep-link share builders (zero paid API!)
 * - 30-day Cash-Flow Forecast & RA Receivables Aging (0-30 / 30-60 / 60+ days)
 * - Idle / Breakdown hire-burn detector (hired machine no_work/breakdown >= 2 days)
 * - Stuck inter-site transfer watchlist (> 3 days in 'sent' state)
 */

import { daysBetween, formatDDMMYYYY } from './dates';
import { formatINR } from './money';

export interface DupCandidate {
  id: string;
  date: string;
  partyId?: string;
  projectId?: string;
  amountPaise: number;
  entryType: string;
  particular: string;
  deleted?: boolean;
}

/**
 * Checks ALL projects for a matching outflow payment to the same party & same amount
 * within ±2 days (catches cross-workbook duplicates like Kamruddin JCB ₹60,000!).
 */
export function findCrossProjectDuplicatePayment(
  entries: DupCandidate[],
  candidate: { date: string; partyId?: string; amountPaise: number; excludeId?: string }
): DupCandidate | undefined {
  if (!candidate.partyId || candidate.amountPaise <= 0 || !candidate.date) return undefined;
  return entries.find((e) => {
    if (e.deleted) return false;
    if (candidate.excludeId && e.id === candidate.excludeId) return false;
    if (e.partyId !== candidate.partyId) return false;
    if (e.amountPaise !== candidate.amountPaise) return false;
    if (e.entryType === 'topup' || e.entryType === 'handover_in' || e.entryType === 'handover_out') return false;
    const diff = Math.abs(daysBetween(e.date, candidate.date));
    return diff <= 2;
  });
}

export function buildWhatsAppShareUrl(text: string, phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  const withCc =
    digits.length === 10 ? `91${digits}` : digits.length >= 11 ? digits : '';
  const base = withCc ? `https://wa.me/${withCc}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}

export function formatPaymentSlipWhatsApp(line: {
  companyName: string;
  weekLabel: string;
  partyName: string;
  oldDuePaise: number;
  weekEarnedPaise: number;
  weekAdvPaise: number;
  payablePaise: number;
  paidPaise: number;
  mode: string;
  carryForwardPaise: number;
}): string {
  return [
    `*${line.companyName} — साप्ताहिक भुगतान / Payment Slip*`,
    `Week: ${line.weekLabel}`,
    `Party: ${line.partyName}`,
    `------------------`,
    `Old Due (पुराना बाकी): ${formatINR(line.oldDuePaise)}`,
    `Week Earned (काम): ${formatINR(line.weekEarnedPaise)}`,
    `Advances (अग्रिम): ${formatINR(line.weekAdvPaise)}`,
    `Payable (देय): ${formatINR(line.payablePaise)}`,
    `Paid Now (${line.mode.toUpperCase()}): ${formatINR(line.paidPaise)}`,
    `*Balance (बाकी आगे): ${formatINR(line.carryForwardPaise)}*`,
  ].join('\n');
}

export function formatPartyStatementWhatsApp(opts: {
  companyName: string;
  partyName: string;
  dateISO: string;
  balancePaise: number;
  recentLines: Array<{ date: string; note: string; direction: string; amountPaise: number }>;
}): string {
  const status =
    opts.balancePaise > 0
      ? 'Payable / बाकी'
      : opts.balancePaise < 0
        ? 'Paid Ahead / अग्रिम ज़्यादा'
        : 'Settled / बराबर';
  const head = [
    `*${opts.companyName} — खाता विवरण / Statement*`,
    `Party: ${opts.partyName}`,
    `As on: ${formatDDMMYYYY(opts.dateISO)}`,
    `*Balance: ${formatINR(opts.balancePaise)} (${status})*`,
  ];
  if (opts.recentLines.length > 0) {
    head.push('------------------', 'Recent entries:');
    for (const r of opts.recentLines.slice(-5)) {
      const sign = r.direction === 'earned_or_billed' ? '+' : '-';
      head.push(`${formatDDMMYYYY(r.date)}: ${sign}${formatINR(r.amountPaise)} (${r.note.slice(0, 40)})`);
    }
  }
  return head.join('\n');
}

export function formatDailySummaryWhatsApp(opts: {
  companyName: string;
  dateISO: string;
  projectLabel: string;
  todaySpentPaise: number;
  cashInHandPaise: number;
  tankStockL: number;
  presentCount: number;
  openAlerts: number;
}): string {
  return [
    `*${opts.companyName} — दैनिक रिपोर्ट / Daily Report*`,
    `Date: ${formatDDMMYYYY(opts.dateISO)} | ${opts.projectLabel}`,
    `------------------`,
    `Today Expense (आज का खर्च): ${formatINR(opts.todaySpentPaise)}`,
    `Cash in Hand (कैश शेष): ${formatINR(opts.cashInHandPaise)}`,
    `Diesel Tank: ${opts.tankStockL.toFixed(1)} L`,
    `Own Staff Present: ${opts.presentCount}`,
    `Open Alerts: ${opts.openAlerts}`,
  ].join('\n');
}

export interface RaAgingSummary {
  bucket0to30Paise: number;
  bucket31to60Paise: number;
  bucket60PlusPaise: number;
  totalReceivablePaise: number;
  upcomingRetentionPaise: number;
  upcomingRetentionCount: number;
}

export function computeRaAgingAndRetention(
  bills: Array<{
    billDate: string;
    netPaise: number;
    receivedPaise: number;
    retentionPaise: number;
    retentionReleaseDate?: string;
    deleted?: boolean;
  }>,
  todayISO: string
): RaAgingSummary {
  let b0 = 0;
  let b31 = 0;
  let b60 = 0;
  let retAmt = 0;
  let retCount = 0;

  for (const b of bills) {
    if (b.deleted) continue;
    const pending = Math.max(0, b.netPaise - b.receivedPaise);
    if (pending > 0) {
      const age = Math.max(0, daysBetween(b.billDate, todayISO));
      if (age <= 30) b0 += pending;
      else if (age <= 60) b31 += pending;
      else b60 += pending;
    }
    if (b.retentionReleaseDate && b.retentionPaise > 0) {
      const daysUntil = daysBetween(todayISO, b.retentionReleaseDate);
      // Include ALL overdue retention (daysUntil < 0) plus upcoming 45 days!
      if (daysUntil <= 45) {
        retAmt += b.retentionPaise;
        retCount++;
      }
    }
  }

  return {
    bucket0to30Paise: b0,
    bucket31to60Paise: b31,
    bucket60PlusPaise: b60,
    totalReceivablePaise: b0 + b31 + b60,
    upcomingRetentionPaise: retAmt,
    upcomingRetentionCount: retCount,
  };
}

export interface CashFlowForecast {
  currentCashPaise: number;
  upcomingPayablesPaise: number;
  monthlyRentPaise: number;
  expectedInflows30dPaise: number;
  netGapPaise: number; // negative = cash crunch!
}

export function compute30DayCashFlow(opts: {
  currentCashPaise: number;
  partyPayablesPaise: number;
  activeMonthlyRentPaise: number;
  pendingReceivable0to30Paise: number;
  upcomingRetentionPaise: number;
}): CashFlowForecast {
  const outflows = opts.partyPayablesPaise + opts.activeMonthlyRentPaise;
  const inflows = opts.pendingReceivable0to30Paise + opts.upcomingRetentionPaise;
  const netGapPaise = opts.currentCashPaise + inflows - outflows;
  return {
    currentCashPaise: opts.currentCashPaise,
    upcomingPayablesPaise: opts.partyPayablesPaise,
    monthlyRentPaise: opts.activeMonthlyRentPaise,
    expectedInflows30dPaise: inflows,
    netGapPaise,
  };
}

export interface IdleHireAlertItem {
  assetId: string;
  assetName: string;
  assetCode: string;
  idleDays: number;
  lastStatus: string;
  hireBasis?: string;
  hireCostAccruedPaise: number;
}

export function findIdleHiredMachines(
  assets: Array<{ id: string; name: string; code: string; ownership: string; hireBasis?: string; deleted?: boolean }>,
  logs: Array<{ assetId: string; date: string; status: string; hireAmountPaise?: number; deleted?: boolean }>
): IdleHireAlertItem[] {
  const out: IdleHireAlertItem[] = [];
  for (const a of assets) {
    if (a.deleted || a.ownership !== 'hired') continue;
    const idleLogs = logs
      .filter(
        (l) => !l.deleted && l.assetId === a.id && (l.status === 'no_work' || l.status === 'breakdown')
      )
      .sort((x, y) => y.date.localeCompare(x.date));
    const uniqueDays = new Set(idleLogs.map((l) => l.date)).size;
    if (uniqueDays >= 2) {
      const accrued = idleLogs.reduce((s, l) => s + (l.hireAmountPaise || 0), 0);
      out.push({
        assetId: a.id,
        assetName: a.name,
        assetCode: a.code,
        idleDays: uniqueDays,
        lastStatus: idleLogs[0]?.status || 'no_work',
        hireBasis: a.hireBasis,
        hireCostAccruedPaise: accrued,
      });
    }
  }
  return out.sort((a, b) => b.idleDays - a.idleDays);
}

export function findStuckTransfers<T extends { status: string; dateSent: string; deleted?: boolean }>(
  transfers: T[],
  todayISO: string,
  maxDays = 3
): Array<T & { daysInTransit: number }> {
  return transfers
    .filter((tr) => !tr.deleted && tr.status === 'sent')
    .map((tr) => ({ ...tr, daysInTransit: Math.max(0, daysBetween(tr.dateSent, todayISO)) }))
    .filter((tr) => tr.daysInTransit > maxDays)
    .sort((a, b) => b.daysInTransit - a.daysInTransit);
}
