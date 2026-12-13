#!/usr/bin/env node
// Zero-dependency lint: every JS file must parse, and no file may contain
// leftover debugging or merge markers. Runs on every CI job.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['node_modules', '.git', 'examples']);
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(m?js)$/.test(name)) files.push(p);
  }
})(root);

let problems = 0;
for (const f of files) {
  const rel = relative(root, f);
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(`${rel}: syntax error\n${r.stderr}`); problems++; }
  const text = readFileSync(f, 'utf8');
  text.split('\n').forEach((line, n) => {
    if (/^(<<<<<<<|>>>>>>>|=======)( |$)/.test(line)) { console.error(`${rel}:${n + 1}: merge marker`); problems++; }
    if (/\bdebugger;/.test(line)) { console.error(`${rel}:${n + 1}: debugger statement`); problems++; }
    if (/^src\/(?!vendor\/)/.test(rel.replace(/\\/g, '/')) && /console\.log\(/.test(line)) { console.error(`${rel}:${n + 1}: console.log in library code`); problems++; }
  });
}
console.log(`${files.length} files checked, ${problems} problem(s)`);
process.exit(problems ? 1 : 0);
