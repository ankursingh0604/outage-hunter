// Programmatic API.
export { scan, scanText, loadConfig, validateConfig, UsageError } from './scan.js';
export { RULES, getRule } from './rules/index.js';
export { INCIDENTS, getIncident } from './incidents.js';
export { toJSON, toSARIF, toMarkdown } from './report/formats.js';
export { toHTML } from './report/html.js';
export { renderText } from './report/text.js';
export { VERSION } from './version.js';
