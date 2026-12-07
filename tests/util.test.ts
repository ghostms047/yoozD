import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { sanitizeFilename, safeJoin, uniqueFilename, isPathInside } from '../electron/util';

describe('sanitizeFilename', () => {
  it('strips path separators', () => {
    expect(sanitizeFilename('../../etc/passwd')).not.toContain('/');
    // Path segments are dropped rather than concatenated, and the extension is kept.
    expect(sanitizeFilename('a\\b.exe')).toBe('b.exe');
  });
  it('returns download for empty', () => {
    expect(sanitizeFilename('')).toBe('download');
    expect(sanitizeFilename('..')).toBe('download');
  });
  it('limits length', () => {
    const long = 'a'.repeat(300) + '.zip';
    expect(sanitizeFilename(long).length).toBeLessThanOrEqual(200);
  });
  it('handles Windows reserved names', () => {
    expect(sanitizeFilename('CON')).toBe('_CON');
    expect(sanitizeFilename('aux.txt')).toBe('_aux.txt');
  });
  it('strips Windows invalid chars', () => {
    expect(sanitizeFilename('a<b>c:d"e|f?g*h.txt')).toBe('abcdefgh.txt');
  });
});

describe('isPathInside', () => {
  it('detects inside', () => {
    expect(isPathInside('/tmp/foo/bar', '/tmp/foo')).toBe(true);
  });
  it('detects outside', () => {
    expect(isPathInside('/etc/passwd', '/tmp/foo')).toBe(false);
  });
});

describe('uniqueFilename', () => {
  it('returns original if not exists', () => {
    expect(uniqueFilename('/tmp', 'a.zip', () => false)).toBe('a.zip');
  });
  it('appends counter', () => {
    const seen = new Set(['a.zip', 'a (1).zip']);
    const exists = (p: string) => seen.has(path.basename(p));
    expect(uniqueFilename('/tmp', 'a.zip', exists)).toBe('a (2).zip');
  });
});
