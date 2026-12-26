import { lazy, Suspense, useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { TourProvider, useTour } from './context/TourContext';
import { TourDock } from './components/TourDock';
import { I18nProvider } from './lib/i18n';
import { Layout, type RouteKey } from './components/Layout';
import { LoginScreen } from './screens/LoginScreen';
import { Clock, LogOut, RefreshCw } from 'lucide-react';

// Tier 2.1: Route-level code splitting so mobile 2G/3G loads stay fast!
const HomeScreen = lazy(() => import('./screens/HomeScreen').then((m) => ({ default: m.HomeScreen })));
const CashbookScreen = lazy(() => import('./screens/CashbookScreen').then((m) => ({ default: m.CashbookScreen })));
const LedgersScreen = lazy(() => import('./screens/LedgersScreen').then((m) => ({ default: m.LedgersScreen })));
const SubcontractsScreen = lazy(() => import('./screens/SubcontractsScreen').then((m) => ({ default: m.SubcontractsScreen })));
const AttendanceScreen = lazy(() => import('./screens/AttendanceScreen').then((m) => ({ default: m.AttendanceScreen })));
const DeploymentScreen = lazy(() => import('./screens/DeploymentScreen').then((m) => ({ default: m.DeploymentScreen })));
const PaymentRunScreen = lazy(() => import('./screens/PaymentRunScreen').then((m) => ({ default: m.PaymentRunScreen })));
const FleetScreen = lazy(() => import('./screens/FleetScreen').then((m) => ({ default: m.FleetScreen })));
const PlantScreen = lazy(() => import('./screens/PlantScreen').then((m) => ({ default: m.PlantScreen })));
const OperationsScreen = lazy(() => import('./screens/OperationsScreen').then((m) => ({ default: m.OperationsScreen })));
const DashboardsScreen = lazy(() => import('./screens/DashboardsScreen').then((m) => ({ default: m.DashboardsScreen })));
const ReportsScreen = lazy(() => import('./screens/ReportsScreen').then((m) => ({ default: m.ReportsScreen })));
const OpeningBalancesScreen = lazy(() => import('./screens/OpeningBalancesScreen').then((m) => ({ default: m.OpeningBalancesScreen })));
const MastersScreen = lazy(() => import('./screens/MastersScreen').then((m) => ({ default: m.MastersScreen })));
const ImportScreen = lazy(() => import('./screens/ImportScreen').then((m) => ({ default: m.ImportScreen })));
const SettingsScreen = lazy(() => import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen })));

function ScreenLoader() {
  return (
    <div className="flex min-h-[240px] items-center justify-center text-sm font-medium text-slate-400">
      Loading screen...
    </div>
  );
}

function TourDataBridge() {
  const { setTourOverride } = useApp();
  const { tourActive, tourData } = useTour();
  useEffect(() => {
    setTourOverride(tourActive && tourData ? tourData : null);
  }, [tourActive, tourData, setTourOverride]);
  return null;
}

function AppShell() {
  const { authUser, profile, authLoading, authError, configured, signOut, refreshProfile, setActiveRoute } = useApp();
  const [route, setRoute] = useState<RouteKey>('home');

  useEffect(() => {
    setActiveRoute(route);
  }, [route, setActiveRoute]);

  if (!configured) {
    return <LoginScreen />;
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-medium text-slate-500">
        Loading Road ERP...
      </div>
    );
  }

  if (!authUser) {
    return <LoginScreen authError={authError} />;
  }

  if (!profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="card max-w-md space-y-3 text-center">
          <p className="text-sm text-rose-700">{authError || 'Loading user profile...'}</p>
          <div className="flex justify-center gap-2">
            <button type="button" onClick={refreshProfile} className="btn-primary">
              <RefreshCw className="h-4 w-4" />
              Retry
            </button>
            <button type="button" onClick={signOut} className="btn-secondary">
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile.active) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-900 p-4">
        <div className="w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-2xl">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
            <Clock className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">Waiting for Owner Activation</h1>
          <p className="mt-2 text-sm text-slate-600">
            Account <b>{profile.email}</b> is registered. Ask the Owner to open{' '}
            <b>Settings → Users &amp; Roles</b>, assign your role &amp; projects, and click{' '}
            <b>Activate</b>.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <button type="button" onClick={refreshProfile} className="btn-primary">
              <RefreshCw className="h-4 w-4" />
              Check Status
            </button>
            <button type="button" onClick={signOut} className="btn-secondary">
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <TourProvider uid={profile.uid} onNavigate={setRoute}>
      <TourDataBridge />
      <Layout route={route} setRoute={setRoute}>
        <Suspense fallback={<ScreenLoader />}>
          {route === 'home' && <HomeScreen setRoute={setRoute} />}
          {route === 'cashbook' && <CashbookScreen />}
          {route === 'subcontracts' && <SubcontractsScreen />}
          {route === 'attendance' && <AttendanceScreen />}
          {route === 'deployment' && <DeploymentScreen />}
          {route === 'paymentRun' && <PaymentRunScreen />}
          {route === 'fleet' && <FleetScreen />}
          {route === 'plant' && <PlantScreen />}
          {route === 'operations' && <OperationsScreen />}
          {route === 'dashboards' && <DashboardsScreen setRoute={setRoute} />}
          {route === 'reports' && <ReportsScreen />}
          {route === 'ledgers' && <LedgersScreen />}
          {route === 'opening' && <OpeningBalancesScreen />}
          {route === 'masters' && <MastersScreen />}
          {route === 'import' && <ImportScreen />}
          {route === 'settings' && <SettingsScreen />}
        </Suspense>
      </Layout>
      <TourDock />
    </TourProvider>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </I18nProvider>
  );
}
