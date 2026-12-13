import { writeFileSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { scan, UsageError } from './scan.js';
import { RULES, getRule } from './rules/index.js';
import { INCIDENTS, incidentLabel, getIncident } from './incidents.js';
import { renderText, colorizer } from './report/text.js';
import { toJSON, toSARIF, toMarkdown } from './report/formats.js';
import { toHTML } from './report/html.js';
import { VERSION } from './version.js';
import { rank, isSeverity } from './severity.js';

const FORMATS = ['text', 'json', 'sarif', 'html', 'markdown'];
const COMMANDS = ['scan', 'rules', 'explain', 'incidents', 'render', 'help'];

const HELP = `OutageHunter ${VERSION}
Find the code and config patterns behind real public outages. Every finding
cites the postmortem of a company that already shipped that pattern.

Usage
  outage-hunter [scan] [paths...] [options]
  outage-hunter rules                 List every rule
  outage-hunter explain <rule>        Why a rule matters, how to fix it, and its incidents
  outage-hunter incidents             List every cited postmortem
  outage-hunter render <file.json>    Turn findings JSON into html, markdown or text

Options
  -f, --format <fmt>     text (default), json, sarif, html, markdown
  -o, --output <file>    Write the report to a file instead of stdout
      --report [file]    Also write an HTML report (default: outage-hunter-report.html)
      --fail-on <level>  Exit 1 if any finding is at or above: high (default), medium, low, none
      --min-severity <l> Only report findings at or above: low (default), medium, high
      --only <ids>       Run only these rules (comma separated)
      --disable <ids>    Skip these rules (comma separated)
      --config <file>    Config file (default: .outage-hunter.json in the scanned folder)
      --include-tests    Also scan test files and fixtures (skipped by default)
  -v, --verbose          Show the offending line and the fix for each finding
      --no-color         Disable colors (also honors NO_COLOR)
  -q, --quiet            Print nothing; only set the exit code
  -h, --help             Show this help
      --version          Show the version

Silence one finding with a comment on the same line or the line above:
  # outage-hunter-ignore retry-without-jitter

Exit codes: 0 clean, 1 findings at or above --fail-on, 2 usage or runtime error.
`;

export function parseArgs(argv) {
  const opts = { _: [], format: 'text', failOn: 'high', minSeverity: 'low', only: [], disable: [], color: undefined };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let inline;
    if (a.startsWith('--') && a.includes('=')) { [a, inline] = [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]; }
    const value = () => {
      if (inline !== undefined) return inline;
      const v = argv[i + 1];
      if (v === undefined || (v.startsWith('-') && v.length > 1)) throw new UsageError(`${a} needs a value`);
      i++;
      return v;
    };
    switch (a) {
      case '-h': case '--help': opts.help = true; break;
      case '--version': opts.version = true; break;
      case '-f': case '--format': opts.format = value(); opts.formatGiven = true; break;
      case '-o': case '--output': opts.output = value(); break;
      case '--report': {
        if (inline !== undefined) opts.report = inline;
        else if (argv[i + 1] && !argv[i + 1].startsWith('-') && /\.html?$/i.test(argv[i + 1])) opts.report = argv[++i];
        else opts.report = 'outage-hunter-report.html';
        break;
      }
      case '--fail-on': opts.failOn = value(); opts.failOnGiven = true; break;
      case '--min-severity': case '--severity': opts.minSeverity = value(); break;
      case '--only': opts.only.push(...value().split(',').map((s) => s.trim()).filter(Boolean)); break;
      case '--disable': opts.disable.push(...value().split(',').map((s) => s.trim()).filter(Boolean)); break;
      case '--config': opts.config = value(); break;
      case '-v': case '--verbose': opts.verbose = true; break;
      case '--include-tests': opts.includeTests = true; break;
      case '-q': case '--quiet': opts.quiet = true; break;
      case '--no-color': opts.color = false; break;
      case '--color': opts.color = true; break;
      default:
        if (a.startsWith('-') && a !== '-') throw new UsageError(`Unknown option: ${a}`);
        opts._.push(a);
    }
  }
  if (!FORMATS.includes(opts.format)) throw new UsageError(`--format must be one of: ${FORMATS.join(', ')}`);
  if (opts.failOn !== 'none' && !isSeverity(opts.failOn)) throw new UsageError('--fail-on must be high, medium, low or none');
  if (!isSeverity(opts.minSeverity)) throw new UsageError('--min-severity must be low, medium or high');
  for (const id of [...opts.only, ...opts.disable]) {
    if (!getRule(id)) throw new UsageError(`Unknown rule "${id}". Run "outage-hunter rules" to list rule ids.`);
  }
  return opts;
}

function terminalWidth() {
  const fromEnv = Number(process.env.COLUMNS);
  const w = process.stdout.isTTY && process.stdout.columns ? process.stdout.columns : (fromEnv > 0 ? fromEnv : 100);
  return Math.min(Math.max(w, 60), 140);
}

function useColor(opts, stream) {
  if (opts.color !== undefined) return opts.color;
  if (process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0') return true;
  return Boolean(stream.isTTY);
}

function render(result, format, opts) {
  switch (format) {
    case 'json': return toJSON(result) + '\n';
    case 'sarif': return toSARIF(result) + '\n';
    case 'markdown': return toMarkdown(result);
    case 'html': return toHTML(result, { project: opts.project });
    default: return renderText(result, { color: opts.colorOn, verbose: opts.verbose, width: terminalWidth() }) + '\n';
  }
}

function listRules(io, color) {
  const c = colorizer(color);
  const out = ['', `  ${c.bold(`${RULES.length} rules`)}, each tied to a real public postmortem`, ''];
  let category = '';
  for (const r of RULES) {
    if (r.category !== category) { category = r.category; out.push(`  ${c.bold(category)}`); }
    const inc = r.incidents.map((id) => incidentLabel(getIncident(id))).join('; ');
    out.push(`    ${r.id.padEnd(32)} ${r.severity.padEnd(7)} ${r.title}`);
    out.push(`    ${' '.repeat(32)} ${c.gray(`cites: ${inc}`)}`);
  }
  out.push('');
  io.stdout(out.join('\n') + '\n');
}

function explain(id, io, color) {
  const r = getRule(id);
  if (!r) throw new UsageError(`Unknown rule "${id}". Run "outage-hunter rules" to list rule ids.`);
  const c = colorizer(color);
  const out = ['', `  ${c.bold(r.title)}  ${c.gray(`(${r.id}, ${r.severity}, ${r.languages.join('/')})`)}`, ''];
  out.push(wrap(r.why, 76, '  '), '');
  out.push(`  ${c.bold('Fix')}`, wrap(r.fix, 76, '  '), '');
  out.push(`  ${c.bold('Real incidents')}`);
  for (const iid of r.incidents) {
    const i = getIncident(iid);
    out.push(`  - ${c.bold(incidentLabel(i))}: ${i.title}`);
    out.push(wrap(i.summary, 74, '    '));
    out.push(`    ${c.cyan(i.url)}`);
  }
  out.push('', `  Silence a line: ${c.gray(`outage-hunter-ignore ${r.id}`)}`, '');
  io.stdout(out.join('\n') + '\n');
}

function listIncidents(io, color) {
  const c = colorizer(color);
  const out = [''];
  const sorted = [...INCIDENTS.values()].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  for (const i of sorted) {
    const rules = RULES.filter((r) => r.incidents.includes(i.id)).map((r) => r.id).join(', ');
    out.push(`  ${c.bold(incidentLabel(i))}  ${i.title}`);
    out.push(`    ${c.cyan(i.url)}`);
    out.push(`    ${c.gray(`rules: ${rules || '(skills only)'}`)}`);
  }
  out.push('');
  io.stdout(out.join('\n') + '\n');
}

function wrap(text, width, indent) {
  const words = text.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > width) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.map((l) => indent + l).join('\n');
}

/**
 * Load findings written by an agent (or by --format json) and check that every
 * incident they cite exists in the verified catalog. Unknown citations are an error.
 */
export function loadFindings(file) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new UsageError(`Could not read ${file}: ${e.message}`);
  }
  const list = Array.isArray(raw) ? raw : raw.findings;
  if (!Array.isArray(list)) throw new UsageError(`${file}: expected an array of findings or { "findings": [...] }`);
  const findings = list.map((f, n) => {
    const where = `${file}: finding ${n + 1}`;
    if (!f || typeof f !== 'object') throw new UsageError(`${where} is not an object`);
    for (const key of ['file', 'message']) if (typeof f[key] !== 'string' || !f[key]) throw new UsageError(`${where} needs a "${key}" string`);
    const severity = f.severity || 'medium';
    if (!isSeverity(severity)) throw new UsageError(`${where}: severity must be high, medium or low`);
    const ids = (f.incidents || []).map((i) => (typeof i === 'string' ? i : i && i.id));
    if (!ids.length) throw new UsageError(`${where} cites no incident. Cite at least one id from "outage-hunter incidents".`);
    const incidents = ids.map((id) => {
      if (!INCIDENTS.has(id)) throw new UsageError(`${where} cites unknown incident "${id}". Only incidents in the verified catalog can be cited; run "outage-hunter incidents".`);
      return getIncident(id);
    });
    const rule = f.ruleId ? getRule(f.ruleId) : null;
    return {
      ruleId: f.ruleId || 'agent-review',
      title: f.title || (rule ? rule.title : 'Agent review'),
      category: f.category || (rule ? rule.category : 'Agent review'),
      severity,
      file: f.file,
      line: Number.isInteger(f.line) && f.line > 0 ? f.line : 1,
      column: Number.isInteger(f.column) && f.column > 0 ? f.column : 1,
      message: f.message,
      snippet: typeof f.snippet === 'string' ? f.snippet : '',
      fix: f.fix || (rule ? rule.fix : ''),
      incidents,
    };
  });
  findings.sort((a, b) => rank(b.severity) - rank(a.severity));
  return { findings, filesScanned: Number(raw.filesScanned) || new Set(findings.map((f) => f.file)).size, errors: [], durationMs: 0 };
}

const defaultIO = {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
};

/** Run the CLI. Returns the exit code instead of exiting, so tests can call it. */
export async function main(argv, io = defaultIO) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    io.stderr(`outage-hunter: ${e.message}\nRun "outage-hunter --help" for usage.\n`);
    return 2;
  }
  if (opts.version) { io.stdout(`${VERSION}\n`); return 0; }
  let command = 'scan';
  if (opts._.length && COMMANDS.includes(opts._[0])) command = opts._.shift();
  if (opts.help || command === 'help') { io.stdout(HELP); return 0; }
  const colorOn = useColor(opts, opts.output ? { isTTY: false } : process.stdout);
  opts.colorOn = colorOn;

  try {
    if (command === 'rules') { listRules(io, colorOn); return 0; }
    if (command === 'incidents') { listIncidents(io, colorOn); return 0; }
    if (command === 'explain') {
      if (!opts._[0]) throw new UsageError('explain needs a rule id, for example: outage-hunter explain retry-without-jitter');
      explain(opts._[0], io, colorOn);
      return 0;
    }

    let result;
    if (command === 'render') {
      if (!opts._[0]) throw new UsageError('render needs a findings JSON file');
      result = loadFindings(opts._[0]);
      if (!opts.formatGiven) opts.format = 'html';
    } else {
      result = scan(opts._, {
        configPath: opts.config,
        only: opts.only,
        disable: opts.disable,
        minSeverity: opts.minSeverity,
        includeTests: opts.includeTests,
      });
    }
    opts.project = basename(resolve(opts._[0] && command !== 'render' ? opts._[0] : '.'));

    if (!opts.quiet) {
      const body = render(result, opts.format, opts);
      if (opts.output || (opts.format === 'html' && command === 'render')) {
        const file = opts.output || 'outage-hunter-report.html';
        writeFileSync(file, body);
        io.stderr(`Report written to ${file}\n`);
      } else {
        io.stdout(body);
      }
      if (opts.report) {
        writeFileSync(opts.report, toHTML(result, { project: opts.project }));
        io.stderr(`HTML report written to ${opts.report}\n`);
      }
    }

    if (opts.failOn === 'none' || (command === 'render' && !opts.failOnGiven)) return 0;
    const threshold = rank(opts.failOn);
    return result.findings.some((f) => rank(f.severity) >= threshold) ? 1 : 0;
  } catch (e) {
    if (e instanceof UsageError) {
      io.stderr(`outage-hunter: ${e.message}\n`);
      return 2;
    }
    io.stderr(`outage-hunter: unexpected error: ${e && e.stack ? e.stack : e}\nPlease report this at the project's issue tracker.\n`);
    return 2;
  }
}
