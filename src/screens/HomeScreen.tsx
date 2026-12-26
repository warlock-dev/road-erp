import React from 'react';
import {
  Wallet,
  BookOpen,
  AlertTriangle,
  Plus,
  TrendingDown,
  Download,
  Scale,
  Upload,
  Database,
  MessageCircle,
  ArrowUpRight,
  ArrowDownLeft,
  Fuel,
  Users,
  ClipboardList,
  Flame,
  FileText,
  Banknote,
  ChevronRight,
  ArrowRightLeft,
} from 'lucide-react';
import { buildWhatsAppShareUrl, formatDailySummaryWhatsApp } from '../lib/intelligenceUtils';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR } from '../lib/money';
import { todayISO, formatDDMMYYYY } from '../lib/dates';
import { isCashInflow } from '../lib/schema';
import type { RouteKey } from '../components/Layout';
import { fetchAllDataForBackup } from '../lib/firestoreService';
import { downloadJson, exportToExcel } from '../lib/excel';

export function HomeScreen({ setRoute }: { setRoute: (r: RouteKey) => void }) {
  const {
    profile,
    settings,
    projects,
    parties,
    cashHolders,
    cashEntries,
    attendance,
    fuelPurchases,
    machineLogs,
    alerts,
    selectedProjectId,
    getHolderBalancePaise,
    getPartyBalancePaise,
  } = useApp();
  const { t } = useI18n();
  const [backingUp, setBackingUp] = React.useState(false);

  const today = todayISO();
  const filteredCash = cashEntries.filter(
    (e) => !selectedProjectId || e.projectId === selectedProjectId
  );

  const todaySpentPaise = filteredCash
    .filter((e) => e.date === today && !isCashInflow(e.entryType))
    .reduce((sum, e) => sum + e.amountPaise, 0);

  const totalCashInHand = cashHolders.reduce(
    (sum, h) => sum + getHolderBalancePaise(h.id),
    0
  );

  const totalPartyPayable = parties.reduce((sum, p) => {
    const bal = getPartyBalancePaise(p.id);
    return bal > 0 ? sum + bal : sum;
  }, 0);

  const openAlerts = alerts.filter(
    (a) => !a.resolved && (!selectedProjectId || a.projectId === selectedProjectId)
  );

  const handleFullBackup = async () => {
    setBackingUp(true);
    try {
      const data = await fetchAllDataForBackup(
        profile?.role === 'owner' || profile?.role === 'accountant'
      );
      const stamp = todayISO();
      downloadJson(`road-erp-backup-${stamp}.json`, data);
      const sheets = Object.entries(data).map(([name, rows]) => ({
        name,
        rows,
      }));
      exportToExcel(`road-erp-backup-${stamp}.xlsx`, sheets);
    } finally {
      setBackingUp(false);
    }
  };

  const needsSetup = projects.length === 0 || cashHolders.length === 0;
  const activeProjectLabel = selectedProjectId
    ? projects.find((p) => p.id === selectedProjectId)?.name || 'Project'
    : `All ${projects.length} Projects`;

  const quickActions: Array<{
    key: RouteKey;
    label: string;
    icon: React.ReactNode;
    tone: string;
  }> = [
    { key: 'attendance', label: t('attendance'), icon: <Users className="h-4 w-4" />, tone: 'bg-teal-50 text-teal-700 border-teal-200/80 hover:bg-teal-100' },
    { key: 'fleet', label: t('fleet'), icon: <Fuel className="h-4 w-4" />, tone: 'bg-amber-50 text-amber-800 border-amber-200/80 hover:bg-amber-100' },
    { key: 'subcontracts', label: t('subcontracts'), icon: <ClipboardList className="h-4 w-4" />, tone: 'bg-indigo-50 text-indigo-700 border-indigo-200/80 hover:bg-indigo-100' },
    { key: 'plant', label: t('plant'), icon: <Flame className="h-4 w-4" />, tone: 'bg-orange-50 text-orange-700 border-orange-200/80 hover:bg-orange-100' },
    { key: 'paymentRun', label: t('paymentRun'), icon: <Banknote className="h-4 w-4" />, tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 hover:bg-emerald-100' },
    { key: 'deployment', label: 'Shift Site', icon: <ArrowRightLeft className="h-4 w-4" />, tone: 'bg-violet-50 text-violet-700 border-violet-200/80 hover:bg-violet-100' },
  ];

  const tankStockL =
    (fuelPurchases
      .filter((f) => !f.deleted && (!selectedProjectId || f.projectId === selectedProjectId))
      .reduce((s, f) => s + f.qtyMl, 0) -
      machineLogs
        .filter((l) => !l.deleted && (!selectedProjectId || l.projectId === selectedProjectId))
        .reduce((s, l) => s + l.dieselMl, 0)) /
    1000;

  return (
    <div className="space-y-5">
      {/* Executive Hero Header */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0b1220] via-slate-900 to-slate-800 p-5 text-white shadow-xl sm:p-6">
        <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-orange-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 left-1/3 h-40 w-40 rounded-full bg-sky-500/10 blur-3xl" />

        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-orange-300 ring-1 ring-white/10">
              <span>{formatDDMMYYYY(today)}</span>
              <span>·</span>
              <span>{activeProjectLabel}</span>
            </div>
            <h1 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
              {settings.companyName || 'Road ERP'}
            </h1>
            <p className="text-xs text-slate-300">
              Welcome back, <b className="text-white">{profile?.name}</b> — real-time cash, fleet, plant, subcontracts &amp; alerts.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setRoute('cashbook')}
              className="btn-primary"
            >
              <Plus className="h-4 w-4" />
              {t('newCashEntry')}
            </button>
            <button
              type="button"
              onClick={() => setRoute('reports')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-sm font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/20"
            >
              <FileText className="h-4 w-4 text-orange-300" />
              All PDFs
            </button>
            <a
              href={buildWhatsAppShareUrl(
                formatDailySummaryWhatsApp({
                  companyName: settings.companyName,
                  dateISO: today,
                  projectLabel: activeProjectLabel,
                  todaySpentPaise,
                  cashInHandPaise: totalCashInHand,
                  tankStockL,
                  presentCount: attendance.filter(
                    (a) =>
                      !a.deleted &&
                      a.date === today &&
                      a.dayUnits > 0 &&
                      (!selectedProjectId || a.projectId === selectedProjectId)
                  ).length,
                  openAlerts: openAlerts.length,
                })
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-success"
            >
              <MessageCircle className="h-4 w-4" />
              Daily WA
            </a>
            {(profile?.role === 'owner' || profile?.role === 'accountant') && (
              <button
                type="button"
                disabled={backingUp}
                onClick={handleFullBackup}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-sm font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/20 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {backingUp ? '...' : t('fullBackup')}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* First-Time Setup Guide */}
      {needsSetup && (
        <div className="rounded-2xl border border-orange-200 bg-gradient-to-r from-orange-50 to-amber-50 p-4 shadow-sm">
          <div className="mb-2.5 text-sm font-bold text-orange-950">
            Quick Start Checklist — Get Running in 2 Minutes
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => setRoute('masters')}
              className="btn-secondary !py-2 !text-xs text-orange-700"
            >
              <Database className="h-3.5 w-3.5" />
              1. Add Projects &amp; Holders ({projects.length}/{cashHolders.length})
            </button>
            <button
              type="button"
              onClick={() => setRoute('opening')}
              className="btn-secondary !py-2 !text-xs text-orange-700"
            >
              <Scale className="h-3.5 w-3.5" />
              2. Opening Balances
            </button>
            <button
              type="button"
              onClick={() => setRoute('import')}
              className="btn-primary !py-2 !text-xs"
            >
              <Upload className="h-3.5 w-3.5" />
              3. Load Demo / Import Excel
            </button>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setRoute('cashbook')}
          className="card-interactive group text-left"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
              <Wallet className="h-[18px] w-[18px]" />
            </div>
            <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-orange-500" />
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {t('cashInHand')}
          </div>
          <div
            className={`num mt-1 text-lg font-extrabold sm:text-2xl ${
              totalCashInHand < 0 ? 'text-rose-600' : 'text-slate-900'
            }`}
          >
            {formatINR(totalCashInHand)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">{cashHolders.length} active holder(s)</div>
        </button>

        <button
          type="button"
          onClick={() => setRoute('cashbook')}
          className="card-interactive group text-left"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 text-orange-600 ring-1 ring-orange-100">
              <TrendingDown className="h-[18px] w-[18px]" />
            </div>
            <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-orange-500" />
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {t('todaySpent')}
          </div>
          <div className="num mt-1 text-lg font-extrabold text-slate-900 sm:text-2xl">
            {formatINR(todaySpentPaise)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {filteredCash.filter((e) => e.date === today).length} entries today
          </div>
        </button>

        <button
          type="button"
          onClick={() => setRoute('ledgers')}
          className="card-interactive group text-left"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600 ring-1 ring-sky-100">
              <BookOpen className="h-[18px] w-[18px]" />
            </div>
            <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-orange-500" />
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {t('totalPayable')}
          </div>
          <div className="num mt-1 text-lg font-extrabold text-slate-900 sm:text-2xl">
            {formatINR(totalPartyPayable)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">{parties.length} parties / people</div>
        </button>

        <button
          type="button"
          onClick={() => setRoute('settings')}
          className={`card-interactive group text-left ${
            openAlerts.length > 0 ? '!border-rose-200 bg-rose-50/40' : ''
          }`}
        >
          <div className="mb-2.5 flex items-center justify-between">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl ring-1 ${
                openAlerts.length > 0
                  ? 'bg-rose-100 text-rose-600 ring-rose-200'
                  : 'bg-emerald-50 text-emerald-600 ring-emerald-100'
              }`}
            >
              <AlertTriangle className="h-[18px] w-[18px]" />
            </div>
            <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-orange-500" />
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {t('activeAlerts')}
          </div>
          <div
            className={`num mt-1 text-lg font-extrabold sm:text-2xl ${
              openAlerts.length > 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          >
            {openAlerts.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {openAlerts.length > 0 ? 'Review red flags' : 'All clear today'}
          </div>
        </button>
      </div>

      {/* 1-Tap Quick-Jump Module Dock */}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {quickActions.map((qa) => (
          <button
            key={qa.key}
            type="button"
            onClick={() => setRoute(qa.key)}
            className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-bold shadow-sm transition active:scale-[0.98] ${qa.tone}`}
          >
            {qa.icon}
            <span className="truncate">{qa.label}</span>
          </button>
        ))}
      </div>

      {/* Lower Split Grid: Cash Holders + Recent Activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        {/* Cash Holder Balances */}
        <div className="card lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Cash Holder Balances</h2>
            <button
              type="button"
              onClick={() => setRoute('cashbook')}
              className="text-xs font-semibold text-orange-600 hover:text-orange-700"
            >
              Open →
            </button>
          </div>
          {cashHolders.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">{t('noRecords')}</p>
          ) : (
            <div className="space-y-2">
              {cashHolders.map((h) => {
                const bal = getHolderBalancePaise(h.id);
                return (
                  <div
                    key={h.id}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 transition ${
                      bal < 0
                        ? 'border-rose-200 bg-rose-50/70'
                        : 'border-slate-200/80 bg-slate-50/60 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          bal < 0 ? 'bg-rose-500' : 'bg-emerald-500'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold text-slate-900">{h.name}</div>
                        <div className="num text-[10px] text-slate-500">
                          Opening: {formatINR(h.openingPaise)}
                        </div>
                      </div>
                    </div>
                    <div
                      className={`num shrink-0 text-sm font-extrabold ${
                        bal < 0 ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {formatINR(bal)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Entries */}
        <div className="card lg:col-span-3">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Recent Cash Activity</h2>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-500">
              {filteredCash.length} entries
            </span>
          </div>
          {filteredCash.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">{t('noRecords')}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredCash.slice(0, 7).map((e) => {
                const inflow = isCashInflow(e.entryType);
                const holderName = cashHolders.find((h) => h.id === e.holderId)?.name ?? '—';
                const projName = projects.find((p) => p.id === e.projectId)?.name ?? '';
                return (
                  <div
                    key={e.id}
                    className="flex items-center justify-between gap-3 rounded-lg px-1 py-2.5 transition hover:bg-slate-50/70"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                          inflow ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {inflow ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold text-slate-900">
                          {e.particular || e.category}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {formatDDMMYYYY(e.date)} · {holderName}
                          {projName ? ` · ${projName}` : ''} ·{' '}
                          <span className="font-semibold text-slate-600">{e.mode.toUpperCase()}</span>
                        </div>
                      </div>
                    </div>
                    <div
                      className={`num shrink-0 text-sm font-extrabold ${
                        inflow ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {inflow ? '+' : '-'}
                      {formatINR(e.amountPaise)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
