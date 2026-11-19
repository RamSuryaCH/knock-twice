// Bundle the server into one self-contained ESM file (dist/index.js) so the
// production image needs no node_modules at all.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  legalComments: 'linked',
  // ws loads these optional native accelerators inside try/catch.
  external: ['bufferutil', 'utf-8-validate'],
  define: { __KT_VERSION__: JSON.stringify(pkg.version) },
  // CommonJS dependencies (ws) call require(); give the ESM bundle one.
  banner: {
    js: "import { createRequire as __ktCreateRequire } from 'node:module'; const require = __ktCreateRequire(import.meta.url);",
  },
  logLevel: 'info',
});

// Mark dist as ESM so the bundle runs wherever it is copied (the Docker image
// copies dist/ alone, without apps/server/package.json).
mkdirSync('dist', { recursive: true });
writeFileSync('dist/package.json', `${JSON.stringify({ type: 'module' }, null, 2)}\n`);
