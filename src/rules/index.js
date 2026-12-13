import { retryWithoutJitter, retryUnbounded } from './retry.js';
import { missingTimeout } from './timeouts.js';
import { catastrophicRegex } from './regex.js';
import { addOneYear, wallClockDuration } from './time.js';
import { intPrimaryKey, migrationLockRisk } from './migrations.js';

/** Every rule, in the order they are listed in docs. */
export const RULES = [
  retryWithoutJitter,
  retryUnbounded,
  missingTimeout,
  catastrophicRegex,
  migrationLockRisk,
  intPrimaryKey,
  addOneYear,
  wallClockDuration,
];

export function getRule(id) {
  return RULES.find((r) => r.id === id);
}
