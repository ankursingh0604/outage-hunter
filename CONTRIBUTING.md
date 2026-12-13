# Contributing

Thanks for helping. OutageHunter only works if people trust every finding, so the bar for
new rules is: **a real public postmortem, a precise pattern, and tests that prove both
the hit and the miss.**

## Set up

```sh
git clone https://github.com/ankursingh0604/outage-hunter && cd outage-hunter
npm test          # no install step: there are no dependencies
npm run lint
```

Node.js 18 or newer. Everything runs on Linux, macOS and Windows.

## Add an incident

1. Read the postmortem yourself, at the source. A company's own write-up is best; a news
   article alone is not enough.
2. Add an entry to [`data/incidents.json`](data/incidents.json):
   - `summary`: two or three sentences **in your own words**. Do not paste text from the
     postmortem.
   - `evidence`: short notes on what the source says that supports each claim, so a
     reviewer can check it quickly.
   - `verified`: today's date.
   - If the site blocks automated readers, say in `evidence` how you checked it.
3. Never add an incident you have not read. One wrong citation can sink the project's
   credibility.

## Add a rule

1. Create or extend a file in [`src/rules/`](src/rules/). A rule is an object with `id`,
   `title`, `severity`, `category`, `languages`, `incidents`, `why`, `fix` and `check(ctx)`.
   `check` returns `{ offset | line, message, severity? }` items. `ctx` gives you the file's
   text, a comment-masked copy (`ctx.code`), its lines and, for YAML, parsed documents.
2. Register it in [`src/rules/index.js`](src/rules/index.js).
3. Add cases to [`test/rules.test.js`](test/rules.test.js): at least three it must flag and
   three look-alikes it must ignore (comments, safe variants, test code).
4. Run it on a few large real repositories and read every finding. If more than about one
   in ten is a false positive, narrow the rule.
5. Run `npm run docs` to regenerate `docs/RULES.md`, the Hall of Fame, the skills'
   incident catalog and the README table, then `npm test`.

## Improve a skill

Skills live in [`skills/`](skills/), one folder per outage class, in the
[Agent Skills](https://agentskills.io) format. Keep them specific: search hints, how to
confirm, how to fix, and which incident ids to cite. Skills may only link to incidents in
the catalog (a test checks this).

## Pull requests

- One rule or one fix per PR.
- `npm test`, `npm run lint` and `npm run check-docs` must pass.
- Describe the real-world false-positive check you did.
