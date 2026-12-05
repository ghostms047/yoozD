import type { DownloadItem, Settings, InstalledExtension } from '../../electron/types';

export {};

declare global {
  interface Window {
    yoozD: {
      downloads: {
        getAll: () => Promise<DownloadItem[]>;
        enqueue: (p: { url: string; filename?: string; savePath?: string }) => Promise<DownloadItem>;
        pause: (id: string) => Promise<DownloadItem>;
        resume: (id: string) => Promise<DownloadItem>;
        cancel: (id: string) => Promise<DownloadItem>;
        retry: (id: string) => Promise<DownloadItem>;
        remove: (id: string) => Promise<boolean>;
        openFile: (p: string) => Promise<boolean>;
        openFolder: (p: string) => Promise<boolean>;
        chooseSavePath: (filename: string) => Promise<string | null>;
      };
      settings: { get: () => Promise<Settings>; set: (s: any) => Promise<Settings> };
      tabs: { create: (opts?: any) => Promise<any> };
      app: { openExternal: (u: string) => Promise<boolean>; getDownloadsPath: () => Promise<string>; getVersion: () => Promise<string> };
      extensions: {
        list: () => Promise<InstalledExtension[]>;
        install: (p: string) => Promise<InstalledExtension | null>;
        setEnabled: (id: string, enabled: boolean) => Promise<boolean>;
        remove: (id: string) => Promise<boolean>;
        run: (id: string) => Promise<{ ok: boolean; error?: string }>;
        permissions: () => Promise<string[]>;
        validateManifest: (m: any) => Promise<{ ok: boolean; errors: string[] }>;
      };
      on: (channel: string, cb: (...args: any[]) => void) => () => void;
    };
  }
}
