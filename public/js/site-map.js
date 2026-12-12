// Zoomable site map (planning#64). Turns each static map (_includes/lodam/map.njk, figure.site-map
// with data-tiles) into a Leaflet map of the self-hosted relief tiles, with the same markers,
// clustered when sites lie close together. All files come from this site: no request to another
// host. Without JavaScript (or if Leaflet fails to load) the static map stays.
// Owner, 2026-12-12: zoom 5–8 (about 0.45 km per pixel at 8); a site page opens zoomed to its site.
(() => {
	const L = window.L;
	if (!L || !L.markerClusterGroup) return;
	const FOCUS_ZOOM = 7;                 // a site page: the site with its neighbours
	const PERMANENT_LABELS_UP_TO = 12;    // with few sites every name shows; with more, on hover/focus
	const esc = (t) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

	for (const fig of document.querySelectorAll("figure.site-map[data-tiles]")) {
		const frame = fig.querySelector(".site-map__frame");
		const [west, south, east, north] = fig.dataset.extent.split(",").map(Number);
		const bounds = L.latLngBounds([south, west], [north, east]);
		const minNative = Number(fig.dataset.minZoom), maxZoom = Number(fig.dataset.maxZoom);
		const sites = [...frame.querySelectorAll("a.site-map__marker[data-lat]")].map((a) => ({
			lat: Number(a.dataset.lat), lon: Number(a.dataset.lon), href: a.getAttribute("href"),
			label: a.textContent.trim(), current: a.classList.contains("site-map__marker--current"),
		}));

		const holder = document.createElement("div");
		holder.className = "site-map__live";
		holder.style.aspectRatio = frame.style.aspectRatio;
		frame.replaceWith(holder);
		fig.querySelector(".site-map__zoom-hint")?.removeAttribute("hidden");

		const map = L.map(holder, {
			zoomSnap: 0.25, maxZoom, maxBounds: bounds.pad(0.02), maxBoundsViscosity: 1,
			scrollWheelZoom: false,           // the page scrolls; the wheel zooms after a click into the map
			attributionControl: true,
		});
		map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
		L.tileLayer(fig.dataset.tiles, {
			minNativeZoom: minNative, maxNativeZoom: maxZoom, maxZoom, bounds,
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
		if (focus) {
			map.setView(focus, Math.max(whole, Number(fig.dataset.focusZoom) || FOCUS_ZOOM), { animate: false });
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
