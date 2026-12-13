import { retryWithoutJitter, retryUnbounded } from './retry.js';

/** Every rule, in the order they are listed in docs. */
export const RULES = [
  retryWithoutJitter,
  retryUnbounded,
];

export function getRule(id) {
  return RULES.find((r) => r.id === id);
}
