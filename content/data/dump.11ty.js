// All released data in one file (website#19): /data/lod-am.ttl, built from data/published/*.ttl
// by _data/lodam.js (dumpOf). Stored only compressed, as lod-am.ttl.gz: GitHub refuses files over 100 MB, and
// the text grows with every release. nginx serves it at the address without .gz (docs/nginx/lod-am.conf); the dev server
// can't, so it gets the plain file.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";

export const data = { permalink: false, eleventyExcludeFromCollections: true, layout: false };
export function render({ lodam, eleventy }) {
	const file = join(eleventy.directories.output, lodam.dump.path);
	const [path, other, content] = eleventy.env.runMode === "serve" ? [file, `${file}.gz`, lodam.dumpOf()] : [`${file}.gz`, file, gzipSync(lodam.dumpOf(), { level: 9 })];
	mkdirSync(dirname(file), { recursive: true });
	rmSync(other, { force: true });   // from an earlier build
	writeFileSync(path, content);
	return "";
}
