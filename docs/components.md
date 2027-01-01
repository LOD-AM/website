# Components of the data pages

The record pages (`/id/<kind>/<uuid>/`, `_includes/lodam/record.njk`) and publication pages
(`/id/pub/<uuid>/`, `content/data/publication.njk`; in data released before LOD-AM/planning#70, whose
publications had no uuid, `/data/publications/<citation key>/`) are built from a few
components. New kinds of pages use them too, so every record looks the same.
Record pages are no Eleventy pages: `_config/recordPages.js` writes them after Eleventy's build, one at a time, into
the layout Eleventy rendered once (`content/id/record-layout.njk`). So Eleventy's HTML plugins don't run on them:
in `record.njk` and what it includes, every heading needs its own `id`, and images need no processing. Eleventy still
builds a few records of every kind itself (`content/id/record-samples.njk`), and the build stops if the two differ.
The data comes from `_data/lodam.js`. Nothing on these pages is calculated from the
data: values appear exactly as reported.

Each page shows its parts in this order. Visitors look first for what a record is,
where and when it is from, and where it was published. The modelling comes last.

| Order | Component | Include | Content |
|---|---|---|---|
| 1 | Breadcrumb | (in the page) | `Data › <kind list>` |
| 2 | **Record header** | `_includes/lodam/header.njk` | kind (small caps), title (`<h1>`), summary line |
| 3 | **Key facts** | `_includes/lodam/facts.njk` | `<dl>` of what researchers look for, per kind |
| 4 | Sections | `_includes/lodam/table.njk` | tables of finds and features, value tables (composition, isotope ratios), short lists; each with a caption explaining how to read it |
| 5 | Blog posts about the record | (in the page) | posts whose `about` names the record |
| 6 | **Cite and download** | `_includes/lodam/cite.njk` | citation (text, BibTeX), Turtle and JSON-LD of the record |
| 7 | **Technical details** | `_includes/lodam/technical.njk` | IRI, names in all languages, classes, identifiers, sample, "Other statements" |
| 8 | Licence line | (in the page) | CC BY 4.0 and a link to the conventions |

## Record header
- **Kind logo**: `public/img/<kind>-logo.svg` (the keys of `KINDS` in `_data/lodam.js`; publication pages use
  `literature-logo.svg`, the analyses page of a publication `analysis-logo.svg`), left of the text, above it on
  phones. All share one frame (coloured areas, node-and-link paths) with a cream pictogram per kind. The image is
  decorative (`alt=""`): the kind is written next to it. A new kind needs its own logo; `npm run check` fails on
  the missing image. The kind lists (`/data/<kinds>/`, `/data/publications/`) show the same logo next to the `<h1>`.
- **Kind**: `record.kindLabel` ("Find", "Analysis", …) above the title.
- **Title**: the record's English label (`labelOf`). A feature is named with its site ("kurgan 1, Sovetskoye 2"), because
  many features share a label (`titleOf`, `record.title`; also in the page title and the citation). The label in the data
  and in its downloads is unchanged.
- **Summary line**: `record.summary`, a few short values joined by " · ", for example
  `copper and copper alloy · Royal Tomb · Arslantepe VIB1 · Hauptmann et al. 2002`. It leaves out what the title
  already says (type, site) and features that only stand for "unspecified context".
  It is built from values that are already on the page (the `short` text of a link: the
  citation for a publication, the AAT label without "(AAT)"), never from computed ones.
  Defined per kind in `makeView`. Kinds whose key facts are short anyway have no summary line.
  The summary also becomes the page's `<meta name="description">`.

## Key facts
`record.facts`: `[{ label, values: [{ text, href?, lang?, note? }] }]`, written with `fact()` in
`makeView` and rendered with `_includes/lodam/value.njk`. They are ordered by what a researcher
asks: what it is (type, material), where (feature, site), when (phase), by whom (lab),
where published (publication). "Name in the publication" (planning#108), right after the assigned type, is what the source
calls the object, exactly as printed (`:object_name_as_reported`); a find without a recorded name has no such line.
It is a name, not a number: find numbers come only from `E42_Identifier` (`numberOf()`). Labels are plain English ("Found in (feature)"), not property names.
Phases, cultures and regions show the map of their sites (see "Site maps"); features, finds and analyses show the map of their site beside the facts (`record.map.side`, planning#66):
`.entity-with-map` over the full page width, a grid with the facts in 7 and the map in 5 of 12 parts, one zoom level further out than on a site page
(`data-focus-zoom`). The site comes from the same relations as the facts (feature → site, find → context → site,
analysis → sampled find → site); on phones the order is facts, results (`section.results`:
composition and lead isotope ratios), map. The HTML has the same order; only the grid puts the map beside the facts on wide screens.

## Value tables
`sections[]` with `table: { head, rows, numeric }`. Numbers are right-aligned in monospace, and
"not detected" is in italics. The caption states how to read the values (units, "< x", "≤ x",
"not detected", what was not analysed). Phones scroll a wide table inside its own container
(`.table-responsive`).
A long value list can run on in consecutive side-by-side tables on wide screens (`table.split` = 2 or 3,
`.entity-table-split`; the composition from 6 and 12 elements on, planning#66): the same head, the rows cut in
order, read down then across. Layout only: values, order and table structure stay as they are.

A find's page shows the results of its analyses, exactly as on the analysis pages (`resultSections()`): one analysis as
the same element table, several as one table with a row per analysis (`resultsTables()`, "not detected" as "n.d."). If an analysis sampled
a part of the find (blade, inlay), the table names the sampled object of each row. `npm run check` compares the values on both kinds of pages with the data.

## Search results
`public/js/search.js`: the filter "Kind" is open from the start. Matching sections are listed below a result only for
blog posts; records are short, and their sections repeat their name. All text of a record stays searchable.

## Results of an analysis run
Only on run pages (`/id/run/<uuid>/`, planning#52): each result file of the run (`data/analyses/results/`) as a value
table, cells exactly as in the file (a ChEBI or MaRDI IRI is shown by its name). The section has `computed: true`, so
`section.njk` puts it in a `.computed-box` (dashed ochre frame) with the label "Computed by this analysis run, not
reported data" (`.computed-label`, ochre: AA in both modes). Solid ochre (`.data-box`) means data; the dash and the
label mean interpretation. Record pages never show these values; analyses list "Used in analysis runs".
The result table and "Records used" take the full page width (`.entity-wide`, below). "Records used" is
the analyses table with the list filters (what each analysis reports, its find and the find's context);
other records the run used stay a list.

## Tables of finds and features
`findsTable()` and `featuresTable()` in `_data/lodam.js`, rendered with `_includes/lodam/table.njk`
(cells with several values via `_includes/lodam/cell.njk`). They are used on site, feature, type and
publication pages instead of long lists. There is one row per record, sorted by site, feature and find
number, and the first cell is the row header. A column that only repeats the page's own record (the
site on a site page) is left out. Values come from the data; the phase is the phase of the find's
context. The finds tables on site, feature and type pages take the full page width and get the list
filters below (`findsSection()`); `table-filter.js` loads only on
pages with a filtered table. In the Analyses column an analysis shows its kind ("Chemical analysis"); the
full label is its tooltip, since the find is already the row.

Record pages put each section in `.entity--sections`: text sections keep 60rem, a section with `wide: true`
gets `.entity-wide` and the full container width (planning#68).

## List tables: filters and pages (`/data/sites/`, `/data/features/`, `/data/finds/`, `/data/analyses/`, `/data/publications/`)
The lists of records are tables (`lodam.listTables`: `sitesTable()`, `featuresTable()`, `findsTable()`,
`analysesTable()`; `lodam.publicationsTable`; planning#63), sorted by site. The same tables stand on record pages:
finds on site, feature, type and publication pages, analyses on laboratory and run pages, sites on region pages,
features and sites on phase and type pages. A table of features from several sites has a Site column (many
features share a name: 59 are called "kurgan 1").

`withFilters()` names the columns a visitor can filter by; `table.njk` marks them (`th[data-filter]`,
`table[data-filterable]`) and `public/js/table-filter.js` adds a search field, one field per marked column and pages of
100 rows. A column with up to 30 values gets a dropdown, one with more a text field with suggestions (one of the
column's values filters by exactly that, any other text by the values containing it). An empty cell is "not given"; a
column with a single value gets no field, and a table of up to 10 rows no form at all. Filters and page are kept in the
address (`?q=…&type=…&page=2`, keys from the column headings); nothing is stored. On phones the form folds behind
"Filters (n active)".

**Long tables** (`paged()`, more than 200 rows) have only their first 100 rows in the page. All rows are in
`/data/rows/<hash>.json` (`content/data/table-rows.11ty.js`), which the script fetches from the site itself. Without
JavaScript the first rows show, with a note. `npm run check` fails if a record is missing from its list or a link in
such a file leads nowhere.

Numbers of features, finds and analyses in these tables are counts of released records (like on the kind tiles), not
values from the data; `t.counts` right-aligns them, and the filter `count` writes them with a thousands separator.
The analyses table's "Results" says whether an analysis has a composition or lead isotope ratios, not the values;
type, material, site and phase are those of the sampled find. The finds table on a publication page uses the full page
width (`.entity--full` with `.entity-narrow` around the rest, planning#66).

## Timeline of a chronology (`timeline()`, planning#68)
On a chronology system's page ("Phases in this system") and on each of its phases' pages ("In the …"),
`_includes/lodam/timeline.njk` draws the phases as bars on a year axis: start and end exactly as reported
(P4 → P79/P80), sorted by start, the page's own phase highlighted (`aria-current`). Nothing is computed
beyond placing the reported years on the axis (owner, 2026-12-12); a phase without dates gets a row and
"no dates given" but no bar. The axis and bars are `aria-hidden`; the dates are text in each row. Ticks
fall every 50 to 1000 years (at most six intervals); phones hide every other tick label. Shown only when
at least two phases of the system have dates.

A phase's key facts also show its PeriodO matches ("Close match (PeriodO)", `skos:closeMatch` → the ARK, shown as
"PeriodO <id>") and its remark as "Note on the dating" (`crm:P3_has_note` on the phase: LOD-AM's note on how the dates
were derived, e.g. a calculated intermediate phase; planning#74), not as "Note (from the source)" like other records.

## Analyses of a publication
`<publication page>analyses/` (`content/data/publication-analyses.njk`, `resultsTables()` in
`_data/lodam.js`) has one table for chemical composition and one for lead isotope ratios. There is one
row per analysis (without an analysis number it is called by its kind, "Chemical analysis"), and the columns are the elements or ratios that occur. The values come from the same
function as the analysis pages (`resultsOf()`), and an empty cell means not analysed. In these dense
tables only, "not detected" is written "n.d." (explained in the caption, full term as a tooltip). The
analysis number stays visible while the table scrolls sideways.

## Cite and download
`record.cite` (`citeOf()` in `_data/lodam.js`): author, year, label, kind, the project, the release
version and DOI from `_data/metadata.js` → `release` (set by a pull request after each GitHub release, `.github/workflows/release-metadata.yml`; each release gets a
Zenodo DOI), the IRI and the publications the values come from (`publicationsOf()`). Shown as text and BibTeX.
A find analysed again later has analyses from another publication than the one that documents it (124 finds on
2026-12-25). Its page then names both: in the citation, as the key fact "Analyses published in", and per row in the
column "Published in" of its result tables. `npm run check` fails if a find's citation misses one.
Downloads: `/id/<kind>/<uuid>.ttl` and `.jsonld` (all written by one template,
`content/id/downloads.11ty.js`) hold the record and its helper nodes (IRIs that continue the record's IRI),
the same data as the page. They are also linked in the page head (`rel="alternate"`). `npm run check`
checks that they exist, parse and hold the right number of triples.

## Charts
Static SVG built at build time by `_config/charts.js`, with no JavaScript and no chart library.
Histograms of element contents (planning#23) appear on the analyses page of a publication; their data
comes from `histogramsOf()` in `_data/lodam.js`. There is one chart per element, all on the same
log10 axis (four bins per power of ten), with a count axis per chart. "Not detected", upper limits ("< x", "≤ x") and 0
are counted next to the chart, not plotted. Each bar has a native tooltip (`<title>`), each chart a
text alternative, and a table view sits in a `<details>`. There is one mark colour per mode
(`--lodam-chart-bar`), checked with the dataviz palette validator (lightness band for marks, 3:1 on the
chart surface). Text uses text colours, never the mark colour.
Surface and corrosion measurements (planning#128; `measuredOf()`: the type of the analysis's sample) are left out of
the charts; a `<details>` shows the charts with them (`histogramSetsOf()`, `_includes/lodam/histograms.njk`). Tables get a
column "Measured on" when one of their analyses is such a measurement, the analysis page a key fact and its summary line.

Lead isotope diagrams (owner, 2026-11-19) appear on the same page and come from `isotopePlotsOf()` and
`scatterSvg()`. There are two scatterplots with a shared Y axis. With ²⁰⁴Pb-based ratios, Y is
²⁰⁶Pb/²⁰⁴Pb against X = ²⁰⁸Pb/²⁰⁴Pb, then X = ²⁰⁷Pb/²⁰⁴Pb. Only without ²⁰⁴Pb-based ratios, Y is
²⁰⁴Pb/²⁰⁶Pb against X = ²⁰⁸Pb/²⁰⁶Pb, then X = ²⁰⁷Pb/²⁰⁶Pb (`ISOTOPE_PLOTS` in `_data/lodam.js`).
Ratios are plotted as reported and never converted. Each point links to its analysis, with a tooltip.

## Site maps
One relief map of the whole area of the research database, `public/img/maps/overview.webp`
(2560 px wide), made offline by `scripts/map/build_maps.py`. It is drawn in Web Mercator at zoom 5
(about 3.4 km per pixel at 45° N). The area is 15–123° E, 23–67° N (since 2026-12-28). It combines a Copernicus GLO-90 hillshade with an earthy tint,
HydroRIVERS rivers and Natural Earth natural lakes and sea. There are no borders, places, roads or
modern reservoirs. The owner chose this scale (2026-11-19): **every site page and `/data/sites/` show
the whole area**, with all released sites; on a site page that site is highlighted
(`_includes/lodam/map.njk`, `currentIri`). Markers are placed at build time in percent of the image by
`lodam.maps` in `_data/lodam.js`, so releasing sites needs no new image. They are HTML in fixed colours,
because the map is the same in both modes. All released sites come from two files shared by every page
(`content/data/map-sites.11ty.js`): `/img/maps/markers.json` for the zoomable map and `/img/maps/markers.svg`, the dots over
the static one. Only the site of the page is a marker in the HTML: every record page has a map, and with a thousand
sites the markers alone were 150 KB per page and the build ran out of memory. Full attributions are on `/data/#map-sources`.
The image's tiles reach beyond the extent (they follow the tile grid); the frame shows only the extent
(`lodam.maps.crop`), with the whole image on a larger canvas inside it, so the markers keep their
percentages. A label in the eastern fifth sits left of its dot (`site-map__marker--flip`). The home page
shows the same map in its hero (`mapShortCaption`, `mapEager`: a one-line caption that links to the sources).

Regions show their sites, phases and cultures the sites dated to them, beside their facts (`sitesMap()`, `record.map.sites`): sites that
witnessed the phase themselves or through one of their features, for a culture those of all its phases. Only these
sites are on the map (`data-only`), which opens zoomed to them. The page lists the same sites below it with the numbers
of their features, finds and analyses dated to the phase or culture (`datedTo()`, `datedSitesTable()`), finds and analyses by
their context; not the totals of the site. "Released records" among the key facts gives the numbers for the whole phase. Region pages have the same line and numbers, there for
all records of their sites.

**Zoomable map** (owner, 2026-12-12, planning#64: there will be hundreds of sites). With JavaScript,
`public/js/site-map.js` replaces the image with a Leaflet map (self-hosted from the npm packages `leaflet`
and `leaflet.markercluster`, its `-global.js` build for plain script tags, copied by `eleventy.config.js`; no other host is contacted). The tiles are
`public/img/maps/tiles/{z}/{x}/{y}.webp`, zoom 5–8 (8 ≈ 0.45 km per pixel), 17 MB in all, only those in
view are loaded. `map.njk` passes the tiles, zoom range and extent as `data-` attributes; the static image stays as the fallback and is what the zoomable map shows
further out than zoom 5 (the whole area; tiles scaled down leave light lines). The map opens on the whole area (site
pages: zoomed to the site, owner 2026-12-12, with a "Whole area" button), the mouse wheel zooms only after
a click into the map (the page scrolls otherwise). Nearby sites are clustered (a dark disc with the
number; a click zooms in); labels are shown permanently up to 12 sites, otherwise on hover and keyboard
focus. Each pin is a link, reachable with Tab. Controls and labels have fixed colours like the markers.
Two fixes in `theme.css`: tiles get a transparent outline (otherwise sub-pixel seams show as a faint grid
at fractional zoom), and the disabled zoom button a readable colour (AA audit).

## Post pages: "On this page" and preview cards (planning#66)
`postContents` (`_config/filters.js`) collects a post's top-level section headings and the level below,
and gives them the ids the IdAttributePlugin would (so anchors don't change). Posts with four or more
entries get `.post-toc` beside the text on screens of 1200 px and wider (sticky; `public/js/post-toc.js`
marks the section being read); narrower screens keep one column. `_config/postCards.js` writes a
1200 × 630 card per published post at build time (`/img/og/<fileSlug>.png`: title, series part, date,
palette and logo; sharp renders an SVG with DejaVu Sans), used for `og:image`, `twitter:image` and the
JSON-LD `image`; `npm run check` fails if one is missing.

## Topics, About and 404 (planning#68)
`/topics/` shows one card per top-level topic (`.topic-group`, in CSS columns so short cards don't leave
gaps) with its narrower topics as chips (`.tag`, the same colours as on posts) and their post counts.
`/about/` uses the blog's `.reading-column`; the goals are `.about-goals` (a light list with malachite
markers) and the disclaimer a small note below (`.about-disclaimer`); the text is the owner's. The 404 page
has a search form (to `/search/`, like the navbar's), "Go Home", "Browse the data" and links to the lists.

## Kind tiles (home page, `/data/`)
A link to a kind list as a tile: kind logo, number of records, plural name (`.kind-tile`, `.kind-grid`).
The home page shows sites, finds, analyses and released publications, and links the list of publications rather than each one (there are over a hundred). `/data/` shows the main records
(sites, features, finds, analyses, analysis runs, publications) in one row and the other kinds as
compact tiles (`.kind-tile--compact`). The numbers are counts of the pages, not values from the data.

## Technical details
`record.tech`, written with `techFact()`, plus sections marked `tech: true`. This holds what
linked-data users need but researchers don't look for first: the IRI (breaks after each `/` on
phones), names in every language, CIDOC CRM / AFO / FaBiO classes, identifiers and the sample.
"Other statements" lists every triple no other component shows, so nothing is hidden.

## Styles
`css/theme.css`, "Record header" and "Technical details": `.entity-kind`, `.entity-summary`,
`.entity-technical`, `.entity-iri`, plus `.entity-facts`, `.entity-list` and `.entity-table`.
Text colours meet WCAG AA on the page background in dark and light mode (see the palette comments;
`npm run qa` audits both). Use the theme tokens (`--lodam-chalk-white` = strong text,
`--lodam-charcoal` = surface, `--lodam-stripe`, `rgba(var(--lodam-line-rgb), a)` for lines) rather
than fixed colours, so a component works in both modes. Numbers in tables use `.entity-num`
(tabular figures), and in wide tables only the first column's links use the accent colour.

## Publication addresses (planning#70)
A publication's IRI is `https://w3id.org/lod-am/id/pub/<uuid>` (the uuid stored in the research database),
so its page is at `/id/pub/<uuid>/`, where w3id forwards the IRI, with `/id/pub/<uuid>.ttl` and `.jsonld`
beside it (`downloads` in `_data/lodam.js`; content negotiation in `docs/nginx/lod-am.conf` covers `pub`
like any other kind). Its old address `/data/publications/<citation key>/` (and `…/analyses/`) forwards there
(`publicationRedirects`, `content/data/publication-redirects.njk`): published posts link the old addresses.
Authors and editors are one string each (`dc:creator`, `dc:contributor`, "Family, Given; …", in the
publication's order, perhaps ending with "et al."), shown as given; the citation ("Hauptmann et al. 2002")
takes the family names from it, for a volume without authors from the editors. The journal is its name (`prism:publicationName`). There are no person or
journal pages.

## English titles of publications
Titles in Cyrillic or Georgian script are shown as published, with an English title in square brackets behind them in lists,
links and the analyses page, and as the fact "English title" on the publication's page, which says where it comes from.
`englishTitle()` in `_data/lodam.js` takes it from the data: `dcterms:alternative` is the publisher's own title,
`rdfs:label` a translation made for LOD-AM (knowledge-graph `CONVENTIONS.md`, "Literature"; source: Zotero). Only
publications without one in the data use `_data/englishTitles.json`, by the publication's uuid, with its citation key and
`from`: `publisher` or `translation`. These are mostly translations the owner has not checked yet, which the pipeline
leaves out. A correction belongs in Zotero; the data then replaces the entry here.

`npm run check` warns, without failing (a data release is never held up), about a publication in these scripts without an
English title, and names the entries of the file that the data has replaced: delete those. When the file is empty,
remove it with its fallback.

## Typology tree
`/data/types/` (`content/data/kinds.njk`, `typology` in `_data/lodam.js`) shows the released concepts of `:typology`
as nested lists along `skos:broader` (classes, groups, types; English labels), each with the number of released finds of
the type, and for a class or group of all finds below it. Types of sites and features (no scheme) are listed apart with
their numbers of sites and features. Only concepts in the released data (owner, 2026-12-13).
