---
name: single-points-of-failure
description: Find single points of failure in builds, deploys and infrastructure - CI that pipes remote scripts into a shell, third-party GitHub Actions pinned to movable tags, and production databases or caches in a single availability zone. Use when reviewing CI workflows, Dockerfiles, install scripts or Terraform.
---

# Single points of failure

A build or production system is only as reliable as the one thing it cannot
run without. Remote install scripts, movable action tags and single-zone
databases are each one outage, or one compromised account, away from taking
everything down.

## Real incidents

- **Codecov, Apr 2021.** An attacker modified Codecov's Bash Uploader where it
  was downloaded from, and CI pipelines that fetched and ran it executed the
  attacker's version. [Postmortem](https://about.codecov.io/apr-2021-post-mortem/)
- **tj-actions/changed-files, Mar 2025.** Attackers moved the action's version
  tags to a malicious commit; every workflow using those tags ran it and
  leaked CI secrets into logs. [Advisory](https://osv.dev/vulnerability/GHSA-mrrh-fwg8-r2c3)
- **AWS Tokyo, Aug 23, 2019.** A cooling failure took out servers in part of
  one availability zone; customers running across multiple zones stayed up.
  [Postmortem](https://aws.amazon.com/message/56489/)

## What to look for

- `curl ... | bash`, `wget -O- ... | sh`, `bash <(curl ...)` in workflows,
  Dockerfiles, Makefiles and setup scripts.
- Third-party `uses: owner/action@v1` or `@main` (anything other than a
  40-character commit SHA) outside `actions/*` and `github/*`.
- Builds that download from one host with no mirror or cache (a personal
  bucket, a single GitHub release asset, an unpinned `latest` URL).
- Terraform `aws_db_instance` without `multi_az = true`;
  `aws_elasticache_replication_group` without `automatic_failover_enabled`;
  Auto Scaling groups or node pools in one subnet or zone; one NAT gateway for
  all zones.

## How to confirm

- A download that is checksum-verified or signature-checked before running
  is fine.
- Dev and staging databases in one zone are a cost choice, not a finding.

## How to fix

Download, verify a pinned SHA-256 or signature, then run; or vendor the
script. Pin third-party actions to commit SHAs with the version in a comment
and let Dependabot or Renovate bump them. Run production databases multi-AZ
and test failover.

## Report

Use rule ids `curl-pipe-shell` (cite `codecov-2021-04`),
`unpinned-third-party-action` (cite `tj-actions-2025-03`) and
`single-az-database` (cite `aws-2019-08-23`).
