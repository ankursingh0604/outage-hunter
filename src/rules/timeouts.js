import { callArgs } from '../text.js';

export const missingTimeout = {
  id: 'missing-timeout',
  title: 'Network call with no timeout',
  severity: 'medium',
  category: 'Missing timeouts',
  languages: ['python', 'go'],
  incidents: ['valtown-connection-pool'],
  why: 'A call with no timeout can wait forever. When the other side hangs instead of failing, each stuck call holds a thread, socket or pool slot until the pool is full and the whole service stops. Val Town was down for almost seven hours because pool queries had no timeout and stuck connections filled every slot. Python requests and Go\'s default http.Client both wait forever unless you set a timeout.',
  fix: 'Set an explicit timeout on every outbound call: requests.get(url, timeout=(3.05, 10)) in Python, &http.Client{Timeout: 10 * time.Second} in Go. Pick a value shorter than your own caller\'s timeout.',
  check(ctx) {
    const out = [];
    const code = ctx.code;
    if (ctx.lang === 'python') {
      if (/\bimport\s+requests\b|\bfrom\s+requests\b/.test(code)) {
        const re = /\brequests\.(get|post|put|patch|delete|head|options|request)\s*\(/g;
        let m;
        while ((m = re.exec(code))) {
          const args = callArgs(code, m.index + m[0].length - 1);
          if (args == null) continue;
          if (/\btimeout\s*=|\*\*\w+/.test(args)) continue;
          out.push({ offset: m.index, message: `requests.${m[1]}() has no timeout=, so it can hang forever if the server stops responding.` });
        }
      }
      const re2 = /\burlopen\s*\(/g;
      let m2;
      while ((m2 = re2.exec(code))) {
        const args = callArgs(code, m2.index + m2[0].length - 1);
        if (args == null || /timeout\s*=/.test(args)) continue;
        // urlopen(url, data, timeout) positional form
        if (args.split(',').length >= 3) continue;
        out.push({ offset: m2.index, message: 'urlopen() has no timeout, so it uses the global socket default, which is to wait forever.' });
      }
    }
    if (ctx.lang === 'go') {
      const re = /\bhttp\.(Get|Post|PostForm|Head)\s*\(/g;
      let m;
      while ((m = re.exec(code))) {
        out.push({ offset: m.index, message: `http.${m[1]}() uses http.DefaultClient, which has no timeout.` });
      }
      // Only composite literals: &http.Client{...}, x := http.Client{...}. Not "func f() *http.Client {".
      const re2 = /(?:&|[=:(,]\s*|\breturn\s+)http\.Client\s*\{/g;
      const usesContextDeadlines = /context\.With(Timeout|Deadline)\s*\(/.test(code);
      while ((m = re2.exec(code))) {
        if (usesContextDeadlines) break; // requests probably carry their own deadline
        const args = callArgs(code, m.index + m[0].length - 1);
        if (args == null || /\bTimeout\s*:/.test(args)) continue;
        // A client whose Timeout is set right after construction is fine.
        const after = code.slice(m.index, m.index + 600);
        if (/\.Timeout\s*=/.test(after)) continue;
        out.push({ offset: m.index + m[0].indexOf('http.Client'), message: 'http.Client is created without a Timeout, so requests can hang forever.' });
      }
    }
    return out;
  },
};
