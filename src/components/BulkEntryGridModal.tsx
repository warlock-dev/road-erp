import { useState } from 'react';
import { Plus, Save, Trash2, X } from 'lucide-react';

export interface BulkGridColumn {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select';
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
  width?: string;
}

export function BulkEntryGridModal({
  open,
  title,
  subtitle,
  columns,
  defaultRow,
  onSave,
  onClose,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  columns: BulkGridColumn[];
  defaultRow: () => Record<string, string>;
  onSave: (rows: Array<Record<string, string>>) => Promise<number>;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<Array<Record<string, string>>>(() => [
    defaultRow(),
    defaultRow(),
    defaultRow(),
  ]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  if (!open) return null;

  const updateCell = (idx: number, key: string, value: string) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, [key]: value } : r)));
  };

  const addRow = () => setRows((prev) => [...prev, defaultRow()]);
  const removeRow = (idx: number) =>
    setRows((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));

  const handleSave = async () => {
    setErr('');
    setSaving(true);
    try {
      const saved = await onSave(rows);
      if (saved === 0) {
        setErr('Fill at least one row before saving.');
      } else {
        setRows([defaultRow(), defaultRow(), defaultRow()]);
        onClose();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Bulk save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500">
              {subtitle || 'Press Tab / Enter to move across cells · Enter on last row adds a new line'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {err && <div className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</div>}
          <table className="w-full min-w-[760px] border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 text-left text-[11px] font-bold uppercase text-slate-600">
                <th className="w-8 border border-slate-200 px-2 py-2">#</th>
                {columns.map((c) => (
                  <th key={c.key} className="border border-slate-200 px-2 py-2" style={{ width: c.width }}>
                    {c.label}
                  </th>
                ))}
                <th className="w-10 border border-slate-200 px-1 py-2 text-center">Del</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-orange-50/40">
                  <td className="border border-slate-200 px-2 py-1 text-center font-semibold text-slate-400">
                    {rIdx + 1}
                  </td>
                  {columns.map((col, cIdx) => {
                    const isLastCell = rIdx === rows.length - 1 && cIdx === columns.length - 1;
                    const onKeyDown = (e: React.KeyboardEvent) => {
                      if (e.key === 'Enter' && isLastCell) {
                        e.preventDefault();
                        addRow();
                      }
                    };
                    return (
                      <td key={col.key} className="border border-slate-200 p-1">
                        {col.type === 'select' ? (
                          <select
                            className="w-full rounded border-0 bg-transparent px-1.5 py-1.5 text-xs outline-none focus:bg-orange-50"
                            value={row[col.key] || ''}
                            onChange={(e) => updateCell(rIdx, col.key, e.target.value)}
                            onKeyDown={onKeyDown}
                          >
                            <option value="">—</option>
                            {(col.options || []).map((o) => (
                              <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={col.type}
                            step={col.type === 'number' ? 'any' : undefined}
                            placeholder={col.placeholder}
                            className="w-full rounded border-0 bg-transparent px-1.5 py-1.5 text-xs outline-none focus:bg-orange-50"
                            value={row[col.key] || ''}
                            onChange={(e) => updateCell(rIdx, col.key, e.target.value)}
                            onKeyDown={onKeyDown}
                          />
                        )}
                      </td>
                    );
                  })}
                  <td className="border border-slate-200 p-1 text-center">
                    <button
                      type="button"
                      onClick={() => removeRow(rIdx)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" onClick={addRow} className="btn-secondary mt-3 !py-1.5 !text-xs">
            <Plus className="h-3.5 w-3.5" /> Add Row
          </button>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3">
          <span className="text-xs text-slate-500">{rows.length} rows ready (blank rows are skipped)</span>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="button" disabled={saving} className="btn-primary" onClick={handleSave}>
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save All Rows'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
