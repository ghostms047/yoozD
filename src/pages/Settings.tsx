import React, { useEffect, useState } from 'react';
import { useStore } from '../store';
import { Shield, ShieldCheck, Trash2 } from 'lucide-react';

const PROTECTIONS = {
  standard: [
    'Website permissions default to deny (camera, microphone, location, USB, serial, Bluetooth, MIDI, notifications are denied unless safe-listed).',
    'Clipboard read is always denied to websites.',
    'Only http(s) navigation is allowed inside webviews; file:, javascript: and devtools: are blocked.',
    'Downloads are checked for extension/content-type mismatches before they run.',
    'Webviews are sandboxed with context isolation and no Node access.',
  ],
  mooshtaba: [
    'Every website permission is denied, including camera, microphone, notifications, geolocation, clipboard, MIDI, USB, serial, Bluetooth, sensors and popups.',
    'Popups are blocked; safe external links open in your system browser instead.',
    'Only http(s) navigation is allowed; javascript:, file:, data: and devtools: are blocked.',
    'Clipboard monitoring is turned off and never re-enabled automatically.',
    'Extension APIs stay off until you explicitly grant each permission; extension popups run with a strict CSP and no filesystem, Node or Electron access.',
    'Downloads flagged as executable or type-mismatched show a warning and are never opened automatically.',
  ],
} as const;

const PRIVACY_ACTIONS = [
  { key: 'cookies', label: 'Clear cookies', opts: { cookies: true } },
  { key: 'cache', label: 'Clear cache', opts: { cache: true } },
  { key: 'siteData', label: 'Clear site data', opts: { siteData: true } },
  { key: 'browsingData', label: 'Clear all browsing data', opts: { browsingData: true } },
];

export default function SettingsPage() {
  const { settings, setSettings, pushToast, setTheme } = useStore();
  const [local, setLocal] = useState<any>(null);
  const [clearing, setClearing] = useState<string | null>(null);

  useEffect(() => { if (settings) setLocal({ ...settings }); }, [settings]);

  if (!local) return <div className="p-6 text-[var(--muted)]">Loading settings…</div>;

  const mode: 'standard' | 'mooshtaba' = local.securityMode === 'mooshtaba' ? 'mooshtaba' : 'standard';

  const save = async () => {
    const next = await window.yoozD.settings.set(local);
    setSettings(next);
    setLocal({ ...next });
    setTheme(next.theme === 'light' ? 'light' : 'dark');
    pushToast({ title: 'Settings saved' });
  };

  const clear = async (key: string, label: string, opts: any) => {
    setClearing(key);
    try {
      await window.yoozD.privacy.clear(opts);
      pushToast({ title: label });
    } catch (e: any) {
      pushToast({ title: 'Could not clear data', body: e?.message });
    } finally {
      setClearing(null);
    }
  };

  return (
    <div className="h-full overflow-auto p-6 space-y-6 max-w-3xl">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <Section title="Security mode">
        <div className="grid grid-cols-2 gap-3">
          <ModeCard
            active={mode === 'standard'}
            icon={<Shield size={18} />}
            title="Standard"
            subtitle="Balanced browsing with safe defaults"
            onClick={() => setLocal({ ...local, securityMode: 'standard' })}
          />
          <ModeCard
            active={mode === 'mooshtaba'}
            icon={<ShieldCheck size={18} />}
            title="🛡 Mooshtaba"
            subtitle="Hardened: deny everything by default"
            onClick={() => setLocal({ ...local, securityMode: 'mooshtaba', clipboardMonitoring: false })}
          />
        </div>
        <ul className="mt-2 space-y-1 text-xs text-[var(--muted)] list-disc pl-5">
          {PROTECTIONS[mode].map((p) => <li key={p}>{p}</li>)}
        </ul>
        <p className="text-xs text-[var(--muted)]">
          Mooshtaba applies stricter controls than standard mode. It is not a claim of being universally
          more secure than any other browser — it documents the restrictions yoozD can actually enforce.
        </p>
      </Section>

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
        <p className="text-xs text-[var(--muted)]">
          This is the ceiling. yoozD starts with a conservative number of connections and ramps up only
          while throughput improves, backing off if the server throttles.
        </p>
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
          <input type="checkbox" checked={local.clipboardMonitoring} disabled={mode === 'mooshtaba'} onChange={e => setLocal({ ...local, clipboardMonitoring: e.target.checked })} />
        </Row>
        <p className="text-xs text-[var(--muted)]">
          {mode === 'mooshtaba'
            ? 'Disabled in Mooshtaba: clipboard contents are never read automatically.'
            : 'Only http(s) download links are read from the clipboard. Clipboard contents are never logged.'}
        </p>
      </Section>

      <Section title="Privacy & site data">
        <div className="flex flex-wrap gap-2">
          {PRIVACY_ACTIONS.map(a => (
            <button key={a.key} className="btn btn-ghost border border-[var(--border)] text-xs" disabled={clearing !== null} onClick={() => clear(a.key, a.label, a.opts)}>
              <Trash2 size={13} className="inline mr-1" />{clearing === a.key ? 'Clearing…' : a.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-[var(--muted)]">
          Applies to cookies, cache, site data and browsing data across the browser session. Nothing is
          deleted unless you press one of these buttons.
        </p>
      </Section>

      <button className="btn btn-primary" onClick={save}>Save Settings</button>
    </div>
  );
}

function ModeCard({ active, icon, title, subtitle, onClick }: any) {
  return (
    <button
      onClick={onClick}
      className={`card p-4 text-left transition ${active ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'hover:border-[var(--muted)]'}`}
    >
      <div className="flex items-center gap-2 font-medium text-sm">{icon}{title}</div>
      <div className="text-xs text-[var(--muted)] mt-1">{subtitle}</div>
      <div className={`text-[11px] mt-2 ${active ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}`}>{active ? 'Active' : 'Select'}</div>
    </button>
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
