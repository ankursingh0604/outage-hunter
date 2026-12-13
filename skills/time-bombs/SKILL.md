---
name: time-bombs
description: Find date and time code that breaks on specific days - leap-day year arithmetic, durations measured with the wall clock (leap seconds, clock jumps), hardcoded years and expiry dates, and certificates or tokens that will expire unmonitored. Use when reviewing date math, billing and renewal logic, certificate or token handling, timeouts and rate limiters.
---

# Time bombs

Some bugs wait for a specific day: February 29, a leap second, a clock
correction, the day a hardcoded certificate or year runs out. They pass every
test until that day, then fail everywhere at once.

## Real incidents

- **Microsoft Azure, Feb 29, 2012.** Certificate creation computed "valid to"
  by adding one to the current year, which produced February 29, 2013, an
  invalid date, and the failure spread.
  [Postmortem](https://azure.microsoft.com/en-us/blog/summary-of-windows-azure-service-disruption-on-feb-29th-2012/)
- **Cloudflare, Jan 1, 2017.** During a leap second the wall clock stepped
  backwards, a round-trip time came out negative, and the DNS service panicked
  when it passed that value to a function that rejects negative input.
  [Postmortem](https://blog.cloudflare.com/how-and-why-the-leap-second-affected-cloudflare-dns/)

## What to look for

- Year arithmetic that keeps month and day: Python `d.replace(year=d.year + 1)`
  (raises ValueError on Feb 29), JavaScript `setFullYear(getFullYear() + 1)`
  and `new Date(y + 1, m, d)` (silently becomes March 1), Go
  `time.Date(t.Year()+1, t.Month(), t.Day(), ...)`.
- `day = 365` or `86400 * 365` used as "one year"; `month + 1` without
  wrapping December; "last day of month" computed as day 30 or 31.
- Durations from the wall clock: Python `time.time() - start`, Go
  `time.Now().Unix() - start`, Java `System.currentTimeMillis()` differences
  used for timeouts or rate limits. Use a monotonic clock.
- Hardcoded years, dates and expiries: `2026` in comparisons, certificates or
  tokens committed with a fixed `notAfter`, cron jobs that assume 28-31 days.
- Local time where UTC was meant: scheduling across DST changes.

## How to confirm

- Check whether the value is only displayed or logged (low risk) or drives
  logic such as billing, expiry, cache TTLs or timeouts (real risk).
- Write the failing input down: "2024-02-29 + 1 year" or "clock steps back 1s".

## How to fix

Use calendar-aware libraries (`dateutil.relativedelta`, date-fns `addYears`,
Temporal, Go `AddDate`) and decide what Feb 29 + 1 year means for the business.
Measure durations with `time.monotonic()`, `performance.now()`, Go
`time.Since`. Clamp negative durations to zero. Monitor certificate expiry.
Add tests that run on 2024-02-29, 2024-12-31 and across a DST change.

## Report

Use rule ids `leap-day-year-arithmetic` (cite `azure-2012-02-29`) and
`wall-clock-duration` (cite `cloudflare-2017-01-01`).
