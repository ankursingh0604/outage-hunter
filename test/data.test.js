// Guards the project's core promise: every citation is real, verified and used.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES } from '../src/rules/index.js';
import { INCIDENTS } from '../src/incidents.js';
import { scan } from '../src/scan.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

describe('incident catalog', () => {
  test('every incident is complete and uses https', () => {
    for (const i of INCIDENTS.values()) {
      for (const key of ['id', 'company', 'title', 'url', 'kind', 'summary', 'verified']) {
        assert.ok(i[key], `${i.id} is missing ${key}`);
      }
      assert.match(i.url, /^https:\/\/[^\s]+$/, i.id);
      assert.ok(Array.isArray(i.evidence) && i.evidence.length > 0, `${i.id} needs evidence notes`);
      assert.ok(i.date === null || /^\d{4}-\d{2}-\d{2}$/.test(i.date), `${i.id} date`);
      assert.match(i.verified, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(i.summary.length < 600, `${i.id} summary should be a short paraphrase`);
    }
  });
  test('ids and urls are unique', () => {
    const urls = [...INCIDENTS.values()].map((i) => i.url);
    assert.equal(new Set(urls).size, urls.length);
  });
  test('every incident is used by a rule or a skill', () => {
    const skillsText = readAllSkills();
    for (const i of INCIDENTS.values()) {
      const used = RULES.some((r) => r.incidents.includes(i.id)) || skillsText.includes(i.url);
      assert.ok(used, `${i.id} is not used anywhere`);
    }
  });
});

describe('rules', () => {
  test('ids are unique kebab-case and every rule is documented', () => {
    const ids = RULES.map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const r of RULES) {
      assert.match(r.id, /^[a-z0-9]+(-[a-z0-9]+)+$/);
      assert.ok(['low', 'medium', 'high'].includes(r.severity));
      assert.ok(r.title && r.why && r.fix && r.category, r.id);
      assert.ok(r.incidents.length > 0, `${r.id} cites no incident`);
      for (const id of r.incidents) assert.ok(INCIDENTS.has(id), `${r.id} cites unknown incident ${id}`);
      assert.ok(Array.isArray(r.languages) && r.languages.length, r.id);
    }
  });
});

function readAllSkills() {
  const dir = join(ROOT, 'skills');
  if (!existsSync(dir)) return '';
  let text = '';
  for (const name of readdirSync(dir)) {
    const p = join(dir, name, 'SKILL.md');
    if (existsSync(p)) text += readFileSync(p, 'utf8');
    const refs = join(dir, name, 'references');
    if (existsSync(refs)) for (const f of readdirSync(refs)) text += readFileSync(join(refs, f), 'utf8');
  }
  return text;
}

describe('skills', () => {
  const dir = join(ROOT, 'skills');
  const names = existsSync(dir) ? readdirSync(dir) : [];
  test('there are skills', () => assert.ok(names.length >= 8));
  for (const name of names) {
    test(`${name}: valid frontmatter and only verified citations`, () => {
      const text = readFileSync(join(dir, name, 'SKILL.md'), 'utf8');
      const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
      assert.ok(fm, 'has YAML frontmatter');
      assert.match(fm[1], new RegExp(`^name: ${name}$`, 'm'), 'name matches folder');
      const desc = /^description: (.+)$/m.exec(fm[1]);
      assert.ok(desc && desc[1].length > 40 && desc[1].length <= 1024, 'description length');
      const known = new Set([...INCIDENTS.values()].map((i) => i.url));
      const files = [text];
      const refs = join(dir, name, 'references');
      if (existsSync(refs)) for (const f of readdirSync(refs)) files.push(readFileSync(join(refs, f), 'utf8'));
      for (const body of files) {
        // Any link that looks like an incident citation must be in the verified catalog.
        for (const m of body.matchAll(/\]\((https:\/\/[^)\s]+)\)/g)) {
          const url = m[1];
          const allowed = known.has(url) || /github\.com\/ankursingh0604\/outage-hunter|docs\.aws\.amazon\.com|kubernetes\.io\/docs|postgresql\.org\/docs|aws\.amazon\.com\/builders-library|sre\.google/.test(url);
          assert.ok(allowed, `${name} links to ${url}, which is not a verified incident or an allowed reference`);
        }
      }
    });
  }
});

describe('demo app', () => {
  test('finds the planted patterns, and only those', () => {
    const result = scan([join(ROOT, 'examples', 'demo-app')]);
    const got = result.findings.map((f) => `${f.ruleId} ${f.file.split('demo-app/')[1]}:${f.line}`).sort();
    assert.deepEqual(got, [
      'curl-pipe-shell .github/workflows/deploy.yml:13',
      'deploy-without-staged-rollout .github/workflows/deploy.yml:7',
      'int-primary-key db/migrations/0042_events.sql:3',
      'k8s-missing-memory-limit deploy/k8s/route-reflector.yaml:43',
      'k8s-removed-master-label deploy/k8s/route-reflector.yaml:17',
      'leap-day-year-arithmetic billing/renewal.py:6',
      'migration-lock-risk db/migrations/0042_events.sql:12',
      'missing-timeout workers/sync.py:10',
      'regex-catastrophic-backtracking web/validate.js:2',
      'retry-unbounded workers/sync.py:8',
      'retry-without-jitter api/client.ts:20',
      'retry-without-jitter workers/sync.py:8',
      'single-az-database infra/main.tf:1',
      'unpinned-third-party-action .github/workflows/deploy.yml:11',
    ]);
    assert.deepEqual(result.errors, []);
  });
});

describe('Claude Code plugin manifests', () => {
  test('plugin.json and marketplace.json agree with package.json', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    const plugin = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
    const market = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
    assert.equal(plugin.name, 'outage-hunter');
    assert.equal(plugin.version, pkg.version, 'plugin version matches package version');
    assert.ok(market.name && market.owner && market.owner.name);
    assert.equal(market.plugins.length, 1);
    assert.equal(market.plugins[0].name, plugin.name, 'entry name matches manifest name');
    assert.equal(market.plugins[0].source, './');
  });
  test('the CLI has zero runtime dependencies', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    assert.deepEqual(Object.keys(pkg.dependencies || {}), []);
  });
});
