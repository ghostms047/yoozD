import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { InstalledExtension } from './types';

export const ALL_PERMISSIONS = ['tabs','pages','downloads','history','bookmarks','storage','notifications','network','filesystem'];

export function validateManifest(m: any): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!m || typeof m !== 'object') { errors.push('manifest must be object'); return { ok: false, errors }; }
  if (typeof m.name !== 'string' || !m.name) errors.push('name required');
  if (typeof m.version !== 'string' || !m.version) errors.push('version required');
  if (!Array.isArray(m.permissions)) errors.push('permissions must be array');
  else {
    for (const p of m.permissions) {
      if (!ALL_PERMISSIONS.includes(p)) errors.push(`unknown permission: ${p}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export interface RuntimeContext {
  extensionId: string;
  permissions: Set<string>;
}

export function runExtension(ext: InstalledExtension, apiFactory: (ctx: RuntimeContext) => any, codeOverride?: string): { ok: boolean; error?: string } {
  const manifest = ext.manifest;
  const v = validateManifest(manifest);
  if (!v.ok) return { ok: false, error: v.errors.join('; ') };
  const ctx: RuntimeContext = {
    extensionId: ext.id,
    permissions: new Set(manifest.permissions || []),
  };
  const api = apiFactory(ctx);
  const sandbox: any = {
    console: { log: (...a: any[]) => console.log('[ext', ext.id, ']', ...a), error: (...a: any[]) => console.error('[ext', ext.id, ']', ...a) },
    setTimeout, clearTimeout, setInterval, clearInterval,
    yoozD: api,
    module: { exports: {} },
    exports: {},
    require: (name: string) => { throw new Error('require not allowed in extensions'); },
  };
  let code = codeOverride;
  if (!code) {
    const main = manifest.main || 'extension.js';
    const filePath = path.join(ext.path, main);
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
