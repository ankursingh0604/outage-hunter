---
name: cache-stampedes
description: Find caching code where a cold or flushed cache sends a flood of requests to the database at once - cache-aside reads with no request coalescing, synchronized TTLs, cache keys that fan out to many shards, and deploys that restart every cache node together. Use when reviewing Redis or memcached usage, cache-aside helpers, CDN or in-process caches.
---

# Cache stampedes

A cache hides how much load the database would really get. When entries
expire together, a cache node is replaced, or a deploy flushes everything,
every request misses at once and goes to the database. If one miss costs more
than one query, load grows faster than the miss rate.

## Real incident

- **Slack, Feb 22, 2022.** Cache nodes were replaced with empty ones. Because
  one miss meant querying every database shard, database load grew
  superlinearly with the miss rate; automated retries added more, and at peak
  traffic the system tipped into a cascading failure.
  [Postmortem](https://slack.engineering/slacks-incident-on-2-22-22/)

## What to look for

- Cache-aside reads (`get` → miss → query → `set`) with no request coalescing
  (single-flight, a per-key lock, or "stale while revalidate").
- The same TTL on keys that are written together (for example at deploy or on
  a cron), so they all expire in the same second. Look for constant TTLs with
  no random spread.
- A cache miss that triggers a scatter-gather query across shards or tenants.
- Deploy or restart procedures that recycle every cache node at once, or a
  `FLUSHALL` in a deploy script.
- No fallback when the cache is down: does the code hammer the database, or
  shed load?

## How to confirm

- Check how hot the key is: per-user keys rarely stampede; global or per-team
  keys do.
- Check the cost of a miss: one indexed lookup is cheap; a fan-out query is not.

## How to fix

Coalesce concurrent misses for the same key (Go `singleflight`, a lock with
short TTL, or serve stale while one worker refreshes). Add random jitter to
TTLs. Warm caches before shifting traffic, roll cache nodes one at a time,
and cap database concurrency so a cold cache degrades instead of collapsing.

## Report

Use rule id `cache-stampede` and cite `slack-2022-02-22`. This class has no
rules-engine check; it needs a reviewer who can read the data flow.
