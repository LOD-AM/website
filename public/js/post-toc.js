// "On this page" beside long posts (planning#66): marks the section being read. The list itself is
// built at build time and works without this script.
(() => {
	const links = [...document.querySelectorAll(".post-toc a[href^='#']")];
	const targets = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean);
	if (!targets.length) return;
	const mark = (id) => links.forEach((a) => (a.hash.slice(1) === id ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
	// The current section is the last heading above the upper third of the window
	const update = () => {
		const line = window.innerHeight / 3;
		let cur = null;
		for (const t of targets) if (t.getBoundingClientRect().top <= line) cur = t;
		mark(cur ? cur.id : null);
	};
	let queued = false;
	const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } };
	window.addEventListener("scroll", onScroll, { passive: true });
	window.addEventListener("resize", onScroll);
	update();
})();
