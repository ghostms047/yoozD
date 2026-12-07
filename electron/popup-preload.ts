import { contextBridge, ipcRenderer } from 'electron';

/**
 * Preload for sandboxed YDE extension popups.
 * Only permission-checked YDE APIs are exposed; no Node, Electron or filesystem
 * access reaches the popup. The main process validates the sender window and
 * every permission on each call.
 */

function invoke(method: string, args: any[] = []) {
  return ipcRenderer.invoke('extensions:popupApi', { method, args });
}

const api = {
  getInfo: () => invoke('info'),
  tabs: {
    query: () => invoke('tabs.query'),
    create: (opts: any) => invoke('tabs.create', [opts]),
  },
  downloads: {
    start: (opts: any) => invoke('downloads.start', [opts]),
    list: () => invoke('downloads.list'),
  },
  download: (opts: any) => invoke('downloads.start', [opts]),
  storage: {
    get: (key: string) => invoke('storage.get', [key]),
    set: (key: string, value: any) => invoke('storage.set', [key, value]),
    remove: (key: string) => invoke('storage.remove', [key]),
  },
  notifications: {
    show: (n: any) => invoke('notifications.show', [n]),
  },
  close: () => ipcRenderer.invoke('extensions:closePopup'),
};

contextBridge.exposeInMainWorld('yoozD', api);
