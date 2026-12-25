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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            {t('home')} — {formatDDMMYYYY(today)}
          </h1>
          <p className="text-xs text-slate-500">
            All 6 Phases Complete — Cashbook, Subcontracts, Attendance, Fleet, Plant/HMP, DPR, Billing &amp; Dashboards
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
            className="btn-secondary"
          >
            <Download className="h-4 w-4 text-rose-600" />
            All PDFs &amp; Reports
          </button>
          <a
            href={buildWhatsAppShareUrl(
              formatDailySummaryWhatsApp({
                companyName: settings.companyName,
                dateISO: today,
                projectLabel: selectedProjectId
                  ? projects.find((p) => p.id === selectedProjectId)?.name || 'Project'
                  : 'All Projects',
                todaySpentPaise,
                cashInHandPaise: totalCashInHand,
                tankStockL:
                  (fuelPurchases
                    .filter((f) => !f.deleted && (!selectedProjectId || f.projectId === selectedProjectId))
                    .reduce((s, f) => s + f.qtyMl, 0) -
                    machineLogs
                      .filter((l) => !l.deleted && (!selectedProjectId || l.projectId === selectedProjectId))
                      .reduce((s, l) => s + l.dieselMl, 0)) /
                  1000,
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
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
          >
            <MessageCircle className="h-4 w-4" />
            Daily WA
          </a>
          {(profile?.role === 'owner' || profile?.role === 'accountant') && (
            <button
              type="button"
              disabled={backingUp}
              onClick={handleFullBackup}
              className="btn-secondary"
            >
              <Download className="h-4 w-4" />
              {backingUp ? '...' : t('fullBackup')}
            </button>
          )}
        </div>
      </div>

      {needsSetup && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4">
          <div className="mb-2 text-sm font-bold text-orange-900">
            Quick Start Checklist (First Time Setup)
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => setRoute('masters')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 font-semibold text-orange-700 shadow-sm ring-1 ring-orange-200"
            >
              <Database className="h-3.5 w-3.5" />
              1. Add Projects &amp; Cash Holders ({projects.length} projects, {cashHolders.length} holders)
            </button>
            <button
              type="button"
              onClick={() => setRoute('opening')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 font-semibold text-orange-700 shadow-sm ring-1 ring-orange-200"
            >
              <Scale className="h-3.5 w-3.5" />
              2. Enter Opening Balances
            </button>
            <button
              type="button"
              onClick={() => setRoute('import')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 font-semibold text-orange-700 shadow-sm ring-1 ring-orange-200"
            >
              <Upload className="h-3.5 w-3.5" />
              3. Import Excel (Cashbook / Parties)
            </button>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setRoute('cashbook')}
          className="card text-left transition hover:border-orange-300"
        >
          <div className="mb-1 flex items-center gap-2 text-xs font-medium text-slate-500">
            <Wallet className="h-4 w-4 text-emerald-600" />
            {t('cashInHand')}
          </div>
          <div
            className={`text-lg font-bold sm:text-2xl ${
              totalCashInHand < 0 ? 'text-rose-600' : 'text-slate-900'
            }`}
          >
            {formatINR(totalCashInHand)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {cashHolders.length} holder(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => setRoute('cashbook')}
          className="card text-left transition hover:border-orange-300"
        >
          <div className="mb-1 flex items-center gap-2 text-xs font-medium text-slate-500">
            <TrendingDown className="h-4 w-4 text-orange-600" />
            {t('todaySpent')}
          </div>
          <div className="text-lg font-bold text-slate-900 sm:text-2xl">
            {formatINR(todaySpentPaise)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {filteredCash.filter((e) => e.date === today).length} entries today
          </div>
        </button>

        <button
          type="button"
          onClick={() => setRoute('ledgers')}
          className="card text-left transition hover:border-orange-300"
        >
          <div className="mb-1 flex items-center gap-2 text-xs font-medium text-slate-500">
            <BookOpen className="h-4 w-4 text-sky-600" />
            {t('totalPayable')}
          </div>
          <div className="text-lg font-bold text-slate-900 sm:text-2xl">
            {formatINR(totalPartyPayable)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {parties.length} parties / people
          </div>
        </button>

        <button
          type="button"
          onClick={() => setRoute('settings')}
          className="card text-left transition hover:border-orange-300"
        >
          <div className="mb-1 flex items-center gap-2 text-xs font-medium text-slate-500">
            <AlertTriangle className="h-4 w-4 text-rose-600" />
            {t('activeAlerts')}
          </div>
          <div
            className={`text-lg font-bold sm:text-2xl ${
              openAlerts.length > 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          >
            {openAlerts.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Non-blocking red flags
          </div>
        </button>
      </div>

      {/* Cash Holder Balances */}
      <div className="card">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">{t('cashInHand')}</h2>
          <button
            type="button"
            onClick={() => setRoute('cashbook')}
            className="text-xs font-semibold text-orange-600 hover:underline"
          >
            Open Cashbook →
          </button>
        </div>
        {cashHolders.length === 0 ? (
          <p className="text-sm text-slate-400">{t('noRecords')}</p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {cashHolders.map((h) => {
              const bal = getHolderBalancePaise(h.id);
              return (
                <div
                  key={h.id}
                  className={`flex items-center justify-between rounded-xl border p-3 ${
                    bal < 0 ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{h.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Opening: {formatINR(h.openingPaise)}
                    </div>
                  </div>
                  <div
                    className={`text-base font-bold ${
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

      {/* Recent Cash Entries */}
      <div className="card">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Recent Entries</h2>
          <span className="text-xs text-slate-400">{filteredCash.length} shown</span>
        </div>
        {filteredCash.length === 0 ? (
          <p className="text-sm text-slate-400">{t('noRecords')}</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredCash.slice(0, 8).map((e) => {
              const inflow = isCashInflow(e.entryType);
              const holderName = cashHolders.find((h) => h.id === e.holderId)?.name ?? '—';
              const projName = projects.find((p) => p.id === e.projectId)?.name ?? '';
              return (
                <div key={e.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900">
                      {e.particular || e.category}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {formatDDMMYYYY(e.date)} · {holderName}
                      {projName ? ` · ${projName}` : ''} · {e.mode.toUpperCase()}
                    </div>
                  </div>
                  <div
                    className={`shrink-0 text-sm font-bold ${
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
  );
}
