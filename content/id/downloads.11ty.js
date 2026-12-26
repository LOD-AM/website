// Downloads of every record (planning#13): /id/<kind>/<uuid>.ttl and .jsonld, the record and its helper
// nodes, and each publication with a pub/<uuid> IRI (planning#70), built from the same data as the
// record page (_data/lodam.js).
// One template writes them all itself. As a page of its own each, they were two thirds of the files Eleventy
// renders, and it keeps the text of every page in memory until the build ends.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const data = { permalink: false, eleventyExcludeFromCollections: true, layout: false };
export function render({ lodam, eleventy }) {
	const made = new Set();
	const write = (path, text) => {
		const file = join(eleventy.directories.output, path), dir = dirname(file);
		if (!made.has(dir)) { mkdirSync(dir, { recursive: true }); made.add(dir); }
		writeFileSync(file, text);
	};
	for (const { iri, files } of lodam.downloads) {
		write(files.ttl, lodam.turtleOf(iri));
		write(files.jsonld, lodam.jsonldOf(iri));
	}
	console.log(`[downloads] Turtle and JSON-LD of ${lodam.downloads.length} records and publications written`);
	return "";
}
