---
name: outage-hunter
description: Scan a repository for the code and config patterns that caused real public outages (retry storms, missing timeouts, risky migrations, leap-day bugs, Kubernetes and CI failure modes) and write a near-miss report where every finding cites a real postmortem. Use when the user asks for an outage hunt, a premortem, a reliability or production-readiness review, or "what could take us down".
---

# OutageHunter

You are running a premortem: before this code has an outage, find the patterns
that already caused someone else's. Every finding you report must cite a real,
public postmortem from `references/incidents.md`. Never cite anything else, and
never invent, guess or "remember" an incident, date, company or URL. If no
incident in the catalog fits, the pattern is out of scope; leave it out.

## Steps

1. **Scope.** Scan the paths the user named, or the repository root. Skip
   vendored code, generated code, `node_modules`, build output and tests unless
   the user asks for them.

2. **Run the rules engine first, if you can.** It is fast, free and needs no AI:

   ```sh
   outage-hunter scan . --format json --fail-on none > outage-hunter-cli.json
   ```

   The `outage-hunter` command is on your PATH when this skill was installed as
   a Claude Code plugin. Otherwise use `npx --yes outage-hunter` (Node.js 18+).
   If neither works (offline, no Node.js), continue without it.
   Treat its findings as candidates: confirm each one in context in step 4,
   and drop any you judge to be a false positive.

3. **Hunt by outage class.** Go through each class below. When the matching
   skill is installed, follow it; it has the search hints, confirmation steps
   and fixes. Otherwise use the one-line checklist.

   | Class | Skill | Look for |
   | --- | --- | --- |
   | Retry storms | `retry-storms` | Retries with no jitter, no attempt limit, or at several layers at once |
   | Missing timeouts | `missing-timeouts` | Network and database calls that can wait forever |
   | Runaway regex | `runaway-regex` | Nested quantifiers and adjacent wildcards on untrusted input |
   | Config pushes | `config-push-safety` | Changes that reach every server at once with no canary or flag |
   | Risky migrations | `risky-migrations` | Locks on busy tables, 32-bit IDs, unsafe column changes |
   | Time bombs | `time-bombs` | Leap-day arithmetic, wall-clock durations, hardcoded expiries |
   | Kubernetes | `kubernetes-failure-modes` | Retired node labels, no memory limits, shared liveness/readiness probes |
   | Single points of failure | `single-points-of-failure` | `curl \| bash`, movable action tags, single-zone databases |
   | Cache stampedes | `cache-stampedes` | Cold-cache refills with no request coalescing, synchronized TTLs |

4. **Confirm before you report.** Open the code around every candidate. Report
   it only when you can explain, in one sentence, how it fails in production.
   Prefer five solid findings over twenty maybes. Drop anything in test code,
   examples or dead code. Rate severity honestly:
   - **high**: will plausibly cause or prolong an outage under normal failure
     conditions (a dependency blip, a deploy, a leap day).
   - **medium**: risky under load or at scale, or a missing safety net.
   - **low**: worth fixing, unlikely to page anyone.

5. **Write the findings file** `outage-hunter-findings.json`:

   ```json
   {
     "findings": [
       {
         "file": "api/client.ts",
         "line": 42,
         "severity": "high",
         "ruleId": "retry-without-jitter",
         "message": "Retries 5 times with a fixed 1s delay and no jitter.",
         "fix": "Exponential backoff with full jitter, max 3 attempts, shared retry budget.",
         "incidents": ["gcp-2025-06-12"]
       }
     ]
   }
   ```

   `incidents` holds ids from `references/incidents.md`. Use a rule id from the
   catalog when one fits, otherwise a short kebab-case id of your own.

6. **Render the report**, if the CLI is available:

   ```sh
   outage-hunter render outage-hunter-findings.json -o outage-hunter-report.html
   ```

   The renderer refuses any citation that is not in the verified catalog. If it
   refuses one, fix your findings file; do not work around it. Without the CLI,
   write `outage-hunter-report.md` with the same content.

7. **Reply** with the top findings, most severe first, in this shape:

   > **HIGH** `api/client.ts:42`: retries 5 times with a fixed 1s delay and no
   > jitter. Same pattern as Google Cloud's June 12, 2025 outage
   > ([postmortem](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW)).
   > Fix: exponential backoff with full jitter and a retry budget.

   End with the report path and the count by severity. Offer to fix the
   findings; do not change code unless the user asks.

## Rules for citations

- Quote nothing longer than a short phrase from a postmortem. Paraphrase.
- Say "same pattern as", never "this will cause the same outage".
- Describe each incident only as `references/incidents.md` describes it.
