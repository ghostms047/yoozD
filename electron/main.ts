import { app, BrowserWindow, ipcMain, session, shell, dialog, screen, protocol } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { DownloadEngine, probeUrl } from './download-engine';
import { resolveFilename, uniqueFilename, sanitizeFilename, isPathInside } from './filename';
import { runExtension, validateManifest, normalizeManifest, ALL_PERMISSIONS, popupConfig, extensionStoragePath } from './extension-runtime';
import {
  permissionDecision,
  isAllowedNavigation,
  isSafeExternalUrl,
  classifyDownload,
  clampPopupSize,
  computePopupBounds,
  resolveExtensionResource,
  isValidExtensionId,
  isInternalRendererUrl,
  effectivePermissions,
} from './security';
import { DownloadItem, Settings, InstalledExtension, SecurityMode } from './types';
import { readJson, writeJson, extensionsDir } from './persistence';

let mainWindow: BrowserWindow | null = null;
let engine: DownloadEngine;

// Custom protocol for sandboxed extension popups.
protocol.registerSchemesAsPrivileged([
  { scheme: 'yoozd-ext', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const defaultSettings: Settings = {
  theme: 'dark',
  maxConnections: 8,
  maxConcurrentDownloads: 3,
  globalSpeedLimit: 0,
  defaultSavePath: '',
  searchEngine: 'google',
  clipboardMonitoring: true,
  reducedMotion: false,
  securityMode: 'standard',
};

function getSettings(): Settings {
  const raw = readJson<Partial<Settings>>('settings.json', {});
  return { ...defaultSettings, ...raw };
}
function saveSettings(s: Settings) { writeJson('settings.json', s); }
function securityMode(): SecurityMode {
  return getSettings().securityMode === 'mooshtaba' ? 'mooshtaba' : 'standard';
}

function downloadsFile() { return readJson<DownloadItem[]>('downloads.json', []); }

function broadcast(channel: string, payload: any) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

// ---------- persistence (throttled) ----------
let persistTimer: NodeJS.Timeout | null = null;
function persistDownloads(immediate = false) {
  if (immediate) {
    if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
    writeJson('downloads.json', engine.getAll());
    return;
  }
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try { writeJson('downloads.json', engine.getAll()); } catch {}
  }, 1000);
}

// ---------- window ----------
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
      sandbox: true,
      webviewTag: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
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

  // Never allow a webview to receive a preload or Node access.
  mainWindow.webContents.on('will-attach-webview', (_event, webPreferences, params) => {
    delete (webPreferences as any).preload;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.webSecurity = true;
    webPreferences.allowRunningInsecureContent = false;
    delete params.preload;
    params.nodeintegration = 'false';
    params.nodeintegrationinsubframes = 'false';
    if (securityMode() === 'mooshtaba') {
      delete params.allowpopups;
      params.webpreferences = 'sandbox=yes,contextIsolation=yes,nodeIntegration=no';
    }
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

// ---------- renderer identity ----------
function rendererIsTrusted(event: Electron.IpcMainInvokeEvent): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (event.sender.id !== mainWindow.webContents.id) return false;
  const frameUrl = event.senderFrame?.url || event.sender.getURL();
  return isInternalRendererUrl(frameUrl, process.env.VITE_DEV_SERVER_URL);
}

function handle(channel: string, fn: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => any) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!rendererIsTrusted(event)) throw new Error('unauthorized IPC sender');
    return fn(event, ...args);
  });
}

// ---------- runtime hardening ----------
function popupWindowOptions() {
  return {
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      webSecurity: true,
      preload: undefined as any,
    },
  };
}

function hardenWebContents(contents: Electron.WebContents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (!isSafeExternalUrl(url)) return { action: 'deny' };
    if (securityMode() === 'mooshtaba') {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow', overrideBrowserWindowOptions: popupWindowOptions() };
  });

  const guard = (event: Electron.Event, url: string) => {
    if (!isAllowedNavigation(url, securityMode())) event.preventDefault();
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);

  contents.on('will-attach-webview', (_event, webPreferences, params) => {
    delete (webPreferences as any).preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    if (securityMode() === 'mooshtaba') delete params.allowpopups;
  });
}

app.on('web-contents-created', (_event, contents) => {
  hardenWebContents(contents);
});

// ---------- session security ----------
function applySessionSecurity(ses: Electron.Session) {
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permissionDecision(securityMode(), permission));
  });
  ses.setPermissionCheckHandler((_wc, permission) => permissionDecision(securityMode(), permission));
  ses.setDevicePermissionHandler(() => false);
}

function setupDownloadSession(ses: Electron.Session) {
  applySessionSecurity(ses);

  ses.on('will-download', (event, item) => {
    event.preventDefault();
    const url = item.getURL();
    const mimeType = item.getMimeType();
    const filename = resolveFilename({
      electronFilename: item.getFilename(),
      url,
      contentType: mimeType,
    });
    const saveDir = getSettings().defaultSavePath || app.getPath('downloads');
    const saveName = uniqueFilename(saveDir, filename, (p) => fs.existsSync(p));
    const risk = classifyDownload({ filename: saveName, contentType: mimeType, url });
    const di: DownloadItem = {
      id: crypto.randomUUID(),
      url,
      filename: saveName,
      savePath: path.join(saveDir, saveName),
      category: engine.categorize(saveName),
      totalSize: item.getTotalBytes() || 0,
      downloadedSize: 0,
      status: 'queued',
      connections: 0,
      speed: 0,
      eta: 0,
      segments: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      sourceDomain: safeDomain(url),
      mimeType,
      risk: risk.risk,
      riskReasons: risk.reasons,
    };
    engine.enqueue(di).then(() => persistDownloads(true));
    broadcast('download:detected', di);
  });

  // Detect downloadable resources by headers so the UI can offer a download.
  ses.webRequest.onHeadersReceived((details, callback) => {
    callback({ responseHeaders: details.responseHeaders });
    try {
      const headers = details.responseHeaders || {};
      const get = (k: string) => (headers[k] || headers[k.toLowerCase()] || [])[0];
      const cd = get('content-disposition');
      const ct = get('content-type') || '';
      const isAttachment = !!cd && /attachment/i.test(cd);
      const looksBinary = /application\/(octet-stream|zip|x-msdownload|pdf|x-7z-compressed|x-rar-compressed)/i.test(ct)
        || /\.(exe|zip|rar|7z|iso|dmg|apk|mp4|mkv|avi|pdf|tar|gz)$/i.test(details.url);
      const topLevel = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame';
      if (isAttachment || (looksBinary && topLevel)) {
        if (details.method === 'GET') {
          broadcast('resource:detected', {
            url: details.url,
            contentDisposition: cd,
            contentType: ct,
            risk: classifyDownload({ filename: resolveFilename({ contentDisposition: cd, url: details.url, contentType: ct }), contentType: ct, url: details.url }),
          });
        }
      }
    } catch {}
  });
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.ghostms047.yoozd');
  const settings = getSettings();
  engine = new DownloadEngine(
    {
      onProgress: (item) => { broadcast('download:progress', item); persistDownloads(); },
      onComplete: (item) => { broadcast('download:complete', item); persistDownloads(true); },
      onError: (item, err) => { broadcast('download:error', { item, message: err.message }); persistDownloads(true); },
    },
    settings.maxConcurrentDownloads,
    settings.maxConnections,
  );
  engine.load(downloadsFile());

  for (const partition of ['persist:yoozD', 'tmp']) {
    setupDownloadSession(session.fromPartition(partition));
  }
  setupDownloadSession(session.defaultSession);

  setupClipboard();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------- downloads ----------
interface EnqueuePayload {
  url: string;
  filename?: string;
  savePath?: string;
  contentType?: string;
}

function validateHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw || raw.length > 4096) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

async function enqueueDownload(payload: EnqueuePayload): Promise<DownloadItem> {
  const settings = getSettings();
  const url = validateHttpUrl(payload.url);
  if (!url) throw new Error('invalid or unsupported URL');

  let meta: Awaited<ReturnType<typeof probeUrl>> | null = null;
  try { meta = await probeUrl(url, 10000); } catch { meta = null; }

  const finalUrl = meta?.url || url;
  const contentType = payload.contentType || meta?.contentType;
  const filename = resolveFilename({
    contentDisposition: meta?.contentDisposition,
    electronFilename: payload.filename,
    url: finalUrl,
    contentType,
  });

  const explicitPath = typeof payload.savePath === 'string' && payload.savePath ? payload.savePath : null;
  const saveDir = explicitPath
    ? path.dirname(explicitPath)
    : (settings.defaultSavePath || app.getPath('downloads'));
  const saveName = explicitPath ? sanitizeFilename(path.basename(explicitPath)) : uniqueFilename(saveDir, filename, (p) => fs.existsSync(p));
  const savePath = explicitPath || path.join(saveDir, saveName);
  const risk = classifyDownload({ filename: saveName, contentType, url: finalUrl });

  const item: DownloadItem = {
    id: crypto.randomUUID(),
    url: finalUrl,
    filename: saveName,
    savePath,
    category: engine.categorize(saveName),
    totalSize: meta?.totalSize || 0,
    downloadedSize: 0,
    status: 'queued',
    connections: 0,
    speed: 0,
    eta: 0,
    segments: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    sourceDomain: safeDomain(finalUrl),
    mimeType: contentType,
    supportsRange: meta ? meta.acceptRanges : undefined,
    risk: risk.risk,
    riskReasons: risk.reasons,
  };
  await engine.enqueue(item);
  persistDownloads(true);
  return item;
}

handle('downloads:getAll', () => engine.getAll());
handle('downloads:enqueue', async (_e, payload: EnqueuePayload) => enqueueDownload(payload));

handle('downloads:pause', (_e, id: string) => { engine.pause(id); persistDownloads(true); return engine.get(id); });
handle('downloads:resume', (_e, id: string) => { engine.resume(id); persistDownloads(true); return engine.get(id); });
handle('downloads:cancel', (_e, id: string) => { engine.cancel(id); persistDownloads(true); return engine.get(id); });
handle('downloads:retry', (_e, id: string) => { engine.retry(id); persistDownloads(true); return engine.get(id); });
handle('downloads:remove', (_e, id: string) => { engine.remove(id); persistDownloads(true); return true; });
handle('downloads:openFile', (_e, p: string) => {
  if (typeof p !== 'string' || !p || !fs.existsSync(p)) return false;
  shell.openPath(p);
  return true;
});
handle('downloads:openFolder', (_e, p: string) => {
  if (typeof p !== 'string' || !p) return false;
  shell.showItemInFolder(p);
  return true;
});
handle('downloads:chooseSavePath', async (_e, filename: string) => {
  if (!mainWindow) return null;
  const res = await dialog.showSaveDialog(mainWindow, { defaultPath: sanitizeFilename(filename) });
  return res.canceled ? null : res.filePath;
});

// ---------- settings ----------
handle('settings:get', () => getSettings());
handle('settings:set', (_e, s: Partial<Settings>) => {
  const cur = getSettings();
  const next: Settings = { ...cur, ...s };
  next.securityMode = next.securityMode === 'mooshtaba' ? 'mooshtaba' : 'standard';
  if (next.securityMode === 'mooshtaba' && cur.securityMode !== 'mooshtaba') {
    // Mooshtaba never monitors the clipboard by default.
    next.clipboardMonitoring = false;
  }
  saveSettings(next);
  if (s.maxConcurrentDownloads) engine.setMaxConcurrent(next.maxConcurrentDownloads);
  if (s.maxConnections) engine.setMaxConnections(next.maxConnections);
  return next;
});

// ---------- tabs (real, per-window registry) ----------
const tabRegistry: { id: string; url: string; title: string }[] = [];
handle('tabs:create', async (_e, opts: { url?: string; private?: boolean }) => {
  const url = opts?.url && validateHttpUrl(opts.url) ? opts.url : 'about:blank';
  const tab = { id: crypto.randomUUID(), url, title: 'New Tab' };
  tabRegistry.push(tab);
  broadcast('ext:tabCreate', { url, id: tab.id });
  return tab;
});
handle('tabs:sync', (_e, list: any) => {
  tabRegistry.length = 0;
  if (Array.isArray(list)) {
    for (const t of list.slice(0, 200)) {
      if (!t || typeof t.id !== 'string') continue;
      tabRegistry.push({ id: t.id, url: String(t.url || ''), title: String(t.title || '') });
    }
  }
  return true;
});

handle('app:openExternal', (_e, url: string) => {
  if (!isSafeExternalUrl(url)) return false;
  shell.openExternal(url);
  return true;
});
handle('app:getDownloadsPath', () => app.getPath('downloads'));
handle('app:getVersion', () => app.getVersion());

// ---------- privacy ----------
handle('privacy:clear', async (_e, opts: { cookies?: boolean; cache?: boolean; siteData?: boolean; browsingData?: boolean }) => {
  const sessions = [session.defaultSession, session.fromPartition('persist:yoozD'), session.fromPartition('tmp')];
  for (const ses of sessions) {
    try {
      if (opts?.cookies) await ses.clearStorageData({ storages: ['cookies'] });
      if (opts?.cache) await ses.clearCache();
      if (opts?.siteData) await ses.clearStorageData({ storages: ['localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage', 'shadercache', 'cookies'] });
      if (opts?.browsingData) {
        await ses.clearStorageData();
        await ses.clearCache();
        await ses.clearAuthCache();
      }
    } catch {}
  }
  return true;
});
handle('privacy:info', async () => {
  const ses = session.fromPartition('persist:yoozD');
  let cacheBytes = 0;
  try { cacheBytes = await ses.getCacheSize(); } catch {}
  return { cacheBytes };
});

// ---------- extensions ----------
function grantsFile() { return readJson<Record<string, string[]>>('ext-grants.json', {}); }

function grantsFor(ext: InstalledExtension, mode: SecurityMode = securityMode()): string[] {
  const declared = ext.manifest.permissions || [];
  const stored = grantsFile()[ext.id];
  if (Array.isArray(stored)) return declared.filter((p) => stored.includes(p));
  // Standard mode starts with manifest permissions; Mooshtaba starts with none.
  return mode === 'mooshtaba' ? [] : [...declared];
}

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
      const manifest = normalizeManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
      manifest.id = isValidExtensionId(manifest.id) ? manifest.id : name;
      const ext: InstalledExtension = {
        id: manifest.id,
        manifest,
        path: p,
        enabled: state[manifest.id] !== false,
        installedAt: fs.statSync(p).mtimeMs,
      };
      ext.grants = grantsFor(ext);
      out.push(ext);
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
  if (typeof filePathStr !== 'string' || !filePathStr) return null;
  const id = crypto.randomUUID();
  const dest = path.join(extensionsDir(), id);
  fs.mkdirSync(dest, { recursive: true });
  try {
    if (filePathStr.endsWith('.yde') || filePathStr.endsWith('.zip')) {
      const data = fs.readFileSync(filePathStr);
      const zip = await JSZip.loadAsync(data);
      for (const name of Object.keys(zip.files)) {
        const entry = zip.files[name];
        const outPath = path.resolve(dest, name);
        if (!isPathInside(outPath, path.resolve(dest)) || outPath === path.resolve(dest)) {
          throw new Error('archive entry escapes extension directory');
        }
        if (entry.dir) {
          fs.mkdirSync(outPath, { recursive: true });
          continue;
        }
        const buf = await entry.async('nodebuffer');
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, buf);
      }
    } else {
      fs.cpSync(filePathStr, dest, { recursive: true });
    }
    const manifestPath = path.join(dest, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      const m = { id, name: path.basename(filePathStr), version: '1.0.0', permissions: [] };
      fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2));
    }
    const manifest = normalizeManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
    const v = validateManifest(manifest);
    if (!v.ok) throw new Error(v.errors.join('; '));
    manifest.id = isValidExtensionId(manifest.id) ? manifest.id : id;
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
    ext.grants = grantsFor(ext);
    return ext;
  } catch (e) {
    console.error('installExtension failed', e);
    try { fs.rmSync(dest, { recursive: true, force: true }); } catch {}
    return null;
  }
}

function removeExtension(id: string) {
  if (!isValidExtensionId(id)) return false;
  const p = path.join(extensionsDir(), id);
  if (!isPathInside(p, extensionsDir()) || p === extensionsDir()) return false;
  try { fs.rmSync(p, { recursive: true, force: true }); } catch {}
  return true;
}

handle('extensions:list', () => listExtensions());
handle('extensions:install', async (_e, filePath: string) => installExtension(filePath));
handle('extensions:setEnabled', (_e, id: string, enabled: boolean) => {
  if (!isValidExtensionId(id)) return false;
  const exts = listExtensions();
  const ext = exts.find((x) => x.id === id);
  if (ext) { ext.enabled = !!enabled; writeExtState(exts); }
  return true;
});
handle('extensions:remove', (_e, id: string) => removeExtension(id));

handle('extensions:validateManifest', (_e, m: any) => validateManifest(m));
handle('extensions:permissions', () => ALL_PERMISSIONS);
handle('extensions:getGrants', (_e, id: string) => {
  const ext = listExtensions().find((x) => x.id === id);
  if (!ext) return [];
  return grantsFor(ext, 'standard');
});
handle('extensions:setGrants', (_e, id: string, perms: string[]) => {
  if (!isValidExtensionId(id)) return false;
  const ext = listExtensions().find((x) => x.id === id);
  if (!ext) return false;
  const declared = ext.manifest.permissions || [];
  const next = Array.isArray(perms) ? perms.filter((p) => ALL_PERMISSIONS.includes(p) && declared.includes(p)) : [];
  const all = grantsFile();
  all[id] = next;
  writeJson('ext-grants.json', all);
  return true;
});

/** Extension storage isolated per extension, validated against traversal. */
function readExtStorage(ext: InstalledExtension): Record<string, any> {
  try {
    const p = extensionStoragePath(extensionsDir(), ext.id);
    if (!fs.existsSync(p)) return {};
    const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function writeExtStorage(ext: InstalledExtension, data: Record<string, any>) {
  const p = extensionStoragePath(extensionsDir(), ext.id);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(data), 'utf8');
}

function extensionApiFactory(ext: InstalledExtension, ctx: { permissions: Set<string> }) {
  const requirePerm = (p: string) => {
    if (!ctx.permissions.has(p)) throw new Error(`permission denied: ${p}`);
  };
  return {
    download: (opts: any) => {
      requirePerm('downloads');
      const url = validateHttpUrl(opts?.url);
      if (!url) throw new Error('invalid url');
      enqueueDownload({ url, filename: typeof opts?.filename === 'string' ? opts.filename : undefined }).catch(() => {});
      return { ok: true };
    },
    tabs: {
      create: (opts: any) => {
        requirePerm('tabs');
        const url = validateHttpUrl(opts?.url);
        if (!url) throw new Error('invalid url');
        tabRegistry.push({ id: crypto.randomUUID(), url, title: '' });
        broadcast('ext:tabCreate', { url });
        return { ok: true };
      },
      query: () => {
        requirePerm('tabs');
        return tabRegistry.map((t) => ({ ...t }));
      },
    },
    bookmarks: {
      add: () => { requirePerm('bookmarks'); return { ok: true }; },
    },
    storage: {
      get: (key: string) => { requirePerm('storage'); return readExtStorage(ext)[String(key)]; },
      set: (key: string, value: any) => {
        requirePerm('storage');
        const data = readExtStorage(ext);
        data[String(key)] = value;
        writeExtStorage(ext, data);
        return { ok: true };
      },
      remove: (key: string) => {
        requirePerm('storage');
        const data = readExtStorage(ext);
        delete data[String(key)];
        writeExtStorage(ext, data);
        return { ok: true };
      },
    },
    notifications: {
      show: (n: any) => {
        requirePerm('notifications');
        broadcast('ext:notification', { title: String(n?.title || ''), body: String(n?.body || '') });
        return { ok: true };
      },
    },
    clipboard: {
      read: () => { requirePerm('clipboard'); throw new Error('clipboard read requires explicit user action'); },
      write: (text: string) => { requirePerm('clipboard'); const { clipboard } = require('electron'); clipboard.writeText(String(text || '')); return { ok: true }; },
    },
  };
}

handle('extensions:run', async (_e, id: string) => {
  const ext = listExtensions().find((x) => x.id === id);
  if (!ext) return { ok: false, error: 'not found' };
  if (!ext.enabled) return { ok: false, error: 'disabled' };
  const grants = grantsFor(ext);
  const res = runExtension(ext, (ctx) => extensionApiFactory(ext, ctx), undefined, { mode: securityMode(), grants });
  return res;
});

// ---------- extension popups ----------
interface PopupEntry { extId: string; win: BrowserWindow }
const popupWindows = new Map<number, PopupEntry>();

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function registerExtensionProtocol(ses: Electron.Session, ext: InstalledExtension) {
  ses.protocol.handle('yoozd-ext', async (request) => {
    try {
      const u = new URL(request.url);
      const requestedId = decodeURIComponent(u.hostname);
      if (requestedId !== ext.id) return new Response('forbidden', { status: 403 });
      const rel = decodeURIComponent(u.pathname.replace(/^\//, ''));
      const file = resolveExtensionResource(ext.path, rel);
      if (!file) return new Response('not found', { status: 404 });
      const data = await fs.promises.readFile(file);
      const mime = MIME_BY_EXT[path.extname(file).toLowerCase()] || 'application/octet-stream';
      const strict = securityMode() === 'mooshtaba';
      const csp = strict
        ? "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
        : "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'";
      return new Response(data, {
        headers: {
          'content-type': mime,
          'content-security-policy': csp,
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        },
      });
    } catch {
      return new Response('error', { status: 500 });
    }
  });
}

function closePopupForExtension(extId: string) {
  for (const [, entry] of popupWindows) {
    if (entry.extId === extId && !entry.win.isDestroyed()) entry.win.close();
  }
}

async function openExtensionPopup(req: { id?: string; anchor?: any }): Promise<{ ok: boolean; error?: string }> {
  const id = req?.id;
  if (!isValidExtensionId(id)) return { ok: false, error: 'invalid extension id' };
  const ext = listExtensions().find((x) => x.id === id);
  if (!ext) return { ok: false, error: 'extension not found' };
  if (!ext.enabled) return { ok: false, error: 'extension disabled' };
  const cfg = popupConfig(ext.manifest);
  if (!cfg) return { ok: false, error: 'extension has no popup' };

  const popupPath = `${ext.path}/${cfg.path}`;
  const resolved = path.resolve(popupPath);
  if (!isPathInside(resolved, path.resolve(ext.path)) || !fs.existsSync(resolved)) {
    return { ok: false, error: 'popup resource missing' };
  }

  const size = clampPopupSize(cfg.width, cfg.height);
  const anchor = req?.anchor && typeof req.anchor === 'object' ? req.anchor : undefined;
  const display = screen.getDisplayNearestPoint({
    x: Math.round(anchor?.x ?? 0),
    y: Math.round(anchor?.y ?? 0),
  });
  const bounds = computePopupBounds(anchor, size, display.workArea);

  closePopupForExtension(ext.id);

  const partition = `yoozd-popup-${ext.id}-${Date.now()}`;
  const popupSession = session.fromPartition(partition, { cache: false });
  applySessionSecurity(popupSession);
  registerExtensionProtocol(popupSession, ext);

  const win = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    title: ext.manifest.name,
    backgroundColor: '#0b0f14',
    webPreferences: {
      preload: path.join(__dirname, 'popup-preload.js'),
      partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: securityMode() !== 'mooshtaba',
      spellcheck: false,
    },
  });

  const popupWebContentsId = win.webContents.id;
  popupWindows.set(popupWebContentsId, { extId: ext.id, win });
  win.on('closed', () => popupWindows.delete(popupWebContentsId));
  win.on('blur', () => {
    setTimeout(() => {
      if (!win.isDestroyed()) win.close();
    }, 120);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`yoozd-ext://${encodeURIComponent(ext.id)}/`)) event.preventDefault();
  });

  const popupUrl = `yoozd-ext://${encodeURIComponent(ext.id)}/${cfg.path.split('/').map(encodeURIComponent).join('/')}`;
  try {
    await win.loadURL(popupUrl);
  } catch {
    if (!win.isDestroyed()) win.destroy();
    return { ok: false, error: 'failed to load popup' };
  }
  win.show();
  win.focus();
  return { ok: true };
}

handle('extensions:openPopup', (_e, req: any) => openExtensionPopup(req));

ipcMain.handle('extensions:popupApi', async (event, msg: any) => {
  const entry = popupWindows.get(event.sender.id);
  if (!entry) throw new Error('unauthorized');
  const frameUrl = event.senderFrame?.url || event.sender.getURL();
  if (!frameUrl.startsWith('yoozd-ext://')) throw new Error('unauthorized frame');
  const ext = listExtensions().find((x) => x.id === entry.extId);
  if (!ext || !ext.enabled) throw new Error('extension unavailable');
  const perms = new Set(effectivePermissions(securityMode(), ext.manifest.permissions, grantsFor(ext)));
  const need = (p: string) => { if (!perms.has(p)) throw new Error(`permission denied: ${p}`); };
  const method = String(msg?.method || '');
  const args: any[] = Array.isArray(msg?.args) ? msg.args : [];

  switch (method) {
    case 'info':
      return { id: ext.id, name: ext.manifest.name, version: ext.manifest.version, mode: securityMode(), permissions: [...perms] };
    case 'tabs.query': {
      need('tabs');
      return securityMode() === 'mooshtaba' ? tabRegistry.slice(-1) : tabRegistry.map((t) => ({ ...t }));
    }
    case 'tabs.create': {
      need('tabs');
      const url = validateHttpUrl(args[0]?.url);
      if (!url) throw new Error('invalid url');
      tabRegistry.push({ id: crypto.randomUUID(), url, title: '' });
      broadcast('ext:tabCreate', { url });
      return { ok: true };
    }
    case 'downloads.start': {
      need('downloads');
      const url = validateHttpUrl(args[0]?.url);
      if (!url) throw new Error('invalid url');
      const item = await enqueueDownload({ url, filename: typeof args[0]?.filename === 'string' ? args[0].filename : undefined });
      return { id: item.id, filename: item.filename, risk: item.risk };
    }
    case 'downloads.list': {
      need('downloads');
      return engine.getAll().map((d) => ({ id: d.id, filename: d.filename, status: d.status, totalSize: d.totalSize, downloadedSize: d.downloadedSize }));
    }
    case 'storage.get': {
      need('storage');
      return readExtStorage(ext)[String(args[0])];
    }
    case 'storage.set': {
      need('storage');
      const data = readExtStorage(ext);
      data[String(args[0])] = args[1];
      writeExtStorage(ext, data);
      return { ok: true };
    }
    case 'storage.remove': {
      need('storage');
      const data = readExtStorage(ext);
      delete data[String(args[0])];
      writeExtStorage(ext, data);
      return { ok: true };
    }
    case 'notifications.show': {
      need('notifications');
      broadcast('ext:notification', { title: String(args[0]?.title || ''), body: String(args[0]?.body || '') });
      return { ok: true };
    }
    default:
      throw new Error(`unknown popup API method: ${method}`);
  }
});

ipcMain.handle('extensions:closePopup', (event) => {
  const entry = popupWindows.get(event.sender.id);
  if (!entry) return false;
  if (!entry.win.isDestroyed()) entry.win.close();
  return true;
});

function safeDomain(url: string) {
  try { return new URL(url).hostname; } catch { return ''; }
}

// ---------- clipboard monitoring ----------
let clipboardTimer: NodeJS.Timeout | null = null;
function setupClipboard() {
  const { clipboard } = require('electron');
  let last = '';
  clipboardTimer = setInterval(() => {
    const settings = getSettings();
    // Mooshtaba never monitors the clipboard unless the user opted in.
    if (!settings.clipboardMonitoring) return;
    if (settings.securityMode === 'mooshtaba') return;
    try {
      const text = clipboard.readText().trim();
      if (!text || text === last) { last = text; return; }
      last = text;
      if (/^https?:\/\//.test(text) && /\.(zip|rar|7z|exe|iso|dmg|apk|mp4|mkv|avi|pdf|tar|gz)$/i.test(text)) {
        broadcast('clipboard:detected', { url: text });
      }
    } catch {}
  }, 1500);
}

app.on('before-quit', () => {
  if (clipboardTimer) clearInterval(clipboardTimer);
});
