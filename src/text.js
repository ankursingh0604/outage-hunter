// Small text helpers shared by the rules. No dependencies.

/** Language of a file, by extension. */
export function languageOf(relPath) {
  const p = relPath.toLowerCase();
  if (/\.(m|c)?(j|t)sx?$/.test(p)) return 'js';
  if (p.endsWith('.py')) return 'python';
  if (p.endsWith('.go')) return 'go';
  if (p.endsWith('.sql')) return 'sql';
  if (p.endsWith('.tf')) return 'terraform';
  if (p.endsWith('.yml') || p.endsWith('.yaml')) return 'yaml';
  if (p.endsWith('.prisma')) return 'prisma';
  if (/(^|\/)dockerfile([.-][^/]*)?$/.test(p) || p.endsWith('.dockerfile')) return 'dockerfile';
  if (p.endsWith('.sh') || p.endsWith('.bash')) return 'shell';
  if (/(^|\/)(makefile|jenkinsfile)$/.test(p)) return 'shell';
  return null;
}

/**
 * Replace comments with spaces, keeping every newline and column in place,
 * so rules never match commented-out code and line numbers stay exact.
 * Strings are kept. For Python, triple-quoted strings (usually docstrings)
 * are blanked too, because they often contain example code.
 */
export function maskComments(text, lang) {
  if (lang === 'python') return maskPython(text);
  if (lang === 'js' || lang === 'go' || lang === 'prisma') return maskCLike(text, lang);
  if (lang === 'sql') return maskSql(text);
  if (lang === 'terraform') return maskHash(text, true);
  if (lang === 'shell' || lang === 'dockerfile' || lang === 'yaml') return maskHash(text, false);
  return text;
}

function blank(ch) {
  return ch === '\n' || ch === '\r' ? ch : ' ';
}

function maskCLike(text, lang) {
  const out = text.split('');
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    const d = text[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && text[i] !== '\n') { out[i] = ' '; i++; }
      continue;
    }
    if (c === '/' && d === '*') {
      out[i] = ' '; out[i + 1] = ' '; i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) { out[i] = blank(text[i]); i++; }
      if (i < n) { out[i] = ' '; out[i + 1] = ' '; i += 2; }
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c;
      i++;
      while (i < n && text[i] !== q) {
        if (text[i] === '\\' && q !== '`' ) { i += 2; continue; }
        if (text[i] === '\\' && q === '`' && lang === 'js') { i += 2; continue; }
        if (text[i] === '\n' && q !== '`') break; // unterminated, bail out of the string
        i++;
      }
      i++;
      continue;
    }
    i++;
  }
  return out.join('');
}

function maskPython(text) {
  const out = text.split('');
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '#') {
      while (i < n && text[i] !== '\n') { out[i] = ' '; i++; }
      continue;
    }
    if ((c === '"' || c === "'") && text[i + 1] === c && text[i + 2] === c) {
      const q = c + c + c;
      out[i] = ' '; out[i + 1] = ' '; out[i + 2] = ' ';
      i += 3;
      while (i < n && text.slice(i, i + 3) !== q) {
        if (text[i] === '\\') { out[i] = ' '; out[i + 1] = blank(text[i + 1] || ''); i += 2; continue; }
        out[i] = blank(text[i]); i++;
      }
      if (i < n) { out[i] = ' '; out[i + 1] = ' '; out[i + 2] = ' '; i += 3; }
      continue;
    }
    if (c === '"' || c === "'") {
      const q = c;
      i++;
      while (i < n && text[i] !== q && text[i] !== '\n') {
        if (text[i] === '\\') { i += 2; continue; }
        i++;
      }
      i++;
      continue;
    }
    i++;
  }
  return out.join('');
}

function maskSql(text) {
  const out = text.split('');
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '-' && text[i + 1] === '-') {
      while (i < n && text[i] !== '\n') { out[i] = ' '; i++; }
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) { out[i] = blank(text[i]); i++; }
      if (i < n) { out[i] = ' '; out[i + 1] = ' '; i += 2; }
      continue;
    }
    if (c === "'") {
      i++;
      while (i < n && text[i] !== "'") i++;
      i++;
      continue;
    }
    i++;
  }
  return out.join('');
}

function maskHash(text, cStyleToo) {
  // Masks `# ...` comments that start a line or follow whitespace, outside quotes.
  const lines = text.split('\n');
  const masked = lines.map((line) => {
    let inS = false;
    let inD = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '\\') { i++; continue; }
      if (c === "'" && !inD) inS = !inS;
      else if (c === '"' && !inS) inD = !inD;
      else if (!inS && !inD) {
        const startsComment = (c === '#' && (i === 0 || /\s/.test(line[i - 1])))
          || (cStyleToo && c === '/' && line[i + 1] === '/');
        if (startsComment) return line.slice(0, i) + ' '.repeat(line.length - i);
      }
    }
    return line;
  });
  let result = masked.join('\n');
  if (cStyleToo) {
    result = result.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  }
  return result;
}

/** 1-based line number of a character offset. */
export function lineAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/** Build a fast offset -> line lookup for one text. */
export function lineIndex(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return {
    line(offset) {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
      }
      return lo + 1;
    },
    column(offset) {
      return offset - starts[this.line(offset) - 1] + 1;
    },
  };
}

/**
 * Given the offset of an opening bracket, return the offset just past the
 * matching closing bracket, skipping strings. Returns -1 if unbalanced.
 */
export function matchBracket(text, openOffset) {
  const open = text[openOffset];
  const close = { '(': ')', '[': ']', '{': '}' }[open];
  if (!close) return -1;
  let depth = 0;
  for (let i = openOffset; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      const q = c;
      i++;
      while (i < text.length && text[i] !== q) {
        if (text[i] === '\\') i++;
        i++;
      }
      continue;
    }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/** The text of a call's argument list, given the offset of its "(". */
export function callArgs(text, parenOffset) {
  const end = matchBracket(text, parenOffset);
  if (end === -1) return null;
  return text.slice(parenOffset + 1, end - 1);
}

/**
 * Find the body of a loop or block starting on `lineNo` (0-based index into lines).
 * Brace languages: from the first "{" on or after the line to its match.
 * Python: the following lines indented deeper than the header.
 * Returns { start, end } as 0-based line indexes (inclusive), or null.
 */
export function blockLines(lines, lineNo, lang) {
  if (lang === 'python') {
    const header = lines[lineNo];
    const indent = header.match(/^\s*/)[0].length;
    let end = lineNo;
    for (let i = lineNo + 1; i < lines.length; i++) {
      const l = lines[i];
      if (l.trim() === '') continue;
      const ind = l.match(/^\s*/)[0].length;
      if (ind <= indent) break;
      end = i;
    }
    return end > lineNo ? { start: lineNo, end } : null;
  }
  const joined = lines.join('\n');
  let offset = 0;
  for (let i = 0; i < lineNo; i++) offset += lines[i].length + 1;
  const brace = joined.indexOf('{', offset);
  if (brace === -1) return null;
  // The brace must open within the next 3 lines of the loop header.
  const headerEnd = lineAt(joined, brace) - 1;
  if (headerEnd - lineNo > 3) return null;
  const close = matchBracket(joined, brace);
  if (close === -1) return null;
  return { start: lineNo, end: lineAt(joined, close - 1) - 1 };
}

/** Make a short one-line snippet for display. */
export function snippet(line) {
  const s = (line || '').trim().replace(/\s+/g, ' ');
  return s.length > 140 ? s.slice(0, 137) + '...' : s;
}
