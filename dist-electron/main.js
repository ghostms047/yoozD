"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const path = __importStar(require("node:path"));
const fs = __importStar(require("node:fs"));
const download_engine_1 = require("./download-engine");
const util_1 = require("./util");
const extension_runtime_1 = require("./extension-runtime");
const persistence_1 = require("./persistence");
const electron_store_1 = __importDefault(require("electron-store"));
const store = new electron_store_1.default({ name: 'yoozd' });
let mainWindow = null;
let engine;
const defaultSettings = {
    theme: 'dark',
    maxConnections: 8,
    maxConcurrentDownloads: 3,
    globalSpeedLimit: 0,
    defaultSavePath: '',
    searchEngine: 'google',
    clipboardMonitoring: true,
    reducedMotion: false,
};
function getSettings() {
    return { ...defaultSettings, ...((0, persistence_1.readJson)('settings.json', {})) };
}
function saveSettings(s) { (0, persistence_1.writeJson)('settings.json', s); }
function downloadsFile() { return (0, persistence_1.readJson)('downloads.json', []); }
function broadcast(channel, payload) {
    if (mainWindow && !mainWindow.isDestroyed())
        mainWindow.webContents.send(channel, payload);
}
function createWindow() {
    mainWindow = new electron_1.BrowserWindow({
        width: 1380,
        height: 860,
        minWidth: 900,
        minHeight: 600,
        title: 'yoozD — یوز دانلود',
        backgroundColor: '#0b0f14',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            webviewTag: true,
            sandbox: false,
        },
        titleBarStyle: 'hiddenInset',
        show: false,
    });
    mainWindow.once('ready-to-show', () => mainWindow?.show());
    if (process.env.VITE_DEV_SERVER_URL) {
        mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    }
    else {
        mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    }
    mainWindow.on('closed', () => { mainWindow = null; });
}
function persistDownloads() {
    (0, persistence_1.writeJson)('downloads.json', engine.getAll());
}
electron_1.app.whenReady().then(() => {
    const saved = downloadsFile();
    engine = new download_engine_1.DownloadEngine({
        onProgress: (item) => { broadcast('download:progress', item); persistDownloads(); },
        onComplete: (item) => { broadcast('download:complete', item); persistDownloads(); },
        onError: (item, err) => { broadcast('download:error', { item, message: err.message }); persistDownloads(); },
    }, getSettings().maxConcurrentDownloads);
    engine.load(saved);
    // clipboard monitoring
    setupClipboard();
    // download detection on session
    setupDownloadDetection();
    createWindow();
    electron_1.app.on('activate', () => {
        if (electron_1.BrowserWindow.getAllWindows().length === 0)
            createWindow();
    });
});
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin')
        electron_1.app.quit();
});
// ---------- IPC ----------
electron_1.ipcMain.handle('downloads:getAll', () => engine.getAll());
electron_1.ipcMain.handle('downloads:enqueue', async (_e, payload) => {
    const settings = getSettings();
    const url = payload.url;
    let filename = payload.filename;
    if (!filename) {
        try {
            filename = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'download');
        }
        catch {
            filename = 'download';
        }
    }
    filename = (0, util_1.sanitizeFilename)(filename || 'download');
    const saveDir = payload.savePath ? path.dirname(payload.savePath) : (settings.defaultSavePath || electron_1.app.getPath('downloads'));
    const safeName = (0, util_1.uniqueFilename)(saveDir, filename, (p) => fs.existsSync(p));
    const savePath = payload.savePath || path.join(saveDir, safeName);
    const item = {
        id: crypto.randomUUID(),
        url,
        filename,
        savePath,
        category: engine.categorize(filename),
        totalSize: 0,
        downloadedSize: 0,
        status: 'queued',
        connections: 0,
        speed: 0,
        eta: 0,
        segments: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        sourceDomain: safeDomain(url),
    };
    await engine.enqueue(item);
    persistDownloads();
    return item;
});
electron_1.ipcMain.handle('downloads:pause', (_e, id) => { engine.pause(id); persistDownloads(); return engine.get(id); });
electron_1.ipcMain.handle('downloads:resume', (_e, id) => { engine.resume(id); persistDownloads(); return engine.get(id); });
electron_1.ipcMain.handle('downloads:cancel', (_e, id) => { engine.cancel(id); persistDownloads(); return engine.get(id); });
electron_1.ipcMain.handle('downloads:retry', (_e, id) => { engine.retry(id); persistDownloads(); return engine.get(id); });
electron_1.ipcMain.handle('downloads:remove', (_e, id) => { engine.remove(id); persistDownloads(); return true; });
electron_1.ipcMain.handle('downloads:openFile', (_e, p) => {
    if (typeof p !== 'string' || !p)
        return false;
    electron_1.shell.openPath(p);
    return true;
});
electron_1.ipcMain.handle('downloads:openFolder', (_e, p) => {
    if (typeof p !== 'string' || !p)
        return false;
    electron_1.shell.showItemInFolder(p);
    return true;
});
electron_1.ipcMain.handle('downloads:chooseSavePath', async (_e, filename) => {
    const res = await electron_1.dialog.showSaveDialog(mainWindow, { defaultPath: filename });
    return res.canceled ? null : res.filePath;
});
electron_1.ipcMain.handle('settings:get', () => getSettings());
electron_1.ipcMain.handle('settings:set', (_e, s) => {
    const cur = getSettings();
    const next = { ...cur, ...s };
    saveSettings(next);
    if (s.maxConcurrentDownloads)
        engine.setMaxConcurrent(s.maxConcurrentDownloads);
    return next;
});
electron_1.ipcMain.handle('tabs:create', async (_e, opts) => {
    // tabs are managed in renderer via webview; main just returns id
    return { id: crypto.randomUUID(), url: opts?.url || 'about:blank', private: !!opts?.private };
});
electron_1.ipcMain.handle('app:openExternal', (_e, url) => { electron_1.shell.openExternal(url); return true; });
electron_1.ipcMain.handle('app:getDownloadsPath', () => electron_1.app.getPath('downloads'));
electron_1.ipcMain.handle('app:getVersion', () => electron_1.app.getVersion());
// extensions
electron_1.ipcMain.handle('extensions:list', () => listExtensions());
electron_1.ipcMain.handle('extensions:install', async (_e, filePath) => installExtension(filePath));
electron_1.ipcMain.handle('extensions:setEnabled', (_e, id, enabled) => {
    const exts = listExtensions();
    const ext = exts.find(x => x.id === id);
    if (ext) {
        ext.enabled = enabled;
        writeExtState(exts);
    }
    return true;
});
electron_1.ipcMain.handle('extensions:remove', (_e, id) => removeExtension(id));
// Extension runtime
electron_1.ipcMain.handle('extensions:validateManifest', (_e, m) => (0, extension_runtime_1.validateManifest)(m));
electron_1.ipcMain.handle('extensions:permissions', () => extension_runtime_1.ALL_PERMISSIONS);
electron_1.ipcMain.handle('extensions:run', async (_e, id) => {
    const exts = listExtensions();
    const ext = exts.find(x => x.id === id);
    if (!ext)
        return { ok: false, error: 'not found' };
    if (!ext.enabled)
        return { ok: false, error: 'disabled' };
    const extStoragePath = path.join((0, persistence_1.extensionsDir)(), id, 'storage.json');
    const storage = new Map();
    try {
        if (fs.existsSync(extStoragePath))
            Object.assign(storage, JSON.parse(fs.readFileSync(extStoragePath, 'utf8')));
    }
    catch { }
    const saveStorage = () => { try {
        fs.writeFileSync(extStoragePath, JSON.stringify(Object.fromEntries(storage)));
    }
    catch { } };
    const apiFactory = (ctx) => ({
        download: (opts) => {
            if (!ctx.permissions.has('downloads'))
                throw new Error('permission denied: downloads');
            const url = String(opts?.url || '');
            if (!/^https?:\/\//.test(url))
                throw new Error('invalid url');
            const item = { url, filename: opts?.filename };
            // enqueue via engine
            const filename = (0, util_1.sanitizeFilename)(opts?.filename || decodeURIComponent(new URL(url).pathname.split('/').pop() || 'download'));
            const savePath = path.join(electron_1.app.getPath('downloads'), filename);
            const di = {
                id: crypto.randomUUID(), url, filename, savePath, category: engine.categorize(filename),
                totalSize: 0, downloadedSize: 0, status: 'queued', connections: 0, speed: 0, eta: 0,
                segments: [], createdAt: Date.now(), updatedAt: Date.now(), sourceDomain: safeDomain(url),
            };
            engine.enqueue(di).then(() => persistDownloads());
            return { id: di.id };
        },
        tabs: {
            create: (opts) => {
                if (!ctx.permissions.has('tabs'))
                    throw new Error('permission denied: tabs');
                broadcast('ext:tabCreate', { url: opts?.url });
                return { ok: true };
            },
            query: () => {
                if (!ctx.permissions.has('tabs'))
                    throw new Error('permission denied: tabs');
                return [];
            },
        },
        bookmarks: {
            add: (b) => {
                if (!ctx.permissions.has('bookmarks'))
                    throw new Error('permission denied: bookmarks');
                return { ok: true };
            },
        },
        storage: {
            get: (key) => {
                if (!ctx.permissions.has('storage'))
                    throw new Error('permission denied: storage');
                return storage.get(key);
            },
            set: (key, value) => {
                if (!ctx.permissions.has('storage'))
                    throw new Error('permission denied: storage');
                storage.set(key, value);
                saveStorage();
                return { ok: true };
            },
        },
        notifications: {
            show: (n) => {
                if (!ctx.permissions.has('notifications'))
                    throw new Error('permission denied: notifications');
                broadcast('ext:notification', { title: String(n?.title || ''), body: String(n?.body || '') });
                return { ok: true };
            },
        },
    });
    const res = (0, extension_runtime_1.runExtension)(ext, apiFactory);
    return res;
});
function safeDomain(url) {
    try {
        return new URL(url).hostname;
    }
    catch {
        return '';
    }
}
// ---------- Download detection ----------
function setupDownloadDetection() {
    const ses = electron_1.session.defaultSession;
    // detect via will-download (actual browser downloads) -> redirect to engine
    ses.on('will-download', (event, item) => {
        event.preventDefault();
        const url = item.getURL();
        const filename = (0, util_1.sanitizeFilename)(item.getFilename());
        const savePath = path.join(getSettings().defaultSavePath || electron_1.app.getPath('downloads'), filename);
        const di = {
            id: crypto.randomUUID(),
            url,
            filename,
            savePath,
            category: engine.categorize(filename),
            totalSize: item.getTotalBytes(),
            downloadedSize: 0,
            status: 'queued',
            connections: 0,
            speed: 0,
            eta: 0,
            segments: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
            sourceDomain: safeDomain(url),
            mimeType: item.getMimeType(),
        };
        engine.enqueue(di).then(() => persistDownloads());
        broadcast('download:detected', di);
    });
    // webRequest: detect downloadable resources by content-type / content-disposition
    ses.webRequest.onHeadersReceived((details, callback) => {
        callback({ responseHeaders: details.responseHeaders });
        try {
            const headers = details.responseHeaders || {};
            const get = (k) => (headers[k] || headers[k.toLowerCase()] || [])[0];
            const cd = get('content-disposition');
            const ct = get('content-type') || '';
            const isDownload = !!cd || /application\/(octet-stream|zip|x-msdownload|pdf)/i.test(ct) || /\.(exe|zip|rar|7z|iso|dmg|apk|mp4|mkv|avi|pdf|tar|gz)$/i.test(details.url);
            // Only surface top-level navigations / explicit content-disposition to avoid spam
            const topLevel = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame';
            if (isDownload && (cd || topLevel) && details.method === 'GET') {
                broadcast('resource:detected', { url: details.url, contentDisposition: cd, contentType: ct });
            }
        }
        catch { }
    });
}
// ---------- Clipboard monitoring ----------
let clipboardTimer = null;
function setupClipboard() {
    const { clipboard } = require('electron');
    let last = '';
    clipboardTimer = setInterval(() => {
        if (!getSettings().clipboardMonitoring)
            return;
        try {
            const text = clipboard.readText().trim();
            if (text && text !== last && /^https?:\/\//.test(text) && /\.(zip|rar|7z|exe|iso|dmg|apk|mp4|mkv|avi|pdf|tar|gz)$/i.test(text)) {
                last = text;
                broadcast('clipboard:detected', { url: text });
            }
            else {
                last = text;
            }
        }
        catch { }
    }, 1500);
}
// ---------- Extensions ----------
function listExtensions() {
    const state = (0, persistence_1.readJson)('ext-state.json', {});
    const dir = (0, persistence_1.extensionsDir)();
    const out = [];
    try {
        for (const name of fs.readdirSync(dir)) {
            const p = path.join(dir, name);
            if (!fs.statSync(p).isDirectory())
                continue;
            const manifestPath = path.join(p, 'manifest.json');
            if (!fs.existsSync(manifestPath))
                continue;
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            manifest.id = manifest.id || name;
            out.push({
                id: manifest.id,
                manifest,
                path: p,
                enabled: state[manifest.id] !== false,
                installedAt: fs.statSync(p).mtimeMs,
            });
        }
    }
    catch { }
    return out;
}
function writeExtState(exts) {
    const state = {};
    for (const e of exts)
        state[e.id] = e.enabled;
    (0, persistence_1.writeJson)('ext-state.json', state);
}
async function installExtension(filePathStr) {
    const JSZip = require('jszip');
    const id = crypto.randomUUID();
    const dest = path.join((0, persistence_1.extensionsDir)(), id);
    fs.mkdirSync(dest, { recursive: true });
    try {
        if (filePathStr.endsWith('.yde') || filePathStr.endsWith('.zip')) {
            const data = fs.readFileSync(filePathStr);
            const zip = await JSZip.loadAsync(data);
            const entries = Object.keys(zip.files);
            for (const name of entries) {
                const entry = zip.files[name];
                if (entry.dir) {
                    fs.mkdirSync(path.join(dest, name), { recursive: true });
                    continue;
                }
                const buf = await entry.async('nodebuffer');
                const outPath = path.join(dest, name);
                fs.mkdirSync(path.dirname(outPath), { recursive: true });
                fs.writeFileSync(outPath, buf);
            }
        }
        else {
            fs.cpSync(filePathStr, dest, { recursive: true });
        }
        const manifestPath = path.join(dest, 'manifest.json');
        if (!fs.existsSync(manifestPath)) {
            // create default manifest
            const m = { id, name: path.basename(filePathStr), version: '1.0.0', permissions: [] };
            fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2));
        }
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        manifest.id = manifest.id || id;
        // rename folder to manifest id if needed
        const finalDest = path.join((0, persistence_1.extensionsDir)(), manifest.id);
        if (finalDest !== dest && !fs.existsSync(finalDest)) {
            fs.renameSync(dest, finalDest);
        }
        const ext = {
            id: manifest.id,
            manifest,
            path: fs.existsSync(finalDest) ? finalDest : dest,
            enabled: true,
            installedAt: Date.now(),
        };
        return ext;
    }
    catch (e) {
        console.error('installExtension failed', e);
        try {
            fs.rmSync(dest, { recursive: true, force: true });
        }
        catch { }
        return null;
    }
}
function removeExtension(id) {
    const p = path.join((0, persistence_1.extensionsDir)(), id);
    try {
        fs.rmSync(p, { recursive: true, force: true });
    }
    catch { }
    return true;
}
//# sourceMappingURL=main.js.map