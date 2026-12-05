import { contextBridge, ipcRenderer } from 'electron';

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
  tabs: { create: (opts?: any) => ipcRenderer.invoke('tabs:create', opts) },
  app: {
    openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
    getDownloadsPath: () => ipcRenderer.invoke('app:getDownloadsPath'),
    getVersion: () => ipcRenderer.invoke('app:getVersion'),
  },
  extensions: {
    list: () => ipcRenderer.invoke('extensions:list'),
    install: (filePath: string) => ipcRenderer.invoke('extensions:install', filePath),
    setEnabled: (id: string, enabled: boolean) => ipcRenderer.invoke('extensions:setEnabled', id, enabled),
    remove: (id: string) => ipcRenderer.invoke('extensions:remove', id),
    run: (id: string) => ipcRenderer.invoke('extensions:run', id),
    permissions: () => ipcRenderer.invoke('extensions:permissions'),
    validateManifest: (m: any) => ipcRenderer.invoke('extensions:validateManifest', m),
  },
  on: (channel: string, cb: (...args: any[]) => void) => {
    const allowed = ['download:progress', 'download:complete', 'download:error', 'download:detected', 'resource:detected', 'clipboard:detected', 'ext:notification', 'ext:tabCreate'];
    if (allowed.includes(channel)) {
      const listener = (_e: any, ...args: any[]) => cb(...args);
      ipcRenderer.on(channel, listener);
      return () => ipcRenderer.removeListener(channel, listener);
    }
    return () => {};
  },
};

contextBridge.exposeInMainWorld('yoozD', api);
declare global { interface Window { yoozD: typeof api } }
