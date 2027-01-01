// LOD-AM entity data for the entity pages /id/<kind>/<uuid>/ (website#18).
//
// Reads the released datasets in data/published/*.ttl (exported by LOD-AM/pipeline, one file per
// publication the owner released; updated by the data-release pull requests, website#21) and the
// knowledge-graph vocabulary copied into data/vocab/ (local concepts, verified ChEBI and
// Wikidata ids). Builds one view per LOD-AM record: facts, tables and links, grouped by
// meaning. The patterns are those of knowledge-graph CONVENTIONS.md; this file only reads
// them. Every triple of a record that no section shows ends up under "Other statements",
// so nothing is silently dropped.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { Parser, Writer, DataFactory } from "n3";
import metadata from "./metadata.js";
import dataReleases from "./dataReleases.js";

const englishTitles = JSON.parse(readFileSync("_data/englishTitles.json", "utf8"));

const aatLabels = JSON.parse(readFileSync("_data/aatLabels.json", "utf8"));

const ID = "https://w3id.org/lod-am/id/";
const NS = {
	rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
	rdfs: "http://www.w3.org/2000/01/rdf-schema#",
	skos: "http://www.w3.org/2004/02/skos/core#",
	crm: "http://www.cidoc-crm.org/cidoc-crm/",
	crmsci: "http://www.cidoc-crm.org/extensions/crmsci/",
	crmarchaeo: "http://www.cidoc-crm.org/extensions/crmarchaeo/",
	geo: "http://www.opengis.net/ont/geosparql#",
	afx: "http://purl.allotrope.org/ontologies/property#",
	afr: "http://purl.allotrope.org/ontologies/result#",
	afp: "http://purl.allotrope.org/ontologies/process#",
	afm: "http://purl.allotrope.org/ontologies/material#",
	qudt: "http://qudt.org/schema/qudt#",
	unit: "http://qudt.org/vocab/unit#",
	dcterms: "http://purl.org/dc/terms/",
	dc: "http://purl.org/dc/elements/1.1/",
	fabio: "http://purl.org/spar/fabio/",
	prism: "http://prismstandard.org/namespaces/basic/2.0/",
	foaf: "http://xmlns.com/foaf/0.1/",
	owl: "http://www.w3.org/2002/07/owl#",
	xsd: "http://www.w3.org/2001/XMLSchema#",
	chebi: "http://purl.obolibrary.org/obo/CHEBI_",
	wd: "http://www.wikidata.org/entity/",
	aat: "http://vocab.getty.edu/aat/",
	prov: "http://www.w3.org/ns/prov#",
	mardi: "https://portal.mardi4nfdi.de/entity/",
};
const P = (prefix, local) => NS[prefix] + local;
const curie = (iri) => {
	for (const [p, ns] of Object.entries(NS)) if (iri.startsWith(ns)) return `${p}:${iri.slice(ns.length)}`;
	return iri.startsWith(ID) ? ":" + iri.slice(ID.length) : iri;
};

// Kinds of records that get a page (CONVENTIONS "IRIs"), in display order
const KINDS = {
	site: { singular: "Site", plural: "Sites", slug: "sites" },
	feature: { singular: "Feature", plural: "Features", slug: "features" },
	find: { singular: "Find", plural: "Finds", slug: "finds" },
	analysis: { singular: "Analysis", plural: "Analyses", slug: "analyses" },
	type: { singular: "Type", plural: "Types", slug: "types" },
	period: { singular: "Phase", plural: "Phases", slug: "phases" },
	culture: { singular: "Culture", plural: "Cultures", slug: "cultures" },
	chronology: { singular: "Chronology system", plural: "Chronology systems", slug: "chronologies" },
	region: { singular: "Region", plural: "Regions", slug: "regions" },
	lab: { singular: "Laboratory", plural: "Laboratories", slug: "labs" },
	run: { singular: "Analysis run", plural: "Analysis runs", slug: "runs" },
};

// Names of classes used as "what is this" (labels as in the ontologies)
const CLASS_LABELS = {
	[P("crm", "E22_Human-Made_Object")]: "Human-Made Object (CIDOC CRM E22)",
	[P("crm", "E27_Site")]: "Site (CIDOC CRM E27)",
	[P("crm", "E25_Human-Made_Feature")]: "Human-Made Feature (CIDOC CRM E25)",
	[P("crmarchaeo", "A2_Stratigraphic_Volume_Unit")]: "Stratigraphic Volume Unit (CRMarchaeo A2)",
	[P("crm", "E7_Activity")]: "Activity (CIDOC CRM E7)",
	[P("crm", "E4_Period")]: "Period (CIDOC CRM E4)",
	[P("crm", "E55_Type")]: "Type (CIDOC CRM E55)",
	[P("crm", "E53_Place")]: "Place (CIDOC CRM E53)",
	[P("crm", "E74_Group")]: "Group (CIDOC CRM E74)",
	[P("crm", "E31_Document")]: "Document (CIDOC CRM E31)",
	[P("skos", "Concept")]: "SKOS concept",
	[P("skos", "ConceptScheme")]: "SKOS concept scheme",
	[P("foaf", "Person")]: "Person (FOAF)",
	[P("fabio", "Journal")]: "Journal (FaBiO)",
	[P("fabio", "JournalArticle")]: "Journal article (FaBiO)",
	[P("afp", "AFP_0002680")]: "assay (AFO)",
	[P("afp", "AFP_0001427")]: "mass spectrometry (AFO)",
	[P("afr", "AFR_0002099")]: "mass fraction (AFO)",
	[P("afr", "AFR_0002368")]: "analyte molar ratio (AFO)",
	[P("afm", "AFM_0001099")]: "chemical mixture (AFO)",
	[P("crmsci", "S13_Sample")]: "Sample (CRMsci S13)",
};
const UNIT_LABELS = { [P("unit", "PERCENT")]: "wt %" };

// --- Load ------------------------------------------------------------------------------------
function readTsv(file) {
	return readFileSync(file, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
}

const quads = [], seenQuads = new Set();
const publishedQuads = [];   // those of data/published: the full dump and its description (dumpOf, voidOf)
const datasets = [];
// data/analyses/runs: the analysis runs live in the triplestore (LOD-AM/planning#52), with their archive links
for (const sub of ["published", "vocab", "analyses/runs"]) {
	const dir = join("data", sub);
	if (!existsSync(dir)) continue;
	for (const f of readdirSync(dir).filter((f) => f.endsWith(".ttl")).sort()) {
		const q = new Parser().parse(readFileSync(join(dir, f), "utf8"));
		// Each triple once: a record in several releases (a type, a site, or a find whose analysis
		// another publication reports) has its triples in each of those files. (The released files
		// have no blank nodes, so equal terms are equal triples.)
		for (const x of q) {
			const k = [x.subject.value, x.predicate.value, x.object.termType, x.object.value, x.object.language || "", x.object.datatype?.value || ""].join("\u0000");
			if (seenQuads.has(k)) continue;
			seenQuads.add(k);
			quads.push(x);
			if (sub === "published") publishedQuads.push(x);   // read first, so none is missed as a repeat of another folder's
		}
		if (sub === "published") datasets.push({ key: f.replace(/\.ttl$/, ""), file: `/data/${f}`, source: join(dir, f), triples: q.length });
	}
}
seenQuads.clear();   // only needed while reading, and large
// ChEBI elements and Wikidata items verified in knowledge-graph (tools/*.tsv, copied)
const elements = new Map(readTsv("data/vocab/chebi.tsv").map(([id, label, symbol], i) => [NS.chebi + id.replace(/^CHEBI_/, ""), { label, symbol, order: i }]));
const wikidata = new Map(readTsv("data/vocab/wikidata.tsv").map(([id, label]) => [NS.wd + id, label]));
// MaRDI items (methods and software of analysis runs) verified in knowledge-graph (tools/mardi.tsv, copied)
const mardi = new Map(readTsv("data/vocab/mardi.tsv").map(([id, label]) => [NS.mardi + id, label]));

const out = new Map(), inc = new Map();
// Each value once per subject and predicate (same value and language). The keys of the values
// already added sit in a Set beside the list, so a node with many incoming links (a class, a
// type, a site) costs no list scan per triple.
const seenValues = new WeakMap();
function add(m, a, p, b) {
	if (!m.has(a)) m.set(a, new Map());
	const pm = m.get(a);
	if (!pm.has(p)) { const list = []; pm.set(p, list); seenValues.set(list, new Set()); }
	const list = pm.get(p), seen = seenValues.get(list), k = `${b.language ?? ""}\u0000${b.value}`;
	if (!seen.has(k)) { seen.add(k); list.push(b); }
}
for (const q of quads) {
	const o = q.object.termType === "Literal"
		? { literal: true, value: q.object.value, language: q.object.language || "", datatype: q.object.datatype?.value }
		: { literal: false, value: q.object.value };
	add(out, q.subject.value, q.predicate.value, o);
	if (!o.literal) add(inc, o.value, q.predicate.value, { literal: false, value: q.subject.value });
}

// --- Access helpers -------------------------------------------------------------------------
const objs = (s, p) => out.get(s)?.get(p) || [];
const subs = (o, p) => (inc.get(o)?.get(p) || []).map((x) => x.value);
const iris = (s, p) => objs(s, p).filter((o) => !o.literal).map((o) => o.value);
const first = (s, p) => objs(s, p)[0]?.value;
const types = (s) => iris(s, P("rdf", "type"));
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const LANG_NAMES = { en: "English", de: "German", ru: "Russian", tr: "Turkish", ka: "Georgian", hy: "Armenian", az: "Azerbaijani", uk: "Ukrainian", "": "no language" };

function pick(literals, lang = "en") {
	return (literals.find((l) => l.language === lang) || literals.find((l) => l.language === "en")
		|| literals.find((l) => !l.language) || literals[0])?.value;
}
function labelOf(iri) {
	for (const p of [P("rdfs", "label"), P("skos", "prefLabel"), P("foaf", "name"), P("dcterms", "title")]) {
		const l = pick(objs(iri, p));
		if (l) return l;
	}
	return null;
}

function kindOf(iri) {
	if (!iri.startsWith(ID)) return null;
	const parts = iri.slice(ID.length).split("/");
	return parts.length === 2 && KINDS[parts[0]] ? parts[0] : null;
}
const pathOf = (iri) => "/id/" + iri.slice(ID.length) + "/";
// A publication record: a document with a title and a citation key. The book that contains a chapter
// (<pub>/book, a helper node of the chapter's record) has no citation key and no page of its own.
const isDocument = (iri) => types(iri).includes(P("crm", "E31_Document")) && objs(iri, P("dcterms", "title")).length > 0;
const isPublication = (iri) => isDocument(iri) && objs(iri, P("dcterms", "identifier")).length > 0;
// English titles of publications with a Cyrillic or Georgian title, in square brackets after the title as
// published, the usual form in citations. From the data (knowledge-graph CONVENTIONS.md, "Literature"): the
// publisher's own is dcterms:alternative, a translation made for LOD-AM rdfs:label. A title that is not in the
// data yet comes from englishTitles.json (by the publication's uuid; docs/components.md).
function englishTitle(iri) {
	const en = (p) => objs(iri, p).find((l) => l.language === "en")?.value;
	const own = en(P("dcterms", "alternative")), ours = en(P("rdfs", "label"));
	if (own) return { title: own, from: "publisher" };
	if (ours) return { title: ours, from: "translation" };
	return englishTitles[iri.split("/").pop()] || null;
}
const pubTitle = (iri) => first(iri, P("dcterms", "title")) + (englishTitle(iri) ? ` [${englishTitle(iri).title}]` : "");
const pubKey = (iri) => first(iri, P("dcterms", "identifier")) || iri.split("/").pop();
// A publication named by its stored uuid (pub/<uuid>, LOD-AM/planning#70) has its page where w3id
// forwards its IRI, /id/pub/<uuid>/, with Turtle and JSON-LD beside it. Data released before named
// publications by DOI or citation key; their page stays at /data/publications/<citation key>/.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hasPubIri = (iri) => iri.startsWith(ID + "pub/") && UUID.test(iri.slice(ID.length + 4));
const legacyPubPath = (iri) => `/data/publications/${pubKey(iri)}/`;
const pubPath = (iri) => (hasPubIri(iri) ? pathOf(iri) : legacyPubPath(iri));

// "Family, Given; Family, Given; et al." (dc:creator, dc:contributor: one string in the order of
// the publication, planning#70) → the names and whether the list ends with "et al."
function splitNames(text) {
	const names = (text || "").split(";").map((n) => n.trim()).filter(Boolean);
	const etAl = names.at(-1) === "et al.";
	if (etAl) names.pop();
	return { names: names.map((n) => ({ name: n, family: n.split(",")[0].trim() })), etAl };
}
// The authors in the order of the publication. Older data had person records instead
// (dcterms:creator → foaf:Person, no order in RDF): then the first author is the one whose family
// name starts the citation key ("<first author><year><word>").
function authorsOf(pub) {
	const text = first(pub, P("dc", "creator"));
	if (text) return splitNames(text);
	const key = (pubKey(pub) || "").toLowerCase();
	const fold = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
	const people = iris(pub, P("dcterms", "creator")).map((a) => ({ iri: a, family: first(a, P("foaf", "familyName")) || labelOf(a), name: labelOf(a) }));
	people.sort((a, b) => (key.startsWith(fold(b.family)) ? 1 : 0) - (key.startsWith(fold(a.family)) ? 1 : 0) || collator.compare(a.family, b.family));
	return { names: people, etAl: false };
}
// "Hauptmann et al. 2002"; a volume without authors is cited by its editors
function citation(pub) {
	const authors = authorsOf(pub);
	const { names: a, etAl } = authors.names.length ? authors : splitNames(first(pub, P("dc", "contributor")));
	const who = a.length > 2 || (etAl && a.length) ? `${a[0].family} et al.` : a.map((x) => x.family).join(" and ");
	return `${who || "Anonymous"} ${first(pub, P("fabio", "hasPublicationYear")) || "n.d."}`;
}

// A link (or text) for any IRI: own page, publication page, external IRI with a readable name
function link(iri) {
	if (kindOf(iri) && out.has(iri)) return { href: pathOf(iri), text: labelOf(iri) || iri.slice(ID.length) };
	if (isPublication(iri)) return { href: pubPath(iri), text: `${citation(iri)}: ${pubTitle(iri)}`, short: citation(iri) };
	if (isDocument(iri)) return { text: first(iri, P("dcterms", "title")) };   // e.g. the book of a chapter
	if (iri.startsWith(ID) && labelOf(iri)) return { text: labelOf(iri), title: curie(iri) };  // local concept (knowledge-graph vocab)
	let m;
	if ((m = iri.match(/^http:\/\/vocab\.getty\.edu\/aat\/(\d+)$/))) return { href: iri, text: aatLabels[m[1]] ? `${aatLabels[m[1]]} (AAT)` : `AAT ${m[1]}`, short: aatLabels[m[1]], external: true };
	if (elements.has(iri)) return { href: iri, text: `${elements.get(iri).label} (${elements.get(iri).symbol})`, external: true };
	if (wikidata.has(iri)) return { href: iri, text: wikidata.get(iri), external: true };
	if (mardi.has(iri)) return { href: iri, text: `${mardi.get(iri)} (MaRDI)`, short: mardi.get(iri), external: true };
	// A file of LOD-AM/analyses at a commit or a run tag: its name and the commit (or tag)
	if ((m = iri.match(/^https:\/\/github\.com\/LOD-AM\/analyses\/blob\/([^/]+)\/(.+)$/)))
		return { href: iri, text: m[2].split("/").pop(), note: /^[0-9a-f]{40}$/.test(m[1]) ? `at commit ${m[1].slice(0, 7)}` : `at ${m[1]}`, external: true };
	if (CLASS_LABELS[iri]) return { href: iri, text: CLASS_LABELS[iri], external: true };
	if (UNIT_LABELS[iri]) return { href: iri, text: UNIT_LABELS[iri], external: true };
	if ((m = iri.match(/^https:\/\/ror\.org\/(\w+)$/))) return { href: iri, text: `ROR ${m[1]}`, external: true };
	// a PeriodO period (ARK) a phase matches (knowledge-graph CONVENTIONS "Local periods"; planning#74)
	if ((m = iri.match(/^http:\/\/n2t\.net\/ark:\/99152\/(p0[a-z0-9]{9})$/))) return { href: iri, text: `PeriodO ${m[1]}`, external: true };
	return { href: iri, text: labelOf(iri) || curie(iri), external: !iri.startsWith(ID) };
}
const lit = (o) => ({ text: o.value, lang: o.language || undefined });
const val = (o) => (o.literal ? lit(o) : link(o.value));
const sortLinks = (ls) => ls.sort((a, b) => collator.compare(a.text, b.text));

// Years as in the data: "-2800" = 2800 BC (CONVENTIONS "Local periods"); never computed further
const year = (y) => (y == null ? "?" : y.startsWith("-") ? `${y.slice(1)} BC` : `AD ${y}`);

// The site a feature belongs to (graves are part of their kurgan, the kurgan of the site)
function siteOfFeature(f, seen = new Set()) {
	if (seen.has(f)) return [];
	seen.add(f);
	return iris(f, P("crm", "P46i_forms_part_of")).flatMap((x) => (kindOf(x) === "site" ? [x] : kindOf(x) === "feature" ? siteOfFeature(x, seen) : []));
}
// Where a find was found and what dates it: its feature(s), site(s) and the phases of those
// contexts. Finds without a feature point to their site's place (CONVENTIONS "Finds without a feature").
function contextOf(find) {
	const features = iris(find, P("crmarchaeo", "AP21i_is_contained_in"));
	const atSite = iris(find, P("crm", "P53_has_former_or_current_location"))
		.flatMap((pl) => subs(pl, P("crm", "P53_has_former_or_current_location")).filter((s) => kindOf(s) === "site"));
	const sites = [...new Set([...features.flatMap((f) => siteOfFeature(f)), ...atSite])];
	const phases = [...new Set([...features, ...atSite].flatMap((c) => iris(c, P("crm", "P8i_witnessed"))))];
	return { features, sites, phases, withoutFeature: features.length === 0 };
}
// What an analysis measured instead of the metal (planning#128): the type of its sample, :measured_surface or
// :measured_corrosion (data/vocab/measured-material.ttl); null = metal, or the publication doesn't say
const MEASURED = { measured_surface: "surface", measured_corrosion: "corrosion" };
const measuredOf = (a) => iris(a, P("afx", "AFX_0000399")).flatMap((s) => iris(s, P("crm", "P2_has_type")))
	.map((t) => MEASURED[t.startsWith(ID) ? t.slice(ID.length) : ""]).filter(Boolean)[0] || null;
const measuredCell = (a) => (measuredOf(a) ? { text: measuredOf(a), note: true, title: "Not the composition of the metal" } : { text: "" });
// Results of an analysis (has output): element mass fractions and lead isotope ratios, each value
// as reported: the number, an upper limit ("< x" or "≤ x", CONVENTIONS "chemical composition"), "not detected".
// "–" means a measurement without any of them; `npm run check` fails on it.
function resultsOf(analysis) {
	const elementRows = [], ratioRows = [];
	for (const m of iris(analysis, P("afx", "AFX_0000395"))) {
		const analyte = first(m, P("afx", "AFX_0002816"));
		const value = first(m, P("qudt", "numericValue"));
		const below = first(m, P("afx", "AFX_0000675")), atMost = first(m, P("afx", "AFX_0000676"));   // maximum value exclusive, inclusive
		const limit = below != null ? `< ${below}` : atMost != null ? `≤ ${atMost}` : null;
		const notDetected = iris(m, P("crm", "P2_has_type")).includes(ID + "not_detected");
		const shown = value != null ? { text: value, num: true } : limit != null ? { text: limit, num: true, limit: true } : notDetected ? { text: "not detected", note: true } : { text: "–" };
		const unit = first(m, P("qudt", "unit"));
		if (types(m).includes(P("afr", "AFR_0002368"))) {
			const ref = first(m, P("afx", "AFX_0001550"));
			const key = `${wikidata.get(analyte) || curie(analyte)} / ${wikidata.get(ref) || curie(ref)}`;
			ratioRows.push({ key, sort: key, shown, cells: [{ text: key }, shown] });
		} else {
			const e = elements.get(analyte);
			const unitText = UNIT_LABELS[unit] || (unit ? curie(unit) : "");
			elementRows.push({ key: analyte, sort: e ? e.order : 999, shown, unit: unitText,
				head: e ? { text: e.symbol, title: e.label, href: analyte, external: true } : link(analyte),
				cells: [e ? { text: e.symbol, title: e.label, href: analyte, external: true } : link(analyte), shown, { text: unitText }] });
		}
	}
	elementRows.sort((a, b) => a.sort - b.sort);
	ratioRows.sort((a, b) => collator.compare(a.sort, b.sort));
	return { elementRows, ratioRows };
}

// Analyses of a find: sampling events (O3) of the find or its parts → sample (O5) → analysis (input)
function analysesOf(find) {
	const sampled = [find, ...iris(find, P("crm", "P46_is_composed_of"))];
	return [...new Set(sampled.flatMap((x) => subs(x, P("crmsci", "O3_sampled_from")))
		.flatMap((st) => iris(st, P("crmsci", "O5_removed")))
		.flatMap((smp) => subs(smp, P("afx", "AFX_0000399"))))];
}
// The publications a record's page shows data from: its own, and for a find also those of its analyses (an
// object analysed again later is documented in one publication, the new analysis in another)
function publicationsOf(iri, kind) {
	const from = kind === "find" ? [iri, ...analysesOf(iri)] : [iri];
	return [...new Set(from.flatMap((x) => iris(x, P("crm", "P70i_is_documented_in"))).filter(isPublication))];
}
// All features below a feature or site (graves in a kurgan in a site)
function featuresBelow(x, seen = new Set()) {
	return subs(x, P("crm", "P46i_forms_part_of")).filter((f) => kindOf(f) === "feature" && !seen.has(f) && seen.add(f))
		.flatMap((f) => [f, ...featuresBelow(f, seen)]);
}
const cell = (links) => (links.length === 1 ? links[0] : links.length ? { multi: links } : { text: "" });
// Only identifiers (E42) are numbers; the object name as reported is an appellation (E41) on the same property
const numberOf = (find) => iris(find, P("crm", "P1_is_identified_by")).filter((i) => iris(i, P("rdf", "type")).includes(P("crm", "E42_Identifier"))).map((i) => first(i, P("crm", "P190_has_symbolic_content"))).filter(Boolean)[0];
// Table of finds (website: planning#9): one row per find, values as in the data, sorted by
// site, feature and find number. A column that only repeats the page's own record (the type on a
// type page, the site on a site page) is left out.
const bySort = (a, b) => { for (const i of a.sort.keys()) { const d = collator.compare(a.sort[i], b.sort[i]); if (d) return d; } return 0; };
function findsTable(finds, self) {
	const rows = finds.map((f) => {
		const c = contextOf(f);
		const sort = [short(c.sites.map(link)), short(c.features.map(link)), numberOf(f) || labelOf(f) || f];
		return { sort, cells: [
			{ ...link(f), text: numberOf(f) || link(f).text, title: labelOf(f) || undefined },
			cell(iris(f, P("crm", "P2_has_type")).map(link)),
			cell(iris(f, P("crm", "P45_consists_of")).map((m) => ({ ...link(m), text: link(m).short || link(m).text }))),
			cell(c.features.map(link)),
			cell(c.sites.map(link)),
			cell(c.phases.map(link)),
			// "Chemical analysis TR-8/116" in the row of TR-8/116: the number is the find's, so only the kind is shown
			// (the full name stays in the title); planning#68
			cell(analysesOf(f).map((a) => {
				const name = (labelOf(a) || "analysis").split(" of ")[0], n = numberOf(f);
				return { ...link(a), text: n && name.endsWith(" " + n) ? name.slice(0, -n.length - 1) : name, title: labelOf(a) || undefined };
			})),
		] };
	}).sort(bySort).map((r) => r.cells);
	const head = ["Find", "Type", "Material", "Feature", "Site", "Phase (by context)", "Analyses"];
	const selfLabel = self ? labelOf(self) : null;
	const keep = head.map((_, i) => i === 0 || !rows.length || !rows.every((r) => !r[i].multi && r[i].text === selfLabel));
	return { head: head.filter((_, i) => keep[i]), rows: rows.map((r) => r.filter((_, i) => keep[i])), count: rows.length, noun: ["find", "finds"] };
}
// Table of analyses for /data/analyses/ (planning#63): one row per analysis with what was measured
// (composition, lead isotope ratios: whether the record has such results, not the values), the sampled
// find and the find's context, sorted like the finds.
// The finds an analysis sampled (a sample is removed from the find or from a part of it)
function findsOfAnalysis(a) {
	const samples = iris(a, P("afx", "AFX_0000399"));
	const objects = [...new Set(samples.flatMap((s) => subs(s, P("crmsci", "O5_removed"))).flatMap((st) => iris(st, P("crmsci", "O3_sampled_from"))))];
	return [...new Set(objects.flatMap((o) => (kindOf(o) === "find" ? [o] : iris(o, P("crm", "P46i_forms_part_of")))))];
}
function analysesTable(analyses, self) {
	const rows = analyses.map((a) => {
		const finds = findsOfAnalysis(a);
		const ctx = finds.map(contextOf);
		const { elementRows, ratioRows } = resultsOf(a);
		const sort = [short(ctx.flatMap((c) => c.sites).map(link)), short(ctx.flatMap((c) => c.features).map(link)), finds.map((f) => numberOf(f) || labelOf(f) || f).join(" "), numberOf(a) || ""];
		return { sort, cells: [
			{ ...link(a), text: numberOf(a) || (labelOf(a) || link(a).text).split(" of ")[0], title: labelOf(a) || undefined },
			cell([elementRows.length && { text: measuredOf(a) ? `composition of the ${measuredOf(a)}` : "chemical composition" }, ratioRows.length && { text: "lead isotope ratios" }].filter(Boolean)),
			cell(finds.map((f) => ({ ...link(f), text: numberOf(f) || link(f).text, title: labelOf(f) || undefined }))),
			cell([...new Set(finds.flatMap((f) => iris(f, P("crm", "P2_has_type"))))].map(link)),
			cell([...new Set(finds.flatMap((f) => iris(f, P("crm", "P45_consists_of"))))].map((m) => ({ ...link(m), text: link(m).short || link(m).text }))),
			cell([...new Set(ctx.flatMap((c) => c.sites))].map(link)),
			cell([...new Set(ctx.flatMap((c) => c.phases))].map(link)),
			cell(iris(a, P("crm", "P14_carried_out_by")).map(link)),
		] };
	}).sort(bySort).map((r) => r.cells);
	const head = ["Analysis", "Results", "Find", "Type", "Material", "Site", "Phase (by context)", "Laboratory"];
	const keep = head.map((_, i) => i !== 7 || !self || kindOf(self) !== "lab");
	return { head: head.filter((_, i) => keep[i]), rows: rows.map((r) => r.filter((_, i) => keep[i])), count: rows.length, noun: ["analysis", "analyses"] };
}
// Columns a visitor can filter a list table by (public/js/table-filter.js), by heading
const withFilters = (table, names) => ({ ...table, filters: names.map((n) => table.head.indexOf(n)).filter((i) => i > 0) });
// Features; `withSite`: with the site of each (lists across sites: 59 features are called "kurgan 1")
function featuresTable(features, withSite) {
	const rows = features.map((f) => ({ sort: [withSite ? short([...new Set(siteOfFeature(f))].map(link)) : "", labelOf(f) || f], cells: [
		link(f),
		cell([...new Set(siteOfFeature(f))].map(link)),
		cell(iris(f, P("crm", "P2_has_type")).map(link)),
		cell(iris(f, P("crm", "P46i_forms_part_of")).filter((x) => kindOf(x) === "feature").map(link)),
		cell(iris(f, P("crm", "P8i_witnessed")).map(link)),
	] })).sort(bySort).map((r) => r.cells);
	const head = ["Feature", "Site", "Type", "Part of", "Phase"];
	const keep = head.map((_, i) => (i === 1 ? withSite : i !== 3 || rows.some((r) => r[3].text !== "")));
	return { head: head.filter((_, i) => keep[i]), rows: rows.map((r) => r.filter((_, i) => keep[i])), count: rows.length, noun: ["feature", "features"] };
}
// Sites with their type, region and the numbers of their released features and finds, on region pages also analyses (counts of records, like
// on the kind tiles, not values from the data). The numbers are collected once for all sites.
let siteCounts = null;
function countsOf(site) {
	if (!siteCounts) {
		siteCounts = new Map();
		const add = (s, key, x) => { if (!siteCounts.has(s)) siteCounts.set(s, { features: [], finds: [] }); siteCounts.get(s)[key].push(x); };
		for (const x of subs(P("crm", "E25_Human-Made_Feature"), P("rdf", "type"))) if (kindOf(x) === "feature") for (const s of new Set(siteOfFeature(x))) add(s, "features", x);
		for (const x of subs(P("crm", "E22_Human-Made_Object"), P("rdf", "type"))) if (kindOf(x) === "find") for (const s of contextOf(x).sites) add(s, "finds", x);
	}
	return siteCounts.get(site) || { features: [], finds: [] };
}
// The sites of a region: they or their places fall within it
const sitesInRegion = (region) => [...new Set(subs(region, P("crm", "P89_falls_within"))
	.flatMap((x) => (kindOf(x) === "site" ? [x] : subs(x, P("crm", "P53_has_former_or_current_location")).filter((s) => kindOf(s) === "site"))))];
function sitesTable(sites, self) {
	const inRegion = self && kindOf(self) === "region";
	const rows = sites.map((s) => {
		const places = iris(s, P("crm", "P53_has_former_or_current_location"));
		const regions = [...new Set([s, ...places].flatMap((x) => iris(x, P("crm", "P89_falls_within"))).filter((x) => kindOf(x) === "region"))];
		const n = countsOf(s);
		return { sort: [labelOf(s) || s], cells: [link(s), cell(iris(s, P("crm", "P2_has_type")).map(link)), cell(regions.map(link)), { text: String(n.features.length) }, { text: String(n.finds.length) }, ...(inRegion ? [{ text: String(new Set(n.finds.flatMap(analysesOf)).size) }] : [])] };
	}).sort(bySort).map((r) => r.cells);
	const keep = inRegion ? [0, 1, 3, 4, 5] : [0, 1, 2, 3, 4];   // the region's page: no region column, but the analyses
	const head = ["Site", "Type", "Region", "Features", "Finds", "Analyses"];
	return { head: keep.map((i) => head[i]), rows: rows.map((r) => keep.map((i) => r[i])), count: rows.length, noun: ["site", "sites"], counts: keep.map((_, i) => i).filter((i) => keep[i] > 2) };
}
// Phases and cultures: the records dated to some phases. Features and sites witnessed a phase themselves; a find
// is dated by its context, as on its page (contextOf), its analyses with it. `sites`: every site with such a
// context, directly or through a feature; the map and the list of the page both use it.
let findsByPhase = null;
function datedTo(phases) {
	if (!findsByPhase) {
		findsByPhase = new Map();
		for (const f of subs(P("crm", "E22_Human-Made_Object"), P("rdf", "type"))) if (kindOf(f) === "find") {
			const c = contextOf(f);
			for (const ph of c.phases) { if (!findsByPhase.has(ph)) findsByPhase.set(ph, []); findsByPhase.get(ph).push({ iri: f, sites: c.sites, analyses: analysesOf(f) }); }
		}
	}
	const sites = new Map(), all = { features: new Set(), finds: new Set(), analyses: new Set() };
	const at = (s, ph) => {
		if (!sites.has(s)) sites.set(s, { features: new Set(), finds: new Set(), analyses: new Set(), phases: new Set() });
		sites.get(s).phases.add(ph);
		return sites.get(s);
	};
	for (const ph of phases) {
		for (const x of subs(ph, P("crm", "P8i_witnessed"))) {
			if (kindOf(x) === "site") at(x, ph);
			if (kindOf(x) === "feature") { all.features.add(x); for (const s of new Set(siteOfFeature(x))) at(s, ph).features.add(x); }
		}
		for (const f of findsByPhase.get(ph) || []) for (const n of [all, ...f.sites.map((s) => at(s, ph))]) {
			n.finds.add(f.iri);
			for (const a of f.analyses) n.analyses.add(a);
		}
	}
	return { sites, ...all };
}
// The sites of a phase or culture with the numbers of their records dated to it (counts of released records,
// not values from the data); `withPhase`: with the phases of each site (a culture has several)
function datedSitesTable({ sites }, withPhase) {
	const base = sitesTable([...sites.keys()]);
	const rows = base.rows.map((r) => {
		const n = sites.get(ID + r[0].href.replace(/^\/id\//, "").replace(/\/$/, ""));
		return [...r.slice(0, 3), ...(withPhase ? [cell(sortLinks([...n.phases].map(link)))] : []), ...[n.features, n.finds, n.analyses].map((x) => ({ text: String(x.size) }))];
	});
	const head = ["Site", "Type", "Region", ...(withPhase ? ["Phase"] : []), "Features", "Finds", "Analyses"];
	return { head, rows, count: rows.length, noun: base.noun, counts: [head.length - 3, head.length - 2, head.length - 1] };
}
// A long table keeps its first rows in the page; all of them go into one file that table-filter.js reads
// (content/data/table-rows.11ty.js). With 7,000 finds the page was over 5 MB of HTML. The file holds every distinct value
// once ([text, href?, title?]) and per row and cell the numbers of its values; its name is the hash of its content.
const ROWS_INLINE = 200, ROWS_IN_PAGE = 100;
const tableFiles = new Map();
function paged(t) {
	if (!t.filters || !t.filters.length || t.rows.length <= ROWS_INLINE) return t;
	const values = [], ids = new Map();
	const idOf = (v) => {
		const x = v.title ? [v.text, v.href || "", v.title] : v.href ? [v.text, v.href] : [v.text], k = JSON.stringify(x);
		if (!ids.has(k)) { ids.set(k, values.length); values.push(x); }
		return ids.get(k);
	};
	const rows = t.rows.map((r) => r.map((c) => (c.multi || [c]).filter((v) => v.text !== "").map(idOf)));
	const classes = t.head.map((_, i) => ((t.counts || []).includes(i) ? "text-end entity-num" : (t.nowrap || []).includes(i) ? "text-nowrap" : ""));
	const json = JSON.stringify({ classes, values, rows });
	const path = `/data/rows/${createHash("sha256").update(json).digest("hex").slice(0, 16)}.json`;
	tableFiles.set(path, { path, json });
	return { ...t, rows: t.rows.slice(0, ROWS_IN_PAGE), rowsFile: path };
}

// One short item of the summary line: the values of a fact, joined
const short = (values) => (values || []).map((v) => v.short || v.text).filter(Boolean).join(", ");
// Feature and site for the summary line, without a site that the title or the feature's label already names
// and without features that only stand for "somewhere on the site" ("Arslantepe, unspecified context,
// Arslantepe VIC": site and phase have their own place)
function shortContext(c, title) {
	const f = short(c.features.map(link).filter((x) => !x.text.includes("unspecified context")));
	return [f, ...c.sites.map((x) => link(x).text).filter((t) => !f.includes(t) && !title.includes(t))].filter(Boolean).join(", ");
}
// The title of a record's page: its label; a feature is named with its site, because many features share
// a label (59 are called "kurgan 1"). Only for the page: the label in the data stays as it is.
function titleOf(iri) {
	const label = labelOf(iri) || iri.slice(ID.length);
	if (kindOf(iri) !== "feature") return label;
	return [label, ...[...new Set(siteOfFeature(iri))].map((s) => labelOf(s)).filter((s) => s && !label.includes(s))].join(", ");
}
// Drop summary items that an earlier item already contains (a phase named in a feature's label)
const dedupe = (items) => items.filter(Boolean).filter((x, i, a) => !a.slice(0, i).some((y) => y.includes(x)));

const FIND_FILTERS = ["Type", "Material", "Feature", "Site", "Phase (by context)"];
const ANALYSIS_FILTERS = ["Results", "Type", "Material", "Site", "Phase (by context)", "Laboratory"];
const SITE_FILTERS = ["Type", "Region", "Phase"];
const FEATURE_FILTERS = ["Site", "Type", "Phase"];
const ANALYSES_CAPTION = "Results: what the analysis reports (the values are on its page). Type, material, site and phase are those of the sampled find; the laboratory is empty where the data name none.";
const FINDS_CAPTION = "Find number as in the source; the phase is that of the find's context (feature or site).";

// --- Analysis runs (LOD-AM/planning#52) ---------------------------------------------------------
// A run (PROV-O, knowledge-graph CONVENTIONS "Statistical analyses") used one input collection of
// records from one data release and generated result files (LOD-AM/analyses at the run's tag; the
// triplestore hands them over in data/analyses/results/). Results are shown as in the file: they are
// what the run computed, never values of the records.
const runsOf = (record) => subs(record, P("prov", "hadMember")).flatMap((input) => subs(input, P("prov", "used"))).filter((r) => kindOf(r) === "run");
function csvRows(text) { // RFC 4180: quoted fields, "" inside quotes
	const rows = []; let row = [], f = "", q = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
		else if (c === '"') q = true;
		else if (c === ",") { row.push(f); f = ""; }
		else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
		else f += c;
	}
	if (f !== "" || row.length) { row.push(f); rows.push(row); }
	return rows.filter((r) => r.some((x) => x !== ""));
}
// The result file of a run as handed over by the triplestore (null if it is not there)
function resultFile(iri) {
	const m = iri.match(/^https:\/\/github\.com\/LOD-AM\/analyses\/blob\/(run-[0-9a-f-]{36})\/(.+)$/);
	const f = m && join("data", "analyses", "results", m[1], m[2]);
	return f && existsSync(f) ? f : null;
}
// A result table, cells as in the file; a ChEBI or MaRDI IRI is shown by its name
function resultTable(file) {
	const [head, ...rows] = csvRows(readFileSync(file, "utf8"));
	const name = (h) => h.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
	const numeric = head.map((_, i) => i).filter((i) => rows.every((r) => r[i] === "" || /^-?\d+(\.\d+)?(e-?\d+)?$/i.test(r[i])) && rows.some((r) => r[i] !== ""));
	const cellOf = (v) => (/^https?:\/\//.test(v) ? link(v) : { text: v === "" ? "–" : v });
	return { head: head.map(name), numeric, rows: rows.map((r) => head.map((_, i) => cellOf(r[i] ?? ""))) };
}

// --- Views ------------------------------------------------------------------------------------
function makeView(iri, kind) {
	const used = new Set();                         // predicates shown (outgoing)
	const facts = [];                               // key facts: [{label, values:[{text, href?, lang?}]}]
	const tech = [];                                // technical details (names, classes, identifiers)
	const sections = [];                            // [{heading, list?:[links], table?:{head, rows}, tech?}]
	const use = (p) => { used.add(p); return objs(iri, p); };
	const fact = (label, values) => { if (values.length) facts.push({ label, values }); };
	const techFact = (label, values) => { if (values.length) tech.push({ label, values }); };
	const get = (label) => facts.find((f) => f.label === label)?.values;
	const list = (heading, links) => { if (links.length) sections.push({ heading, list: sortLinks(links) }); };
	const table = (heading, full, caption, wide) => { const t = paged(full); if (t.rows.length) sections.push({ heading, caption, table: t, count: t.count, wide, filtered: Boolean(t.filters && t.filters.length) }); };
	// Finds of a site, feature or type: the full page width and the list filters (planning#68)
	const findsSection = (heading, finds) => table(heading, withFilters(findsTable(finds, iri), FIND_FILTERS), FINDS_CAPTION, true);

	// The sites and features among some records, each as a table
	const contexts = (iriList, what) => {
		table(`Features ${what}`, withFilters(featuresTable(iriList.filter((x) => kindOf(x) === "feature"), true), FEATURE_FILTERS), null, true);
		table(`Sites ${what}`, withFilters(sitesTable(iriList.filter((x) => kindOf(x) === "site")), SITE_FILTERS), null, true);
	};

	// "Released records" of a phase, culture or region: how many of each kind, without the kinds it has none of
	const recordCounts = (...numbers) => {
		const names = [["site", "sites"], ["feature", "features"], ["find", "finds"], ["analysis", "analyses"]];
		const total = numbers.flatMap((x, i) => (x ? [`${x.toLocaleString("en")} ${names[i][x === 1 ? 0 : 1]}`] : []));
		fact("Released records", total.length ? [{ text: total.join(", ") }] : []);
	};
	// Phases and cultures: how many records are dated to them, and their sites with these numbers
	const datedRecords = (phases, what) => {
		const d = datedTo(phases);
		recordCounts(d.sites.size, d.features.size, d.finds.size, d.analyses.size);
		table(kind === "culture" ? "Sites of this culture" : "Sites dated to this phase", withFilters(datedSitesTable(d, kind === "culture"), SITE_FILTERS),
			`Features, finds and analyses: the numbers of released records dated to ${what}, finds and analyses by their context. A site can have more records of other ${kind === "culture" ? "cultures" : "phases"}.`, true);
	};

	// Results of one analysis: composition and lead isotope ratios, a row per value
	const resultSections = ({ elementRows, ratioRows }) => {
		if (elementRows.length) sections.push({ heading: "Composition", caption: "Mass fractions as reported in the publication; “< x” = below x; “≤ x” = at most x; “not detected” = looked for, not found. Copper is not given for copper-base objects; other elements not listed were not analysed.", table: { head: ["Element", "Value", "Unit"], numeric: [1], rows: elementRows.map((r) => r.cells),
			// on wide screens the rows run on in two or three side-by-side tables (planning#66; layout only)
			split: elementRows.length >= 12 ? 3 : elementRows.length >= 6 ? 2 : 1 } });
		if (ratioRows.length) sections.push({ heading: "Lead isotope ratios", caption: "Ratios as reported (dimensionless).", table: { head: ["Ratio", "Value"], numeric: [1], rows: ratioRows.map((r) => r.cells) } });
	};

	// Names: every label with its language
	const names = [...use(P("rdfs", "label")), ...use(P("skos", "prefLabel")), ...use(P("foaf", "name"))];
	if (names.length > 1) techFact("Names", names.map((l) => ({ text: l.value, lang: l.language || undefined, note: LANG_NAMES[l.language] || l.language })));
	techFact("Class", use(P("rdf", "type")).map(val));

	// Types and identifiers, the same for every kind
	fact("Type", use(P("crm", "P2_has_type")).map(val));
	// What the publication calls the object, exactly as printed (planning#108): a key fact beside the assigned type
	const isObjectName = (o) => iris(o.value, P("crm", "P2_has_type")).includes(ID + "object_name_as_reported");
	const identifiedBy = use(P("crm", "P1_is_identified_by"));
	fact("Name in the publication", identifiedBy.filter(isObjectName).map((o) => ({ text: first(o.value, P("crm", "P190_has_symbolic_content")) })));
	const ids = identifiedBy.filter((o) => !isObjectName(o)).map((o) => {
		const content = first(o.value, P("crm", "P190_has_symbolic_content"));
		const t = iris(o.value, P("crm", "P2_has_type")).map((x) => link(x).text).join(", ");
		const isUrl = /^https?:\/\//.test(content || "");
		return { text: content || o.value, href: isUrl ? content : undefined, external: isUrl, note: t || undefined };
	});
	techFact("Identifiers", ids);
	techFact("Identifier", use(P("dcterms", "identifier")).map(lit));
	const notes = use(P("crm", "P3_has_note")).map(lit);  // shown after the kind's own facts
	const title = titleOf(iri);
	let summary = [];                               // items of the line under the title (values only; nothing the title says already)

	if (kind === "find") {
		fact("Material", use(P("crm", "P45_consists_of")).map(val));
		used.add(P("crmarchaeo", "AP21i_is_contained_in"));
		used.add(P("crm", "P53_has_former_or_current_location"));
		const c = contextOf(iri);
		fact("Found in (feature)", c.features.map(link));
		fact(c.withoutFeature ? "Found at (site)" : "Site", c.sites.map(link));
		fact("Dated by its context to", c.phases.map(link));
		const type = short(get("Type"));
		summary = [title.toLowerCase().startsWith(type.toLowerCase()) ? "" : type, short(get("Material")), shortContext(c, title), short(get("Dated by its context to"))];
		fact("Parts", use(P("crm", "P46_is_composed_of")).map(val));
		fact("Part of", use(P("crm", "P46i_forms_part_of")).map(val));
		// The results on the find's page: one analysis as on its own page, several side by side (one row each)
		const analyses = analysesOf(iri);
		// an analysis of a part (blade, inlay) must say so: then the table keeps the sampled object of each row
		const ofPart = analyses.some((a) => objsOfAnalysis(a).some((o) => o !== iri));
		if (analyses.length === 1 && !ofPart) resultSections(resultsOf(analyses[0]));
		else if (analyses.length) {
			const { composition, ratios } = resultsTables(analyses, publicationsOf(iri, kind).length > 1);
			const noObject = (t) => (ofPart ? { ...t, head: t.head.map((h, i) => (i === 1 ? "Sampled object" : h)) } : { ...t, head: t.head.filter((_, i) => i !== 1), rows: t.rows.map((r) => r.filter((_, i) => i !== 1)), numeric: t.numeric.map((i) => i - 1) });
			table("Composition", noObject(composition), `${composition.units.length === 1 ? `In ${composition.units[0]}, one` : "One"} row per analysis, as reported; “< x” = below x; “≤ x” = at most x; “n.d.” = not detected (looked for, not found); empty = not analysed. Copper is not given for copper-base objects.${composition.withMeasured ? " “Measured on”: a surface or corrosion measurement doesn’t give the composition of the metal; empty = metal, or the publication doesn’t say." : ""}`, true);
			table("Lead isotope ratios", noObject(ratios), "One row per analysis, ratios as reported (dimensionless); empty = not reported.", true);
		}
		list("Analyses", analyses.map(link));
	}

	if (kind === "analysis") {
		const samples = use(P("afx", "AFX_0000399")).map((o) => o.value);
		const objects = [...new Set(samples.flatMap((s) => subs(s, P("crmsci", "O5_removed"))).flatMap((st) => iris(st, P("crmsci", "O3_sampled_from"))))];
		fact("Sampled object", objects.map(link));
		const measured = measuredOf(iri);
		if (measured) fact("Measured on", [{ text: `${measured}: not the composition of the metal` }]);
		// The object's context, as on its own page (a sample of a part: the part's whole)
		const finds = objects.flatMap((o) => (kindOf(o) === "find" ? [o] : iris(o, P("crm", "P46i_forms_part_of"))));
		const ctx = finds.map(contextOf);
		const ctxLinks = [...new Set(ctx.flatMap((x) => [...x.features, ...x.sites]))].map(link);
		fact("Context of the object", ctxLinks);
		fact("Dated by its context to", [...new Set(ctx.flatMap((x) => x.phases))].map(link));
		fact("Carried out by", use(P("crm", "P14_carried_out_by")).map(val));
		techFact("Sample", samples.map((s) => ({ text: labelOf(s) || curie(s) })));
		// Results (has output): element mass fractions and lead isotope ratios
		used.add(P("afx", "AFX_0000395"));
		const results = resultsOf(iri);
		resultSections(results);
		// "Chemical analysis …" in the title says what was measured; an analysis with both kinds of results names them
		const both = results.elementRows.length && results.ratioRows.length;
		summary = [measured ? `Measured on the ${measured}` : "", both ? "Chemical composition, lead isotope ratios" : "", ctx.map((x) => shortContext(x, title)).filter(Boolean).join("; "),
			short(get("Dated by its context to")), short(get("Carried out by"))];
		list("Used in analysis runs", runsOf(iri).map(link));
	}

	if (kind === "run") {
		used.add(P("rdfs", "label"));
		fact("What it computed", use(P("dcterms", "description")).map(lit));
		const inputs = use(P("prov", "used")).map((o) => o.value);
		const records = inputs.flatMap((x) => iris(x, P("prov", "hadMember")));
		const releases = inputs.flatMap((x) => iris(x, P("prov", "wasDerivedFrom")));
		const doi = (x) => x.replace(/^https:\/\/doi\.org\//, "doi:");
		fact("Data release", releases.map((r) => ({ ...link(r), note: [doi(r), first(r, P("dcterms", "identifier")) ? "manifest sha256 " + first(r, P("dcterms", "identifier")).slice(0, 12) + "…" : ""].filter(Boolean).join(", ") })));
		fact("Records used", records.length ? [{ text: `${records.length} records, listed below` }] : []);
		const assoc = use(P("prov", "qualifiedAssociation")).map((o) => o.value);
		const plans = assoc.flatMap((a) => iris(a, P("prov", "hadPlan")));
		const agents = assoc.flatMap((a) => iris(a, P("prov", "agent")));
		used.add(P("prov", "wasAssociatedWith"));   // shortcuts of the associations (same agents)
		fact("Methods", plans.filter((x) => mardi.has(x) || x.startsWith(NS.mardi)).map(link));
		fact("Software", agents.filter((x) => x.startsWith(NS.mardi)).map(link));
		fact("Code", plans.filter((x) => x.startsWith("https://github.com/")).map(link));
		fact("Query", inputs.flatMap((x) => iris(x, P("dcterms", "source"))).map(link));
		fact("Run by", agents.filter((x) => !x.startsWith(NS.mardi)).map((a) => ({ href: a, text: labelOf(a) || a, note: a.includes("orcid.org") ? "ORCID iD" : undefined, external: true })));
		fact("Ended", use(P("prov", "endedAtTime")).map((o) => ({ text: o.value.replace("T", " ").replace(/:\d\dZ$/, " UTC").replace(/Z$/, " UTC") })));
		const results = use(P("prov", "generated")).map((o) => o.value);
		fact("Result files", results.map(link));
		fact("Archived at", [...new Set(results.flatMap((r) => iris(r, P("dcterms", "isPartOf"))))].map((a) => ({ ...link(a), text: doi(a), note: "Zenodo" })));
		for (const r of results) {
			const f = resultFile(r);
			if (f) sections.push({ heading: `Result: ${r.split("/").pop()}`, computed: true, wide: true, caption: "Computed by this run from the values of the records listed below, as its code does; not values reported for any record. Cells as in the result file.", table: resultTable(f) });
		}
		// the analyses it used as the analyses list's table (planning#68), anything else as a list
		table("Records used", withFilters(analysesTable(records.filter((x) => kindOf(x) === "analysis")), ANALYSIS_FILTERS),
			"Each analysis with what it reports, its find and the find's context; the values are on the analysis pages.", true);
		list(records.some((x) => kindOf(x) === "analysis") ? "Other records used" : "Records used", records.filter((x) => kindOf(x) !== "analysis").map(link));
		summary = ["Statistical analysis run", short(get("Data release")), short(get("Ended"))];
	}

	if (kind === "site" || kind === "feature" || kind === "region") {
		const places = use(P("crm", "P53_has_former_or_current_location")).map((o) => o.value);
		if (objs(iri, P("geo", "hasGeometry")).length) used.add(P("geo", "hasGeometry"));  // regions carry their own geometry
		const loc = [...places, ...(used.has(P("geo", "hasGeometry")) ? [iri] : [])].map((pl) => {
			const wkt = iris(pl, P("geo", "hasGeometry")).map((g) => first(g, P("geo", "asWKT")))[0] || "";
			const pt = wkt.match(/POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i);
			const certainty = iris(pl, P("crm", "P2_has_type")).map((x) => link(x).text).join(", ");
			if (pt) return { text: `${pt[2]}° N, ${pt[1]}° E`, note: ["WGS 84", certainty].filter(Boolean).join("; ") };
			return wkt ? { text: wkt.startsWith("POLYGON") || wkt.startsWith("MULTIPOLYGON") ? "polygon (area around its sites)" : wkt.slice(0, 60), note: certainty || undefined } : null;
		}).filter(Boolean);
		fact(kind === "region" ? "Area" : "Location", loc);
		const regions = [iri, ...places].flatMap((x) => iris(x, P("crm", "P89_falls_within"))).filter((x) => kindOf(x) === "region");
		used.add(P("crm", "P89_falls_within"));
		fact("Region", regions.map(link));
		fact("Part of", use(P("crm", "P46i_forms_part_of")).map(val));
		fact("Dated to (phase)", use(P("crm", "P8i_witnessed")).map(val));
		if (kind === "site") summary = [short(get("Type")), short(get("Region")), short(get("Location"))];
		if (kind === "feature") summary = [short(get("Type")), short(get("Dated to (phase)"))];   // the site is in the title
		if (kind === "region") {
			const sites = sitesInRegion(iri), finds = new Set(sites.flatMap((s) => countsOf(s).finds));
			recordCounts(sites.length, new Set(sites.flatMap((s) => countsOf(s).features)).size, finds.size, new Set([...finds].flatMap(analysesOf)).size);
			table("Sites in this region", withFilters(sitesTable(sites, iri), SITE_FILTERS), "Features, finds and analyses: the numbers of released records of the site.", true);
		} else {
			const parts = featuresBelow(iri);
			table(kind === "site" ? "Features" : "Parts of this feature", withFilters(featuresTable(parts), FEATURE_FILTERS));
			const finds = [
				...[iri, ...parts].flatMap((x) => subs(x, P("crmarchaeo", "AP21i_is_contained_in"))),
				...places.flatMap((pl) => subs(pl, P("crm", "P53_has_former_or_current_location"))).filter((x) => kindOf(x) === "find"),
			];
			findsSection("Finds", [...new Set(finds)]);
		}
	}

	// Timeline (planning#68; owner, 2026-12-12): the phases of a chronology system as bars from their
	// reported start to their reported end, on a year axis. Only the drawing uses the numbers; the dates
	// shown are the reported ones, and a phase without dates is listed without a bar.
	const timeline = (schemeIri, current) => {
		const phases = subs(schemeIri, P("skos", "inScheme")).filter((x) => kindOf(x) === "period").map((ph) => {
			const t = iris(ph, P("crm", "P4_has_time-span"))[0];
			const b = t && first(t, P("crm", "P79_beginning_is_qualified_by")), e = t && first(t, P("crm", "P80_end_is_qualified_by"));
			return { ...link(ph), start: b != null && b !== "" ? Number(b) : null, end: e != null && e !== "" ? Number(e) : null,
				dates: b || e ? `${year(b)} – ${year(e)}` : "no dates given", current: ph === current };
		});
		const dated = phases.filter((x) => Number.isFinite(x.start) && Number.isFinite(x.end));
		if (dated.length < 2 && !(dated.length && current)) return null;
		const lo = Math.min(...dated.map((x) => x.start)), hi = Math.max(...dated.map((x) => x.end));
		const step = [50, 100, 200, 250, 500, 1000].find((st) => (hi - lo) / st <= 6) || 1000;   // at most about 7 labels
		const from = Math.floor(lo / step) * step, to = Math.ceil(hi / step) * step, pos = (y) => (100 * (y - from)) / (to - from || 1);
		const ticks = [];
		for (let y = from; y <= to; y += step) ticks.push({ at: pos(y), text: year(String(y)) });
		const rows = phases.sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity) || collator.compare(a.text, b.text))
			.map((x) => (Number.isFinite(x.start) && Number.isFinite(x.end) ? { ...x, left: pos(x.start), width: Math.max(pos(x.end) - pos(x.start), 0.6) } : x));
		return { scheme: link(schemeIri), rows, ticks };
	};

	if (kind === "period") {
		const ts = use(P("crm", "P4_has_time-span")).map((o) => o.value)[0];
		if (ts) fact("Time-span", [{ text: `${year(first(ts, P("crm", "P79_beginning_is_qualified_by")))} – ${year(first(ts, P("crm", "P80_end_is_qualified_by")))}`, note: "as given by the chronology system" }]);
		fact("Chronology system", use(P("skos", "inScheme")).map(val));
		fact("Part of (culture)", use(P("crm", "P9i_forms_part_of")).map(val));
		// the PeriodO periods the phase is or is dated by, and the remark on how its dates were derived
		// (ingest rounds 30, 31; owner, 2026-12-19, planning#74): LOD-AM's own note, not the source's
		fact("Close match (PeriodO)", use(P("skos", "closeMatch")).map(val));
		fact("Note on the dating", notes.splice(0));
		datedRecords([iri], "this phase");
		table("Features dated to this phase", withFilters(featuresTable(subs(iri, P("crm", "P8i_witnessed")).filter((x) => kindOf(x) === "feature"), true), FEATURE_FILTERS), null, true);
		for (const sch of iris(iri, P("skos", "inScheme"))) {
			const tl = timeline(sch, iri);
			if (tl) sections.push({ heading: `In the ${tl.scheme.text}`, timeline: tl, caption: "Each phase from its start to its end as given by the chronology system; this phase is highlighted." });
		}
		summary = [short(get("Time-span")), short(get("Part of (culture)")), short(get("Chronology system"))];
	}
	if (kind === "culture") {
		fact("Phases", sortLinks(use(P("crm", "P9_consists_of")).map(val)));   // beside the map of their sites
		datedRecords(iris(iri, P("crm", "P9_consists_of")), "a phase of this culture");
	}
	if (kind === "chronology") {
		// the publication the chronology comes from (dcterms:source; knowledge-graph CONVENTIONS "Local periods")
		fact("Source", use(P("dcterms", "source")).map(val));
		const tl = timeline(iri);
		if (tl) sections.push({ heading: "Phases in this system", count: tl.rows.length, timeline: tl, caption: "Each phase from its start to its end as given by the chronology system." });
		else list("Phases in this system", subs(iri, P("skos", "inScheme")).filter((x) => kindOf(x)).map(link));
		summary = get("Source") ? [`after ${short(get("Source"))}`] : [];
	}

	if (kind === "type") {
		const schemes = [...new Set([...use(P("skos", "inScheme")), ...use(P("skos", "topConceptOf"))].map((o) => o.value))];
		fact("Scheme", schemes.map(link));
		fact("Broader", use(P("skos", "broader")).map(val));
		fact("Close match", use(P("skos", "closeMatch")).map(val));
		fact("Broad match", use(P("skos", "broadMatch")).map(val));
		list("Narrower", subs(iri, P("skos", "broader")).map(link));
		summary = [get("Broader") ? `narrower term of ${short(get("Broader"))}` : "", short(get("Scheme"))];
		const ofType = subs(iri, P("crm", "P2_has_type")).filter((x) => kindOf(x));
		findsSection("Finds of this type", ofType.filter((x) => kindOf(x) === "find"));
		contexts(ofType, "of this type");
		list("Other records of this type", ofType.filter((x) => !["find", "site", "feature"].includes(kindOf(x))).map(link));
	}

	if (kind === "lab") {
		fact("Same as", use(P("owl", "sameAs")).map(val));
		table("Analyses", withFilters(analysesTable(subs(iri, P("crm", "P14_carried_out_by")), iri), ANALYSIS_FILTERS), ANALYSES_CAPTION, true);
	}

	fact("Note (from the source)", notes);
	fact("Documented in", use(P("crm", "P70i_is_documented_in")).map(val));
	if (kind === "find") {
		const own = iris(iri, P("crm", "P70i_is_documented_in"));
		const ofAnalyses = [...new Set(analysesOf(iri).flatMap((a) => publicationsOf(a)))];
		if (ofAnalyses.some((p) => !own.includes(p))) fact("Analyses published in", ofAnalyses.map(link));
	}
	if (kind === "find" || kind === "analysis") summary.push(short(get("Documented in")));
	// Other kinds (labs, regions, cultures, chronology systems): no summary line;
	// their key facts are short enough
	summary = dedupe(summary);

	// Everything not shown above, so no statement is hidden
	const other = [];
	for (const [p, os] of out.get(iri) || []) {
		if (used.has(p)) continue;
		for (const o of os) other.push([{ text: curie(p), code: true }, val(o)]);
	}
	if (other.length) sections.push({ heading: "Other statements", tech: true, table: { head: ["Property", "Value"], rows: other } });

	const label = labelOf(iri) || iri.slice(ID.length);
	const description = `${KINDS[kind].singular}: ${title}${summary.length ? ". " + summary.join(" · ") : ""}`;
	// Results of a find or an analysis: on phones they come before the map (_includes/lodam/record.njk)
	if (kind === "find" || kind === "analysis") for (const s of sections) if (["Composition", "Lead isotope ratios"].includes(s.heading)) s.results = true;
	return { iri, kind, kindLabel: KINDS[kind].singular, path: pathOf(iri), label, title, summary, description, facts, tech, sections };
}

// --- Per-record files and citation (planning#13) -------------------------------------------
// A record's own triples: the record and its helper nodes, whose IRIs continue the record's IRI
// (<record>/sample, <record>/as, <record>/time_span, ...). Same data as its page.
// Indexed once by every "/"-prefix of the subject, in the order of the files, so a record's quads
// come out exactly as a filter over all quads would give them (two lookups per record page).
const quadsUnder = new Map();
for (const q of quads) {
	const s = q.subject.value;
	for (let i = s.length; i > 0; i = s.lastIndexOf("/", i - 1)) {
		const key = s.slice(0, i);
		if (!quadsUnder.has(key)) quadsUnder.set(key, []);
		quadsUnder.get(key).push(q);
		if (i <= ID.length) break;   // nothing below the base IRI is a record
	}
}
const ownQuads = (iri) => quadsUnder.get(iri) || [];
function usedPrefixes(qs) {
	const terms = qs.flatMap((q) => [q.subject, q.predicate, q.object]).filter((t) => t.termType === "NamedNode").map((t) => t.value);
	const pre = { "": ID };
	for (const [p, ns] of Object.entries(NS)) if (terms.some((t) => t.startsWith(ns))) pre[p] = ns;
	return pre;
}
function turtleOf(iri) {
	const qs = ownQuads(iri);
	const w = new Writer({ prefixes: usedPrefixes(qs) });
	w.addQuads(qs);
	let text = "";
	w.end((err, result) => { if (err) throw err; text = result; });
	return `# ${labelOf(iri) || iri}\n# ${iri} · LOD-AM (${metadata.url}) · CC BY 4.0\n\n${text}`;
}
// JSON-LD with the same prefixes as the Turtle file: one node per subject, values as
// {"@id"} or {"@value", "@language" | "@type"}
function jsonldOf(iri) {
	const qs = ownQuads(iri);
	const pre = usedPrefixes(qs);
	const short = (t) => { for (const [p, ns] of Object.entries(pre)) if (p && t.startsWith(ns)) return `${p}:${t.slice(ns.length)}`; return t; };
	const nodes = new Map();
	for (const q of qs) {
		const id = q.subject.value;
		if (!nodes.has(id)) nodes.set(id, { "@id": id });
		const n = nodes.get(id);
		if (q.predicate.value === NS.rdf + "type" && q.object.termType === "NamedNode") { (n["@type"] ||= []).push(short(q.object.value)); continue; }
		const o = q.object.termType === "Literal"
			? (q.object.language ? { "@value": q.object.value, "@language": q.object.language }
				: q.object.datatype && q.object.datatype.value !== NS.xsd + "string" ? { "@value": q.object.value, "@type": short(q.object.datatype.value) } : { "@value": q.object.value })
			: { "@id": q.object.value };
		(n[short(q.predicate.value)] ||= []).push(o);
	}
	const context = Object.fromEntries(Object.entries(pre).filter(([p]) => p));
	return JSON.stringify({ "@context": context, "@graph": [...nodes.values()] }, null, 1) + "\n";
}
// "Cite this record": the LOD-AM release (version, DOI from _data/metadata.js, set at each
// release) and the publications the values come from
function citeOf(iri, kind) {
	// A run is cited by its own archive (the Zenodo version DOI of its release in LOD-AM/analyses,
	// planning#54), with the data release it read; the other records by the website release
	const runArchive = kind === "run" ? iris(iri, P("prov", "generated")).flatMap((r) => iris(r, P("dcterms", "isPartOf")))[0] : null;
	const runRelease = kind === "run" ? iris(iri, P("prov", "used")).flatMap((x) => iris(x, P("prov", "wasDerivedFrom")))[0] : null;
	const ended = kind === "run" ? first(iri, P("prov", "endedAtTime")) : null;
	const rel = kind === "run"
		? { doi: runArchive ? runArchive.replace("https://doi.org/", "") : undefined, date: ended }
		: metadata.release || {};
	const author = metadata.author.name.split(" ");
	const family = author.pop(), given = author.join(" ");
	const yearOf = (rel.date || new Date().toISOString()).slice(0, 4);
	const label = titleOf(iri);
	const pubs = publicationsOf(iri, kind);
	const source = pubs.map((p) => citation(p) + (first(p, P("prism", "doi")) ? ` (https://doi.org/${first(p, P("prism", "doi"))})` : ""));
	if (runRelease) source.push(`${labelOf(runRelease) || "LOD-AM data release"} (${runRelease})`);
	const project = "LOD-AM – Linked Open Data for Ancient Metallurgy";
	const text = `${family}, ${given} (${yearOf}): ${label}. ${KINDS[kind].singular} in ${project}`
		+ (rel.version ? `, version ${rel.version}` : "") + `. ${iri}`
		+ (rel.doi ? `. https://doi.org/${rel.doi}` : "")
		+ (source.length ? `. Data from ${source.join("; ")}` : "") + ".";
	const key = `lodam_${kind}_${iri.split("/").pop().slice(0, 8)}`;
	const esc = (x) => x.replace(/[{}\\]/g, "");
	const bib = [
		`@misc{${key},`,
		`  author       = {${family}, ${given}},`,
		`  title        = {${esc(label)}},`,
		`  howpublished = {${KINDS[kind].singular} in ${project}},`,
		`  year         = {${yearOf}},`,
		rel.version ? `  version      = {${rel.version}},` : null,
		rel.doi ? `  doi          = {${rel.doi}},` : null,
		`  url          = {${iri}},`,
		source.length ? `  note         = {Data from ${esc(source.join("; "))}},` : null,
		`}`,
	].filter(Boolean).join("\n");
	return { text, bibtex: bib, release: rel.version ? { version: rel.version, doi: rel.doi } : null };
}

const records = [];
for (const s of out.keys()) {
	const kind = kindOf(s);
	if (kind) {
		const v = makeView(s, kind);
		const base = v.path.replace(/\/$/, "");
		v.files = { ttl: `${base}.ttl`, jsonld: `${base}.jsonld` };
		v.cite = citeOf(s, kind);
		records.push(v);
	}
}
records.sort((a, b) => collator.compare(a.label, b.label));
const byKind = Object.fromEntries(Object.keys(KINDS).map((k) => [k, records.filter((r) => r.kind === k)]));

// The typology as released (page /data/types/): the concepts of :typology as a tree along skos:broader
// (classes, groups, types; ingest's find_class, type_group, type), English labels, with the number of
// released finds of each concept and, for a concept with narrower ones, of all finds below it (counts of
// records, as on the list pages). Only concepts in the released data. Types of sites and features
// (no scheme) are listed apart, with the number of sites and features of each.
const TYPOLOGY = ID + "typology";
const inTypology = (t) => [P("skos", "inScheme"), P("skos", "topConceptOf")].some((p) => iris(t, p).includes(TYPOLOGY));
const byLabel = (a, b) => collator.compare(a.text, b.text);
function typeNode(t, seen) {
	seen.add(t);
	const kids = subs(t, P("skos", "broader")).filter((c) => kindOf(c) === "type" && out.has(c) && !seen.has(c)).map((c) => typeNode(c, seen));
	const own = subs(t, P("crm", "P2_has_type")).filter((x) => kindOf(x) === "find");
	const below = new Set([...own, ...kids.flatMap((k) => k.finds)]);
	return { node: { ...link(t), own: own.length, total: below.size, children: kids.map((k) => k.node).sort(byLabel) }, finds: [...below] };
}
const typologyTypes = byKind.type.map((r) => r.iri).filter(inTypology);
const typology = {
	roots: typologyTypes.filter((t) => !iris(t, P("skos", "broader")).some((b) => typologyTypes.includes(b)))
		.map((t) => typeNode(t, new Set()).node).sort(byLabel),
	count: typologyTypes.length,
	contextTypes: byKind.type.map((r) => r.iri).filter((t) => !inTypology(t)).map((t) => {
		const used = subs(t, P("crm", "P2_has_type"));
		return { ...link(t), sites: used.filter((x) => kindOf(x) === "site").length, features: used.filter((x) => kindOf(x) === "feature").length };
	}).sort(byLabel),
};

// All analyses of a publication as published (planning#10): one row per analysis, one column
// per element or ratio that occurs; an empty cell = not analysed. Values exactly as on the
// analysis pages, nothing computed.
// `withSource`: with the publication of each analysis (a find whose data come from more than one)
function resultsTables(analyses, withSource) {
	const num = (a) => first(a, P("dcterms", "identifier")) || labelOf(a) || a;
	const rows = analyses.map((a) => ({ a, r: resultsOf(a) })).sort((x, y) => collator.compare(num(x.a), num(y.a)));
	const object = (a) => objsOfAnalysis(a).map((f) => ({ ...link(f), text: numberOf(f) || link(f).text, title: labelOf(f) || undefined }));
	const build = (pick, headOf) => {
		const withData = rows.filter((x) => pick(x.r).length);
		const withMeasured = withData.some((x) => measuredOf(x.a));   // only then a column says what was measured (planning#128)
		const extra = (withSource ? 1 : 0) + (withMeasured ? 1 : 0);
		const cols = new Map();
		for (const x of withData) for (const c of pick(x.r)) if (!cols.has(c.key)) cols.set(c.key, c);
		const order = [...cols.values()].sort((a, b) => (typeof a.sort === "number" ? a.sort - b.sort : collator.compare(a.sort, b.sort)));
		const units = [...new Set(order.map((c) => c.unit).filter(Boolean))];
		return {
			head: ["Analysis", "Object", ...(withSource ? ["Published in"] : []), ...(withMeasured ? ["Measured on"] : []), ...order.map(headOf)],
			numeric: order.map((_, i) => i + 2 + extra),
			withMeasured,
			units,
			count: withData.length,
			rows: withData.map((x) => [
				// without a number only the kind ("Chemical analysis"): the object is in the next column
				{ ...link(x.a), text: first(x.a, P("dcterms", "identifier")) || num(x.a).split(" of ")[0], title: labelOf(x.a) || undefined },
				cell(object(x.a)),
				...(withSource ? [cell(publicationsOf(x.a).map((p) => ({ ...link(p), text: citation(p), title: pubTitle(p) || undefined })))] : []),
				...(withMeasured ? [measuredCell(x.a)] : []),
				...order.map((c) => {
					const v = pick(x.r).find((y) => y.key === c.key)?.shown || { text: "" };
					// "not detected" as "n.d." in these dense tables (explained in the caption)
					return v.text === "not detected" ? { text: "n.d.", note: true, title: "not detected" } : v;
				}),
			]),
		};
	};
	return {
		composition: build((r) => r.elementRows, (c) => c.head),
		ratios: build((r) => r.ratioRows, (c) => ({ text: c.key })),
	};
}
// Histograms of the reported element contents of a publication (planning#23, owner 2026-11-19:
// "histograms with a log10 scale of all present elements"). One per element, all on the same
// log10 axis (quarter-decade bins) and the same count axis, so the elements can be compared.
// Only reported numbers are plotted. "Not detected", upper limits ("< x", "≤ x") and 0 have no place
// on a log scale; they are counted next to the chart instead. The values themselves are not
// changed; the binning is only for drawing.
const BINS_PER_DECADE = 4;
// Surface and corrosion measurements don't give the composition of the metal: they are left out of the charts and
// shown, with the others, only in a second set the reader opens (planning#128, owner 2026-12-27).
function histogramSetsOf(analyses) {
	const metal = analyses.filter((a) => !measuredOf(a));
	const other = analyses.filter((a) => measuredOf(a) && resultsOf(a).elementRows.length);
	return { metal: histogramsOf(metal), all: other.length ? histogramsOf(analyses) : null, other: other.length,
		kinds: [...new Set(other.map(measuredOf))].sort().reverse() };
}
// Elements left out of the histograms (owner, 2026-11-19: "We can ignore P and Te for the
// histograms"). Their values stay in the tables and on the analysis pages.
const HISTOGRAM_EXCLUDE = new Set([NS.chebi + "28659", NS.chebi + "30452"]);   // phosphorus, tellurium
function histogramsOf(analyses) {
	const byElement = new Map();
	const excluded = new Set();
	for (const a of analyses) for (const r of resultsOf(a).elementRows) {
		if (HISTOGRAM_EXCLUDE.has(r.key)) { excluded.add(r.head.text); continue; }
		if (!byElement.has(r.key)) byElement.set(r.key, { head: r.head, sort: r.sort, unit: r.unit, values: [], nd: 0, limit: 0, zero: 0 });
		const e = byElement.get(r.key);
		if (r.shown.text === "not detected") e.nd++;
		else if (r.shown.limit) e.limit++;
		else if (Number(r.shown.text) > 0) e.values.push(Number(r.shown.text));
		else if (Number(r.shown.text) === 0) e.zero++;
	}
	const all = [...byElement.values()].flatMap((e) => e.values);
	if (!all.length) return null;
	const lo = Math.floor(Math.log10(Math.min(...all))), hi = Math.ceil(Math.log10(Math.max(...all)) + 1e-9);
	const nBins = (hi - lo) * BINS_PER_DECADE;
	const edge = (i) => 10 ** (lo + i / BINS_PER_DECADE);
	const fmt = (x) => Number(x.toPrecision(2)).toString();
	const elementsList = [...byElement.values()].sort((a, b) => a.sort - b.sort).map((e) => {
		const counts = new Array(nBins).fill(0);
		// small epsilon so values exactly on a decade (0.001) fall into the bin that starts there
		for (const v of e.values) counts[Math.min(nBins - 1, Math.floor((Math.log10(v) - lo) * BINS_PER_DECADE + 1e-9))]++;
		return { ...e, n: e.values.length, bins: counts.map((c, i) => ({ i, count: c, from: fmt(edge(i)), to: fmt(edge(i + 1)) })) };
	});
	const units = [...new Set(elementsList.map((e) => e.unit).filter(Boolean))];
	return { lo, hi, nBins, binsPerDecade: BINS_PER_DECADE, decades: Array.from({ length: hi - lo + 1 }, (_, i) => lo + i),
		yMax: Math.max(...elementsList.flatMap((e) => e.bins.map((b) => b.count))), units, elements: elementsList,
		excluded: [...excluded].sort() };
}

// Lead isotope diagrams of a publication (owner, 2026-11-19): two scatterplots with the same Y.
// With 204Pb-based ratios: Y = 206Pb/204Pb against X = 208Pb/204Pb, then X = 207Pb/204Pb.
// Only without 204Pb-based ratios: Y = 204Pb/206Pb against X = 208Pb/206Pb, then X = 207Pb/206Pb.
// Ratios are plotted as reported and never converted (e.g. 206/204 is not computed from 204/206).
const ISOTOPE_PLOTS = [
	{ y: "lead-206 / lead-204", xs: ["lead-208 / lead-204", "lead-207 / lead-204"] },
	{ y: "lead-204 / lead-206", xs: ["lead-208 / lead-206", "lead-207 / lead-206"] },   // only without 204-based data
];
const ratioLabel = (key) => key.replace(/lead-(\d+) \/ lead-(\d+)/, (_, a, b) => `${a}Pb/${b}Pb`);
function isotopePlotsOf(analyses) {
	const rows = analyses.map((a) => {
		const v = {};
		for (const r of resultsOf(a).ratioRows) if (r.shown.num && !r.shown.limit) v[r.key] = Number(r.shown.text);
		return { a, v };
	}).filter((x) => Object.keys(x.v).length);
	if (!rows.length) return null;
	const has = (key) => rows.some((x) => key in x.v);
	const set = ISOTOPE_PLOTS.find((s) => has(s.y) && s.xs.some(has));
	if (!set) return null;
	const num = (a) => first(a, P("dcterms", "identifier")) || labelOf(a) || a;
	const plots = set.xs.filter(has).map((x) => ({
		x, y: set.y, xLabel: ratioLabel(x), yLabel: ratioLabel(set.y),
		points: rows.filter((r) => x in r.v && set.y in r.v).map((r) => {
			const objs = objsOfAnalysis(r.a);
			return { x: r.v[x], y: r.v[set.y], href: pathOf(r.a), analysis: num(r.a),
				object: objs.map((o) => numberOf(o) || labelOf(o) || "").join(", ") };
		}),
	}));
	return { basis: set === ISOTOPE_PLOTS[0] ? "204" : "206", plots };
}

// The object(s) an analysis sampled (analysis → sample → sampling event → object)
function objsOfAnalysis(a) {
	return [...new Set(iris(a, P("afx", "AFX_0000399")).flatMap((s) => subs(s, P("crmsci", "O5_removed"))).flatMap((st) => iris(st, P("crmsci", "O3_sampled_from"))))];
}

// Publications (page /id/pub/<uuid>/, or /data/publications/<citation key>/ in older data; pubPath)
const publications = [...out.keys()].filter(isPublication).map((iri) => {
	const docs = subs(iri, P("crm", "P70i_is_documented_in")).filter((x) => kindOf(x));
	// a journal by name (prism:publicationName, planning#70); a chapter's book is its helper node
	// <pub>/book (dcterms:isPartOf); older data also linked journals that way
	const journalName = first(iri, P("prism", "publicationName"));
	const container = iris(iri, P("dcterms", "isPartOf"))[0];
	const journal = journalName ? { text: journalName } : container ? link(container) : null;
	const inBook = !journalName && !!container && types(container).includes(P("fabio", "Book"));
	const pages = [first(iri, P("prism", "startingPage")), first(iri, P("prism", "endingPage"))].filter(Boolean).join("–") || first(iri, P("prism", "pageRange"));
	const { names, etAl } = authorsOf(iri);
	const editors = splitNames(first(iri, P("dc", "contributor")) || (inBook ? first(container, P("dc", "contributor")) : null));
	const path = pubPath(iri);
	return {
		iri, key: pubKey(iri), path, legacyPath: legacyPubPath(iri),
		files: hasPubIri(iri) ? { ttl: path.replace(/\/$/, ".ttl"), jsonld: path.replace(/\/$/, ".jsonld") } : null,
		citation: citation(iri), title: first(iri, P("dcterms", "title")), fullTitle: pubTitle(iri), english: englishTitle(iri),
		authors: [...names.map((a) => (a.iri ? link(a.iri) : { text: a.name })), ...(etAl ? [{ text: "et al." }] : [])],
		// "Family, Given" names are separated as in the data, by semicolons
		nameSep: [...names, ...editors.names].some((a) => !a.iri && a.name.includes(",")) ? "; " : ", ",
		editors: [...editors.names.map((a) => ({ text: a.name })), ...(editors.etAl ? [{ text: "et al." }] : [])],
		year: first(iri, P("fabio", "hasPublicationYear")),
		journal, inBook, volume: first(iri, P("prism", "volume")), pages,
		doi: first(iri, P("prism", "doi")), classes: types(iri).map(link),
		summary: [citation(iri), journal ? (container && !journalName && labelOf(container)) || journal.text : null, pages ? `pp. ${pages}` : null].filter(Boolean),
		finds: sortLinks(docs.filter((x) => kindOf(x) === "find").map(link)),
		findsTable: paged(withFilters(findsTable(docs.filter((x) => kindOf(x) === "find")), FIND_FILTERS)), findsCaption: FINDS_CAPTION,
		analyses: sortLinks(docs.filter((x) => kindOf(x) === "analysis").map(link)),
		results: resultsTables(docs.filter((x) => kindOf(x) === "analysis")),
		histograms: histogramSetsOf(docs.filter((x) => kindOf(x) === "analysis")),
		isotopePlots: isotopePlotsOf(docs.filter((x) => kindOf(x) === "analysis")),
		other: sortLinks(docs.filter((x) => !["find", "analysis"].includes(kindOf(x))).map(link)),
		// chronology systems that name this publication as their source (dcterms:source)
		chronologies: sortLinks(subs(iri, P("dcterms", "source")).filter((x) => kindOf(x) === "chronology").map(link)),
		// released = its data is on the site (data/published/<key>.ttl); otherwise only cited as a source
		released: datasets.some((d) => d.key === pubKey(iri)),
	};
}).sort((a, b) => collator.compare(a.citation, b.citation));

for (const d of datasets) {
	d.publication = publications.find((p) => p.key === d.key) || null;
	// First release of this publication (the oldest changelog entry naming it)
	d.released = [...dataReleases].reverse().find((r) => r.publications.includes(d.key))?.date || null;
	const docs = d.publication ? subs(d.publication.iri, P("crm", "P70i_is_documented_in")) : [];
	d.finds = docs.filter((x) => kindOf(x) === "find").length;
	d.analyses = docs.filter((x) => kindOf(x) === "analysis").length;
}
// Sites with their coordinates as in the data (schema.org Dataset spatialCoverage, maps)
const siteCoords = byKind.site.map((r) => {
	const pl = iris(r.iri, P("crm", "P53_has_former_or_current_location"))[0];
	const wkt = pl ? iris(pl, P("geo", "hasGeometry")).map((g) => first(g, P("geo", "asWKT")))[0] || "" : "";
	const m = wkt.match(/POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i);
	return { iri: r.iri, label: r.label, path: r.path, lon: m ? m[1] : null, lat: m ? m[2] : null };
});

// Base map (planning#18): one relief map in Web Mercator of the whole area of the research database
// (overview.webp from scripts/map/build_maps.py, _data/siteMaps.json). The owner chose this scale
// (2026-11-19): every site page and /data/sites/ show the whole area with the released sites; the
// site of the page is highlighted. Markers are placed here, so the image doesn't change when sites
// are released.
const siteMapData = existsSync("_data/siteMaps.json") ? JSON.parse(readFileSync("_data/siteMaps.json", "utf8")) : null;
let maps = null;
if (siteMapData) {
	const { zoom, tileSize, canvas, extent } = siteMapData;
	const world = tileSize * 2 ** zoom;
	const gx = (lon) => ((lon + 180) / 360) * world;
	const gy = (lat) => ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * world;
	const sites = siteCoords.filter((x) => x.lat != null).map((x) => {
		const lon = Number(x.lon), lat = Number(x.lat);
		return { ...x, inside: lon >= extent.west && lon <= extent.east && lat >= extent.south && lat <= extent.north,
			left: (100 * (gx(lon) - canvas.originX)) / canvas.width, top: (100 * (gy(lat) - canvas.originY)) / canvas.height };
	}).filter((x) => x.inside);
	// The tiles reach beyond the extent (they are aligned to the tile grid); the pages show only the
	// extent. crop = the extent in % of the image; markers keep their % of the whole image.
	const crop = {
		left: (100 * (gx(extent.west) - canvas.originX)) / canvas.width,
		top: (100 * (gy(extent.north) - canvas.originY)) / canvas.height,
		right: (100 * (gx(extent.east) - canvas.originX)) / canvas.width,
		bottom: (100 * (gy(extent.south) - canvas.originY)) / canvas.height,
	};
	crop.width = crop.right - crop.left;
	crop.height = crop.bottom - crop.top;
	crop.ratio = (crop.width * canvas.width) / (crop.height * canvas.height);
	// A label near the east edge goes left of its dot, so the frame doesn't cut it off
	for (const x of sites) x.flip = (x.left - crop.left) / crop.width > 0.8;
	// The markers are one shared pair of files (content/data/map-sites.11ty.js), not part of every page:
	// each record page has a map, and with a thousand sites the markers alone were 150 KB per page.
	// markers.json for the zoomable map, markers.svg (dots on the canvas of the image) for the static one.
	const json = JSON.stringify(sites.map((x) => [Number(x.lat), Number(x.lon), x.label, x.path]));
	const dotsOf = (list) => list.map((x) => `M${(x.left * canvas.width / 100).toFixed(1)} ${(x.top * canvas.height / 100).toFixed(1)}h.01`).join("");
	const dots = dotsOf(sites);
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvas.width} ${canvas.height}" fill="none" stroke-linecap="round">` +
		`<path stroke="#F5F0E6" stroke-width="16" d="${dots}"/><path stroke="#2B2219" stroke-width="11" d="${dots}"/></svg>\n`;
	const version = createHash("sha256").update(json + svg).digest("hex").slice(0, 12);   // a new release, a new address
	maps = { ...siteMapData, sites, crop, byIri: Object.fromEntries(sites.map((x) => [x.iri, x])),
		markers: { json, svg, jsonPath: "/img/maps/markers.json", svgPath: "/img/maps/markers.svg", version } };
	for (const r of byKind.site) if (sites.some((x) => x.iri === r.iri)) r.map = { current: r.iri };
	// Features, finds and analyses: a small map beside the key facts, zoomed to the site they belong
	// to (planning#66), by the same relations as the facts; nothing new is placed
	const onMap = new Map(sites.map((x) => [x.iri, x]));
	const siteMap = (r, siteIris) => {
		const x = siteIris.map((i) => onMap.get(i)).find(Boolean);
		if (x) r.map = { current: x.iri, site: x.label, side: true };
	};
	for (const r of byKind.feature) siteMap(r, siteOfFeature(r.iri));
	for (const r of byKind.find) siteMap(r, contextOf(r.iri).sites);
	// Phases, cultures, regions: the same sites as in the page's list; a culture: those of its phases
	const sitesMap = (r, siteIris) => {
		const all = [...new Set(siteIris)], shown = all.map((i) => onMap.get(i)).filter(Boolean);
		if (!shown.length) return;
		const dots = dotsOf(shown);
		r.map = { side: true, sites: shown.map((x) => x.path.split("/").at(-2)).join(" "), count: shown.length, missing: all.length - shown.length,
			dots, box: `0 0 ${canvas.width} ${canvas.height}` };
	};
	for (const r of byKind.period) sitesMap(r, datedTo([r.iri]).sites.keys());
	for (const r of byKind.region) sitesMap(r, sitesInRegion(r.iri));
	for (const r of byKind.culture) sitesMap(r, datedTo(iris(r.iri, P("crm", "P9_consists_of"))).sites.keys());
	for (const r of byKind.analysis) siteMap(r, findsOfAnalysis(r.iri).flatMap((f) => contextOf(f).sites));
}

// Records whose pages Eleventy also builds itself, to compare (_config/recordPages.js): one for every combination of
// facts, sections and map that occurs in a kind, up to 12 per kind
const recordSamples = Object.values(byKind).flatMap((list) => {
	const shapes = new Map();
	for (const r of list) {
		const shape = [...r.facts.map((f) => f.label), "|", ...r.sections.map((x) => x.heading), "|", r.map ? (r.map.sites ? "sites" : r.map.side ? "side" : "map") : ""].join();
		if (!shapes.has(shape)) shapes.set(shape, r);
	}
	return [...shapes.values()].slice(0, 12);
});

const releasedPublications = publications.filter((p) => p.released);
// Turtle and JSON-LD downloads: every record, and every publication with a pub/<uuid> IRI
const downloads = [...records, ...publications.filter((p) => p.files)];
// A publication whose page moved to /id/pub/<uuid>/ (planning#70): its old address, and that of its
// analyses page, forward there (published posts link them; the site has no server-side redirects)
const publicationRedirects = publications.filter((p) => p.path !== p.legacyPath).flatMap((p) => [
	{ from: p.legacyPath, to: p.path, title: p.citation },
	...(p.released ? [{ from: p.legacyPath + "analyses/", to: p.path + "analyses/", title: `Analyses in ${p.citation}` }] : []),
]);

// Full dump and VoID description (website#19). The dump /data/lod-am.ttl is the union of all
// released files (data/published/*.ttl), each triple once; the vocabularies in data/vocab are not
// in it (the SPARQL endpoint has them too). Stored as .gz (content/data/dump.11ty.js). /data/void.ttl describes it: one void:Dataset for all
// released data, one subset per publication. Both are built from the files as released, nothing
// is changed; npm run check compares them with data/published.
const DUMP_PATH = "/data/lod-am.ttl", VOID_PATH = "/data/void.ttl";
const abs = (path) => new URL(path.replace(/^\//, ""), metadata.url).href;
const serialize = (quads, prefixes, header) => {
	const w = new Writer({ prefixes });
	w.addQuads(quads);
	let text = "";
	w.end((err, result) => { if (err) throw err; text = result; });
	return `${header}\n\n${text}`;
};
function dumpOf() {
	const qs = publishedQuads;
	return serialize(qs, usedPrefixes(qs),
		`# LOD-AM: all released data (${datasets.map((d) => d.key).join(", ")}) · ${metadata.url} · CC BY 4.0\n` +
		`# ${qs.length} triples. Description: ${abs(VOID_PATH)}`);
}
function voidOf() {
	const { namedNode: N, literal: L, quad: Q } = DataFactory;
	const V = "http://rdfs.org/ns/void#", XSD = NS.xsd, DC = NS.dcterms, FOAF = NS.foaf;
	const qs = [];
	const add = (s, p, o) => qs.push(Q(N(s), N(p), o));
	const dateLit = (d) => L(d, N(XSD + "date"));
	const intLit = (n) => L(String(n), N(XSD + "integer"));
	const all = publishedQuads, subjects = new Set(all.map((q) => q.subject.value));
	const ds = abs("/data/") + "#dataset";
	const me = abs("/about/") + "#me";
	const dates = dataReleases.map((r) => r.date).sort();
	// vocabularies = namespaces of the properties and classes used
	const used = new Set([...all.map((q) => q.predicate.value), ...all.filter((q) => q.predicate.value === NS.rdf + "type").map((q) => q.object.value)]);
	const vocabularies = Object.values(NS).filter((ns) => [...used].some((t) => t.startsWith(ns))).sort();
	const entities = records.filter((r) => subjects.has(r.iri)).length;

	add(ds, NS.rdf + "type", N(V + "Dataset"));
	add(ds, DC + "title", L("LOD-AM: archaeometallurgical data on copper-base objects (released publications)", "en"));
	add(ds, DC + "description", L("Linked Open Data on ancient copper-base metal objects, their contexts and their chemical and lead isotope analyses, compiled from published sources and released one publication at a time. Values are given as reported in the source publications.", "en"));
	add(ds, DC + "creator", N(me));
	add(ds, DC + "publisher", N(me));
	add(ds, DC + "license", N("https://creativecommons.org/licenses/by/4.0/"));
	if (dates.length) { add(ds, DC + "issued", dateLit(dates[0])); add(ds, DC + "modified", dateLit(dates[dates.length - 1])); }
	add(ds, FOAF + "homepage", N(abs("/data/")));
	add(ds, FOAF + "page", N(abs("/data/model/")));
	add(ds, V + "uriSpace", L(ID));
	add(ds, V + "dataDump", N(abs(DUMP_PATH)));
	if (metadata.sparqlEndpoint) add(ds, V + "sparqlEndpoint", N(metadata.sparqlEndpoint));
	add(ds, V + "feature", N("http://www.w3.org/ns/formats/Turtle"));
	add(ds, V + "triples", intLit(all.length));
	add(ds, V + "entities", intLit(entities));
	for (const ns of vocabularies) add(ds, V + "vocabulary", N(ns));
	for (const d of datasets) {
		const sub = `${ds}-${d.key}`;
		add(ds, V + "subset", N(sub));
		add(sub, NS.rdf + "type", N(V + "Dataset"));
		add(sub, DC + "title", L(`Data of ${d.publication ? d.publication.citation : d.key}`, "en"));
		if (d.publication) add(sub, DC + "source", N(d.publication.iri));
		if (d.released) add(sub, DC + "issued", dateLit(d.released));
		add(sub, DC + "license", N("https://creativecommons.org/licenses/by/4.0/"));
		add(sub, V + "dataDump", N(abs(d.file)));
		add(sub, V + "triples", intLit(d.triples));
	}
	add(me, FOAF + "name", L(metadata.author.name));
	return serialize(qs, { void: V, dcterms: DC, foaf: FOAF, xsd: XSD },
		`# VoID description of the LOD-AM data · ${metadata.url} · CC BY 4.0`);
}
const dump = { path: DUMP_PATH, voidPath: VOID_PATH, triples: publishedQuads.length };

// Filterable tables for the lists of sites, features, finds and analyses (planning#63)
const listTables = {
	site: { ...paged(withFilters(sitesTable(byKind.site.map((r) => r.iri)), SITE_FILTERS)), caption: "Features and Finds: the numbers of released records of the site." },
	feature: { ...paged(withFilters(featuresTable(byKind.feature.map((r) => r.iri), true), FEATURE_FILTERS)), caption: "Sorted by site. Part of: the larger feature a feature belongs to, such as the kurgan of a grave." },
	find: { ...paged(withFilters(findsTable(byKind.find.map((r) => r.iri)), FIND_FILTERS)), caption: FINDS_CAPTION },
	analysis: { ...paged(withFilters(analysesTable(byKind.analysis.map((r) => r.iri)), ANALYSIS_FILTERS)), caption: ANALYSES_CAPTION },
};
// The released publications as a table (/data/publications/): citation, title, numbers of records, release, download
const publicationsTable = paged({ count: releasedPublications.length,
	head: ["Publication", "Title", "Year", "Finds", "Analyses", "Released", "Download"], filters: [2, 5], counts: [3, 4], nowrap: [5], noun: ["publication", "publications"],
	rows: datasets.filter((d) => d.publication).sort((a, b) => collator.compare(a.publication.citation, b.publication.citation)).map((d) => [
		{ text: d.publication.citation, href: d.publication.path }, { text: d.publication.fullTitle || "" }, { text: d.publication.year || "" }, { text: String(d.finds) },
		d.analyses ? { text: String(d.analyses), href: `${d.publication.path}analyses/` } : { text: "0" }, { text: d.released || "–" }, { text: "Turtle", href: d.file, title: `${d.key}.ttl, ${d.triples} triples` },
	]),
});
export default { ID, KINDS, recordSamples, listTables, publicationsTable, tableFiles: [...tableFiles.values()], findsCaption: FINDS_CAPTION, records, byKind, typology, publications, releasedPublications, downloads, publicationRedirects, datasets, siteCoords, dataReleases, maps, mapSources: siteMapData ? siteMapData.sources : [], turtleOf, jsonldOf, dump, dumpOf, voidOf };
