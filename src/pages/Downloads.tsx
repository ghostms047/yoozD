import React, { useState, useMemo } from 'react';
import { useStore } from '../store';
import { Play, Pause, X, RotateCw, FolderOpen, Trash2, Search, Filter } from 'lucide-react';

export default function Downloads() {
  const { downloads, upsertDownload, pushToast } = useStore();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'completed' | 'failed' | 'paused'>('all');
  const [cat, setCat] = useState('All');

  const filtered = useMemo(() => {
    return downloads.filter(d => {
      if (query && !d.filename.toLowerCase().includes(query.toLowerCase()) && !d.sourceDomain?.toLowerCase().includes(query.toLowerCase())) return false;
      if (filter === 'active' && !['downloading','queued'].includes(d.status)) return false;
      if (filter === 'completed' && d.status !== 'completed') return false;
      if (filter === 'failed' && d.status !== 'failed') return false;
      if (filter === 'paused' && d.status !== 'paused') return false;
      if (cat !== 'All' && d.category !== cat) return false;
      return true;
    });
  }, [downloads, query, filter, cat]);

  const cats = ['All','Videos','Music','Images','Documents','Archives','Programs','ISOs','Other'];

  const act = async (fn: () => Promise<any>, msg?: string) => {
    try { await fn(); } catch (e: any) { pushToast({ title: 'Action failed', body: e?.message }); }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="p-6 pb-3">
        <h1 className="text-2xl font-semibold mb-4">Downloads</h1>
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input className="input pl-10" placeholder="Search downloads..." value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          <div className="flex gap-1">
            {(['all','active','completed','failed','paused'] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)} className={`btn text-xs ${filter === f ? 'btn-primary' : 'btn-ghost'}`}>{f}</button>
            ))}
          </div>
        </div>
        <div className="flex gap-1 mt-2 flex-wrap">
          {cats.map(c => (
            <button key={c} onClick={() => setCat(c)} className={`text-xs px-2 py-1 rounded-md ${cat === c ? 'bg-[var(--accent)] text-[#062017]' : 'text-[var(--muted)] hover:bg-[var(--panel)]'}`}>{c}</button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-auto px-6 pb-6 space-y-2">
        {filtered.length === 0 ? (
          <div className="card p-8 text-center text-[var(--muted)] text-sm">No downloads match.</div>
        ) : filtered.map(d => (
          <DownloadCard key={d.id} item={d} act={act} upsert={upsertDownload} />
        ))}
      </div>
    </div>
  );
}

const DownloadCard = React.memo(function DownloadCard({ item, act, upsert }: any) {
  const pct = item.totalSize > 0 ? Math.min(100, (item.downloadedSize / item.totalSize) * 100) : 0;
  return (
    <div className="card p-4">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium truncate">{item.filename}</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--panel-2)] text-[var(--muted)]">{item.category}</span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full ${statusColor(item.status)}`}>{item.status}</span>
            {item.risk === 'high' && <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/20 text-red-400" title={(item.riskReasons || []).join(' • ')}>risky</span>}
            {item.risk === 'medium' && <span className="text-[10px] px-2 py-0.5 rounded-full bg-yellow-500/20 text-yellow-400" title={(item.riskReasons || []).join(' • ')}>check</span>}
          </div>
          <div className="text-xs text-[var(--muted)] mt-1">{item.sourceDomain} • {formatBytes(item.totalSize)}</div>
          {item.riskReasons && item.riskReasons.length > 0 && item.risk !== 'low' && (
            <div className="text-[11px] text-[var(--warn)] mt-1">{item.riskReasons[0]}</div>
          )}
          {item.status === 'downloading' && (
            <div className="mt-2">
              <div className="progress-bar"><div className="progress-fill" style={{ width: `${pct}%` }} /></div>
              <div className="flex justify-between text-[11px] text-[var(--muted)] mt-1">
                <span>{pct.toFixed(1)}% • {formatBytes(item.downloadedSize)} / {formatBytes(item.totalSize)}</span>
                <span>{formatBytes(item.speed)}/s • {item.connections} conn</span>
                <span>ETA {formatEta(item.eta)}</span>
              </div>
            </div>
          )}
          {item.error && <div className="text-xs text-[var(--danger)] mt-1">{item.error}</div>}
        </div>
        <div className="flex gap-1 shrink-0">
          {item.status === 'downloading' && <button className="btn btn-ghost p-2" title="Pause" onClick={() => act(() => window.yoozD.downloads.pause(item.id).then(upsert))}><Pause size={16} /></button>}
          {(item.status === 'paused' || item.status === 'failed' || item.status === 'queued') && <button className="btn btn-ghost p-2" title="Resume" onClick={() => act(() => window.yoozD.downloads.resume(item.id).then(upsert))}><Play size={16} /></button>}
          {item.status === 'failed' && <button className="btn btn-ghost p-2" title="Retry" onClick={() => act(() => window.yoozD.downloads.retry(item.id).then(upsert))}><RotateCw size={16} /></button>}
          {item.status !== 'completed' && item.status !== 'cancelled' && <button className="btn btn-ghost p-2" title="Cancel" onClick={() => act(() => window.yoozD.downloads.cancel(item.id).then(upsert))}><X size={16} /></button>}
          {item.status === 'completed' && <>
            <button className="btn btn-ghost p-2" title="Open file" onClick={() => window.yoozD.downloads.openFile(item.savePath)}><FolderOpen size={16} /></button>
            <button className="btn btn-ghost p-2" title="Open folder" onClick={() => window.yoozD.downloads.openFolder(item.savePath)}><FolderOpen size={16} /></button>
          </>}
          <button className="btn btn-ghost p-2 text-[var(--danger)]" title="Remove" onClick={() => act(async () => { await window.yoozD.downloads.remove(item.id); upsert({ ...item, status: 'cancelled' }); })}><Trash2 size={16} /></button>
        </div>
      </div>
    </div>
  );
});

function statusColor(s: string) {
  if (s === 'completed') return 'bg-green-500/20 text-green-400';
  if (s === 'downloading') return 'bg-cyan-500/20 text-cyan-400';
  if (s === 'failed') return 'bg-red-500/20 text-red-400';
  if (s === 'paused') return 'bg-yellow-500/20 text-yellow-400';
  return 'bg-gray-500/20 text-gray-400';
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
