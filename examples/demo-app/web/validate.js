// Validates the "display name" field on the signup form.
const DISPLAY_NAME = /^(\w+\s?)*$/;

export function isValidDisplayName(name) {
  return DISPLAY_NAME.test(name);
}

// Fine: linear-time pattern.
export const isSlug = (s) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
