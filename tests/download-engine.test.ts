import { describe, it, expect } from 'vitest';
import {
  DownloadEngine,
  adaptiveIncrease,
  adaptiveDecrease,
  probeUrl,
  MAX_CONNECTIONS,
  ADAPTIVE_STEPS,
} from '../electron/download-engine';

function makeEngine(maxConnections = 64) {
  return new DownloadEngine({ onProgress: () => {}, onComplete: () => {}, onError: () => {} }, 3, maxConnections);
}

describe('categorize', () => {
  const e = makeEngine();
  it('categorizes videos', () => expect(e.categorize('movie.mp4')).toBe('Videos'));
  it('categorizes archives', () => expect(e.categorize('archive.zip')).toBe('Archives'));
  it('categorizes isos', () => expect(e.categorize('ubuntu.iso')).toBe('ISOs'));
  it('categorizes unknown as Other', () => expect(e.categorize('foo.xyz')).toBe('Other'));
});

describe('initial connection selection', () => {
  const e = makeEngine();
  it('single for small files', () => {
    expect(e.decideConnections({ totalSize: 1024 * 1024 })).toBe(1);
  });
  it('scales for large files', () => {
    const n = e.decideConnections({ totalSize: 10 * 1024 * 1024 });
    expect(n).toBeGreaterThan(1);
    expect(n).toBeLessThanOrEqual(MAX_CONNECTIONS);
  });
  it('does not start at the maximum', () => {
    expect(e.decideConnections({ totalSize: 100 * 1024 * 1024 })).toBeLessThanOrEqual(32);
  });
  it('caps at 64', () => {
    const huge = makeEngine(64).decideConnections({ totalSize: 100 * 1024 * 1024 * 1024 });
    expect(huge).toBeLessThanOrEqual(MAX_CONNECTIONS);
  });
  it('respects the user connection ceiling', () => {
    const limited = makeEngine(4);
    expect(limited.decideConnections({ totalSize: 100 * 1024 * 1024 })).toBeLessThanOrEqual(4);
  });
  it('uses one connection without Range support or unknown size', () => {
    expect(e.decideConnections({ totalSize: 100 * 1024 * 1024, supportsRange: false })).toBe(1);
    expect(e.decideConnections({ totalSize: 0 })).toBe(1);
  });
});

describe('adaptive growth', () => {
  it('ramps through the documented steps', () => {
    let n = 1;
    const seen = [n];
    while (n < 64) {
      const next = adaptiveIncrease(n, 64);
      expect(next).toBeGreaterThan(n);
      n = next;
      seen.push(n);
    }
    expect(seen).toEqual(ADAPTIVE_STEPS);
  });
  it('never exceeds the ceiling or 64', () => {
    expect(adaptiveIncrease(1, 4)).toBe(4);
    expect(adaptiveIncrease(4, 4)).toBe(4);
    expect(adaptiveIncrease(64, 64)).toBe(64);
    expect(adaptiveIncrease(32, 64)).toBeLessThanOrEqual(MAX_CONNECTIONS);
  });
  it('backs off when the server throttles', () => {
    expect(adaptiveDecrease(64)).toBe(32);
    expect(adaptiveDecrease(32)).toBe(16);
    expect(adaptiveDecrease(16)).toBe(8);
    expect(adaptiveDecrease(1)).toBe(1);
  });
});

describe('probeUrl', () => {
  it('rejects unsupported protocols', async () => {
    await expect(probeUrl('ftp://example.com/file.zip', 500)).rejects.toThrow();
  });
});
