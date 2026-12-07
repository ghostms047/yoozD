import React, { useEffect } from 'react';
import { useStore } from './store';
import Sidebar from './components/Sidebar';
import Toasts from './components/Toasts';
import DownloadDetectedDialog from './components/DownloadDetectedDialog';
import Home from './pages/Home';
import Downloads from './pages/Downloads';
import Browser from './pages/Browser';
import Library from './pages/Library';
import Extensions from './pages/Extensions';
import SettingsPage from './pages/Settings';
import { DownloadItem, Settings } from '../electron/types';

const pageMap: Record<string, React.ComponentType> = {
  home: Home,
  downloads: Downloads,
  browser: Browser,
  library: Library,
  bookmarks: Library,
  history: Library,
  extensions: Extensions,
  settings: SettingsPage,
};

export default function App() {
  const { page, theme, setTheme, setDownloads, setSettings, setExtensions, upsertDownload, pushToast, setClipboardDetected, clipboardDetected, setDetectedDownload, setDetectedResource, addTab, setPage } = useStore();

  useEffect(() => {
    const y = window.yoozD;
    y.settings.get().then((s: Settings) => {
      setSettings(s);
      setTheme(s.theme === 'light' ? 'light' : 'dark');
    });
    y.downloads.getAll().then((d: DownloadItem[]) => setDownloads(d));
    y.extensions.list().then((e: any) => setExtensions(e));
    const offs: (() => void)[] = [];
    offs.push(y.on('download:progress', (d: DownloadItem) => upsertDownload(d)));
    offs.push(y.on('download:complete', (d: DownloadItem) => { upsertDownload(d); pushToast({ title: 'Download complete', body: d.filename }); }));
    offs.push(y.on('download:error', ({ item, message }: any) => { upsertDownload(item); pushToast({ title: 'Download failed', body: message }); }));
    offs.push(y.on('download:detected', (d: DownloadItem) => { setDetectedDownload(d); pushToast({ title: 'Download detected', body: d.filename }); }));
    offs.push(y.on('resource:detected', (r: any) => { setDetectedResource(r); }));
    offs.push(y.on('clipboard:detected', ({ url }: any) => setClipboardDetected(url)));
    offs.push(y.on('ext:tabCreate', ({ url }: any) => {
      if (typeof url !== 'string' || !/^https?:\/\//.test(url)) return;
      addTab({ id: crypto.randomUUID(), url, title: 'New Tab', isLoading: false, isPrivate: false });
      setPage('browser');
    }));
    offs.push(y.on('ext:notification', ({ title, body }: any) => pushToast({ title: String(title || 'Extension'), body })));
    return () => offs.forEach(o => o());
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.classList.toggle('light', theme === 'light');
  }, [theme]);

  const Page = pageMap[page] || Home;
  return (
    <div className="flex h-full w-full">
      <Sidebar />
      <main className="flex-1 overflow-hidden relative">
        {clipboardDetected && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 card px-4 py-2 flex items-center gap-3 shadow-lg">
            <span className="text-sm">Download link detected: <span className="text-[var(--muted)]">{clipboardDetected.slice(0, 60)}</span></span>
            <button className="btn btn-primary text-xs" onClick={async () => { const it = await window.yoozD.downloads.enqueue({ url: clipboardDetected }); upsertDownload(it); pushToast({ title: 'Download started', body: it.filename }); setClipboardDetected(null); }}>Download</button>
            <button className="btn btn-ghost text-xs" onClick={() => setClipboardDetected(null)}>Ignore</button>
          </div>
        )}
        <Page />
      </main>
      <Toasts />
      <DownloadDetectedDialog />
    </div>
  );
}
