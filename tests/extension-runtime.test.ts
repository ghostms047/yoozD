import { describe, it, expect } from 'vitest';
import { validateManifest, ALL_PERMISSIONS } from '../electron/extension-runtime';

describe('validateManifest', () => {
  it('accepts valid manifest', () => {
    const m = { name: 'x', version: '1.0.0', permissions: ['tabs','storage'] };
    expect(validateManifest(m).ok).toBe(true);
  });
  it('rejects missing name', () => {
    const m = { version: '1.0.0', permissions: [] };
    expect(validateManifest(m).ok).toBe(false);
  });
  it('rejects unknown permission', () => {
    const m = { name: 'x', version: '1.0.0', permissions: ['root'] };
    const r = validateManifest(m);
    expect(r.ok).toBe(false);
    expect(r.errors.join('')).toContain('unknown permission');
  });
  it('rejects non-array permissions', () => {
    const m = { name: 'x', version: '1.0.0', permissions: 'all' };
    expect(validateManifest(m).ok).toBe(false);
  });
  it('ALL_PERMISSIONS does not include filesystem-root', () => {
    expect(ALL_PERMISSIONS).not.toContain('root');
    expect(ALL_PERMISSIONS).toContain('filesystem');
  });
});
