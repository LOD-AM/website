// Filters for the list tables (/data/finds/, /data/analyses/; planning#63). For each
// table[data-filterable]: a search field and one dropdown per column marked th[data-filter], built
// from the values in that column. Filtering only hides rows (nothing is computed from the data).
// The filter is kept in the page address (?q=…&type=…), so a filtered list can be linked; nothing
// is stored and nothing is sent anywhere. Without JavaScript the whole table shows. On phones the
// form starts folded ("Filters (n active)").
(() => {
	const NONE = "not given";
	const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
	const slug = (s) => norm(s).replace(/\(.*?\)/g, "").trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
	const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
	// Values of a cell: one per link or text (several values are separated by <br>)
	const valuesOf = (cell) => {
		const parts = [...cell.querySelectorAll(":scope > a, :scope > span:not(.small)")].map((e) => e.textContent.trim()).filter(Boolean);
		return parts.length ? parts : [cell.textContent.trim() || NONE];
	};
	let n = 0;
	for (const table of document.querySelectorAll("table[data-filterable]")) {
		n++;
		const noun = table.dataset.noun || "row", nouns = table.dataset.nouns || "rows";
		const heads = [...table.tHead.rows[0].cells];
		const rows = [...table.tBodies[0].rows];
		const text = rows.map((r) => norm(r.textContent));
		const columns = heads.map((th, i) => ({ th, i })).filter((c) => c.th.hasAttribute("data-filter")).map((c) => {
			const label = c.th.textContent.trim();
			const perRow = rows.map((r) => valuesOf(r.cells[c.i]));
			const values = [...new Set(perRow.flat())].sort((a, b) => (a === NONE) - (b === NONE) || collator.compare(a, b));
			return { ...c, label, key: slug(label), perRow, values };
		}).filter((c) => c.values.length > 1);

		const form = document.createElement("form");
		form.className = "table-filter";
		form.setAttribute("role", "search");
		form.setAttribute("aria-label", `Filter the ${nouns}`);
		form.addEventListener("submit", (e) => e.preventDefault());
		const field = (id, label, control) => {
			const wrap = document.createElement("div");
			wrap.className = "table-filter__field";
			const l = document.createElement("label");
			l.className = "form-label small mb-1";
			l.htmlFor = id;
			l.textContent = label;
			control.id = id;
			wrap.append(l, control);
			form.append(wrap);
			return control;
		};
		const q = field(`tf${n}-q`, "Search", Object.assign(document.createElement("input"), { type: "search", className: "form-control form-control-sm", placeholder: `Any word in the ${nouns}`, autocomplete: "off" }));
		q.classList.add("table-filter__search");
		for (const c of columns) {
			const sel = document.createElement("select");
			sel.className = "form-select form-select-sm";
			sel.append(new Option("All", ""), ...c.values.map((v) => new Option(v, v)));
			c.select = field(`tf${n}-${c.key}`, c.label.replace(/ \(.*\)$/, ""), sel);
		}
		const reset = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-outline-secondary btn-sm table-filter__reset", textContent: "Reset" });
		form.append(reset);
		const status = document.createElement("p");
		status.className = "table-filter__status small mb-2";
		status.setAttribute("aria-live", "polite");
		// On phones the form folds away behind "Filters" (it would fill the first screen); open on wider screens
		const box = document.createElement("details");
		box.className = "table-filter-box";
		box.open = !matchMedia("(max-width: 767.98px)").matches;
		const summary = document.createElement("summary");
		box.append(summary, form);
		const wrapper = table.closest(".table-responsive") || table;
		wrapper.before(box, status);
		table.classList.add("js-striped");
		const hint = table.closest("section")?.querySelector(".table-filter-hint");
		if (hint) hint.hidden = false;

		const apply = (updateUrl) => {
			const words = norm(q.value).split(" ").filter(Boolean);
			let shown = 0;
			rows.forEach((r, k) => {
				const ok = words.every((w) => text[k].includes(w)) && columns.every((c) => !c.select.value || c.perRow[k].includes(c.select.value));
				r.hidden = !ok;
				if (ok) r.classList.toggle("stripe", shown++ % 2 === 1);
			});
			const filtered = words.length || columns.some((c) => c.select.value);
			status.textContent = !filtered ? `All ${rows.length} ${nouns}.`
				: shown ? `${shown} of ${rows.length} ${rows.length === 1 ? noun : nouns} shown.`
				: `No ${nouns} match. Change or reset the filters.`;
			const active = (words.length ? 1 : 0) + columns.filter((c) => c.select.value).length;
			summary.textContent = active ? `Filters (${active} active)` : "Filters";
			if (updateUrl) {
				const p = new URLSearchParams();
				if (q.value.trim()) p.set("q", q.value.trim());
				for (const c of columns) if (c.select.value) p.set(c.key, c.select.value);
				const s = p.toString();
				history.replaceState(null, "", location.pathname + (s ? `?${s}` : "") + location.hash);
			}
		};
		// Start from the address (only values that exist in the column are taken)
		const params = new URLSearchParams(location.search);
		q.value = params.get("q") || "";
		for (const c of columns) { const v = params.get(c.key); if (v && c.values.includes(v)) c.select.value = v; }
		q.addEventListener("input", () => apply(true));
		form.addEventListener("change", () => apply(true));
		reset.addEventListener("click", () => { q.value = ""; for (const c of columns) c.select.value = ""; apply(true); q.focus(); });
		apply(false);
	}
})();
