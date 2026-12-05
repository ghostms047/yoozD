import * as path from 'node:path';

export function sanitizeFilename(name: string): string {
  if (!name) return 'download';
  // strip path separators and traversal
  let base = name.replace(/[/\\]/g, '');
  base = base.replace(/\.\.+/g, '.');
  // remove control chars and Windows-invalid chars
  base = base.replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '');
  base = base.trim();
  if (!base || base === '.' || base === '..') return 'download';
  // handle Windows reserved names
  const reserved = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;
  if (reserved.test(base)) base = '_' + base;
  // limit length
  if (base.length > 200) base = base.slice(0, 200);
  return base;
}

export function safeJoin(base: string, filename: string): string {
  const safe = sanitizeFilename(filename);
  const resolved = path.resolve(base, safe);
  const baseResolved = path.resolve(base);
  if (!resolved.startsWith(baseResolved + path.sep) && resolved !== baseResolved) {
    return path.join(baseResolved, 'download');
  }
  return resolved;
}

export function isPathInside(child: string, parent: string): boolean {
  const c = path.resolve(child);
  const p = path.resolve(parent);
  return c === p || c.startsWith(p + path.sep);
}

export function uniqueFilename(dir: string, name: string, exists: (p: string) => boolean): string {
  if (!exists(path.join(dir, name))) return name;
  const ext = path.extname(name);
  const stem = path.basename(name, ext);
  let i = 1;
  while (exists(path.join(dir, `${stem} (${i})${ext}`))) i++;
  return `${stem} (${i})${ext}`;
}
