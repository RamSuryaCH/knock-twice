import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { absolutizePreviewImages, createStaticSite, isInside } from '../../src/http/static.js';

let dir: string;
let outside: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'kt-web-'));
  outside = mkdtempSync(join(tmpdir(), 'kt-secret-'));
  writeFileSync(join(outside, 'secret.txt'), 'top secret');
  mkdirSync(join(dir, 'assets'));
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><title>Knock Twice</title><meta property="og:image" content="/og-image.png" />' +
      '<meta name="twitter:image" content="/og-image.png" />',
  );
  writeFileSync(join(dir, 'assets', 'app-3f9a.js'), 'console.log(1)');
  writeFileSync(join(dir, 'manifest.webmanifest'), '{}');
  writeFileSync(join(dir, 'favicon.svg'), '<svg/>');
  writeFileSync(join(dir, '.env'), 'SECRET=1');
  symlinkSync(join(outside, 'secret.txt'), join(dir, 'leak.txt'));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

describe('static site', () => {
  it('serves index.html at the root with no-cache', async () => {
    const site = createStaticSite(dir);
    const res = await site.serve('/', 'GET');
    expect(res?.status).toBe(200);
    expect(res?.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res?.headers.get('cache-control')).toBe('no-cache');
    expect(await res?.text()).toContain('Knock Twice');
  });

  it('caches hashed assets as immutable with the right content type', async () => {
    const res = await createStaticSite(dir).serve('/assets/app-3f9a.js', 'GET');
    expect(res?.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(res?.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    const manifest = await createStaticSite(dir).serve('/manifest.webmanifest', 'GET');
    expect(manifest?.headers.get('cache-control')).toBe('no-cache');
  });

  it('falls back to index.html for client routes but 404s missing files', async () => {
    const site = createStaticSite(dir);
    expect(await (await site.serve('/room/K7WX2B', 'GET'))?.text()).toContain('Knock Twice');
    expect((await site.serve('/assets/missing.js', 'GET'))?.status).toBe(404);
  });

  it('blocks traversal, dotfiles, encoded tricks and symlinks out of the root', async () => {
    const site = createStaticSite(dir);
    for (const p of ['/../kt-secret/secret.txt', '/%2e%2e/%2e%2e/etc/passwd', '/.env', '/assets/..%2f..%2fetc', '/a%00b']) {
      const res = await site.serve(p, 'GET');
      expect([400, 404]).toContain(res?.status);
    }
    const leak = await site.serve('/leak.txt', 'GET');
    expect(leak?.status).toBe(404);
    expect((await createStaticSite(dir).serve('/%E0%A4%A', 'GET'))?.status).toBe(400);
  });

  it('answers HEAD without a body and ignores other methods', async () => {
    const site = createStaticSite(dir);
    const head = await site.serve('/favicon.svg', 'HEAD');
    expect(head?.status).toBe(200);
    expect(head?.headers.get('content-length')).toBe('6');
    expect(await head?.text()).toBe('');
    expect(await site.serve('/', 'POST')).toBeNull();
  });

  it('is unavailable without a build, and never throws', async () => {
    const missing = createStaticSite(join(dir, 'nope'));
    expect(missing.available).toBe(false);
    expect(await missing.serve('/', 'GET')).toBeNull();
    expect(createStaticSite(null).available).toBe(false);
  });

  it('makes link-preview image URLs absolute when the public URL is known', async () => {
    const plain = await (await createStaticSite(dir).serve('/', 'GET'))?.text();
    expect(plain).toContain('content="/og-image.png"');
    const site = createStaticSite(dir, { publicUrl: 'https://knock.example' });
    for (const path of ['/', '/room/K7WX2B']) {
      const res = await site.serve(path, 'GET');
      const body = (await res?.text()) ?? '';
      expect(body).toContain('<meta property="og:image" content="https://knock.example/og-image.png" />');
      expect(body).toContain('<meta name="twitter:image" content="https://knock.example/og-image.png" />');
      expect(res?.headers.get('content-length')).toBe(String(Buffer.byteLength(body)));
    }
    expect(absolutizePreviewImages('<meta property="og:image" content="//cdn.example/x.png" />', 'https://a.example')).toBe(
      '<meta property="og:image" content="//cdn.example/x.png" />',
    );
  });

  it('isInside rejects escapes', () => {
    expect(isInside('/a/b', '/a/b/c')).toBe(true);
    expect(isInside('/a/b', '/a/b')).toBe(true);
    expect(isInside('/a/b', '/a/bc')).toBe(false);
    expect(isInside('/a/b', '/a')).toBe(false);
  });
});
