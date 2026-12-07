import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import {
  validateManifest,
  normalizeManifest,
  popupConfig,
  extensionStoragePath,
  runExtension,
  ALL_PERMISSIONS,
} from '../electron/extension-runtime';
import type { InstalledExtension } from '../electron/types';

function makeExt(overrides: Partial<InstalledExtension> = {}): InstalledExtension {
  return {
    id: 'ext.one',
    manifest: { id: 'ext.one', name: 'Test', version: '1.0.0', permissions: ['storage'] },
    path: '/tmp/does-not-exist',
    enabled: true,
    installedAt: 0,
    ...overrides,
  };
}

describe('validateManifest', () => {
  it('accepts valid manifest', () => {
    const m = { name: 'x', version: '1.0.0', permissions: ['tabs', 'storage'] };
    expect(validateManifest(m).ok).toBe(true);
  });
  it('rejects missing name', () => {
    expect(validateManifest({ version: '1.0.0', permissions: [] }).ok).toBe(false);
  });
  it('rejects unknown permission', () => {
    const r = validateManifest({ name: 'x', version: '1.0.0', permissions: ['root'] });
    expect(r.ok).toBe(false);
    expect(r.errors.join('')).toContain('unknown permission');
  });
  it('rejects non-array permissions', () => {
    expect(validateManifest({ name: 'x', version: '1.0.0', permissions: 'all' }).ok).toBe(false);
  });
  it('rejects unsafe popup paths', () => {
    expect(validateManifest({ name: 'x', version: '1.0.0', permissions: [], ui: { popup: '../popup.html' } }).ok).toBe(false);
    expect(validateManifest({ name: 'x', version: '1.0.0', permissions: [], ui: { popup: 'popup.html' } }).ok).toBe(true);
  });
  it('rejects non-html popups and traversal entry points', () => {
    expect(validateManifest({ name: 'x', version: '1.0.0', permissions: [], ui: { popup: 'popup.js' } }).ok).toBe(false);
    expect(validateManifest({ name: 'x', version: '1.0.0', permissions: [], main: '../evil.js' }).ok).toBe(false);
  });
  it('rejects invalid ids', () => {
    expect(validateManifest({ id: '../../evil', name: 'x', version: '1.0.0', permissions: [] }).ok).toBe(false);
  });
  it('ALL_PERMISSIONS does not include root', () => {
    expect(ALL_PERMISSIONS).not.toContain('root');
    expect(ALL_PERMISSIONS).toContain('filesystem');
  });
});

describe('manifest normalization and popups', () => {
  it('folds a legacy popup field into ui', () => {
    const m = normalizeManifest({ name: 'x', version: '1', permissions: [], popup: 'popup.html' });
    expect(m.ui).toEqual({ popup: 'popup.html' });
    expect((m as any).popup).toBeUndefined();
  });
  it('exposes popup config with default dimensions', () => {
    const m = normalizeManifest({ name: 'x', version: '1', permissions: [], ui: { popup: 'ui/panel.html', width: 400, height: 300 } });
    expect(popupConfig(m)).toEqual({ path: 'ui/panel.html', width: 400, height: 300 });
    const d = normalizeManifest({ name: 'x', version: '1', permissions: [], ui: { popup: 'popup.html' } });
    const cfg = popupConfig(d);
    expect(cfg?.width).toBe(360);
    expect(cfg?.height).toBe(480);
  });
  it('has no popup config when absent', () => {
    expect(popupConfig(normalizeManifest({ name: 'x', version: '1', permissions: [] }))).toBeNull();
  });
});

describe('extension storage isolation', () => {
  const root = path.resolve('/tmp/yoozd-extensions');
  it('gives each extension its own storage file', () => {
    const a = extensionStoragePath(root, 'ext.one');
    const b = extensionStoragePath(root, 'ext.two');
    expect(a).not.toBe(b);
    expect(a).toBe(path.join(root, 'ext.one', 'storage.json'));
  });
  it('rejects traversal ids', () => {
    expect(() => extensionStoragePath(root, '../outside')).toThrow();
    expect(() => extensionStoragePath(root, '..')).toThrow();
  });
});

describe('extension runtime permissions', () => {
  const code = `yoozD.storage.set('k', 'v')`;
  const apiFactory = (ctx: any) => ({
    storage: {
      set: () => {
        if (!ctx.permissions.has('storage')) throw new Error('permission denied: storage');
        return { ok: true };
      },
    },
  });

  it('runs with manifest permissions in standard mode', () => {
    expect(runExtension(makeExt(), apiFactory, code, { mode: 'standard' }).ok).toBe(true);
  });
  it('denies ungranted permissions in mooshtaba', () => {
    const r = runExtension(makeExt(), apiFactory, code, { mode: 'mooshtaba', grants: [] });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('permission denied');
  });
  it('allows explicitly granted permissions in mooshtaba', () => {
    expect(runExtension(makeExt(), apiFactory, code, { mode: 'mooshtaba', grants: ['storage'] }).ok).toBe(true);
  });
  it('denies a permission the manifest never declared', () => {
    const ext = makeExt({ manifest: { id: 'ext.one', name: 'Test', version: '1', permissions: [] } });
    const r = runExtension(ext, apiFactory, code, { mode: 'standard', grants: ['storage'] });
    expect(r.ok).toBe(false);
  });
  it('blocks require() inside extensions', () => {
    const r = runExtension(makeExt(), apiFactory, `require('fs')`, { mode: 'standard' });
    expect(r.ok).toBe(false);
  });
});
