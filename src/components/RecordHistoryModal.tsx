import { useEffect, useState } from 'react';
import { Clock, X } from 'lucide-react';
import { fetchDocAuditHistory } from '../lib/firestoreService';
import type { AuditLogEntry } from '../lib/schema';

export function RecordHistoryModal({
  docId,
  label,
  onClose,
}: {
  docId: string | null;
  label?: string;
  onClose: () => void;
}) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!docId) return;
    setLoading(true);
    setErr('');
    fetchDocAuditHistory(docId)
      .then(setLogs)
      .catch((e) => setErr(e instanceof Error ? e.message : 'Could not load history'))
      .finally(() => setLoading(false));
  }, [docId]);

  if (!docId) return null;

  const fmtTime = (val: unknown) => {
    if (!val) return '';
    if (typeof val === 'string') return val.replace('T', ' ').slice(0, 19);
    const maybeTs = val as { toDate?: () => Date };
    if (typeof maybeTs.toDate === 'function') {
      return maybeTs.toDate().toLocaleString('en-IN');
    }
    return String(val);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs" onClick={onClose}>
      <div className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-orange-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Record Edit History</h2>
              <p className="text-xs text-slate-500">{label || docId}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[60vh] space-y-3 overflow-y-auto">
          {loading && <p className="py-6 text-center text-xs text-slate-500">Loading audit trail...</p>}
          {err && <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{err}</p>}
          {!loading && !err && logs.length === 0 && (
            <p className="py-6 text-center text-xs text-slate-500">No history entries found for this record.</p>
          )}
          {logs.map((l) => (
            <div key={l.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded bg-slate-900 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                  {l.action}
                </span>
                <span className="font-semibold text-slate-800">{l.byName}</span>
                <span className="text-slate-500">{fmtTime(l.at)}</span>
              </div>
              {l.reason && <p className="mt-1.5 text-slate-700"><b>Reason:</b> {l.reason}</p>}
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {l.before && (
                  <pre className="max-h-36 overflow-auto rounded-lg bg-rose-50 p-2 text-[10px] text-rose-900">
                    {`BEFORE:\n${JSON.stringify(l.before, null, 1)}`}
                  </pre>
                )}
                {l.after && (
                  <pre className="max-h-36 overflow-auto rounded-lg bg-emerald-50 p-2 text-[10px] text-emerald-900">
                    {`AFTER:\n${JSON.stringify(l.after, null, 1)}`}
                  </pre>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
