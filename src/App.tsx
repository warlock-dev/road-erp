import { useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { I18nProvider } from './lib/i18n';
import { Layout, type RouteKey } from './components/Layout';
import { LoginScreen } from './screens/LoginScreen';
import { HomeScreen } from './screens/HomeScreen';
import { CashbookScreen } from './screens/CashbookScreen';
import { LedgersScreen } from './screens/LedgersScreen';
import { SubcontractsScreen } from './screens/SubcontractsScreen';
import { AttendanceScreen } from './screens/AttendanceScreen';
import { PaymentRunScreen } from './screens/PaymentRunScreen';
import { FleetScreen } from './screens/FleetScreen';
import { PlantScreen } from './screens/PlantScreen';
import { OperationsScreen } from './screens/OperationsScreen';
import { DashboardsScreen } from './screens/DashboardsScreen';
import { OpeningBalancesScreen } from './screens/OpeningBalancesScreen';
import { MastersScreen } from './screens/MastersScreen';
import { ImportScreen } from './screens/ImportScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { Clock, LogOut, RefreshCw } from 'lucide-react';

function AppShell() {
  const { authUser, profile, authLoading, authError, configured, signOut, refreshProfile } = useApp();
  const [route, setRoute] = useState<RouteKey>('home');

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
    <Layout route={route} setRoute={setRoute}>
      {route === 'home' && <HomeScreen setRoute={setRoute} />}
      {route === 'cashbook' && <CashbookScreen />}
      {route === 'subcontracts' && <SubcontractsScreen />}
      {route === 'attendance' && <AttendanceScreen />}
      {route === 'paymentRun' && <PaymentRunScreen />}
      {route === 'fleet' && <FleetScreen />}
      {route === 'plant' && <PlantScreen />}
      {route === 'operations' && <OperationsScreen />}
      {route === 'dashboards' && <DashboardsScreen setRoute={setRoute} />}
      {route === 'ledgers' && <LedgersScreen />}
      {route === 'opening' && <OpeningBalancesScreen />}
      {route === 'masters' && <MastersScreen />}
      {route === 'import' && <ImportScreen />}
      {route === 'settings' && <SettingsScreen />}
    </Layout>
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
