import React from 'react';
import { useStore } from '../store';
import { Home, Download, Globe, Puzzle, Settings as SettingsIcon, Bookmark, History, Library as LibIcon, ShieldCheck } from 'lucide-react';

const items = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'browser', label: 'Browser', icon: Globe },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'library', label: 'Library', icon: LibIcon },
  { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
  { id: 'history', label: 'History', icon: History },
  { id: 'extensions', label: 'Extensions', icon: Puzzle },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

export default function Sidebar() {
  const { page, setPage, downloads, settings } = useStore();
  const active = downloads.filter(d => d.status === 'downloading' || d.status === 'queued').length;
  const mooshtaba = settings?.securityMode === 'mooshtaba';
  return (
    <aside className="w-60 shrink-0 bg-[var(--bg-2)] border-r border-[var(--border)] flex flex-col">
      <div className="px-4 py-4 flex items-center gap-2">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center text-lg font-bold" style={{ background: 'linear-gradient(135deg,#00f5a0,#00d9ff)', color: '#062017' }}>🐆</div>
        <div>
          <div className="font-semibold leading-tight">yoozD</div>
          <div className="text-[11px] text-[var(--muted)]">یوز دانلود</div>
        </div>
      </div>
      <nav className="flex-1 px-2 space-y-1">
        {items.map(it => {
          const Icon = it.icon;
          return (
            <button
              key={it.id}
              onClick={() => setPage(it.id)}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition ${page === it.id ? 'bg-[var(--panel-2)] text-[var(--accent)]' : 'text-[var(--text)] hover:bg-[var(--panel)]'}`}
            >
              <Icon size={18} />
              <span>{it.label}</span>
              {it.id === 'downloads' && active > 0 && (
                <span className="ml-auto text-xs px-2 py-0.5 rounded-full" style={{ background: 'var(--accent)', color: '#062017' }}>{active}</span>
              )}
            </button>
          );
        })}
      </nav>
      {mooshtaba && (
        <button
          onClick={() => setPage('settings')}
          title="Mooshtaba security mode is active"
          className="mx-3 mb-2 flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium"
          style={{ background: 'rgba(0,245,160,0.12)', color: 'var(--accent)', border: '1px solid var(--accent)' }}
        >
          <ShieldCheck size={14} /> 🛡 Mooshtaba
        </button>
      )}
      <div className="px-4 py-3 text-[11px] text-[var(--muted)] border-t border-[var(--border)]">
        Fast by nature. Smart by design.
      </div>
    </aside>
  );
}
