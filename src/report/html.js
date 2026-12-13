import { incidentLabel, formatDate } from '../incidents.js';
import { summarize } from './text.js';
import { VERSION, REPO_URL } from '../version.js';

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const safeUrl = (u) => (/^https:\/\//.test(u) ? esc(u) : '#');

export function toHTML(result, { title = 'OutageHunter near-miss report', project = '' } = {}) {
  const counts = summarize(result.findings);
  const today = new Date().toISOString().slice(0, 10);
  const verdict = result.findings.length === 0
    ? 'No known outage patterns found.'
    : `${result.findings.length} pattern${result.findings.length === 1 ? '' : 's'} behind real outages at other companies.`;

  const cards = result.findings.map((f, n) => {
    const incidents = f.incidents.map((i) => `
        <a class="incident" href="${safeUrl(i.url)}" target="_blank" rel="noopener noreferrer">
          <div class="incident-head"><span class="company">${esc(i.company)}</span><span class="date">${esc(formatDate(i.date))}</span></div>
          <div class="incident-title">${esc(i.title)}</div>
          <p>${esc(i.summary)}</p>
          <span class="read">Read the postmortem &rarr;</span>
        </a>`).join('');
    return `
    <article class="finding sev-${esc(f.severity)}" id="f${n + 1}">
      <header>
        <span class="pill">${esc(f.severity.toUpperCase())}</span>
        <code class="where">${esc(f.file)}:${f.line}</code>
        <span class="rule">${esc(f.ruleId)}</span>
      </header>
      <h2>${esc(f.message)}</h2>
      ${f.snippet ? `<pre><code>${esc(f.snippet)}</code></pre>` : ''}
      <div class="label">Same pattern as</div>
      <div class="incidents">${incidents}</div>
      <div class="fix"><strong>Fix.</strong> ${esc(f.fix)}</div>
    </article>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root {
    --paper: #fbf8f3; --ink: #1d1b18; --muted: #6b655c; --line: #e4ddd1;
    --high: #c2321f; --medium: #b86e00; --low: #2f5f8f; --card: #ffffff;
  }
  @media (prefers-color-scheme: dark) {
    :root { --paper: #15130f; --ink: #f1ece4; --muted: #a39b8f; --line: #2c2822; --card: #1d1a16; --high: #ff6a55; --medium: #f0a640; --low: #7fb0e0; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 16px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 920px; margin: 0 auto; padding: 48px 24px 80px; }
  .stamp { display: inline-block; border: 2px solid var(--high); color: var(--high); padding: 4px 10px; font: 700 13px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: .14em; transform: rotate(-2deg); border-radius: 3px; }
  h1 { font-size: 34px; line-height: 1.15; margin: 18px 0 6px; letter-spacing: -.01em; }
  .meta { color: var(--muted); font-size: 14px; margin: 0 0 28px; }
  .tally { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 36px; }
  .tally div { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px 18px; min-width: 120px; }
  .tally b { display: block; font-size: 28px; line-height: 1.1; }
  .tally .h b { color: var(--high); } .tally .m b { color: var(--medium); } .tally .l b { color: var(--low); }
  .tally span { color: var(--muted); font-size: 13px; text-transform: uppercase; letter-spacing: .08em; }
  .finding { background: var(--card); border: 1px solid var(--line); border-left: 5px solid var(--sev); border-radius: 10px; padding: 22px 24px; margin: 0 0 22px; }
  .sev-high { --sev: var(--high); } .sev-medium { --sev: var(--medium); } .sev-low { --sev: var(--low); }
  .finding header { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .pill { background: var(--sev); color: #fff; font: 700 11px/1 ui-monospace, Menlo, Consolas, monospace; letter-spacing: .1em; padding: 5px 8px; border-radius: 4px; }
  .where { font: 600 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .rule { color: var(--muted); font: 13px ui-monospace, Menlo, Consolas, monospace; margin-left: auto; }
  .finding h2 { font-size: 18px; line-height: 1.4; margin: 12px 0; font-weight: 600; }
  pre { background: rgba(127,127,127,.09); border-radius: 6px; padding: 10px 12px; overflow-x: auto; font-size: 13px; margin: 0 0 14px; }
  .label { color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: .1em; margin: 6px 0 8px; }
  .incidents { display: grid; gap: 10px; }
  .incident { display: block; text-decoration: none; color: inherit; border: 1px dashed var(--line); border-radius: 8px; padding: 12px 14px; }
  .incident:hover { border-color: var(--sev); }
  .incident-head { display: flex; justify-content: space-between; gap: 8px; font-weight: 700; }
  .date { color: var(--muted); font-weight: 500; font-size: 14px; }
  .incident-title { font-size: 14px; color: var(--muted); margin: 2px 0 6px; }
  .incident p { margin: 0 0 6px; font-size: 14.5px; }
  .read { color: var(--sev); font-size: 13px; font-weight: 600; }
  .fix { margin-top: 14px; font-size: 15px; }
  .clean { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 28px; font-size: 18px; }
  footer { color: var(--muted); font-size: 13px; margin-top: 40px; border-top: 1px solid var(--line); padding-top: 16px; }
  footer a { color: inherit; }
  @media print { body { background: #fff; } .finding { break-inside: avoid; } }
</style>
</head>
<body>
<main>
  <span class="stamp">NEAR-MISS REPORT</span>
  <h1>${esc(verdict)}</h1>
  <p class="meta">${project ? `${esc(project)} &middot; ` : ''}${result.filesScanned} files scanned &middot; ${today} &middot; OutageHunter ${esc(VERSION)}</p>
  <section class="tally">
    <div class="h"><b>${counts.high}</b><span>High</span></div>
    <div class="m"><b>${counts.medium}</b><span>Medium</span></div>
    <div class="l"><b>${counts.low}</b><span>Low</span></div>
  </section>
  ${result.findings.length ? cards : '<div class="clean">Nothing here matches a pattern from a public postmortem. That is not proof of safety, but it is a good sign.</div>'}
  <footer>
    Every finding links to the public postmortem of a real outage with the same pattern. Summaries are paraphrased; read the source for details.
    Generated by <a href="${safeUrl(REPO_URL || 'https://www.npmjs.com/package/outage-hunter')}">OutageHunter</a>.
  </footer>
</main>
</body>
</html>
`;
}

export { incidentLabel };
