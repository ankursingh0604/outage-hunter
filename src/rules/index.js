import { retryWithoutJitter, retryUnbounded } from './retry.js';
import { missingTimeout } from './timeouts.js';
import { catastrophicRegex } from './regex.js';

/** Every rule, in the order they are listed in docs. */
export const RULES = [
  retryWithoutJitter,
  retryUnbounded,
  missingTimeout,
  catastrophicRegex,
];

export function getRule(id) {
  return RULES.find((r) => r.id === id);
}
