import { readFileSync } from 'node:fs';

const data = JSON.parse(readFileSync(new URL('../data/incidents.json', import.meta.url), 'utf8'));

/** All incidents, keyed by id. */
export const INCIDENTS = new Map(data.incidents.map((i) => [i.id, i]));

export function getIncident(id) {
  const incident = INCIDENTS.get(id);
  if (!incident) throw new Error(`Unknown incident id: ${id}`);
  return incident;
}

/** "Jun 12, 2025" style date, or "" when the source gives no date. */
export function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
  return `${month} ${d}, ${y}`;
}

/** Short human label for an incident: "Google Cloud, Jun 12, 2025". */
export function incidentLabel(incident) {
  const date = formatDate(incident.date);
  return date ? `${incident.company}, ${date}` : incident.company;
}
