import React, { useState } from 'react';
import { Plus, Trash2, Edit3, Download, Check, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, toPaise, fromPaise } from '../lib/money';
import { newClientId } from '../lib/ids';
import {
  ASSET_TYPES,
  MATERIAL_CATEGORIES,
  PARTY_TYPES,
  type AliasCategory,
  type AliasEntry,
  type Asset,
  type AssetType,
  type CashHolder,
  type Material,
  type MaterialCategory,
  type Party,
  type PartyType,
  type Project,
} from '../lib/schema';
import {
  saveMasterDoc,
  seedAliasSuggestions,
  softDeleteMasterDoc,
} from '../lib/firestoreService';
import { exportToExcel, normalizeVehicleCode } from '../lib/excel';
import { PHASE0_ALIAS_SUGGESTIONS } from '../lib/auditAliases';
import { todayISO } from '../lib/dates';

type MasterTab = 'projects' | 'parties' | 'holders' | 'materials' | 'assets' | 'aliases';

export function MastersScreen() {
  const { profile, projects, parties, cashHolders, materials, assets, aliases } = useApp();
  const { t } = useI18n();
  const [tab, setTab] = useState<MasterTab>('projects');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const canEdit = profile?.role === 'owner' || profile?.role === 'accountant';

  const flash = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 3500);
  };

  // --- Projects state ---
  const [projEdit, setProjEdit] = useState<Project | null>(null);
  const [projName, setProjName] = useState('');
  const [projCode, setProjCode] = useState('');
  const [projWo, setProjWo] = useState('');
  const [projVal, setProjVal] = useState('');
  const [projSites, setProjSites] = useState('');

  // --- Parties state ---
  const [partyEdit, setPartyEdit] = useState<Party | null>(null);
  const [partyName, setPartyName] = useState('');
  const [partyType, setPartyType] = useState<PartyType>('subcontractor');
  const [partyPhone, setPartyPhone] = useState('');
  const [partyGstin, setPartyGstin] = useState('');

  // --- Cash Holders state ---
  const [holderEdit, setHolderEdit] = useState<CashHolder | null>(null);
  const [holderName, setHolderName] = useState('');

  // --- Materials state ---
  const [matEdit, setMatEdit] = useState<Material | null>(null);
  const [matName, setMatName] = useState('');
  const [matCat, setMatCat] = useState<MaterialCategory>('cement');
  const [matUnit, setMatUnit] = useState('bag');
  const [matSpec, setMatSpec] = useState('');
  const [matKg, setMatKg] = useState('');

  // --- Assets state ---
  const [assetEdit, setAssetEdit] = useState<Asset | null>(null);
  const [assetCode, setAssetCode] = useState('');
  const [assetName, setAssetName] = useState('');
  const [assetType, setAssetType] = useState<AssetType>('jcb');
  const [assetOwner, setAssetOwner] = useState<'own' | 'hired'>('own');
  const [assetNorm, setAssetNorm] = useState('');
  const [assetReg, setAssetReg] = useState('');

  // --- Alias state ---
  const [aliasCat, setAliasCat] = useState<AliasCategory>('party');
  const [aliasRaw, setAliasRaw] = useState('');
  const [aliasCanon, setAliasCanon] = useState('');

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !projName.trim()) return;
    setBusy(true);
    try {
      const siteList = projSites
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((name) => {
          const existing = projEdit?.sites.find(
            (st) => st.name.trim().toLowerCase() === name.toLowerCase()
          );
          return { id: existing?.id || newClientId('site'), name };
        });
      const data: Project = {
        ...(projEdit ?? {}),
        id: projEdit?.id || newClientId('prj'),
        name: projName.trim(),
        code: (projCode || projName.slice(0, 6)).trim().toUpperCase(),
        workOrderNo: projWo.trim() || undefined,
        orderValuePaise: projVal.trim() ? toPaise(projVal) : undefined,
        status: projEdit?.status || 'active',
        sites: siteList,
        deleted: false,
        clientCreatedAt: projEdit?.clientCreatedAt || new Date().toISOString(),
      };
      await saveMasterDoc('projects', profile, data, projEdit);
      setProjEdit(null);
      setProjName('');
      setProjCode('');
      setProjWo('');
      setProjVal('');
      setProjSites('');
      flash('Project saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !partyName.trim()) return;
    setBusy(true);
    try {
      const data: Party = {
        ...(partyEdit ?? {}),
        id: partyEdit?.id || newClientId('pty'),
        name: partyName.trim(),
        type: partyType,
        phone: partyPhone.trim() || undefined,
        gstin: partyGstin.trim().toUpperCase() || undefined,
        openingBalancePaise: partyEdit?.openingBalancePaise ?? 0,
        openingDate: partyEdit?.openingDate ?? '',
        projectIds: partyEdit?.projectIds ?? [],
        active: true,
        deleted: false,
        clientCreatedAt: partyEdit?.clientCreatedAt || new Date().toISOString(),
      };
      await saveMasterDoc('parties', profile, data, partyEdit);
      setPartyEdit(null);
      setPartyName('');
      setPartyPhone('');
      setPartyGstin('');
      flash('Party saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveHolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !holderName.trim()) return;
    setBusy(true);
    try {
      const data: CashHolder = {
        id: holderEdit?.id || newClientId('hld'),
        name: holderName.trim(),
        projectIds: holderEdit?.projectIds ?? [],
        openingPaise: holderEdit?.openingPaise ?? 0,
        openingDate: holderEdit?.openingDate ?? '',
        active: true,
        deleted: false,
        clientCreatedAt: holderEdit?.clientCreatedAt || new Date().toISOString(),
      };
      await saveMasterDoc('cashHolders', profile, data, holderEdit);
      setHolderEdit(null);
      setHolderName('');
      flash('Cash holder saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !matName.trim()) return;
    setBusy(true);
    try {
      const kgVal = matKg.trim() ? Number(matKg) : undefined;
      const data: Material = {
        ...(matEdit ?? {}),
        id: matEdit?.id || newClientId('mat'),
        name: matName.trim(),
        category: matCat,
        unit: matUnit.trim() || 'nos',
        spec: matSpec.trim() || undefined,
        kgPerUnit: kgVal !== undefined && Number.isFinite(kgVal) && kgVal >= 0 ? kgVal : undefined,
        active: true,
        deleted: false,
        clientCreatedAt: matEdit?.clientCreatedAt || new Date().toISOString(),
      };
      await saveMasterDoc('materials', profile, data, matEdit);
      setMatEdit(null);
      setMatName('');
      setMatSpec('');
      setMatKg('');
      flash('Material saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !assetName.trim() || !assetCode.trim()) return;
    setBusy(true);
    try {
      const normCode = normalizeVehicleCode(assetCode);
      const normVal = assetNorm.trim() ? Number(assetNorm) : undefined;
      const data: Asset = {
        ...(assetEdit ?? {}),
        id: assetEdit?.id || newClientId('ast'),
        code: normCode,
        regNo: assetReg.trim().toUpperCase() || undefined,
        name: assetName.trim(),
        type: assetType,
        ownership: assetOwner,
        // Fuel norm is strictly optional & user-entered — never invented!
        fuelNormMlPerHr:
          normVal !== undefined && Number.isFinite(normVal) && normVal >= 0
            ? Math.round(normVal * 1000)
            : undefined,
        active: true,
        deleted: false,
        clientCreatedAt: assetEdit?.clientCreatedAt || new Date().toISOString(),
      };
      await saveMasterDoc('assets', profile, data, assetEdit);
      setAssetEdit(null);
      setAssetCode('');
      setAssetName('');
      setAssetReg('');
      setAssetNorm('');
      flash(`Vehicle/machine saved (code ${normCode}).`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAlias = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !aliasRaw.trim() || !aliasCanon.trim()) return;
    setBusy(true);
    try {
      const data: AliasEntry = {
        id: newClientId('al'),
        category: aliasCat,
        rawText: aliasRaw.trim().toLowerCase(),
        canonicalName: aliasCanon.trim(),
        confirmed: true,
        confirmedBy: profile.uid,
        deleted: false,
        clientCreatedAt: new Date().toISOString(),
      };
      await saveMasterDoc('aliases', profile, data, null);
      setAliasRaw('');
      setAliasCanon('');
      flash('Alias rule confirmed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAlias = async (al: AliasEntry) => {
    if (!profile) return;
    await saveMasterDoc('aliases', profile, { ...al, confirmed: true, confirmedBy: profile.uid }, al);
    flash(`Confirmed: "${al.rawText}" → "${al.canonicalName}"`);
  };

  const handleLoadPhase0Suggestions = async () => {
    if (!profile) return;
    setBusy(true);
    try {
      const added = await seedAliasSuggestions(profile, PHASE0_ALIAS_SUGGESTIONS, aliases);
      flash(added > 0 ? `Loaded ${added} unconfirmed suggestions for your review.` : 'All Phase 0 suggestions are already loaded.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async <T extends { id: string }>(
    col: 'projects' | 'parties' | 'materials' | 'assets' | 'cashHolders' | 'aliases',
    item: T
  ) => {
    if (!profile) return;
    const reason = window.prompt('Reason for removing (kept in audit log):');
    if (reason === null) return;
    await softDeleteMasterDoc(col, profile, item, reason || 'Removed from Masters');
    flash('Removed (logged in Audit Log).');
  };

  const handleExportAllMasters = () => {
    exportToExcel(`masters-${todayISO()}.xlsx`, [
      { name: 'Projects', rows: projects.map((p) => ({ Name: p.name, Code: p.code, WO: p.workOrderNo ?? '', Value_INR: p.orderValuePaise ? fromPaise(p.orderValuePaise) : '', Sites: p.sites.map((s) => s.name).join(', ') })) },
      { name: 'Parties', rows: parties.map((p) => ({ Name: p.name, Type: p.type, Phone: p.phone ?? '', GSTIN: p.gstin ?? '', Opening_INR: fromPaise(p.openingBalancePaise) })) },
      { name: 'CashHolders', rows: cashHolders.map((h) => ({ Name: h.name, Opening_INR: fromPaise(h.openingPaise), OpeningDate: h.openingDate })) },
      { name: 'Materials', rows: materials.map((m) => ({ Name: m.name, Category: m.category, Unit: m.unit, Spec: m.spec ?? '', KgPerUnit: m.kgPerUnit ?? '' })) },
      { name: 'Assets', rows: assets.map((a) => ({ Code: a.code, Name: a.name, Type: a.type, Ownership: a.ownership, RegNo: a.regNo ?? '', FuelNorm_L_hr: a.fuelNormMlPerHr ? a.fuelNormMlPerHr / 1000 : '' })) },
      { name: 'Aliases', rows: aliases.map((a) => ({ Category: a.category, RawSpelling: a.rawText, CanonicalName: a.canonicalName, Confirmed: a.confirmed ? 'YES' : 'NO' })) },
    ]);
  };

  const tabs: Array<{ key: MasterTab; label: string; count: number }> = [
    { key: 'projects', label: 'Projects', count: projects.length },
    { key: 'holders', label: 'Cash Holders', count: cashHolders.length },
    { key: 'parties', label: 'Parties & People', count: parties.length },
    { key: 'materials', label: 'Materials', count: materials.length },
    { key: 'assets', label: 'Vehicles / Machines', count: assets.length },
    { key: 'aliases', label: 'Aliases', count: aliases.length },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('masters')}</h1>
          <p className="text-xs text-slate-500">Shared master list across all projects and sites</p>
        </div>
        <button type="button" onClick={handleExportAllMasters} className="btn-secondary">
          <Download className="h-4 w-4" />
          Export All Masters
        </button>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          {msg}
        </div>
      )}

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {tabs.map((tb) => (
          <button
            key={tb.key}
            type="button"
            onClick={() => setTab(tb.key)}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === tb.key
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            {tb.label} ({tb.count})
          </button>
        ))}
      </div>

      {/* PROJECTS */}
      {tab === 'projects' && (
        <div className="space-y-3">
          {canEdit && (
            <form onSubmit={handleSaveProject} className="card grid grid-cols-1 gap-2.5 sm:grid-cols-5">
              <input value={projName} onChange={(e) => setProjName(e.target.value)} required placeholder="Project Name *" className="input-field sm:col-span-2" />
              <input value={projCode} onChange={(e) => setProjCode(e.target.value)} placeholder="Code (e.g. AMP)" className="input-field" />
              <input value={projWo} onChange={(e) => setProjWo(e.target.value)} placeholder="Work Order No" className="input-field" />
              <input value={projVal} onChange={(e) => setProjVal(e.target.value)} inputMode="decimal" placeholder="Order Value (₹)" className="input-field" />
              <input value={projSites} onChange={(e) => setProjSites(e.target.value)} placeholder="Sites comma-separated (e.g. Pakuria, Podra)" className="input-field sm:col-span-4" />
              <button type="submit" disabled={busy} className="btn-primary">
                <Plus className="h-4 w-4" />
                {projEdit ? 'Update' : t('add')}
              </button>
            </form>
          )}
          <div className="card divide-y divide-slate-100 p-0">
            {projects.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">{t('noRecords')}</div>
            ) : (
              projects.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {p.name} <span className="text-xs font-normal text-slate-400">({p.code})</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {p.workOrderNo ? `WO: ${p.workOrderNo} · ` : ''}
                      {p.orderValuePaise ? `Value: ${formatINR(p.orderValuePaise)} · ` : ''}
                      Sites: {p.sites.map((s) => s.name).join(', ') || '—'}
                    </div>
                  </div>
                  {canEdit && (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setProjEdit(p);
                          setProjName(p.name);
                          setProjCode(p.code);
                          setProjWo(p.workOrderNo || '');
                          setProjVal(p.orderValuePaise ? String(fromPaise(p.orderValuePaise)) : '');
                          setProjSites(p.sites.map((s) => s.name).join(', '));
                        }}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => handleDelete('projects', p)} className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* CASH HOLDERS */}
      {tab === 'holders' && (
        <div className="space-y-3">
          {canEdit && (
            <form onSubmit={handleSaveHolder} className="card flex flex-wrap gap-2">
              <input value={holderName} onChange={(e) => setHolderName(e.target.value)} required placeholder="Holder / Munshi / Office name *" className="input-field flex-1" />
              <button type="submit" disabled={busy} className="btn-primary">
                <Plus className="h-4 w-4" />
                {holderEdit ? 'Update' : t('add')}
              </button>
            </form>
          )}
          <div className="card divide-y divide-slate-100 p-0">
            {cashHolders.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">{t('noRecords')}</div>
            ) : (
              cashHolders.map((h) => (
                <div key={h.id} className="flex items-center justify-between px-4 py-3">
                  <div>
                    <div className="font-semibold text-slate-900">{h.name}</div>
                    <div className="text-xs text-slate-500">Opening: {formatINR(h.openingPaise)}</div>
                  </div>
                  {canEdit && (
                    <div className="flex gap-1">
                      <button type="button" onClick={() => { setHolderEdit(h); setHolderName(h.name); }} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => handleDelete('cashHolders', h)} className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* PARTIES */}
      {tab === 'parties' && (
        <div className="space-y-3">
          {canEdit && (
            <form onSubmit={handleSaveParty} className="card grid grid-cols-1 gap-2.5 sm:grid-cols-5">
              <input value={partyName} onChange={(e) => setPartyName(e.target.value)} required placeholder="Party / Person Name *" className="input-field" />
              <select value={partyType} onChange={(e) => setPartyType(e.target.value as PartyType)} className="input-field">
                {PARTY_TYPES.map((pt) => (
                  <option key={pt} value={pt}>{t(pt)}</option>
                ))}
              </select>
              <input value={partyPhone} onChange={(e) => setPartyPhone(e.target.value)} placeholder="Phone" className="input-field" />
              <input value={partyGstin} onChange={(e) => setPartyGstin(e.target.value)} placeholder="GSTIN (optional)" className="input-field" />
              <button type="submit" disabled={busy} className="btn-primary">
                <Plus className="h-4 w-4" />
                {partyEdit ? 'Update' : t('add')}
              </button>
            </form>
          )}
          <div className="card divide-y divide-slate-100 p-0">
            {parties.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">{t('noRecords')}</div>
            ) : (
              parties.map((p) => (
                <div key={p.id} className="flex items-center justify-between px-4 py-3">
                  <div>
                    <div className="font-semibold text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-500">
                      {t(p.type)} {p.phone ? `· ${p.phone}` : ''} {p.gstin ? `· ${p.gstin}` : ''}
                    </div>
                  </div>
                  {canEdit && (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPartyEdit(p);
                          setPartyName(p.name);
                          setPartyType(p.type);
                          setPartyPhone(p.phone || '');
                          setPartyGstin(p.gstin || '');
                        }}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => handleDelete('parties', p)} className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* MATERIALS */}
      {tab === 'materials' && (
        <div className="space-y-3">
          {canEdit && (
            <form onSubmit={handleSaveMaterial} className="card grid grid-cols-1 gap-2.5 sm:grid-cols-6">
              <input value={matName} onChange={(e) => setMatName(e.target.value)} required placeholder="Material Name *" className="input-field" />
              <select value={matCat} onChange={(e) => setMatCat(e.target.value as MaterialCategory)} className="input-field">
                {MATERIAL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input value={matUnit} onChange={(e) => setMatUnit(e.target.value)} placeholder="Unit (bag/MT/L/drum)" className="input-field" />
              <input value={matSpec} onChange={(e) => setMatSpec(e.target.value)} placeholder="Spec (12mm/VG30/5-8)" className="input-field" />
              <input value={matKg} onChange={(e) => setMatKg(e.target.value)} inputMode="decimal" placeholder="kg/unit (opt)" className="input-field" />
              <button type="submit" disabled={busy} className="btn-primary">
                <Plus className="h-4 w-4" />
                {matEdit ? 'Update' : t('add')}
              </button>
            </form>
          )}
          <div className="card divide-y divide-slate-100 p-0">
            {materials.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">{t('noRecords')}</div>
            ) : (
              materials.map((m) => (
                <div key={m.id} className="flex items-center justify-between px-4 py-3">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {m.name} {m.spec ? <span className="text-xs text-slate-400">({m.spec})</span> : null}
                    </div>
                    <div className="text-xs text-slate-500">
                      {m.category} · Unit: {m.unit} {m.kgPerUnit ? `· ${m.kgPerUnit} kg/${m.unit}` : ''}
                    </div>
                  </div>
                  {canEdit && (
                    <button type="button" onClick={() => handleDelete('materials', m)} className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ASSETS */}
      {tab === 'assets' && (
        <div className="space-y-3">
          {canEdit && (
            <form onSubmit={handleSaveAsset} className="card grid grid-cols-1 gap-2.5 sm:grid-cols-6">
              <input value={assetCode} onChange={(e) => setAssetCode(e.target.value)} required placeholder="Last 4 (e.g. 0963) *" className="input-field" />
              <input value={assetName} onChange={(e) => setAssetName(e.target.value)} required placeholder="Name *" className="input-field" />
              <select value={assetType} onChange={(e) => setAssetType(e.target.value as AssetType)} className="input-field">
                {ASSET_TYPES.map((at) => (
                  <option key={at} value={at}>{at.toUpperCase()}</option>
                ))}
              </select>
              <select value={assetOwner} onChange={(e) => setAssetOwner(e.target.value as 'own' | 'hired')} className="input-field">
                <option value="own">Own</option>
                <option value="hired">Hired</option>
              </select>
              <input value={assetNorm} onChange={(e) => setAssetNorm(e.target.value)} inputMode="decimal" placeholder="Fuel norm L/hr (opt)" className="input-field" />
              <button type="submit" disabled={busy} className="btn-primary">
                <Plus className="h-4 w-4" />
                {assetEdit ? 'Update' : t('add')}
              </button>
            </form>
          )}
          <div className="card divide-y divide-slate-100 p-0">
            {assets.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">{t('noRecords')}</div>
            ) : (
              assets.map((a) => (
                <div key={a.id} className="flex items-center justify-between px-4 py-3">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {a.name} <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{a.code}</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {a.type.toUpperCase()} · {a.ownership}
                      {a.fuelNormMlPerHr ? ` · Norm: ${a.fuelNormMlPerHr / 1000} L/hr` : ' · Norm: not set'}
                    </div>
                  </div>
                  {canEdit && (
                    <button type="button" onClick={() => handleDelete('assets', a)} className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ALIASES */}
      {tab === 'aliases' && (
        <div className="space-y-3">
          {canEdit && (
            <div className="card space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-600">
                  Spelling variants are <b>never</b> merged automatically. Confirm each merge below for repeatable Excel imports.
                </div>
                <button type="button" disabled={busy} onClick={handleLoadPhase0Suggestions} className="btn-secondary text-xs">
                  <Sparkles className="h-3.5 w-3.5 text-orange-600" />
                  Load Phase 0 Audit Suggestions
                </button>
              </div>
              <form onSubmit={handleSaveAlias} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <select value={aliasCat} onChange={(e) => setAliasCat(e.target.value as AliasCategory)} className="input-field">
                  <option value="party">Party / Person</option>
                  <option value="site">Site / Village</option>
                  <option value="asset">Vehicle / Machine</option>
                  <option value="work_type">Work Type</option>
                  <option value="material">Material</option>
                </select>
                <input value={aliasRaw} onChange={(e) => setAliasRaw(e.target.value)} required placeholder="Excel spelling (e.g. Siraj)" className="input-field" />
                <input value={aliasCanon} onChange={(e) => setAliasCanon(e.target.value)} required placeholder="Canonical name (e.g. Seraj Mistry)" className="input-field" />
                <button type="submit" disabled={busy} className="btn-primary">
                  <Plus className="h-4 w-4" />
                  Add &amp; Confirm
                </button>
              </form>
            </div>
          )}

          <div className="card divide-y divide-slate-100 p-0">
            {aliases.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">
                No alias rules yet. Click &ldquo;Load Phase 0 Audit Suggestions&rdquo; above or add your own.
              </div>
            ) : (
              aliases.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div className="text-sm">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase text-slate-500">
                      {a.category}
                    </span>{' '}
                    <span className="font-mono text-rose-700">&ldquo;{a.rawText}&rdquo;</span>
                    <span className="mx-2 text-slate-400">→</span>
                    <span className="font-semibold text-slate-900">{a.canonicalName}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {a.confirmed ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Confirmed
                      </span>
                    ) : canEdit ? (
                      <button type="button" onClick={() => handleConfirmAlias(a)} className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 text-xs font-semibold text-white">
                        <Check className="h-3.5 w-3.5" />
                        Confirm Merge
                      </button>
                    ) : (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        Pending
                      </span>
                    )}
                    {canEdit && (
                      <button type="button" onClick={() => handleDelete('aliases', a)} className="rounded-lg p-1 text-slate-400 hover:text-rose-600">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
