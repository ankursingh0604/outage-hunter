import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, sep, basename, dirname } from 'node:path';
import { RULES } from './rules/index.js';
import { languageOf, maskComments, lineIndex, snippet } from './text.js';
import { parseYaml } from './yamlutil.js';
import { getIncident } from './incidents.js';
import { rank, isSeverity } from './severity.js';

export const DEFAULT_IGNORED_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'vendor', 'dist', 'build', 'out', '.next', '.nuxt',
  'target', '__pycache__', '.venv', 'venv', 'env', '.tox', '.mypy_cache', '.pytest_cache',
  'coverage', '.terraform', 'bower_components', '.cache', '.turbo', '.idea', '.vscode',
]);
const MAX_FILE_BYTES = 1024 * 1024;

/** Test code rarely runs in production, so it is skipped unless --include-tests is set. */
export const TEST_PATH = /(^|\/)(tests?|__tests__|__mocks__|spec|specs|testdata|test-data|fixtures?|e2e)\/|(^|\/)(test_[^/]*\.py|[^/]*_test\.(py|go)|[^/]*\.(test|spec)\.[cm]?[jt]sx?|conftest\.py)$/i;

const toPosix = (p) => p.split(sep).join('/');

/** Convert a gitignore-style glob to a RegExp tested against a posix path. */
export function globToRegExp(glob) {
  let g = glob.trim().replace(/^\.\//, '');
  const dirOnly = g.endsWith('/');
  if (dirOnly) g = g.slice(0, -1);
  const anchored = g.includes('/');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i++; }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  const prefix = anchored ? '^' : '^(?:.*/)?';
  return new RegExp(`${prefix}${re}(?:/.*)?$`);
}

export function loadConfig(root, explicitPath) {
  const candidates = explicitPath ? [explicitPath] : [join(root, '.outage-hunter.json')];
  for (const file of candidates) {
    if (!existsSync(file)) {
      if (explicitPath) throw new UsageError(`Config file not found: ${explicitPath}`);
      continue;
    }
    let raw;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      throw new UsageError(`Could not parse ${file}: ${e.message}`);
    }
    return validateConfig(raw, file);
  }
  return { ignore: [], rules: {} };
}

export class UsageError extends Error {}

export function validateConfig(raw, file = 'config') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new UsageError(`${file}: expected a JSON object`);
  const ignore = raw.ignore ?? [];
  if (!Array.isArray(ignore) || ignore.some((g) => typeof g !== 'string')) throw new UsageError(`${file}: "ignore" must be an array of glob strings`);
  const rules = raw.rules ?? {};
  if (typeof rules !== 'object' || Array.isArray(rules)) throw new UsageError(`${file}: "rules" must be an object`);
  for (const [id, setting] of Object.entries(rules)) {
    if (!RULES.some((r) => r.id === id)) throw new UsageError(`${file}: unknown rule "${id}". Run "outage-hunter rules" to list rule ids.`);
    if (setting !== 'off' && !isSeverity(setting)) throw new UsageError(`${file}: rule "${id}" must be "off", "low", "medium" or "high"`);
  }
  return { ignore, rules };
}

function* walk(dir, root, ignoreRes, state) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    state.errors.push({ file: toPosix(relative(process.cwd(), dir)) || '.', message: `could not read directory: ${e.code || e.message}` });
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const full = join(dir, entry.name);
    const rel = toPosix(relative(root, full));
    if (entry.isSymbolicLink()) continue;
    if (ignoreRes.some((re) => re.test(rel))) continue;
    if (entry.isDirectory()) {
      if (DEFAULT_IGNORED_DIRS.has(entry.name)) continue;
      yield* walk(full, root, ignoreRes, state);
    } else if (entry.isFile()) {
      yield { full, rel };
    }
  }
}

function suppressedRules(line) {
  const m = /outage-hunter-ignore(?!-file)(?:[:\s]+([a-z0-9,\s-]+))?/i.exec(line || '');
  if (!m) return null;
  const ids = (m[1] || '').split(/[\s,]+/).filter((s) => /^[a-z0-9-]+$/.test(s) && s.includes('-'));
  return ids.length ? ids : ['*'];
}

function isSuppressed(lines, lineNo, ruleId) {
  for (const l of [lines[lineNo - 1], lines[lineNo - 2]]) {
    const ids = suppressedRules(l);
    if (ids && (ids.includes('*') || ids.includes(ruleId))) return true;
  }
  return false;
}

/** Build the per-file context that rules read. */
export function makeContext(relPath, text) {
  const lang = languageOf(relPath);
  const code = maskComments(text, lang);
  let yamlCache;
  return {
    relPath,
    lang,
    text,
    code,
    lines: text.split('\n'),
    codeLines: code.split('\n'),
    yaml() {
      if (!yamlCache) yamlCache = lang === 'yaml' ? parseYaml(text) : [];
      return yamlCache;
    },
  };
}

/** Run every applicable rule on one file's text. Exposed for tests. */
export function scanText(relPath, text, { rules = RULES, overrides = {}, displayPath = relPath, errors = [] } = {}) {
  const ctx = makeContext(relPath, text);
  if (!ctx.lang) return [];
  if (/outage-hunter-ignore-file/.test(text.slice(0, 2000))) return [];
  const idx = lineIndex(text);
  const findings = [];
  const seen = new Set();
  for (const rule of rules) {
    const setting = overrides[rule.id];
    if (setting === 'off') continue;
    const applies = rule.appliesTo ? rule.appliesTo(ctx) : rule.languages.includes(ctx.lang);
    if (!applies) continue;
    let raw;
    try {
      raw = rule.check(ctx) || [];
    } catch (e) {
      errors.push({ file: displayPath, message: `rule ${rule.id} failed: ${e.message}` });
      continue;
    }
    for (const f of raw) {
      const line = f.line ?? idx.line(f.offset ?? 0);
      const column = f.offset != null ? idx.column(f.offset) : 1;
      const key = `${rule.id}:${line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (isSuppressed(ctx.lines, line, rule.id)) continue;
      findings.push({
        ruleId: rule.id,
        title: rule.title,
        category: rule.category,
        severity: setting && setting !== 'off' ? setting : (f.severity || rule.severity),
        file: displayPath,
        line,
        column,
        message: f.message,
        snippet: snippet(ctx.lines[line - 1]),
        fix: rule.fix,
        incidents: rule.incidents.map(getIncident),
      });
    }
  }
  return findings;
}

/**
 * Scan files and directories.
 * @returns {{ findings, filesScanned, errors, durationMs, root }}
 */
export function scan(paths = ['.'], options = {}) {
  const started = Date.now();
  const cwd = process.cwd();
  const targets = paths.length ? paths : ['.'];
  const first = resolve(targets[0]);
  const root = existsSync(first) && statSync(first).isDirectory() ? first : dirname(first);
  const config = options.config ?? loadConfig(root, options.configPath);
  const ignoreRes = config.ignore.map(globToRegExp);
  let rules = RULES;
  if (options.only && options.only.length) rules = rules.filter((r) => options.only.includes(r.id));
  if (options.disable && options.disable.length) rules = rules.filter((r) => !options.disable.includes(r.id));
  const minRank = rank(options.minSeverity || 'low');
  const state = { errors: [] };
  const findings = [];
  let filesScanned = 0;
  const visited = new Set();

  for (const target of targets) {
    const abs = resolve(target);
    if (!existsSync(abs)) throw new UsageError(`Path not found: ${target}`);
    const st = statSync(abs);
    const base = st.isDirectory() ? abs : dirname(abs);
    const files = st.isDirectory() ? walk(abs, base, ignoreRes, state) : [{ full: abs, rel: basename(abs) }];
    for (const { full, rel } of files) {
      if (visited.has(full)) continue;
      visited.add(full);
      const relFromRoot = toPosix(relative(root, full));
      const pathForRules = relFromRoot.startsWith('..') ? rel : relFromRoot;
      if (!languageOf(pathForRules)) continue;
      if (!options.includeTests && st.isDirectory() && TEST_PATH.test(pathForRules)) continue;
      let size;
      try { size = statSync(full).size; } catch { continue; }
      if (size > MAX_FILE_BYTES) continue;
      let buf;
      try {
        buf = readFileSync(full);
      } catch (e) {
        state.errors.push({ file: toPosix(relative(cwd, full)), message: `could not read file: ${e.code || e.message}` });
        continue;
      }
      if (buf.includes(0)) continue; // binary
      const text = buf.toString('utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
      filesScanned++;
      const displayPath = toPosix(relative(cwd, full)) || basename(full);
      const found = scanText(pathForRules, text, { rules, overrides: config.rules, displayPath, errors: state.errors });
      for (const f of found) if (rank(f.severity) >= minRank) findings.push(f);
    }
  }

  findings.sort((a, b) => rank(b.severity) - rank(a.severity) || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) || a.line - b.line);
  return { findings, filesScanned, errors: state.errors, durationMs: Date.now() - started, root };
}
