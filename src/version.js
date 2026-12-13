import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const VERSION = pkg.version;
/** https://github.com/<owner>/outage-hunter, from package.json. */
export const REPO_URL = String(pkg.homepage || '').replace(/#.*$/, '');
