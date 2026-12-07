import { create } from 'zustand';
import type { DownloadItem, Settings, TabInfo, InstalledExtension } from '../electron/types';

interface AppState {
  page: string;
  setPage: (p: string) => void;
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
  downloads: DownloadItem[];
  setDownloads: (d: DownloadItem[]) => void;
  upsertDownload: (d: DownloadItem) => void;
  settings: Settings | null;
  setSettings: (s: Settings) => void;
  tabs: TabInfo[];
  activeTabId: string | null;
  addTab: (t: TabInfo) => void;
  removeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  updateTab: (id: string, patch: Partial<TabInfo>) => void;
  extensions: InstalledExtension[];
  setExtensions: (e: InstalledExtension[]) => void;
  toasts: { id: string; title: string; body?: string }[];
  pushToast: (t: { title: string; body?: string }) => void;
  removeToast: (id: string) => void;
  detectedResource: {
    url: string;
    contentDisposition?: string;
    contentType?: string;
    risk?: { risk: string; reasons: string[] };
  } | null;
  setDetectedResource: (r: any) => void;
  detectedDownload: any | null;
  setDetectedDownload: (d: any) => void;
  clipboardDetected: string | null;
  setClipboardDetected: (u: string | null) => void;
}

export const useStore = create<AppState>((set) => ({
  page: 'home',
  setPage: (p) => set({ page: p }),
  theme: 'dark',
  setTheme: (t) => set({ theme: t }),
  downloads: [],
  setDownloads: (d) => set({ downloads: d }),
  upsertDownload: (d) => set((s) => {
    const idx = s.downloads.findIndex(x => x.id === d.id);
    if (idx >= 0) {
      const copy = [...s.downloads];
      copy[idx] = d;
      return { downloads: copy };
    }
    return { downloads: [d, ...s.downloads] };
  }),
  settings: null,
  setSettings: (s) => set({ settings: s }),
  tabs: [],
  activeTabId: null,
  addTab: (t) => set((s) => ({ tabs: [...s.tabs, t], activeTabId: t.id })),
  removeTab: (id) => set((s) => {
    const tabs = s.tabs.filter(t => t.id !== id);
    const activeTabId = s.activeTabId === id ? (tabs[tabs.length - 1]?.id ?? null) : s.activeTabId;
    return { tabs, activeTabId };
  }),
  setActiveTab: (id) => set({ activeTabId: id }),
  updateTab: (id, patch) => set((s) => ({ tabs: s.tabs.map(t => t.id === id ? { ...t, ...patch } : t) })),
  extensions: [],
  setExtensions: (e) => set({ extensions: e }),
  toasts: [],
  pushToast: (t) => set((s) => ({ toasts: [...s.toasts, { id: crypto.randomUUID(), ...t }] })),
  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter(t => t.id !== id) })),
  detectedResource: null,
  setDetectedResource: (r) => set({ detectedResource: r }),
  detectedDownload: null,
  setDetectedDownload: (d) => set({ detectedDownload: d }),
  clipboardDetected: null,
  setClipboardDetected: (u) => set({ clipboardDetected: u }),
}));
