import React, { useEffect, useState } from 'react';
import { useStore } from '../store';

export default function SettingsPage() {
  const { settings, setSettings, pushToast, setTheme } = useStore();
  const [local, setLocal] = useState<any>(null);

  useEffect(() => { if (settings) setLocal({ ...settings }); }, [settings]);

  if (!local) return <div className="p-6 text-[var(--muted)]">Loading settings…</div>;

  const save = async () => {
    const next = await window.yoozD.settings.set(local);
    setSettings(next);
    setTheme(next.theme === 'light' ? 'light' : 'dark');
    pushToast({ title: 'Settings saved' });
  };

  return (
    <div className="h-full overflow-auto p-6 space-y-6 max-w-3xl">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <Section title="Appearance">
        <Row label="Theme">
          <select className="input w-40" value={local.theme} onChange={e => setLocal({ ...local, theme: e.target.value })}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="system">System</option>
          </select>
        </Row>
        <Row label="Reduced motion">
          <input type="checkbox" checked={local.reducedMotion} onChange={e => setLocal({ ...local, reducedMotion: e.target.checked })} />
        </Row>
      </Section>

      <Section title="Downloads">
        <Row label="Max connections per download">
          <input type="number" className="input w-24" min={1} max={64} value={local.maxConnections} onChange={e => setLocal({ ...local, maxConnections: Number(e.target.value) })} />
        </Row>
        <Row label="Max concurrent downloads">
          <input type="number" className="input w-24" min={1} max={10} value={local.maxConcurrentDownloads} onChange={e => setLocal({ ...local, maxConcurrentDownloads: Number(e.target.value) })} />
        </Row>
        <Row label="Global speed limit (KB/s, 0 = unlimited)">
          <input type="number" className="input w-24" min={0} value={Math.round(local.globalSpeedLimit / 1024)} onChange={e => setLocal({ ...local, globalSpeedLimit: Number(e.target.value) * 1024 })} />
        </Row>
        <Row label="Default save folder">
          <input className="input" value={local.defaultSavePath} onChange={e => setLocal({ ...local, defaultSavePath: e.target.value })} placeholder="Leave empty for system Downloads" />
        </Row>
      </Section>

      <Section title="Browser">
        <Row label="Default search engine">
          <select className="input w-40" value={local.searchEngine} onChange={e => setLocal({ ...local, searchEngine: e.target.value })}>
            <option value="google">Google</option>
            <option value="bing">Bing</option>
            <option value="duckduckgo">DuckDuckGo</option>
            <option value="brave">Brave</option>
            <option value="yahoo">Yahoo</option>
            <option value="ecosia">Ecosia</option>
            <option value="startpage">Startpage</option>
          </select>
        </Row>
        <Row label="Clipboard monitoring">
          <input type="checkbox" checked={local.clipboardMonitoring} onChange={e => setLocal({ ...local, clipboardMonitoring: e.target.checked })} />
        </Row>
      </Section>

      <button className="btn btn-primary" onClick={save}>Save Settings</button>
    </div>
  );
}

function Section({ title, children }: any) {
  return (
    <div className="card p-5">
      <div className="font-semibold mb-3">{title}</div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}
function Row({ label, children }: any) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm">{label}</span>
      {children}
    </div>
  );
}
