import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';

export function UndoToast({
  message,
  onUndo,
  onDismiss,
  seconds = 10,
}: {
  message: string | null;
  onUndo: () => Promise<void> | void;
  onDismiss: () => void;
  seconds?: number;
}) {
  const [left, setLeft] = useState(seconds);

  useEffect(() => {
    if (!message) return;
    setLeft(seconds);
    const iv = setInterval(() => {
      setLeft((prev) => {
        if (prev <= 1) {
          clearInterval(iv);
          onDismiss();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [message, seconds]);

  if (!message) return null;

  return (
    <div className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-2xl lg:bottom-6">
      <span>{message}</span>
      <button
        type="button"
        onClick={async () => {
          await onUndo();
          onDismiss();
        }}
        className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-orange-500"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        Undo ({left}s)
      </button>
      <button type="button" onClick={onDismiss} className="text-slate-400 hover:text-white">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
