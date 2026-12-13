# Changelog

## 0.1.0 (unreleased)

First release.

- Rules engine with 15 rules across retry storms, missing timeouts, runaway regex, config
  pushes, risky migrations, time bombs, Kubernetes failure modes and single points of
  failure. Every rule cites at least one verified public postmortem (17 incidents).
- Output as text, JSON, SARIF 2.1.0, Markdown and a one-page HTML near-miss report.
- 10 agent skills in the Agent Skills format, a Claude Code plugin and marketplace.
- GitHub Action with job summary and SARIF output.
- Zero runtime dependencies; Node.js 18+ on Linux, macOS and Windows.
