---
name: runaway-regex
description: Find regular expressions that can backtrack catastrophically (nested quantifiers, adjacent wildcards) and run on untrusted or large input, the bug class behind Cloudflare's 2019 global outage. Use when reviewing validators, parsers, WAF or routing rules, log processing, or any regex in JavaScript, Python, Java, Ruby, .NET or PCRE.
---

# Runaway regex

Backtracking regex engines (JavaScript, Python, Java, Ruby, .NET, PCRE) can take
exponential or polynomial time on inputs that almost match. One request with a
crafted or unlucky string can pin a CPU core; enough of them take a fleet down.
Go's `regexp` and Rust's `regex` use linear-time engines and are not affected.

## Real incident

- **Cloudflare, Jul 2, 2019.** A WAF rule containing a regex ending in
  `.*(?:.*=.*)` backtracked catastrophically and was pushed to every server
  at once, driving CPU to 100% across the network.
  [Postmortem](https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/)

## What to look for

- Nested quantifiers where nothing separates repetitions: `(a+)+`, `(\w+\s?)*`,
  `(.*)*`, `([a-z0-9]+\.?)*@`.
- Unbounded wildcards next to each other: `.*.*`, `.*(?:.*=.*)`, `\S+\S*`.
- Alternations that overlap inside a repeat: `(a|aa)+`, `(\w|\d)+`.
- Any of these applied to request bodies, headers, user-supplied strings,
  log lines or file contents, especially without a length limit.

## How to confirm

- Check the input: a pattern used only on short, trusted constants is low risk.
- Reason about a near-miss input: a long run of characters the inner part
  matches, followed by one that makes the overall match fail.
- In JavaScript, `/(a+)+$/.test("a".repeat(30) + "!")` taking seconds proves it.

## How to fix

Remove the ambiguity (`^\w+(\s\w+)*$` instead of `^(\w+\s?)*$`), use explicit
classes (`[^=]*` instead of `.*`), bound the input length, or use a linear-time
engine (RE2: `re2` for Node, `google-re2` for Python).

## Report

Use rule id `regex-catastrophic-backtracking` and cite `cloudflare-2019-07-02`.
