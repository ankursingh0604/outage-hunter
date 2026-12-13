import { incidentLabel } from '../incidents.js';

const CODES = { red: 31, yellow: 33, blue: 34, gray: 90, bold: 1, dim: 2, cyan: 36, green: 32, inverse: 7 };

export function colorizer(enabled) {
  const c = {};
  for (const [name, code] of Object.entries(CODES)) {
    c[name] = enabled ? (s) => `\u001b[${code}m${s}\u001b[0m` : (s) => String(s);
  }
  return c;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function summarize(findings) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity]++;
  return counts;
}

/** Wrap plain text to `width` columns, indenting continuation lines. */
export function wrapText(text, width, indent) {
  const room = Math.max(30, width - indent.length);
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (cur && cur.length + 1 + w.length > room) { lines.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines.map((l) => indent + l).join('\n');
}

export function renderText(result, { color = false, verbose = false, width = 100 } = {}) {
  const pad = '         ';
  const c = colorizer(color);
  const badge = {
    high: (s) => c.bold(c.red(s)),
    medium: (s) => c.bold(c.yellow(s)),
    low: (s) => c.bold(c.blue(s)),
  };
  const out = [];
  const secs = (result.durationMs / 1000).toFixed(2);
  out.push('');
  out.push(`  ${c.bold('OutageHunter')}  ${c.gray(`scanned ${plural(result.filesScanned, 'file')} in ${secs}s`)}`);
  out.push('');
  if (result.findings.length === 0) {
    out.push(`  ${c.green('No known outage patterns found.')}`);
    out.push('');
  }
  for (const f of result.findings) {
    out.push(`  ${badge[f.severity](f.severity.toUpperCase().padEnd(6))} ${c.cyan(`${f.file}:${f.line}`)}  ${c.gray(f.ruleId)}`);
    out.push(wrapText(f.message, width, pad));
    if (verbose && f.snippet) out.push(`         ${c.dim(f.snippet)}`);
    const first = f.incidents[0];
    const moreText = f.incidents.length > 1 && !verbose ? ` (+${f.incidents.length - 1} more)` : '';
    const label = 'Same pattern as';
    let line = wrapText(`${label} ${incidentLabel(first)}: ${first.title}${moreText}`, width, pad);
    line = line.replace(label, c.bold(label));
    if (moreText) line = line.replace(moreText.trim(), c.gray(moreText.trim()));
    out.push(line);
    out.push(`         ${c.gray(first.url)}`);
    if (verbose) {
      for (const extra of f.incidents.slice(1)) {
        out.push(wrapText(`Also ${incidentLabel(extra)}: ${extra.title}`, width, pad).replace('Also', c.bold('Also')));
        out.push(`         ${c.gray(extra.url)}`);
      }
    }
    if (verbose) out.push(wrapText(`Fix: ${f.fix}`, width, pad).replace('Fix:', c.bold('Fix:')));
    out.push('');
  }
  if (result.findings.length) {
    const counts = summarize(result.findings);
    const parts = ['high', 'medium', 'low'].filter((s) => counts[s]).map((s) => badge[s](`${counts[s]} ${s}`));
    out.push(`  ${c.bold(plural(result.findings.length, 'finding'))}: ${parts.join(', ')}`);
    out.push(c.gray(`  Run "outage-hunter explain <rule>" to see why it matters and how to fix it.`));
    out.push(c.gray('  Silence a line with a comment: outage-hunter-ignore <rule>'));
    out.push('');
  }
  for (const e of result.errors || []) out.push(c.yellow(`  warning: ${e.file}: ${e.message}`));
  if ((result.errors || []).length) out.push('');
  return out.join('\n');
}
