// Zoomable site map (planning#64). Turns each static map (_includes/lodam/map.njk, figure.site-map
// with data-tiles) into a Leaflet map of the self-hosted relief tiles, with the released sites
// (data-sites, one file for all pages), clustered when they lie close together. All files come from this site: no request to another
// host. Without JavaScript (or if Leaflet or the sites fail to load) the static map stays.
// Owner, 2026-12-12: zoom up to 8 (about 0.45 km per pixel at 8); a site page opens zoomed to its site.
(async () => {
	const L = window.L;
	if (!L || !L.markerClusterGroup) return;
	const FOCUS_ZOOM = 7;                 // a site page: the site with its neighbours
	const PERMANENT_LABELS_UP_TO = 12;    // with few sites every name shows; with more, on hover/focus
	const esc = (t) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

	const figures = [...document.querySelectorAll("figure.site-map[data-tiles]")];
	if (!figures.length) return;
	let released;                         // [lat, lon, name, page] of every released site
	try {
		const r = await fetch(figures[0].dataset.sites);
		if (!r.ok) return;
		released = await r.json();
	} catch { return; }

	for (const fig of figures) {
		const frame = fig.querySelector(".site-map__frame");
		const [west, south, east, north] = fig.dataset.extent.split(",").map(Number);
		const bounds = L.latLngBounds([south, west], [north, east]);
		const minNative = Number(fig.dataset.minZoom), maxZoom = Number(fig.dataset.maxZoom);
		const here = frame.querySelector("a.site-map__marker--current")?.getAttribute("href");
		// Phases and cultures: only the sites dated to them (data-only, their ids)
		const only = fig.dataset.only && new Set(fig.dataset.only.split(" "));
		const sites = released.filter((x) => !only || only.has(x[3].split("/").at(-2))).map(([lat, lon, label, href]) => ({ lat, lon, label, href, current: href === here }));

		const overview = frame.querySelector("img").getAttribute("src");
		const holder = document.createElement("div");
		holder.className = "site-map__live";
		holder.style.aspectRatio = frame.style.aspectRatio;
		frame.replaceWith(holder);
		fig.querySelector(".site-map__zoom-hint")?.removeAttribute("hidden");

		const map = L.map(holder, {
			minZoom: 0, maxZoom,              // set below; without it the tiles' lower limit would hold for the map
			zoomSnap: 0.05,                   // fine steps, so that the whole area fills the frame
			maxBounds: bounds.pad(0.02), maxBoundsViscosity: 1,
			scrollWheelZoom: false,           // the page scrolls; the wheel zooms after a click into the map
			attributionControl: true,
		});
		map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
		// Further out than the tiles: the overview image (tiles scaled down leave light lines between them).
		// It stays below the tiles, so nothing is blank while they load.
		const [z, x, y, w, h] = fig.dataset.canvas.split(",").map(Number);
		L.imageOverlay(overview, [map.unproject([x, y + h], z), map.unproject([x + w, y], z)], { zIndex: 0, pane: "tilePane" }).addTo(map);
		L.tileLayer(fig.dataset.tiles, {
			minZoom: minNative, maxNativeZoom: maxZoom, maxZoom, bounds,
			attribution: '<a href="/data/#map-sources">Map sources</a>',
		}).addTo(map);
		L.control.scale({ imperial: false }).addTo(map);
		map.on("click focus", () => map.scrollWheelZoom.enable());
		map.on("blur mouseout", () => map.scrollWheelZoom.disable());

		// The whole area fits the frame; zooming out further shows nothing new. The fit is often a
		// fractional zoom; the minimum is the whole zoom below it, because the clustering builds its
		// levels from whole zooms (with a fractional minimum, markers went missing).
		map.fitBounds(bounds);
		const whole = map.getZoom();
		map.setMinZoom(Math.floor(whole));

		const permanent = sites.length <= PERMANENT_LABELS_UP_TO;
		const cluster = L.markerClusterGroup({
			showCoverageOnHover: false,
			maxClusterRadius: (z) => (z >= maxZoom ? 16 : 50),
			iconCreateFunction: (c) => {
				const n = c.getChildCount();
				const d = n < 10 ? 24 : n < 100 ? 30 : 36;     // a little larger for larger groups
				return L.divIcon({ className: "site-map__cluster", html: `<span>${n}</span>`, iconSize: [d, d] });
			},
		});
		// A cluster is a button (Leaflet: Enter = click = zoom in): give it a name for screen readers
		cluster.on("animationend spiderfied", () => labelClusters());
		const labelClusters = () => holder.querySelectorAll(".site-map__cluster").forEach((el) => {
			el.setAttribute("aria-label", `${el.textContent} sites: zoom in`);
			el.title = `${el.textContent} sites: zoom in`;
		});

		for (const s of sites) {
			// The marker is a real link (name, keyboard, opens the site's page)
			const icon = L.divIcon({
				className: "site-map__pin" + (s.current ? " site-map__pin--current" : ""),
				html: `<a href="${esc(s.href)}" aria-label="${esc(s.label)}"${s.current ? ' aria-current="page"' : ""}><span class="site-map__dot" aria-hidden="true"></span></a>`,
				iconSize: [16, 16], iconAnchor: [8, 8],
			});
			const m = L.marker([s.lat, s.lon], { icon, keyboard: false, riseOnHover: true });
			m.bindTooltip(s.label, { direction: "right", offset: [8, 0], permanent: permanent || s.current, className: "site-map__tip" });
			// Keyboard: the name shows while the link has focus, as it does on hover
			m.on("add", () => {
				const a = m.getElement()?.querySelector("a");
				if (!a || a.dataset.tip) return;
				a.dataset.tip = "1";
				a.addEventListener("focus", () => m.openTooltip());
				a.addEventListener("blur", () => { if (!(permanent || s.current)) m.closeTooltip(); });
			});
			(s.current ? map : cluster).addLayer(m);   // the page's own site is never hidden in a cluster
		}
		map.addLayer(cluster);
		map.whenReady(labelClusters);
		map.on("zoomend", labelClusters);

		const focus = fig.dataset.focus && fig.dataset.focus.split(",").map(Number);
		if (focus || (only && sites.length)) {
			if (focus) map.setView(focus, Math.max(whole, Number(fig.dataset.focusZoom) || FOCUS_ZOOM), { animate: false });
			else map.fitBounds(sites.map((s) => [s.lat, s.lon]), { maxZoom: 6, padding: [30, 30], animate: false });
			// Back to the whole area
			const Whole = L.Control.extend({
				options: { position: "topright" },
				onAdd: () => {
					const b = L.DomUtil.create("button", "site-map__whole");
					b.type = "button";
					b.textContent = "Whole area";
					L.DomEvent.disableClickPropagation(b);
					b.addEventListener("click", () => map.fitBounds(bounds));
					return b;
				},
			});
			map.addControl(new Whole());
		}
	}
})();
