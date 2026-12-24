// Site search on /search/ (LOD-AM/planning#17): Pagefind's default UI. A query from the
// navbar form (?q=...) is searched at once; the URL follows the search box, so results can be
// linked and the back button works.
(function () {
  "use strict";
  var el = document.getElementById("search");
  if (!el || !window.PagefindUI) return;
  var ui = new PagefindUI({
    element: "#search",
    showImages: false,
    showSubResults: true,
    resetStyles: false,
    openFilters: ["kind"],
    // Matching sections are listed for posts only: a record is short, its sections repeat its name
    processResult: function (r) {
      if (!r.filters || !r.filters.kind || r.filters.kind.indexOf("Blog post") < 0)
        r.sub_results = [{ title: r.meta.title, url: r.meta.url || r.url, excerpt: r.excerpt }];   // only the record itself
      return r;
    },
    translations: { placeholder: "Search posts and records" }
  });
  var q = new URLSearchParams(window.location.search).get("q");
  var input = el.querySelector("input");
  if (q) { ui.triggerSearch(q); if (input) input.value = q; }
  if (input) input.addEventListener("input", function () {
    var url = new URL(window.location.href);
    if (input.value) url.searchParams.set("q", input.value); else url.searchParams.delete("q");
    history.replaceState(null, "", url);
  });
})();
