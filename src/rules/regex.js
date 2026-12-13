// Finds regular expressions that can backtrack catastrophically.
// Only JavaScript and Python: Go's regexp (RE2) runs in linear time.

/** Parse a regex source into a tree just detailed enough for our checks. */
export function parseRegex(src) {
  let i = 0;
  function parseAlternation() {
    const alternatives = [[]];
    while (i < src.length) {
      const c = src[i];
      if (c === ')') break;
      if (c === '|') { alternatives.push([]); i++; continue; }
      const atom = parseAtom();
      if (!atom) continue;
      const q = parseQuantifier();
      atom.min = q ? q.min : 1;
      atom.max = q ? q.max : 1;
      alternatives[alternatives.length - 1].push(atom);
    }
    return alternatives;
  }
  function parseAtom() {
    const c = src[i];
    if (c === '(') {
      i++;
      let kind = 'group';
      if (src[i] === '?') {
        const rest = src.slice(i, i + 4);
        if (/^\?[=!]/.test(rest) || /^\?<[=!]/.test(rest)) kind = 'look';
        // skip the group's prefix: ?: ?= ?! ?<= ?<! ?<name> ?P<name> ?flags:
        if (src[i + 1] === 'P' && src[i + 2] === '<') { i = src.indexOf('>', i) + 1; }
        else if (src[i + 1] === '<' && src[i + 2] !== '=' && src[i + 2] !== '!') { i = src.indexOf('>', i) + 1; }
        else {
          i++;
          while (i < src.length && /[=!<a-zA-Z:-]/.test(src[i])) {
            const ch = src[i];
            i++;
            if (ch === ':' || ch === '=' || ch === '!') break;
          }
        }
      }
      const alternatives = parseAlternation();
      i++; // ')'
      return { type: kind, alternatives };
    }
    if (c === '[') {
      let j = i + 1;
      if (src[j] === '^') j++;
      if (src[j] === ']') j++;
      while (j < src.length && src[j] !== ']') { if (src[j] === '\\') j++; j++; }
      const body = src.slice(i, j + 1);
      i = j + 1;
      return { type: 'class', text: body, wide: /\\s\\S|\\S\\s|\\w\\W|\\W\\w|\\d\\D|\\D\\d/.test(body) || /^\[\^/.test(body) };
    }
    if (c === '\\') {
      const e = src[i + 1] || '';
      i += 2;
      if (/[bBAzZG]/.test(e)) return null; // zero-width
      if (e === 'u' || e === 'x') {
        // \uXXXX or \xXX or \u{...}
        if (src[i] === '{') i = src.indexOf('}', i) + 1; else i += e === 'u' ? 4 : 2;
      }
      return { type: 'escape', text: '\\' + e, wide: /[SWD]/.test(e) };
    }
    if (c === '^' || c === '$') { i++; return null; }
    if ('*+?'.includes(c)) { i++; return null; } // stray quantifier, ignore
    if (c === '{' && /^\{\d+(,\d*)?\}/.test(src.slice(i))) { i = src.indexOf('}', i) + 1; return null; }
    i++;
    return { type: c === '.' ? 'dot' : 'char', text: c };
  }
  function parseQuantifier() {
    const c = src[i];
    let q = null;
    if (c === '*') { q = { min: 0, max: Infinity }; i++; }
    else if (c === '+') { q = { min: 1, max: Infinity }; i++; }
    else if (c === '?') { q = { min: 0, max: 1 }; i++; }
    else if (c === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i));
      if (m) {
        const min = Number(m[1]);
        const max = m[2] ? (m[3] === '' ? Infinity : Number(m[3])) : min;
        q = { min, max };
        i += m[0].length;
      }
    }
    if (q && (src[i] === '?' || src[i] === '+')) {
      if (src[i] === '+') q.possessive = true;
      i++;
    }
    return q;
  }
  const alternatives = parseAlternation();
  return { type: 'group', alternatives, min: 1, max: 1 };
}

const unbounded = (n) => n.max === Infinity && !n.possessive;

function containsUnbounded(node) {
  if (node.type !== 'group') return false;
  return node.alternatives.some((alt) => alt.some((n) => unbounded(n) || containsUnbounded(n)));
}

/** True when nothing in the group forces a specific character between repetitions. */
function noMandatoryDelimiter(node) {
  return node.alternatives.every((alt) => alt.every((n) => {
    if (n.type === 'look') return true;
    if (n.min === 0) return true;
    if (unbounded(n)) return true;
    if (n.type === 'group') return noMandatoryDelimiter(n);
    return false;
  }));
}

function isWildcard(n) {
  return (n.type === 'dot' || n.wide) && n.max === Infinity && !n.possessive;
}

/** Flatten unquantified groups that have a single alternative. */
function flatten(alt) {
  const out = [];
  for (const n of alt) {
    if (n.type === 'group' && n.min === 1 && n.max === 1 && n.alternatives.length === 1) out.push(...flatten(n.alternatives[0]));
    else out.push(n);
  }
  return out;
}

export function analyzeRegex(src) {
  let tree;
  try { tree = parseRegex(src); } catch { return null; }
  let reason = null;
  function walk(node) {
    if (reason || !node.alternatives) return;
    if (node.type === 'group' && unbounded(node) && containsUnbounded(node) && noMandatoryDelimiter(node)) {
      reason = 'nested';
      return;
    }
    for (const alt of node.alternatives) {
      const flat = flatten(alt);
      for (let k = 0; k + 1 < flat.length; k++) {
        if (isWildcard(flat[k]) && isWildcard(flat[k + 1])) { reason = 'adjacent'; return; }
      }
      for (const n of alt) walk(n);
    }
  }
  walk(tree);
  return reason;
}

function jsRegexes(code) {
  const found = [];
  // new RegExp("...") / RegExp('...')
  const ctor = /\b(?:new\s+)?RegExp\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;
  let m;
  while ((m = ctor.exec(code))) {
    found.push({ offset: m.index, source: m[2].replace(/\\\\/g, '\\') });
  }
  // Regex literals after a token that cannot end an expression.
  const lit = /(^|[=(,:\[!&|?{};]|\breturn|\btypeof)\s*\/((?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+)\/([a-z]*)/gm;
  while ((m = lit.exec(code))) {
    found.push({ offset: m.index + m[0].indexOf('/'), source: m[2] });
  }
  return found;
}

function pythonRegexes(code) {
  const found = [];
  const re = /\bre\.(?:compile|match|search|fullmatch|sub|subn|split|findall|finditer)\s*\(\s*([rRbBuU]{0,2})(['"])((?:\\.|(?!\2).)*)\2/g;
  let m;
  while ((m = re.exec(code))) {
    let source = m[3];
    if (!/r/i.test(m[1])) source = source.replace(/\\\\/g, '\\');
    found.push({ offset: m.index, source });
  }
  return found;
}

export const catastrophicRegex = {
  id: 'regex-catastrophic-backtracking',
  title: 'Regex that can backtrack catastrophically',
  severity: 'high',
  category: 'Runaway regex',
  languages: ['js', 'python'],
  incidents: ['cloudflare-2019-07-02'],
  why: 'Backtracking regex engines (JavaScript, Python, Java, Ruby, PCRE) can take exponential or polynomial time on inputs that almost match. Cloudflare\'s July 2019 global outage came from one WAF regex ending in .*(?:.*=.*): the two wildcards in a row pinned CPU at 100% on every server.',
  fix: 'Remove the ambiguity: never nest quantifiers like (a+)+, never put two wildcards like .*.* next to each other, and prefer explicit classes ([^=]*) to dots. For untrusted input, use a linear-time engine (RE2, re2 for Node, google-re2 for Python) or bound the input length.',
  check(ctx) {
    const list = ctx.lang === 'js' ? jsRegexes(ctx.code) : pythonRegexes(ctx.code);
    const out = [];
    for (const r of list) {
      const reason = analyzeRegex(r.source);
      if (!reason) continue;
      const shown = r.source.length > 60 ? r.source.slice(0, 57) + '...' : r.source;
      out.push({
        offset: r.offset,
        message: reason === 'nested'
          ? `Regex /${shown}/ nests one unbounded quantifier inside another, which can take exponential time on a near-match.`
          : `Regex /${shown}/ has two unbounded wildcards in a row, the same shape as Cloudflare's .*(?:.*=.*).`,
      });
    }
    return out;
  },
};
