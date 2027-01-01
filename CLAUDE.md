# CLAUDE.md: LOD-AM website

Eleventy 3 + Bootstrap 5 site and blog for lod-am.net, self-hosted on the
owner's own server. The blog is the owner's first-person research diary about
building LOD-AM.

## Commands (Node 22, see `.nvmrc`)
```bash
npm ci
npm start        # dev server on http://localhost:8080 (drafts shown)
npm run build    # production build to _site/ (drafts excluded)
npm run check    # checks on _site/: required files, posts vs drafts, internal links
npm run check:queries   # example SPARQL queries (queries/*.rq) against the released data, no server
```
Both must pass before a PR (CI `build.yml` runs them). Eleventy doesn't clean
`_site/`, so stale files can make `check` fail locally: build into a fresh folder
instead (`npx @11ty/eleventy --output=/tmp/site-x && node scripts/check_build.mjs /tmp/site-x`).
`npm run build` lets Node use up to 12 GB of heap (GitHub's runner has 16 GB). With 153 publications (18,000 record
pages, 2026-12-26) the build needs 2–4 GB; before the record pages were written one at a time it was 7 GB.

**Browser checks** (Playwright; preinstalled in Claude cloud sessions):
```bash
npm run qa                                  # = node scripts/qa.mjs all _site
node scripts/qa.mjs audit|overflow|thirdparty|map [siteDir]
node scripts/qa.mjs screenshots <outDir> [siteDir]   # before/after: build both
python3 scripts/qa-pixdiff.py <beforeDir> <afterDir> [diffDir]
```
`audit` = WCAG AA contrast + headings on the key page types; `overflow` = 375 px
phone; `thirdparty` = no requests to other hosts on load + Giscus only after the
click; `map` = the zoomable site map loads with all sites. Run `npm run qa` for any template/CSS change, and attach the screenshot
comparison to visual changes (images go to the owner in chat; PRs can't hold them).

**Deployment** ([docs/deployment.md](docs/deployment.md)): every push to `main`
is built in CI and, only if build and check pass, pushed to the `deploy` branch.
The owner's web server (Nginx Proxy Manager → nginx serving static files on port 8080,
config in `docs/deployment.md`) pulls `deploy` via webhook and serves it (website#11, done 2026-11-21),
so verify live changes on the `deploy` branch (`git show origin/deploy:<path>`). Never edit
`deploy` by hand; changes reach the site only through `main`. Server-side
changes (webhook, web server config) are the owner's.
The build fetches external URLs (link previews, DOI titles via Crossref,
remote images). Network errors there are warnings, not build failures.

## Layout
- `content/`: input dir. `content/blog/*.md` posts; `about.md`, `impressum.md`, `privacy.md`
- `_includes/layouts/`: `base.njk`, `home.njk`, `post.njk` (post page incl. Giscus comments)
- `_data/metadata.js`: site title/url/author; `_data/tagColors.js`: tag colours; `_data/series.js`: blog series
- **LOD-AM data** (website#18): `data/published/*.ttl` (publications the owner released, exported
  by LOD-AM/pipeline; updated by "Data release" pull requests from the triplestore, `data-release.yml`, website#21),
  `data/vocab/` (copied from knowledge-graph); see `data/README.md`. `_data/lodam.js`
  reads them (n3) and builds one view per record; pages: `_includes/lodam/record.njk` (`/id/<kind>/<uuid>/`, written by `_config/recordPages.js` after Eleventy's build, one at a time; `docs/components.md`),
  `content/data/` (overview, lists, publications). Nothing on these pages may be computed from the data
  (values as reported). **The one exception** (rule wording proposed by Claude, the owner adjusts it; planning#52):
  results of a documented analysis run appear only on that run's page (`/id/run/<uuid>/`), exactly as in its result
  file, in a box marked "Computed by this analysis run, not reported data", next to the run's code, data release and
  archive; a record's page only links to the runs that used it. Runs come from `data/analyses/` (the triplestore's
  hand-over); `npm run check` fails if a record has no page. Page structure (header with
  summary line, key facts, technical details) and its includes in `_includes/lodam/`: `docs/components.md`.
  Site maps: one relief map of the whole database area (`public/img/maps/overview.webp` and zoomable tiles
  `public/img/maps/tiles/`, zoom 5–8, from `scripts/map/build_maps.py`, offline; see `data/README.md`) on every site
  page, markers placed at build time in two files shared by all pages (`/img/maps/markers.json`, `.svg`; never all sites in a page's HTML); with JavaScript a self-hosted Leaflet map (`public/js/site-map.js`, planning#64); histograms on the publication analyses page from `_config/charts.js` (static SVG).
  Chronology and phase pages draw the phases' reported start and end years on an axis (`timeline()`, owner's OK
  2026-12-12, planning#68).
- **Query editor and search** (planning#22, #17): `/query/` is YASGUI (`@zazuko/yasgui`, self-hosted,
  `public/js/query.js`) fixed to the public read-only endpoint (`_data/metadata.js` `sparqlEndpoint`,
  triplestore); it sends nothing before "Run", stores nothing, and has the LOV autocompleters and
  `populateFromUrl` off (both would contact other hosts). `/query/examples/` shows `queries/*.rq`.
  `/search/` is Pagefind: the `eleventy.after` hook in `eleventy.config.js` indexes posts and record pages
  (`data-pagefind-body`; filters `kind`, `topic`) into `_site/pagefind/`. `qa.mjs` answers the editor's
  query with `scripts/qa-query-result.json`, so the checks stay offline.
- **Data model, dump, VoID** (website#20, #19): `/data/model/` (diagram + vocabularies from `_data/dataModel.js`),
  `/data/lod-am.ttl` (all of `data/published` in one file, stored only as `.gz`; nginx serves it without) and `/data/void.ttl` (VoID: dump, endpoint, a subset per
  publication), both built by `dumpOf`/`voidOf` in `_data/lodam.js`. `npm run check` compares them with `data/published`
  and fails if the diagram names a property the released data and the published runs (`data/analyses/runs/`) don't use.
- `_config/filters.js`: date/tag filters; `_config/shortcodes.js`: shortcodes + cached fetches;
  `eleventy.config.js`: plugins and build settings
- `_config/assets.js`: every CSS/JS file the pages load (new npm files go here); the `?v=` in their addresses is a hash of all of them
- `css/theme.css`: the only stylesheet besides Bootstrap (and the vendor sheets of YASGUI and Pagefind,
  only on their pages, via `pageStylesheet` in front matter). Dark mode by default, light mode
  (owner, 2026-11-19) via `prefers-color-scheme` or the navbar toggle (`public/js/theme.js`, choice only
  in localStorage; the inline head script sets `data-bs-theme` before the first paint and needs
  `eleventy:ignore`, otherwise the JS bundle takes it). LOD-AM palette as theme tokens (one set per mode); style components via Bootstrap's component variables, not
  `!important`. Terracotta is the accent for the navbar, links and the main action only;
  long texts sit in `.reading-column` (~70 characters per line). `public/`: static files copied as-is

## Blog posts
Front matter:
```yaml
---
title: The Infrastructure - A Homelab for LOD-AM
description: One sentence for lists and social previews.
date: 2026-06-28
topics: ["self_hosting", "triplestore"]   # names from data/vocab/topics.ttl (without "topic_")
type: case-study                      # optional post type (_config/filters.js POST_TYPES)
about: ["https://w3id.org/lod-am/id/site/<uuid>"]   # optional: LOD-AM records the post is about
draft: true                           # optional; drafts are left out of builds
updated: 2026-11-20                   # optional: date of the latest update note (website#17)
---
```
**Update notes** (website#17): a correction to a published post goes in as a dated note where it
belongs, `{% update "2026-11-20" %}Markdown text{% endupdate %}`, plus `updated:` in the front matter
(shown as "Updated on …", used for JSON-LD `dateModified`, the feed and the sitemap; `_config/updates.js`).
The build stops if a note is newer than `updated`, a date is not `YYYY-MM-DD`, or lies before the post.
The note texts are the owner's. The Atom feed is `content/feed/feed.njk` (own template, so entries carry `updated`).
**Topics, not tags** (owner, 2026-11-17): posts are filed under the controlled vocabulary
`data/vocab/topics.ttl` (SKOS, matched to Wikidata; source: knowledge-graph). An unknown topic,
post type or `about` IRI stops the build. A new topic goes into knowledge-graph first (with its
Wikidata id), then copy the file here. Pages: `/topics/`, `/topics/<name>/`; the topic IRIs
`/id/topic_<name>` and the old `/tags/...` pages redirect (`_data/tagRedirects.js`).
Series: `_data/series.js` lists the posts of a series by file name (no front matter needed);
posts get "Part n of m"; Home and Blog show a "Start here" card for every series (`_includes/series-card.njk`,
in the order of `series.js`). Add new posts (and new series) there.
Every post page carries schema.org `BlogPosting` JSON-LD (built in `_config/filters.js`,
author profiles in `_data/metadata.js` → `sameAs`); `npm run check` verifies it. Each post gets a preview
card made at build time (`_config/postCards.js`, `/img/og/<fileSlug>.png`) and, from four sections on, an
"On this page" list beside the text on wide screens (`docs/components.md`, planning#66).
Shortcodes: `{% academicLink "https://doi.org/..." %}` (DOI card, title from Crossref),
`{% linkPreview url %}`, `{% linkPreviewCard url, "title" %}`, `{% icon "house" %}`
(Bootstrap Icons inlined from the npm package; add a label as 2nd argument if the
icon carries meaning). External fetches (link previews, Crossref) are cached in
`.cache/` for 4 weeks via `@11ty/eleventy-fetch`.

## Rules
- **The owner writes the posts.** Their voice, their opinions. If asked to draft,
  set `draft: true` and say what needs their review. Don't publish on their behalf.
- **Published posts are a diary, not documentation.** Don't rewrite them to match
  the current model (e.g. "The ontologies" mentions FRBRoo, which was later
  replaced by FaBiO). If something is wrong now, propose a dated *Update:* note or a new post.
- **Don't change the `title` of a published post**: Giscus maps comment threads by title.
- `impressum.md` and `privacy.md` are German legal documents. Change them only on explicit request.
- Technical claims about the data model must match knowledge-graph `CONVENTIONS.md`.
- Keep the earthy theme in both modes (`css/theme.css`, `_data/tagColors.js`); navbar, footer and
  code blocks stay dark. Every colour change needs AA in **both** modes (`npm run qa` audits both).
  Check layout changes in a browser at phone and desktop width.
- **Accessibility:** text must reach WCAG AA contrast (4.5:1, large text 3:1), one
  `<h1>` per page, no skipped heading levels. Tags are outlined chips with a
  coloured dot: new tag colours need 3:1 on page and card background (`_data/tagColors.js`; the
  light-mode dot is derived automatically).
- **No third-party requests on page load** (privacy): no CDNs, no remote fonts or
  icons, no embeds that load by themselves. Giscus loads only after the visitor
  clicks "Load comments". Anything new that contacts another server needs the
  owner's OK and a line in `privacy.md` (which only the owner edits).
- Never write `{%` or `{{` in files under `css/`, not even in comments: CSS that
  gets included through Nunjucks (e.g. `prism-diff.css` in `post.njk`) breaks the build.

## Where to resume (state 2026-11-26)
- **Data releases are automatic** (website#21, 2026-11-22): each release that goes live in the triplestore
  arrives as a "Data release" PR from the branch `data-release` (`data-release.yml`, `scripts/data_release.mjs`;
  `data/README.md`). The owner merges; the PR's own checks wait for approval (bot author), the build the
  workflow starts counts. Never push to `data-release` by hand: the triplestore force-pushes it.
- Phases 1–3 of the improvement plan are done (#22–#24); privacy policy and
  Impressum updated (#27).
- The data model is finished (knowledge-graph#23); issues updated, label `waiting-for-kg` dropped.
- Open work and its state: LOD-AM/planning (issues are being transferred there from this repo).
- Live since 2026-11-17: series navigation, JSON-LD, entity pages for hauptmann2002chemical
  (Arslantepe) and the Data menu. Further publications only with the owner's OK (`data/README.md`).
- Live checks: `curl`/Playwright against https://lod-am.net (allowed in the LOD-AM environment).
  The local overflow check can't see remote images the sandbox can't download: check posts live.
- nginx config: `docs/nginx/lod-am.conf` (owner copies it to the server; `docs/deployment.md`). It adds content
  negotiation for record IRIs (303 to `.ttl` / `.jsonld` / the page), relative redirects (live, nginx redirects to
  `http://lod-am.net:8080/…`) and the JSON-LD type (website#19). Check live with `scripts/check_conneg.sh` (only reads).
- **Website releases** (2026-12-24): when the owner publishes a GitHub release, `release-metadata.yml` waits for its Zenodo
  archive and opens the pull request "Cite release <tag>" (version, DOI, date in `_data/metadata.js`, `CITATION.cff`).
  Before a release, set version and date in `CITATION.cff`: Zenodo archives it as it is.
- `npm audit` (2026-11-26): 5 high, all in YASGUI's chain (`query-string`, `decode-uri-component`; no fix
  upstream; the editor parses no URL, `populateFromUrl` is off). The other 9 were fixed (`npm audit fix`,
  `@11ty/eleventy-img` 6 → 7 with a byte-identical build). Dependabot covers npm and GitHub Actions.
- **Query editor and site search** (planning#22, #17; live since 2026-11-23, website#57): `/query/` sends queries to the
  public endpoint `triple.lod-am.net` on "Run" only; `privacy.md` section 4 covers it (text approved by the owner on
  website#57). Its storage period relies on the capped Fuseki log (LOD-AM/triplestore#22).
- Anything else that contacts another server: update `privacy.md` with the owner (it covers lod-am.net only).
- **Visitor statistics** (2026-12-24, `docs/statistics.md`): Umami, served from `/stats/` on lod-am.net itself; on since
  2026-12-25 (`statistics.websiteId` in `_data/metadata.js`); `privacy.md` describes it (`npm run check` compares them).
- **Base IRI on w3id.org** (planning#53, 2026-11-30): records are `https://w3id.org/lod-am/id/<kind>/<uuid>`; w3id
  forwards to `lod-am.net/id/…`, where pages and nginx content negotiation stay. Code and data must switch in the
  same merge (the old data with the new code, or the reverse, stops the build at the posts' `about:` IRIs).
  Published posts keep their text (diary); only their `about:` front matter moved.
- **Stable IRIs** (planning#70, 2026-12-12): publications are `pub/<uuid>`; their page moved to `/id/pub/<uuid>/`
  (with `.ttl`/`.jsonld`), the old `/data/publications/<key>/` addresses forward there. Authors and editors are one
  string, the journal a name; no person or journal pages. The code reads the older data too (citation-key paths,
  persons), so it can merge before the first release with `pub/<uuid>` IRIs (`docs/components.md`).
- **Name in the publication** (planning#108, 2026-12-22): find pages show the object name as reported once a release carries it
  (`docs/components.md`, "Key facts"). The one released publication (hauptmann2002chemical) has none recorded yet.

## LOD-AM project (shared block: keep identical in every repo)
Source of truth: knowledge-graph `CLAUDE.md`. Edit it there first, then copy it unchanged; CI (`scripts/check_shared_block.sh`) fails on drift.
LOD-AM = Linked Open Data for Ancient Metallurgy, a one-person research project (https://lod-am.net).
Scope (owner, 2026-12-16): analyses of metal objects dated before the Iron Age; the transition from Bronze to Iron is in, the Iron Age and later are out (details: ingest `docs/decisions.md`).
- `LOD-AM/knowledge-graph`: data model, vocabularies, converters, data. **Authority for all modelling rules** (`CONVENTIONS.md`).
- `LOD-AM/triplestore`: Apache Jena Fuseki (Docker) that serves the knowledge graph.
- `LOD-AM/ingest` (**private**): the owner's research database (dump), its checks and correction rounds; the database as a whole stays private until the owner says otherwise.
- `LOD-AM/pipeline`: the data pipeline, code only (database snapshot → R2RML/Ontop → enrichment → checks → released publications); runs on the data LXC, never with data on GitHub.
- `LOD-AM/extractor` (**private**): extracts analysis data from publications with local models on the owner's AI machine, as proposals for review that go into the research database (ingest).
- `LOD-AM/website`: Eleventy site and blog, self-hosted.
- `LOD-AM/presentation-template` (**private**): Quarto template for talks in the look of the website.
- `LOD-AM/planning` (**private**): project management for all repos: one issue per task, state in labels (see its README).
- `LOD-AM/ontologies`, `vocabularies`, `converter`: **superseded** by knowledge-graph; don't edit.

Rules for every repo:
- Base IRI `https://w3id.org/lod-am/id/`; CIDOC CRM **7.1.3**. Don't restate modelling rules elsewhere; link to knowledge-graph `CONVENTIONS.md`.
- Work on a branch and open a PR to `main`; never push to `main`. Create issues, PRs or comments only when asked.
- Domain/modelling decisions belong to the owner: raise them as `LOD-AM/planning` issues (label `modelling`) instead of deciding silently.
- Never commit secrets (passwords, SMTP credentials, `.env`, `shiro.ini`).
- English for code, docs and commits. Keep commits small and explain *why*.
- Verify before you claim: run the repo's checks and report what you ran.
- Open work lives in `LOD-AM/planning` (issues with `status:`/`area:` labels; keep them true);
  PRs reference it (`Closes LOD-AM/planning#<n>`). Each CLAUDE.md's "Where to resume" keeps only
  repo-specific notes. The owner merges PRs; after a merge, start new work from the updated `main`.
