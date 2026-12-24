// Labels of the Getty AAT concepts used in data/published/*.ttl, for the entity pages.
// Writes _data/aatLabels.json (committed), so neither the build nor visitors contact Getty.
// Run after adding a released dataset: node scripts/aat_labels.mjs
// Only ids without a label are fetched; existing labels are kept. Uses the AAT preferred
// term, from each concept's own record (/aat/<id>.json, `_label`): Getty's SPARQL endpoint
// (/sparql.json) is gone since December 2026. Labels that could be fetched are saved even if
// others fail; the script then ends with an error that names the missing ids. The first labels (2026-11-17) came from the owner-checked
// typology and feature-type lists in LOD-AM/ingest (docs/review/2026-11-15_typology.csv,
// 2026-11-16_feature_types.csv) and knowledge-graph,
// because the Getty endpoint was degraded. Node needs NODE_USE_ENV_PROXY=1 behind a proxy.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const OUT = "_data/aatLabels.json";
const labels = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};

const ids = new Set();
for (const f of readdirSync("data/published").filter((f) => f.endsWith(".ttl"))) {
  for (const [, id] of readFileSync(`data/published/${f}`, "utf8").matchAll(/(?:http:\/\/vocab\.getty\.edu\/aat\/|\baat:)(\d+)\b/g)) ids.add(id);
}
const todo = [...ids].filter((id) => !labels[id]);
if (!todo.length) { console.log(`${OUT}: all ${ids.size} AAT ids have a label`); process.exit(0); }

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function labelOf(id) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`https://vocab.getty.edu/aat/${id}.json`, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const record = await res.json();
      if (!String(record.id).endsWith(`/aat/${id}`)) throw new Error(`the answer is about ${record.id}`);
      // Guide terms come as "<copper and copper alloy>"; the pages show them without the brackets
      const label = typeof record._label === "string" ? record._label.replace(/^<(.*)>$/, "$1").trim() : "";
      if (!label) throw new Error("the record has no label");
      return label;
    } catch (e) {
      if (attempt === 3) throw e;
      await wait(attempt * 2000);
    }
  }
}

const failed = [];
const queue = [...todo];
await Promise.all(Array.from({ length: 4 }, async () => { // a few at a time, to go easy on Getty
  while (queue.length) {
    const id = queue.shift();
    try { labels[id] = await labelOf(id); } catch (e) { failed.push(`${id} (${e.message})`); }
  }
}));
if (failed.length < todo.length) {
  const sorted = Object.fromEntries(Object.entries(labels).sort());
  writeFileSync(OUT, JSON.stringify(sorted, null, 1) + "\n");
}
console.log(`${OUT}: ${todo.length - failed.length} of ${todo.length} missing AAT labels added`);
if (failed.length) { console.error(`no label for AAT ${failed.join(", ")}`); process.exit(1); }
