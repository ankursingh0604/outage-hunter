import { callArgs, blockLines } from '../text.js';

const LOOP_RE = {
  python: /^\s*(for|while)\b.*:\s*$/,
  js: /^\s*(for|while)\s*\(|^\s*do\s*\{/,
  go: /^\s*for\b/,
};

const SLEEP_RE = {
  python: /\b(?:time\.sleep|asyncio\.sleep|gevent\.sleep|sleep)\s*\(/g,
  js: /\b(?:setTimeout|sleep|delay|wait|setTimeoutPromise)\s*\(/g,
  go: /\btime\.(?:Sleep|After)\s*\(/g,
};

const RETRYISH = /retr(y|ies|ied|ying)|attempt|backoff|tries\b/i;
const JITTER = /random|jitter|rand\.|randint|uniform\s*\(|crypto\.randomInt|secrets\./i;

const POLLING = /poll|interval|check|heartbeat|refresh|tick|waiter|status/i;
const HANDLES_ERRORS = {
  python: /\bexcept\b/,
  js: /\bcatch\b|\.ok\b|status\s*(>=|===?|!==?)/,
  go: /\berr\s*!=\s*nil|\berr\s*==\s*nil/,
};

/**
 * A loop counts as a retry loop when its header counts attempts, or when its
 * body handles an error and talks about retrying.
 */
function looksLikeRetryLoop(header, body, lang) {
  if (/retr(y|ies)|attempt|tries\b/i.test(header)) return true;
  return HANDLES_ERRORS[lang].test(body) && RETRYISH.test(body);
}

function sleepArgument(code, open, lang) {
  const args = callArgs(code, open);
  if (args == null) return null;
  if (lang === 'js' && /setTimeout/.test(code.slice(Math.max(0, open - 20), open))) {
    // Only setTimeout(resolve, ms) is a sleep. setTimeout(() => {...}, ms) schedules work.
    const parts = splitTopLevel(args);
    if (parts.length < 2 || !/^\s*[A-Za-z_$][\w$]*\s*$/.test(parts[0])) return null;
    return parts[parts.length - 1].trim();
  }
  return args.trim();
}

export function splitTopLevel(args) {
  const parts = [];
  let depth = 0;
  let cur = '';
  let quote = null;
  for (let i = 0; i < args.length; i++) {
    const c = args[i];
    if (quote) {
      cur += c;
      if (c === '\\') { cur += args[++i] || ''; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; cur += c; continue; }
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (c === ',' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

/** fixed: a literal or constant. growing: visibly backs off. unknown: a variable we cannot follow. */
export function classifyDelay(arg, body) {
  const growth = /\*|<<|\bpow\b|Math\.pow|math\.Pow|attempt|retr(y|ies)|tries|\bi\b|\bn\b/i;
  if (/^[\d_.]+(\s*\*\s*[\d_.]+)*\s*(\*\s*time\.(Second|Millisecond))?$/.test(arg) || /^time\.(Second|Millisecond)$/.test(arg)) return 'fixed';
  if (/^[A-Z][A-Z0-9_]*$/.test(arg)) return 'fixed';
  if (growth.test(arg)) return 'growing';
  const ident = /^(?:self\.|this\.)?([A-Za-z_$][\w$]*)$/.exec(arg);
  if (ident) {
    const name = ident[1].replace(/\$/g, '\\$');
    const assign = new RegExp(`\\b${name}\\s*(\\*=|\\+=|<<=|=[^=][^\\n]*(\\*|<<|attempt|retr|tries|pow|min\\(|max\\())`, 'i');
    if (assign.test(body)) return 'growing';
  }
  return 'unknown';
}

/** Returns true if the delay expression calls something we cannot see into. */
function opaqueDelay(arg) {
  const calls = arg.match(/[A-Za-z_][\w.]*\s*\(/g) || [];
  return calls.some((c) => !/^(Math\.(pow|min|max)|math\.(Pow|Min|Max)|min|max|pow|time\.Duration|float|int|Number)\s*\($/.test(c.replace(/\s+/g, '')));
}

function genericRetryLoops(ctx) {
  const lang = ctx.lang;
  const loopRe = LOOP_RE[lang];
  if (!loopRe) return [];
  const out = [];
  const lines = ctx.codeLines;
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (!loopRe.test(lines[i])) continue;
    const block = blockLines(lines, i, lang);
    if (!block) continue;
    const body = lines.slice(block.start, block.end + 1).join('\n');
    if (!looksLikeRetryLoop(lines[i], body, lang)) continue;
    const sleepRe = new RegExp(SLEEP_RE[lang].source, 'g');
    let m;
    while ((m = sleepRe.exec(body))) {
      const open = m.index + m[0].length - 1;
      const arg = sleepArgument(body, open, lang);
      if (arg == null || arg === '') continue;
      if (opaqueDelay(arg)) continue;
      if (POLLING.test(arg)) continue; // a polling interval, not a retry delay
      if (/retry_?after|retryAfter/i.test(arg)) continue; // honoring the server's Retry-After is correct
      if (/^0+(\.0+)?$/.test(arg)) continue; // sleep(0) just yields
      // Look for jitter in the loop body and in the lines just above it
      // (where the delay is usually computed or the helper is defined).
      const context = lines.slice(Math.max(0, block.start - 30), block.end + 1).join('\n');
      if (JITTER.test(context)) continue;
      const lineNo = block.start + body.slice(0, m.index).split('\n').length; // 1-based
      if (seen.has(lineNo)) continue;
      seen.add(lineNo);
      const kind = classifyDelay(arg, body);
      let shown = arg.length > 40 ? arg.slice(0, 37) + '...' : arg;
      if (/^[\d_.]+$/.test(arg)) shown = lang === 'js' ? `${arg} ms` : `${arg}s`;
      else shown = `delay (${shown})`;
      out.push({
        line: lineNo,
        severity: kind === 'fixed' ? 'high' : 'medium',
        message: kind === 'fixed'
          ? `Retry loop sleeps a fixed ${shown} with no backoff and no jitter, so failed clients hammer the service in lockstep.`
          : kind === 'growing'
            ? 'Retry loop backs off but adds no jitter, so every client that failed together retries together.'
            : `Retry loop sleeps the same ${shown} between attempts with no jitter, so clients that failed together retry together.`,
      });
    }
  }
  return out;
}

function pythonLibraries(ctx) {
  const out = [];
  const code = ctx.code;
  const usesTenacity = /\bimport\s+tenacity\b|\bfrom\s+tenacity\s+import\b/.test(code);
  if (usesTenacity) {
    const re = /@(?:tenacity\.)?retry\s*\(|\b(?:tenacity\.)?(?:Async)?Retrying\s*\(/g;
    let m;
    while ((m = re.exec(code))) {
      const open = m.index + m[0].length - 1;
      const args = callArgs(code, open) || '';
      const wait = /wait\s*=/.test(args);
      if (!wait) continue; // no wait at all is reported by retry-unbounded only when there is no stop
      if (/wait_random|wait_exponential_jitter|wait_random_exponential|wait_full_jitter/.test(args)) continue;
      if (/wait_fixed|wait_exponential|wait_incrementing|wait_chain/.test(args)) {
        const exp = /wait_exponential|wait_incrementing/.test(args);
        out.push({
          offset: m.index,
          severity: exp ? 'medium' : 'high',
          message: exp
            ? 'tenacity retry uses exponential wait with no random component. Use wait_random_exponential or add wait_random.'
            : 'tenacity retry uses wait_fixed with no jitter, so failed callers retry in lockstep.',
        });
      }
    }
  }
  if (/\bimport\s+backoff\b/.test(code)) {
    const re = /@backoff\.on_(?:exception|predicate)\s*\(/g;
    let m;
    while ((m = re.exec(code))) {
      const args = callArgs(code, m.index + m[0].length - 1) || '';
      if (/jitter\s*=\s*None/.test(args)) {
        out.push({ offset: m.index, severity: 'medium', message: 'backoff decorator turns jitter off (jitter=None), so retries from many callers line up.' });
      }
    }
  }
  if (/urllib3|requests\.adapters|requests\.packages/.test(code)) {
    const re = /\bRetry\s*\(/g;
    let m;
    while ((m = re.exec(code))) {
      const args = callArgs(code, m.index + m[0].length - 1) || '';
      if (/backoff_factor/.test(args) && !/backoff_jitter/.test(args)) {
        out.push({ offset: m.index, severity: 'medium', message: 'urllib3 Retry has backoff_factor but no backoff_jitter, so its exponential backoff is the same for every client.' });
      }
    }
  }
  return out;
}

function jsLibraries(ctx) {
  const out = [];
  const code = ctx.code;
  // axios-retry: with no retryDelay it retries immediately.
  if (/axios-retry/.test(code)) {
    const re = /\baxiosRetry\s*\(/g;
    let m;
    while ((m = re.exec(code))) {
      const args = callArgs(code, m.index + m[0].length - 1) || '';
      if (!/retryDelay/.test(args)) {
        out.push({ offset: m.index, severity: 'high', message: 'axios-retry without retryDelay retries immediately with no backoff or jitter. Pass retryDelay: axiosRetry.exponentialDelay.' });
      } else if (/retryDelay\s*:\s*(\(\s*\w*\s*\)|\w+)\s*=>\s*\d[\d_]*\s*(,|}|$)/m.test(args)) {
        out.push({ offset: m.index, severity: 'high', message: 'axios-retry uses a fixed retryDelay with no jitter. Use axiosRetry.exponentialDelay, which adds jitter.' });
      }
    }
  }
  // p-retry: exponential by default, but randomize is false by default.
  if (/['"]p-retry['"]/.test(ctx.text)) {
    const re = /\bpRetry\s*\(/g;
    let m;
    while ((m = re.exec(code))) {
      const args = callArgs(code, m.index + m[0].length - 1) || '';
      if (!/randomize\s*:\s*true/.test(args)) {
        out.push({ offset: m.index, severity: 'medium', message: 'p-retry does not randomize its backoff unless you pass randomize: true, so clients retry in sync.' });
      }
    }
  }
  return out;
}

function goLibraries(ctx) {
  const out = [];
  const code = ctx.code;
  const re = /\bbackoff\.NewConstantBackOff\s*\(|RandomizationFactor\s*(?::|=)\s*0(?:\.0+)?\b/g;
  let m;
  while ((m = re.exec(code))) {
    out.push({
      offset: m.index,
      severity: m[0].includes('Constant') ? 'high' : 'medium',
      message: m[0].includes('Constant')
        ? 'Constant backoff has no growth and no jitter, so failed clients retry in lockstep.'
        : 'RandomizationFactor is 0, which turns jitter off.',
    });
  }
  return out;
}

export const retryWithoutJitter = {
  id: 'retry-without-jitter',
  title: 'Retries with no jitter',
  severity: 'high',
  category: 'Retry storms',
  languages: ['python', 'js', 'go'],
  incidents: ['gcp-2025-06-12', 'aws-2021-12-07'],
  why: 'When a dependency fails, every client sees the error at the same moment. If they all wait the same delay, they all retry at the same moment too, and the synchronized wave knocks the recovering service back down. Google Cloud\'s June 2025 outage dragged on because restarting tasks had no randomized exponential backoff.',
  fix: 'Use exponential backoff with full jitter (sleep = random(0, min(cap, base * 2^attempt))), cap the number of attempts, and share a retry budget across the process.',
  check(ctx) {
    const out = genericRetryLoops(ctx);
    if (ctx.lang === 'python') out.push(...pythonLibraries(ctx));
    if (ctx.lang === 'js') out.push(...jsLibraries(ctx));
    if (ctx.lang === 'go') out.push(...goLibraries(ctx));
    return out;
  },
};

export const retryUnbounded = {
  id: 'retry-unbounded',
  title: 'Retries with no limit',
  severity: 'high',
  category: 'Retry storms',
  languages: ['python', 'js', 'go'],
  incidents: ['github-2026-08-17', 'slack-2022-02-22'],
  why: 'A retry with no attempt limit never gives up, so a short outage turns every caller into a permanent source of extra load. GitHub\'s August 2026 outage was prolonged by a client-side retry loop that increased traffic during recovery; its first fix was consistent retry limits and retry budgets.',
  fix: 'Set a maximum number of attempts or a total deadline, and fail fast after it. Track a retry budget (for example, retries may add at most 10% extra load).',
  check(ctx) {
    const out = [];
    const code = ctx.code;
    if (ctx.lang === 'python') {
      if (/\bfrom\s+(tenacity|retrying)\s+import\b|\bimport\s+(tenacity|retrying)\b/.test(code)) {
        const re = /@(?:tenacity\.|retrying\.)?retry\b(\s*\()?/g;
        let m;
        while ((m = re.exec(code))) {
          const args = m[1] ? callArgs(code, m.index + m[0].length - 1) || '' : '';
          if (!/\bstop\s*=|stop_max_attempt_number|stop_max_delay|max_attempt_number|max_attempts|max_tries/.test(args)) {
            out.push({ offset: m.index, message: '@retry has no stop condition, so it retries forever. tenacity and retrying both default to never stopping.' });
          }
        }
      }
      if (/\bimport\s+backoff\b/.test(code)) {
        const re = /@backoff\.on_(?:exception|predicate)\s*\(/g;
        let m;
        while ((m = re.exec(code))) {
          const args = callArgs(code, m.index + m[0].length - 1) || '';
          if (!/max_tries|max_time/.test(args)) {
            out.push({ offset: m.index, message: 'backoff decorator has neither max_tries nor max_time, so it retries forever.' });
          }
        }
      }
    }
    if (ctx.lang === 'js') {
      const re = /\b(retries|maxRetries|retry)\s*:\s*(Infinity|Number\.POSITIVE_INFINITY)\b|\bforever\s*:\s*true\b/g;
      let m;
      while ((m = re.exec(code))) {
        out.push({ offset: m.index, message: 'Retry is configured to never give up.' });
      }
    }
    // Infinite loops that retry with a sleep and never compare an attempt counter.
    const infinite = { python: /^\s*while\s+(True|1)\s*:/, js: /^\s*(while\s*\(\s*(true|1)\s*\)|for\s*\(\s*;\s*;\s*\))/, go: /^\s*for\s*\{/ }[ctx.lang];
    const sleep = SLEEP_RE[ctx.lang];
    if (infinite && sleep) {
      const lines = ctx.codeLines;
      for (let i = 0; i < lines.length; i++) {
        if (!infinite.test(lines[i])) continue;
        const block = blockLines(lines, i, ctx.lang);
        if (!block) continue;
        const body = lines.slice(block.start, block.end + 1).join('\n');
        if (!/retr(y|ies|ying)|attempt/i.test(body)) continue;
        if (!HANDLES_ERRORS[ctx.lang].test(body)) continue;
        const sleeps = [...body.matchAll(new RegExp(sleep.source, 'g'))]
          .map((m) => sleepArgument(body, m.index + m[0].length - 1, ctx.lang))
          .filter((a) => a && !POLLING.test(a) && !/^0+(\.0+)?$/.test(a));
        if (!sleeps.length) continue;
        const bounded = /(attempt|retr\w*|tries|tried|count|n|i)\s*(>=|>|==|<|<=)|max_?(attempts|retries|tries)|MAX_|maxAttempts|maxRetries|deadline|time\.(time|monotonic)\(\)\s*[<>]|Date\.now\(\)\s*[<>]|time\.Since|ctx\.Done|context\.|\.Err\(\)/i.test(body);
        if (bounded) continue;
        out.push({ line: i + 1, severity: 'medium', message: 'Infinite retry loop with no attempt limit or deadline.' });
      }
    }
    return out;
  },
};
