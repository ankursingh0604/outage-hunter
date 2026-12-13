---
name: retry-storms
description: Find retry logic that can turn a brief dependency failure into an outage - retries with no jitter, no attempt limit, no backoff, or retries stacked at several layers. Use when reviewing HTTP clients, SDK wrappers, queue consumers, reconnect loops or any code that says retry, attempt or backoff.
---

# Retry storms

When a dependency fails, every client sees the error at the same moment. If
they all wait the same delay, they all come back at the same moment, and the
synchronized wave knocks the recovering service back down. Retries with no
limit keep that extra load going for as long as the failure lasts.

## Real incidents

- **Google Cloud, Jun 12, 2025.** Restarting Service Control tasks had no
  randomized exponential backoff, which created a herd effect on the
  infrastructure they depend on and slowed recovery.
  [Postmortem](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW)
- **AWS, Dec 7, 2021.** A surge of connections and retries overwhelmed
  AWS's internal network devices; a latent issue stopped clients from backing
  off adequately. [Postmortem](https://aws.amazon.com/message/12721/)
- **GitHub, Aug 17, 2026.** A client-side retry loop increased traffic during
  recovery and had to be stopped before traffic could be restored. The first
  remediation was retry limits and retry budgets.
  [Postmortem](https://github.blog/news-insights/company-news/the-august-17-outage-and-the-work-ahead/)
- **Slack, Feb 22, 2022.** Automated retries added load while a cold cache
  overwhelmed the database. [Postmortem](https://slack.engineering/slacks-incident-on-2-22-22/)

## What to look for

Search for: `retry`, `retries`, `attempt`, `backoff`, `sleep(`, `setTimeout(`,
`time.Sleep(`, `@retry`, `Retrying(`, `axiosRetry`, `pRetry`, `Retry(`,
`NewConstantBackOff`, `maxRetries`, `reconnect`.

1. **No jitter.** A loop that sleeps a constant, or `base * 2 ** attempt`,
   with no random component. Library traps:
   - tenacity `wait_fixed` / `wait_exponential` without `wait_random`
   - `backoff` decorators with `jitter=None`
   - urllib3 `Retry(backoff_factor=...)` without `backoff_jitter`
   - axios-retry without `retryDelay` (retries immediately)
   - p-retry without `randomize: true`
   - Go `backoff.NewConstantBackOff`, or `RandomizationFactor = 0`
2. **No limit.** `while True` / `for {}` retry loops without an attempt cap
   or deadline; tenacity or `retrying` `@retry` with no `stop=`; `backoff`
   with neither `max_tries` nor `max_time`; `retries: Infinity`; `forever: true`.
3. **Retries at several layers.** A retrying SDK inside a retrying helper
   inside a retrying job runner multiplies attempts (3 x 3 x 3 = 27 calls per
   user request). Trace one call path from the entry point to the network.
4. **Retrying the wrong errors.** Retrying 4xx validation errors, or
   non-idempotent POSTs without an idempotency key.
5. **No retry budget.** Nothing caps retries as a share of traffic.

## How to confirm

- Make sure it is a retry, not a polling loop. A loop that waits for a job
  to finish is polling; it is fine if it has a deadline.
- Check helpers: `sleep(backoff(attempt))` may already add jitter. Read the
  helper before reporting.
- Honoring a server's `Retry-After` header is correct; do not report it.

## How to fix

Exponential backoff with full jitter: `sleep(random(0, min(cap, base * 2 ** attempt)))`,
at most 3 to 5 attempts, retry only idempotent operations and retryable
errors, retry at one layer only, and track a retry budget (for example, retries
may add at most 10% extra load). See AWS's guide to
[timeouts, retries and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/).

## Report

Use rule ids `retry-without-jitter` (cite `gcp-2025-06-12`, `aws-2021-12-07`)
and `retry-unbounded` (cite `github-2026-08-17`, `slack-2022-02-22`). Use
`retry-amplification` for stacked retries (cite `github-2026-08-17`).
