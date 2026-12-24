// The rows of the long list tables (more than ROWS_INLINE in _data/lodam.js): /data/rows/<hash>.json,
// read by public/js/table-filter.js. Their pages carry only the first rows.
export const data = {
	pagination: { data: "lodam.tableFiles", size: 1, alias: "file" },
	permalink: ({ file }) => file.path,
	eleventyExcludeFromCollections: true,
	layout: false,
};
export function render({ file }) {
	return file.json;
}
