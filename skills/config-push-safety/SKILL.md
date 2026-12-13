---
name: config-push-safety
description: Find deploy pipelines, config systems and feature rollouts that push a change to every server, region or customer at once with no canary, bake time, feature flag or fast rollback - the pattern behind the Cloudflare 2019, CrowdStrike 2024 and Google Cloud 2025 outages. Use when reviewing CI/CD workflows, deploy scripts, config or rules distribution, or feature flag usage.
---

# Config pushes without a staged rollout

Pushing a change everywhere at once means a bad change hits everyone at once.
Code deploys usually get canaries; config, rules, content and policy updates
often skip them because they "are just data". Most of the largest outages of
the last decade were a global push of something that looked safe.

## Real incidents

- **Cloudflare, Jul 2, 2019.** A WAF rule change was allowed to go globally
  into production without a staged rollout.
  [Postmortem](https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/)
- **CrowdStrike, Jul 19, 2024.** A content update crashed Windows hosts;
  CrowdStrike committed to staggered deployment starting with a canary.
  [Report](https://www.crowdstrike.com/en-us/blog/falcon-content-update-preliminary-post-incident-report/)
- **Google Cloud, Jun 12, 2025.** A policy change replicated to every region
  within seconds and hit a code path with no error handling and no feature
  flag. [Postmortem](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW)

## What to look for

- CI workflows that deploy to production on every push (`kubectl apply`,
  `helm upgrade`, `terraform apply -auto-approve`, `gcloud run deploy`,
  `serverless deploy`, `fly deploy`, cloud deploy actions) with no GitHub
  `environment:` (required reviewers, wait timer) and no canary or staging step.
- Config, rules, allowlists, ML models or feature files distributed to all
  hosts at once by a single job, S3 sync, ConfigMap update or push service.
- New code paths that read new config with no feature flag, no default and no
  validation of the config file's size or shape before it ships.
- Kubernetes Deployments with `maxUnavailable: 100%` or `Recreate` strategy
  for user-facing services; Argo Rollouts or Flagger present but bypassed.
- No rollback path: deploy scripts with no previous-version pin, migrations
  with no down step tied to the deploy.

## How to confirm

- Read the whole pipeline: a later manual approval or a progressive delivery
  tool (Argo Rollouts, Flagger, Spinnaker, LaunchDarkly, cloud deploy
  services with canaries) may already stage the rollout.
- Deploys to staging, preview or dev environments are not findings.

## How to fix

Deploy through a gated environment, roll out to a canary (one host, one
region, 1% of traffic) first, watch error rates for a bake period, then
widen. Validate config before shipping it. Put new behavior behind a flag that
defaults off and can be turned off in seconds. Keep a one-command rollback.

## Report

Use rule id `deploy-without-staged-rollout` and cite `cloudflare-2019-07-02`,
`crowdstrike-2024-07-19` or `gcp-2025-06-12`, whichever matches best.
