import React, { useEffect } from 'react';
import { useStore } from '../store';
import { X } from 'lucide-react';

function ToastItem({ id, title, body }: { id: string; title: string; body?: string }) {
  const removeToast = useStore(s => s.removeToast);
  useEffect(() => {
    const t = setTimeout(() => removeToast(id), 4500);
    return () => clearTimeout(t);
  }, [id, removeToast]);
  return (
    <div className="card px-4 py-3 shadow-lg flex items-start gap-3">
      <div className="flex-1">
        <div className="text-sm font-medium">{title}</div>
        {body && <div className="text-xs text-[var(--muted)] mt-0.5 break-all">{body}</div>}
      </div>
      <button onClick={() => removeToast(id)} className="text-[var(--muted)] hover:text-[var(--text)]"><X size={14} /></button>
    </div>
  );
}

export default function Toasts() {
  const toasts = useStore(s => s.toasts);
  return (
    <div className="fixed bottom-4 right-4 z-50 space-y-2 w-80">
      {toasts.map(t => (
        <ToastItem key={t.id} id={t.id} title={t.title} body={t.body} />
      ))}
    </div>
  );
}
