// Sanity checks on the built site in _site/ (run after `npm run build`).
// Optional argument: another output folder, e.g. node scripts/check_build.mjs /tmp/site
// - required files exist
// - every non-draft post in content/blog/ has a page, drafts have none
// - internal links and assets (href/src starting with "/") resolve
// - every script and stylesheet has the version in its address (?v=...) and is part of it (_config/assets.js), so
//   browsers don't mix cached old files with new ones after an update
// - every script loaded without type="module" parses as a classic script: a package update can turn a file into
//   an ES module, which the browser then refuses (leaflet.markercluster 2.0 would have taken the site map down)
// - every post page has parseable schema.org JSON-LD (BlogPosting), the home page WebSite
// - every post has its preview card (og:image under /img/og/, planning#66)
// - code blocks hold no raw HTML tags (only the highlighter's spans): unescaped code loses its
//   `<placeholders>` to the browser (planning#65)
// - every LOD-AM record in data/published/*.ttl (/id/<kind>/<uuid>) has its page, and the
//   released files are downloadable under /data/; so has every analysis run in data/analyses/runs/
//   (/id/run/<uuid>, planning#52)
// - the search index (Pagefind, planning#17) exists and holds every post and record page
// - the sitemap lists every page under /id/ (record pages from `lodam.records`; a paginated template without
//   `addAllPagesToCollections` puts only its first page there)
// - every property drawn in the data model diagram and every namespace in its vocabulary list
//   occurs in the released data (website#20), so the picture can't drift from what is published
// - the full dump /data/lod-am.ttl (stored as .gz) holds exactly the triples of data/published/*.ttl, and the VoID
//   description /data/void.ttl parses and names the dump, each released file and the right counts (website#19)
// - every find page cites all publications its data come from, also those of its analyses
// - visitor statistics (docs/statistics.md): the script is on the pages only if a website id is set, and
//   then the privacy policy must not say that there is no web analytics
import { Parser } from "n3";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, extname, basename } from "node:path";
import { Script } from "node:vm";
import { gunzipSync } from "node:zlib";
import metadata from "../_data/metadata.js";
import assetVersion from "../_data/assetVersion.js";
import { assets } from "../_config/assets.js";

const SITE = process.argv[2] || "_site";
const errors = [];

for (const f of ["index.html", "404.html", "feed/feed.xml", "sitemap.xml", "robots.txt", "blog/index.html"]) {
  if (!existsSync(join(SITE, f))) errors.push(`missing ${f}`);
}

// schema.org JSON-LD: present, parseable, of the expected type
function checkJsonLd(file, type) {
  const blocks = [...readFileSync(file, "utf8").matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  if (!blocks.length) return errors.push(`${file}: no JSON-LD`);
  for (const [, json] of blocks) {
    let data;
    try { data = JSON.parse(json); } catch (e) { errors.push(`${file}: JSON-LD doesn't parse (${e.message})`); continue; }
    const types = (data["@graph"] || [data]).map((x) => x["@type"]);
    if (!types.includes(type)) errors.push(`${file}: JSON-LD has no ${type}`);
  }
}
if (existsSync(join(SITE, "index.html"))) checkJsonLd(join(SITE, "index.html"), "WebSite");

const postsDir = "content/blog";
let posts = 0;
for (const f of readdirSync(postsDir).filter((f) => extname(f) === ".md")) {
  const fm = (readFileSync(join(postsDir, f), "utf8").match(/^---\n([\s\S]*?)\n---/) || [, ""])[1];
  if (/^permalink:/m.test(fm)) continue;
  const page = join(SITE, "blog", basename(f, ".md"), "index.html");
  const draft = /^draft:\s*true\s*$/m.test(fm);
  if (draft && existsSync(page)) errors.push(`draft is published: ${f}`);
  if (!draft && !existsSync(page)) errors.push(`post has no page: ${f}`);
  if (!draft && existsSync(page)) checkJsonLd(page, "BlogPosting");
  if (!draft && existsSync(page)) checkCodeBlocks(page);
  if (!draft && existsSync(page)) checkPreview(page);
  if (!draft) posts++;
}

// the post's preview image (og:image, _config/postCards.js) exists in the build
function checkPreview(file) {
  const url = (readFileSync(file, "utf8").match(/<meta property="og:image" content="([^"]+)"/) || [])[1];
  if (!url || !url.includes("/img/og/")) return errors.push(`${file}: no preview card in og:image`);
  if (!existsSync(join(SITE, decodeURIComponent(new URL(url).pathname)))) errors.push(`${file}: preview card missing: ${url}`);
}

function checkCodeBlocks(file) {
  for (const [, code] of readFileSync(file, "utf8").matchAll(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/g)) {
    const tag = code.match(/<(?!\/?span[\s>])\/?[a-zA-Z][^>]*>/);
    if (tag) errors.push(`${file}: raw HTML ${tag[0]} in a code block (unescaped code)`);
  }
}

function* htmlFiles(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* htmlFiles(p);
    else if (p.endsWith(".html")) yield p;
  }
}

// Visitor statistics: what the pages do and what the privacy policy says must agree
const stats = metadata.statistics;
if (existsSync(join(SITE, "index.html"))) {
  const loaded = readFileSync(join(SITE, "index.html"), "utf8").includes(`src="${stats.script}"`);
  if (loaded !== Boolean(stats.websiteId)) errors.push(`index.html: the statistics script is ${loaded ? "" : "not "}on the page, but websiteId is ${stats.websiteId ? "set" : "empty"}`);
  const policy = existsSync(join(SITE, "privacy/index.html")) ? readFileSync(join(SITE, "privacy/index.html"), "utf8") : "";
  if (stats.websiteId && (/no web analytics/i.test(policy) || !/Umami/.test(policy))) errors.push("/privacy/: statistics are on, but the privacy policy doesn't describe them (docs/statistics.md)");
}

let links = 0;
const classicScripts = new Set();
const loaded = new Map();   // address of a script or stylesheet → a page that loads it
const linkOk = new Map();   // path → exists; a million links lead to far fewer addresses
for (const file of htmlFiles(SITE)) {
  const html = readFileSync(file, "utf8");
  for (const [tag, url] of html.matchAll(/<script\b[^>]*?\ssrc="(\/[^"#?]*)[^>]*>/g)) if (!/\stype="module"/.test(tag)) classicScripts.add(url);
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
    const url = tag.startsWith("<script") ? tag.match(/\ssrc="(\/[^"]*)"/)?.[1] : /\srel="stylesheet"/.test(tag) && tag.match(/\shref="(\/[^"]*)"/)?.[1];
    if (url && !loaded.has(url)) loaded.set(url, file);
  }
  for (const [, url] of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
    if (url.startsWith("//")) continue; // protocol-relative = external
    if (url === stats.script) continue;  // served by the reverse proxy, not part of the build
    links++;
    let path;
    try { path = decodeURIComponent(url); } catch { errors.push(`${file}: bad URL ${url}`); continue; }
    if (!linkOk.has(path)) {
      const target = join(SITE, path === "/data/lod-am.ttl" ? `${path}.gz` : path);   // stored compressed, served without .gz
      linkOk.set(path, existsSync(target) && (statSync(target).isFile() || existsSync(join(target, "index.html"))));
    }
    if (!linkOk.get(path)) errors.push(`${file}: broken internal link ${url}`);
  }
}
for (const [url, file] of loaded) {
  if (url === stats.script || url.startsWith("/dist/")) continue;   // not part of the build; bundles have a hash as their name
  const [address, query] = url.split("?");
  if (query !== `v=${assetVersion}`) errors.push(`${file}: ${url} without the current version (?v={{ assetVersion }})`);
  if (!assets[address]) errors.push(`${file}: ${address} is not in _config/assets.js, so a change of it would not change the version`);
}
for (const url of classicScripts) {
  const file = join(SITE, url);
  if (!existsSync(file)) continue;   // reported as a broken link, or served by the reverse proxy
  try { new Script(readFileSync(file, "utf8")); } catch (e) { errors.push(`${url}: does not run as a classic script (${e.message}); load it with type="module" or use another build of the package`); }
}

// Triples of a record in a released file: the record and its helper nodes (<record>/...). Counted once per
// file for all its records: searching the file again for each record took most of the check's time.
const parsed = new Map(), indexes = new Map();
function indexOf(path) {
  if (!parsed.has(path)) parsed.set(path, new Parser().parse(readFileSync(path, "utf8")));
  if (!indexes.has(path)) {
    const triples = new Map(), subjects = new Set();   // record → number of triples; every subject
    for (const { subject: { value } } of parsed.get(path)) {
      subjects.add(value);
      const record = value.match(/^https:\/\/w3id\.org\/lod-am\/id\/[^/]+\/[^/]+/)?.[0];
      if (record) triples.set(record, (triples.get(record) || 0) + 1);
    }
    indexes.set(path, { triples, subjects });
  }
  return indexes.get(path);
}
const ownCount = (path, iri) => indexOf(path).triples.get(iri) || 0;
const ownQuadsHave = (path, subject) => indexOf(path).subjects.has(subject);
// Every measurement of an analysis is on its page as reported: the number, "< x", "≤ x" or "not detected";
// a find's page shows those of all its analyses (which its list of analyses names).
// (When the data moved to another property for upper limits, the pages showed "–" for 4,261 values.)
const AFX = "http://purl.allotrope.org/ontologies/property#";
const valueOf = new Map(), resultsOf = new Map(), valuesRead = new Set();   // measurement → text, analysis → measurements
function readValues(path) {
  if (!valuesRead.has(path)) {
    valuesRead.add(path);
    if (!parsed.has(path)) parsed.set(path, new Parser().parse(readFileSync(path, "utf8")));
    const m = valueOf, of = resultsOf;
    for (const { subject: s, predicate: p, object: o } of parsed.get(path)) {
      if (p.value === AFX + "AFX_0000395") of.set(s.value, [...(of.get(s.value) || []), o.value]);
      else if (p.value === "http://qudt.org/schema/qudt#numericValue" || p.value === "http://qudt.org/schema/qudt/numericValue") m.set(s.value, o.value);
      else if (p.value === AFX + "AFX_0000675") m.set(s.value, `< ${o.value}`);
      else if (p.value === AFX + "AFX_0000676") m.set(s.value, `≤ ${o.value}`);
      else if (o.value === "https://w3id.org/lod-am/id/not_detected") m.set(s.value, "not detected");
    }
  }
}
function checkValues(iri, html, analyses) {
  const want = analyses.flatMap((a) => [...new Set(resultsOf.get(a) || [])]).map((x) => valueOf.get(x) ?? `no value (${x})`).sort();
  const got = [...html.matchAll(/<td class="text-end entity-num">([\s\S]*?)<\/td>/g)]
    .map((c) => c[1].replace(/<[^>]*>/g, "").replaceAll("&lt;", "<").trim())
    .filter((x) => x).map((x) => (x === "n.d." ? "not detected" : x)).sort();   // several analyses in one table: empty = not analysed
  if (want.join("|") !== got.join("|")) errors.push(`${iri}: values on the page (${got.join(", ")}) are not those in the data (${want.join(", ")})`);
}

// A record's page and its Turtle and JSON-LD downloads (planning#13), which hold the record's own triples
function checkRecordPage(path, iri) {
  const [kind, uuid] = iri.slice("https://w3id.org/lod-am/id/".length).split("/");
  records++;
  if (!existsSync(join(SITE, "id", kind, uuid, "index.html"))) errors.push(`no page for ${iri}`);
  const base = join(SITE, "id", kind, uuid);
  if (!existsSync(base + ".ttl") || !existsSync(base + ".jsonld")) { errors.push(`no Turtle/JSON-LD download for ${iri}`); return; }
  try {
    const n = new Parser().parse(readFileSync(base + ".ttl", "utf8")).length;
    const own = ownCount(path, iri);
    if (n !== own) errors.push(`${iri}.ttl: ${n} triples, expected ${own}`);
    // The object name as reported (planning#108) is a key fact of the find's page
    if (kind === "find" && ownQuadsHave(path, iri + "/object_name_as_reported") && !readFileSync(join(base, "index.html"), "utf8").includes("<dt>Name in the publication</dt>"))
      errors.push(`${iri}: object name as reported not on the page`);
    if (kind === "analysis" || kind === "find") {
      const html = readFileSync(join(base, "index.html"), "utf8");
      // the find's own list of analyses: links to analyses from their own section on
      const analyses = kind === "analysis" ? [iri] : [...new Set([...html.matchAll(/<li><a href="(\/id\/analysis\/[0-9a-f-]{36})\/"/g)].map((x) => "https://w3id.org/lod-am" + x[1]))];
      if (!analyses.length) errors.push(`${iri}: no analysis on the find's page`);
      checkValues(iri, html, analyses);
    }
    const doc = JSON.parse(readFileSync(base + ".jsonld", "utf8"));
    if (!doc["@graph"]?.some((x) => x["@id"] === iri)) errors.push(`${iri}.jsonld: record node missing`);
  } catch (e) { errors.push(`${iri}: download does not parse (${e.message})`); }
}

// Entity pages (website#18)
let records = 0;
const KINDS = ["site", "feature", "find", "analysis", "type", "period", "culture", "chronology", "region", "lab", "pub"];   // pub: publications by stored uuid (planning#70)
if (existsSync("data/published")) {
  for (const f of readdirSync("data/published").filter((f) => f.endsWith(".ttl"))) readValues(join("data/published", f));
  for (const f of readdirSync("data/published").filter((f) => f.endsWith(".ttl"))) {
    if (!existsSync(join(SITE, "data", f))) errors.push(`released data not downloadable: /data/${f}`);
    // records, and the records behind helper nodes (<record>/<role>, e.g. a site's place)
    const ids = new Set((readFileSync(join("data/published", f), "utf8").match(/https:\/\/w3id\.org\/lod-am\/id\/[a-z]+\/[0-9a-f-]{36}/g) || []));
    for (const iri of ids) {
      const kind = iri.slice("https://w3id.org/lod-am/id/".length).split("/")[0];
      if (KINDS.includes(kind)) checkRecordPage(join("data/published", f), iri);
    }
  }
}
// Analysis runs (planning#52): one page per run record in data/analyses/runs/ (not the archive links)
if (existsSync("data/analyses/runs")) {
  for (const f of readdirSync("data/analyses/runs").filter((f) => f.endsWith(".ttl") && !f.endsWith(".archive.ttl"))) {
    const ids = new Set((readFileSync(join("data/analyses/runs", f), "utf8").match(/https:\/\/w3id\.org\/lod-am\/id\/run\/[0-9a-f-]{36}/g) || []));
    if (!ids.size) errors.push(`data/analyses/runs/${f}: no run IRI`);
    for (const iri of ids) checkRecordPage(join("data/analyses/runs", f), iri);
  }
}

// Long list tables: the page has the first rows, all rows are in /data/rows/<hash>.json (table-filter.js).
// The four lists of records are complete, and every link in a file leads to a page or file.
{
  const rowsOf = (html) => html.match(/data-rows="([^"]+)"/)?.[1];
  const listed = { sites: "site", features: "feature", finds: "find", analyses: "analysis" };
  for (const [slug, kind] of Object.entries(listed)) {
    const page = join(SITE, "data", slug, "index.html"), dir = join(SITE, "id", kind);
    if (!existsSync(page) || !existsSync(dir)) continue;
    const html = readFileSync(page, "utf8"), file = rowsOf(html);
    if (file && !existsSync(join(SITE, file))) { errors.push(`/data/${slug}/: ${file} missing`); continue; }
    const hrefs = new Set(file ? JSON.parse(readFileSync(join(SITE, file), "utf8")).values.map((v) => v[1]) : [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]));
    const missing = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !hrefs.has(`/id/${kind}/${d.name}/`));
    if (missing.length) errors.push(`/data/${slug}/: ${missing.length} records not in the list, e.g. ${missing[0].name}`);
  }
  const rowsDir = join(SITE, "data", "rows");
  for (const f of existsSync(rowsDir) ? readdirSync(rowsDir) : []) {
    const { values, rows } = JSON.parse(readFileSync(join(rowsDir, f), "utf8"));
    if (rows.some((r) => r.some((c) => c.some((i) => !values[i])))) errors.push(`/data/rows/${f}: a row names a value that is not in the file`);
    for (const href of new Set(values.map((v) => v[1]).filter((h) => h?.startsWith("/")))) {
      const p = join(SITE, decodeURIComponent(href));
      if (!existsSync(href.endsWith("/") ? join(p, "index.html") : p)) errors.push(`/data/rows/${f}: broken link ${href}`);
    }
  }
}

// Data page (planning#15): every released file is in the data changelog, and the
// schema.org Dataset is valid JSON naming every download
{
  const { default: releases } = await import(new URL("../_data/dataReleases.js", import.meta.url));
  const released = new Set(releases.flatMap((r) => r.publications));
  for (const f of existsSync("data/published") ? readdirSync("data/published").filter((f) => f.endsWith(".ttl")) : []) {
    if (!released.has(f.replace(/\.ttl$/, ""))) errors.push(`data/published/${f} has no entry in _data/dataReleases.js`);
  }
  const html = readFileSync(join(SITE, "data", "index.html"), "utf8");
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  try {
    const ds = JSON.parse(m[1]);
    if (ds["@type"] !== "Dataset" || !ds.name || !ds.description || !ds.license) errors.push("/data/: Dataset JSON-LD lacks @type, name, description or license");
    for (const f of readdirSync("data/published").filter((f) => f.endsWith(".ttl")))
      if (!ds.distribution?.some((d) => d.contentUrl.endsWith(`/data/${f}`))) errors.push(`/data/: Dataset JSON-LD has no distribution for ${f}`);
  } catch (e) { errors.push(`/data/: no valid Dataset JSON-LD (${e.message})`); }
}

// Site maps (planning#18): every released site lies inside the map area, and its page shows the
// map with the site highlighted. A site outside the
// area: widen EXTENT in scripts/map/build_maps.py and run it again.
{
  const m = existsSync("_data/siteMaps.json") ? JSON.parse(readFileSync("_data/siteMaps.json", "utf8")) : null;
  if (m && !existsSync(join(SITE, m.overview.src))) errors.push(`map overview missing: ${m.overview.src}`);
  // the markers of all pages come from one file (content/data/map-sites.11ty.js)
  const markersFile = join(SITE, "img/maps/markers.json");
  const onMap = new Set(existsSync(markersFile) ? JSON.parse(readFileSync(markersFile, "utf8")).map((x) => x[3]) : []);
  if (m && !existsSync(join(SITE, "img/maps/markers.svg"))) errors.push("map markers missing: /img/maps/markers.svg");
  for (const f of existsSync("data/published") ? readdirSync("data/published").filter((f) => f.endsWith(".ttl")) : []) {
    const text = readFileSync(join("data/published", f), "utf8");
    for (const g of text.matchAll(/<https:\/\/w3id\.org\/lod-am\/id\/site\/([0-9a-f-]{36})\/geometry>[^.]*?asWKT\s+"POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)"/gs)) {
      const [lon, lat] = [Number(g[2]), Number(g[3])];
      const e = m?.extent;
      if (!e || lon < e.west || lon > e.east || lat < e.south || lat > e.north)
        errors.push(`site ${g[1]} (${lat} N, ${lon} E) is outside the map area: widen EXTENT in scripts/map/build_maps.py`);
      if (!onMap.has(`/id/site/${g[1]}/`)) errors.push(`site ${g[1]} is missing in /img/maps/markers.json`);
      const page = join(SITE, "id", "site", g[1], "index.html");
      if (existsSync(page) && !readFileSync(page, "utf8").includes('site-map__marker site-map__marker--current')) errors.push(`site page ${g[1]} shows no map`);
    }
  }
}

// Phase, culture and region pages: the map and the list show exactly the sites dated to the phase (or to a phase of the
// culture), directly or through a feature, or falling within the region, read here from the released data on its own.
if (existsSync("data/published") && existsSync("_data/siteMaps.json")) {
  const C = "http://www.cidoc-crm.org/cidoc-crm/", kindOf = (i) => i.match(/\/id\/([a-z]+)\/[^/]+$/)?.[1];   // records only, not their nodes (site/<uuid>/place)
  const partOf = new Map(), datedTo = new Map(), cultureOf = new Map(), within = new Map(), placeOf = new Map();
  const put = (m, k, v) => (m.has(k) ? m.get(k) : m.set(k, new Set()).get(k)).add(v);
  for (const f of readdirSync("data/published").filter((f) => f.endsWith(".ttl")))
    for (const q of parsed.get(join("data/published", f)) || []) {
      const s = q.subject.value, p = q.predicate.value, o = q.object.value;
      if (p === C + "P46i_forms_part_of") put(partOf, s, o);
      if (p === C + "P8i_witnessed") put(datedTo, o, s);
      if (p === C + "P89_falls_within" && kindOf(o) === "region") put(within, o, s);
      if (p === C + "P53_has_former_or_current_location" && kindOf(s) === "site") put(placeOf, o, s);
      if (p === C + "P9_consists_of" && kindOf(s) === "culture") put(cultureOf, s, o);
    }
  const siteOf = (x) => (kindOf(x) === "site" ? [x] : [...(partOf.get(x) || [])].flatMap(siteOf));
  const sitesOf = (ph) => [...(datedTo.get(ph) || [])].flatMap(siteOf);
  const want = new Map([...datedTo.keys()].map((ph) => [ph, new Set(sitesOf(ph))]));
  for (const [c, phases] of cultureOf) want.set(c, new Set([...phases].flatMap(sitesOf)));
  for (const [r, xs] of within) want.set(r, new Set([...xs].flatMap((x) => (kindOf(x) === "site" ? [x] : [...(placeOf.get(x) || [])]))));
  for (const [iri, sites] of want) {
    const page = join(SITE, new URL(iri).pathname.replace("/lod-am/", "/"), "index.html");
    if (!sites.size || !existsSync(page)) continue;
    const html = readFileSync(page, "utf8");
    const listed = Number(html.match(/Sites (?:dated to this phase|of this culture|in this region) <span[^>]*>\(([\d,]+)\)/)?.[1].replaceAll(",", ""));
    if (listed !== sites.size) errors.push(`${iri}: lists ${listed} sites, the data has ${sites.size}`);
    const shown = new Set((html.match(/data-only="([^"]*)"/)?.[1] || "").split(" ").filter(Boolean));
    const ids = [...sites].map((x) => x.split("/").at(-1));
    if (ids.length !== shown.size || ids.some((x) => !shown.has(x))) errors.push(`${iri}: map shows ${shown.size} sites, the data has ${ids.length}`);
  }
  if (!want.size) errors.push("no phase with sites found in the released data");
}

// Every find page names all publications its data come from: the one that documents the find and those of its
// analyses, as links and in "Data from …" of the citation (docs/components.md, "Cite and download")
{
  const DOC = "http://www.cidoc-crm.org/cidoc-crm/P70i_is_documented_in", FROM = "http://www.cidoc-crm.org/extensions/crmsci/O3_sampled_from";
  const docs = new Map(), sampled = [], pubsOf = new Map();
  for (const f of readdirSync("data/published").filter((f) => f.endsWith(".ttl")))
    for (const q of parsed.get(join("data/published", f)) || []) {
      const s = q.subject.value, o = q.object.value;
      if (q.predicate.value === DOC) docs.set(s, (docs.get(s) || new Set()).add(o));
      if (q.predicate.value === FROM) sampled.push([s.replace(/\/sampling$/, ""), o.match(/^.*\/id\/find\/[0-9a-f-]{36}/)?.[0]]);
    }
  for (const [s, pubs] of docs) if (/\/id\/find\/[0-9a-f-]{36}$/.test(s)) pubsOf.set(s, new Set(pubs));
  for (const [a, find] of sampled) for (const p of docs.get(a) || []) if (pubsOf.has(find)) pubsOf.get(find).add(p);
  for (const [find, pubs] of pubsOf) {
    const page = join(SITE, new URL(find).pathname.replace("/lod-am/", "/"), "index.html");
    if (!existsSync(page)) continue;
    const html = readFileSync(page, "utf8"), cited = html.match(/\. Data from ([^<]*)\.<\/p>/)?.[1].split("; ").length || 0;
    const unlinked = [...pubs].filter((p) => !html.includes(`href="${new URL(p).pathname.replace("/lod-am/", "/")}/"`));
    if (cited !== pubs.size || unlinked.length) errors.push(`${find}: the page cites ${cited} of ${pubs.size} publications its data come from${unlinked.length ? `, no link to ${unlinked.join(", ")}` : ""}`);
  }
  if (!pubsOf.size) errors.push("no find with a publication found in the released data");
}

// A publication with editors but no authors is cited by its editors, never as "Anonymous"
{
  const byPub = new Map();
  for (const f of readdirSync("data/published").filter((f) => f.endsWith(".ttl")))
    for (const q of parsed.get(join("data/published", f)) || []) {
      const m = q.predicate.value.match(/^http:\/\/purl\.org\/dc\/elements\/1\.1\/(creator|contributor)$/);
      if (m) byPub.set(q.subject.value, { ...byPub.get(q.subject.value), [m[1]]: q.object.value });
    }
  for (const [iri, { creator, contributor }] of byPub) {
    if (creator || !contributor) continue;
    const page = join(SITE, new URL(iri).pathname.replace("/lod-am/", "/"), "index.html");
    if (existsSync(page) && readFileSync(page, "utf8").includes("Anonymous")) errors.push(`${iri}: cited as "Anonymous", but it has editors (${contributor})`);
  }
}

// Data model page (website#20): the diagram and the vocabulary list name only what the released
// data and the published analysis runs use. A property drawn but no longer used (or renamed in
// CONVENTIONS.md) fails here.
{
  const { default: model } = await import(new URL("../_data/dataModel.js", import.meta.url));
  const ttlIn = (dir) => existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".ttl")).map((f) => readFileSync(join(dir, f), "utf8")) : [];
  const ttl = [...ttlIn("data/published"), ...ttlIn(join("data", "analyses", "runs"))].join("\n");
  if (ttl) {
    for (const e of model.edges) for (const p of e.props)
      if (!ttl.includes(p)) errors.push(`/data/model/: "${e.fromTitle} ${e.label} ${e.toTitle}" uses ${p}, which the released data don't contain`);
    for (const v of model.vocabularies)
      if (!ttl.includes(v.ns)) errors.push(`/data/model/: namespace of ${v.name} (${v.ns}) not in the released data`);
  }
  if (!existsSync(join(SITE, "data", "model", "index.html"))) errors.push("missing data/model/index.html");
}

// Full dump and VoID (website#19)
{
  const files = existsSync("data/published") ? readdirSync("data/published").filter((f) => f.endsWith(".ttl")) : [];
  const key = (q) => [q.subject, q.predicate, q.object].map((t) => t.termType === "BlankNode" ? "_" : t.termType + t.value + (t.language || "") + (t.datatype?.value || "")).join(" ");
  const want = new Set(files.flatMap((f) => new Parser().parse(readFileSync(join("data/published", f), "utf8")).map(key)));
  const dumpFile = join(SITE, "data", "lod-am.ttl.gz"), voidFile = join(SITE, "data", "void.ttl");
  if (!existsSync(dumpFile) || !existsSync(voidFile)) errors.push("missing /data/lod-am.ttl.gz or /data/void.ttl");
  else {
    try {
      const got = new Parser().parse(gunzipSync(readFileSync(dumpFile)).toString("utf8"));
      const gotKeys = new Set(got.map(key));
      const missing = [...want].filter((k) => !gotKeys.has(k)).length, extra = [...gotKeys].filter((k) => !want.has(k)).length;
      if (missing || extra) errors.push(`/data/lod-am.ttl: ${missing} triples of data/published missing, ${extra} not in data/published`);
      const v = new Parser().parse(readFileSync(voidFile, "utf8"));
      const VOID = "http://rdfs.org/ns/void#";
      const objs = (p) => v.filter((q) => q.predicate.value === VOID + p).map((q) => q.object.value);
      const ds = "https://lod-am.net/data/#dataset";
      const top = (p) => v.filter((q) => q.subject.value === ds && q.predicate.value === VOID + p).map((q) => q.object.value);
      if (!top("dataDump").includes("https://lod-am.net/data/lod-am.ttl")) errors.push("/data/void.ttl: no void:dataDump for lod-am.ttl");
      if (Number(top("triples")[0]) !== got.length) errors.push(`/data/void.ttl: void:triples ${top("triples")[0]}, the dump has ${got.length}`);
      for (const f of files) if (!objs("dataDump").includes(`https://lod-am.net/data/${f}`)) errors.push(`/data/void.ttl: no subset with the dump of ${f}`);
    } catch (e) { errors.push(`/data/lod-am.ttl or /data/void.ttl does not parse (${e.message})`); }
  }
}

// Site search (planning#17): Pagefind's index, with every post and record page in it
let indexed = 0;
{
  const entry = join(SITE, "pagefind", "pagefind-entry.json");
  if (!existsSync(entry) || !existsSync(join(SITE, "pagefind", "pagefind-ui.js"))) errors.push("search index missing: pagefind/ (built by the eleventy.after hook)");
  else {
    indexed = Object.values(JSON.parse(readFileSync(entry, "utf8")).languages).reduce((n, l) => n + l.page_count, 0);
    const pages = new Set();
    for (const kind of existsSync(join(SITE, "id")) ? readdirSync(join(SITE, "id")) : [])
      for (const e of readdirSync(join(SITE, "id", kind))) if (existsSync(join(SITE, "id", kind, e, "index.html"))) pages.add(`${kind}/${e}`);
    if (indexed < posts + pages.size) errors.push(`search index holds ${indexed} pages, expected at least ${posts} posts + ${pages.size} records`);
  }
}

// Sitemap: every record and publication page, and the publications' analyses pages
if (existsSync(join(SITE, "sitemap.xml")) && existsSync(join(SITE, "id"))) {
  const listed = new Set([...readFileSync(join(SITE, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, url]) => new URL(url).pathname));
  const missing = [];
  for (const kind of readdirSync(join(SITE, "id")))
    for (const e of readdirSync(join(SITE, "id", kind)))
      for (const path of [`${kind}/${e}`, `${kind}/${e}/analyses`])
        if (existsSync(join(SITE, "id", path, "index.html")) && !listed.has(`/id/${path}/`)) missing.push(`/id/${path}/`);
  if (missing.length) errors.push(`sitemap.xml: ${missing.length} pages under /id/ missing, e.g. ${missing[0]}`);
}

// English titles (docs/components.md): each publication page shows the one in the data (dcterms:alternative, else
// rdfs:label @en), otherwise the one in _data/englishTitles.json. A publication in Cyrillic or Georgian script
// without one, and an entry of the file that the data has replaced, are only warnings, so a data release is never held up.
{
  const list = JSON.parse(readFileSync("_data/englishTitles.json", "utf8"));
  const D = "http://purl.org/dc/terms/", LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
  const pubs = new Map();   // uuid → {title, key, own, ours}
  for (const f of readdirSync("data/published").filter((f) => f.endsWith(".ttl")))
    for (const q of new Parser().parse(readFileSync(join("data/published", f), "utf8"))) {
      const id = q.subject.value.split("/id/pub/")[1];
      if (!id) continue;
      const p = pubs.get(id) || pubs.set(id, {}).get(id), en = q.object.language === "en";
      if (q.predicate.value === D + "title") p.title = q.object.value;
      if (q.predicate.value === D + "identifier") p.key = q.object.value;
      if (q.predicate.value === D + "alternative" && en) p.own = q.object.value;
      if (q.predicate.value === LABEL && en) p.ours = q.object.value;
    }
  const plain = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  for (const [id, p] of pubs) {
    if (!p.key) continue;     // the book of a chapter: no page
    const inData = p.own || p.ours, want = inData || list[id]?.title;
    if (!want && /[\u0400-\u04FF\u10A0-\u10FF]/.test(p.title)) console.warn(`warning: no English title for pub/${id} (${p.title}): add it in Zotero ("Extra") or to _data/englishTitles.json`);
    if (inData && list[id]) console.warn(`warning: _data/englishTitles.json: pub/${id} (${p.key}) now has its English title in the data: delete the entry${list[id].title === inData ? "" : ` (it differs: "${list[id].title}", data "${inData}")`}`);
    const page = join(SITE, "id/pub", id, "index.html");
    if (!want || !existsSync(page)) continue;
    const shown = plain(readFileSync(page, "utf8")).split("<dt>English title</dt><dd>")[1] || "";
    if (!shown.startsWith(want + " <span")) errors.push(`/id/pub/${id}/: the English title "${want}" is not shown`);
    else if (inData && !shown.slice(want.length, want.length + 200).includes(p.own ? "the publisher's own" : "translated for LOD-AM")) errors.push(`/id/pub/${id}/: wrong source of the English title`);
  }
  for (const [id, e] of Object.entries(list)) {
    if (!pubs.has(id)) console.warn(`warning: _data/englishTitles.json: pub/${id} (${e.key}) is not in the released data`);
    if (!e.title || !["publisher", "translation"].includes(e.from)) errors.push(`_data/englishTitles.json: pub/${id}: title missing or unknown "from"`);
  }
}

if (errors.length) {
  console.error(`Build check FAILED (${errors.length}):\n- ` + [...new Set(errors)].join("\n- "));
  process.exit(1);
}
console.log(`Build check ok: ${posts} posts, ${records} LOD-AM records with pages, ${links} internal links/assets checked, ${indexed} pages in the search index`);
