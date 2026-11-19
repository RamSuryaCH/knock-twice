#!/usr/bin/env node
// PreToolUse guard used by .kiro/hooks/guard-secret-files.json.
// Reads the hook event JSON from STDIN and blocks (exit 2) any agent write to
// a real environment file or a private key. .env.example stays writable.

import { readFileSync } from 'node:fs';

const BLOCKED = [/(^|\/)\.env(\.(?!example$)[^/]+)?$/, /\.(pem|key|p12|pfx)$/i, /(^|\/)id_(rsa|ed25519)$/];

function collectPaths(value, out) {
  if (typeof value === 'string') return;
  if (Array.isArray(value)) {
    for (const v of value) collectPaths(v, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'string' && /path|file|target/i.test(k)) out.push(v);
      else collectPaths(v, out);
    }
  }
}

let event = {};
try {
  event = JSON.parse(readFileSync(0, 'utf8') || '{}');
} catch {
  process.exit(0);
}

const paths = [];
collectPaths(event.tool_input ?? {}, paths);
const hit = paths.find((p) => BLOCKED.some((re) => re.test(p)));
if (hit) {
  process.stderr.write(
    `Blocked: ${hit} may hold secrets. Document variables in .env.example and set real values on the host instead.\n`,
  );
  process.exit(2);
}
process.exit(0);
