#!/usr/bin/env node
// Rebuilds src/vendor/yaml.js from the yaml package so the CLI has zero runtime
// dependencies. Usage: node scripts/vendor-yaml.js [version]
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, copyFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const version = process.argv[2] || '2.9.1';
const root = fileURLToPath(new URL('..', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'vendor-yaml-'));
execSync(`npm install --no-save --no-audit --no-fund --prefix "${work}" yaml@${version}`, { stdio: 'inherit' });
const out = join(root, 'src', 'vendor', 'yaml.js');
execSync(`npx --yes esbuild@0.24.2 "${join(work, 'node_modules', 'yaml', 'browser', 'index.js')}" --bundle --format=esm --platform=neutral --target=es2020 --legal-comments=inline --outfile="${out}"`, { stdio: 'inherit' });
const header = `/*! yaml ${version} | ISC License | Copyright Eemeli Aro <eemeli@gmail.com>\n * Vendored so OutageHunter has zero runtime dependencies. Regenerate with: npm run vendor\n * Source: https://github.com/eemeli/yaml\n */\n`;
writeFileSync(out, header + readFileSync(out, 'utf8'));
copyFileSync(join(work, 'node_modules', 'yaml', 'LICENSE'), join(root, 'src', 'vendor', 'yaml.LICENSE'));
console.log(`vendored yaml ${version}`);
