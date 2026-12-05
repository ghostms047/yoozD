import { describe, it, expect } from 'vitest';
import { sanitizeFilename, safeJoin, uniqueFilename, isPathInside } from '../electron/util';

describe('sanitizeFilename', () => {
  it('strips path separators', () => {
    expect(sanitizeFilename('../../etc/passwd')).not.toContain('/');
    expect(sanitizeFilename('a\\b.exe')).toBe('ab.exe');
  });
  it('returns download for empty', () => {
    expect(sanitizeFilename('')).toBe('download');
    expect(sanitizeFilename('..')).toBe('download');
  });
  it('limits length', () => {
    const long = 'a'.repeat(300) + '.zip';
    expect(sanitizeFilename(long).length).toBeLessThanOrEqual(200);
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
    const exists = (p: string) => seen.has(p.split('/').pop()!);
    expect(uniqueFilename('/tmp', 'a.zip', exists)).toBe('a (2).zip');
  });
});
