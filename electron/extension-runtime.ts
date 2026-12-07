import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { ExtensionManifest, InstalledExtension, SecurityMode } from './types';
import { effectivePermissions, isValidExtensionId, isValidPopupPath, POPUP_LIMITS } from './security';
import { isPathInside } from './filename';

export const ALL_PERMISSIONS = [
  'tabs', 'pages', 'downloads', 'history', 'bookmarks', 'storage',
  'notifications', 'network', 'filesystem', 'clipboard',
];

const SAFE_RELATIVE_FILE = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[A-Za-z0-9._\-/]+$/;

/**
 * Normalize a manifest into the canonical shape. `ui.popup` is the single,
 * versionable way to declare a popup; a legacy top-level `popup` string is
 * folded into `ui` on load so there is only one manifest system.
 */
export function normalizeManifest(raw: any): ExtensionManifest {
  const m = raw && typeof raw === 'object' ? raw : {};
  const ui: any = m.ui && typeof m.ui === 'object' ? { ...m.ui } : {};
  if (typeof m.popup === 'string' && !ui.popup) ui.popup = m.popup;
  delete (m as any).popup;
  return {
    id: typeof m.id === 'string' ? m.id : '',
    name: typeof m.name === 'string' ? m.name : '',
    version: typeof m.version === 'string' ? m.version : '',
    description: typeof m.description === 'string' ? m.description : undefined,
    author: typeof m.author === 'string' ? m.author : undefined,
    permissions: Array.isArray(m.permissions) ? m.permissions.filter((p: any) => typeof p === 'string') : [],
    main: typeof m.main === 'string' ? m.main : undefined,
    styles: typeof m.styles === 'string' ? m.styles : undefined,
    icon: typeof m.icon === 'string' ? m.icon : undefined,
    ui: Object.keys(ui).length > 0 ? ui : undefined,
  };
}

export function validateManifest(raw: any): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    errors.push('manifest must be object');
    return { ok: false, errors };
  }
  if (typeof raw.name !== 'string' || !raw.name) errors.push('name required');
  if (typeof raw.version !== 'string' || !raw.version) errors.push('version required');
  if (raw.id !== undefined && !isValidExtensionId(raw.id)) errors.push('id contains invalid characters');
  if (!Array.isArray(raw.permissions)) errors.push('permissions must be array');
  else {
    for (const p of raw.permissions) {
      if (!ALL_PERMISSIONS.includes(p)) errors.push(`unknown permission: ${p}`);
    }
  }
  if (raw.main !== undefined) {
    if (typeof raw.main !== 'string' || !SAFE_RELATIVE_FILE.test(raw.main)) errors.push('main must be a relative path');
  }
  const ui = raw.ui;
  if (ui !== undefined) {
    if (!ui || typeof ui !== 'object') errors.push('ui must be object');
    else {
      if (ui.popup !== undefined && !isValidPopupPath(ui.popup)) errors.push('ui.popup must be a relative .html file');
      if (ui.width !== undefined && (typeof ui.width !== 'number' || !Number.isFinite(ui.width))) errors.push('ui.width must be a number');
      if (ui.height !== undefined && (typeof ui.height !== 'number' || !Number.isFinite(ui.height))) errors.push('ui.height must be a number');
    }
  }
  return { ok: errors.length === 0, errors };
}

export interface PopupConfig {
  path: string;
  width: number;
  height: number;
}

/** Popup config from a normalized manifest, or null when it has no popup. */
export function popupConfig(manifest: ExtensionManifest): PopupConfig | null {
  const popup = manifest.ui?.popup;
  if (!isValidPopupPath(popup)) return null;
  const width = typeof manifest.ui?.width === 'number' ? manifest.ui.width : POPUP_LIMITS.defaultWidth;
  const height = typeof manifest.ui?.height === 'number' ? manifest.ui.height : POPUP_LIMITS.defaultHeight;
  return { path: popup.replace(/\\/g, '/'), width, height };
}

/**
 * Storage file for one extension. The ID is validated and the resolved path
 * must stay inside the extensions root, so extensions cannot touch each other's
 * storage or arbitrary files.
 */
export function extensionStoragePath(root: string, id: string): string {
  if (!isValidExtensionId(id)) throw new Error('invalid extension id');
  const dir = path.resolve(root, id);
  if (!isPathInside(dir, path.resolve(root))) throw new Error('extension path escapes root');
  return path.join(dir, 'storage.json');
}

export interface RuntimeContext {
  extensionId: string;
  permissions: Set<string>;
  mode: SecurityMode;
}

export interface RuntimeOptions {
  mode?: SecurityMode;
  grants?: string[] | null;
}

export function runExtension(
  ext: InstalledExtension,
  apiFactory: (ctx: RuntimeContext) => any,
  codeOverride?: string,
  options: RuntimeOptions = {},
): { ok: boolean; error?: string } {
  const manifest = normalizeManifest(ext.manifest);
  const v = validateManifest(manifest);
  if (!v.ok) return { ok: false, error: v.errors.join('; ') };
  const mode: SecurityMode = options.mode === 'mooshtaba' ? 'mooshtaba' : 'standard';
  const grants = options.grants ?? ext.grants ?? manifest.permissions;
  const permissions = new Set(effectivePermissions(mode, manifest.permissions, grants));
  const ctx: RuntimeContext = { extensionId: ext.id, permissions, mode };
  const api = apiFactory(ctx);
  const sandbox: any = {
    console: {
      log: (...a: any[]) => console.log('[ext', ext.id, ']', ...a),
      error: (...a: any[]) => console.error('[ext', ext.id, ']', ...a),
    },
    setTimeout, clearTimeout, setInterval, clearInterval,
    yoozD: api,
    module: { exports: {} },
    exports: {},
    require: () => { throw new Error('require not allowed in extensions'); },
  };
  let code = codeOverride;
  if (!code) {
    const main = manifest.main || 'extension.js';
    if (!SAFE_RELATIVE_FILE.test(main)) return { ok: false, error: 'invalid entry path' };
    const filePath = path.resolve(ext.path, main);
    if (!isPathInside(filePath, path.resolve(ext.path))) return { ok: false, error: 'entry path escapes extension directory' };
    if (!fs.existsSync(filePath)) return { ok: false, error: `entry file not found: ${main}` };
    code = fs.readFileSync(filePath, 'utf8');
  }
  try {
    const script = new vm.Script(code, { filename: `${ext.id}/${manifest.main || 'extension.js'}` });
    const context = vm.createContext(sandbox);
    script.runInContext(context, { timeout: 5000 });
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}

export function hasPermission(ctx: RuntimeContext, perm: string): boolean {
  return ctx.permissions.has(perm);
}
