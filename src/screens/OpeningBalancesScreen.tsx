import { useState } from 'react';
import { Save, Download, CheckCircle2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, fromPaise, parseStrictRupeeInput } from '../lib/money';
import { todayISO } from '../lib/dates';
import {
  saveHolderOpeningBalance,
  savePartyOpeningBalance,
} from '../lib/firestoreService';
import { exportToExcel } from '../lib/excel';

export function OpeningBalancesScreen() {
  const { profile, settings, cashHolders, parties } = useApp();
  const { t } = useI18n();
  const [cutoffDate, setCutoffDate] = useState(todayISO());
  const [holderInputs, setHolderInputs] = useState<Record<string, string>>({});
  const [partyInputs, setPartyInputs] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');
  const [msg, setMsg] = useState('');

  const canEdit = profile?.role === 'owner' || profile?.role === 'accountant';

  const handleSaveHolder = async (holderId: string) => {
    if (!profile) return;
    const holder = cashHolders.find((h) => h.id === holderId);
    if (!holder) return;
    const raw = holderInputs[holderId] ?? String(fromPaise(holder.openingPaise));
    const parsed = parseStrictRupeeInput(raw);
    if (!parsed.valid) {
      window.alert('Enter a valid amount (max 2 decimals).');
      return;
    }
    setBusyId(holderId);
    try {
      await saveHolderOpeningBalance(profile, holder, parsed.paise, cutoffDate);
      setMsg(`Saved opening balance for ${holder.name}: ${formatINR(parsed.paise)}`);
      setTimeout(() => setMsg(''), 3000);
    } finally {
      setBusyId('');
    }
  };

  const handleSaveParty = async (partyId: string) => {
    if (!profile) return;
    const party = parties.find((p) => p.id === partyId);
    if (!party) return;
    const raw = partyInputs[partyId] ?? String(fromPaise(party.openingBalancePaise));
    const parsed = parseStrictRupeeInput(raw);
    if (!parsed.valid) {
      window.alert('Enter a valid amount (negative = advance paid ahead).');
      return;
    }
    setBusyId(partyId);
    try {
      await savePartyOpeningBalance(profile, settings, party, parsed.paise, cutoffDate);
      setMsg(`Saved opening balance for ${party.name}: ${formatINR(parsed.paise)}`);
      setTimeout(() => setMsg(''), 3000);
    } finally {
      setBusyId('');
    }
  };

  const handleExport = () => {
    exportToExcel(`opening-balances-${cutoffDate}.xlsx`, [
      {
        name: 'Cash Holders',
        rows: cashHolders.map((h) => ({
          Holder: h.name,
          OpeningDate: h.openingDate,
          Opening_INR: fromPaise(h.openingPaise),
        })),
      },
      {
        name: 'Parties & People',
        rows: parties.map((p) => ({
          Party: p.name,
          Type: p.type,
          OpeningDate: p.openingDate,
          Opening_INR: fromPaise(p.openingBalancePaise),
          Note: p.openingBalancePaise < 0 ? 'Paid ahead (advance)' : 'We owe',
        })),
      },
    ]);
  };

  const totalHolderOpen = cashHolders.reduce((s, h) => s + (h.openingPaise || 0), 0);
  const totalPartyOpen = parties.reduce((s, p) => s + (p.openingBalancePaise || 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('openingBalance')}</h1>
          <p className="text-xs text-slate-500">
            Set verified opening balances as on one fixed cut-off date before live use.
          </p>
        </div>
        <button type="button" onClick={handleExport} className="btn-secondary">
          <Download className="h-4 w-4" />
          {t('exportExcel')}
        </button>
      </div>

      <div className="card flex flex-wrap items-center gap-4">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Cut-off Date / प्रारंभिक तारीख
          </label>
          <input
            type="date"
            value={cutoffDate}
            onChange={(e) => setCutoffDate(e.target.value)}
            className="input-field"
          />
        </div>
        <div className="text-xs text-slate-600">
          <div>
            Total Opening Cash: <b>{formatINR(totalHolderOpen)}</b>
          </div>
          <div>
            Net Opening Party Due: <b>{formatINR(totalPartyOpen)}</b>{' '}
            <span className="text-slate-400">(positive = we owe, negative = advance paid ahead)</span>
          </div>
        </div>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          {msg}
        </div>
      )}

      {/* Cash Holders Opening */}
      <div className="card overflow-hidden p-0">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-800">
          Cash Holders ({cashHolders.length})
        </div>
        {cashHolders.length === 0 ? (
          <div className="p-6 text-sm text-slate-400">Add cash holders in Masters first.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {cashHolders.map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">{h.name}</div>
                  <div className="text-[11px] text-slate-400">
                    Current saved: {formatINR(h.openingPaise)} {h.openingDate ? `(${h.openingDate})` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={!canEdit}
                    value={holderInputs[h.id] ?? String(fromPaise(h.openingPaise))}
                    onChange={(e) => setHolderInputs((p) => ({ ...p, [h.id]: e.target.value }))}
                    className="input-field w-36 text-right font-semibold"
                  />
                  {canEdit && (
                    <button
                      type="button"
                      disabled={busyId === h.id}
                      onClick={() => handleSaveHolder(h.id)}
                      className="btn-primary py-2"
                    >
                      <Save className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Parties Opening */}
      <div className="card overflow-hidden p-0">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-800">
          Parties &amp; People ({parties.length})
        </div>
        {parties.length === 0 ? (
          <div className="p-6 text-sm text-slate-400">Add parties in Masters or Import from Excel first.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {parties.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">{p.name}</div>
                  <div className="text-[11px] text-slate-400">
                    {t(p.type)} · Current saved: {formatINR(p.openingBalancePaise)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={!canEdit}
                    value={partyInputs[p.id] ?? String(fromPaise(p.openingBalancePaise))}
                    onChange={(e) => setPartyInputs((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    className="input-field w-36 text-right font-semibold"
                  />
                  {canEdit && (
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => handleSaveParty(p.id)}
                      className="btn-primary py-2"
                    >
                      <Save className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
