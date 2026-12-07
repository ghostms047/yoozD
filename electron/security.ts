import * as fs from 'node:fs';
import * as path from 'node:path';
import type { RiskLevel, SecurityMode } from './types';
import { isPathInside, splitExtension } from './filename';

/**
 * Security helpers for yoozD.
 *
 * Mooshtaba is a genuinely stricter profile: every website permission is denied
 * unless it is on the tiny safe list (fullscreen), popups are blocked, unsafe
 * navigation schemes are refused, clipboard monitoring stays off and extension
 * permissions must be explicitly granted by the user.
 */

export const SECURITY_MODES: SecurityMode[] = ['standard', 'mooshtaba'];

/** Permissions allowed without prompting in standard mode. */
const STANDARD_ALLOWED = new Set<string>([
  'media',
  'notifications',
  'fullscreen',
  'clipboard-sanitized-write',
  'pointerLock',
]);

/** Mooshtaba denies everything except fullscreen (needed to watch videos). */
const MOOSHTABA_ALLOWED = new Set<string>(['fullscreen']);

export function permissionDecision(mode: SecurityMode, permission: string): boolean {
  if (!permission) return false;
  if (permission === 'clipboard-read') return false; // never silently readable
  if (mode === 'mooshtaba') return MOOSHTABA_ALLOWED.has(permission);
  return STANDARD_ALLOWED.has(permission);
}

/** Only http(s) and about:blank may be navigated to inside a webview/window. */
export function isAllowedNavigation(url: string, _mode: SecurityMode = 'standard'): boolean {
  if (!url) return false;
  if (url === 'about:blank') return true;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** External links may only leave the app through http(s). */
export function isSafeExternalUrl(url: string): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidExtensionId(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  if (id === '.' || id === '..') return false;
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id);
}

export const POPUP_LIMITS = {
  minWidth: 240,
  minHeight: 200,
  maxWidth: 800,
  maxHeight: 720,
  defaultWidth: 360,
  defaultHeight: 480,
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** Clamp popup dimensions into safe, usable bounds. */
export function clampPopupSize(width?: unknown, height?: unknown): { width: number; height: number } {
  const w = typeof width === 'number' && Number.isFinite(width) ? Math.round(width) : POPUP_LIMITS.defaultWidth;
  const h = typeof height === 'number' && Number.isFinite(height) ? Math.round(height) : POPUP_LIMITS.defaultHeight;
  return {
    width: clamp(w, POPUP_LIMITS.minWidth, POPUP_LIMITS.maxWidth),
    height: clamp(h, POPUP_LIMITS.minHeight, POPUP_LIMITS.maxHeight),
  };
}

export interface Rect { x: number; y: number; width: number; height: number }

/**
 * Position a popup below a toolbar anchor and keep it fully inside the display
 * work area. Works with negative coordinates (secondary monitors).
 */
export function computePopupBounds(anchor: Rect | undefined, size: { width: number; height: number }, workArea: Rect): Rect {
  const gap = 6;
  const margin = 8;
  const a = anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y) ? anchor : undefined;
  let x = a ? Math.round(a.x + a.width / 2 - size.width / 2) : workArea.x + margin;
  let y = a ? Math.round(a.y + (a.height || 0) + gap) : workArea.y + margin;
  const maxX = workArea.x + workArea.width - size.width - margin;
  const maxY = workArea.y + workArea.height - size.height - margin;
  x = clamp(x, workArea.x + margin, Math.max(workArea.x + margin, maxX));
  y = clamp(y, workArea.y + margin, Math.max(workArea.y + margin, maxY));
  return { x, y, width: size.width, height: size.height };
}

/**
 * Resolve a file inside an extension directory for the popup protocol handler.
 * Rejects absolute paths, traversal, null bytes and anything outside the
 * extension's own folder. Returns null when the resource is not allowed.
 */
export function resolveExtensionResource(extensionDir: string, relative: string): string | null {
  if (typeof relative !== 'string' || !relative || relative.length > 1024) return null;
  if (relative.includes('\0')) return null;
  let rel = relative;
  try { rel = decodeURIComponent(relative); } catch { return null; }
  rel = rel.replace(/\\/g, '/');
  if (rel.startsWith('/') || /^[a-zA-Z]:/.test(rel)) return null;
  if (rel.split('/').some((s) => s === '..')) return null;
  const root = path.resolve(extensionDir);
  const target = path.resolve(root, rel);
  if (!isPathInside(target, root) || target === root) return null;
  try {
    if (!fs.statSync(target).isFile()) return null;
  } catch {
    return null;
  }
  return target;
}

/** A popup entry point must be a relative .html/.htm file inside the extension. */
export function isValidPopupPath(p: unknown): p is string {
  if (typeof p !== 'string' || !p || p.length > 512) return false;
  const normalized = p.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return false;
  if (normalized.split('/').some((s) => s === '..' || s === '' || s === '.')) return false;
  return /\.html?$/i.test(normalized);
}

/** Sensitive permissions that require an explicit user grant in Mooshtaba. */
export const SENSITIVE_PERMISSIONS = ['filesystem', 'network', 'history', 'clipboard', 'pages'];

/**
 * Compute the permissions an extension actually gets.
 * Standard mode honours the manifest (minus revoked grants); Mooshtaba requires
 * every declared permission to have been explicitly granted by the user.
 */
export function effectivePermissions(
  mode: SecurityMode,
  declared: string[] | undefined,
  granted: string[] | null | undefined,
): string[] {
  const declaredList = Array.isArray(declared) ? declared.filter((p) => typeof p === 'string') : [];
  const unique = [...new Set(declaredList)];
  if (mode !== 'mooshtaba') {
    if (!granted) return unique;
    const grantedSet = new Set(granted);
    return unique.filter((p) => grantedSet.has(p));
  }
  const grantedSet = new Set(Array.isArray(granted) ? granted : []);
  return unique.filter((p) => grantedSet.has(p));
}

const DANGEROUS_EXTENSIONS = new Set([
  '.exe', '.msi', '.msix', '.bat', '.cmd', '.com', '.scr', '.pif', '.vbs', '.vbe',
  '.js', '.jse', '.wsf', '.wsh', '.hta', '.ps1', '.psm1', '.jar', '.reg', '.lnk',
  '.docm', '.xlsm', '.pptm', '.iso', '.dmg', '.apk', '.app', '.deb', '.rpm', '.sh',
]);

const EXECUTABLE_MIMES = new Set([
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/vnd.microsoft.portable-executable',
  'application/x-executable',
  'application/x-msi',
  'application/x-ms-shortcut',
  'application/java-archive',
  'application/x-sh',
]);

const MACRO_EXTENSIONS = new Set(['.docm', '.xlsm', '.pptm', '.dotm', '.xlam']);

/** Extensions that look like harmless documents or media. */
const SAFE_LOOKING_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif', '.ico',
  '.pdf', '.zip', '.txt', '.csv', '.json', '.html', '.htm', '.css',
  '.mp4', '.mkv', '.webm', '.mov', '.mp3', '.wav', '.ogg', '.flac',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
]);

/** MIME families that must never be paired with an executable extension. */
function isDocumentOrMediaMime(mime: string): boolean {
  return (
    mime.startsWith('image/') ||
    mime.startsWith('audio/') ||
    mime.startsWith('video/') ||
    mime === 'application/pdf' ||
    mime === 'application/zip' ||
    mime.startsWith('text/') ||
    mime === 'application/json'
  );
}

export interface DownloadRisk {
  risk: RiskLevel;
  reasons: string[];
  extension: string;
  mimeType: string;
}

/**
 * Classify a download by filename/extension/MIME/source. This is a warning
 * system only: it never claims a file is malicious, it flags combinations that
 * deserve a second look.
 */
export function classifyDownload(input: {
  filename?: string | null;
  contentType?: string | null;
  url?: string | null;
  finalUrl?: string | null;
}): DownloadRisk {
  const filename = input.filename || '';
  const extension = splitExtension(filename).ext.toLowerCase();
  const mimeType = String(input.contentType || '').split(';')[0].trim().toLowerCase();
  const reasons: string[] = [];
  let score = 0;

  const dangerousExt = DANGEROUS_EXTENSIONS.has(extension);
  const executableMime = EXECUTABLE_MIMES.has(mimeType);
  const macroExt = MACRO_EXTENSIONS.has(extension);
  const mimeLooksSafe = !!mimeType && isDocumentOrMediaMime(mimeType);
  const extLooksSafe = SAFE_LOOKING_EXTENSIONS.has(extension);
  const mismatch = (dangerousExt && mimeLooksSafe) || (extLooksSafe && executableMime);

  if (dangerousExt) {
    score = Math.max(score, 2);
    reasons.push(`Executable or script file type (${extension})`);
  }
  if (mismatch) {
    score = Math.max(score, 3);
    reasons.push(`File type does not match the server content type (${mimeType})`);
  }
  if (executableMime && !dangerousExt) {
    score = Math.max(score, 2);
    reasons.push('Server declares an executable content type');
  }
  if (macroExt) {
    score = Math.max(score, 2);
    reasons.push('Office file with macros');
  }
  // Double extension such as invoice.pdf.exe
  if (/\.[a-z0-9]{1,8}\.(exe|scr|bat|cmd|com|pif|vbs|js|jar|msi|ps1)$/i.test(filename) && !/^\.(tar|gz)/i.test(extension)) {
    score = Math.max(score, 3);
    reasons.push('Filename uses a double extension');
  }
  if (!extension && mimeType === 'application/octet-stream') {
    reasons.push('Unknown file type');
  }

  const risk: RiskLevel = score >= 3 ? 'high' : score >= 2 ? 'medium' : 'low';
  return { risk, reasons, extension, mimeType };
}

/** True for URLs that belong to the app's own renderer (IPC senders). */
export function isInternalRendererUrl(url: string | undefined, devServerUrl?: string): boolean {
  if (!url) return false;
  if (devServerUrl && url.startsWith(devServerUrl)) return true;
  if (!url.startsWith('file://')) return false;
  try {
    const u = new URL(url);
    return /\/dist\/index\.html?$/.test(u.pathname) || u.pathname.endsWith('/index.html');
  } catch {
    return false;
  }
}
