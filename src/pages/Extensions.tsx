import React, { useEffect, useRef } from 'react';
import { useStore } from '../store';
import { Upload, Trash2, ToggleLeft, ToggleRight, Puzzle } from 'lucide-react';

export default function Extensions() {
  const { extensions, setExtensions, pushToast } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = async () => setExtensions(await window.yoozD.extensions.list());

  useEffect(() => { reload(); }, []);

  const install = async (file: File) => {
    // save file to temp via main? We need a path. Use dialog? Instead prompt for path.
    // Since renderer can't pass File path easily, ask user for file path via prompt.
    const p = prompt('Enter full path to .yde file:');
    if (!p) return;
    const ext = await window.yoozD.extensions.install(p);
    if (ext) { pushToast({ title: 'Extension installed', body: ext.manifest.name }); reload(); }
    else pushToast({ title: 'Install failed' });
  };

  const toggle = async (id: string, enabled: boolean) => {
    await window.yoozD.extensions.setEnabled(id, !enabled);
    reload();
  };

  const remove = async (id: string) => {
    if (!confirm('Remove this extension?')) return;
    await window.yoozD.extensions.remove(id);
    reload();
  };

  return (
    <div className="h-full flex flex-col">
      <div className="p-6 pb-3 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Extensions</h1>
        <button className="btn btn-primary" onClick={() => { const p = prompt('Path to .yde file:'); if (p) window.yoozD.extensions.install(p).then(() => reload()); }}>
          <Upload size={14} className="inline mr-1" /> Install .yde
        </button>
      </div>
      <div className="flex-1 overflow-auto px-6 pb-6 space-y-2">
        {extensions.length === 0 ? (
          <div className="card p-8 text-center text-[var(--muted)] text-sm">
            <Puzzle size={32} className="mx-auto mb-2 opacity-50" />
            No extensions installed. Drop or install a .yde package to get started.
          </div>
        ) : extensions.map(e => (
          <div key={e.id} className="card p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--panel-2)] flex items-center justify-center text-[var(--accent)]"><Puzzle size={20} /></div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium">{e.manifest.name}</div>
              <div className="text-xs text-[var(--muted)]">v{e.manifest.version} • {e.manifest.author || 'Unknown'} • {(e.manifest.permissions || []).join(', ') || 'no permissions'}</div>
            </div>
            <button className="btn btn-ghost p-2" onClick={() => toggle(e.id, e.enabled)}>
              {e.enabled ? <ToggleRight size={20} className="text-[var(--accent)]" /> : <ToggleLeft size={20} />}
            </button>
            <button className="btn btn-ghost text-xs" onClick={async () => { const r = await window.yoozD.extensions.run(e.id); alert(r.ok ? 'Extension ran successfully' : 'Run failed: ' + r.error); }}>Run</button>
            <button className="btn btn-ghost p-2 text-[var(--danger)]" onClick={() => remove(e.id)}><Trash2 size={16} /></button>
          </div>
        ))}
      </div>
      <input ref={fileRef} type="file" accept=".yde,.zip" className="hidden" />
    </div>
  );
}
