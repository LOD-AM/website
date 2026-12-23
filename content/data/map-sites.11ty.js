// The released sites on the site maps (planning#64), shared by all pages with a map, built by _data/lodam.js
// (maps.markers): /img/maps/markers.json ([lat, lon, name, page] per site, read by public/js/site-map.js)
// and /img/maps/markers.svg (the dots over the static map, without JavaScript).
export const data = {
	pagination: { data: "formats", size: 1, alias: "format" },
	formats: ["json", "svg"],
	permalink: ({ lodam, format }) => (lodam.maps ? lodam.maps.markers[`${format}Path`] : false),
	eleventyExcludeFromCollections: true,
	layout: false,
};
export function render({ lodam, format }) {
	return lodam.maps ? lodam.maps.markers[format] : "";
}
