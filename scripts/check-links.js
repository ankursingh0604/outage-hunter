#!/usr/bin/env node
// Checks that every cited postmortem URL still loads. Run weekly in CI so a
// dead citation is caught before a user finds it. Some sites block automated
// clients (for example reddit.com returns 403); those are reported as
// "blocked", not as broken, and the incident's evidence notes how it was verified.
import { INCIDENTS } from '../src/incidents.js';

const TIMEOUT_MS = 20000;
const UA = 'Mozilla/5.0 (compatible; outage-hunter-link-check; +https://www.npmjs.com/package/outage-hunter)';

async function probe(url) {
  for (const method of ['HEAD', 'GET']) {
    try {
      const res = await fetch(url, { method, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': UA } });
      if (res.ok) return { ok: true, status: res.status };
      if (method === 'GET') return { ok: false, status: res.status };
    } catch (e) {
      if (method === 'GET') return { ok: false, status: e.name === 'TimeoutError' ? 'timeout' : e.message };
    }
  }
  return { ok: false, status: 'unknown' };
}

const results = await Promise.all([...INCIDENTS.values()].map(async (i) => ({ i, ...(await probe(i.url)) })));
let broken = 0;
for (const { i, ok, status } of results) {
  const blocked = status === 403 || status === 429;
  const tag = ok ? 'ok     ' : blocked ? 'blocked' : 'BROKEN ';
  if (!ok && !blocked) broken++;
  console.log(`${tag} ${String(status).padEnd(8)} ${i.id.padEnd(26)} ${i.url}`);
}
if (broken) {
  console.error(`\n${broken} citation link(s) look broken. Check them by hand; replace with an archived copy if the source moved.`);
  process.exit(1);
}
