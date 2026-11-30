// Data releases from the triplestore (website#21). The triplestore pushes the release it serves to
// the branch `data-release` (LOD-AM/triplestore scripts/publish_website.sh); the workflow
// .github/workflows/data-release.yml runs this script there and opens a pull request for the owner.
//
//   node scripts/data_release.mjs verify <base> <commit>   the commit changes only the release files, and
//                                                          they match data/release-manifest.json
//   node scripts/data_release.mjs changelog <base>         add an entry to _data/dataReleases.js
//   node scripts/data_release.mjs summary <base>           pull request text (Markdown) on stdout
//
// <base> is the website's main the branch was built on (origin/main). Only data/published/*.ttl,
// data/release-manifest.json and data/analyses/ (the analysis runs live in the triplestore: run records,
// their result files and a manifest, LOD-AM/planning#52) may come from the triplestore: everything else on
// the site stays reviewed code. The release holds only publications the owner released (LOD-AM/pipeline).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { Parser, Writer } from "n3";

const [cmd, base, commit] = process.argv.slice(2);
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
const fail = (msg) => { console.error(`data-release: FAIL ${msg}`); process.exit(1); };
const ALLOWED = /^(data\/published\/[A-Za-z0-9_.-]+\.ttl|data\/release-manifest\.json|data\/analyses\/(manifest\.json|runs\/[A-Za-z0-9_.-]+\.ttl|results\/run-[0-9a-f-]{36}\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+))$/;
const MANIFEST = "data/release-manifest.json";
const ANALYSES = "data/analyses", RUNS_MANIFEST = `${ANALYSES}/manifest.json`;
if (!base) fail("usage: node scripts/data_release.mjs verify|changelog|summary <base> [<commit>]");

const ttlAt = (rev) => {
  const out = git("ls-tree", "--name-only", `${rev}:data/published`);
  return new Set(out.split("\n").filter((f) => f.endsWith(".ttl")).map((f) => f.replace(/\.ttl$/, "")));
};
// The triples of a Turtle text as N-Triples lines (the release has no blank nodes)
const triples = (text) => new Set(new Parser().parse(text).map((q) => new Writer({ format: "N-Triples" }).quadToString(q.subject, q.predicate, q.object)));
const changes = () => { // publications added, updated (other triples), reformatted only, removed against <base>
  const before = ttlAt(base), after = new Set(readdirSync("data/published").filter((f) => f.endsWith(".ttl")).map((f) => f.replace(/\.ttl$/, "")));
  const changed = git("diff", "--name-only", base, "--", "data/published").split("\n").filter(Boolean)
    .map((f) => f.replace(/^data\/published\//, "").replace(/\.ttl$/, ""));
  const same = (k) => { // same triples, other bytes (e.g. prefixes)
    const a = triples(git("show", `${base}:data/published/${k}.ttl`)), b = triples(readFileSync(`data/published/${k}.ttl`, "utf8"));
    return a.size === b.size && [...a].every((t) => b.has(t));
  };
  const kept = [...after].filter((k) => before.has(k) && changed.includes(k));
  return {
    added: [...after].filter((k) => !before.has(k)).sort(),
    updated: kept.filter((k) => !same(k)).sort(),
    reformatted: kept.filter(same).sort(),
    removed: [...before].filter((k) => !after.has(k)).sort(),
  };
};
// Analysis runs (planning#52): files under data/analyses/ at <base> and in the working tree; a run is
// runs/<name>-<uuid>.ttl, with its archive link runs/<name>-<uuid>.archive.ttl and results/run-<uuid>/…
const walk = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]) : []);
const analysesAt = (rev) => git("ls-tree", "-r", "--name-only", rev, "--", ANALYSES).split("\n").filter(Boolean);
const runOf = (f) => (f.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/) || [])[1];
const runIds = (files) => new Set(files.filter((f) => f.startsWith(`${ANALYSES}/runs/`) && !f.endsWith(".archive.ttl")).map(runOf).filter(Boolean));
const runChanges = () => {
  const before = analysesAt(base), after = walk(ANALYSES);
  const b = runIds(before), a = runIds(after);
  const changed = git("diff", "--name-only", base, "--", ANALYSES).split("\n").filter(Boolean)
    .concat(git("ls-files", "--others", "--exclude-standard", "--", ANALYSES).split("\n").filter(Boolean));
  const touched = new Set(changed.map(runOf).filter(Boolean));
  return {
    added: [...a].filter((u) => !b.has(u)).sort(),
    updated: [...a].filter((u) => b.has(u) && touched.has(u)).sort(),
    removed: [...b].filter((u) => !a.has(u)).sort(),
  };
};
const runLabel = (u) => { // the run's rdfs:label from its record in the working tree (or at <base>)
  const f = [...walk(ANALYSES), ...analysesAt(base)].find((x) => x.startsWith(`${ANALYSES}/runs/`) && x.endsWith(`${u}.ttl`) && !x.endsWith(".archive.ttl"));
  if (!f) return "";
  const text = existsSync(f) ? readFileSync(f, "utf8") : git("show", `${base}:${f}`);
  const q = new Parser().parse(text).find((t) => t.predicate.value === "http://www.w3.org/2000/01/rdf-schema#label" && t.subject.value.endsWith(`/run/${u}`));
  return q ? q.object.value : "";
};
const manifest = () => JSON.parse(readFileSync(MANIFEST, "utf8"));
const releaseId = () => createHash("sha256").update(readFileSync(MANIFEST)).digest("hex").slice(0, 12);

if (cmd === "verify") {
  if (!commit) fail("verify needs <commit>");
  const touched = git("diff", "--name-only", `${base}...${commit}`).split("\n").filter(Boolean);
  const other = touched.filter((f) => !ALLOWED.test(f));
  if (other.length) fail(`the release commit changes files outside the release: ${other.join(", ")}`);
  if (!touched.length) fail("the release commit changes nothing");
  const m = manifest();
  const c = m.checks || {};
  if (c.terms !== "passed" || c.shacl_violations !== 0 || c.test_materialize !== "passed") fail(`checks did not all pass: ${JSON.stringify(c)}`);
  const listed = new Map((m.publications?.files || []).map((p) => [p.file.replace(/^published\//, ""), p.sha256]));
  const present = readdirSync("data/published").filter((f) => f.endsWith(".ttl"));
  for (const f of present) {
    if (!listed.has(f)) fail(`data/published/${f} is not in the release manifest`);
    const sha = createHash("sha256").update(readFileSync(`data/published/${f}`)).digest("hex");
    if (sha !== listed.get(f)) fail(`data/published/${f}: sha256 differs from the release manifest`);
  }
  for (const f of listed.keys()) if (!present.includes(f)) fail(`data/published/${f} is listed in the manifest but missing`);
  // Analysis runs: exactly the files their manifest lists, with the same sha256
  const runFiles = walk(ANALYSES).filter((f) => f !== RUNS_MANIFEST);
  let runsNote = "";
  if (runFiles.length || existsSync(RUNS_MANIFEST)) {
    if (!existsSync(RUNS_MANIFEST)) fail(`${ANALYSES}/ has files but no manifest.json`);
    const rm = JSON.parse(readFileSync(RUNS_MANIFEST, "utf8"));
    const want = new Map((rm.files || []).map((x) => [`${ANALYSES}/${x.file}`, x.sha256]));
    for (const f of runFiles) {
      if (!want.has(f)) fail(`${f} is not in ${RUNS_MANIFEST}`);
      if (createHash("sha256").update(readFileSync(f)).digest("hex") !== want.get(f)) fail(`${f}: sha256 differs from ${RUNS_MANIFEST}`);
    }
    for (const f of want.keys()) if (!runFiles.includes(f)) fail(`${f} is listed in ${RUNS_MANIFEST} but missing`);
    runsNote = `, ${runIds(runFiles).size} analysis run(s) of LOD-AM/analyses ${String(rm.commit || "?").slice(0, 7)}`;
  }
  console.log(`data-release: ok, ${present.length} publication(s) as in release ${releaseId()}${runsNote}`);
} else if (cmd === "changelog") {
  const { added, updated, removed } = changes();
  const runs = runChanges();
  const runsChanged = runs.added.length + runs.updated.length + runs.removed.length > 0;
  if (!added.length && !updated.length && !removed.length && !runsChanged) {
    console.log("data-release: the triples are unchanged (only the files' formatting differs): no changelog entry");
    process.exit(0);
  }
  const parts = [];
  if (added.length) parts.push(`Added: ${added.join(", ")}.`);
  if (updated.length) parts.push(`Updated: ${updated.join(", ")}.`);
  if (removed.length) parts.push(`Withdrawn: ${removed.join(", ")}.`);
  const short = (u) => u.slice(0, 8);
  if (runs.added.length) parts.push(`Analysis runs added: ${runs.added.map(short).join(", ")}.`);
  if (runs.updated.length) parts.push(`Analysis runs updated: ${runs.updated.map(short).join(", ")}.`);
  if (runs.removed.length) parts.push(`Analysis runs withdrawn: ${runs.removed.map(short).join(", ")}.`);
  const entry = {
    date: new Date().toISOString().slice(0, 10),
    publications: [...added, ...updated],
    changes: `Data release ${releaseId()}. ${parts.join(" ")}`,
  };
  const p = "_data/dataReleases.js";
  const src = readFileSync(p, "utf8");
  const anchor = "export default [\n";
  if (!src.includes(anchor)) fail(`${p}: "export default [" not found`);
  const text = `\t{\n\t\tdate: ${JSON.stringify(entry.date)},\n\t\tpublications: ${JSON.stringify(entry.publications)},\n\t\tchanges: ${JSON.stringify(entry.changes)},\n\t},\n`;
  writeFileSync(p, src.replace(anchor, anchor + text));
  console.log(`data-release: changelog entry added: ${entry.changes}`);
} else if (cmd === "summary") {
  const { added, updated, reformatted, removed } = changes();
  const runs = runChanges();
  const runRows = [...runs.added.map((u) => [u, "added"]), ...runs.updated.map((u) => [u, "updated"]), ...runs.removed.map((u) => [u, "withdrawn"])]
    .map(([u, what]) => `| \`${u.slice(0, 8)}\` | ${what} | ${runLabel(u) || "?"} |`);
  const runsTable = runRows.length
    ? `\n**Analysis runs** (LOD-AM/analyses, live in the triplestore's \`…/graph/analyses\`, planning#52):\n\n| Run | | Label |\n|---|---|---|\n${runRows.join("\n")}\n`
    : "";
  const m = manifest();
  const rows = [];
  for (const k of [...added, ...updated, ...reformatted, ...removed]) {
    const f = `data/published/${k}.ttl`;
    const before = added.includes(k) ? new Set() : triples(git("show", `${base}:${f}`));
    const after = existsSync(f) ? triples(readFileSync(f, "utf8")) : new Set();
    const plus = [...after].filter((t) => !before.has(t)).length, minus = [...before].filter((t) => !after.has(t)).length;
    const what = added.includes(k) ? "added" : removed.includes(k) ? "withdrawn" : reformatted.includes(k) ? "formatting only" : "updated";
    rows.push(`| \`${k}\` | ${what} | ${after.size} | +${plus} / −${minus} |`);
  }
  const formatOnly = !added.length && !updated.length && !removed.length && !runRows.length;
  const short = (c) => (c ? String(c).slice(0, 7) : "?");
  console.log(`Data release \`${releaseId()}\` (manifest sha256), live in the triplestore and pushed by its
\`scripts/publish_website.sh\` (website#21). Built by LOD-AM/pipeline ${short(m.pipeline?.commit)} with
LOD-AM/knowledge-graph ${short(m.knowledge_graph?.commit)}, created ${m.created || "?"}.

${rows.length ? `| Publication | | Triples | Change |\n|---|---|---:|---:|\n${rows.join("\n")}\n` : "The publications are unchanged.\n"}${runsTable}
The workflow checked that only the release files changed and that they match their manifests and fetched
missing AAT labels. ${formatOnly
    ? "**The triples are unchanged**: only the files' formatting differs (e.g. prefixes), so no changelog entry was added and the pages stay the same. Merge it to keep the files in step with the triplestore, or close it."
    : "It added a changelog entry to `_data/dataReleases.js`."}

**Before merging (owner):**
- ${formatOnly ? "nothing to write;" : "the changelog text is shown on /data/: rewrite it to say what changed;"}
- if \`npm run check:queries\` fails, an example query no longer fits the data (queries/README.md);
- merging deploys the new entity pages.`);
} else fail(`unknown command ${cmd}`);
