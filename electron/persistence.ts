import * as fs from 'node:fs';
import * as path from 'node:path';
import { app } from 'electron';

function baseDir() {
  const d = path.join(app.getPath('userData'), 'yoozD');
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  return d;
}

function filePath(name: string) { return path.join(baseDir(), name); }

export function readJson<T>(name: string, fallback: T): T {
  try {
    const p = filePath(name);
    if (!fs.existsSync(p)) return fallback;
    return JSON.parse(fs.readFileSync(p, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(name: string, data: unknown) {
  try {
    fs.writeFileSync(filePath(name), JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    console.error('writeJson failed', e);
  }
}

export function downloadsPath() { return filePath('downloads.json'); }
export function settingsPath() { return filePath('settings.json'); }
export function extensionsDir() {
  const d = path.join(baseDir(), 'extensions');
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  return d;
}
