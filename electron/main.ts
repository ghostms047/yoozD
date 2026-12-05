import { app, BrowserWindow, ipcMain, session, shell, dialog } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { DownloadEngine } from './download-engine';
import { sanitizeFilename, safeJoin, uniqueFilename } from './util';
import { runExtension, validateManifest, ALL_PERMISSIONS } from './extension-runtime';
import { DownloadItem, Settings, TabInfo, InstalledExtension, ExtensionManifest } from './types';
import { readJson, writeJson, extensionsDir } from './persistence';
import Store from 'electron-store';

const store = new Store({ name: 'yoozd' });

let mainWindow: BrowserWindow | null = null;
let engine: DownloadEngine;

const defaultSettings: Settings = {
  theme: 'dark',
  maxConnections: 8,
  maxConcurrentDownloads: 3,
  globalSpeedLimit: 0,
  defaultSavePath: '',
  searchEngine: 'google',
  clipboardMonitoring: true,
  reducedMotion: false,
};

function getSettings(): Settings {
  return { ...defaultSettings, ...(readJson<Partial<Settings>>('settings.json', {})) };
}
function saveSettings(s: Settings) { writeJson('settings.json', s); }

function downloadsFile() { return readJson<DownloadItem[]>('downloads.json', []); }

function broadcast(channel: string, payload: any) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function createWindow() {
  mainWindow = new BrowserWindow({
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
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
  mainWindow.on('closed', () => { mainWindow = null; });
}

function persistDownloads() {
  writeJson('downloads.json', engine.getAll());
}

app.whenReady().then(() => {
  const saved = downloadsFile();
  engine = new DownloadEngine(
    {
      onProgress: (item) => { broadcast('download:progress', item); persistDownloads(); },
      onComplete: (item) => { broadcast('download:complete', item); persistDownloads(); },
      onError: (item, err) => { broadcast('download:error', { item, message: err.message }); persistDownloads(); },
    },
    getSettings().maxConcurrentDownloads
  );
  engine.load(saved);

  // clipboard monitoring
  setupClipboard();

  // download detection on session
  setupDownloadDetection();

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------- IPC ----------
ipcMain.handle('downloads:getAll', () => engine.getAll());
ipcMain.handle('downloads:enqueue', async (_e, payload: { url: string; filename?: string; savePath?: string }) => {
  const settings = getSettings();
  const url = payload.url;
  let filename = payload.filename;
  if (!filename) {
    try { filename = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'download'); } catch { filename = 'download'; }
  }
  filename = sanitizeFilename(filename || 'download');
  const saveDir = payload.savePath ? path.dirname(payload.savePath) : (settings.defaultSavePath || app.getPath('downloads'));
  const safeName = uniqueFilename(saveDir, filename, (p) => fs.existsSync(p));
  const savePath = payload.savePath || path.join(saveDir, safeName);
  const item: DownloadItem = {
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

ipcMain.handle('downloads:pause', (_e, id: string) => { engine.pause(id); persistDownloads(); return engine.get(id); });
ipcMain.handle('downloads:resume', (_e, id: string) => { engine.resume(id); persistDownloads(); return engine.get(id); });
ipcMain.handle('downloads:cancel', (_e, id: string) => { engine.cancel(id); persistDownloads(); return engine.get(id); });
ipcMain.handle('downloads:retry', (_e, id: string) => { engine.retry(id); persistDownloads(); return engine.get(id); });
ipcMain.handle('downloads:remove', (_e, id: string) => { engine.remove(id); persistDownloads(); return true; });
ipcMain.handle('downloads:openFile', (_e, p: string) => {
  if (typeof p !== 'string' || !p) return false;
  shell.openPath(p);
  return true;
});
ipcMain.handle('downloads:openFolder', (_e, p: string) => {
  if (typeof p !== 'string' || !p) return false;
  shell.showItemInFolder(p);
  return true;
});
ipcMain.handle('downloads:chooseSavePath', async (_e, filename: string) => {
  const res = await dialog.showSaveDialog(mainWindow!, { defaultPath: filename });
  return res.canceled ? null : res.filePath;
});

ipcMain.handle('settings:get', () => getSettings());
ipcMain.handle('settings:set', (_e, s: Partial<Settings>) => {
  const cur = getSettings();
  const next = { ...cur, ...s };
  saveSettings(next);
  if (s.maxConcurrentDownloads) engine.setMaxConcurrent(s.maxConcurrentDownloads);
  return next;
});

ipcMain.handle('tabs:create', async (_e, opts: { url?: string; private?: boolean }) => {
  // tabs are managed in renderer via webview; main just returns id
  return { id: crypto.randomUUID(), url: opts?.url || 'about:blank', private: !!opts?.private };
});

ipcMain.handle('app:openExternal', (_e, url: string) => { shell.openExternal(url); return true; });
ipcMain.handle('app:getDownloadsPath', () => app.getPath('downloads'));
ipcMain.handle('app:getVersion', () => app.getVersion());

// extensions
ipcMain.handle('extensions:list', () => listExtensions());
ipcMain.handle('extensions:install', async (_e, filePath: string) => installExtension(filePath));
ipcMain.handle('extensions:setEnabled', (_e, id: string, enabled: boolean) => {
  const exts = listExtensions();
  const ext = exts.find(x => x.id === id);
  if (ext) { (ext as any).enabled = enabled; writeExtState(exts); }
  return true;
});
ipcMain.handle('extensions:remove', (_e, id: string) => removeExtension(id));

// Extension runtime
ipcMain.handle('extensions:validateManifest', (_e, m: any) => validateManifest(m));
ipcMain.handle('extensions:permissions', () => ALL_PERMISSIONS);
ipcMain.handle('extensions:run', async (_e, id: string) => {
  const exts = listExtensions();
  const ext = exts.find(x => x.id === id);
  if (!ext) return { ok: false, error: 'not found' };
  if (!ext.enabled) return { ok: false, error: 'disabled' };
  const extStoragePath = path.join(extensionsDir(), id, 'storage.json');
  const storage = new Map<string, any>();
  try { if (fs.existsSync(extStoragePath)) Object.assign(storage, JSON.parse(fs.readFileSync(extStoragePath,'utf8'))); } catch {}
  const saveStorage = () => { try { fs.writeFileSync(extStoragePath, JSON.stringify(Object.fromEntries(storage))); } catch {} };
  const apiFactory = (ctx: any) => ({
    download: (opts: any) => {
      if (!ctx.permissions.has('downloads')) throw new Error('permission denied: downloads');
      const url = String(opts?.url || '');
      if (!/^https?:\/\//.test(url)) throw new Error('invalid url');
      const item = { url, filename: opts?.filename };
      // enqueue via engine
      const filename = sanitizeFilename(opts?.filename || decodeURIComponent(new URL(url).pathname.split('/').pop() || 'download'));
      const savePath = path.join(app.getPath('downloads'), filename);
      const di: DownloadItem = {
        id: crypto.randomUUID(), url, filename, savePath, category: engine.categorize(filename),
        totalSize: 0, downloadedSize: 0, status: 'queued' as any, connections: 0, speed: 0, eta: 0,
        segments: [], createdAt: Date.now(), updatedAt: Date.now(), sourceDomain: safeDomain(url),
      };
      engine.enqueue(di).then(() => persistDownloads());
      return { id: di.id };
    },
    tabs: {
      create: (opts: any) => {
        if (!ctx.permissions.has('tabs')) throw new Error('permission denied: tabs');
        broadcast('ext:tabCreate', { url: opts?.url });
        return { ok: true };
      },
      query: () => {
        if (!ctx.permissions.has('tabs')) throw new Error('permission denied: tabs');
        return [];
      },
    },
    bookmarks: {
      add: (b: any) => {
        if (!ctx.permissions.has('bookmarks')) throw new Error('permission denied: bookmarks');
        return { ok: true };
      },
    },
    storage: {
      get: (key: string) => {
        if (!ctx.permissions.has('storage')) throw new Error('permission denied: storage');
        return storage.get(key);
      },
      set: (key: string, value: any) => {
        if (!ctx.permissions.has('storage')) throw new Error('permission denied: storage');
        storage.set(key, value);
        saveStorage();
        return { ok: true };
      },
    },
    notifications: {
      show: (n: any) => {
        if (!ctx.permissions.has('notifications')) throw new Error('permission denied: notifications');
        broadcast('ext:notification', { title: String(n?.title || ''), body: String(n?.body || '') });
        return { ok: true };
      },
    },
  });
  const res = runExtension(ext, apiFactory as any);
  return res;
});

function safeDomain(url: string) {
  try { return new URL(url).hostname; } catch { return ''; }
}

// ---------- Download detection ----------
function setupDownloadDetection() {
  const ses = session.defaultSession;
  // detect via will-download (actual browser downloads) -> redirect to engine
  ses.on('will-download', (event, item) => {
    event.preventDefault();
    const url = item.getURL();
    const filename = sanitizeFilename(item.getFilename());
    const savePath = path.join(getSettings().defaultSavePath || app.getPath('downloads'), filename);
    const di: DownloadItem = {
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
      const get = (k: string) => (headers[k] || headers[k.toLowerCase()] || [])[0];
      const cd = get('content-disposition');
      const ct = get('content-type') || '';
      const isDownload = !!cd || /application\/(octet-stream|zip|x-msdownload|pdf)/i.test(ct) || /\.(exe|zip|rar|7z|iso|dmg|apk|mp4|mkv|avi|pdf|tar|gz)$/i.test(details.url);
      // Only surface top-level navigations / explicit content-disposition to avoid spam
      const topLevel = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame';
      if (isDownload && (cd || topLevel) && details.method === 'GET') {
        broadcast('resource:detected', { url: details.url, contentDisposition: cd, contentType: ct });
      }
    } catch {}
  });
}

// ---------- Clipboard monitoring ----------
let clipboardTimer: NodeJS.Timeout | null = null;
function setupClipboard() {
  const { clipboard } = require('electron');
  let last = '';
  clipboardTimer = setInterval(() => {
    if (!getSettings().clipboardMonitoring) return;
    try {
      const text = clipboard.readText().trim();
      if (text && text !== last && /^https?:\/\//.test(text) && /\.(zip|rar|7z|exe|iso|dmg|apk|mp4|mkv|avi|pdf|tar|gz)$/i.test(text)) {
        last = text;
        broadcast('clipboard:detected', { url: text });
      } else {
        last = text;
      }
    } catch {}
  }, 1500);
}

// ---------- Extensions ----------
function listExtensions(): InstalledExtension[] {
  const state = readJson<{ [id: string]: boolean }>('ext-state.json', {});
  const dir = extensionsDir();
  const out: InstalledExtension[] = [];
  try {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (!fs.statSync(p).isDirectory()) continue;
      const manifestPath = path.join(p, 'manifest.json');
      if (!fs.existsSync(manifestPath)) continue;
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ExtensionManifest;
      manifest.id = manifest.id || name;
      out.push({
        id: manifest.id,
        manifest,
        path: p,
        enabled: state[manifest.id] !== false,
        installedAt: fs.statSync(p).mtimeMs,
      });
    }
  } catch {}
  return out;
}

function writeExtState(exts: InstalledExtension[]) {
  const state: { [id: string]: boolean } = {};
  for (const e of exts) state[e.id] = e.enabled;
  writeJson('ext-state.json', state);
}

async function installExtension(filePathStr: string): Promise<InstalledExtension | null> {
  const JSZip = require('jszip');
  const id = crypto.randomUUID();
  const dest = path.join(extensionsDir(), id);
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
    } else {
      fs.cpSync(filePathStr, dest, { recursive: true });
    }
    const manifestPath = path.join(dest, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      // create default manifest
      const m: ExtensionManifest = { id, name: path.basename(filePathStr), version: '1.0.0', permissions: [] };
      fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2));
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ExtensionManifest;
    manifest.id = manifest.id || id;
    // rename folder to manifest id if needed
    const finalDest = path.join(extensionsDir(), manifest.id);
    if (finalDest !== dest && !fs.existsSync(finalDest)) {
      fs.renameSync(dest, finalDest);
    }
    const ext: InstalledExtension = {
      id: manifest.id,
      manifest,
      path: fs.existsSync(finalDest) ? finalDest : dest,
      enabled: true,
      installedAt: Date.now(),
    };
    return ext;
  } catch (e) {
    console.error('installExtension failed', e);
    try { fs.rmSync(dest, { recursive: true, force: true }); } catch {}
    return null;
  }
}

function removeExtension(id: string) {
  const p = path.join(extensionsDir(), id);
  try { fs.rmSync(p, { recursive: true, force: true }); } catch {}
  return true;
}
