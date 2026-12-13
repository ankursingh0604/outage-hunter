export const SEVERITIES = ['low', 'medium', 'high'];
export const rank = (s) => SEVERITIES.indexOf(s) + 1;
export const isSeverity = (s) => SEVERITIES.includes(s);
