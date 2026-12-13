/** Every rule, in the order they are listed in docs. */
export const RULES = [];

export function getRule(id) {
  return RULES.find((r) => r.id === id);
}
