// After a GitHub release of the website: put its version, date and Zenodo DOI into _data/metadata.js
// ("Cite this record") and version and date into CITATION.cff. The workflow
// .github/workflows/release-metadata.yml runs it and opens a pull request for the owner.
//
//   node scripts/release_metadata.mjs <tag> [minutes to wait for Zenodo, default 20]
//
// Zenodo archives each release and gives it its own DOI some seconds later. The archive is found by
// the link to exactly this tag, never just "the latest one". If Zenodo has none in time, nothing is changed.
// CITATION.cff keeps the DOI of all versions (CONCEPT): it is archived before the version's DOI exists.
// Node needs NODE_USE_ENV_PROXY=1 behind a proxy.
import { readFileSync, writeFileSync } from "node:fs";

const CONCEPT = "21299713";   // 10.5281/zenodo.21299713: all versions of the website
const REPO = "https://github.com/LOD-AM/website";
const [tag, minutes = "20"] = process.argv.slice(2);
const fail = (msg) => { console.error(`release-metadata: FAIL ${msg}`); process.exit(1); };
if (!/^\d+(\.\d+){1,3}$/.test(tag || "")) fail(`"${tag || ""}" is not a version tag like 1.0.0`);
if (!/^\d+(\.\d+)?$/.test(minutes)) fail(`"${minutes}" is not a number of minutes`);

async function find() {
  const q = new URLSearchParams({ q: `conceptrecid:${CONCEPT}`, all_versions: "true", sort: "mostrecent", size: "25" });
  const res = await fetch(`https://zenodo.org/api/records?${q}`, {
    headers: { "user-agent": "release-metadata-script/1.0" },   // Zenodo answers Node's default name with 403
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const link = `${REPO}/tree/${tag}`.toLowerCase();
  // Newest first: a tag archived twice counts with its last archive
  return (await res.json()).hits.hits.filter((r) => String(r.conceptrecid) === CONCEPT)
    .sort((a, b) => b.created.localeCompare(a.created))
    .find((r) => (r.metadata.related_identifiers || []).some((x) => x.identifier.toLowerCase() === link));
}

const until = Date.now() + Number(minutes) * 60_000;
let record, problem;
for (;;) {
  try { record = await find(); problem = "no archive of this tag"; } catch (e) { problem = e.message; }
  if (record || Date.now() >= until) break;
  console.log(`Zenodo: ${problem}, trying again`);
  await new Promise((resolve) => setTimeout(resolve, 30_000));
}
if (!record) fail(`Zenodo: ${problem} (${tag})`);

const doi = record.doi, date = record.metadata.publication_date;
if (!/^10\.5281\/zenodo\.\d+$/.test(doi)) fail(`unexpected DOI ${doi}`);
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(`unexpected date ${date}`);

// Each line must be there exactly once; both files are written only if everything fits
const edit = (file, changes) => {
  let text = readFileSync(file, "utf8");
  for (const [re, line] of changes) {
    if ((text.match(new RegExp(re, "gm")) || []).length !== 1) fail(`${file}: expected one line like ${re}`);
    text = text.replace(new RegExp(re, "m"), () => line);
  }
  return [file, text];
};
const files = [
  edit("_data/metadata.js", [["^\\trelease: \\{.*\\},$", `\trelease: { version: "${tag}", doi: "${doi}", date: "${date}" },`]]),
  edit("CITATION.cff", [["^version: .*$", `version: "${tag}"`], ["^date-released: .*$", `date-released: "${date}"`]]),
];
for (const [file, text] of files) writeFileSync(file, text);
console.log(`release-metadata: ok, version ${tag}, doi:${doi}, ${date}`);
