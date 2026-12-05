import { describe, it, expect } from 'vitest';
import { DownloadEngine } from '../electron/download-engine';

function makeEngine() {
  return new DownloadEngine({ onProgress: () => {}, onComplete: () => {}, onError: () => {} }, 3);
}

describe('categorize', () => {
  const e = makeEngine();
  it('categorizes videos', () => expect(e.categorize('movie.mp4')).toBe('Videos'));
  it('categorizes archives', () => expect(e.categorize('archive.zip')).toBe('Archives'));
  it('categorizes isos', () => expect(e.categorize('ubuntu.iso')).toBe('ISOs'));
  it('categorizes unknown as Other', () => expect(e.categorize('foo.xyz')).toBe('Other'));
});

describe('decideConnections', () => {
  const e = makeEngine();
  it('single for small files', () => {
    const item: any = { totalSize: 1024 * 1024 };
    expect(e.decideConnections(item)).toBe(1);
  });
  it('scales for large files', () => {
    const item: any = { totalSize: 10 * 1024 * 1024 };
    const n = e.decideConnections(item);
    expect(n).toBeGreaterThan(1);
    expect(n).toBeLessThanOrEqual(64);
  });
  it('caps at 64', () => {
    const item: any = { totalSize: 100 * 1024 * 1024 };
    expect(e.decideConnections(item)).toBeLessThanOrEqual(64);
  });
});
