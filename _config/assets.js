// The CSS and JS files the pages load, as { address on the site: source file }. One list for two uses: the
// packages' files are copied from it (eleventy.config.js), and the version in every address (?v=...,
// _data/assetVersion.js) is calculated from all of them. scripts/check_build.mjs fails on a file that is missing here.
import { readdirSync } from "node:fs";

// From npm packages, self-hosted (no third-party requests)
export const packageAssets = {
  "/css/bootstrap.min.css": "node_modules/bootstrap/dist/css/bootstrap.min.css",
  "/js/bootstrap.bundle.min.js": "node_modules/bootstrap/dist/js/bootstrap.bundle.min.js",
  // SPARQL query editor (planning#22); loaded only on /query/
  "/js/yasgui/yasgui.min.js": "node_modules/@zazuko/yasgui/build/yasgui.min.js",
  "/css/yasgui.min.css": "node_modules/@zazuko/yasgui/build/yasgui.min.css",
  // Zoomable site map (planning#64): the library, clustering and the tiles come from this site
  "/js/leaflet/leaflet.js": "node_modules/leaflet/dist/leaflet.js",
  "/css/leaflet.css": "node_modules/leaflet/dist/leaflet.css",
  "/js/leaflet/leaflet.markercluster.js": "node_modules/leaflet.markercluster/dist/leaflet.markercluster-global.js",
};

// The site's own files: everything in css/ and public/js/
const own = (dir, address, ext) => readdirSync(dir).filter((f) => f.endsWith(ext)).sort().map((f) => [`${address}${f}`, `${dir}/${f}`]);

export const assets = {
  ...packageAssets,
  ...Object.fromEntries([...own("css", "/css/", ".css"), ...own("public/js", "/js/", ".js")]),
  // The search page's files are written by Pagefind after the build: its package version stands for them
  "/pagefind/pagefind-ui.js": "node_modules/pagefind/package.json",
  "/pagefind/pagefind-ui.css": "node_modules/pagefind/package.json",
};
