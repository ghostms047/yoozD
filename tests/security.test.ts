import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  permissionDecision,
  isAllowedNavigation,
  isSafeExternalUrl,
  clampPopupSize,
  computePopupBounds,
  resolveExtensionResource,
  isValidPopupPath,
  isValidExtensionId,
  classifyDownload,
  effectivePermissions,
  isInternalRendererUrl,
  POPUP_LIMITS,
} from '../electron/security';

describe('permission decisions', () => {
  it('standard mode allows safe permissions only', () => {
    expect(permissionDecision('standard', 'media')).toBe(true);
    expect(permissionDecision('standard', 'notifications')).toBe(true);
    expect(permissionDecision('standard', 'fullscreen')).toBe(true);
    expect(permissionDecision('standard', 'geolocation')).toBe(false);
    expect(permissionDecision('standard', 'usb')).toBe(false);
    expect(permissionDecision('standard', 'serial')).toBe(false);
    expect(permissionDecision('standard', 'bluetooth')).toBe(false);
    expect(permissionDecision('standard', 'midi')).toBe(false);
  });
  it('mooshtaba denies everything except fullscreen', () => {
    for (const p of ['media', 'notifications', 'geolocation', 'usb', 'serial', 'bluetooth', 'midi', 'clipboard-sanitized-write', 'pointerLock', 'openExternal']) {
      expect(permissionDecision('mooshtaba', p)).toBe(false);
    }
    expect(permissionDecision('mooshtaba', 'fullscreen')).toBe(true);
  });
  it('clipboard read is always denied', () => {
    expect(permissionDecision('standard', 'clipboard-read')).toBe(false);
    expect(permissionDecision('mooshtaba', 'clipboard-read')).toBe(false);
  });
});

describe('navigation restrictions', () => {
  it('allows http(s) and about:blank', () => {
    expect(isAllowedNavigation('https://example.com')).toBe(true);
    expect(isAllowedNavigation('http://example.com')).toBe(true);
    expect(isAllowedNavigation('about:blank')).toBe(true);
  });
  it('blocks dangerous schemes', () => {
    for (const u of ['javascript:alert(1)', 'file:///etc/passwd', 'devtools://devtools', 'data:text/html,hi', 'chrome://settings']) {
      expect(isAllowedNavigation(u)).toBe(false);
    }
  });
  it('only opens http(s) externally', () => {
    expect(isSafeExternalUrl('https://example.com')).toBe(true);
    expect(isSafeExternalUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('popup sizing and positioning', () => {
  it('clamps dimensions', () => {
    expect(clampPopupSize(100, 100)).toEqual({ width: POPUP_LIMITS.minWidth, height: POPUP_LIMITS.minHeight });
    expect(clampPopupSize(5000, 5000)).toEqual({ width: POPUP_LIMITS.maxWidth, height: POPUP_LIMITS.maxHeight });
    expect(clampPopupSize(undefined, undefined)).toEqual({ width: POPUP_LIMITS.defaultWidth, height: POPUP_LIMITS.defaultHeight });
    expect(clampPopupSize(NaN, NaN)).toEqual({ width: POPUP_LIMITS.defaultWidth, height: POPUP_LIMITS.defaultHeight });
  });
  it('keeps the popup inside the work area', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1080 };
    const right = computePopupBounds({ x: 1900, y: 40, width: 20, height: 20 }, { width: 360, height: 480 }, workArea);
    expect(right.x + right.width).toBeLessThanOrEqual(workArea.width);
    const bottom = computePopupBounds({ x: 100, y: 1060, width: 20, height: 20 }, { width: 360, height: 480 }, workArea);
    expect(bottom.y + bottom.height).toBeLessThanOrEqual(workArea.height);
  });
  it('works on a secondary monitor with negative coordinates', () => {
    const workArea = { x: -1920, y: 0, width: 1920, height: 1080 };
    const bounds = computePopupBounds({ x: -1900, y: 40, width: 20, height: 20 }, { width: 360, height: 480 }, workArea);
    expect(bounds.x).toBeGreaterThanOrEqual(workArea.x);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(workArea.x + workArea.width);
  });
});

describe('extension resource isolation', () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yoozd-ext-'));
    fs.mkdirSync(path.join(dir, 'ui'));
    fs.writeFileSync(path.join(dir, 'popup.html'), '<html>ok</html>');
    fs.writeFileSync(path.join(dir, 'ui', 'panel.html'), '<html>panel</html>');
    fs.writeFileSync(path.join(path.dirname(dir), 'secret.txt'), 'secret');
  });
  afterAll(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  });
  it('serves files inside the extension directory', () => {
    expect(resolveExtensionResource(dir, 'popup.html')).toBe(path.join(dir, 'popup.html'));
    expect(resolveExtensionResource(dir, 'ui/panel.html')).toBe(path.join(dir, 'ui/panel.html'));
  });
  it('rejects traversal and absolute paths', () => {
    expect(resolveExtensionResource(dir, '../secret.txt')).toBeNull();
    expect(resolveExtensionResource(dir, '%2e%2e/secret.txt')).toBeNull();
    expect(resolveExtensionResource(dir, '/etc/passwd')).toBeNull();
    expect(resolveExtensionResource(dir, 'C:\\Windows\\win.ini')).toBeNull();
    expect(resolveExtensionResource(dir, 'missing.html')).toBeNull();
  });
  it('validates popup paths and extension ids', () => {
    expect(isValidPopupPath('popup.html')).toBe(true);
    expect(isValidPopupPath('ui/popup.html')).toBe(true);
    expect(isValidPopupPath('../popup.html')).toBe(false);
    expect(isValidPopupPath('/popup.html')).toBe(false);
    expect(isValidPopupPath('popup.js')).toBe(false);
    expect(isValidExtensionId('my.extension_1')).toBe(true);
    expect(isValidExtensionId('../evil')).toBe(false);
    expect(isValidExtensionId('')).toBe(false);
  });
});

describe('extension permissions', () => {
  it('requires explicit grants in mooshtaba', () => {
    expect(effectivePermissions('mooshtaba', ['tabs', 'storage'], null)).toEqual([]);
    expect(effectivePermissions('mooshtaba', ['tabs', 'storage'], ['storage'])).toEqual(['storage']);
    expect(effectivePermissions('mooshtaba', ['filesystem', 'tabs'], ['filesystem', 'tabs'])).toEqual(['filesystem', 'tabs']);
  });
  it('honours the manifest by default in standard mode', () => {
    expect(effectivePermissions('standard', ['tabs', 'storage'], null)).toEqual(['tabs', 'storage']);
    expect(effectivePermissions('standard', ['tabs', 'storage'], ['tabs'])).toEqual(['tabs']);
  });
});

describe('download risk classification', () => {
  it('flags executables', () => {
    expect(classifyDownload({ filename: 'setup.exe' }).risk).toBe('medium');
  });
  it('flags type mismatches as high risk', () => {
    const r = classifyDownload({ filename: 'image.png', contentType: 'application/x-msdownload' });
    expect(r.risk).toBe('high');
    expect(r.reasons.join(' ')).toMatch(/does not match/i);
  });
  it('flags double extensions', () => {
    expect(classifyDownload({ filename: 'invoice.pdf.exe' }).risk).toBe('high');
  });
  it('leaves ordinary files at low risk', () => {
    expect(classifyDownload({ filename: 'photo.jpg', contentType: 'image/jpeg' }).risk).toBe('low');
    expect(classifyDownload({ filename: 'notes.txt', contentType: 'text/plain' }).risk).toBe('low');
    expect(classifyDownload({ filename: 'archive.zip', contentType: 'application/zip' }).risk).toBe('low');
  });
  it('does not call unknown files malicious', () => {
    const r = classifyDownload({ filename: 'blob', contentType: 'application/octet-stream' });
    expect(r.risk).toBe('low');
    expect(r.reasons).toContain('Unknown file type');
  });
});

describe('trusted renderer urls', () => {
  it('accepts the app renderer and rejects remote pages', () => {
    expect(isInternalRendererUrl('file:///app/dist/index.html')).toBe(true);
    expect(isInternalRendererUrl('http://localhost:5173/', 'http://localhost:5173')).toBe(true);
    expect(isInternalRendererUrl('https://evil.example/')).toBe(false);
    expect(isInternalRendererUrl(undefined)).toBe(false);
  });
});
