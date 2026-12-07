import * as http from 'node:http';
import * as https from 'node:https';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { URL } from 'node:url';
import { DownloadItem, DownloadSegment } from './types';

export interface EngineEvents {
  onProgress: (item: DownloadItem) => void;
  onComplete: (item: DownloadItem) => void;
  onError: (item: DownloadItem, err: Error) => void;
}

export const MAX_CONNECTIONS = 64;
export const ADAPTIVE_STEPS = [1, 4, 8, 16, 32, 64];
const SPEED_WINDOW_MS = 3000;
const PROGRESS_THROTTLE_MS = 150;
const MIN_CHUNK_BYTES = 1024 * 1024;
const SEGMENT_MAX_RETRIES = 3;

export class RangeUnsupportedError extends Error {
  constructor() {
    super('server does not support range requests');
    this.name = 'RangeUnsupportedError';
  }
}

class ThrottleError extends Error {
  constructor(public status: number) {
    super(`HTTP ${status}`);
    this.name = 'ThrottleError';
  }
}

export interface ProbeResult {
  url: string;
  totalSize: number;
  contentDisposition?: string;
  contentType?: string;
  acceptRanges: boolean;
}

function requestHeaders(
  rawUrl: string,
  method: 'HEAD' | 'GET',
  headers: Record<string, string>,
  timeoutMs: number,
  redirectsLeft = 5,
): Promise<{ status: number; headers: http.IncomingHttpHeaders; finalUrl: string }> {
  return new Promise((resolve, reject) => {
    let u: URL;
    try { u = new URL(rawUrl); } catch { reject(new Error('invalid url')); return; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') { reject(new Error('unsupported protocol')); return; }
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, { method, headers: { 'User-Agent': 'yoozD/1.0', 'Accept-Encoding': 'identity', ...headers } }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume();
        const next = new URL(res.headers.location, u).toString();
        requestHeaders(next, method, headers, timeoutMs, redirectsLeft - 1).then(resolve).catch(reject);
        return;
      }
      res.resume();
      resolve({ status, headers: res.headers, finalUrl: u.toString() });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

/**
 * Probe a URL: size, Content-Disposition, Content-Type and real Range support.
 * Falls back to a one-byte ranged GET when HEAD is unhelpful.
 */
export async function probeUrl(rawUrl: string, timeoutMs = 15000): Promise<ProbeResult> {
  let res: { status: number; headers: http.IncomingHttpHeaders; finalUrl: string };
  try {
    res = await requestHeaders(rawUrl, 'HEAD', {}, timeoutMs);
  } catch {
    res = await requestHeaders(rawUrl, 'GET', { Range: 'bytes=0-0' }, timeoutMs);
  }

  let totalSize = parseInt(String(res.headers['content-length'] || '0'), 10) || 0;
  let acceptRanges = String(res.headers['accept-ranges'] || '').toLowerCase().includes('bytes');

  if (!acceptRanges && res.status !== 206) {
    try {
      const probe = await requestHeaders(res.finalUrl, 'GET', { Range: 'bytes=0-0' }, Math.min(timeoutMs, 10000));
      if (probe.status === 206) {
        acceptRanges = true;
        const cr = String(probe.headers['content-range'] || '');
        const m = /\/(\d+)$/.exec(cr);
        if (m) totalSize = parseInt(m[1], 10) || totalSize;
      }
    } catch {
      // keep what we have
    }
  }

  return {
    url: res.finalUrl,
    totalSize,
    contentDisposition: String(res.headers['content-disposition'] || '') || undefined,
    contentType: String(res.headers['content-type'] || '').split(';')[0].trim() || undefined,
    acceptRanges,
  };
}

/** Next connection count when throughput is improving. */
export function adaptiveIncrease(current: number, ceiling: number): number {
  const next = ADAPTIVE_STEPS.find((s) => s > current) ?? MAX_CONNECTIONS;
  return Math.max(1, Math.min(next, ceiling, MAX_CONNECTIONS));
}

/** Previous step down when the server throttles or throughput degrades. */
export function adaptiveDecrease(current: number): number {
  const lower = [...ADAPTIVE_STEPS].reverse().find((s) => s < current);
  return Math.max(1, lower ?? 1);
}

interface PoolState {
  limit: number;
  ceiling: number;
  inflight: number;
  queue: DownloadSegment[];
  errors: number;
  throttles: number;
  failed: Error | null;
}

export class DownloadEngine {
  private items = new Map<string, DownloadItem>();
  private controllers = new Map<string, AbortController[]>();
  private speedSamples = new Map<string, { t: number; bytes: number }[]>();
  private lastEmit = new Map<string, number>();
  private events: EngineEvents;
  private activeCount = 0;
  private maxConcurrent: number;
  private maxConnections = 8;

  constructor(events: EngineEvents, maxConcurrent = 3, maxConnections = 8) {
    this.events = events;
    this.maxConcurrent = maxConcurrent;
    this.maxConnections = Math.max(1, Math.min(maxConnections, MAX_CONNECTIONS));
  }

  setMaxConcurrent(n: number) { this.maxConcurrent = Math.max(1, Math.min(n || 1, 10)); }
  setMaxConnections(n: number) { this.maxConnections = Math.max(1, Math.min(n || 1, MAX_CONNECTIONS)); }

  get(id: string) { return this.items.get(id); }
  getAll() { return [...this.items.values()]; }
  load(items: DownloadItem[]) {
    for (const it of items) {
      // reset transient in-progress to paused so user can resume
      if (it.status === 'downloading' || it.status === 'queued') it.status = 'paused';
      if (!it.segments) it.segments = [];
      this.items.set(it.id, it);
    }
  }

  async enqueue(item: DownloadItem): Promise<void> {
    this.items.set(item.id, item);
    this.speedSamples.set(item.id, []);
    this.schedule();
  }

  private schedule() {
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
    item.error = undefined;
    this.activeCount++;
    this.emit(item, true);

    try {
      await this.ensureFile(item);
      if (item.totalSize <= 0 || item.supportsRange === undefined) {
        try {
          const probe = await probeUrl(item.url);
          if (probe.totalSize > 0) item.totalSize = probe.totalSize;
          if (probe.contentType && !item.mimeType) item.mimeType = probe.contentType;
          item.supportsRange = probe.acceptRanges;
        } catch {
          item.supportsRange = item.supportsRange ?? false;
        }
        await this.ensureFile(item);
      }

      const initial = this.decideConnections(item);
      item.connections = initial;
      if (item.segments.length === 0 || item.segments.every((s) => s.done)) {
        item.segments = this.buildSegments(item, initial);
      }
      if (item.totalSize <= 0) {
        item.segments = [{ index: 0, start: 0, end: -1, downloaded: 0 }];
        item.connections = 1;
      } else if (item.supportsRange === false) {
        item.segments = [{ index: 0, start: 0, end: item.totalSize - 1, downloaded: 0 }];
        item.connections = 1;
      }

      this.controllers.set(id, []);
      let finished = false;
      let fallbackTried = item.supportsRange === false;
      while (!finished) {
        try {
          await this.runSegments(item);
          finished = true;
        } catch (e) {
          if (e instanceof RangeUnsupportedError && !fallbackTried) {
            fallbackTried = true;
            item.supportsRange = false;
            item.connections = 1;
            item.segments = [{ index: 0, start: 0, end: item.totalSize > 0 ? item.totalSize - 1 : -1, downloaded: 0 }];
            item.downloadedSize = 0;
            await this.ensureFile(item);
            continue;
          }
          throw e;
        }
      }

      const finalStatus: string = item.status;
      if (finalStatus === 'paused' || finalStatus === 'cancelled') return;

      const totalDownloaded = item.segments.reduce((a, s) => a + s.downloaded, 0);
      item.downloadedSize = totalDownloaded;
      if (item.totalSize <= 0) item.totalSize = totalDownloaded;

      if (item.downloadedSize < item.totalSize) {
        throw new Error(`incomplete download (${item.downloadedSize}/${item.totalSize} bytes)`);
      }
      this.verifySize(item);
      item.status = 'completed';
      item.speed = 0;
      item.eta = 0;
      this.emit(item, true);
      this.events.onComplete(item);
    } catch (e: any) {
      const it = this.items.get(id);
      if (it && it.status !== 'paused' && it.status !== 'cancelled') {
        it.status = 'failed';
        it.error = e?.message || String(e);
        it.speed = 0;
        this.emit(it, true);
        this.events.onError(it, e instanceof Error ? e : new Error(String(e)));
      }
    } finally {
      this.activeCount = Math.max(0, this.activeCount - 1);
      this.schedule();
    }
  }

  private verifySize(item: DownloadItem) {
    try {
      const actual = fs.statSync(item.savePath).size;
      if (item.totalSize > 0 && actual < item.totalSize) {
        throw new Error(`file size mismatch (${actual}/${item.totalSize})`);
      }
    } catch (e: any) {
      if (e?.code === 'ENOENT') throw new Error('downloaded file is missing');
      if (e instanceof Error && e.message.includes('mismatch')) throw e;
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
    this.emit(item, true);
  }

  cancel(id: string) {
    const item = this.items.get(id);
    if (!item) return;
    item.status = 'cancelled';
    const ctrls = this.controllers.get(id) || [];
    for (const c of ctrls) c.abort();
    this.controllers.set(id, []);
    try { if (fs.existsSync(item.savePath)) fs.unlinkSync(item.savePath); } catch {}
    this.emit(item, true);
  }

  retry(id: string) {
    const item = this.items.get(id);
    if (!item) return;
    item.status = 'queued';
    item.error = undefined;
    item.downloadedSize = 0;
    item.segments = [];
    item.supportsRange = undefined;
    this.emit(item, true);
    this.schedule();
  }

  resume(id: string) {
    const item = this.items.get(id);
    if (!item) return;
    if (item.status !== 'paused') return;
    item.status = 'queued';
    this.emit(item, true);
    this.schedule();
  }

  public schedulePublic() { this.schedule(); }

  remove(id: string) {
    this.cancel(id);
    this.items.delete(id);
    this.speedSamples.delete(id);
    this.lastEmit.delete(id);
  }

  /** Initial connection count: conservative, ramps up adaptively later. */
  public decideConnections(item: Pick<DownloadItem, 'totalSize' | 'supportsRange'>): number {
    if (item.supportsRange === false) return 1;
    const size = item.totalSize;
    const cap = this.connectionsCap();
    if (size <= 0) return 1;
    if (size < 2 * 1024 * 1024) return 1;
    if (size < 8 * 1024 * 1024) return Math.min(4, cap);
    if (size < 64 * 1024 * 1024) return Math.min(8, cap);
    if (size < 512 * 1024 * 1024) return Math.min(16, cap);
    return Math.min(32, cap);
  }

  private connectionsCap() {
    return Math.max(1, Math.min(this.maxConnections, MAX_CONNECTIONS));
  }

  private buildSegments(item: DownloadItem, conns: number): DownloadSegment[] {
    const size = item.totalSize;
    if (size <= 0) return [{ index: 0, start: 0, end: -1, downloaded: 0 }];
    const maxSegs = Math.max(1, Math.min(conns, this.connectionsCap(), MAX_CONNECTIONS));
    const byChunk = Math.ceil(size / MIN_CHUNK_BYTES);
    const count = Math.max(1, Math.min(byChunk, maxSegs));
    if (count === 1) return [{ index: 0, start: 0, end: size - 1, downloaded: 0 }];
    const segSize = Math.ceil(size / count);
    const segs: DownloadSegment[] = [];
    for (let i = 0; i < count; i++) {
      const start = i * segSize;
      if (start >= size) break;
      segs.push({ index: i, start, end: Math.min(start + segSize - 1, size - 1), downloaded: 0 });
    }
    return segs;
  }

  private async ensureFile(item: DownloadItem) {
    const dir = path.dirname(item.savePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(item.savePath)) {
      const fd = fs.openSync(item.savePath, 'w');
      if (item.totalSize > 0) {
        try { fs.ftruncateSync(fd, item.totalSize); } catch {}
      }
      fs.closeSync(fd);
    } else if (item.totalSize > 0) {
      try {
        const fd = fs.openSync(item.savePath, 'r+');
        const size = fs.fstatSync(fd).size;
        if (size < item.totalSize) fs.ftruncateSync(fd, item.totalSize);
        fs.closeSync(fd);
      } catch {}
    }
  }

  private emit(item: DownloadItem, force = false) {
    const now = Date.now();
    const last = this.lastEmit.get(item.id) || 0;
    if (!force && now - last < PROGRESS_THROTTLE_MS) return;
    this.lastEmit.set(item.id, now);
    item.updatedAt = now;
    this.events.onProgress({ ...item, segments: item.segments.map((s) => ({ ...s })) });
  }

  private totalDownloaded(item: DownloadItem) {
    return item.segments.reduce((a, s) => a + s.downloaded, 0);
  }

  private pendingSegments(item: DownloadItem): DownloadSegment[] {
    return item.segments.filter((s) => !s.done);
  }

  /**
   * Run segments with an adaptive concurrency window.
   * Starts small, grows toward the 64-connection ceiling when throughput
   * improves, and backs off with a hard ceiling when the server throttles or
   * throughput degrades. Reliability and stability come before raw speed.
   */
  private runSegments(item: DownloadItem): Promise<void> {
    return new Promise((resolve, reject) => {
      const queue = this.pendingSegments(item);
      if (queue.length === 0) { resolve(); return; }

      const cap = Math.min(this.connectionsCap(), MAX_CONNECTIONS, Math.max(1, queue.length));
      const pool: PoolState = {
        limit: Math.max(1, Math.min(item.connections || 1, cap)),
        ceiling: cap,
        inflight: 0,
        queue,
        errors: 0,
        throttles: 0,
        failed: null,
      };
      item.connections = pool.limit;

      let lastBytes = this.totalDownloaded(item);
      let lastAt = Date.now();
      let lastSpeed = 0;
      let increaseAt = 0;
      let speedBeforeIncrease = 0;
      let settled = false;

      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        pool.failed = err;
        cleanup();
        reject(err);
      };
      const finish = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const cleanup = () => {
        clearInterval(monitor);
        for (const c of this.controllers.get(item.id) || []) c.abort();
      };

      const pump = () => {
        if (settled) return;
        if (item.status !== 'downloading') { finish(); return; }
        while (pool.inflight < pool.limit && pool.queue.length > 0 && !pool.failed) {
          const seg = pool.queue.shift()!;
          pool.inflight++;
          this.downloadSegmentWithRetry(item, seg, pool)
            .then(() => {
              pool.inflight--;
              if (settled) return;
              if (pool.queue.length === 0 && pool.inflight === 0) finish();
              else pump();
            })
            .catch((e) => fail(e instanceof Error ? e : new Error(String(e))));
        }
        if (pool.inflight === 0 && pool.queue.length === 0) finish();
      };

      const monitor = setInterval(() => {
        if (settled || item.status !== 'downloading') return;
        const now = Date.now();
        const elapsed = (now - lastAt) / 1000;
        if (elapsed < 0.9) return;
        const bytes = this.totalDownloaded(item);
        const speed = Math.max(0, (bytes - lastBytes) / elapsed);

        if (pool.throttles > 0 || pool.errors >= 2) {
          const next = adaptiveDecrease(pool.limit);
          if (next < pool.limit) {
            pool.limit = next;
            pool.ceiling = next;
          }
          pool.throttles = 0;
          pool.errors = 0;
          increaseAt = 0;
        } else if (increaseAt > 0 && now - increaseAt >= 1500) {
          if (speedBeforeIncrease > 0 && speed < speedBeforeIncrease * 0.9) {
            pool.limit = adaptiveDecrease(pool.limit);
            pool.ceiling = pool.limit;
          }
          increaseAt = 0;
        } else if (
          speed > lastSpeed * 1.08 &&
          pool.queue.length > 0 &&
          pool.limit < pool.ceiling
        ) {
          speedBeforeIncrease = speed;
          pool.limit = adaptiveIncrease(pool.limit, pool.ceiling);
          increaseAt = now;
          pump();
        }

        item.connections = pool.limit;
        item.speed = speed;
        this.updateEta(item, speed);
        this.recordSpeed(item, speed);
        this.emit(item, true);

        lastSpeed = speed;
        lastBytes = bytes;
        lastAt = now;
      }, 1000);

      pump();
    });
  }

  private async downloadSegmentWithRetry(item: DownloadItem, seg: DownloadSegment, pool: PoolState): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        await this.downloadSegment(item, seg);
        return;
      } catch (e: any) {
        if (e instanceof RangeUnsupportedError) throw e;
        if (e instanceof ThrottleError) pool.throttles++;
        pool.errors++;
        if (item.status !== 'downloading') return;
        if (attempt >= SEGMENT_MAX_RETRIES) throw e;
        await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt)));
      }
    }
  }

  private downloadSegment(item: DownloadItem, seg: DownloadSegment): Promise<void> {
    return new Promise((resolve, reject) => {
      if (item.status !== 'downloading') { resolve(); return; }
      const unknown = seg.end < 0;
      const segSize = unknown ? Infinity : seg.end - seg.start + 1;
      const remaining = unknown ? Infinity : segSize - seg.downloaded;
      if (!unknown && remaining <= 0) { seg.done = true; resolve(); return; }

      const rangeStart = seg.start + seg.downloaded;
      const ctrl = new AbortController();
      const list = this.controllers.get(item.id) || [];
      list.push(ctrl);
      this.controllers.set(item.id, list);

      const u = new URL(item.url);
      const mod = u.protocol === 'https:' ? https : http;
      let fd: number | null = null;

      const req = mod.request(item.url, {
        method: 'GET',
        headers: {
          'User-Agent': 'yoozD/1.0',
          ...(unknown && rangeStart === 0 ? {} : { Range: unknown ? `bytes=${rangeStart}-` : `bytes=${rangeStart}-${seg.end}` }),
          'Accept-Encoding': 'identity',
        },
        signal: ctrl.signal as any,
      }, (res) => {
        const status = res.statusCode || 0;

        if (status === 429 || status === 503) {
          res.resume();
          reject(new ThrottleError(status));
          return;
        }
        if (status === 416) {
          res.resume();
          if (!unknown && rangeStart > seg.start) {
            // Server says our resume offset is out of range; restart segment.
            seg.downloaded = 0;
            reject(new Error('range not satisfiable, retrying segment'));
            return;
          }
          seg.done = true;
          resolve();
          return;
        }
        if (status === 403 || status === 404 || status >= 500) {
          res.resume();
          reject(new Error(`HTTP ${status}`));
          return;
        }

        if (status === 200 && !unknown && (seg.start > 0 || item.segments.length > 1)) {
          res.resume();
          reject(new RangeUnsupportedError());
          return;
        }

        let position = rangeStart;
        if (status === 206) {
          const cr = String(res.headers['content-range'] || '');
          const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(cr.trim());
          if (m) {
            position = parseInt(m[1], 10);
            const total = m[3] === '*' ? 0 : parseInt(m[3], 10);
            if (total > 0 && item.totalSize !== total) {
              item.totalSize = total;
              try {
                const probeFd = fs.openSync(item.savePath, 'r+');
                const size = fs.fstatSync(probeFd).size;
                if (size < total) fs.ftruncateSync(probeFd, total);
                fs.closeSync(probeFd);
              } catch {}
            }
          }
        }

        if (unknown) {
          const cl = parseInt(String(res.headers['content-length'] || '0'), 10);
          if (cl > 0 && item.totalSize <= 0) item.totalSize = cl;
        }

        try {
          fd = fs.openSync(item.savePath, fs.existsSync(item.savePath) ? 'r+' : 'w');
        } catch (e) {
          res.resume();
          reject(e instanceof Error ? e : new Error('cannot open file'));
          return;
        }

        res.on('data', (chunk: Buffer) => {
          if (item.status !== 'downloading') return;
          try {
            if (fd !== null) fs.writeSync(fd, chunk, 0, chunk.length, position);
          } catch (e) {
            reject(e instanceof Error ? e : new Error('write failed'));
            return;
          }
          position += chunk.length;
          seg.downloaded += chunk.length;
          item.downloadedSize = this.totalDownloaded(item);
          this.recordSpeed(item, chunk.length);
          this.updateEta(item);
          this.emit(item);
        });

        res.on('end', () => {
          if (fd !== null) { try { fs.closeSync(fd); } catch {} fd = null; }
          if (!unknown && seg.downloaded >= segSize) seg.done = true;
          if (unknown && seg.downloaded > 0) seg.done = true;
          if (item.status === 'paused' || item.status === 'cancelled') { resolve(); return; }
          if (!seg.done) { reject(new Error('connection closed early')); return; }
          resolve();
        });

        res.on('error', (e) => {
          if (fd !== null) { try { fs.closeSync(fd); } catch {} fd = null; }
          reject(e);
        });
      });

      req.setTimeout(30000, () => req.destroy(new Error('connection stalled')));
      req.on('error', (e: any) => {
        if (e?.name === 'AbortError' || e?.code === 'ERR_CANCELED') resolve();
        else reject(e);
      });
      req.end();
    });
  }

  private recordSpeed(item: DownloadItem, bytes: number) {
    const samples = this.speedSamples.get(item.id) || [];
    const now = Date.now();
    samples.push({ t: now, bytes });
    while (samples.length > 0 && now - samples[0].t > SPEED_WINDOW_MS) samples.shift();
    this.speedSamples.set(item.id, samples);
    const totalBytes = samples.reduce((a, s) => a + s.bytes, 0);
    const span = samples.length > 1 ? (samples[samples.length - 1].t - samples[0].t) / 1000 : 1;
    if (span > 0) item.speed = totalBytes / span;
  }

  private updateEta(item: DownloadItem, speed?: number) {
    const s = speed ?? item.speed;
    if (s > 0 && item.totalSize > 0) {
      const remaining = Math.max(0, item.totalSize - item.downloadedSize);
      item.eta = remaining / s;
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
