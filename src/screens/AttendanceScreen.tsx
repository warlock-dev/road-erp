import { useState, useMemo, useEffect } from 'react';
import { Save, Download, FileText, AlertTriangle, Copy, CheckCircle2 } from 'lucide-react';
import { exportAttendanceReport } from '../lib/categoryExports';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';
import { formatINR, fromPaise, toPaise } from '../lib/money';
import { formatDDMMYYYY, getFY, todayISO } from '../lib/dates';
import {
  attendanceCodeToUnits,
  calcDailyWagePaise,
  type AttendanceCode,
} from '../lib/subcontractUtils';
import type { AttendanceRecord } from '../lib/schema';
import { saveAttendanceBatch } from '../lib/firestoreService';
import { exportToExcel } from '../lib/excel';

interface DraftRow {
  status: AttendanceCode;
  wageInput: string;
  khorakiInput: string; // variable daily amount per person!
  workTag: string;
}

export function AttendanceScreen() {
  const { profile, settings, projects, parties, attendance, selectedProjectId } = useApp();
  const { t } = useI18n();

  const [date, setDate] = useState(todayISO());
  const [projectId, setProjectId] = useState(selectedProjectId || projects[0]?.id || '');
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const canEdit =
    profile?.role === 'owner' ||
    profile?.role === 'accountant' ||
    profile?.role === 'munshi';

  // Strictly own staff & direct day labour ONLY (never subcontractors' workers!)
  const ownPeople = useMemo(() => {
    return parties
      .filter((p) => p.type === 'staff' || p.type === 'labour')
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [parties]);

  const existingForDay = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const a of attendance) {
      if (!a.deleted && a.date === date && a.projectId === projectId) {
        map.set(a.id, a);
      }
    }
    return map;
  }, [attendance, date, projectId]);

  // Initialize drafts from saved records for this date (or yesterday's wage rates as convenience)
  useEffect(() => {
    const next: Record<string, DraftRow> = {};
    for (const p of ownPeople) {
      const id = `${date}_${p.id}_${projectId}`;
      const saved = existingForDay.get(id);
      if (saved) {
        next[p.id] = {
          status: saved.status,
          wageInput: saved.wageRatePaise > 0 ? String(fromPaise(saved.wageRatePaise)) : '',
          khorakiInput: saved.khorakiPaise > 0 ? String(fromPaise(saved.khorakiPaise)) : '',
          workTag: saved.workTag || '',
        };
      } else {
        // Carry forward ONLY the person's last recorded wage rate (khoraki is entered fresh daily!)
        const last = attendance.find((a) => !a.deleted && a.personId === p.id && a.wageRatePaise > 0);
        next[p.id] = {
          status: 'A',
          wageInput: last ? String(fromPaise(last.wageRatePaise)) : '',
          khorakiInput: '',
          workTag: '',
        };
      }
    }
    setDrafts(next);
  }, [date, projectId, ownPeople.length, existingForDay.size]);

  const copyFromPreviousDay = (forceAllPresent = false) => {
    const next: Record<string, DraftRow> = { ...drafts };
    for (const p of ownPeople) {
      const prev = attendance.find(
        (a) => !a.deleted && a.personId === p.id && a.projectId === projectId && a.date < date
      );
      if (prev) {
        next[p.id] = {
          status: forceAllPresent ? 'P' : prev.status,
          wageInput: prev.wageRatePaise > 0 ? String(fromPaise(prev.wageRatePaise)) : '',
          khorakiInput: prev.khorakiPaise > 0 ? String(fromPaise(prev.khorakiPaise)) : '',
          workTag: prev.workTag || '',
        };
      }
    }
    setDrafts(next);
    setMsg(
      forceAllPresent
        ? 'Cloned yesterday\'s roster as Present (P) — just mark absentees & tweak khoraki!'
        : 'Copied defaults from last recorded day (edit khoraki if changed today).'
    );
    setTimeout(() => setMsg(''), 3500);
  };

  const setRow = (personId: string, patch: Partial<DraftRow>) => {
    setDrafts((prev) => ({
      ...prev,
      [personId]: {
        status: prev[personId]?.status || 'A',
        wageInput: prev[personId]?.wageInput || '',
        khorakiInput: prev[personId]?.khorakiInput || '',
        workTag: prev[personId]?.workTag || '',
        ...patch,
      },
    }));
  };

  const handleSaveAll = async () => {
    if (!profile || !projectId) {
      window.alert('Select a project first.');
      return;
    }
    setBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const fy = getFY(date, settings.fyStartMonth);
      const records: AttendanceRecord[] = [];
      const dupSiteAlerts: string[] = [];

      for (const p of ownPeople) {
        const d = drafts[p.id];
        if (!d) continue;
        const units = attendanceCodeToUnits(d.status);
        const wageRatePaise = d.wageInput.trim() ? Math.max(0, toPaise(d.wageInput)) : 0;
        const wageEarnedPaise = calcDailyWagePaise(units, wageRatePaise);
        const khorakiPaise =
          units > 0 && d.khorakiInput.trim() ? Math.max(0, toPaise(d.khorakiInput)) : 0;

        const id = `${date}_${p.id}_${projectId}`;
        const existing = existingForDay.get(id);
        // Only write rows that are Present/Half OR already saved (so we don't spam Absent rows)
        if (units === 0 && !existing) continue;

        // Cross-site duplicate check (non-blocking critical alert!)
        if (units > 0) {
          const otherSite = attendance.find(
            (a) =>
              !a.deleted &&
              a.personId === p.id &&
              a.date === date &&
              a.projectId !== projectId &&
              a.dayUnits > 0
          );
          if (otherSite) {
            const otherProjName =
              projects.find((pr) => pr.id === otherSite.projectId)?.name ?? otherSite.projectId;
            dupSiteAlerts.push(
              `Duplicate attendance: ${p.name} marked ${d.status} on BOTH ${otherProjName} and this project on ${formatDDMMYYYY(date)}`
            );
          }
        }

        records.push({
          id,
          date,
          fy,
          projectId,
          personId: p.id,
          personName: p.name,
          roleTag: p.type,
          status: d.status,
          dayUnits: units,
          wageRatePaise,
          wageEarnedPaise,
          khorakiPaise,
          workTag: d.workTag.trim() || undefined,
          createdBy: existing?.createdBy || profile.uid,
          deleted: false,
          clientCreatedAt: existing?.clientCreatedAt || nowIso,
        });
      }

      if (records.length === 0) {
        window.alert('Mark at least one person Present (P) or Half (H) before saving.');
        return;
      }

      await saveAttendanceBatch(profile, settings, records, existingForDay, dupSiteAlerts);
      setMsg(
        `Saved ${records.length} attendance entries for ${formatDDMMYYYY(date)}${dupSiteAlerts.length ? ` — ${dupSiteAlerts.length} duplicate-site alert(s) raised!` : ''}`
      );
      setTimeout(() => setMsg(''), 4500);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const totals = useMemo(() => {
    let present = 0;
    let half = 0;
    let totalWage = 0;
    let totalKhoraki = 0;
    for (const p of ownPeople) {
      const d = drafts[p.id];
      if (!d) continue;
      if (d.status === 'P') present++;
      if (d.status === 'H') half++;
      const units = attendanceCodeToUnits(d.status);
      const wr = d.wageInput.trim() ? Math.max(0, toPaise(d.wageInput)) : 0;
      totalWage += calcDailyWagePaise(units, wr);
      if (units > 0 && d.khorakiInput.trim()) totalKhoraki += Math.max(0, toPaise(d.khorakiInput));
    }
    return { present, half, totalWage, totalKhoraki };
  }, [ownPeople, drafts]);

  const handleExport = () => {
    const rows = attendance
      .filter((a) => !selectedProjectId || a.projectId === selectedProjectId)
      .map((a) => ({
        Date: formatDDMMYYYY(a.date),
        Project: projects.find((p) => p.id === a.projectId)?.name ?? '',
        Person: a.personName,
        Status: a.status,
        Days: a.dayUnits / 2,
        WageRate_INR: fromPaise(a.wageRatePaise),
        WageEarned_INR: fromPaise(a.wageEarnedPaise),
        Khoraki_INR: fromPaise(a.khorakiPaise),
        Total_INR: fromPaise(a.wageEarnedPaise + a.khorakiPaise),
        SourceSheet: a.importMeta?.sheetName ?? '',
      }));
    exportToExcel(`attendance-${date}.xlsx`, [{ name: 'Attendance', rows }]);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('attendance')}</h1>
          <p className="text-xs text-slate-500">
            Own staff &amp; direct day labour <b>only</b> (subcontractors&rsquo; workers are NOT logged here). Khoraki entered daily per person.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={handleExport} className="btn-secondary">
            <Download className="h-4 w-4" />
            {t('exportExcel')}
          </button>
          <button
            type="button"
            onClick={() =>
              exportAttendanceReport(
                'pdf',
                {
                  companyName: settings.companyName,
                  projectLabel: projectId ? projects.find((p) => p.id === projectId)?.name || 'Project' : 'All Projects',
                  projectId,
                  fromDate: '',
                  toDate: todayISO(),
                },
                attendance
              )
            }
            className="btn-secondary"
          >
            <FileText className="h-4 w-4" />
            PDF
          </button>
          {canEdit && (
            <>
              <button type="button" onClick={() => copyFromPreviousDay(true)} className="btn-primary">
                <Copy className="h-4 w-4" />
                Same as Yesterday (All P)
              </button>
              <button type="button" onClick={() => copyFromPreviousDay(false)} className="btn-secondary">
                <Copy className="h-4 w-4" />
                Copy Last Day
              </button>
            </>
          )}
        </div>
      </div>

      <div className="card grid grid-cols-1 gap-3 sm:grid-cols-4">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-field font-semibold" />
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="input-field font-semibold">
          <option value="">Select Project *</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
          <span>P: <b>{totals.present}</b> · H: <b>{totals.half}</b></span>
          <span>Wage: <b>{formatINR(totals.totalWage)}</b></span>
        </div>
        <div className="flex items-center justify-between rounded-xl bg-orange-50 px-3 py-2 text-xs font-bold text-orange-800">
          <span>Khoraki: {formatINR(totals.totalKhoraki)}</span>
          <span>Sum: {formatINR(totals.totalWage + totals.totalKhoraki)}</span>
        </div>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          {msg}
        </div>
      )}

      {ownPeople.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">
          <AlertTriangle className="mx-auto mb-2 h-6 w-6 text-amber-500" />
          No own staff or direct labour added yet. Go to <b>Masters → Parties &amp; People</b> and add people with type <b>Own Staff</b> or <b>Labour</b>.
        </div>
      ) : (
        <div className="card divide-y divide-slate-100 p-0">
          {ownPeople.map((p) => {
            const d = drafts[p.id] || { status: 'A', wageInput: '', khorakiInput: '', workTag: '' };
            const units = attendanceCodeToUnits(d.status);
            const wr = d.wageInput.trim() ? Math.max(0, toPaise(d.wageInput)) : 0;
            const dayTotal = calcDailyWagePaise(units, wr) + (units > 0 && d.khorakiInput.trim() ? Math.max(0, toPaise(d.khorakiInput)) : 0);
            return (
              <div key={p.id} className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-[160px]">
                  <div className="text-sm font-bold text-slate-900">{p.name}</div>
                  <div className="text-[11px] uppercase text-slate-400">{p.type}</div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Large mobile-friendly P / H / A buttons */}
                  <div className="grid grid-cols-3 overflow-hidden rounded-xl border border-slate-300">
                    {(['P', 'H', 'A'] as AttendanceCode[]).map((code) => (
                      <button
                        key={code}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => setRow(p.id, { status: code })}
                        className={`min-w-[44px] py-2 text-sm font-bold transition ${
                          d.status === code
                            ? code === 'P'
                              ? 'bg-emerald-600 text-white'
                              : code === 'H'
                                ? 'bg-amber-500 text-white'
                                : 'bg-slate-700 text-white'
                            : 'bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {code}
                      </button>
                    ))}
                  </div>

                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={!canEdit}
                    value={d.wageInput}
                    onChange={(e) => setRow(p.id, { wageInput: e.target.value })}
                    placeholder={t('wageRate')}
                    className="input-field w-28 py-2 text-xs"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={!canEdit || units === 0}
                    value={d.khorakiInput}
                    onChange={(e) => setRow(p.id, { khorakiInput: e.target.value })}
                    placeholder={t('khoraki')}
                    className="input-field w-28 py-2 text-xs"
                  />
                  <div className="min-w-[72px] text-right text-sm font-bold text-slate-900">
                    {formatINR(dayTotal)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {canEdit && ownPeople.length > 0 && (
        <div className="flex justify-end">
          <button type="button" disabled={busy} onClick={handleSaveAll} className="btn-primary w-full py-3 text-base sm:w-auto">
            <Save className="h-4 w-4" />
            {busy ? 'Saving...' : `Save Attendance (${formatDDMMYYYY(date)})`}
          </button>
        </div>
      )}
    </div>
  );
}
