import React, { useState } from 'react';
import type { DownloadItem } from '../../electron/types';
import { useStore } from '../store';
import { Link, Search, Plus } from 'lucide-react';

export default function Home() {
  const { setPage, downloads, pushToast, upsertDownload } = useStore();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const start = async () => {
    if (!url.trim()) return;
    setBusy(true);
    try {
      const item = await window.yoozD.downloads.enqueue({ url: url.trim() });
      upsertDownload(item);
      setUrl('');
      pushToast({ title: 'Download started', body: item.filename });
    } catch (e: any) {
      pushToast({ title: 'Failed to start', body: e?.message });
    } finally { setBusy(false); }
  };

  const active = downloads.filter(d => d.status === 'downloading' || d.status === 'queued');
  const recent = downloads.slice(0, 6);

  return (
    <div className="h-full overflow-auto p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Good day 👋</h1>
        <p className="text-[var(--muted)] text-sm mt-1">Find, understand, and download files with yoozD.</p>
      </div>

      <div className="card p-5">
        <div className="text-sm font-medium mb-3 flex items-center gap-2"><Link size={16} /> Quick Download</div>
        <div className="flex gap-2">
          <input className="input" placeholder="Paste download link..." value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => e.key === 'Enter' && start()} />
          <button className="btn btn-primary whitespace-nowrap" onClick={start} disabled={busy}>{busy ? 'Starting…' : 'Start Download'}</button>
        </div>
        <div className="text-xs text-[var(--muted)] mt-2">Tip: you can also drag & drop a URL anywhere, or paste with Ctrl+K.</div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <QuickAction label="Browser" sub="Browse & find files" onClick={() => setPage('browser')} icon={<Search size={20} />} />
        <QuickAction label="Downloads" sub={`${active.length} active`} onClick={() => setPage('downloads')} icon={<DownloadIcon />} />
        <QuickAction label="Extensions" sub="Manage .yde" onClick={() => setPage('extensions')} icon={<Plus size={20} />} />
      </div>

      {active.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold mb-3">Active Downloads</h2>
          <div className="space-y-2">
            {active.map(d => <DownloadRow key={d.id} item={d} compact />)}
          </div>
        </section>
      )}

      <section>
        <h2 className="text-lg font-semibold mb-3">Recent Downloads</h2>
        {recent.length === 0 ? (
          <div className="card p-6 text-center text-[var(--muted)] text-sm">No downloads yet. Paste a link above to get started.</div>
        ) : (
          <div className="space-y-2">{recent.map(d => <DownloadRow key={d.id} item={d} compact />)}</div>
        )}
      </section>
    </div>
  );
}

function QuickAction({ label, sub, onClick, icon }: any) {
  return (
    <button onClick={onClick} className="card p-4 text-left hover:border-[var(--accent)] transition">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: 'var(--panel-2)', color: 'var(--accent)' }}>{icon}</div>
        <div>
          <div className="font-medium">{label}</div>
          <div className="text-xs text-[var(--muted)]">{sub}</div>
        </div>
      </div>
    </button>
  );
}

function DownloadIcon() { return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>; }

function DownloadRow({ item, compact }: { item: DownloadItem; compact?: boolean }) {
  const pct = item.totalSize > 0 ? Math.min(100, (item.downloadedSize / item.totalSize) * 100) : 0;
  return (
    <div className="card p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium truncate">{item.filename}</div>
          <div className="text-xs text-[var(--muted)]">{item.category} • {formatBytes(item.totalSize)}</div>
        </div>
        <div className="text-xs text-[var(--muted)]">{item.status}</div>
      </div>
      {item.status === 'downloading' && (
        <div className="mt-2">
          <div className="progress-bar"><div className="progress-fill" style={{ width: `${pct}%` }} /></div>
          <div className="flex justify-between text-[11px] text-[var(--muted)] mt-1">
            <span>{pct.toFixed(1)}%</span>
            <span>{formatBytes(item.speed)}/s</span>
            <span>ETA {formatEta(item.eta)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function formatBytes(b: number) {
  if (!b || b <= 0) return '—';
  const units = ['B','KB','MB','GB','TB'];
  let i = 0; let v = b;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[i]}`;
}
function formatEta(s: number) {
  if (!s || !isFinite(s)) return '—';
  const m = Math.floor(s / 60); const sec = Math.floor(s % 60);
  return m > 0 ? `${m}m ${sec}s` : `${sec}s`;
}
