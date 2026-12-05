import React, { useState } from 'react';
import { useStore } from '../store';
import { Download, X } from 'lucide-react';

function filenameFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split('/').pop();
    return last ? decodeURIComponent(last) : 'download';
  } catch { return 'download'; }
}

function typeLabel(ct?: string, url?: string): string {
  if (ct) return ct.split(';')[0];
  const ext = (url || '').split('.').pop()?.toLowerCase();
  return ext ? ext.toUpperCase() : 'File';
}

export default function DownloadDetectedDialog() {
  const { detectedResource, setDetectedResource, upsertDownload, pushToast } = useStore();
  const [busy, setBusy] = useState(false);
  if (!detectedResource) return null;
  const r = detectedResource;
  const filename = filenameFromUrl(r.url);

  const start = async () => {
    setBusy(true);
    try {
      const item = await window.yoozD.downloads.enqueue({ url: r.url, filename });
      upsertDownload(item);
      pushToast({ title: 'Download started', body: item.filename });
    } catch (e: any) {
      pushToast({ title: 'Failed to start', body: e?.message });
    } finally {
      setBusy(false);
      setDetectedResource(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="card p-6 w-[440px] max-w-[90vw]">
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-2">
            <Download size={20} className="text-[var(--accent)]" />
            <span className="font-semibold">Downloadable file detected</span>
          </div>
          <button onClick={() => setDetectedResource(null)} className="text-[var(--muted)] hover:text-[var(--text)]"><X size={16} /></button>
        </div>
        <div className="space-y-1 text-sm">
          <div className="font-medium break-all">{filename}</div>
          <div className="text-[var(--muted)]">{typeLabel(r.contentType, r.url)}</div>
          <div className="text-[var(--muted)] text-xs break-all">{r.url}</div>
        </div>
        <div className="flex gap-2 mt-5 justify-end">
          <button className="btn btn-ghost" onClick={() => setDetectedResource(null)}>Ignore</button>
          <button className="btn btn-primary" onClick={start} disabled={busy}>{busy ? 'Starting...' : 'Download with yoozD'}</button>
        </div>
      </div>
    </div>
  );
}
