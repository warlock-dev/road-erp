import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Clock,
  Download,
  FileText,
  History,
  MapPin,
  Truck,
  Users,
  X,
  CheckCircle2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDDMMYYYY, todayISO } from '../lib/dates';
import {
  computeAssetDeployment,
  computeStaffDeployment,
  type AssetDeploymentInfo,
  type StaffDeploymentInfo,
} from '../lib/deploymentUtils';
import { formatLitres, fromReadingTenths, toMl, toReadingTenths } from '../lib/fleetUtils';
import { shiftAssetDeployment, shiftStaffDeployment } from '../lib/firestoreService';
import { exportToExcel, exportToPDF } from '../lib/excel';
import { RecordHistoryModal } from '../components/RecordHistoryModal';

type ShiftTarget =
  | { kind: 'asset'; info: AssetDeploymentInfo }
  | { kind: 'staff'; info: StaffDeploymentInfo };

export function DeploymentScreen() {
  const { profile, settings, projects, assets, parties, machineLogs, attendance } = useApp();
  const today = todayISO();

  const [view, setView] = useState<'all' | 'machines' | 'staff'>('all');
  const [siteFilter, setSiteFilter] = useState('');
  const [shiftTarget, setShiftTarget] = useState<ShiftTarget | null>(null);
  const [timelineAsset, setTimelineAsset] = useState<AssetDeploymentInfo | null>(null);
  const [historyDoc, setHistoryDoc] = useState<{ id: string; label: string } | null>(null);

  // Shift modal state
  const [toProjectId, setToProjectId] = useState('');
  const [moveDate, setMoveDate] = useState(today);
  const [arrivalMeter, setArrivalMeter] = useState('');
  const [transitDiesel, setTransitDiesel] = useState('');
  const [dieselTankSource, setDieselTankSource] = useState<'old' | 'new'>('old');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const canShift = profile?.role === 'owner' || profile?.role === 'accountant';

  const assetCards = useMemo(
    () =>
      assets
        .filter((a) => !a.deleted)
        .map((a) => computeAssetDeployment(a, machineLogs, projects, today))
        .sort((a, b) => a.currentProjectName.localeCompare(b.currentProjectName) || a.asset.name.localeCompare(b.asset.name)),
    [assets, machineLogs, projects, today]
  );

  const staffCards = useMemo(
    () =>
      parties
        .filter((p) => !p.deleted && (p.type === 'staff' || p.type === 'labour'))
        .map((p) => computeStaffDeployment(p, attendance, projects, today))
        .sort((a, b) => a.currentProjectName.localeCompare(b.currentProjectName) || a.person.name.localeCompare(b.person.name)),
    [parties, attendance, projects, today]
  );

  const filteredAssets = assetCards.filter(
    (c) =>
      view !== 'staff' &&
      (!siteFilter || (siteFilter === '__none__' ? !c.currentProjectId : c.currentProjectId === siteFilter))
  );
  const filteredStaff = staffCards.filter(
    (c) =>
      view !== 'machines' &&
      (!siteFilter || (siteFilter === '__none__' ? !c.currentProjectId : c.currentProjectId === siteFilter))
  );

  const openShift = (target: ShiftTarget) => {
    const curProj = target.kind === 'asset' ? target.info.currentProjectId : target.info.currentProjectId;
    const alt = projects.find((p) => p.id !== curProj)?.id || '';
    setShiftTarget(target);
    setToProjectId(alt);
    setMoveDate(today);
    setArrivalMeter(
      target.kind === 'asset' && target.info.lastCloseTenths !== undefined
        ? fromReadingTenths(target.info.lastCloseTenths)
        : ''
    );
    setTransitDiesel('');
    setDieselTankSource(curProj ? 'old' : 'new');
    setReason('');
    setErr('');
  };

  const handleConfirmShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !shiftTarget || !toProjectId) return;
    setBusy(true);
    setErr('');
    try {
      const toProj = projects.find((p) => p.id === toProjectId);
      const toName = toProj?.name || toProjectId;
      if (shiftTarget.kind === 'asset') {
        const fromId = shiftTarget.info.currentProjectId;
        const fromName = shiftTarget.info.currentProjectName;
        const dieselMl = toMl(transitDiesel || '0');
        const closeT = arrivalMeter.trim() ? toReadingTenths(arrivalMeter) : undefined;
        await shiftAssetDeployment(profile, settings, {
          asset: shiftTarget.info.asset,
          fromProjectId: fromId,
          fromProjectName: fromName,
          toProjectId,
          toProjectName: toName,
          moveDate,
          openReadingTenths: shiftTarget.info.lastCloseTenths,
          closeReadingTenths: closeT,
          transitDieselMl: dieselMl,
          dieselTankProjectId: dieselTankSource === 'old' && fromId ? fromId : toProjectId,
          reason,
        });
        setMsg(
          `Shifted ${shiftTarget.info.asset.name} (${shiftTarget.info.asset.code}) → ${toName}${dieselMl > 0 ? ` (${formatLitres(dieselMl)} transit diesel logged)` : ''}`
        );
      } else {
        await shiftStaffDeployment(profile, {
          person: shiftTarget.info.person,
          fromProjectName: shiftTarget.info.currentProjectName,
          toProjectId,
          toProjectName: toName,
          moveDate,
          reason,
        });
        setMsg(`Shifted ${shiftTarget.info.person.name} → ${toName}`);
      }
      setShiftTarget(null);
      setTimeout(() => setMsg(''), 4500);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Shift failed');
    } finally {
      setBusy(false);
    }
  };

  const occupiedSitesCount = new Set([
    ...assetCards.map((a) => a.currentProjectId).filter(Boolean),
    ...staffCards.map((s) => s.currentProjectId).filter(Boolean),
  ]).size;
  const unassignedCount =
    assetCards.filter((a) => !a.currentProjectId).length +
    staffCards.filter((s) => !s.currentProjectId).length;

  const handleExportPdf = () => {
    exportToPDF({
      title: `${settings.companyName} — Live Site Deployment Board`,
      subtitle: `${assetCards.length} machines | ${staffCards.length} own staff | ${occupiedSitesCount} active sites`,
      columns: ['Category', 'Name / Code', 'Type', 'Current Site', 'Since', 'Days', 'Last Meter / Date'],
      rows: [
        ...filteredAssets.map((c) => [
          'MACHINE',
          `${c.asset.name} (${c.asset.code})`,
          `${c.asset.type.toUpperCase()} / ${c.asset.ownership.toUpperCase()}`,
          c.currentProjectName,
          c.deployedSince ? formatDDMMYYYY(c.deployedSince) : '-',
          c.deployedSince ? c.daysAtSite : '-',
          c.lastCloseTenths !== undefined ? fromReadingTenths(c.lastCloseTenths) : '-',
        ]),
        ...filteredStaff.map((s) => [
          'STAFF',
          s.person.name,
          s.person.type.toUpperCase(),
          s.currentProjectName,
          s.deployedSince ? formatDDMMYYYY(s.deployedSince) : '-',
          s.deployedSince ? s.daysAtSite : '-',
          s.lastPresentDate ? formatDDMMYYYY(s.lastPresentDate) : '-',
        ]),
      ],
      filename: `deployment-board-${today}.pdf`,
      orientation: 'landscape',
    });
  };

  const handleExportExcel = () => {
    exportToExcel(`deployment-board-${today}.xlsx`, [
      {
        name: 'Machines',
        rows: assetCards.map((c) => ({
          Machine: c.asset.name,
          Code: c.asset.code,
          Type: c.asset.type,
          Ownership: c.asset.ownership,
          CurrentSite: c.currentProjectName,
          Since: c.deployedSince ? formatDDMMYYYY(c.deployedSince) : '',
          DaysAtSite: c.daysAtSite,
          LastMeter: c.lastCloseTenths !== undefined ? fromReadingTenths(c.lastCloseTenths) : '',
        })),
      },
      {
        name: 'Own Staff',
        rows: staffCards.map((s) => ({
          Name: s.person.name,
          Role: s.person.type,
          CurrentSite: s.currentProjectName,
          Since: s.deployedSince ? formatDDMMYYYY(s.deployedSince) : '',
          DaysAtSite: s.daysAtSite,
          LastPresent: s.lastPresentDate ? formatDDMMYYYY(s.lastPresentDate) : '',
        })),
      },
    ]);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Live Deployment Board</h1>
          <p className="text-xs text-slate-500">
            See where every machine &amp; own-staff member is sitting today — 1-click shift logs transit diesel, meter continuity &amp; full site history.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={handleExportPdf} className="btn-secondary !py-2 !text-xs">
            <FileText className="h-4 w-4 text-rose-600" /> PDF
          </button>
          <button type="button" onClick={handleExportExcel} className="btn-secondary !py-2 !text-xs">
            <Download className="h-4 w-4" /> Excel
          </button>
        </div>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {msg}
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Machines</div>
          <div className="num mt-1 text-2xl font-extrabold text-slate-900">{assetCards.length}</div>
        </div>
        <div className="card">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Own Staff / Labour</div>
          <div className="num mt-1 text-2xl font-extrabold text-slate-900">{staffCards.length}</div>
        </div>
        <div className="card">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Occupied Sites</div>
          <div className="num mt-1 text-2xl font-extrabold text-orange-600">{occupiedSitesCount}</div>
        </div>
        <div className="card">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Unassigned</div>
          <div className={`num mt-1 text-2xl font-extrabold ${unassignedCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
            {unassignedCount}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="card flex flex-wrap items-center justify-between gap-2 p-3">
        <div className="flex gap-1.5">
          {(
            [
              ['all', 'All'],
              ['machines', `Machines (${assetCards.length})`],
              ['staff', `Own Staff (${staffCards.length})`],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setView(k)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                view === k ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
        <select
          value={siteFilter}
          onChange={(e) => setSiteFilter(e.target.value)}
          className="input-field w-full sm:w-64"
        >
          <option value="">All Sites</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
          <option value="__none__">Unassigned only</option>
        </select>
      </div>

      {/* MACHINES GRID */}
      {view !== 'staff' && (
        <div className="space-y-2.5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Truck className="h-4 w-4 text-orange-600" />
            Machines &amp; Vehicles ({filteredAssets.length})
          </h2>
          {filteredAssets.length === 0 ? (
            <div className="card p-6 text-center text-xs text-slate-400">
              No machines match this filter. Add machines in Masters → Vehicles / Machines.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {filteredAssets.map((c) => (
                <div key={c.asset.id} className="card-interactive flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-slate-900">
                          {c.asset.name}{' '}
                          <span className="font-mono text-xs text-slate-400">({c.asset.code})</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{c.asset.type}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 ${
                              c.asset.ownership === 'hired'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {c.asset.ownership}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTimelineAsset(c)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                        title="Movement timeline"
                      >
                        <History className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-3 flex items-center gap-1.5 rounded-xl bg-slate-50 px-2.5 py-2 text-xs">
                      <MapPin className={`h-3.5 w-3.5 shrink-0 ${c.currentProjectId ? 'text-orange-600' : 'text-slate-400'}`} />
                      <span className="truncate font-semibold text-slate-900">{c.currentProjectName}</span>
                    </div>

                    <div className="mt-2 flex flex-wrap justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        Since:{' '}
                        <b className="text-slate-800">
                          {c.deployedSince ? `${formatDDMMYYYY(c.deployedSince)} (${c.daysAtSite}d)` : '—'}
                        </b>
                      </span>
                      <span className="num">
                        Meter:{' '}
                        <b className="text-slate-800">
                          {c.lastCloseTenths !== undefined ? fromReadingTenths(c.lastCloseTenths) : '—'}
                        </b>
                      </span>
                    </div>
                  </div>

                  {canShift && (
                    <button
                      type="button"
                      onClick={() => openShift({ kind: 'asset', info: c })}
                      className="btn-primary !min-h-[34px] !py-1.5 !text-xs"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" /> Shift Site
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* STAFF GRID */}
      {view !== 'machines' && (
        <div className="space-y-2.5 pt-1">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Users className="h-4 w-4 text-teal-600" />
            Own Staff &amp; Direct Labour ({filteredStaff.length})
          </h2>
          {filteredStaff.length === 0 ? (
            <div className="card p-6 text-center text-xs text-slate-400">
              No own staff/labour found. Add them in Masters → Parties (type: staff or labour).
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {filteredStaff.map((s) => (
                <div key={s.person.id} className="card-interactive flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-slate-900">{s.person.name}</div>
                        <span className="mt-0.5 inline-block rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-teal-700">
                          {s.person.type}
                        </span>
                      </div>
                      {canShift && (
                        <button
                          type="button"
                          onClick={() => setHistoryDoc({ id: s.person.id, label: `${s.person.name} — Shift History` })}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                          title="Shift audit history"
                        >
                          <Clock className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="mt-3 flex items-center gap-1.5 rounded-xl bg-slate-50 px-2.5 py-2 text-xs">
                      <MapPin className={`h-3.5 w-3.5 shrink-0 ${s.currentProjectId ? 'text-teal-600' : 'text-slate-400'}`} />
                      <span className="truncate font-semibold text-slate-900">{s.currentProjectName}</span>
                    </div>

                    <div className="mt-2 flex flex-wrap justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        Since:{' '}
                        <b className="text-slate-800">
                          {s.deployedSince ? `${formatDDMMYYYY(s.deployedSince)} (${s.daysAtSite}d)` : '—'}
                        </b>
                      </span>
                      <span>
                        Last P:{' '}
                        <b className="text-slate-800">
                          {s.lastPresentDate ? formatDDMMYYYY(s.lastPresentDate) : '—'}
                        </b>
                      </span>
                    </div>
                  </div>

                  {canShift && (
                    <button
                      type="button"
                      onClick={() => openShift({ kind: 'staff', info: s })}
                      className="btn-secondary !min-h-[34px] !py-1.5 !text-xs text-slate-800"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5 text-orange-600" /> Shift Site
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 1-CLICK SHIFT MODAL */}
      {shiftTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          onClick={() => setShiftTarget(null)}
        >
          <form
            onSubmit={handleConfirmShift}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3.5 rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Shift {shiftTarget.kind === 'asset' ? `${shiftTarget.info.asset.name} (${shiftTarget.info.asset.code})` : shiftTarget.info.person.name}
                </h2>
                <p className="text-xs text-slate-500">
                  From: <b>{shiftTarget.info.currentProjectName}</b>
                </p>
              </div>
              <button type="button" onClick={() => setShiftTarget(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            {err && <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</div>}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="label">Move Date *</label>
                <input type="date" required value={moveDate} onChange={(e) => setMoveDate(e.target.value)} className="input-field" />
              </div>
              <div>
                <label className="label">To Project *</label>
                <select required value={toProjectId} onChange={(e) => setToProjectId(e.target.value)} className="input-field">
                  <option value="">Select site...</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {shiftTarget.kind === 'asset' && (
              <div className="space-y-2.5 rounded-xl border border-orange-200 bg-orange-50/50 p-3">
                <div className="text-[11px] font-bold text-orange-800">
                  Transit Diesel &amp; Meter Continuity (Optional)
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Transit Diesel (L)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={transitDiesel}
                      onChange={(e) => setTransitDiesel(e.target.value)}
                      placeholder="e.g. 25"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Arrival Meter</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={arrivalMeter}
                      onChange={(e) => setArrivalMeter(e.target.value)}
                      placeholder="e.g. 1254.0"
                      className="input-field"
                    />
                  </div>
                </div>
                {Number(transitDiesel) > 0 && (
                  <div className="flex gap-3 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="radio" checked={dieselTankSource === 'old'} onChange={() => setDieselTankSource('old')} />
                      Deduct from Old Site Tank
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="radio" checked={dieselTankSource === 'new'} onChange={() => setDieselTankSource('new')} />
                      Deduct from New Site Tank
                    </label>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="label">Reason / Note</label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Work paused at NH-114A, needed for culvert"
                className="input-field"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShiftTarget(null)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={busy} className="btn-primary">
                <ArrowRightLeft className="h-4 w-4" />
                {busy ? 'Shifting...' : 'Confirm Shift'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ASSET MOVEMENT TIMELINE MODAL */}
      {timelineAsset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          onClick={() => setTimelineAsset(null)}
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {timelineAsset.asset.name} ({timelineAsset.asset.code})
                </h2>
                <p className="text-xs text-slate-500">Complete Site Deployment History</p>
              </div>
              <button type="button" onClick={() => setTimelineAsset(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[55vh] space-y-2 overflow-y-auto">
              {timelineAsset.timeline.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No movement history logged yet.</p>
              ) : (
                timelineAsset.timeline.map((t, idx) => (
                  <div key={`${t.date}_${idx}`} className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                    <span
                      className={`mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        t.kind === 'shift' ? 'bg-orange-100 text-orange-700' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {t.kind}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900">{t.projectName}</div>
                      <div className="text-slate-500">
                        {formatDDMMYYYY(t.date)}
                        {t.dieselMl ? ` · Transit Diesel: ${formatLitres(t.dieselMl)}` : ''}
                      </div>
                      {t.note && <div className="mt-0.5 text-slate-600">{t.note}</div>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <RecordHistoryModal
        docId={historyDoc?.id ?? null}
        label={historyDoc?.label}
        onClose={() => setHistoryDoc(null)}
      />
    </div>
  );
}
