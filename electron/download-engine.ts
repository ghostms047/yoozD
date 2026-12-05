import * as http from 'node:http';
import * as https from 'node:https';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { URL } from 'node:url';
import { DownloadItem, DownloadSegment, DownloadStatus } from './types';

export interface EngineEvents {
  onProgress: (item: DownloadItem) => void;
  onComplete: (item: DownloadItem) => void;
  onError: (item: DownloadItem, err: Error) => void;
}

const MAX_CONNECTIONS = 64;
const SPEED_WINDOW_MS = 3000;

export class DownloadEngine {
  private items = new Map<string, DownloadItem>();
  private controllers = new Map<string, AbortController[]>();
  private speedSamples = new Map<string, { t: number; bytes: number }[]>();
  private events: EngineEvents;
  private activeCount = 0;
  private maxConcurrent: number;

  constructor(events: EngineEvents, maxConcurrent = 3) {
    this.events = events;
    this.maxConcurrent = maxConcurrent;
  }

  setMaxConcurrent(n: number) { this.maxConcurrent = n; }

  get(id: string) { return this.items.get(id); }
  getAll() { return [...this.items.values()]; }
  load(items: DownloadItem[]) {
    for (const it of items) {
      // reset transient in-progress to paused so user can resume
      if (it.status === 'downloading' || it.status === 'queued') it.status = 'paused';
      this.items.set(it.id, it);
    }
  }

  async enqueue(item: DownloadItem): Promise<void> {
    this.items.set(item.id, item);
    this.speedSamples.set(item.id, []);
    this.schedule();
  }

  private schedule() {
    // start queued items up to concurrency
    for (const it of this.items.values()) {
      if (it.status === 'queued' && this.activeCount < this.maxConcurrent) {
        this.start(it.id).catch(() => {});
      }
    }
  }

  async start(id: string): Promise<void> {
    const item = this.items.get(id);
    if (!item) return;
    if (item.status === 'downloading') return;
    item.status = 'downloading';
    item.updatedAt = Date.now();
    this.activeCount++;
    this.emit(item);

    try {
      // ensure file exists with right size
      await this.ensureFile(item);
      // probe if no size
      if (item.totalSize <= 0) {
        await this.probe(item);
        await this.ensureFile(item);
      }
      // decide connections
      const conns = this.decideConnections(item);
      item.connections = conns;
      // build segments if empty
      if (item.segments.length === 0) {
        item.segments = this.buildSegments(item, conns);
      }
      if (item.totalSize <= 0) {
        // unknown size: treat as single stream
        item.segments = [{ index: 0, start: 0, end: -1, downloaded: 0 }];
        item.connections = 1;
      } else {
        // resume: rebuild remaining? keep segments, reset downloaded per segment to 0? segments already track downloaded
      }
      this.controllers.set(id, []);
      await this.runSegments(item);
      // verify completion
      const totalDownloaded = item.segments.reduce((a, s) => a + s.downloaded, 0);
      item.downloadedSize = Math.min(item.totalSize || totalDownloaded, totalDownloaded);
      if (item.totalSize > 0 && item.downloadedSize >= item.totalSize) {
        item.status = 'completed';
        item.speed = 0;
        item.eta = 0;
        this.emit(item);
        this.events.onComplete(item);
      } else if (item.status === 'downloading') {
        // unknown size completed when all segments done
        item.status = 'completed';
        item.totalSize = item.downloadedSize;
        this.emit(item);
        this.events.onComplete(item);
      }
    } catch (e: any) {
      const it = this.items.get(id);
      if (it && it.status !== 'paused' && it.status !== 'cancelled') {
        it.status = 'failed';
        it.error = e?.message || String(e);
        this.emit(it);
        this.events.onError(it, e instanceof Error ? e : new Error(String(e)));
      }
    } finally {
      this.activeCount = Math.max(0, this.activeCount - 1);
      this.schedule();
    }
  }

  pause(id: string) {
    const item = this.items.get(id);
    if (!item) return;
    item.status = 'paused';
    const ctrls = this.controllers.get(id) || [];
    for (const c of ctrls) c.abort();
    this.controllers.set(id, []);
    item.speed = 0;
    item.eta = 0;
    this.emit(item);
  }

  cancel(id: string) {
    const item = this.items.get(id);
    if (!item) return;
    item.status = 'cancelled';
    const ctrls = this.controllers.get(id) || [];
    for (const c of ctrls) c.abort();
    this.controllers.set(id, []);
    // delete file
    try { if (fs.existsSync(item.savePath)) fs.unlinkSync(item.savePath); } catch {}
    this.emit(item);
  }

  retry(id: string) {
    const item = this.items.get(id);
    if (!item) return;
    item.status = 'queued';
    item.error = undefined;
    this.emit(item);
    this.schedule();
  }

  resume(id: string) {
    const item = this.items.get(id);
    if (!item) return;
    if (item.status !== 'paused') return;
    item.status = 'queued';
    this.emit(item);
    this.schedule();
  }

  public schedulePublic() { this.schedule(); }

  remove(id: string) {
    this.cancel(id);
    this.items.delete(id);
    this.speedSamples.delete(id);
  }

  private emit(item: DownloadItem) {
    item.updatedAt = Date.now();
    this.events.onProgress({ ...item, segments: item.segments.map(s => ({ ...s })) });
  }

  public decideConnections(item: DownloadItem): number {
    const size = item.totalSize;
    if (size <= 0) return 1;
    // heuristic: 1 conn per ~1MB up to max, capped
    let n = Math.ceil(size / (1024 * 1024));
    n = Math.min(n, MAX_CONNECTIONS);
    n = Math.max(1, n);
    // small files single connection
    if (size < 2 * 1024 * 1024) n = 1;
    return n;
  }

  private buildSegments(item: DownloadItem, conns: number): DownloadSegment[] {
    const size = item.totalSize;
    if (size <= 0 || conns <= 1) {
      return [{ index: 0, start: 0, end: size > 0 ? size - 1 : 0, downloaded: 0 }];
    }
    const segSize = Math.ceil(size / conns);
    const segs: DownloadSegment[] = [];
    for (let i = 0; i < conns; i++) {
      const start = i * segSize;
      const end = Math.min(start + segSize - 1, size - 1);
      if (start >= size) break;
      segs.push({ index: i, start, end, downloaded: 0 });
    }
    return segs;
  }

  private async ensureFile(item: DownloadItem) {
    const dir = path.dirname(item.savePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (item.totalSize > 0) {
      // preallocate if not exists
      if (!fs.existsSync(item.savePath)) {
        const fd = fs.openSync(item.savePath, 'w');
        fs.ftruncateSync(fd, item.totalSize);
        fs.closeSync(fd);
      }
    } else {
      if (!fs.existsSync(item.savePath)) fs.writeFileSync(item.savePath, '');
    }
  }

  private probe(item: DownloadItem): Promise<void> {
    return new Promise((resolve, reject) => {
      const u = new URL(item.url);
      const mod = u.protocol === 'https:' ? https : http;
      const req = mod.request(item.url, { method: 'HEAD', headers: { 'User-Agent': 'yoozD/1.0' } }, (res) => {
        // follow redirects
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          item.url = new URL(res.headers.location, item.url).toString();
          res.resume();
          this.probe(item).then(resolve).catch(reject);
          return;
        }
        const cl = res.headers['content-length'];
        if (cl) item.totalSize = parseInt(cl, 10);
        const cd = res.headers['content-disposition'];
        if (cd) {
          const m = cd.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
          if (m) {
            try { item.filename = decodeURIComponent(m[1]); } catch { item.filename = m[1]; }
          }
        }
        const ct = res.headers['content-type'];
        if (ct) item.mimeType = ct.split(';')[0];
        res.resume();
        resolve();
      });
      req.on('error', reject);
      req.end();
    });
  }

  private runSegments(item: DownloadItem): Promise<void> {
    return new Promise((resolve, reject) => {
      const pending = item.segments.filter(s => !s.done);
      if (pending.length === 0) { resolve(); return; }
      let completed = 0;
      let failed: Error | null = null;
      const totalToComplete = pending.length;
      const launch = (seg: DownloadSegment) => {
        this.downloadSegment(item, seg)
          .then(() => {
            completed++;
            if (completed >= totalToComplete && !failed) resolve();
          })
          .catch((e) => {
            if (!failed) { failed = e instanceof Error ? e : new Error(String(e)); reject(failed); }
          });
      };
      // limit concurrency by connections already; launch all segments (each is one connection)
      // but cap simultaneous segment downloads to item.connections
      const queue = [...pending];
      const maxSim = Math.min(item.connections, pending.length);
      let inFlight = 0;
      const pump = () => {
        while (inFlight < maxSim && queue.length > 0) {
          const seg = queue.shift()!;
          inFlight++;
          this.downloadSegment(item, seg)
            .then(() => { inFlight--; pump(); completed++; if (completed >= totalToComplete && !failed) resolve(); })
            .catch((e) => { if (!failed) { failed = e instanceof Error ? e : new Error(String(e)); reject(failed); } });
        }
      };
      pump();
      // safety: if no pending
      if (pending.length === 0) resolve();
    });
  }

  private downloadSegment(item: DownloadItem, seg: DownloadSegment): Promise<void> {
    return new Promise((resolve, reject) => {
      if (item.status !== 'downloading') { resolve(); return; }
      const unknown = seg.end < 0;
      const segSize = unknown ? Infinity : (seg.end - seg.start + 1);
      const remaining = unknown ? Infinity : segSize - seg.downloaded;
      if (!unknown && remaining <= 0) { resolve(); return; }
      const rangeStart = seg.start + seg.downloaded;
      const ctrl = new AbortController();
      (this.controllers.get(item.id) || []).push(ctrl);
      const u = new URL(item.url);
      const mod = u.protocol === 'https:' ? https : http;
      const req = mod.request(item.url, {
        method: 'GET',
        headers: {
          'User-Agent': 'yoozD/1.0',
          'Range': unknown ? `bytes=${rangeStart}-` : `bytes=${rangeStart}-${seg.end}`,
          'Accept-Encoding': 'identity',
        },
        signal: ctrl.signal as any,
      }, (res) => {
        if (res.statusCode && (res.statusCode === 403 || res.statusCode === 404 || res.statusCode >= 500)) {
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        // accept 200 or 206
        if (unknown) {
          const cl = res.headers['content-length'];
          if (cl) item.totalSize = parseInt(cl as string, 10);
        }
        const fd = fs.openSync(item.savePath, 'r+');
        let position = rangeStart;
        res.on('data', (chunk: Buffer) => {
          if (item.status !== 'downloading') return;
          fs.writeSync(fd, chunk, 0, chunk.length, position);
          position += chunk.length;
          seg.downloaded += chunk.length;
          item.downloadedSize = item.segments.reduce((a, s) => a + s.downloaded, 0);
          this.recordSpeed(item, chunk.length);
          this.updateEta(item);
          this.emit(item);
        });
        res.on('end', () => {
          try { fs.closeSync(fd); } catch {}
          seg.done = true;
          if (unknown && item.totalSize <= 0) {
            const cl = res.headers['content-length'];
            // fallback: set total to downloaded if no length
          }
          if (item.status === 'paused' || item.status === 'cancelled') { resolve(); return; }
          resolve();
        });
        res.on('error', (e) => {
          try { fs.closeSync(fd); } catch {}
          reject(e);
        });
      });
      req.on('error', (e: any) => {
        if (e?.name === 'AbortError') resolve();
        else reject(e);
      });
      req.end();
    });
  }

  private recordSpeed(item: DownloadItem, bytes: number) {
    const samples = this.speedSamples.get(item.id) || [];
    const now = Date.now();
    samples.push({ t: now, bytes });
    // prune old
    while (samples.length > 0 && now - samples[0].t > SPEED_WINDOW_MS) samples.shift();
    this.speedSamples.set(item.id, samples);
    const totalBytes = samples.reduce((a, s) => a + s.bytes, 0);
    const span = samples.length > 1 ? (samples[samples.length - 1].t - samples[0].t) / 1000 : 1;
    item.speed = span > 0 ? totalBytes / span : 0;
  }

  private updateEta(item: DownloadItem) {
    if (item.speed > 0 && item.totalSize > 0) {
      const remaining = item.totalSize - item.downloadedSize;
      item.eta = remaining / item.speed;
    } else {
      item.eta = 0;
    }
  }

  categorize(filename: string): string {
    const ext = path.extname(filename).toLowerCase();
    const video = ['.mp4','.mkv','.avi','.mov','.webm','.flv'];
    const music = ['.mp3','.wav','.flac','.aac','.ogg','.m4a'];
    const image = ['.jpg','.jpeg','.png','.gif','.webp','.svg','.bmp'];
    const doc = ['.pdf','.doc','.docx','.txt','.rtf','.odt','.xls','.xlsx','.ppt','.pptx'];
    const archive = ['.zip','.rar','.7z','.tar','.gz','.bz2'];
    const program = ['.exe','.msi','.dmg','.app','.deb','.rpm','.apk'];
    const iso = ['.iso','.img'];
    if (video.includes(ext)) return 'Videos';
    if (music.includes(ext)) return 'Music';
    if (image.includes(ext)) return 'Images';
    if (doc.includes(ext)) return 'Documents';
    if (archive.includes(ext)) return 'Archives';
    if (program.includes(ext)) return 'Programs';
    if (iso.includes(ext)) return 'ISOs';
    return 'Other';
  }
}
