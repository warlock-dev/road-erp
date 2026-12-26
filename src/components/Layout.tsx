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
  LayoutGrid,
  X,
  ArrowRightLeft,
  Compass,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useTour } from '../context/TourContext';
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
  | 'deployment'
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

interface NavItem {
  key: RouteKey;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  visible: boolean;
  group: string;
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
  const { tourActive, startTour } = useTour();
  const [searchOpen, setSearchOpen] = useState(false);
  const [binderOpen, setBinderOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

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

  // Native PWA install prompt
  const [installEvent, setInstallEvent] = useState<
    (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null
  >(null);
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

  const navItems: NavItem[] = [
    { key: 'home', label: t('home'), icon: <Home className="h-[18px] w-[18px]" />, visible: true, group: 'Daily Site' },
    { key: 'cashbook', label: t('cashbook'), icon: <Wallet className="h-[18px] w-[18px]" />, visible: true, group: 'Daily Site' },
    { key: 'attendance', label: t('attendance'), icon: <Users className="h-[18px] w-[18px]" />, visible: role === 'owner' || role === 'accountant' || role === 'munshi', group: 'Daily Site' },
    { key: 'fleet', label: t('fleet'), icon: <Fuel className="h-[18px] w-[18px]" />, visible: true, group: 'Daily Site' },
    { key: 'deployment', label: 'Live Deployment', icon: <ArrowRightLeft className="h-[18px] w-[18px]" />, visible: true, group: 'Daily Site' },

    { key: 'subcontracts', label: t('subcontracts'), icon: <ClipboardList className="h-[18px] w-[18px]" />, visible: role !== 'plant', group: 'Work & Material' },
    { key: 'plant', label: t('plant'), icon: <Flame className="h-[18px] w-[18px]" />, visible: true, group: 'Work & Material' },
    { key: 'operations', label: t('operations'), icon: <ClipboardCheck className="h-[18px] w-[18px]" />, visible: true, group: 'Work & Material' },

    { key: 'dashboards', label: t('dashboards'), icon: <TrendingUp className="h-[18px] w-[18px]" />, visible: role === 'owner' || role === 'accountant', group: 'Money & Insights' },
    { key: 'reports', label: 'Reports & PDFs', icon: <FileText className="h-[18px] w-[18px]" />, visible: role === 'owner' || role === 'accountant' || role === 'plant' || role === 'store', group: 'Money & Insights' },
    { key: 'paymentRun', label: t('paymentRun'), icon: <Banknote className="h-[18px] w-[18px]" />, visible: role === 'owner' || role === 'accountant', group: 'Money & Insights' },
    { key: 'ledgers', label: t('ledgers'), icon: <BookOpen className="h-[18px] w-[18px]" />, visible: true, group: 'Money & Insights' },

    { key: 'opening', label: t('opening'), icon: <Scale className="h-[18px] w-[18px]" />, visible: role === 'owner' || role === 'accountant', group: 'Setup & Admin' },
    { key: 'masters', label: t('masters'), icon: <Database className="h-[18px] w-[18px]" />, visible: true, group: 'Setup & Admin' },
    { key: 'import', label: t('importExcel'), icon: <Upload className="h-[18px] w-[18px]" />, visible: role === 'owner' || role === 'accountant', group: 'Setup & Admin' },
    {
      key: 'settings',
      label: t('settings'),
      icon: <Settings className="h-[18px] w-[18px]" />,
      badge: openAlertsCount > 0 ? openAlertsCount : undefined,
      visible: true,
      group: 'Setup & Admin',
    },
  ];

  const visibleNav = navItems.filter((n) => n.visible);
  const groups = ['Daily Site', 'Work & Material', 'Money & Insights', 'Setup & Admin'];

  // Mobile bottom bar: 4 high-frequency screens + "More" sheet giving access to 100% of modules!
  const mobileQuickKeys: RouteKey[] = ['home', 'cashbook', 'fleet', 'plant'];
  const mobileQuick = mobileQuickKeys
    .map((k) => visibleNav.find((n) => n.key === k))
    .filter((x): x is NavItem => Boolean(x));

  const go = (r: RouteKey) => {
    setRoute(r);
    setMoreOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const roleInitial = (profile?.name || 'U').trim().charAt(0).toUpperCase();

  return (
    <div className="flex min-h-screen flex-col bg-[#f5f6f8] lg:flex-row">
      {/* Desktop Obsidian Sidebar */}
      <aside className="no-print sticky top-0 hidden h-screen w-[252px] shrink-0 flex-col bg-[#0b1220] text-slate-300 shadow-xl lg:flex">
        {/* Brand Header */}
        <div className="flex items-center gap-3 border-b border-white/[0.07] px-4 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-400 to-orange-600 text-white shadow-lg shadow-orange-600/25">
            <HardHat className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-bold tracking-tight text-white">
              {settings.companyName || t('appName')}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span className="capitalize">{profile?.role}</span>
            </div>
          </div>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {groups.map((group) => {
            const items = visibleNav.filter((i) => i.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <div className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-[0.09em] text-slate-500">
                  {group}
                </div>
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const active = route === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => go(item.key)}
                        className={`group relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium transition-all duration-150 ${
                          active
                            ? 'bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-md shadow-orange-600/25'
                            : 'text-slate-300/90 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <span className={active ? 'text-white' : 'text-slate-400 group-hover:text-orange-400'}>
                            {item.icon}
                          </span>
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.badge ? (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                              active ? 'bg-white text-orange-700' : 'bg-rose-500 text-white'
                            }`}
                          >
                            {item.badge}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="space-y-2 border-t border-white/[0.07] p-3">
          <div className="flex items-center gap-2.5 rounded-xl bg-white/[0.04] px-2.5 py-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-700 text-xs font-bold text-orange-300">
              {roleInitial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-white">{profile?.name}</div>
              <div className="truncate text-[10px] text-slate-400">{profile?.email}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => switchLang(lang === 'en' ? 'hi' : 'en')}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/10"
            >
              <Languages className="h-3.5 w-3.5" />
              {lang === 'en' ? 'हिन्दी' : 'English'}
            </button>
            <button
              type="button"
              onClick={signOut}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" />
              {t('signOut')}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className={`flex min-w-0 flex-1 flex-col ${tourActive ? 'pt-9' : ''}`}>
        {/* Elevated Glass Top Command Bar */}
        <header className="no-print sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-orange-600 text-white shadow-sm lg:hidden">
                <HardHat className="h-4 w-4" />
              </div>
              <select
                aria-label={t('project')}
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="max-w-[165px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm transition hover:border-slate-300 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/15 sm:max-w-[260px] sm:text-[13px]"
              >
                <option value="">{t('allProjects')}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-white hover:text-slate-900"
                title="Search (Ctrl+K)"
              >
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <span className="hidden md:inline">Search</span>
                <kbd className="hidden rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-400 md:inline">
                  Ctrl+K
                </kbd>
              </button>

              {!tourActive && (
                <button
                  type="button"
                  onClick={() => startTour(0)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
                  title="Start interactive guided tour (sample data only)"
                >
                  <Compass className="h-3.5 w-3.5 text-orange-500" />
                  <span className="hidden md:inline">Tour</span>
                </button>
              )}

              {(role === 'owner' || role === 'accountant') && (
                <button
                  type="button"
                  onClick={() => setBinderOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-2.5 text-xs font-semibold text-orange-700 transition hover:bg-orange-100"
                  title="Printable Site Audit Binder (PDF)"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Binder PDF</span>
                </button>
              )}

              {/* Sync Pill */}
              <div
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold ring-1 ring-inset ${
                  !isOnline
                    ? 'bg-amber-50 text-amber-800 ring-amber-200'
                    : hasPendingWrites
                      ? 'bg-sky-50 text-sky-800 ring-sky-200'
                      : 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                }`}
              >
                {!isOnline ? (
                  <>
                    <WifiOff className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t('offline')}</span>
                  </>
                ) : hasPendingWrites ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span className="hidden sm:inline">{t('pendingSync')}</span>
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
                  className="inline-flex h-8 items-center gap-1 rounded-xl bg-slate-900 px-2.5 text-[11px] font-semibold text-white shadow-sm transition hover:bg-slate-800"
                >
                  <Download className="h-3 w-3" />
                  <span className="hidden sm:inline">Install</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => switchLang(lang === 'en' ? 'hi' : 'en')}
                className="inline-flex h-8 items-center rounded-xl border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 lg:hidden"
              >
                {lang === 'en' ? 'हिं' : 'EN'}
              </button>
            </div>
          </div>

          {settings.lockedUntilDate && (
            <div className="flex items-center gap-2 border-t border-amber-200/80 bg-amber-50 px-4 py-1 text-[11px] font-medium text-amber-900">
              <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>
                {t('periodLocked')} <b>{formatDDMMYYYY(settings.lockedUntilDate)}</b>
                {role === 'owner' ? ' (Owner override audited)' : ''}
              </span>
            </div>
          )}

          {truncatedCols.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/80 bg-amber-50 px-4 py-1.5 text-[11px] font-medium text-amber-900">
              <span>
                Cap reached: {truncatedCols.map((c) => `${c.key} (${c.limit}+)`).join(', ')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {truncatedCols.slice(0, 3).map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => loadMore(c.key)}
                    className="rounded-lg bg-amber-600 px-2.5 py-0.5 text-[10px] font-bold text-white hover:bg-amber-700"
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
        <main key={route} className="animate-page mx-auto w-full max-w-[1220px] flex-1 px-3 py-5 pb-24 sm:px-6 lg:pb-10">
          {children}
        </main>

        {/* Mobile Bottom Navigation (4 quick tabs + ALL-modules More Drawer!) */}
        <nav className="no-print fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200/90 bg-white/95 px-1.5 pb-[env(safe-area-inset-bottom)] pt-1 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] backdrop-blur-md lg:hidden">
          <div className="grid grid-cols-5">
            {mobileQuick.map((item) => {
              const active = route === item.key && !moreOpen;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => go(item.key)}
                  className={`relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                    active ? 'text-orange-600' : 'text-slate-500'
                  }`}
                >
                  <span className={`rounded-lg px-2.5 py-0.5 ${active ? 'bg-orange-50' : ''}`}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className={`relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                moreOpen ? 'text-orange-600' : 'text-slate-500'
              }`}
            >
              <span className="rounded-lg px-2.5 py-0.5">
                <LayoutGrid className="h-[18px] w-[18px]" />
              </span>
              <span>More</span>
              {openAlertsCount > 0 && (
                <span className="absolute right-3 top-0.5 h-4 min-w-[16px] rounded-full bg-rose-500 px-1 text-center text-[9px] font-bold leading-4 text-white">
                  {openAlertsCount}
                </span>
              )}
            </button>
          </div>
        </nav>

        {/* Mobile All-Modules Drawer */}
        {moreOpen && (
          <div
            className="fixed inset-0 z-50 flex items-end bg-slate-900/60 backdrop-blur-xs lg:hidden"
            onClick={() => setMoreOpen(false)}
          >
            <div
              className="max-h-[82vh] w-full overflow-y-auto rounded-t-3xl bg-white p-4 pb-8 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">All Modules</h2>
                  <p className="text-xs text-slate-500">
                    {profile?.name} · <span className="capitalize">{profile?.role}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  className="rounded-xl bg-slate-100 p-2 text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {visibleNav.map((item) => {
                  const active = route === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => go(item.key)}
                      className={`relative flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-center text-[11px] font-semibold transition ${
                        active
                          ? 'border-orange-300 bg-orange-50 text-orange-700'
                          : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-white'
                      }`}
                    >
                      {item.icon}
                      <span className="line-clamp-2 leading-tight">{item.label}</span>
                      {item.badge ? (
                        <span className="absolute right-1.5 top-1.5 h-4 min-w-[16px] rounded-full bg-rose-500 px-1 text-[9px] font-bold leading-4 text-white">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              {!tourActive && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    startTour(0);
                  }}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-orange-200 bg-orange-50 py-2.5 text-sm font-semibold text-orange-700"
                >
                  <Compass className="h-4 w-4" />
                  Take Interactive Tour (Sample Data)
                </button>
              )}
              <button
                type="button"
                onClick={signOut}
                className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-sm font-semibold text-rose-700"
              >
                <LogOut className="h-4 w-4" />
                {t('signOut')}
              </button>
            </div>
          </div>
        )}
      </div>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} onNavigate={go} />
      <SiteBinderModal open={binderOpen} onClose={() => setBinderOpen(false)} />
    </div>
  );
}
