import { contextBridge, ipcRenderer } from 'electron';

const ALLOWED_EVENTS = [
  'download:progress',
  'download:complete',
  'download:error',
  'download:detected',
  'resource:detected',
  'clipboard:detected',
  'ext:notification',
  'ext:tabCreate',
];

const api = {
  downloads: {
    getAll: () => ipcRenderer.invoke('downloads:getAll'),
    enqueue: (payload: { url: string; filename?: string; savePath?: string }) => ipcRenderer.invoke('downloads:enqueue', payload),
    pause: (id: string) => ipcRenderer.invoke('downloads:pause', id),
    resume: (id: string) => ipcRenderer.invoke('downloads:resume', id),
    cancel: (id: string) => ipcRenderer.invoke('downloads:cancel', id),
    retry: (id: string) => ipcRenderer.invoke('downloads:retry', id),
    remove: (id: string) => ipcRenderer.invoke('downloads:remove', id),
    openFile: (p: string) => ipcRenderer.invoke('downloads:openFile', p),
    openFolder: (p: string) => ipcRenderer.invoke('downloads:openFolder', p),
    chooseSavePath: (filename: string) => ipcRenderer.invoke('downloads:chooseSavePath', filename),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (s: any) => ipcRenderer.invoke('settings:set', s),
  },
  tabs: {
    create: (opts?: any) => ipcRenderer.invoke('tabs:create', opts),
    sync: (tabs: { id: string; url: string; title: string }[]) => ipcRenderer.invoke('tabs:sync', tabs),
  },
  app: {
    openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
    getDownloadsPath: () => ipcRenderer.invoke('app:getDownloadsPath'),
    getVersion: () => ipcRenderer.invoke('app:getVersion'),
  },
  privacy: {
    clear: (opts: { cookies?: boolean; cache?: boolean; siteData?: boolean; browsingData?: boolean }) => ipcRenderer.invoke('privacy:clear', opts),
    info: () => ipcRenderer.invoke('privacy:info'),
  },
  extensions: {
    list: () => ipcRenderer.invoke('extensions:list'),
    install: (filePath: string) => ipcRenderer.invoke('extensions:install', filePath),
    setEnabled: (id: string, enabled: boolean) => ipcRenderer.invoke('extensions:setEnabled', id, enabled),
    remove: (id: string) => ipcRenderer.invoke('extensions:remove', id),
    run: (id: string) => ipcRenderer.invoke('extensions:run', id),
    permissions: () => ipcRenderer.invoke('extensions:permissions'),
    validateManifest: (m: any) => ipcRenderer.invoke('extensions:validateManifest', m),
    openPopup: (req: { id: string; anchor?: { x: number; y: number; width: number; height: number } }) =>
      ipcRenderer.invoke('extensions:openPopup', req),
    getGrants: (id: string) => ipcRenderer.invoke('extensions:getGrants', id),
    setGrants: (id: string, perms: string[]) => ipcRenderer.invoke('extensions:setGrants', id, perms),
  },
  on: (channel: string, cb: (...args: any[]) => void) => {
    if (ALLOWED_EVENTS.includes(channel)) {
      const listener = (_e: any, ...args: any[]) => cb(...args);
      ipcRenderer.on(channel, listener);
      return () => ipcRenderer.removeListener(channel, listener);
    }
    return () => {};
  },
};

contextBridge.exposeInMainWorld('yoozD', api);
