import { useEffect, useState } from 'react';
import {
  FileText,
  Download,
  FileDown,
  Wallet,
  BookOpen,
  Fuel,
  Truck,
  Package,
  Flame,
  ClipboardList,
  Users,
  Receipt,
  ArrowLeftRight,
  ClipboardCheck,
  Building2,
} from 'lucide-react';
import { ALL_LAZY_KEYS, useApp } from '../context/AppContext';
import { todayISO } from '../lib/dates';
import {
  exportAttendanceReport,
  exportBillingReport,
  exportCashbookReport,
  exportCementReport,
  exportDieselReport,
  exportDispatchReport,
  exportDprClaimsReport,
  exportHmpReport,
  exportMachinesReport,
  exportPartywiseReport,
  exportProcurementReport,
  exportRentReport,
  exportStockTransfersReport,
  exportSubcontractsReport,
  type ExportFilter,
} from '../lib/categoryExports';
import { SiteBinderModal } from '../components/SiteBinderModal';

export function ReportsScreen() {
  const app = useApp();
  const today = todayISO();
  const [projectId, setProjectId] = useState(app.selectedProjectId || '');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState(today);
  const [binderOpen, setBinderOpen] = useState(false);

  useEffect(() => {
    app.ensureLoaded(ALL_LAZY_KEYS);
  }, []);

  const filter: ExportFilter = {
    companyName: app.settings.companyName,
    projectLabel: projectId
      ? app.projects.find((p) => p.id === projectId)?.name || 'Project'
      : 'All Projects',
    projectId,
    fromDate,
    toDate,
  };

  const monthStart = `${today.slice(0, 7)}-01`;
  const fyM = app.settings.fyStartMonth || 4;
  const fyStart = `${Number(today.slice(5, 7)) >= fyM ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1}-${String(fyM).padStart(2, '0')}-01`;

  const cards = [
    {
      title: 'Cashbook',
      desc: 'Inflows, outflows, modes & holders',
      icon: <Wallet className="h-5 w-5 text-orange-600" />,
      count: `${app.cashEntries.length} rows`,
      run: (fmt: 'pdf' | 'excel') => exportCashbookReport(fmt, filter, app.cashEntries, app.cashHolders, app.parties),
    },
    {
      title: 'Party-Wise Balances',
      desc: 'All suppliers, subcontractors & staff',
      icon: <BookOpen className="h-5 w-5 text-sky-600" />,
      count: `${app.parties.length} parties`,
      run: (fmt: 'pdf' | 'excel') => exportPartywiseReport(fmt, filter, app.parties, app.getPartyBalancePaise),
    },
    {
      title: 'Diesel & Fuel',
      desc: 'Pump purchases, slips & tank stock',
      icon: <Fuel className="h-5 w-5 text-amber-600" />,
      count: `${app.fuelPurchases.length} slips`,
      run: (fmt: 'pdf' | 'excel') => exportDieselReport(fmt, filter, app.fuelPurchases, app.machineLogs),
    },
    {
      title: 'Machines / JCB / Fiori',
      desc: 'Open/close meter, HH:MM, diesel & hire',
      icon: <Truck className="h-5 w-5 text-slate-700" />,
      count: `${app.machineLogs.length} logs`,
      run: (fmt: 'pdf' | 'excel') => exportMachinesReport(fmt, filter, app.machineLogs),
    },
    {
      title: 'Cement & Fiori Check',
      desc: 'Bought, issued, returned & Fiori bags',
      icon: <Package className="h-5 w-5 text-emerald-700" />,
      count: 'Full reconciliation',
      run: (fmt: 'pdf' | 'excel') => exportCementReport(fmt, filter, app.procurements, app.subcontractEntries, app.machineLogs, app.parties),
    },
    {
      title: 'Crusher / Procurement',
      desc: 'Gross/tare/net kg, challans & rates',
      icon: <Package className="h-5 w-5 text-indigo-600" />,
      count: `${app.procurements.length} slips`,
      run: (fmt: 'pdf' | 'excel') => exportProcurementReport(fmt, filter, app.procurements),
    },
    {
      title: 'Bitumen & HMP Plant',
      desc: 'Drums open/rec/used/physical & mix kg',
      icon: <Flame className="h-5 w-5 text-rose-600" />,
      count: `${app.hmpLogs.length} logs`,
      run: (fmt: 'pdf' | 'excel') => exportHmpReport(fmt, filter, app.hmpLogs),
    },
    {
      title: 'Hot Mix Dispatch Trips',
      desc: 'Truck trips, mix type & length laid',
      icon: <Truck className="h-5 w-5 text-orange-700" />,
      count: `${app.dispatchTrips.length} trips`,
      run: (fmt: 'pdf' | 'excel') => exportDispatchReport(fmt, filter, app.dispatchTrips),
    },
    {
      title: 'Subcontractors',
      desc: 'Work orders, earned, paid & paid-ahead',
      icon: <ClipboardList className="h-5 w-5 text-purple-600" />,
      count: `${app.subcontracts.length} WOs`,
      run: (fmt: 'pdf' | 'excel') => exportSubcontractsReport(fmt, filter, app.subcontracts, app.subcontractEntries, app.partyLedger, app.parties),
    },
    {
      title: 'Attendance & Khoraki',
      desc: 'Own staff P/H/A, wages & daily khoraki',
      icon: <Users className="h-5 w-5 text-teal-600" />,
      count: `${app.attendance.length} rows`,
      run: (fmt: 'pdf' | 'excel') => exportAttendanceReport(fmt, filter, app.attendance),
    },
    {
      title: 'RA Billing & Retention',
      desc: 'Gross, TDS, GST-TDS, Cess & pending',
      icon: <Receipt className="h-5 w-5 text-emerald-600" />,
      count: `${app.raBills.length} bills`,
      run: (fmt: 'pdf' | 'excel') => exportBillingReport(fmt, filter, app.raBills, app.projects),
    },
    {
      title: 'Stock & Transfers',
      desc: 'Inter-site materials & shuttering status',
      icon: <ArrowLeftRight className="h-5 w-5 text-sky-700" />,
      count: `${app.siteTransfers.length} transfers`,
      run: (fmt: 'pdf' | 'excel') => exportStockTransfersReport(fmt, filter, app.siteTransfers, app.stockMovements, app.materials),
    },
    {
      title: 'DPR, BOQ & Extra Claims',
      desc: 'Daily progress lengths & non-BOQ claims',
      icon: <ClipboardCheck className="h-5 w-5 text-slate-600" />,
      count: `${app.dprEntries.length + app.extraClaims.length} rows`,
      run: (fmt: 'pdf' | 'excel') => exportDprClaimsReport(fmt, filter, app.dprEntries, app.boqItems, app.extraClaims),
    },
    {
      title: 'Rent & Overheads',
      desc: 'Plant land, room, godown & canteen dues',
      icon: <Building2 className="h-5 w-5 text-amber-700" />,
      count: `${app.rentDues.length} dues`,
      run: (fmt: 'pdf' | 'excel') => exportRentReport(fmt, filter, app.rentDues, app.parties),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Reports &amp; PDF Export Center</h1>
          <p className="text-xs text-slate-500">
            One-click PDF &amp; Excel exports for every single category — from Diesel to Cashbook to Cement to Party-Wise!
          </p>
        </div>
        <button type="button" onClick={() => setBinderOpen(true)} className="btn-primary">
          <FileDown className="h-4 w-4" /> Full Combined Site Binder PDF
        </button>
      </div>

      {/* Shared Date & Project Filter */}
      <div className="card space-y-2.5 p-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="input-field text-xs">
            <option value="">All Projects</option>
            {app.projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="input-field text-xs" />
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="input-field text-xs" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn-secondary !px-2.5 !py-1 !text-[11px]" onClick={() => { setFromDate(today); setToDate(today); }}>Today</button>
          <button type="button" className="btn-secondary !px-2.5 !py-1 !text-[11px]" onClick={() => { setFromDate(monthStart); setToDate(today); }}>This Month</button>
          <button type="button" className="btn-secondary !px-2.5 !py-1 !text-[11px]" onClick={() => { setFromDate(fyStart); setToDate(today); }}>This FY</button>
          <button type="button" className="btn-secondary !px-2.5 !py-1 !text-[11px]" onClick={() => { setFromDate(''); setToDate(today); }}>All Dates</button>
        </div>
      </div>

      {/* Category Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <div key={c.title} className="card flex flex-col justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-slate-100 p-2.5">{c.icon}</div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900">{c.title}</h2>
                <p className="text-[11px] text-slate-500">{c.desc}</p>
                <p className="mt-0.5 text-[10px] font-semibold text-slate-400">{c.count}</p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => c.run('pdf')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                <FileText className="h-3.5 w-3.5" /> PDF
              </button>
              <button
                type="button"
                onClick={() => c.run('excel')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> Excel
              </button>
            </div>
          </div>
        ))}
      </div>

      <SiteBinderModal open={binderOpen} onClose={() => setBinderOpen(false)} />
    </div>
  );
}
