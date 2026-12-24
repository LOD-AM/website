export default {
	title: "Linked Open Data for Ancient Metallurgy",
	url: "https://lod-am.net/",
	language: "en",
	description: "Open, citable data on ancient metal objects and their analyses, published as Linked Open Data.",
	// Current release of the website and its data (Zenodo DOI per release, owner): used in
	// "Cite this record" on the data pages. Set by .github/workflows/release-metadata.yml after each
	// GitHub release (scripts/release_metadata.mjs; keep it on one line); empty = no release yet.
	release: { version: "1.0.0", doi: "10.5281/zenodo.25612865", date: "2026-12-24" },
	// Public, read-only SPARQL endpoint of the LOD-AM triplestore (planning#22): the released
	// publications plus the knowledge-graph vocabularies, the same data as the record pages.
	// Used by the query editor /query/ (YASGUI) and the Data page.
	sparqlEndpoint: "https://triple.lod-am.net/LOD-AM/sparql",
	author: {
		name: "Fabian Fricke",
		email: "info@lod-am.net",
		url: "https://lod-am.net/about/",
		// Profiles for schema.org sameAs (JSON-LD).
		sameAs: ["https://orcid.org/0000-0003-3223-2079", "https://archaeo.social/@FabianF"]
	}
}