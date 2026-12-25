import React, { useEffect, useState } from 'react';
import {
  Home,
  Wallet,
  BookOpen,
  Scale,
  Database,
  Upload,
  Settings,
  Wifi,
  WifiOff,
  RefreshCw,
  LogOut,
  Lock,
  Languages,
  HardHat,
  ClipboardList,
  Users,
  Banknote,
  Fuel,
  Flame,
  ClipboardCheck,
  TrendingUp,
  Download,
  Search,
  FileDown,
  FileText,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatDDMMYYYY } from '../lib/dates';
import { GlobalSearchModal } from './GlobalSearchModal';
import { SiteBinderModal } from './SiteBinderModal';

export type RouteKey =
  | 'home'
  | 'cashbook'
  | 'ledgers'
  | 'subcontracts'
  | 'attendance'
  | 'paymentRun'
  | 'fleet'
  | 'plant'
  | 'operations'
  | 'dashboards'
  | 'reports'
  | 'opening'
  | 'masters'
  | 'import'
  | 'settings';

interface LayoutProps {
  route: RouteKey;
  setRoute: (r: RouteKey) => void;
  children: React.ReactNode;
}

export function Layout({ route, setRoute, children }: LayoutProps) {
  const {
    profile,
    settings,
    projects,
    selectedProjectId,
    setSelectedProjectId,
    isOnline,
    hasPendingWrites,
    syncError,
    clearSyncError,
    alerts,
    signOut,
    switchLang,
    truncatedCols,
    loadMore,
  } = useApp();
  const { lang, t } = useI18n();
  const [searchOpen, setSearchOpen] = useState(false);
  const [binderOpen, setBinderOpen] = useState(false);

  // Ctrl+K / Cmd+K global search shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Tier 2.4: native PWA install prompt banner
  const [installEvent, setInstallEvent] = useState<(Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null>(null);
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> });
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    setInstallEvent(null);
  };

  const openAlertsCount = alerts.filter((a) => !a.resolved).length;
  const role = profile?.role;

  const navItems: Array<{ key: RouteKey; label: string; icon: React.ReactNode; badge?: number; visible: boolean }> = [
    { key: 'home', label: t('home'), icon: <Home className="h-5 w-5" />, visible: true },
    { key: 'cashbook', label: t('cashbook'), icon: <Wallet className="h-5 w-5" />, visible: true },
    {
      key: 'subcontracts',
      label: t('subcontracts'),
      icon: <ClipboardList className="h-5 w-5" />,
      visible: role !== 'plant',
    },
    {
      key: 'attendance',
      label: t('attendance'),
      icon: <Users className="h-5 w-5" />,
      visible: role === 'owner' || role === 'accountant' || role === 'munshi',
    },
    {
      key: 'paymentRun',
      label: t('paymentRun'),
      icon: <Banknote className="h-5 w-5" />,
      visible: role === 'owner' || role === 'accountant',
    },
    {
      key: 'fleet',
      label: t('fleet'),
      icon: <Fuel className="h-5 w-5" />,
      visible: true,
    },
    {
      key: 'plant',
      label: t('plant'),
      icon: <Flame className="h-5 w-5" />,
      visible: true,
    },
    {
      key: 'operations',
      label: t('operations'),
      icon: <ClipboardCheck className="h-5 w-5" />,
      visible: true,
    },
    {
      key: 'dashboards',
      label: t('dashboards'),
      icon: <TrendingUp className="h-5 w-5" />,
      visible: role === 'owner' || role === 'accountant',
    },
    {
      key: 'reports',
      label: 'Reports & PDFs',
      icon: <FileText className="h-5 w-5" />,
      visible: role === 'owner' || role === 'accountant' || role === 'plant' || role === 'store',
    },
    { key: 'ledgers', label: t('ledgers'), icon: <BookOpen className="h-5 w-5" />, visible: true },
    {
      key: 'opening',
      label: t('opening'),
      icon: <Scale className="h-5 w-5" />,
      visible: role === 'owner' || role === 'accountant',
    },
    { key: 'masters', label: t('masters'), icon: <Database className="h-5 w-5" />, visible: true },
    {
      key: 'import',
      label: t('importExcel'),
      icon: <Upload className="h-5 w-5" />,
      visible: role === 'owner' || role === 'accountant',
    },
    {
      key: 'settings',
      label: t('settings'),
      icon: <Settings className="h-5 w-5" />,
      badge: openAlertsCount > 0 ? openAlertsCount : undefined,
      visible: true,
    },
  ];

  const visibleNav = navItems.filter((n) => n.visible);
  const mobileNav = visibleNav.slice(0, 5);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col bg-slate-900 text-slate-200 lg:flex">
        <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-600 text-white">
            <HardHat className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-white">
              {settings.companyName || t('appName')}
            </div>
            <div className="text-[11px] text-slate-400">
              {profile?.name} · <span className="capitalize text-orange-400">{profile?.role}</span>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {visibleNav.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setRoute(item.key)}
              className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                route === item.key
                  ? 'bg-orange-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                {item.icon}
                {item.label}
              </span>
              {item.badge ? (
                <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white">
                  {item.badge}
                </span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="space-y-2 border-t border-slate-800 p-3">
          <button
            type="button"
            onClick={() => switchLang(lang === 'en' ? 'hi' : 'en')}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <Languages className="h-4 w-4" />
            {lang === 'en' ? 'हिन्दी में देखें' : 'Switch to English'}
          </button>
          <button
            type="button"
            onClick={signOut}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-800 py-2 text-xs font-semibold text-slate-300 hover:bg-rose-900/50 hover:text-rose-200"
          >
            <LogOut className="h-4 w-4" />
            {t('signOut')}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-orange-500 lg:hidden">
                <HardHat className="h-5 w-5" />
              </div>
              <select
                aria-label={t('project')}
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="max-w-[180px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 sm:max-w-xs sm:text-sm"
              >
                <option value="">{t('allProjects')}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                title="Search (Ctrl+K)"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Search</span>
                <kbd className="hidden rounded bg-white px-1 text-[10px] font-bold text-slate-400 md:inline">Ctrl+K</kbd>
              </button>

              {(role === 'owner' || role === 'accountant') && (
                <button
                  type="button"
                  onClick={() => setBinderOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  title="Printable Site Audit Binder (PDF)"
                >
                  <FileDown className="h-3.5 w-3.5 text-orange-600" />
                  <span className="hidden md:inline">Binder PDF</span>
                </button>
              )}

              {/* Sync / Offline Badge */}
              <div
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  !isOnline
                    ? 'bg-amber-100 text-amber-800'
                    : hasPendingWrites
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {!isOnline ? (
                  <>
                    <WifiOff className="h-3.5 w-3.5" />
                    <span>{t('offline')}</span>
                  </>
                ) : hasPendingWrites ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>{t('pendingSync')}</span>
                  </>
                ) : (
                  <>
                    <Wifi className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t('synced')}</span>
                  </>
                )}
              </div>

              {installEvent && (
                <button
                  type="button"
                  onClick={handleInstall}
                  className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm hover:bg-orange-700"
                >
                  <Download className="h-3 w-3" />
                  <span className="hidden sm:inline">Install App</span>
                  <span className="sm:hidden">Install</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => switchLang(lang === 'en' ? 'hi' : 'en')}
                className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 lg:hidden"
              >
                {lang === 'en' ? 'हिं' : 'EN'}
              </button>
            </div>
          </div>

          {settings.lockedUntilDate && (
            <div className="flex items-center gap-2 border-t border-amber-200 bg-amber-50 px-4 py-1 text-[11px] font-medium text-amber-900">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>
                {t('periodLocked')} <b>{formatDDMMYYYY(settings.lockedUntilDate)}</b>
                {role === 'owner' ? ' (Owner can override with audit log)' : ''}
              </span>
            </div>
          )}
          {truncatedCols.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200 bg-amber-50/90 px-4 py-1 text-[11px] font-medium text-amber-900">
              <span>
                Cap reached on: {truncatedCols.map((c) => `${c.key} (${c.limit}+)`).join(', ')} — older records exist.
              </span>
              <div className="flex flex-wrap gap-1.5">
                {truncatedCols.slice(0, 3).map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => loadMore(c.key)}
                    className="rounded bg-amber-700 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-800"
                  >
                    Load older {c.key}
                  </button>
                ))}
              </div>
            </div>
          )}
          {syncError && (
            <div className="flex items-center justify-between gap-2 border-t border-rose-200 bg-rose-50 px-4 py-1.5 text-[11px] font-medium text-rose-800">
              <span className="truncate">Sync warning: {syncError}</span>
              <button type="button" onClick={clearSyncError} className="shrink-0 font-bold underline">
                Dismiss
              </button>
            </div>
          )}
        </header>

        {/* Page Body */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-4 pb-24 sm:px-5 lg:pb-8">
          {children}
        </main>

        {/* Mobile Bottom Navigation */}
        <nav className="no-print fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white px-1 py-1.5 shadow-lg lg:hidden">
          <div className="grid grid-cols-5">
            {mobileNav.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setRoute(item.key)}
                className={`relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                  route === item.key ? 'text-orange-600' : 'text-slate-500'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
                {item.badge ? (
                  <span className="absolute right-2 top-0.5 h-4 min-w-[16px] rounded-full bg-rose-500 px-1 text-center text-[9px] leading-4 text-white">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </nav>
      </div>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} onNavigate={setRoute} />
      <SiteBinderModal open={binderOpen} onClose={() => setBinderOpen(false)} />
    </div>
  );
}
