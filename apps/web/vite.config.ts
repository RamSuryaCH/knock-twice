import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Emits dist/sw.js: a small hand-written service worker that precaches the
 * exact files of this build (hashed assets, fonts, icons, index.html), so the
 * tutorial, face-to-face mode and the Morse engine all work offline.
 */
function serviceWorker(): Plugin {
  const publicDir = new URL('./public', import.meta.url).pathname;
  const template = readFileSync(new URL('./src/sw/sw-template.js', import.meta.url), 'utf8');

  function publicFiles(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.')) continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) out.push(...publicFiles(full));
      else if (!name.endsWith('.txt')) out.push(`/${relative(publicDir, full).split('\\').join('/')}`);
    }
    return out;
  }

  return {
    name: 'knock-twice-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = new Set<string>(['/', '/index.html']);
      for (const name of Object.keys(bundle)) {
        if (name.endsWith('.map') || name === 'index.html') continue;
        files.add(`/${name}`);
      }
      for (const file of publicFiles(publicDir)) files.add(file);
      const list = [...files].sort();
      const version = createHash('sha256').update(list.join('\n')).update(JSON.stringify(Object.keys(bundle))).digest('hex').slice(0, 12);
      const source = template
        .replace('__KT_PRECACHE__', JSON.stringify(list))
        .replace('__KT_VERSION__', JSON.stringify(version));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  plugins: [serviceWorker()],
  build: {
    target: 'es2022',
    sourcemap: true,
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8787',
      '/ws': { target: 'ws://localhost:8787', ws: true },
    },
  },
});
