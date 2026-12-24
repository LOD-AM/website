// Filters and pages for the list tables (/data/sites/, /data/finds/ …; planning#63). For each
// table[data-filterable]: a search field and one field per column marked th[data-filter], built from the
// values in that column (a dropdown; with many values a text field with suggestions), and pages of 100
// rows. A long table has only its first rows in the page; the others come from a file of this site
// (data-rows, written by _data/lodam.js). Nothing is computed from the data, nothing is stored or sent.
// Filters and page are kept in the address (?q=…&type=…&page=2), so a filtered list can be linked.
// Without JavaScript the rows in the page show. On phones the form starts folded ("Filters (n active)").
(() => {
	const NONE = "not given";
	const PAGE = 100;            // rows per page (as many as a long table has in the page: ROWS_IN_PAGE in _data/lodam.js)
	const FEW = 10;              // up to this many rows there is nothing to filter
	const MANY = 30;             // from this many values on, a text field with suggestions instead of a dropdown
	const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
	const slug = (s) => norm(s).replace(/\(.*?\)/g, "").trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
	const count = (x) => x.toLocaleString("en");
	const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
	const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);

	// A row in the page: values of a cell are one per link or text (several are separated by <br>)
	const fromPage = (tr) => {
		const cells = [...tr.cells].map((cell) => {
			const parts = [...cell.querySelectorAll(":scope > a, :scope > span:not(.small)")].map((e) => e.textContent.trim()).filter(Boolean);
			return parts.length ? parts : [cell.textContent.trim()].filter(Boolean);
		});
		return { cells, tr };
	};
	// A row of the file: per cell the numbers of its values in the shared list `values` ([text, href?, title?])
	const fromFile = (file) => file.rows.map((row) => ({
		cells: row.map((ids) => ids.map((i) => file.values[i][0])),
		build() {
			const tr = el("tr");
			row.forEach((ids, c) => {
				const cell = el(c ? "td" : "th", { className: file.classes[c] || "" });
				if (!c) cell.scope = "row";
				ids.forEach((i, k) => {
					const [text, href, title] = file.values[i];
					if (k) cell.append(el("br"));
					const v = el(href ? "a" : "span", { textContent: text });
					if (href) v.href = href;
					if (title) v.title = title;
					cell.append(v);
				});
				tr.append(cell);
			});
			return tr;
		},
	}));

	const setUp = (table, rows, n) => {
		if (rows.length <= FEW) return;
		const noun = table.dataset.noun || "row", nouns = table.dataset.nouns || "rows";
		const body = table.tBodies[0];
		for (const r of rows) r.text = norm(r.cells.flat().join(" "));
		const columns = [...table.tHead.rows[0].cells].map((th, i) => ({ th, i })).filter((c) => c.th.hasAttribute("data-filter")).map((c) => {
			const label = c.th.textContent.trim();
			const of = (r) => (r.cells[c.i].length ? r.cells[c.i] : [NONE]);
			const values = [...new Set(rows.flatMap(of))].sort((a, b) => (a === NONE) - (b === NONE) || collator.compare(a, b));
			return { of, label, key: slug(label), values };
		}).filter((c) => c.values.length > 1);

		const form = el("form", { className: "table-filter" });
		form.setAttribute("role", "search");
		form.setAttribute("aria-label", `Filter the ${nouns}`);
		form.addEventListener("submit", (e) => e.preventDefault());
		const field = (id, label, control) => {
			const wrap = el("div", { className: "table-filter__field" });
			control.id = id;
			wrap.append(el("label", { className: "form-label small mb-1", htmlFor: id, textContent: label }), control);
			form.append(wrap);
			return control;
		};
		const q = field(`tf${n}-q`, "Search", el("input", { type: "search", className: "form-control form-control-sm table-filter__search", placeholder: `Any word in the ${nouns}`, autocomplete: "off" }));
		for (const c of columns) {
			const id = `tf${n}-${c.key}`, label = c.label.replace(/ \(.*\)$/, "");
			c.many = c.values.length > MANY;
			if (c.many) {
				const list = el("datalist", { id: `${id}-values` });
				list.append(...c.values.map((v) => el("option", { value: v })));
				c.control = field(id, label, el("input", { type: "search", className: "form-control form-control-sm", placeholder: `Type to choose (${count(c.values.length)})`, autocomplete: "off" }));
				c.control.setAttribute("list", list.id);
				form.append(list);
			} else {
				const sel = el("select", { className: "form-select form-select-sm" });
				sel.append(new Option("All", ""), ...c.values.map((v) => new Option(v, v)));
				c.control = field(id, label, sel);
			}
		}
		const reset = el("button", { type: "button", className: "btn btn-outline-secondary btn-sm table-filter__reset", textContent: "Reset" });
		form.append(reset);
		const status = el("p", { className: "table-filter__status small mb-2" });
		status.setAttribute("aria-live", "polite");
		// On phones the form folds away behind "Filters" (it would fill the first screen); open on wider screens
		const box = el("details", { className: "table-filter-box", open: !matchMedia("(max-width: 767.98px)").matches });
		const summary = el("summary");
		box.append(summary, form);
		const wrapper = table.closest(".table-responsive") || table;
		wrapper.before(box, status);
		const pager = el("nav", { className: "table-pager" });
		pager.setAttribute("aria-label", `Pages of the ${nouns}`);
		const button = (textContent) => el("button", { type: "button", className: "btn btn-outline-secondary btn-sm", textContent });
		const prev = button("Previous"), next = button("Next"), where = el("span", { className: "small" });
		pager.append(prev, where, next);
		wrapper.after(pager);
		table.classList.add("js-striped");
		const hint = table.closest("section")?.querySelector(".table-filter-hint");
		if (hint) hint.hidden = false;

		// What a column's field asks for: a value of the column exactly, otherwise any value containing the text
		const testOf = (c) => {
			const v = c.control.value.trim();
			if (!v) return null;
			if (c.values.includes(v)) return (r) => c.of(r).includes(v);
			const part = norm(v);
			return (r) => c.of(r).some((x) => norm(x).includes(part));
		};
		let page = 1, pages = 1;
		const show = (updateUrl) => {
			const words = norm(q.value).split(" ").filter(Boolean);
			const tests = columns.map(testOf).filter(Boolean);
			const found = rows.filter((r) => words.every((w) => r.text.includes(w)) && tests.every((t) => t(r)));
			pages = Math.max(1, Math.ceil(found.length / PAGE));
			page = Math.min(Math.max(1, page), pages);
			const from = (page - 1) * PAGE, part = found.slice(from, from + PAGE);
			body.replaceChildren(...part.map((r, k) => {
				r.tr ||= r.build();
				r.tr.classList.toggle("stripe", k % 2 === 1);
				return r.tr;
			}));
			const active = tests.length + (words.length ? 1 : 0);
			status.textContent = !found.length ? `No ${nouns} match. Change or reset the filters.`
				: (active ? `${count(found.length)} of ${count(rows.length)} ${nouns}` : `All ${count(rows.length)} ${nouns}`)
				+ (pages > 1 ? `, ${count(from + 1)}–${count(from + part.length)} shown.` : active ? " shown." : ".");
			pager.hidden = pages < 2;
			prev.disabled = page === 1;
			next.disabled = page === pages;
			where.textContent = `Page ${count(page)} of ${count(pages)}`;
			summary.textContent = active ? `Filters (${active} active)` : "Filters";
			if (updateUrl) {
				const p = new URLSearchParams();
				if (q.value.trim()) p.set("q", q.value.trim());
				for (const c of columns) if (c.control.value.trim()) p.set(c.key, c.control.value.trim());
				if (page > 1) p.set("page", page);
				const s = p.toString();
				history.replaceState(null, "", location.pathname + (s ? `?${s}` : "") + location.hash);
			}
		};
		// Start from the address (in a dropdown only values that exist in the column are taken)
		const params = new URLSearchParams(location.search);
		q.value = params.get("q") || "";
		for (const c of columns) { const v = params.get(c.key); if (v && (c.many || c.values.includes(v))) c.control.value = v; }
		page = Number.parseInt(params.get("page"), 10) || 1;
		form.addEventListener("input", () => { page = 1; show(true); });
		reset.addEventListener("click", () => { q.value = ""; for (const c of columns) c.control.value = ""; page = 1; show(true); q.focus(); });
		const turn = (by) => { page += by; show(true); status.scrollIntoView({ block: "start" }); };
		prev.addEventListener("click", () => turn(-1));
		next.addEventListener("click", () => turn(1));
		show(false);
	};

	document.querySelectorAll("table[data-filterable]").forEach(async (table, i) => {
		if (!table.dataset.rows) return setUp(table, [...table.tBodies[0].rows].map(fromPage), i + 1);
		try {
			const res = await fetch(table.dataset.rows);
			if (!res.ok) throw new Error(res.status);
			setUp(table, fromFile(await res.json()), i + 1);
		} catch (e) {   // the first rows stay
			console.error("The rest of the table could not be loaded:", e);
			table.closest(".table-responsive").before(el("p", { className: "small", textContent: `Only the first ${table.tBodies[0].rows.length} ${table.dataset.nouns} are shown: the full list could not be loaded. Please reload the page.` }));
		}
	});
})();
