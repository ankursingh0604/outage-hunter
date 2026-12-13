---
name: missing-timeouts
description: Find network, database and lock calls that can wait forever because they have no timeout, so one hung dependency exhausts threads, sockets or connection pools. Use when reviewing HTTP clients, database pools, RPC clients, queue consumers or any outbound call.
---

# Missing timeouts

A call with no timeout can wait forever. When the other side hangs instead of
failing, each stuck call holds a thread, socket or pool slot. Once the pool is
full, healthy requests queue behind the stuck ones and the whole service stops.

## Real incident

- **Val Town.** Deadlocked queries held database connections forever because
  the pool had no query timeouts; the stuck connections filled the pool and
  the service was down for almost seven hours. The fix added timeouts to pool
  queries. [Postmortem](https://blog.val.town/blog/post-mortem-exhausted-host-connection-pool)

## What to look for

- Python `requests.get/post/...(...)` with no `timeout=` (requests waits
  forever by default); `urllib.request.urlopen` with no timeout.
- Go `http.Get`, `http.Post` (use `http.DefaultClient`, no timeout) and
  `&http.Client{}` with no `Timeout` and no per-request `context.WithTimeout`.
- Node `fetch` without `AbortSignal.timeout(...)` in request paths that hold
  resources; `http.request` with no `timeout`; axios instances without `timeout`.
- Database pools with no statement, query or acquire timeout
  (`statement_timeout`, `idle_in_transaction_session_timeout`, `acquireTimeout`,
  `pool_timeout`, `connect_timeout`).
- Lock waits with no timeout (`SELECT ... FOR UPDATE` without `lock_timeout`,
  Redis locks with no TTL).
- Timeouts longer than the caller's timeout: if the load balancer gives up at
  30s but the backend call waits 60s, work continues for nobody.

## How to confirm

- Check for a default set elsewhere: a shared session, an adapter, a client
  factory, a context deadline or an environment-wide default.
- Batch jobs that are expected to run long are not a finding unless they hold
  a shared resource.

## How to fix

Set an explicit timeout on every outbound call, shorter than your own caller's
timeout. Add a database `statement_timeout` and a pool acquire timeout. Pair
timeouts with bounded retries (see `retry-storms`).

## Report

Use rule id `missing-timeout` and cite `valtown-connection-pool`.
