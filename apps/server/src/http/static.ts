import { existsSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';

/**
 * Serves the built web app (apps/web/dist) with an SPA fallback.
 *
 * - Path traversal safe: the decoded path is resolved and must stay inside
 *   the root after symlinks are resolved; dotfiles are never served.
 * - Hashed build assets (/assets/*) are cached for a year as immutable;
 *   index.html, the service worker and the manifest are always revalidated.
 * - Unknown paths without a file extension get index.html (client routing);
 *   unknown paths with an extension get a 404.
 * - When the public origin is known, index.html's link-preview image URLs
 *   (og:image, twitter:image) are made absolute, because most crawlers
 *   ignore relative ones.
 */

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const NO_CACHE_FILES = new Set(['index.html', 'sw.js', 'service-worker.js', 'registerSW.js', 'manifest.webmanifest']);

export interface StaticSite {
  readonly root: string | null;
  readonly available: boolean;
  /** Resolve a GET/HEAD request path to a response, or null to pass. */
  serve(pathname: string, method: string): Promise<Response | null>;
}

export function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.split(sep).includes('..'));
}

function cacheControl(relPath: string): string {
  const name = relPath.split('/').pop() ?? '';
  if (NO_CACHE_FILES.has(name) || name.startsWith('workbox-')) return 'no-cache';
  if (relPath.startsWith('assets/')) return 'public, max-age=31536000, immutable';
  return 'public, max-age=3600';
}

export interface StaticSiteOptions {
  /** Public origin such as https://knock.example (no trailing slash). */
  publicUrl?: string | undefined;
}

const PREVIEW_IMAGE_META = /(<meta\s+(?:property="og:image"|name="twitter:image")\s+content=")\/(?!\/)/g;

/** Rewrite root-relative og:image and twitter:image URLs to absolute ones. */
export function absolutizePreviewImages(html: string, publicUrl: string): string {
  const origin = publicUrl.replace(/\/+$/, '');
  return html.replace(PREVIEW_IMAGE_META, (_match, head: string) => `${head}${origin}/`);
}

export function createStaticSite(rootDir: string | null, options: StaticSiteOptions = {}): StaticSite {
  const root = rootDir === null ? null : resolve(rootDir);
  const publicUrl = options.publicUrl;
  const available = root !== null && existsSync(resolve(root, 'index.html'));
  let realRoot: string | null = null;

  async function fileResponse(abs: string, rel: string, method: string): Promise<Response | null> {
    if (root === null) return null;
    try {
      realRoot ??= await realpath(root);
      const real = await realpath(abs);
      if (!isInside(realRoot, real)) return null;
      const info = await stat(real);
      if (!info.isFile()) return null;
      const type = CONTENT_TYPES[extname(real).toLowerCase()] ?? 'application/octet-stream';
      let bytes: Buffer = await readFile(real);
      if (publicUrl !== undefined && rel === 'index.html') {
        bytes = Buffer.from(absolutizePreviewImages(bytes.toString('utf8'), publicUrl), 'utf8');
      }
      return new Response(method === 'HEAD' ? null : bytes, {
        status: 200,
        headers: {
          'Content-Type': type,
          'Content-Length': String(bytes.length),
          'Cache-Control': cacheControl(rel),
          'Last-Modified': info.mtime.toUTCString(),
        },
      });
    } catch {
      return null;
    }
  }

  return {
    root,
    available,
    async serve(pathname, method) {
      if (!available || root === null) return null;
      if (method !== 'GET' && method !== 'HEAD') return null;

      let decoded: string;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        return new Response('Bad Request', { status: 400 });
      }
      if (decoded.includes('\0') || decoded.includes('\\')) return new Response('Bad Request', { status: 400 });

      const rel = decoded.replace(/^\/+/, '');
      const segments = rel.split('/');
      if (segments.some((s) => s === '..' || (s.startsWith('.') && s !== '.well-known'))) {
        return new Response('Not Found', { status: 404 });
      }

      if (rel !== '') {
        const abs = resolve(root, rel);
        if (!isInside(root, abs)) return new Response('Not Found', { status: 404 });
        const hit = await fileResponse(abs, rel, method);
        if (hit !== null) return hit;
        if (extname(rel) !== '') return new Response('Not Found', { status: 404 });
      }
      // SPA fallback: client-side routes render index.html.
      return fileResponse(resolve(root, 'index.html'), 'index.html', method);
    },
  };
}
