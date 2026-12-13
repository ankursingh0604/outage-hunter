import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { scanText } from '../src/scan.js';
import { getRule } from '../src/rules/index.js';

/** Findings for one rule on one in-memory file. */
function run(ruleId, file, text) {
  const rule = getRule(ruleId);
  assert.ok(rule, `rule ${ruleId} exists`);
  return scanText(file, text, { rules: [rule] });
}
const lines = (findings) => findings.map((f) => f.line);

function cases(ruleId, { bad, good }) {
  describe(ruleId, () => {
    for (const [name, file, text, expectedLines] of bad) {
      test(`flags: ${name}`, () => {
        const found = run(ruleId, file, text);
        assert.ok(found.length > 0, `expected a finding in:\n${text}`);
        if (expectedLines) assert.deepEqual(lines(found), expectedLines);
        for (const f of found) {
          assert.equal(f.ruleId, ruleId);
          assert.ok(f.incidents.length > 0);
          assert.ok(f.message.length > 10);
        }
      });
    }
    for (const [name, file, text] of good) {
      test(`ignores: ${name}`, () => {
        const found = run(ruleId, file, text);
        assert.deepEqual(found.map((f) => `${f.line}: ${f.message}`), []);
      });
    }
  });
}

cases('retry-without-jitter', {
  bad: [
    ['JS fixed sleep in retry loop', 'a.ts', `
async function call() {
  for (let attempt = 0; attempt < 5; attempt++) {
    try { return await fetch(url); } catch (e) {}
    await sleep(1000);
  }
}`, [5]],
    ['JS setTimeout promise with exponential delay', 'a.js', `
async function call() {
  let retries = 0;
  while (retries < 3) {
    try { return await go(); } catch (e) { retries++; }
    await new Promise((r) => setTimeout(r, 2 ** retries * 100));
  }
}`, [6]],
    ['Python fixed sleep', 'a.py', `
import time
def call():
    for attempt in range(5):
        try:
            return do()
        except Exception:
            time.sleep(2)
`, [8]],
    ['Go time.Sleep in retry loop', 'a.go', `
package x
func call() error {
	for attempt := 0; attempt < 5; attempt++ {
		if err := do(); err == nil { return nil }
		time.Sleep(time.Duration(attempt) * time.Second)
	}
	return nil
}`, [6]],
    ['tenacity wait_fixed', 'a.py', `
from tenacity import retry, wait_fixed, stop_after_attempt
@retry(wait=wait_fixed(2), stop=stop_after_attempt(3))
def f(): pass
`, [3]],
    ['backoff with jitter=None', 'a.py', `
import backoff
@backoff.on_exception(backoff.expo, Exception, max_tries=5, jitter=None)
def f(): pass
`, [3]],
    ['urllib3 Retry without backoff_jitter', 'a.py', `
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
adapter = HTTPAdapter(max_retries=Retry(total=5, backoff_factor=0.5))
`, [4]],
    ['axios-retry with no delay', 'a.js', `
import axiosRetry from 'axios-retry';
axiosRetry(client, { retries: 3 });
`, [3]],
    ['axios-retry with fixed delay', 'a.js', `
import axiosRetry from 'axios-retry';
axiosRetry(client, { retries: 3, retryDelay: () => 1000 });
`, [3]],
    ['p-retry without randomize', 'a.js', `
import pRetry from 'p-retry';
await pRetry(run, { retries: 5 });
`, [3]],
    ['Go constant backoff', 'a.go', `
package x
var b = backoff.NewConstantBackOff(time.Second)
`, [3]],
  ],
  good: [
    ['JS loop with Math.random jitter', 'a.js', `
async function call() {
  for (let attempt = 0; attempt < 5; attempt++) {
    try { return await go(); } catch (e) {}
    const delay = Math.random() * Math.min(10000, 100 * 2 ** attempt);
    await sleep(delay);
  }
}`],
    ['Python random.uniform jitter', 'a.py', `
import random, time
def call():
    for attempt in range(5):
        try:
            return do()
        except Exception:
            time.sleep(random.uniform(0, 2 ** attempt))
`],
    ['delay computed by a helper we cannot see', 'a.js', `
for (let attempt = 0; attempt < 5; attempt++) {
  try { return await go(); } catch (e) {}
  await sleep(backoffWithJitter(attempt));
}`],
    ['polling loop that is not a retry', 'a.py', `
import time
while running:
    poll_queue()
    time.sleep(1)
`],
    ['sleep inside a comment', 'a.js', `
for (let attempt = 0; attempt < 5; attempt++) {
  // await sleep(1000) used to be here
  await go();
}`],
    ['tenacity with wait_random_exponential', 'a.py', `
from tenacity import retry, wait_random_exponential, stop_after_attempt
@retry(wait=wait_random_exponential(max=30), stop=stop_after_attempt(5))
def f(): pass
`],
    ['axios-retry exponentialDelay', 'a.js', `
import axiosRetry from 'axios-retry';
axiosRetry(client, { retries: 3, retryDelay: axiosRetry.exponentialDelay });
`],
    ['p-retry randomize', 'a.js', `
import pRetry from 'p-retry';
await pRetry(run, { retries: 5, randomize: true });
`],
    ['urllib3 with jitter', 'a.py', `
from urllib3.util.retry import Retry
r = Retry(total=5, backoff_factor=0.5, backoff_jitter=0.3)
`],
  ],
});

cases('retry-unbounded', {
  bad: [
    ['bare tenacity @retry', 'a.py', `
from tenacity import retry
@retry
def f(): pass
`, [3]],
    ['tenacity @retry with wait but no stop', 'a.py', `
from tenacity import retry, wait_random_exponential
@retry(wait=wait_random_exponential(max=10))
def f(): pass
`, [3]],
    ['backoff without max_tries', 'a.py', `
import backoff
@backoff.on_exception(backoff.expo, Exception)
def f(): pass
`, [3]],
    ['JS retries: Infinity', 'a.js', `const opts = { retries: Infinity };`, [1]],
    ['Python while True retry loop', 'a.py', `
import time
def call():
    while True:
        try:
            return do()
        except Exception:
            print("retrying")
            time.sleep(1)
`, [4]],
    ['Go for {} retry loop', 'a.go', `
package x
func call() {
	for {
		if err := do(); err == nil { return }
		log.Println("retry")
		time.Sleep(time.Second)
	}
}`, [4]],
  ],
  good: [
    ['tenacity with stop', 'a.py', `
from tenacity import retry, stop_after_attempt
@retry(stop=stop_after_attempt(3))
def f(): pass
`],
    ['retry decorator from another library', 'a.py', `
from mylib import retry
@retry
def f(): pass
`],
    ['backoff with max_time', 'a.py', `
import backoff
@backoff.on_exception(backoff.expo, Exception, max_time=60)
def f(): pass
`],
    ['while True with attempt limit', 'a.py', `
import time
def call():
    attempt = 0
    while True:
        attempt += 1
        try:
            return do()
        except Exception:
            if attempt >= 5:
                raise
            time.sleep(1)
`],
    ['event loop that is not a retry', 'a.go', `
package x
func run() {
	for {
		handle(<-jobs)
		time.Sleep(time.Second)
	}
}`],
  ],
});

cases('missing-timeout', {
  bad: [
    ['requests.get without timeout', 'a.py', `
import requests
r = requests.get("https://example.com")
`, [3]],
    ['multi-line requests.post without timeout', 'a.py', `
import requests
r = requests.post(
    url,
    json=payload,
)
`, [3]],
    ['urlopen without timeout', 'a.py', `
from urllib.request import urlopen
data = urlopen(url).read()
`, [3]],
    ['Go http.Get', 'a.go', `
package x
func f() { resp, _ := http.Get("https://example.com"); _ = resp }
`, [3]],
    ['Go http.Client literal without Timeout', 'a.go', `
package x
var client = &http.Client{Transport: t}
`, [3]],
  ],
  good: [
    ['requests with timeout', 'a.py', `
import requests
r = requests.get("https://example.com", timeout=5)
`],
    ['requests with **kwargs that may carry timeout', 'a.py', `
import requests
r = requests.get(url, **opts)
`],
    ['file without requests import', 'a.py', `
r = requests.get(url)
`],
    ['Go client with Timeout', 'a.go', `
package x
var client = &http.Client{Timeout: 10 * time.Second}
`],
    ['Go client with Timeout set afterwards', 'a.go', `
package x
func f() {
	c := &http.Client{}
	c.Timeout = 5 * time.Second
}`],
    ['in a docstring', 'a.py', `
import requests
def f():
    """Example: requests.get(url)"""
    return requests.get(url, timeout=3)
`],
  ],
});

cases('regex-catastrophic-backtracking', {
  bad: [
    ['nested quantifier literal', 'a.js', `const re = /^(a+)+$/;`, [1]],
    ['word-space repetition', 'a.js', `if (/^(\\w+\\s?)*$/.test(x)) {}`, [1]],
    ['Cloudflare-style adjacent wildcards', 'a.js', `const waf = new RegExp(".*(?:.*=.*)");`, [1]],
    ['Python nested quantifier', 'a.py', `
import re
EMAIL = re.compile(r"^([a-zA-Z0-9]+\\.?)*@example\\.com$")
`, [3]],
    ['Python (.*)*', 'a.py', `
import re
re.match(r"(.*)*x", s)
`, [3]],
  ],
  good: [
    ['delimited repetition', 'a.js', `const csv = /^(\\d+,)*\\d+$/;`],
    ['slug pattern', 'a.js', `const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;`],
    ['single wildcard', 'a.js', `const kv = /^(.*)=(.*)$/;`],
    ['possessive-free simple group', 'a.py', `
import re
re.compile(r"(ab)+c")
`],
    ['division is not a regex', 'a.js', `const x = a / b / c;`],
    ['regex in a comment', 'a.js', `// const re = /^(a+)+$/;`],
    ['Go RE2 is linear-time', 'a.go', `
package x
var re = regexp.MustCompile("^(a+)+$")
`],
  ],
});

cases('leap-day-year-arithmetic', {
  bad: [
    ['Python replace(year=+1)', 'a.py', `renew = start.replace(year=start.year + 1)`, [1]],
    ['Python replace on call result', 'a.py', `d = date.today().replace(year=date.today().year + 1)`, [1]],
    ['JS setFullYear', 'a.js', `d.setFullYear(d.getFullYear() + 1);`, [1]],
    ['JS new Date(year+1, month, date)', 'a.js', `const next = new Date(d.getFullYear() + 1, d.getMonth(), d.getDate());`, [1]],
    ['Go time.Date(Year()+1...)', 'a.go', `
package x
func f(t time.Time) time.Time { return time.Date(t.Year()+1, t.Month(), t.Day(), 0, 0, 0, 0, time.UTC) }
`, [3]],
  ],
  good: [
    ['relativedelta', 'a.py', `renew = start + relativedelta(years=1)`],
    ['Go AddDate', 'a.go', `
package x
func f(t time.Time) time.Time { return t.AddDate(1, 0, 0) }
`],
    ['replace with a fixed year', 'a.py', `d = d.replace(year=2030)`],
  ],
});

cases('wall-clock-duration', {
  bad: [
    ['Python time.time() delta', 'a.py', `
import time
start = time.time()
work()
elapsed = time.time() - start
`, [5]],
    ['Python deadline arithmetic', 'a.py', `remaining = deadline - time.time()`, [1]],
    ['Go Unix() subtraction', 'a.go', `
package x
func f(start int64) int64 { return time.Now().Unix() - start }
`, [3]],
  ],
  good: [
    ['Python monotonic', 'a.py', `elapsed = time.monotonic() - start`],
    ['Python timestamp for logging', 'a.py', `record["ts"] = time.time()`],
    ['Go time.Since', 'a.go', `
package x
func f(start time.Time) time.Duration { return time.Since(start) }
`],
  ],
});

const DEPLOYMENT = (containerYaml, extra = '') => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  template:
    spec:${extra}
      containers:
${containerYaml}`;

cases('k8s-missing-memory-limit', {
  bad: [
    ['container with no resources', 'deploy.yaml', DEPLOYMENT(`        - name: web
          image: nginx:1.27`), [9]],
    ['container with only requests', 'deploy.yaml', DEPLOYMENT(`        - name: web
          image: nginx:1.27
          resources:
            requests:
              memory: 128Mi`), [9]],
    ['CronJob container', 'cron.yml', `apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly
spec:
  schedule: "0 3 * * *"
  jobTemplate:
    spec:
      template:
        spec:
          containers:
            - name: job
              image: busybox:1.36
`, [12]],
    ['second document in a multi-doc file', 'all.yaml', `apiVersion: v1
kind: Service
metadata:
  name: web
---
${DEPLOYMENT(`        - name: web
          image: nginx:1.27`)}`, [14]],
  ],
  good: [
    ['container with memory limit', 'deploy.yaml', DEPLOYMENT(`        - name: web
          image: nginx:1.27
          resources:
            limits:
              memory: 256Mi`)],
    ['not a Kubernetes manifest', 'config.yaml', `name: web
containers:
  - name: x
`],
    ['Helm template is skipped', 'templates/deploy.yaml', `apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "chart.fullname" . }}
spec:
  template:
    spec:
      containers:
        - name: web
`],
    ['invalid YAML does not crash', 'broken.yaml', `apiVersion: apps/v1
kind: Deployment
spec: [unclosed
`],
  ],
});

cases('k8s-liveness-equals-readiness', {
  bad: [
    ['identical probes', 'd.yaml', DEPLOYMENT(`        - name: web
          image: nginx:1.27
          readinessProbe:
            httpGet: { path: /healthz, port: 8080 }
          livenessProbe:
            httpGet: { path: /healthz, port: 8080 }`), [13]],
  ],
  good: [
    ['different thresholds', 'd.yaml', DEPLOYMENT(`        - name: web
          image: nginx:1.27
          readinessProbe:
            httpGet: { path: /healthz, port: 8080 }
          livenessProbe:
            httpGet: { path: /healthz, port: 8080 }
            failureThreshold: 6`)],
  ],
});

cases('k8s-removed-master-label', {
  bad: [
    ['nodeSelector', 'd.yaml', DEPLOYMENT(`        - name: web
          image: nginx`, `
      nodeSelector:
        node-role.kubernetes.io/master: ""`), [9]],
    ['node affinity key', 'd.yaml', `affinity:
  nodeAffinity:
    requiredDuringSchedulingIgnoredDuringExecution:
      nodeSelectorTerms:
        - matchExpressions:
            - key: node-role.kubernetes.io/master
              operator: Exists
`, [6]],
    ['toleration for the old taint only', 'd.yaml', `tolerations:
  - key: node-role.kubernetes.io/master
    effect: NoSchedule
`, [2]],
  ],
  good: [
    ['control-plane label', 'd.yaml', `nodeSelector:
  node-role.kubernetes.io/control-plane: ""
`],
    ['toleration for both taints', 'd.yaml', `tolerations:
  - key: node-role.kubernetes.io/master
    effect: NoSchedule
  - key: node-role.kubernetes.io/control-plane
    effect: NoSchedule
`],
    ['mentioned in a comment', 'd.yaml', `# we used to use node-role.kubernetes.io/master
nodeSelector: {}
`],
  ],
});

cases('int-primary-key', {
  bad: [
    ['SERIAL PRIMARY KEY', 'm.sql', `CREATE TABLE events (
  id SERIAL PRIMARY KEY,
  name TEXT
);`, [2]],
    ['MySQL INT AUTO_INCREMENT', 'm.sql', 'CREATE TABLE `events` (\n  `id` int(11) NOT NULL AUTO_INCREMENT,\n  PRIMARY KEY (`id`)\n);', [2]],
    ['integer identity', 'm.sql', `create table if not exists public.logs (
  log_id integer generated always as identity primary key
);`, [2]],
    ['Prisma Int @id autoincrement', 'schema.prisma', `model Event {
  id   Int    @id @default(autoincrement())
  name String
}`, [2]],
    ['Django AutoField setting', 'settings.py', `DEFAULT_AUTO_FIELD = "django.db.models.AutoField"`, [1]],
    ['knex increments in a migration', 'migrations/001_init.js', `exports.up = (knex) => knex.schema.createTable('events', (t) => { t.increments('id'); });`, [1]],
  ],
  good: [
    ['BIGSERIAL', 'm.sql', `CREATE TABLE events (id BIGSERIAL PRIMARY KEY);`],
    ['bigint identity', 'm.sql', `CREATE TABLE events (id bigint generated always as identity primary key);`],
    ['uuid key', 'm.sql', `CREATE TABLE events (id uuid PRIMARY KEY DEFAULT gen_random_uuid());`],
    ['int foreign key column', 'm.sql', `CREATE TABLE events (id BIGSERIAL PRIMARY KEY, count INT NOT NULL);`],
    ['Prisma BigInt', 'schema.prisma', `model Event {
  id BigInt @id @default(autoincrement())
}`],
    ['knex bigIncrements', 'migrations/001.js', `t.bigIncrements('id');`],
  ],
});

cases('migration-lock-risk', {
  bad: [
    ['CREATE INDEX on existing table', 'migrations/002.sql', `CREATE INDEX users_email_idx ON users (email);`, [1]],
    ['unique index', 'm.sql', `CREATE UNIQUE INDEX IF NOT EXISTS idx ON public.orders (ref);`, [1]],
    ['foreign key without NOT VALID', 'm.sql', `ALTER TABLE orders ADD CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES users (id);`, [1]],
    ['column type change', 'm.sql', `ALTER TABLE orders ALTER COLUMN total TYPE numeric(12,2);`, [1]],
    ['set not null', 'm.sql', `ALTER TABLE orders ALTER COLUMN user_id SET NOT NULL;`, [1]],
    ['raw SQL in a Python migration', 'app/migrations/0007_idx.py', `
from django.db import migrations
class Migration(migrations.Migration):
    operations = [migrations.RunSQL("CREATE INDEX orders_ref ON orders (ref)")]
`, [4]],
  ],
  good: [
    ['CONCURRENTLY', 'm.sql', `CREATE INDEX CONCURRENTLY users_email_idx ON users (email);`],
    ['index on a table created in the same file', 'm.sql', `CREATE TABLE things (id bigserial primary key, x int);
CREATE INDEX things_x ON things (x);`],
    ['foreign key NOT VALID', 'm.sql', `ALTER TABLE orders ADD CONSTRAINT fk FOREIGN KEY (user_id) REFERENCES users (id) NOT VALID;`],
    ['lock_timeout set', 'm.sql', `SET lock_timeout = '5s';
ALTER TABLE orders ALTER COLUMN total TYPE numeric(12,2);`],
    ['MySQL file', 'm.sql', 'CREATE TABLE t (id bigint AUTO_INCREMENT PRIMARY KEY) ENGINE=InnoDB;\nCREATE INDEX i ON users (email);'],
    ['not a migration', 'src/query.py', `sql = "CREATE INDEX x ON users (email)"`],
    ['commented out', 'm.sql', `-- CREATE INDEX users_email_idx ON users (email);`],
  ],
});

const WF = (body) => `name: ci
on:
  push:
    branches: [main]
jobs:
${body}`;

cases('deploy-without-staged-rollout', {
  bad: [
    ['kubectl apply on push', '.github/workflows/deploy.yml', WF(`  deploy:
    runs-on: ubuntu-latest
    steps:
      - run: kubectl apply -f k8s/`), [6]],
    ['terraform apply on push', '.github/workflows/infra.yaml', WF(`  apply:
    runs-on: ubuntu-latest
    steps:
      - run: |
          terraform init
          terraform apply -auto-approve`), [6]],
    ['deploy action on push', '.github/workflows/d.yml', WF(`  ship:
    runs-on: ubuntu-latest
    steps:
      - uses: google-github-actions/deploy-cloudrun@v2`), [6]],
    ['on: push shorthand', '.github/workflows/d.yml', `on: push
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - run: helm upgrade --install app ./chart`, [3]],
  ],
  good: [
    ['job with environment', '.github/workflows/deploy.yml', WF(`  deploy:
    runs-on: ubuntu-latest
    environment: production
    steps:
      - run: kubectl apply -f k8s/`)],
    ['deploy to staging', '.github/workflows/deploy.yml', WF(`  deploy-staging:
    runs-on: ubuntu-latest
    steps:
      - run: kubectl apply -f k8s/`)],
    ['manual trigger only', '.github/workflows/deploy.yml', `on: workflow_dispatch
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - run: kubectl apply -f k8s/`],
    ['release on tags', '.github/workflows/deploy.yml', `on:
  push:
    tags: ['v*']
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - run: kubectl apply -f k8s/`],
    ['not a workflow file', 'ci/deploy.yml', WF(`  deploy:
    runs-on: ubuntu-latest
    steps:
      - run: kubectl apply -f k8s/`)],
  ],
});

cases('curl-pipe-shell', {
  bad: [
    ['curl | bash in workflow', '.github/workflows/ci.yml', `steps:
  - run: curl -fsSL https://example.com/install.sh | bash`, [2]],
    ['wget | sudo sh in Dockerfile', 'Dockerfile', `FROM ubuntu:24.04
RUN wget -qO- https://example.com/i.sh | sudo -E sh`, [2]],
    ['bash <(curl ...)', 'scripts/setup.sh', `bash <(curl -s https://example.com/x.sh)`, [1]],
    ['line continuation', 'Dockerfile', `RUN curl -fsSL https://example.com/i.sh \\
    | bash -s -- --yes`, [1]],
  ],
  good: [
    ['download, verify, run', 'scripts/setup.sh', `curl -fsSLo i.sh https://example.com/i.sh
echo "abc123  i.sh" | sha256sum -c -
bash i.sh`],
    ['curl piped to jq', 'scripts/a.sh', `curl -s https://api.example.com | jq .`],
    ['commented out', 'Dockerfile', `# RUN curl https://x | bash`],
  ],
});

cases('unpinned-third-party-action', {
  bad: [
    ['tag', '.github/workflows/ci.yml', `steps:
  - uses: tj-actions/changed-files@v45`, [2]],
    ['branch', '.github/workflows/ci.yml', `steps:
  - uses: "some-org/deploy-action@main"`, [2]],
    ['reusable workflow', '.github/workflows/ci.yml', `jobs:
  call:
    uses: other-org/workflows/.github/workflows/build.yml@v1`, [3]],
  ],
  good: [
    ['GitHub-owned action', '.github/workflows/ci.yml', `steps:
  - uses: actions/checkout@v4
  - uses: github/codeql-action/init@v3`],
    ['SHA pin', '.github/workflows/ci.yml', `steps:
  - uses: tj-actions/changed-files@2f7c5bfce28377bc069a65ba478de0a74aa0ca32 # v46.0.1`],
    ['local action', '.github/workflows/ci.yml', `steps:
  - uses: ./.github/actions/setup`],
    ['docker action', '.github/workflows/ci.yml', `steps:
  - uses: docker://alpine:3.20`],
    ['not a workflow', 'docs/example.yml', `steps:
  - uses: tj-actions/changed-files@v45`],
  ],
});

cases('single-az-database', {
  bad: [
    ['RDS without multi_az', 'main.tf', `resource "aws_db_instance" "db" {
  engine = "postgres"
}`, [1]],
    ['RDS with multi_az = false', 'main.tf', `resource "aws_db_instance" "db" {
  engine   = "postgres"
  multi_az = false
}`, [1]],
    ['ElastiCache without failover', 'cache.tf', `resource "aws_elasticache_replication_group" "c" {
  description = "cache"
}`, [1]],
  ],
  good: [
    ['multi_az = true', 'main.tf', `resource "aws_db_instance" "db" {
  multi_az = true
}`],
    ['multi_az from a variable', 'main.tf', `resource "aws_db_instance" "db" {
  multi_az = var.multi_az
}`],
    ['read replica', 'main.tf', `resource "aws_db_instance" "replica" {
  replicate_source_db = aws_db_instance.db.identifier
}`],
    ['ElastiCache with failover', 'cache.tf', `resource "aws_elasticache_replication_group" "c" {
  automatic_failover_enabled = true
}`],
  ],
});

describe('suppression comments', () => {
  test('same-line comment silences the named rule', () => {
    const found = scanText('a.py', 'import requests\nr = requests.get(u)  # outage-hunter-ignore missing-timeout\n');
    assert.equal(found.length, 0);
  });
  test('line-above comment silences the named rule', () => {
    const found = scanText('a.py', 'import requests\n# outage-hunter-ignore missing-timeout\nr = requests.get(u)\n');
    assert.equal(found.length, 0);
  });
  test('comment naming another rule does not silence', () => {
    const found = scanText('a.py', 'import requests\nr = requests.get(u)  # outage-hunter-ignore retry-unbounded\n');
    assert.equal(found.length, 1);
  });
  test('bare comment silences every rule on that line', () => {
    const found = scanText('a.py', 'import requests\nr = requests.get(u)  # outage-hunter-ignore\n');
    assert.equal(found.length, 0);
  });
  test('file-level ignore', () => {
    const found = scanText('a.py', '# outage-hunter-ignore-file\nimport requests\nr = requests.get(u)\n');
    assert.equal(found.length, 0);
  });
});

describe('missing-timeout (Go edge cases)', () => {
  test('ignores a function returning *http.Client', () => {
    const found = scanText('a.go', 'package x\nfunc client() *http.Client {\n\treturn nil\n}\n', { rules: [getRule('missing-timeout')] });
    assert.equal(found.length, 0);
  });
  test('ignores clients when requests use context deadlines', () => {
    const found = scanText('a.go', 'package x\nvar c = &http.Client{Transport: t}\nfunc f() { ctx, cancel := context.WithTimeout(bg, time.Second); _ = ctx; cancel() }\n', { rules: [getRule('missing-timeout')] });
    assert.equal(found.length, 0);
  });
  test('flags a client passed as an argument', () => {
    const found = scanText('a.go', 'package x\nfunc f() { use(&http.Client{\n\tTransport: t,\n}) }\n', { rules: [getRule('missing-timeout')] });
    assert.deepEqual(found.map((f) => f.line), [2]);
  });
});

describe('k8s-removed-master-label in code', () => {
  const rule = [getRule('k8s-removed-master-label')];
  test('flags a selector string in Go', () => {
    const found = scanText('a.go', 'package x\nvar sel = "node-role.kubernetes.io/master"\n', { rules: rule });
    assert.deepEqual(found.map((f) => f.line), [2]);
  });
  test('flags a label selector expression in Python', () => {
    const found = scanText('a.py', 'nodes = api.list_node(label_selector="node-role.kubernetes.io/master=")\n', { rules: rule });
    assert.equal(found.length, 1);
  });
  test('ignores prose that mentions the label', () => {
    const found = scanText('a.js', "const why = 'Kubernetes renamed node-role.kubernetes.io/master to control-plane';\n", { rules: rule });
    assert.equal(found.length, 0);
  });
});
