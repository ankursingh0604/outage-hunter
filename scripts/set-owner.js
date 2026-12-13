#!/usr/bin/env node
// Replaces the OWNER placeholder with the GitHub user or org that hosts the repo.
// Usage: node scripts/set-owner.js <github-owner>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const owner = process.argv[2];
if (!owner || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) {
  console.error('Usage: node scripts/set-owner.js <github-owner>');
  process.exit(2);
}
const root = fileURLToPath(new URL('..', import.meta.url));
const files = ['package.json', 'README.md', 'CONTRIBUTING.md', '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json', 'test/data.test.js'];
for (const rel of files) {
  const before = readFileSync(root + rel, 'utf8');
  const after = before.replace(/\bOWNER\b/g, owner);
  if (after !== before) { writeFileSync(root + rel, after); console.log(`updated ${rel}`); }
}
