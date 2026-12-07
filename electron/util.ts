import * as path from 'node:path';
import { sanitizeFilename, isPathInside } from './filename';

export {
  sanitizeFilename,
  uniqueFilename,
  truncateFilename,
  splitExtension,
  hasExtension,
  isPathInside,
  resolveFilename,
  parseContentDisposition,
  extensionForMime,
  filenameFromUrl,
  MIME_EXTENSIONS,
  MAX_FILENAME_LENGTH,
} from './filename';

/** Join a directory and an untrusted filename, refusing to escape the directory. */
export function safeJoin(base: string, filename: string): string {
  const safe = sanitizeFilename(filename);
  const resolved = path.resolve(base, safe);
  const baseResolved = path.resolve(base);
  if (!isPathInside(resolved, baseResolved) || resolved === baseResolved) {
    return path.join(baseResolved, 'download');
  }
  return resolved;
}
