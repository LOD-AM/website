import { IdAttributePlugin, InputPathToUrlTransformPlugin, HtmlBasePlugin } from "@11ty/eleventy";
import pluginRss from "@11ty/eleventy-plugin-rss";
import pluginSyntaxHighlight from "@11ty/eleventy-plugin-syntaxhighlight";
import { writePostCards } from "./_config/postCards.js";
import pluginNavigation from "@11ty/eleventy-navigation";
import { eleventyImageTransformPlugin } from "@11ty/eleventy-img";

import pluginFilters from "./_config/filters.js";
import pluginShortcodes from "./_config/shortcodes.js";
import pluginCharts from "./_config/charts.js";
import pluginUpdates from "./_config/updates.js";
import pluginRecordPages, { writeRecordPages } from "./_config/recordPages.js";
import metadata from "./_data/metadata.js";
import * as pagefind from "pagefind";
import path from "node:path";

/** @param {import("@11ty/eleventy").UserConfig} eleventyConfig */
export default async function(eleventyConfig) {
  eleventyConfig.addPreprocessor("drafts", "*", (data, content) => {
    if (data.draft) {
      data.title = `${data.title} (draft)`;
    }
    if(data.draft && process.env.ELEVENTY_RUN_MODE === "build") {
      return false;
    }
  });

  eleventyConfig
    .addPassthroughCopy({
      "./public/": "/"
    })
    .addPassthroughCopy("./content/feed/pretty-atom-feed.xsl");

  // Released LOD-AM data (website#18): downloads at /data/<citation key>.ttl
  eleventyConfig.addPassthroughCopy({ "data/published": "data" });

  eleventyConfig.addPassthroughCopy("./css/**/*.css");
  eleventyConfig.addPassthroughCopy({
    "node_modules/bootstrap/dist/css/bootstrap.min.css": "/css/bootstrap.min.css",
    "node_modules/bootstrap/dist/js/bootstrap.bundle.min.js": "/js/bootstrap.bundle.min.js",
    // SPARQL query editor (planning#22), self-hosted like Bootstrap; loaded only on /query/
    "node_modules/@zazuko/yasgui/build/yasgui.min.js": "/js/yasgui/yasgui.min.js",
    "node_modules/@zazuko/yasgui/build/yasgui.min.css": "/css/yasgui.min.css",
    // Zoomable site map (planning#64), self-hosted: the library, clustering and the tiles come from this site
    "node_modules/leaflet/dist/leaflet.js": "/js/leaflet/leaflet.js",
    "node_modules/leaflet/dist/leaflet.css": "/css/leaflet.css",
    "node_modules/leaflet.markercluster/dist/leaflet.markercluster.js": "/js/leaflet/leaflet.markercluster.js",
    "node_modules/leaflet.markercluster/dist/MarkerCluster.css": "/css/leaflet-markercluster.css"
  });

  eleventyConfig.addWatchTarget("css/**/*.css");
  eleventyConfig.addWatchTarget("content/**/*.{svg,webp,png,jpg,jpeg,gif}");

  eleventyConfig.addBundle("css", {
    toFileDirectory: "dist",
    bundleHtmlContentFromSelector: "style",
  });

  eleventyConfig.addBundle("js", {
    toFileDirectory: "dist",
    bundleHtmlContentFromSelector: "script",
  });

  eleventyConfig.addPlugin(pluginSyntaxHighlight, {
    preAttributes: { tabindex: 0 }
  });
  // The plugin passes ```text blocks through unescaped, so `<kind>` in one became an HTML tag
  // (planning#65). Prism's own plain-text grammar escapes them; the code stays unhighlighted.
  eleventyConfig.amendLibrary("md", (md) => {
    const highlight = md.options.highlight;
    if (!highlight) return;
    md.set({ highlight: (str, lang, attrs) => highlight(str, lang && lang.replace(/^text(?=\/|$)/, "plaintext"), attrs) });
  });
  eleventyConfig.addPlugin(pluginNavigation);
  // The navbar runs the navigation filter on every page. Given only the few pages with
  // eleventyNavigation front matter (the plugin ignores all others), it no longer grows with the
  // number of record pages.
  eleventyConfig.addCollection("navPages", (api) => api.getAllSorted().filter((item) => item.data.eleventyNavigation));
  eleventyConfig.addPlugin(HtmlBasePlugin);
  eleventyConfig.addPlugin(InputPathToUrlTransformPlugin);

  // Atom feed: content/feed/feed.njk (own template since website#17, so that entries carry
  // their `updated:` date); the plugin adds the date filters it uses.
  eleventyConfig.addPlugin(pluginRss);

  eleventyConfig.addPlugin(eleventyImageTransformPlugin, {
    formats: ["avif", "webp", "auto"],
    // Keep SVGs as they are instead of rendering 1024 px AVIF/WebP copies
    svgShortCircuit: true,
    failOnError: false,
    htmlOptions: {
      imgAttributes: {
        loading: "lazy",
        decoding: "async",
      }
    },
    sharpOptions: {
      animated: true,
    },
  });

  // Site search (planning#17): Pagefind indexes the built pages after every build into
  // <output>/pagefind/. Only blog posts and record pages are indexed (data-pagefind-body);
  // the search runs in the visitor's browser against these files, with no other host.
  eleventyConfig.on("eleventy.after", async ({ directories }) => {
    await writeRecordPages(directories.output);   // before the search index, which reads them
    await writePostCards(directories.output);   // preview images of the posts (planning#66)
    const { index, errors } = await pagefind.createIndex({ forceLanguage: metadata.language });
    if (!index) throw new Error(`Pagefind: ${errors.join("; ")}`);
    const added = await index.addDirectory({ path: directories.output });
    if (added.errors.length) throw new Error(`Pagefind: ${added.errors.join("; ")}`);
    const written = await index.writeFiles({ outputPath: path.join(directories.output, "pagefind") });
    if (written.errors.length) throw new Error(`Pagefind: ${written.errors.join("; ")}`);
    await pagefind.close();
    console.log(`[pagefind] index written (${added.page_count} pages read; posts and records indexed)`);
  });

  eleventyConfig.addPlugin(pluginFilters);
  eleventyConfig.addPlugin(pluginShortcodes);
  eleventyConfig.addPlugin(pluginCharts);
  eleventyConfig.addPlugin(pluginUpdates);
  eleventyConfig.addPlugin(pluginRecordPages);
  eleventyConfig.addPlugin(IdAttributePlugin);

};

export const config = {
  templateFormats: [
    "md",
    "njk",
    "html",
    "liquid",
    "11ty.js",
  ],
  markdownTemplateEngine: "njk",
  htmlTemplateEngine: "njk",
  dir: {
    input: "content",
    includes: "../_includes",
    data: "../_data",
    output: "_site"
  },
};