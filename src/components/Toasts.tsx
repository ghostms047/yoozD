import React from 'react';
import { useStore } from '../store';
import { X } from 'lucide-react';

export default function Toasts() {
  const { toasts, removeToast } = useStore();
  return (
    <div className="fixed bottom-4 right-4 z-50 space-y-2 w-80">
      {toasts.map(t => (
        <div key={t.id} className="card px-4 py-3 shadow-lg flex items-start gap-3">
          <div className="flex-1">
            <div className="text-sm font-medium">{t.title}</div>
            {t.body && <div className="text-xs text-[var(--muted)] mt-0.5 break-all">{t.body}</div>}
          </div>
          <button onClick={() => removeToast(t.id)} className="text-[var(--muted)] hover:text-[var(--text)]"><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}
