import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

export interface Asset {
  type: string;
  cache: string;
  plain: Buffer;
  br?: Buffer;
  gzip?: Buffer;
}

/**
 * Loads the built web app into memory, which takes well under a megabyte. Requests only look up
 * this map, so no path from a request ever reaches the file system.
 */
export function loadAssets(folder: string): Map<string, Asset> {
  const assets = new Map<string, Asset>();
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    const path = `/${relative(folder, file)}`;
    const plain = readFileSync(file);
    const extension = extname(file);
    assets.set(path === '/index.html' ? '/' : path, {
      type: types[extension] ?? 'application/octet-stream',
      cache: path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      plain,
      ...(extension === '.png' ? {} : { br: brotliCompressSync(plain), gzip: gzipSync(plain) }),
    });
  }
  return assets;
}
