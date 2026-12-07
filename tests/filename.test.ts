import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import {
  sanitizeFilename,
  uniqueFilename,
  truncateFilename,
  splitExtension,
  parseContentDisposition,
  extensionForMime,
  resolveFilename,
  filenameFromUrl,
} from '../electron/filename';

describe('extension preservation', () => {
  it('keeps common extensions through sanitization', () => {
    expect(sanitizeFilename('video.mp4')).toBe('video.mp4');
    expect(sanitizeFilename('archive.zip')).toBe('archive.zip');
    expect(sanitizeFilename('report.pdf')).toBe('report.pdf');
    expect(sanitizeFilename('setup.exe')).toBe('setup.exe');
  });
  it('keeps unicode extensions and names', () => {
    expect(sanitizeFilename('گزارش.pdf')).toBe('گزارش.pdf');
    expect(sanitizeFilename('файл.документ')).toBe('файл.документ');
  });
  it('does not confuse dots in the stem', () => {
    expect(splitExtension('my.video.final.mp4')).toEqual({ stem: 'my.video.final', ext: '.mp4' });
  });
});

describe('sanitizeFilename', () => {
  it('strips path separators and traversal', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('a\\b.exe')).toBe('b.exe');
    expect(sanitizeFilename('..\\..\\windows\\system32\\x.dll')).toBe('x.dll');
  });
  it('returns download for empty or dot names', () => {
    expect(sanitizeFilename('')).toBe('download');
    expect(sanitizeFilename('..')).toBe('download');
    expect(sanitizeFilename('.')).toBe('download');
  });
  it('strips Windows invalid chars but keeps the extension', () => {
    expect(sanitizeFilename('a<b>c:d"e|f?g*h.txt')).toBe('abcdefgh.txt');
  });
  it('neutralizes Windows reserved device names', () => {
    expect(sanitizeFilename('CON')).toBe('_CON');
    expect(sanitizeFilename('aux.txt')).toBe('_aux.txt');
    expect(sanitizeFilename('LPT1.pdf')).toBe('_LPT1.pdf');
  });
  it('removes control characters', () => {
    expect(sanitizeFilename('a\u0000b\u001f.zip')).toBe('ab.zip');
  });
  it('truncates long names but keeps the extension', () => {
    const long = 'a'.repeat(300) + '.zip';
    const out = sanitizeFilename(long);
    expect(out.length).toBeLessThanOrEqual(200);
    expect(out.endsWith('.zip')).toBe(true);
    expect(truncateFilename('very-long-name-' + 'x'.repeat(300) + '.pdf', 40).endsWith('.pdf')).toBe(true);
  });
});

describe('parseContentDisposition', () => {
  it('parses a quoted filename', () => {
    expect(parseContentDisposition('attachment; filename="example.pdf"')).toBe('example.pdf');
  });
  it('parses an unquoted filename', () => {
    expect(parseContentDisposition('attachment; filename=example.zip')).toBe('example.zip');
  });
  it('parses RFC 5987 filename*', () => {
    expect(parseContentDisposition("attachment; filename*=UTF-8''example%20file.pdf")).toBe('example file.pdf');
  });
  it('prefers filename* over filename', () => {
    expect(parseContentDisposition('attachment; filename="fallback.txt"; filename*=UTF-8\'\'%D9%81%D8%A7%DB%8C%D9%84.pdf')).toBe('فایل.pdf');
  });
  it('decodes percent-encoded quoted filenames', () => {
    expect(parseContentDisposition('attachment; filename="caf%C3%A9.pdf"')).toBe('café.pdf');
  });
  it('returns null when absent', () => {
    expect(parseContentDisposition('attachment')).toBeNull();
    expect(parseContentDisposition(null)).toBeNull();
  });
});

describe('MIME mapping', () => {
  it('maps conservative types', () => {
    expect(extensionForMime('application/pdf')).toBe('.pdf');
    expect(extensionForMime('application/zip')).toBe('.zip');
    expect(extensionForMime('application/json')).toBe('.json');
    expect(extensionForMime('text/plain')).toBe('.txt');
    expect(extensionForMime('text/html; charset=utf-8')).toBe('.html');
    expect(extensionForMime('image/png')).toBe('.png');
    expect(extensionForMime('image/jpeg')).toBe('.jpg');
    expect(extensionForMime('image/webp')).toBe('.webp');
    expect(extensionForMime('video/mp4')).toBe('.mp4');
    expect(extensionForMime('audio/mpeg')).toBe('.mp3');
    expect(extensionForMime('application/x-7z-compressed')).toBe('.7z');
  });
  it('does not invent extensions for ambiguous types', () => {
    expect(extensionForMime('application/octet-stream')).toBeNull();
    expect(extensionForMime('application/unknown')).toBeNull();
    expect(extensionForMime(undefined)).toBeNull();
  });
});

describe('resolveFilename', () => {
  it('prefers Content-Disposition', () => {
    expect(resolveFilename({
      contentDisposition: 'attachment; filename="real.zip"',
      electronFilename: 'electron.bin',
      url: 'https://x.test/url.txt',
    })).toBe('real.zip');
  });
  it('prefers Electron filename over the URL', () => {
    expect(resolveFilename({ electronFilename: 'electron.mp4', url: 'https://x.test/url.txt' })).toBe('electron.mp4');
  });
  it('uses the URL pathname', () => {
    expect(resolveFilename({ url: 'https://x.test/files/video.mp4?token=abc' })).toBe('video.mp4');
  });
  it('infers an extension from a reliable MIME type', () => {
    expect(resolveFilename({ url: 'https://x.test/download', contentType: 'application/pdf' })).toBe('download.pdf');
  });
  it('never loses an extension the URL already has', () => {
    expect(resolveFilename({
      contentDisposition: 'attachment; filename="video"',
      url: 'https://x.test/video.mp4',
      contentType: 'application/octet-stream',
    })).toBe('video.mp4');
  });
  it('uses the fallback when nothing else is available', () => {
    expect(resolveFilename({ url: 'https://x.test/' })).toBe('download');
    expect(resolveFilename({})).toBe('download');
  });
  it('decodes and sanitizes Content-Disposition safely', () => {
    expect(resolveFilename({
      contentDisposition: 'attachment; filename="..%2F..%2Fetc%2Fpasswd"',
      url: 'https://x.test/x.bin',
    })).not.toContain('/');
  });
  it('preserves Unicode filenames', () => {
    expect(resolveFilename({ contentDisposition: "attachment; filename*=UTF-8''%D9%81%D8%A7%DB%8C%D9%84.mp4" })).toBe('فایل.mp4');
  });
});

describe('filenameFromUrl', () => {
  it('handles trailing slashes', () => {
    expect(filenameFromUrl('https://x.test/')).toBeNull();
    expect(filenameFromUrl('https://x.test/a/b.zip')).toBe('b.zip');
  });
});

describe('uniqueFilename', () => {
  const seen = new Set(['file.zip', 'file (1).zip', 'file (2).zip']);
  const exists = (p: string) => seen.has(path.basename(p));
  it('keeps the extension for duplicates', () => {
    expect(uniqueFilename('/tmp', 'file.zip', exists)).toBe('file (3).zip');
    expect(uniqueFilename('/tmp', 'file.zip', () => false)).toBe('file.zip');
  });
});
