import { matchBracket } from '../text.js';

const INT_TYPES = /^(serial|serial4|smallserial|serial2|int|integer|int4|int2|mediumint|smallint)$/i;

function sqlIntPrimaryKeys(code) {
  const out = [];
  const re = /\bcreate\s+(?:temporary\s+|temp\s+|unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?([`"\[]?[\w.]+[`"\]]?)\s*\(/gi;
  let m;
  while ((m = re.exec(code))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(code, open);
    if (close === -1) continue;
    const body = code.slice(open + 1, close - 1);
    const pkMatch = /primary\s+key\s*\(([^)]*)\)/i.exec(body);
    const pkCols = pkMatch ? pkMatch[1].split(',').map((s) => s.trim().replace(/[`"\[\]]/g, '').toLowerCase()) : [];
    let lineOffset = open + 1;
    for (const line of body.split('\n')) {
      const col = /^\s*[`"\[]?(\w+)[`"\]]?\s+(\w+)\b/.exec(line);
      if (col && INT_TYPES.test(col[2])) {
        const name = col[1].toLowerCase();
        const type = col[2].toLowerCase();
        const isPk = /primary\s+key/i.test(line) || pkCols.includes(name)
          || (pkCols.length === 0 && name === 'id');
        const isGenerated = type.includes('serial') || /auto_increment|identity|autoincrement/i.test(line);
        if (isPk && (isGenerated || name === 'id')) {
          out.push({
            offset: lineOffset + line.indexOf(col[1]),
            message: `Primary key "${col[1]}" is a 32-bit ${col[2].toUpperCase()}. Inserts start failing at 2,147,483,647 rows.`,
          });
        }
      }
      lineOffset += line.length + 1;
    }
  }
  return out;
}

export const intPrimaryKey = {
  id: 'int-primary-key',
  title: '32-bit auto-increment primary key',
  severity: 'medium',
  category: 'Risky database migrations',
  languages: ['sql', 'prisma', 'python', 'js'],
  incidents: ['basecamp-2018-11-09'],
  why: 'A 32-bit integer ID tops out at 2,147,483,647. Busy tables (events, logs, messages) get there faster than anyone expects, and then every insert fails. Basecamp 3 spent almost five hours read-only in 2018 when its events table hit that exact ceiling. Changing the column type later rewrites the whole table under lock.',
  fix: 'Create new tables with BIGINT / BIGSERIAL / bigIncrements / BigAutoField / BigInt IDs from day one. For existing tables, monitor max(id) and migrate before you reach about 50% of the limit.',
  check(ctx) {
    const code = ctx.code;
    if (ctx.lang === 'sql') return sqlIntPrimaryKeys(code);
    const out = [];
    if (ctx.lang === 'prisma') {
      const re = /^\s*(\w+)\s+Int\b[^\n]*@id\b[^\n]*autoincrement\(\)/gm;
      let m;
      while ((m = re.exec(code))) {
        out.push({ offset: m.index + m[0].indexOf(m[1]), message: `Prisma model ID "${m[1]}" is a 32-bit Int with autoincrement(). Use BigInt for tables that grow.` });
      }
    }
    if (ctx.lang === 'python') {
      const re = /DEFAULT_AUTO_FIELD\s*=\s*['"]django\.db\.models\.AutoField['"]|\bmodels\.AutoField\s*\(/g;
      let m;
      while ((m = re.exec(code))) {
        out.push({ offset: m.index, message: 'Django AutoField is a 32-bit integer. Use BigAutoField for tables that grow.' });
      }
    }
    if (ctx.lang === 'js' && /migrat/i.test(ctx.relPath)) {
      const re = /\.increments\s*\(/g;
      let m;
      while ((m = re.exec(code))) {
        out.push({ offset: m.index, message: 'knex increments() creates a 32-bit integer ID. Use bigIncrements() for tables that grow.' });
      }
    }
    return out;
  },
};

function statements(code) {
  const list = [];
  let start = 0;
  for (let i = 0; i <= code.length; i++) {
    if (i === code.length || code[i] === ';') {
      list.push({ text: code.slice(start, i), offset: start });
      start = i + 1;
    }
  }
  return list;
}

const normalize = (name) => name.replace(/[`"\[\]]/g, '').toLowerCase().split('.').pop();

export const migrationLockRisk = {
  id: 'migration-lock-risk',
  title: 'Postgres migration that can lock a busy table',
  severity: 'medium',
  category: 'Risky database migrations',
  languages: ['sql', 'python', 'js', 'go'],
  incidents: ['gocardless-lock-queue'],
  why: 'Many ALTER TABLE and CREATE INDEX statements take a lock that blocks reads or writes. If a long query already holds the table, the migration waits in the lock queue, and every new query queues behind the migration. GoCardless\'s API went down for about 15 seconds this way, from a migration that ran in a few hundred milliseconds on its own.',
  fix: 'Start migrations with SET lock_timeout = \'5s\' so they give up instead of blocking traffic, and retry them. Use CREATE INDEX CONCURRENTLY, add foreign keys and CHECK constraints as NOT VALID and VALIDATE them in a later step, and avoid column type changes on large tables.',
  appliesTo(ctx) {
    if (ctx.lang === 'sql') return true;
    return /migrat/i.test(ctx.relPath);
  },
  check(ctx) {
    const code = ctx.code;
    if (/\bENGINE\s*=|AUTO_INCREMENT|\bsqlite\b/i.test(code)) return []; // MySQL / SQLite: different locking rules
    const hasLockTimeout = /lock_timeout/i.test(code);
    const created = new Set();
    for (const m of code.matchAll(/\bcreate\s+(?:temporary\s+|temp\s+|unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?([`"\[]?[\w.]+[`"\]]?)/gi)) created.add(normalize(m[1]));
    const out = [];
    for (const st of statements(code)) {
      const t = st.text;
      let m = /\bcreate\s+(unique\s+)?index\s+(?!concurrently\b)(?:if\s+not\s+exists\s+)?(?:[`"\w.]+\s+)?on\s+(?:only\s+)?([`"\[]?[\w.]+[`"\]]?)/i.exec(t);
      if (m && !created.has(normalize(m[2]))) {
        out.push({ offset: st.offset + m.index, message: `CREATE INDEX on "${normalize(m[2])}" without CONCURRENTLY blocks all writes to the table until the index is built.` });
        continue;
      }
      const alter = /\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?([`"\[]?[\w.]+[`"\]]?)/i.exec(t);
      if (!alter || hasLockTimeout || created.has(normalize(alter[1]))) continue;
      const table = normalize(alter[1]);
      const at = st.offset + alter.index;
      if (/\bforeign\s+key\b|\breferences\b/i.test(t) && !/\bnot\s+valid\b/i.test(t)) {
        out.push({ offset: at, message: `Adds a foreign key on "${table}" without NOT VALID and without lock_timeout, which blocks writes to both tables while every existing row is checked.` });
      } else if (/\balter\s+column\s+[`"\w]+\s+(set\s+data\s+)?type\b/i.test(t)) {
        out.push({ offset: at, message: `Changes a column type on "${table}" without lock_timeout. This usually rewrites the whole table under an exclusive lock.` });
      } else if (/\bset\s+not\s+null\b/i.test(t)) {
        out.push({ offset: at, message: `SET NOT NULL on "${table}" without lock_timeout scans the whole table under an exclusive lock.` });
      } else if (/\badd\s+(constraint\s+\S+\s+)?check\b/i.test(t) && !/\bnot\s+valid\b/i.test(t)) {
        out.push({ offset: at, message: `Adds a CHECK constraint on "${table}" without NOT VALID and without lock_timeout, which scans the table under an exclusive lock.` });
      }
    }
    return out;
  },
};
