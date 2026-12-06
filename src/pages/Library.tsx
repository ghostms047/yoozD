import React, { useState, useMemo } from 'react';
import { useStore } from '../store';
import { Search } from 'lucide-react';

export default function Library() {
  const { downloads, page } = useStore();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'date' | 'name' | 'size'>('date');

  const filtered = useMemo(() => {
    let list = [...downloads];
    if (query) list = list.filter(d => d.filename.toLowerCase().includes(query.toLowerCase()));
    if (sort === 'name') list.sort((a, b) => a.filename.localeCompare(b.filename));
    else if (sort === 'size') list.sort((a, b) => b.totalSize - a.totalSize);
    else list.sort((a, b) => b.createdAt - a.createdAt);
    return list;
  }, [downloads, query, sort]);

  const title = page === 'bookmarks' ? 'Bookmarks' : page === 'history' ? 'History' : 'Download Library';

  return (
    <div className="h-full flex flex-col">
      <div className="p-6 pb-3">
        <h1 className="text-2xl font-semibold mb-4">{title}</h1>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input className="input pl-10" placeholder="Search..." value={query} onChange={e => setQuery(e.target.value)} />
          </div>
          <select className="input w-32" value={sort} onChange={e => setSort(e.target.value as any)}>
            <option value="date">Date</option>
            <option value="name">Name</option>
            <option value="size">Size</option>
          </select>
        </div>
      </div>
      <div className="flex-1 overflow-auto px-6 pb-6 space-y-2">
        {page === 'bookmarks' || page === 'history' ? (
          <div className="card p-8 text-center text-[var(--muted)] text-sm">
            {page === 'bookmarks' ? 'Bookmarks will appear here.' : 'Browsing history will appear here.'}
          </div>
        ) : filtered.length === 0 ? (
          <div className="card p-8 text-center text-[var(--muted)] text-sm">No downloads yet.</div>
        ) : filtered.map(d => (
          <div key={d.id} className="card p-3 flex items-center justify-between">
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">{d.filename}</div>
              <div className="text-xs text-[var(--muted)]">{d.category} • {formatBytes(d.totalSize)} • {new Date(d.createdAt).toLocaleString()}</div>
            </div>
            <span className={`text-xs px-2 py-1 rounded-full ${d.status === 'completed' ? 'bg-green-500/20 text-green-400' : 'bg-gray-500/20 text-gray-400'}`}>{d.status}</span>
          </div>
        ))}
      </div>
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
