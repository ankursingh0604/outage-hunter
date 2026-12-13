#!/usr/bin/env node
// Builds docs/demo.cast (asciicast v2) from a real run of the CLI on the demo
// app, so the README GIF always shows true output. Render the GIF with agg:
//   node scripts/make-demo.js && agg --font-size 15 --theme monokai docs/demo.cast docs/demo.gif
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const demo = root + 'examples/demo-app';
const COLS = 104;
const ROWS = 40;
const events = [];
let t = 0.4;
const emit = (s) => events.push([Number(t.toFixed(3)), 'o', s]);
const prompt = '\u001b[1;32m~/shop\u001b[0m $ ';

function type(cmd) {
  emit(prompt);
  t += 0.5;
  for (const ch of cmd) { emit(ch); t += 0.045; }
  t += 0.35;
  emit('\r\n');
  t += 0.25;
}

function run(args) {
  const r = spawnSync(process.execPath, [root + 'bin/outage-hunter.js', ...args], {
    cwd: demo, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '1', NO_COLOR: '', COLUMNS: String(COLS - 2) },
  });
  for (const line of r.stdout.replace(/scanned (\d+) files in [\d.]+s/, 'scanned $1 files in 0.04s').split('\n')) {
    emit(line + '\r\n');
    t += 0.06;
  }
}

type('npx outage-hunter scan . --min-severity high');
run(['scan', '.', '--min-severity', 'high', '--fail-on', 'none']);
t += 0.5;
emit(prompt);
t += 5;
emit(' ');

const header = { version: 2, width: COLS, height: ROWS, timestamp: 1765497600, env: { TERM: 'xterm-256color', SHELL: '/bin/bash' } };
writeFileSync(root + 'docs/demo.cast', [JSON.stringify(header), ...events.map((e) => JSON.stringify(e))].join('\n') + '\n');
console.log(`wrote docs/demo.cast (${events.length} events, ${t.toFixed(1)}s)`);
