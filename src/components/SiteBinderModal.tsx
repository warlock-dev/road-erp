import { useEffect, useState } from 'react';
import { FileDown, X } from 'lucide-react';
import { ALL_LAZY_KEYS, useApp } from '../context/AppContext';
import { todayISO } from '../lib/dates';
import { generateSiteBinderPdf, type SiteBinderSections } from '../lib/siteBinderPdf';

function shiftDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

function prevMonthRange(iso: string): { from: string; to: string } {
  const [y, m] = iso.split('-').map(Number);
  const first = new Date(y, m - 2, 1);
  const last = new Date(y, m - 1, 0);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from: fmt(first), to: fmt(last) };
}

function fyStart(iso: string, fyMonth = 4): string {
  const [y, m] = iso.split('-').map(Number);
  const startYear = m >= fyMonth ? y : y - 1;
  return `${startYear}-${String(fyMonth).padStart(2, '0')}-01`;
}

export function SiteBinderModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const app = useApp();
  const today = todayISO();
  const [projectId, setProjectId] = useState(app.selectedProjectId || '');
  const [fromDate, setFromDate] = useState(monthStart(today));
  const [toDate, setToDate] = useState(today);
  const [sections, setSections] = useState<SiteBinderSections>({
    cash: true,
    parties: true,
    subcontracts: true,
    fleet: true,
    procurement: true,
    billing: true,
    alerts: true,
  });

  useEffect(() => {
    if (open) {
      app.ensureLoaded(ALL_LAZY_KEYS);
      setProjectId(app.selectedProjectId || '');
    }
  }, [open]);

  if (!open) return null;

  const toggle = (k: keyof SiteBinderSections) =>
    setSections((prev) => ({ ...prev, [k]: !prev[k] }));

  const handleGenerate = () => {
    const projectLabel = projectId
      ? app.projects.find((p) => p.id === projectId)?.name || 'Project'
      : 'All Projects';
    generateSiteBinderPdf({
      companyName: app.settings.companyName,
      projectLabel,
      projectId,
      fromDate,
      toDate,
      sections,
      projects: app.projects,
      parties: app.parties,
      assets: app.assets,
      cashHolders: app.cashHolders,
      cashEntries: app.cashEntries,
      partyLedger: app.partyLedger,
      subcontracts: app.subcontracts,
      subcontractEntries: app.subcontractEntries,
      fuelPurchases: app.fuelPurchases,
      machineLogs: app.machineLogs,
      procurements: app.procurements,
      raBills: app.raBills,
      alerts: app.alerts,
      getHolderBalancePaise: app.getHolderBalancePaise,
      getPartyBalancePaise: app.getPartyBalancePaise,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Printable Site Audit Binder (PDF)</h2>
            <p className="text-xs text-slate-500">Pick ANY date range &amp; site — 100% browser PDF</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="label">Project / Site</label>
            <select className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">All Projects</option>
              {app.projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button type="button" className="btn-secondary !px-2.5 !py-1 !text-[11px]" onClick={() => { setFromDate(today); setToDate(today); }}>Today</button>
            <button type="button" className="btn-secondary !px-2.5 !py-1 !text-[11px]" onClick={() => { setFromDate(shiftDays(today, -6)); setToDate(today); }}>Last 7 Days</button>
            <button type="button" className="btn-secondary !px-2.5 !py-1 !text-[11px]" onClick={() => { setFromDate(monthStart(today)); setToDate(today); }}>This Month</button>
            <button type="button" className="btn-secondary !px-2.5 !py-1 !text-[11px]" onClick={() => { const r = prevMonthRange(today); setFromDate(r.from); setToDate(r.to); }}>Last Month</button>
            <button type="button" className="btn-secondary !px-2.5 !py-1 !text-[11px]" onClick={() => { setFromDate(fyStart(today, app.settings.fyStartMonth)); setToDate(today); }}>This FY</button>
            <button type="button" className="btn-secondary !px-2.5 !py-1 !text-[11px]" onClick={() => { setFromDate(''); setToDate(today); }}>All Time</button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">From Date</label>
              <input type="date" className="input" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <div>
              <label className="label">To Date</label>
              <input type="date" className="input" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
          </div>

          <div>
            <label className="label">Include Sections</label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {(
                [
                  ['cash', 'Cash Summary & Entries'],
                  ['parties', 'Party Balances'],
                  ['subcontracts', 'Subcontractor Works'],
                  ['fleet', 'Fleet P&L & Meter Gaps'],
                  ['procurement', 'Supplier Reconciliation'],
                  ['billing', 'RA Billing & Retention'],
                  ['alerts', 'Open Alerts'],
                ] as Array<[keyof SiteBinderSections, string]>
              ).map(([k, lbl]) => (
                <label key={k} className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 cursor-pointer hover:bg-slate-50">
                  <input type="checkbox" checked={sections[k]} onChange={() => toggle(k)} />
                  <span>{lbl}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="button" className="btn-primary" onClick={handleGenerate}>
              <FileDown className="h-4 w-4" />
              Download Binder PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
