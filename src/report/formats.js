import { RULES } from '../rules/index.js';
import { incidentLabel } from '../incidents.js';
import { summarize } from './text.js';
import { VERSION, REPO_URL } from '../version.js';

export function toJSON(result) {
  return JSON.stringify({
    tool: 'outage-hunter',
    version: VERSION,
    filesScanned: result.filesScanned,
    summary: summarize(result.findings),
    findings: result.findings.map((f) => ({
      ruleId: f.ruleId,
      title: f.title,
      category: f.category,
      severity: f.severity,
      file: f.file,
      line: f.line,
      column: f.column,
      message: f.message,
      snippet: f.snippet,
      fix: f.fix,
      incidents: f.incidents.map((i) => ({ id: i.id, company: i.company, date: i.date, title: i.title, url: i.url })),
    })),
    errors: result.errors || [],
  }, null, 2);
}

const SARIF_LEVEL = { high: 'error', medium: 'warning', low: 'note' };

export function toSARIF(result) {
  const usedRules = RULES;
  const index = new Map(usedRules.map((r, i) => [r.id, i]));
  return JSON.stringify({
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'OutageHunter',
          informationUri: REPO_URL,
          version: VERSION,
          rules: usedRules.map((r) => ({
            id: r.id,
            name: r.id.replace(/(^|-)(\w)/g, (_, __, ch) => ch.toUpperCase()),
            shortDescription: { text: r.title },
            fullDescription: { text: r.why },
            help: {
              text: `${r.why}\n\nFix: ${r.fix}\n\nReal incidents:\n${r.incidents.map((id) => `- ${id}`).join('\n')}`,
              markdown: `${r.why}\n\n**Fix:** ${r.fix}`,
            },
            helpUri: `${REPO_URL}/blob/main/docs/RULES.md#${r.id}`,
            defaultConfiguration: { level: SARIF_LEVEL[r.severity] },
            properties: { tags: ['reliability', r.category], 'problem.severity': SARIF_LEVEL[r.severity] === 'note' ? 'recommendation' : SARIF_LEVEL[r.severity] },
          })),
        },
      },
      results: result.findings.map((f) => ({
        ruleId: f.ruleId,
        ruleIndex: index.get(f.ruleId),
        level: SARIF_LEVEL[f.severity],
        message: { text: `${f.message} Same pattern as ${incidentLabel(f.incidents[0])}: ${f.incidents[0].url}` },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: f.file },
            region: { startLine: f.line, startColumn: f.column },
          },
        }],
      })),
    }],
  }, null, 2);
}

export function toMarkdown(result) {
  const counts = summarize(result.findings);
  const lines = [];
  lines.push('## OutageHunter');
  lines.push('');
  if (!result.findings.length) {
    lines.push(`No known outage patterns found in ${result.filesScanned} files.`);
    return lines.join('\n') + '\n';
  }
  lines.push(`Found **${result.findings.length}** outage pattern${result.findings.length === 1 ? '' : 's'} in ${result.filesScanned} files: ${counts.high} high, ${counts.medium} medium, ${counts.low} low.`);
  lines.push('');
  lines.push('| Severity | Where | What | Same pattern as |');
  lines.push('| --- | --- | --- | --- |');
  const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  for (const f of result.findings) {
    const i = f.incidents[0];
    lines.push(`| ${f.severity.toUpperCase()} | \`${esc(f.file)}:${f.line}\` | ${esc(f.message)} | [${esc(incidentLabel(i))}](${i.url}) |`);
  }
  lines.push('');
  return lines.join('\n') + '\n';
}
