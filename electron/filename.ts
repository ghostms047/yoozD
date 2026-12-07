import * as path from 'node:path';

/**
 * Filename resolution for downloads.
 *
 * Rules:
 *  - The extension of a resolved name is never intentionally dropped.
 *  - Sanitization protects against traversal, Windows reserved names and
 *    invalid/control characters, but keeps the extension intact.
 *  - Duplicates keep the extension: "a.zip" -> "a (1).zip".
 *  - Long names are truncated on the stem, never on the extension.
 */

export const MAX_FILENAME_LENGTH = 200;

/** Conservative MIME -> extension map. Ambiguous types are intentionally absent. */
export const MIME_EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
  'application/json': '.json',
  'application/ld+json': '.json',
  'text/plain': '.txt',
  'text/html': '.html',
  'text/css': '.css',
  'text/csv': '.csv',
  'text/javascript': '.js',
  'application/javascript': '.js',
  'application/xml': '.xml',
  'text/xml': '.xml',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/x-matroska': '.mkv',
  'video/quicktime': '.mov',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/flac': '.flac',
  'application/x-7z-compressed': '.7z',
  'application/x-rar-compressed': '.rar',
  'application/vnd.rar': '.rar',
  'application/x-tar': '.tar',
  'application/gzip': '.gz',
  'application/x-iso9660-image': '.iso',
  'application/vnd.android.package-archive': '.apk',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'font/woff': '.woff',
  'font/woff2': '.woff2',
  'application/wasm': '.wasm',
};

const MIME_ALIASES: Record<string, string> = {
  'application/x-javascript': 'application/javascript',
  'image/pjpeg': 'image/jpeg',
  'audio/mp3': 'audio/mpeg',
  'video/m4v': 'video/mp4',
};

/** Resolve a MIME type to a safe extension. Returns null for ambiguous types. */
export function extensionForMime(contentType?: string | null): string | null {
  if (!contentType) return null;
  const base = String(contentType).split(';')[0].trim().toLowerCase();
  if (!base || base === 'application/octet-stream' || base === 'binary/octet-stream') return null;
  return MIME_EXTENSIONS[MIME_ALIASES[base] || base] || null;
}

/** Split "name.ext" into stem/ext without touching the extension. */
export function splitExtension(name: string): { stem: string; ext: string } {
  if (!name) return { stem: '', ext: '' };
  const idx = name.lastIndexOf('.');
  if (idx <= 0 || idx === name.length - 1) return { stem: name, ext: '' };
  const ext = name.slice(idx);
  // Only treat a short, dot-free suffix as an extension (".tar.gz" keeps ".gz").
  if (!/^\.[^.\s]{1,20}$/u.test(ext)) return { stem: name, ext: '' };
  return { stem: name.slice(0, idx), ext };
}

export function hasExtension(name: string): boolean {
  return splitExtension(name).ext.length > 0;
}

function codePointsTruncate(value: string, max: number): string {
  if (max <= 0) return '';
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  return chars.slice(0, max).join('');
}

/** Truncate a filename while preserving its extension. */
export function truncateFilename(name: string, max: number = MAX_FILENAME_LENGTH): string {
  if (!name) return '';
  if (Array.from(name).length <= max) return name;
  const { stem, ext } = splitExtension(name);
  const extLength = Array.from(ext).length;
  if (extLength >= max) return codePointsTruncate(name, max);
  return codePointsTruncate(stem, max - extLength) + ext;
}

const WINDOWS_RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

/**
 * Sanitize a filename without ever removing its extension.
 * Strips traversal, separators, control characters, Windows-invalid characters,
 * neutralizes reserved device names and truncates the stem on overlong names.
 */
export function sanitizeFilename(name: string): string {
  if (!name || typeof name !== 'string') return 'download';
  let base = name.normalize('NFC');
  // Header injection / control characters first.
  base = base.replace(/[\x00-\x1f\x7f]/g, '');
  // Treat both separators as path separators and keep only the last segment.
  const segments = base.replace(/\\/g, '/').split('/');
  base = segments[segments.length - 1] || '';
  // Windows-invalid characters.
  base = base.replace(/[<>:"|?*]/g, '');
  base = base.trim();

  let { stem, ext } = splitExtension(base);
  // Windows strips trailing dots/spaces from the stem; do the same deliberately.
  stem = stem.replace(/[. ]+$/u, '').trim();
  if (!stem) stem = 'download';
  if (WINDOWS_RESERVED.test(stem)) stem = `_${stem}`;
  const combined = stem + ext;
  return truncateFilename(combined || 'download');
}

/** Decode RFC 5987 / RFC 6266 ext-value, e.g. UTF-8''my%20file.pdf */
function decodeRfc5987(value: string): string | null {
  let v = value.trim();
  if (!v) return null;
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1);
  }
  // charset'lang'value
  const parts = v.split("'");
  let encoded = v;
  if (parts.length >= 3) encoded = parts.slice(2).join("'");
  else if (parts.length === 2) encoded = parts[1];
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

/**
 * Parse a Content-Disposition header and return the decoded filename.
 * Supports filename*=UTF-8''... and quoted/plain filename= forms.
 */
export function parseContentDisposition(header?: string | null): string | null {
  if (!header || typeof header !== 'string') return null;
  const star = /filename\*\s*=\s*("(?:[^"\\]|\\.)*"|[^;]+)/i.exec(header);
  if (star) {
    const decoded = decodeRfc5987(star[1]);
    if (decoded) return decoded;
  }
  const plain = /filename\s*=\s*("(?:[^"\\]|\\.)*"|[^;]+)/i.exec(header);
  if (plain) {
    let raw = plain[1].trim();
    if (raw.startsWith('"') && raw.endsWith('"')) raw = raw.slice(1, -1);
    raw = raw.replace(/\\(.)/g, '$1');
    if (/^UTF-8''/i.test(raw)) {
      const decoded = decodeRfc5987(raw);
      if (decoded) return decoded;
    }
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/** Best-effort filename from a URL pathname. */
export function filenameFromUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl);
    const last = u.pathname.split('/').filter(Boolean).pop();
    if (!last) return null;
    const decoded = decodeURIComponent(last);
    if (!decoded || decoded === '.' || decoded === '..') return null;
    return decoded;
  } catch {
    return null;
  }
}

export interface FilenameSources {
  contentDisposition?: string | null;
  electronFilename?: string | null;
  url?: string | null;
  contentType?: string | null;
  fallback?: string | null;
}

/**
 * Resolve the strongest available filename, in this order:
 * Content-Disposition -> Electron/API filename -> URL path -> MIME -> fallback.
 * The extension is preserved; MIME inference only happens when the chosen name
 * has no extension and the MIME type is unambiguous.
 */
export function resolveFilename(sources: FilenameSources): string {
  const fromCd = sanitizeFilename(parseContentDisposition(sources.contentDisposition) || '');
  const fromElectron = sanitizeFilename(sources.electronFilename || '');
  const fromUrl = sanitizeFilename(filenameFromUrl(sources.url) || '');
  const fallback = sanitizeFilename(sources.fallback || 'download');

  const ordered = [fromCd, fromElectron, fromUrl].filter((n) => n && n !== 'download');
  let chosen = ordered[0] || (fromCd !== 'download' ? fromCd : '') || (fromElectron !== 'download' ? fromElectron : '') || (fromUrl !== 'download' ? fromUrl : '') || fallback;

  if (!hasExtension(chosen)) {
    const mimeExt = extensionForMime(sources.contentType);
    if (mimeExt) {
      chosen = chosen + mimeExt;
    } else {
      // Never lose an extension that another source already knows about.
      const chosenStem = splitExtension(chosen).stem.toLowerCase();
      const altNames = [fromElectron, fromUrl, fallback, fromCd].filter(Boolean);
      for (const alt of altNames) {
        const altSplit = splitExtension(alt);
        if (!altSplit.ext) continue;
        const altStem = altSplit.stem.toLowerCase();
        if (!chosenStem || chosenStem === 'download' || chosenStem === altStem) {
          chosen = (chosenStem === 'download' ? chosen : chosen) + altSplit.ext;
          break;
        }
      }
    }
  }

  return sanitizeFilename(chosen) || 'download';
}

/** Return a non-colliding filename, preserving the extension. */
export function uniqueFilename(dir: string, name: string, exists: (p: string) => boolean): string {
  if (!exists(path.join(dir, name))) return name;
  const { stem, ext } = splitExtension(name);
  let i = 1;
  while (exists(path.join(dir, `${stem} (${i})${ext}`))) i++;
  return `${stem} (${i})${ext}`;
}

export function isPathInside(child: string, parent: string): boolean {
  const c = path.resolve(child);
  const p = path.resolve(parent);
  return c === p || c.startsWith(p + path.sep);
}
