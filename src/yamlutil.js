import { parseAllDocuments, isMap, isSeq, isPair, isScalar } from './vendor/yaml.js';

/**
 * Parse every YAML document in a file. Returns [] if the file is not valid
 * YAML (for example a Helm template full of {{ }}), so rules just skip it.
 */
export function parseYaml(text) {
  if (text.includes('{{')) return []; // Helm / Jinja / Go templates are not valid YAML until rendered
  let docs;
  try {
    docs = parseAllDocuments(text, { strict: false, uniqueKeys: false, logLevel: 'silent' });
  } catch {
    return [];
  }
  if (!Array.isArray(docs)) return [];
  const out = [];
  for (const doc of docs) {
    if (doc.errors && doc.errors.length) continue;
    let value;
    try { value = doc.toJS({ maxAliasCount: 100 }); } catch { continue; }
    out.push({ doc, value });
  }
  return out;
}

/** Character offset of the key (or item) at `path` inside a parsed document. */
export function offsetOf(doc, path) {
  let node = doc.contents;
  let offset = node && node.range ? node.range[0] : 0;
  for (const key of path) {
    if (isMap(node)) {
      const pair = node.items.find((p) => isPair(p) && (isScalar(p.key) ? p.key.value : p.key) === key);
      if (!pair) return offset;
      offset = pair.key && pair.key.range ? pair.key.range[0] : offset;
      node = pair.value;
    } else if (isSeq(node)) {
      const item = node.items[key];
      if (!item) return offset;
      offset = item.range ? item.range[0] : offset;
      node = item;
    } else {
      return offset;
    }
  }
  return offset;
}
