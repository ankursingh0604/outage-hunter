---
name: kubernetes-failure-modes
description: Find Kubernetes manifests, Helm charts and Kustomize overlays with configurations that caused real outages - selectors on the retired node-role.kubernetes.io/master label, containers with no memory limit, and liveness probes that restart every pod when a dependency blips. Use when reviewing Kubernetes YAML, Helm values or cluster upgrades.
---

# Kubernetes failure modes

Kubernetes fails in a few recurring ways: a selector that silently matches
nothing after an upgrade, one pod eating a node's memory, or health checks
that turn a slow dependency into a restart storm.

## Real incidents

- **Reddit, Mar 14, 2023.** After a Kubernetes 1.24 upgrade, Calico route
  reflectors still selected nodes by `node-role.kubernetes.io/master`, which
  no longer matched any node, and Reddit was down for hours.
  [Postmortem](https://www.reddit.com/r/RedditEng/comments/11xx5o0/you_broke_reddit_the_piday_outage/)
- **Blue Matador, Jun 2019.** Nodes ran out of memory and went unhealthy;
  the memory-hungry pods had no requests or limits.
  [Postmortem](https://bluematador.com/blog/post-mortem-kubernetes-node-oom)
- **Zalando (Henning Jacobs), 2019.** Liveness probes that depend on external
  services turn one database hiccup into restarts of every container.
  [Write-up](https://srcco.de/posts/kubernetes-liveness-probes-are-dangerous.html)

## What to look for

- `node-role.kubernetes.io/master` in `nodeSelector`, node affinity,
  `peerSelector`, Calico/BGP config, DaemonSet selectors, Terraform or Helm
  values. Tolerations for only the old taint.
- Containers (including init and sidecar containers) with no
  `resources.limits.memory`; namespaces with no `LimitRange`.
- `livenessProbe` identical to `readinessProbe`, or a liveness endpoint that
  checks the database, cache or downstream services.
- Liveness probes with `initialDelaySeconds` shorter than startup time and no
  `startupProbe`, so slow starts become crash loops.
- `PodDisruptionBudget` with `maxUnavailable: 0` or `minAvailable` equal to
  replicas, which blocks node drains during upgrades.
- Single-replica Deployments for user-facing services.

## How to confirm

- Render Helm charts (`helm template`) before judging; values may set limits.
- A liveness probe with a much higher `failureThreshold` than readiness is
  acceptable.

## How to fix

Select on `node-role.kubernetes.io/control-plane` (and tolerate both taints
during a migration). Set memory requests and limits on every container. Make
liveness a cheap in-process check, keep dependency checks in readiness only,
and add a `startupProbe` for slow starters.

## Report

Use rule ids `k8s-removed-master-label` (cite `reddit-2023-03-14`),
`k8s-missing-memory-limit` (cite `bluematador-2019-06`) and
`k8s-liveness-equals-readiness` (cite `zalando-liveness-probes`).
