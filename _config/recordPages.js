// The record pages /id/<kind>/<uuid>/, one at a time (called after Eleventy's build, eleventy.config.js).
//
// As Eleventy pages, each record got its own run through the layout and the HTML plugins, and Eleventy keeps the
// text of every page until the build ends: with thousands of records that was most of the build's time and memory.
// So Eleventy renders the layout once, with placeholders (content/id/record-layout.njk); here every record's content
// (_includes/lodam/record.njk, in Eleventy's own Nunjucks environment) goes into a copy of it, is written and forgotten.
//
// What the HTML plugins do to other pages doesn't happen here: the content sets its own heading ids and has only
// images that need no processing. To notice if the two ways ever differ, Eleventy also builds some records of
// every kind (lodam.recordSamples, content/id/record-samples.njk), and the build stops if they are not the same.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const LAYOUT = "/id/record-layout/";
let env, kept;

export default function (eleventyConfig) {
	eleventyConfig.amendLibrary("njk", (njk) => { env = njk; });
	// The data as the templates see them, handed over by record-layout.njk
	eleventyConfig.addFilter("keepForRecordPages", (lodam, blog, assetVersion) => {
		kept = { lodam, collections: { blog }, assetVersion };
		return "";
	});
}

const render = (template, context) => new Promise((resolve, reject) =>
	template.render(context, (error, html) => (error ? reject(error) : resolve(html))));

// The plugins write some HTML their own way (`hidden=""` for `hidden`, `'` for `&#39;`, `<path></path>` for `<path/>`); that is no difference
const normal = (html) => html.replace(/<(\w+)([^<>]*?)\s*\/>/g, "<$1$2></$1>").replace(/=""/g, "").replace(/&#39;/g, "'").replace(/&#96;/g, "`").replace(/&#92;/g, "\\").replace(/\s+/g, " ");
function compare(path, own, eleventys) {
	const a = normal(own), b = normal(eleventys);
	if (a === b) return;
	let i = 0;
	while (a[i] === b[i]) i++;
	const at = (s) => s.slice(Math.max(0, i - 80), i + 80);
	throw new Error(`Record page ${path} differs from the one Eleventy builds (_config/recordPages.js):\n  here:     …${at(a)}…\n  Eleventy: …${at(b)}…`);
}

export async function writeRecordPages(output) {
	const { lodam } = kept, layoutFile = join(output, LAYOUT, "index.html");
	const parts = readFileSync(layoutFile, "utf8").split(/(@@[A-Z]+@@|\/id\/record-layout\/)/);
	const template = env.getTemplate("lodam/record.njk", true);
	const escape = (text) => String(env.getFilter("escape")(text));
	const samples = new Set(lodam.recordSamples);
	for (const record of lodam.records) {
		const content = await render(template, { ...kept, record });
		const values = {
			"@@TITLE@@": escape(`${record.title} · ${record.kindLabel} · LOD-AM`), "@@DESCRIPTION@@": escape(record.description),
			"@@TTL@@": record.files.ttl, "@@JSONLD@@": record.files.jsonld, [LAYOUT]: record.path,
			"@@CONTENT@@": content.replace(/ eleventy:ignore/g, "").trimEnd(),
		};
		const html = parts.map((part) => values[part] ?? part).join(""), file = join(output, record.path, "index.html");
		if (samples.has(record)) compare(record.path, html, readFileSync(file, "utf8"));
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, html);
	}
	rmSync(dirname(layoutFile), { recursive: true });
	console.log(`[records] ${lodam.records.length} record pages written, ${samples.size} of them compared with Eleventy's`);
}
