<div align="center">

# OutageHunter

**Your repo is about to repeat someone else's outage.**

OutageHunter scans your code and config for the patterns behind real public outages,
and every finding links to the postmortem of a company that already shipped that pattern.

[![CI](https://github.com/ankursingh0604/outage-hunter/actions/workflows/ci.yml/badge.svg)](https://github.com/ankursingh0604/outage-hunter/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/outage-hunter.svg)](https://www.npmjs.com/package/outage-hunter)
[![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<img src="docs/demo.gif" alt="OutageHunter scanning a demo app and finding five high-severity outage patterns, each linked to a real postmortem" width="820">

</div>

```sh
npx outage-hunter scan .
```

No account, no API key, no AI bill. The CLI is a rules engine with zero dependencies that
runs in seconds, even on large monorepos. The agent skills go deeper using the Claude Code, Codex or Cursor
plan you already pay for.

## What it finds

> **HIGH** `api/client.ts:20` Retry loop sleeps a fixed 1000 ms with no backoff and no jitter.
> Same pattern as **Google Cloud, Jun 12, 2025**: restarting tasks had no randomized exponential
> backoff, and the resulting herd effect slowed recovery
> ([postmortem](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW)).

<!-- rules:start -->
| Rule | What it catches | Same pattern as |
| --- | --- | --- |
| [`retry-without-jitter`](docs/RULES.md#retry-without-jitter) | Retries with no jitter | [Google Cloud, Jun 12, 2025](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW), [AWS, Dec 7, 2021](https://aws.amazon.com/message/12721/) |
| [`retry-unbounded`](docs/RULES.md#retry-unbounded) | Retries with no limit | [GitHub, Aug 17, 2026](https://github.blog/news-insights/company-news/the-august-17-outage-and-the-work-ahead/), [Slack, Feb 22, 2022](https://slack.engineering/slacks-incident-on-2-22-22/) |
| [`missing-timeout`](docs/RULES.md#missing-timeout) | Network call with no timeout | [Val Town](https://blog.val.town/blog/post-mortem-exhausted-host-connection-pool) |
| [`regex-catastrophic-backtracking`](docs/RULES.md#regex-catastrophic-backtracking) | Regex that can backtrack catastrophically | [Cloudflare, Jul 2, 2019](https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/) |
| [`deploy-without-staged-rollout`](docs/RULES.md#deploy-without-staged-rollout) | Deploys to production on every push with no gate | [Cloudflare, Jul 2, 2019](https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/), [CrowdStrike, Jul 19, 2024](https://www.crowdstrike.com/en-us/blog/falcon-content-update-preliminary-post-incident-report/), [Google Cloud, Jun 12, 2025](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW) |
| [`migration-lock-risk`](docs/RULES.md#migration-lock-risk) | Postgres migration that can lock a busy table | [GoCardless](https://gocardless.com/blog/zero-downtime-postgres-migrations-the-hard-parts/) |
| [`int-primary-key`](docs/RULES.md#int-primary-key) | 32-bit auto-increment primary key | [Basecamp, Nov 9, 2018](https://signalvnoise.com/svn3/postmortem-on-the-read-only-outage-of-basecamp-on-november-9th-2018/) |
| [`leap-day-year-arithmetic`](docs/RULES.md#leap-day-year-arithmetic) | Adds a year by changing only the year field | [Microsoft Azure, Feb 29, 2012](https://azure.microsoft.com/en-us/blog/summary-of-windows-azure-service-disruption-on-feb-29th-2012/) |
| [`wall-clock-duration`](docs/RULES.md#wall-clock-duration) | Measures elapsed time with the wall clock | [Cloudflare, Jan 1, 2017](https://blog.cloudflare.com/how-and-why-the-leap-second-affected-cloudflare-dns/) |
| [`k8s-removed-master-label`](docs/RULES.md#k8s-removed-master-label) | Selects nodes by the retired "master" label | [Reddit, Mar 14, 2023](https://www.reddit.com/r/RedditEng/comments/11xx5o0/you_broke_reddit_the_piday_outage/) |
| [`k8s-missing-memory-limit`](docs/RULES.md#k8s-missing-memory-limit) | Container with no memory limit | [Blue Matador, Jun 15, 2019](https://bluematador.com/blog/post-mortem-kubernetes-node-oom) |
| [`k8s-liveness-equals-readiness`](docs/RULES.md#k8s-liveness-equals-readiness) | Liveness probe identical to readiness probe | [Zalando (Henning Jacobs), Sep 28, 2019](https://srcco.de/posts/kubernetes-liveness-probes-are-dangerous.html) |
| [`curl-pipe-shell`](docs/RULES.md#curl-pipe-shell) | Pipes a downloaded script straight into a shell | [Codecov, Apr 15, 2021](https://about.codecov.io/apr-2021-post-mortem/) |
| [`unpinned-third-party-action`](docs/RULES.md#unpinned-third-party-action) | Third-party GitHub Action pinned to a movable tag | [tj-actions/changed-files, Mar 14, 2025](https://osv.dev/vulnerability/GHSA-mrrh-fwg8-r2c3) |
| [`single-az-database`](docs/RULES.md#single-az-database) | Production database in a single availability zone | [AWS, Aug 23, 2019](https://aws.amazon.com/message/56489/) |
<!-- rules:end -->

Plus agent-only checks the rules engine can't do alone: retries stacked across layers,
cache stampedes ([Slack, 2022](https://slack.engineering/slacks-incident-on-2-22-22/)),
config systems that push everywhere at once, and more. Browse every cited outage in the
**[Outage Hall of Fame](docs/HALL_OF_FAME.md)**.

## Install

### As a CLI (any project, any CI)

```sh
npx outage-hunter scan .                 # scan the current repo
npx outage-hunter scan . --report        # also write outage-hunter-report.html
npx outage-hunter explain retry-without-jitter
```

Needs Node.js 18 or newer. Scans JavaScript, TypeScript, Python, Go, SQL, Prisma, YAML
(Kubernetes and GitHub Actions), Terraform, Dockerfiles and shell scripts.

### As agent skills (Claude Code, Codex, Cursor, Copilot and others)

```sh
npx skills add ankursingh0604/outage-hunter
```

Then ask your agent: *"Run an outage hunt on this repo"*, or type `/outage-hunter`.

### As a Claude Code plugin

```
/plugin marketplace add ankursingh0604/outage-hunter
/plugin install outage-hunter@outage-hunter
```

Then run `/outage-hunter:outage-hunter`. The plugin also puts the `outage-hunter` CLI on
your agent's PATH, so the skills work offline.

### In GitHub Actions

```yaml
- uses: actions/checkout@v4
- uses: ankursingh0604/outage-hunter@v0   # pin to a commit SHA in production
  with:
    path: .
    fail-on: high        # high, medium, low or none
    sarif: 'true'        # writes outage-hunter.sarif for code scanning
```

The action adds a findings table to the job summary. To show findings inline on pull
requests, upload the SARIF file with `github/codeql-action/upload-sarif`.

## The near-miss report

`--report` (or `--format html`) writes a one-page report you can drop in a PR or a
postmortem review. Every card links to the real incident.

<img src="docs/report.png" alt="OutageHunter near-miss report: a card per finding with the matching real-world outage and a fix" width="720">

## Why every finding cites a real outage

Generic advice ("add timeouts") is easy to ignore. "This is the exact pattern behind
Basecamp's five hours in read-only mode" is not. So OutageHunter holds itself to one rule:

- **Every rule cites at least one public postmortem**, read at the source and summarized in
  our own words in [`data/incidents.json`](data/incidents.json), with notes on what the
  source says.
- **Tests enforce it.** A rule with no incident, a skill that links to an unverified
  incident, or an agent finding that cites an unknown incident all fail
  (`outage-hunter render` refuses them).
- **A weekly job checks that every citation link still loads.**
- We say "same pattern as", never "this will cause the same outage".

## How it compares

| | OutageHunter | Linters and SAST | Runbook and SRE skill packs |
| --- | --- | --- | --- |
| Focus | Patterns that caused real outages | Style, bugs, security | What to do after it breaks |
| Every finding cites a real incident | Yes | No | No |
| Works with no AI and no account | Yes (CLI) | Yes | No |
| Deeper review by your coding agent | Yes (skills) | No | Yes |
| Kubernetes, Terraform, CI, SQL and app code in one pass | Yes | Usually one language | Varies |

## Configuration

Silence one finding with a comment on the same line or the line above:

```python
resp = requests.get(url)  # outage-hunter-ignore missing-timeout
```

Or add `.outage-hunter.json` at the root of the scanned folder:

```json
{
  "ignore": ["scripts/", "**/*.generated.ts"],
  "rules": { "wall-clock-duration": "off", "missing-timeout": "high" }
}
```

Tests, fixtures, `node_modules`, `vendor` and build output are skipped by default
(`--include-tests` to include tests). Run `outage-hunter --help` for every option.
Exit codes: `0` clean, `1` findings at or above `--fail-on` (default `high`), `2` error.

Output formats: `text` (default), `json`, `sarif`, `html`, `markdown`.

## Contributing

The best contribution is a new pattern from a real postmortem. See
[CONTRIBUTING.md](CONTRIBUTING.md); it takes one rule file, one test and one catalog entry.
Found a false positive? [Open an issue](https://github.com/ankursingh0604/outage-hunter/issues/new?template=false-positive.yml),
it's the most useful bug report we get.

## Credits

Built on the work of everyone who writes honest public postmortems, and on
[danluu/post-mortems](https://github.com/danluu/post-mortems) and
[k8s.af](https://k8s.af/), which collect them. Summaries are paraphrased; the linked
postmortems are the authority.

MIT licensed.
