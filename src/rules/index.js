import { retryWithoutJitter, retryUnbounded } from './retry.js';
import { missingTimeout } from './timeouts.js';
import { catastrophicRegex } from './regex.js';
import { addOneYear, wallClockDuration } from './time.js';
import { missingMemoryLimit, sameLivenessReadiness, deprecatedMasterLabel } from './kubernetes.js';
import { intPrimaryKey, migrationLockRisk } from './migrations.js';
import { unpinnedAction, curlPipeShell, deployWithoutGate, singleAzDatabase } from './ci.js';

/** Every rule, in the order they are listed in docs. */
export const RULES = [
  retryWithoutJitter,
  retryUnbounded,
  missingTimeout,
  catastrophicRegex,
  deployWithoutGate,
  migrationLockRisk,
  intPrimaryKey,
  addOneYear,
  wallClockDuration,
  deprecatedMasterLabel,
  missingMemoryLimit,
  sameLivenessReadiness,
  curlPipeShell,
  unpinnedAction,
  singleAzDatabase,
];

export function getRule(id) {
  return RULES.find((r) => r.id === id);
}
