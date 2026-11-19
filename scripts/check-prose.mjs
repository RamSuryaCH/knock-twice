#!/usr/bin/env node
// Prose and config guard for the repository.
// Fails (exit 1) when a Markdown, JSON, YAML or TOML file contains an em dash
// or an emoji, or when a JSON file under .kiro does not parse.
// Used by the .kiro/hooks/prose-guard.json Stop hook and safe to run by hand:
//   node scripts/check-prose.mjs

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const TEXT_EXT = /\.(md|json|ya?ml|toml|kiro)$/i;
const EM_DASH = /\u2014/;
const EMOJI = /\p{Extended_Pictographic}/u;

function listFiles() {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    encoding: 'utf8',
  });
  return out.split('\0').filter((f) => f.length > 0);
}

const problems = [];
let checked = 0;

for (const file of listFiles()) {
  const isKiroJson = file.startsWith('.kiro/') && /\.(json|kiro)$/i.test(file);
  if (!TEXT_EXT.test(file) && !isKiroJson) continue;
  if (file === 'pnpm-lock.yaml') continue;
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  checked += 1;
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (EM_DASH.test(line)) problems.push(`${file}:${i + 1}: em dash`);
    if (EMOJI.test(line)) problems.push(`${file}:${i + 1}: emoji`);
  });
  if (isKiroJson) {
    try {
      JSON.parse(text);
    } catch (err) {
      problems.push(`${file}: invalid JSON (${err instanceof Error ? err.message : String(err)})`);
    }
  }
}

if (problems.length > 0) {
  process.stderr.write(`check-prose: ${problems.length} problem(s) in ${checked} files\n${problems.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(`check-prose: ${checked} files clean (no em dashes, no emoji, .kiro JSON parses)\n`);
