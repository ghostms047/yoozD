"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const api = {
    downloads: {
        getAll: () => electron_1.ipcRenderer.invoke('downloads:getAll'),
        enqueue: (payload) => electron_1.ipcRenderer.invoke('downloads:enqueue', payload),
        pause: (id) => electron_1.ipcRenderer.invoke('downloads:pause', id),
        resume: (id) => electron_1.ipcRenderer.invoke('downloads:resume', id),
        cancel: (id) => electron_1.ipcRenderer.invoke('downloads:cancel', id),
        retry: (id) => electron_1.ipcRenderer.invoke('downloads:retry', id),
        remove: (id) => electron_1.ipcRenderer.invoke('downloads:remove', id),
        openFile: (p) => electron_1.ipcRenderer.invoke('downloads:openFile', p),
        openFolder: (p) => electron_1.ipcRenderer.invoke('downloads:openFolder', p),
        chooseSavePath: (filename) => electron_1.ipcRenderer.invoke('downloads:chooseSavePath', filename),
    },
    settings: {
        get: () => electron_1.ipcRenderer.invoke('settings:get'),
        set: (s) => electron_1.ipcRenderer.invoke('settings:set', s),
    },
    tabs: { create: (opts) => electron_1.ipcRenderer.invoke('tabs:create', opts) },
    app: {
        openExternal: (url) => electron_1.ipcRenderer.invoke('app:openExternal', url),
        getDownloadsPath: () => electron_1.ipcRenderer.invoke('app:getDownloadsPath'),
        getVersion: () => electron_1.ipcRenderer.invoke('app:getVersion'),
    },
    extensions: {
        list: () => electron_1.ipcRenderer.invoke('extensions:list'),
        install: (filePath) => electron_1.ipcRenderer.invoke('extensions:install', filePath),
        setEnabled: (id, enabled) => electron_1.ipcRenderer.invoke('extensions:setEnabled', id, enabled),
        remove: (id) => electron_1.ipcRenderer.invoke('extensions:remove', id),
        run: (id) => electron_1.ipcRenderer.invoke('extensions:run', id),
        permissions: () => electron_1.ipcRenderer.invoke('extensions:permissions'),
        validateManifest: (m) => electron_1.ipcRenderer.invoke('extensions:validateManifest', m),
    },
    on: (channel, cb) => {
        const allowed = ['download:progress', 'download:complete', 'download:error', 'download:detected', 'resource:detected', 'clipboard:detected', 'ext:notification', 'ext:tabCreate'];
        if (allowed.includes(channel)) {
            const listener = (_e, ...args) => cb(...args);
            electron_1.ipcRenderer.on(channel, listener);
            return () => electron_1.ipcRenderer.removeListener(channel, listener);
        }
        return () => { };
    },
};
electron_1.contextBridge.exposeInMainWorld('yoozD', api);
//# sourceMappingURL=preload.js.map