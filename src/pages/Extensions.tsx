import React, { useEffect, useState } from 'react';
import { useStore } from '../store';
import { Upload, Trash2, ToggleLeft, ToggleRight, Puzzle, ShieldCheck, ExternalLink, X, Play } from 'lucide-react';
import type { InstalledExtension } from '../../electron/types';

export default function Extensions() {
  const { extensions, setExtensions, pushToast, settings } = useStore();
  const [permFor, setPermFor] = useState<string | null>(null);
  const [grants, setGrants] = useState<string[]>([]);
  const mooshtaba = settings?.securityMode === 'mooshtaba';

  const reload = async () => setExtensions(await window.yoozD.extensions.list());

  useEffect(() => { reload(); }, []);

  const install = async () => {
    const p = prompt('Enter full path to .yde file:');
    if (!p) return;
    const ext = await window.yoozD.extensions.install(p);
    if (ext) { pushToast({ title: 'Extension installed', body: ext.manifest.name }); reload(); }
    else pushToast({ title: 'Install failed', body: 'Invalid manifest or unreadable package' });
  };

  const toggle = async (id: string, enabled: boolean) => {
    await window.yoozD.extensions.setEnabled(id, !enabled);
    reload();
  };

  const remove = async (id: string) => {
    if (!confirm('Remove this extension and its isolated storage?')) return;
    await window.yoozD.extensions.remove(id);
    reload();
  };

  const openPermissions = async (ext: InstalledExtension) => {
    setPermFor(ext.id);
    setGrants(await window.yoozD.extensions.getGrants(ext.id));
  };

  const saveGrants = async () => {
    if (!permFor) return;
    await window.yoozD.extensions.setGrants(permFor, grants);
    setPermFor(null);
    reload();
    pushToast({ title: 'Permissions updated' });
  };

  const openPopup = async (ext: InstalledExtension, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const res = await window.yoozD.extensions.openPopup({
      id: ext.id,
      anchor: {
        x: Math.round(window.screenX + r.left),
        y: Math.round(window.screenY + r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
      },
    });
    if (!res.ok) pushToast({ title: 'Popup unavailable', body: res.error });
  };

  const permExt = extensions.find(e => e.id === permFor) || null;

  return (
    <div className="h-full flex flex-col">
      <div className="p-6 pb-3 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Extensions</h1>
        <button className="btn btn-primary" onClick={install}>
          <Upload size={14} className="inline mr-1" /> Install .yde
        </button>
      </div>
      <div className="flex-1 overflow-auto px-6 pb-6 space-y-2">
        {extensions.length === 0 ? (
          <div className="card p-8 text-center text-[var(--muted)] text-sm">
            <Puzzle size={32} className="mx-auto mb-2 opacity-50" />
            No extensions installed. Install a .yde package to get started.
          </div>
        ) : extensions.map(e => {
          const permissions = e.manifest.permissions || [];
          const granted = e.grants || [];
          const hasPopup = !!e.manifest.ui?.popup;
          return (
            <div key={e.id} className="card p-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-[var(--panel-2)] flex items-center justify-center text-[var(--accent)] shrink-0"><Puzzle size={20} /></div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium">{e.manifest.name}</span>
                    <span className="text-xs text-[var(--muted)]">v{e.manifest.version}</span>
                    {e.manifest.author && <span className="text-xs text-[var(--muted)]">• {e.manifest.author}</span>}
                    {hasPopup && <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--panel-2)] text-[var(--accent)]">Popup: Available</span>}
                  </div>
                  {e.manifest.description && <div className="text-xs text-[var(--muted)] mt-0.5">{e.manifest.description}</div>}
                  <div className="text-xs text-[var(--muted)] mt-1">
                    Permissions: {permissions.length === 0 ? 'none' : permissions.join(', ')}
                  </div>
                  {permissions.length > 0 && (
                    <div className="text-xs mt-1">
                      <span className={granted.length === 0 ? 'text-[var(--warn)]' : 'text-[var(--muted)]'}>
                        Granted: {granted.length === 0 ? 'none' : granted.join(', ')}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {hasPopup && (
                    <button className="btn btn-ghost p-2" title="Open extension popup" onClick={(ev) => openPopup(e, ev.currentTarget)}>
                      <ExternalLink size={16} />
                    </button>
                  )}
                  <button className="btn btn-ghost text-xs" onClick={() => openPermissions(e)}>
                    <ShieldCheck size={14} className="inline mr-1" /> Permissions
                  </button>
                  <button className="btn btn-ghost p-2" title="Run extension" onClick={async () => { const r = await window.yoozD.extensions.run(e.id); pushToast({ title: r.ok ? 'Extension ran' : 'Run failed', body: r.error }); }}>
                    <Play size={14} />
                  </button>
                  <button className="btn btn-ghost p-2" title={e.enabled ? 'Disable' : 'Enable'} onClick={() => toggle(e.id, e.enabled)}>
                    {e.enabled ? <ToggleRight size={20} className="text-[var(--accent)]" /> : <ToggleLeft size={20} />}
                  </button>
                  <button className="btn btn-ghost p-2 text-[var(--danger)]" title="Remove" onClick={() => remove(e.id)}><Trash2 size={16} /></button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {permExt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setPermFor(null)}>
          <div className="card p-6 w-[460px] max-w-[92vw]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-1">
              <div>
                <div className="font-semibold">{permExt.manifest.name}</div>
                <div className="text-xs text-[var(--muted)]">Permission-controlled access</div>
              </div>
              <button onClick={() => setPermFor(null)} className="text-[var(--muted)] hover:text-[var(--text)]"><X size={16} /></button>
            </div>
            <p className="text-xs text-[var(--muted)] my-3">
              {mooshtaba
                ? 'Mooshtaba is active: only the permissions you tick below are active for this extension.'
                : 'Unticked permissions are revoked even in standard mode.'}
            </p>
            {(permExt.manifest.permissions || []).length === 0 ? (
              <div className="text-sm text-[var(--muted)]">This extension requests no permissions.</div>
            ) : (
              <div className="space-y-2">
                {(permExt.manifest.permissions || []).map(p => (
                  <label key={p} className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-mono text-xs">{p}</span>
                    <input
                      type="checkbox"
                      checked={grants.includes(p)}
                      onChange={(e) => setGrants(prev => e.target.checked ? [...prev, p] : prev.filter(x => x !== p))}
                    />
                  </label>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2 mt-5">
              <button className="btn btn-ghost" onClick={() => setPermFor(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={saveGrants}>Save permissions</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
