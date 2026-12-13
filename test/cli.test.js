import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main, parseArgs } from '../src/cli.js';

const BIN = fileURLToPath(new URL('../bin/outage-hunter.js', import.meta.url));
const DEMO = fileURLToPath(new URL('../examples/demo-app', import.meta.url));

async function cli(args, cwd) {
  const out = [];
  const err = [];
  const prev = process.cwd();
  if (cwd) process.chdir(cwd);
  try {
    const code = await main(args, { stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
    return { code, stdout: out.join(''), stderr: err.join('') };
  } finally {
    process.chdir(prev);
  }
}

let dir;
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'outage-hunter-'));
  mkdirSync(join(dir, 'app'));
  writeFileSync(join(dir, 'app', 'client.py'), 'import requests\nr = requests.get(url)\n');
  writeFileSync(join(dir, 'app', 'renew.py'), 'd = start.replace(year=start.year + 1)\n');
  mkdirSync(join(dir, 'node_modules', 'pkg'), { recursive: true });
  writeFileSync(join(dir, 'node_modules', 'pkg', 'x.py'), 'd = start.replace(year=start.year + 1)\n');
  mkdirSync(join(dir, 'tests'));
  writeFileSync(join(dir, 'tests', 'test_x.py'), 'd = start.replace(year=start.year + 1)\n');
  mkdirSync(join(dir, 'clean'));
  writeFileSync(join(dir, 'clean', 'ok.py'), 'import requests\nr = requests.get(url, timeout=5)\n');
});
after(() => rmSync(dir, { recursive: true, force: true }));

describe('argument parsing', () => {
  test('defaults', () => {
    const o = parseArgs([]);
    assert.equal(o.format, 'text');
    assert.equal(o.failOn, 'high');
  });
  test('rejects unknown options and formats', () => {
    assert.throws(() => parseArgs(['--nope']), /Unknown option/);
    assert.throws(() => parseArgs(['--format', 'xml']), /--format/);
    assert.throws(() => parseArgs(['--fail-on', 'critical']), /--fail-on/);
    assert.throws(() => parseArgs(['--only', 'not-a-rule']), /Unknown rule/);
    assert.throws(() => parseArgs(['--format']), /needs a value/);
  });
  test('accepts --key=value', () => {
    assert.equal(parseArgs(['--format=json']).format, 'json');
  });
});

describe('scan command', () => {
  test('exits 1 on a high finding and prints it', async () => {
    const r = await cli(['scan', 'app', '--no-color'], dir);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /leap-day-year-arithmetic/);
    assert.match(r.stdout, /azure\.microsoft\.com/);
    assert.match(r.stdout, /app\/renew\.py:1/);
  });
  test('scan is the default command', async () => {
    const r = await cli(['app', '--no-color'], dir);
    assert.equal(r.code, 1);
  });
  test('--fail-on none always exits 0', async () => {
    const r = await cli(['app', '--fail-on', 'none', '--no-color'], dir);
    assert.equal(r.code, 0);
  });
  test('--fail-on medium catches medium findings', async () => {
    const r = await cli(['app', '--only', 'missing-timeout', '--fail-on', 'medium', '-q'], dir);
    assert.equal(r.code, 1);
    assert.equal(r.stdout, '');
  });
  test('medium findings do not fail the default threshold', async () => {
    const r = await cli(['app', '--only', 'missing-timeout', '-q'], dir);
    assert.equal(r.code, 0);
  });
  test('clean folder exits 0 with a friendly message', async () => {
    const r = await cli(['clean', '--no-color'], dir);
    assert.equal(r.code, 0);
    assert.match(r.stdout, /No known outage patterns found/);
  });
  test('skips node_modules and tests by default', async () => {
    const r = await cli(['.', '--format', 'json', '--fail-on', 'none'], dir);
    const files = JSON.parse(r.stdout).findings.map((f) => f.file);
    assert.ok(!files.some((f) => f.includes('node_modules')));
    assert.ok(!files.some((f) => f.includes('tests/')));
  });
  test('--include-tests scans test files', async () => {
    const r = await cli(['.', '--format', 'json', '--fail-on', 'none', '--include-tests'], dir);
    const files = JSON.parse(r.stdout).findings.map((f) => f.file);
    assert.ok(files.some((f) => f.includes('tests/test_x.py')));
  });
  test('a missing path is a usage error', async () => {
    const r = await cli(['does-not-exist'], dir);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /Path not found/);
  });
  test('scans a single file given directly', async () => {
    const r = await cli(['app/renew.py', '--format', 'json', '--fail-on', 'none'], dir);
    assert.equal(JSON.parse(r.stdout).findings.length, 1);
  });
  test('--min-severity hides lower findings', async () => {
    const r = await cli(['app', '--format', 'json', '--min-severity', 'high', '--fail-on', 'none'], dir);
    const sev = JSON.parse(r.stdout).findings.map((f) => f.severity);
    assert.deepEqual([...new Set(sev)], ['high']);
  });
  test('--disable skips a rule', async () => {
    const r = await cli(['app', '--format', 'json', '--disable', 'leap-day-year-arithmetic', '--fail-on', 'none'], dir);
    assert.ok(!JSON.parse(r.stdout).findings.some((f) => f.ruleId === 'leap-day-year-arithmetic'));
  });
});

describe('config file', () => {
  test('ignore globs and rule overrides', async () => {
    writeFileSync(join(dir, 'app', '.outage-hunter.json'), JSON.stringify({ ignore: ['renew.py'], rules: { 'missing-timeout': 'high' } }));
    try {
      const r = await cli(['app', '--format', 'json', '--fail-on', 'none'], dir);
      const findings = JSON.parse(r.stdout).findings;
      assert.ok(!findings.some((f) => f.file.endsWith('renew.py')));
      assert.equal(findings.find((f) => f.ruleId === 'missing-timeout').severity, 'high');
    } finally {
      rmSync(join(dir, 'app', '.outage-hunter.json'));
    }
  });
  test('turning a rule off', async () => {
    writeFileSync(join(dir, 'cfg.json'), JSON.stringify({ rules: { 'missing-timeout': 'off', 'leap-day-year-arithmetic': 'off' } }));
    const r = await cli(['app', '--config', 'cfg.json', '--format', 'json'], dir);
    assert.equal(r.code, 0);
    assert.equal(JSON.parse(r.stdout).findings.length, 0);
  });
  test('rejects unknown rule ids and bad JSON', async () => {
    writeFileSync(join(dir, 'bad.json'), JSON.stringify({ rules: { nope: 'off' } }));
    let r = await cli(['app', '--config', 'bad.json'], dir);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /unknown rule "nope"/);
    writeFileSync(join(dir, 'bad.json'), '{ not json');
    r = await cli(['app', '--config', 'bad.json'], dir);
    assert.equal(r.code, 2);
  });
});

describe('output formats', () => {
  test('json', async () => {
    const r = await cli(['app', '--format', 'json', '--fail-on', 'none'], dir);
    const data = JSON.parse(r.stdout);
    assert.equal(data.tool, 'outage-hunter');
    assert.equal(data.summary.high, 1);
    assert.ok(data.findings[0].incidents[0].url.startsWith('https://'));
  });
  test('sarif', async () => {
    const r = await cli(['app', '--format', 'sarif', '--fail-on', 'none'], dir);
    const sarif = JSON.parse(r.stdout);
    assert.equal(sarif.version, '2.1.0');
    const run = sarif.runs[0];
    assert.ok(run.tool.driver.rules.length >= 15);
    for (const res of run.results) {
      assert.equal(run.tool.driver.rules[res.ruleIndex].id, res.ruleId);
      assert.ok(res.locations[0].physicalLocation.region.startLine >= 1);
    }
  });
  test('markdown', async () => {
    const r = await cli(['app', '--format', 'markdown', '--fail-on', 'none'], dir);
    assert.match(r.stdout, /^## OutageHunter/);
    assert.match(r.stdout, /\| HIGH \|/);
  });
  test('html to a file, and --report alongside text', async () => {
    let r = await cli(['app', '--format', 'html', '-o', 'out.html', '--fail-on', 'none'], dir);
    assert.equal(r.code, 0);
    const html = readFileSync(join(dir, 'out.html'), 'utf8');
    assert.match(html, /^<!DOCTYPE html>/);
    assert.match(html, /NEAR-MISS REPORT/);
    r = await cli(['app', '--report', 'r.html', '--fail-on', 'none', '--no-color'], dir);
    assert.ok(existsSync(join(dir, 'r.html')));
    assert.match(r.stdout, /OutageHunter/);
  });
});

describe('render command (agent findings)', () => {
  test('renders findings that cite catalog incidents', async () => {
    writeFileSync(join(dir, 'agent.json'), JSON.stringify({ findings: [
      { file: 'src/cache.ts', line: 12, severity: 'high', message: 'Cold cache refill hits the DB with no request coalescing.', incidents: ['slack-2022-02-22'] },
    ] }));
    const r = await cli(['render', 'agent.json', '-o', 'agent.html'], dir);
    assert.equal(r.code, 0, r.stderr);
    assert.match(readFileSync(join(dir, 'agent.html'), 'utf8'), /slack\.engineering/);
  });
  test('refuses a citation that is not in the verified catalog', async () => {
    writeFileSync(join(dir, 'agent.json'), JSON.stringify([{ file: 'a.ts', message: 'x', incidents: ['made-up-outage'] }]));
    const r = await cli(['render', 'agent.json'], dir);
    assert.equal(r.code, 2);
    assert.match(r.stderr, /unknown incident "made-up-outage"/);
  });
  test('refuses a finding with no citation', async () => {
    writeFileSync(join(dir, 'agent.json'), JSON.stringify([{ file: 'a.ts', message: 'x' }]));
    const r = await cli(['render', 'agent.json'], dir);
    assert.equal(r.code, 2);
  });
});

describe('other commands', () => {
  test('rules, explain, incidents, help, version', async () => {
    assert.match((await cli(['rules', '--no-color'])).stdout, /retry-without-jitter/);
    const ex = await cli(['explain', 'retry-without-jitter', '--no-color']);
    assert.match(ex.stdout, /status\.cloud\.google\.com/);
    assert.equal((await cli(['explain', 'nope'])).code, 2);
    assert.match((await cli(['incidents', '--no-color'])).stdout, /Basecamp/);
    assert.match((await cli(['--help'])).stdout, /Usage/);
    assert.match((await cli(['--version'])).stdout, /^\d+\.\d+\.\d+/);
  });
});

describe('the real binary', () => {
  test('runs as a subprocess and scans the demo app', () => {
    const r = spawnSync(process.execPath, [BIN, DEMO, '--format', 'json'], { encoding: 'utf8' });
    assert.equal(r.status, 1, r.stderr);
    assert.ok(JSON.parse(r.stdout).findings.length >= 10);
  });
  test('NO_COLOR is honored', () => {
    const r = spawnSync(process.execPath, [BIN, DEMO, '--fail-on', 'none'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '' } });
    assert.ok(!r.stdout.includes('\u001b['));
  });
});
