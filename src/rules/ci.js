import { offsetOf } from '../yamlutil.js';
import { matchBracket } from '../text.js';

export const isWorkflow = (relPath) => /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/i.test(relPath);
const isActionFile = (relPath) => /(^|\/)action\.ya?ml$/i.test(relPath);
const TRUSTED_OWNERS = new Set(['actions', 'github']);

export const unpinnedAction = {
  id: 'unpinned-third-party-action',
  title: 'Third-party GitHub Action pinned to a movable tag',
  severity: 'medium',
  category: 'Single points of failure',
  languages: ['yaml'],
  incidents: ['tj-actions-2025-03'],
  appliesTo: (ctx) => isWorkflow(ctx.relPath) || isActionFile(ctx.relPath),
  why: 'A tag like @v4 is just a pointer the action\'s owner (or anyone who steals their token) can move. In March 2025 attackers moved the version tags of tj-actions/changed-files to a malicious commit, and every workflow that used those tags ran it and leaked CI secrets into logs.',
  fix: 'Pin third-party actions to a full 40-character commit SHA and keep the version in a comment (uses: owner/action@<sha> # v4.1.0). Let Dependabot or Renovate update the SHA.',
  check(ctx) {
    const out = [];
    const lines = ctx.codeLines;
    for (let i = 0; i < lines.length; i++) {
      const m = /^\s*-?\s*uses\s*:\s*['"]?([^'"\s#]+)/.exec(lines[i]);
      if (!m) continue;
      const ref = m[1];
      if (ref.startsWith('./') || ref.startsWith('docker://')) continue;
      const at = ref.lastIndexOf('@');
      if (at === -1) continue;
      const owner = ref.slice(0, ref.indexOf('/')).toLowerCase();
      const version = ref.slice(at + 1);
      if (TRUSTED_OWNERS.has(owner)) continue;
      if (/^[0-9a-f]{40}$/i.test(version)) continue;
      out.push({ line: i + 1, message: `${ref.slice(0, at)} is pinned to "${version}", a tag or branch its owner can move. Pin it to a commit SHA.` });
    }
    return out;
  },
};

function joinContinuations(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let text = lines[i];
    const start = i;
    while (/\\\s*$/.test(text) && i + 1 < lines.length) {
      text = text.replace(/\\\s*$/, ' ') + lines[++i].trim();
    }
    out.push({ line: start + 1, text });
  }
  return out;
}

export const curlPipeShell = {
  id: 'curl-pipe-shell',
  title: 'Pipes a downloaded script straight into a shell',
  severity: 'medium',
  category: 'Single points of failure',
  languages: ['yaml', 'shell', 'dockerfile'],
  incidents: ['codecov-2021-04'],
  why: 'curl ... | bash runs whatever the remote host serves at that moment, with your CI secrets in the environment. In 2021 an attacker modified Codecov\'s Bash Uploader at its download location, and CI pipelines that fetched and ran it executed the attacker\'s version. It also makes every build depend on one remote host being up.',
  fix: 'Download to a file, verify a pinned SHA-256 checksum or signature, then run it. Better, vendor the script or install a pinned, signed release.',
  check(ctx) {
    const out = [];
    const pipe = /\b(curl|wget)\b[^|;&\n]*\|\s*(sudo\s+(-\S+\s+)*)?(env\s+(\S+=\S+\s+)*)?(ba|z|k|da)?sh\b/;
    const subst = /\b(ba|z)?sh\s+(-c\s+)?["']?\$\(\s*(curl|wget)\b|\b(ba|z)?sh\s+<\(\s*(curl|wget)\b/;
    for (const { line, text } of joinContinuations(ctx.codeLines)) {
      const m = pipe.exec(text) || subst.exec(text);
      if (!m) continue;
      out.push({ line, message: 'Downloads a script and pipes it into a shell without verifying it.' });
    }
    return out;
  },
};

const DEPLOY_RUN = /\b(kubectl\s+(apply|replace|rollout\s+restart|set\s+image)|helm\s+(upgrade|install)|terraform\s+apply|tofu\s+apply|pulumi\s+up|(serverless|sls)\s+deploy|cdk\s+deploy|aws\s+ecs\s+update-service|aws\s+lambda\s+update-function-code|gcloud\s+(run|app|functions)\s+deploy|fly(ctl)?\s+deploy|vercel\s+[^\n]*--prod|netlify\s+deploy\s+[^\n]*--prod|eb\s+deploy|az\s+webapp\s+deploy|wrangler\s+(deploy|publish)|kustomize\s+build[^\n]*\|\s*kubectl\s+apply)/i;
const DEPLOY_USES = /^(aws-actions\/amazon-ecs-deploy-task-definition|google-github-actions\/deploy-(cloudrun|appengine|cloud-functions)|azure\/(webapps-deploy|k8s-deploy|functions-action)|superfly\/flyctl-actions|cloudflare\/wrangler-action|appleboy\/ssh-action)\b/i;
const NON_PROD = /\b(staging|stage|dev|develop|preview|canary|sandbox|qa|test)\b/i;

function pushesToBranches(on) {
  if (on == null) return false;
  if (typeof on === 'string') return on === 'push';
  if (Array.isArray(on)) return on.includes('push');
  if (typeof on === 'object' && 'push' in on) {
    const push = on.push;
    if (!push || typeof push !== 'object') return true;
    if (push.tags && !push.branches) return false;
    return true;
  }
  return false;
}

export const deployWithoutGate = {
  id: 'deploy-without-staged-rollout',
  title: 'Deploys to production on every push with no gate',
  severity: 'medium',
  category: 'Config pushes without staged rollout',
  languages: ['yaml'],
  incidents: ['cloudflare-2019-07-02', 'crowdstrike-2024-07-19', 'gcp-2025-06-12'],
  appliesTo: (ctx) => isWorkflow(ctx.relPath),
  why: 'Pushing a change everywhere at once means a bad change hits everyone at once. Cloudflare\'s 2019 outage (a WAF rule pushed globally without a staged rollout), CrowdStrike\'s 2024 content update and Google Cloud\'s 2025 policy change all reached the whole fleet before anyone could stop them. A workflow that deploys every push straight to production with no environment gate has the same shape.',
  fix: 'Deploy through a GitHub environment with required reviewers or a wait timer, roll out to a canary or one region first, watch error rates, and keep a one-command rollback. Put risky config behind a feature flag.',
  check(ctx) {
    const out = [];
    for (const { doc, value } of ctx.yaml()) {
      if (!value || typeof value !== 'object' || !value.jobs) continue;
      const on = value.on ?? value.true; // YAML 1.1 parsers read "on" as true
      if (!pushesToBranches(on)) continue;
      for (const [jobName, job] of Object.entries(value.jobs)) {
        if (!job || typeof job !== 'object' || job.environment) continue;
        if (NON_PROD.test(jobName) || NON_PROD.test(String(job.name || ''))) continue;
        const steps = Array.isArray(job.steps) ? job.steps : [];
        const deploy = steps.find((s) => s && ((typeof s.run === 'string' && DEPLOY_RUN.test(s.run) && !NON_PROD.test(s.run))
          || (typeof s.uses === 'string' && DEPLOY_USES.test(s.uses))));
        if (!deploy) continue;
        const what = typeof deploy.run === 'string' ? (deploy.run.match(DEPLOY_RUN) || [''])[0].trim() : deploy.uses.split('@')[0];
        out.push({
          offset: offsetOf(doc, ['jobs', jobName]),
          message: `Job "${jobName}" runs "${what}" on every push with no environment gate (approval or wait timer) and no canary stage.`,
        });
      }
    }
    return out;
  },
};

export const singleAzDatabase = {
  id: 'single-az-database',
  title: 'Production database in a single availability zone',
  severity: 'medium',
  category: 'Single points of failure',
  languages: ['terraform'],
  incidents: ['aws-2019-08-23'],
  why: 'Availability zones fail on their own: power, cooling and network faults take out one zone at a time. In August 2019 a cooling failure overheated servers in part of a single Tokyo zone. AWS reported that customers running across multiple zones kept their applications available; single-zone databases went down with the zone.',
  fix: 'Set multi_az = true on aws_db_instance (or use Aurora with replicas in two zones), and automatic_failover_enabled = true with replicas on ElastiCache replication groups. Test failover.',
  check(ctx) {
    const out = [];
    const code = ctx.code;
    const re = /\bresource\s+"(aws_db_instance|aws_elasticache_replication_group)"\s+"([\w-]+)"\s*\{/g;
    let m;
    while ((m = re.exec(code))) {
      const open = m.index + m[0].length - 1;
      const close = matchBracket(code, open);
      if (close === -1) continue;
      const body = code.slice(open, close);
      if (m[1] === 'aws_db_instance') {
        if (/\bmulti_az\s*=\s*(?!false\b)\S/.test(body)) continue; // true or a variable we cannot evaluate
        if (/\breplicate_source_db\s*=/.test(body)) continue;
        out.push({ offset: m.index, message: `aws_db_instance "${m[2]}" has no multi_az = true, so losing one availability zone takes the database down.` });
      } else {
        if (/\bautomatic_failover_enabled\s*=\s*(?!false\b)\S/.test(body)) continue;
        out.push({ offset: m.index, message: `aws_elasticache_replication_group "${m[2]}" has no automatic failover, so losing the primary's zone takes the cache down.` });
      }
    }
    return out;
  },
};
