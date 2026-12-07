import type { DownloadItem, Settings, InstalledExtension, RiskLevel } from '../../electron/types';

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
      tabs: {
        create: (opts?: any) => Promise<{ id: string; url: string }>;
        sync: (tabs: { id: string; url: string; title: string }[]) => Promise<boolean>;
      };
      app: { openExternal: (u: string) => Promise<boolean>; getDownloadsPath: () => Promise<string>; getVersion: () => Promise<string> };
      privacy: {
        clear: (opts: { cookies?: boolean; cache?: boolean; siteData?: boolean; browsingData?: boolean }) => Promise<boolean>;
        info: () => Promise<{ cacheBytes: number }>;
      };
      extensions: {
        list: () => Promise<InstalledExtension[]>;
        install: (p: string) => Promise<InstalledExtension | null>;
        setEnabled: (id: string, enabled: boolean) => Promise<boolean>;
        remove: (id: string) => Promise<boolean>;
        run: (id: string) => Promise<{ ok: boolean; error?: string }>;
        permissions: () => Promise<string[]>;
        validateManifest: (m: any) => Promise<{ ok: boolean; errors: string[] }>;
        openPopup: (req: { id: string; anchor?: { x: number; y: number; width: number; height: number } }) => Promise<{ ok: boolean; error?: string }>;
        getGrants: (id: string) => Promise<string[]>;
        setGrants: (id: string, perms: string[]) => Promise<boolean>;
      };
      on: (channel: string, cb: (...args: any[]) => void) => () => void;
    };
  }
}

export type { RiskLevel };
