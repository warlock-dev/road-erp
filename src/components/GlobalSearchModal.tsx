import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, ArrowRight } from 'lucide-react';
import { ALL_LAZY_KEYS, useApp } from '../context/AppContext';
import { formatINR } from '../lib/money';
import { formatDDMMYYYY } from '../lib/dates';
import type { RouteKey } from './Layout';

interface SearchResult {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  route: RouteKey;
}

export function GlobalSearchModal({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (r: RouteKey) => void;
}) {
  const {
    projects,
    parties,
    assets,
    cashEntries,
    subcontracts,
    procurements,
    fuelPurchases,
    ensureLoaded,
  } = useApp();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      ensureLoaded(ALL_LAZY_KEYS);
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open, ensureLoaded]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const out: SearchResult[] = [];

    for (const p of projects) {
      if (p.deleted) continue;
      if (p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q) || (p.workOrderNo || '').toLowerCase().includes(q)) {
        out.push({ id: `pr_${p.id}`, group: 'Project', title: p.name, subtitle: `${p.code}${p.workOrderNo ? ` · WO: ${p.workOrderNo}` : ''}`, route: 'dashboards' });
      }
    }
    for (const p of parties) {
      if (p.deleted) continue;
      if (p.name.toLowerCase().includes(q) || (p.phone || '').includes(q) || p.type.toLowerCase().includes(q)) {
        out.push({ id: `pt_${p.id}`, group: 'Party', title: p.name, subtitle: `${p.type}${p.phone ? ` · ${p.phone}` : ''}`, route: 'ledgers' });
      }
    }
    for (const a of assets) {
      if (a.deleted) continue;
      if (a.name.toLowerCase().includes(q) || a.code.toLowerCase().includes(q) || a.type.toLowerCase().includes(q)) {
        out.push({ id: `as_${a.id}`, group: 'Vehicle / Machine', title: `${a.name} (${a.code})`, subtitle: `${a.type} · ${a.ownership}`, route: 'fleet' });
      }
    }
    for (const sc of subcontracts) {
      if (sc.deleted) continue;
      const scParty = parties.find((p) => p.id === sc.partyId)?.name || '';
      if (scParty.toLowerCase().includes(q) || sc.description.toLowerCase().includes(q) || sc.workType.toLowerCase().includes(q)) {
        out.push({ id: `sc_${sc.id}`, group: 'Subcontract', title: `${scParty || 'Subcontractor'} — ${sc.workType}`, subtitle: sc.description, route: 'subcontracts' });
      }
    }
    for (const p of procurements) {
      const ch = p.challanOrRstNo || '';
      if (
        ch.toLowerCase().includes(q) ||
        (p.vehicleCode || '').toLowerCase().includes(q) ||
        (p.materialName || '').toLowerCase().includes(q) ||
        (p.partyName || '').toLowerCase().includes(q)
      ) {
        out.push({
          id: `po_${p.id}`,
          group: 'Challan / Weighbridge',
          title: `Challan ${ch || '—'} · ${p.materialName || 'Material'}`,
          subtitle: `${formatDDMMYYYY(p.date)} · ${p.partyName || ''} · ${p.vehicleCode || ''} · ${formatINR(p.amountPaise)}`,
          route: 'plant',
        });
      }
    }
    for (const f of fuelPurchases) {
      if ((f.slipNo || '').toLowerCase().includes(q) || (f.pumpName || '').toLowerCase().includes(q)) {
        out.push({
          id: `fp_${f.id}`,
          group: 'Diesel Slip',
          title: `Slip ${f.slipNo || '—'} · ${f.pumpName || 'Pump'}`,
          subtitle: `${formatDDMMYYYY(f.date)} · ${(f.qtyMl / 1000).toFixed(1)} L · ${formatINR(f.amountPaise)}`,
          route: 'fleet',
        });
      }
    }
    for (const c of cashEntries) {
      if (c.deleted) continue;
      const cParty = c.partyId ? parties.find((p) => p.id === c.partyId)?.name || '' : '';
      if (c.particular.toLowerCase().includes(q) || cParty.toLowerCase().includes(q)) {
        out.push({
          id: `ce_${c.id}`,
          group: 'Cash Entry',
          title: `${c.particular.slice(0, 60)}`,
          subtitle: `${formatDDMMYYYY(c.date)} · ${c.entryType} · ${formatINR(c.amountPaise)}`,
          route: 'cashbook',
        });
      }
    }

    return out.slice(0, 40);
  }, [query, projects, parties, assets, subcontracts, procurements, fuelPurchases, cashEntries]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/60 p-4 pt-16 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
          <Search className="h-5 w-5 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search party, vehicle (0963), challan, slip, work order, cash note..."
            className="w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {query.trim().length < 2 ? (
            <p className="px-3 py-8 text-center text-xs text-slate-400">
              Type at least 2 characters — scans projects, parties, vehicles, challans, slips, subcontracts &amp; cashbook.
            </p>
          ) : results.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-slate-500">
              No matches found for &ldquo;{query}&rdquo;.
            </p>
          ) : (
            <div className="space-y-1">
              {results.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    onNavigate(r.route);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition hover:bg-orange-50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                        {r.group}
                      </span>
                      <span className="truncate text-sm font-semibold text-slate-900">{r.title}</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-500">{r.subtitle}</div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
