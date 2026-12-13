export const addOneYear = {
  id: 'leap-day-year-arithmetic',
  title: 'Adds a year by changing only the year field',
  severity: 'high',
  category: 'Time bombs',
  languages: ['python', 'js', 'go'],
  incidents: ['azure-2012-02-29'],
  why: 'Taking today\'s date and bumping only the year works 1,460 days out of 1,461. On February 29 it produces a date that does not exist. Python raises ValueError; JavaScript and Go silently roll over to March 1. Azure\'s leap-day outage in 2012 started exactly this way, when certificate creation computed "today plus one year" and got February 29, 2013.',
  fix: 'Use calendar-aware arithmetic: dateutil.relativedelta(years=1) in Python, date-fns addYears or Temporal in JavaScript, t.AddDate(1, 0, 0) in Go, and decide explicitly what Feb 29 + 1 year should be. Add a test that runs on 2024-02-29.',
  check(ctx) {
    const out = [];
    const code = ctx.code;
    if (ctx.lang === 'python') {
      const re = /\.replace\s*\(\s*year\s*=\s*[\w.()]*\.year\s*[+-]\s*\d+/g;
      let m;
      while ((m = re.exec(code))) {
        out.push({ offset: m.index, message: 'date.replace(year=... + N) raises ValueError when the date is February 29.' });
      }
    }
    if (ctx.lang === 'js') {
      const re = /\.setU?T?C?FullYear\s*\(\s*[\w.$]*\.getU?T?C?FullYear\s*\(\s*\)\s*[+-]\s*\d+\s*\)|new\s+Date\s*\(\s*[\w.$]*\.getU?T?C?FullYear\s*\(\s*\)\s*[+-]\s*\d+\s*,\s*[\w.$]*\.getU?T?C?Month\s*\(\s*\)\s*,\s*[\w.$]*\.getU?T?C?Date\s*\(\s*\)/g;
      let m;
      while ((m = re.exec(code))) {
        out.push({ offset: m.index, severity: 'medium', message: 'Adding years by changing only the year silently turns February 29 into March 1.' });
      }
    }
    if (ctx.lang === 'go') {
      const re = /\btime\.Date\s*\(\s*[\w.]+\.Year\s*\(\s*\)\s*[+-]\s*\d+\s*,\s*[\w.]+\.Month\s*\(\s*\)\s*,\s*[\w.]+\.Day\s*\(\s*\)/g;
      let m;
      while ((m = re.exec(code))) {
        out.push({ offset: m.index, severity: 'medium', message: 'time.Date(t.Year()+N, t.Month(), t.Day(), ...) normalizes February 29 to March 1 without warning.' });
      }
    }
    return out;
  },
};

export const wallClockDuration = {
  id: 'wall-clock-duration',
  title: 'Measures elapsed time with the wall clock',
  severity: 'low',
  category: 'Time bombs',
  languages: ['python', 'go'],
  incidents: ['cloudflare-2017-01-01'],
  why: 'The wall clock can jump backwards (leap seconds, NTP corrections, VM migrations). Subtracting two wall-clock readings can then give a negative duration. On New Year\'s 2017 Cloudflare\'s DNS service got a negative round-trip time this way and crashed when it passed the value to a function that panics on negative input.',
  fix: 'Measure durations with a monotonic clock: time.monotonic() or time.perf_counter() in Python, and in Go keep time.Time values and use time.Since(start) instead of subtracting Unix() numbers. If you must use the wall clock, clamp negative results to zero.',
  check(ctx) {
    const out = [];
    const code = ctx.code;
    if (ctx.lang === 'python') {
      const re = /\btime\.time\(\)\s*-\s*[A-Za-z_]|[A-Za-z_)\]]\s*-\s*time\.time\(\)/g;
      let m;
      while ((m = re.exec(code))) {
        out.push({ offset: m.index, message: 'Elapsed time computed from time.time(), which can jump backwards. Use time.monotonic().' });
      }
    }
    if (ctx.lang === 'go') {
      const re = /\btime\.Now\(\)\.Unix(?:Nano|Milli|Micro)?\(\)\s*-\s*\w|\w\s*-\s*time\.Now\(\)\.Unix(?:Nano|Milli|Micro)?\(\)/g;
      let m;
      while ((m = re.exec(code))) {
        out.push({ offset: m.index, message: 'Subtracting Unix() timestamps drops Go\'s monotonic clock reading. Use time.Since(start).' });
      }
    }
    return out;
  },
};
