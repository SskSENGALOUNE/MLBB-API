// Shared overlay theming: the active tournament's look, set in /admin (Tournaments + Themes).
// - --accent / --accent-dim: the tournament's own colour (draft frame)
// - --t-*: the event theme (primary / secondary colours, fonts, background), see src/themes.js.
//   Only what the theme sets is defined; each overlay falls back to its built-in look otherwise.
// With ?themepreview the page takes a theme from the admin (postMessage) instead of the server.
(function () {
  const params = new URLSearchParams(location.search);
  const root = document.documentElement.style;
  const set = new Set(); // --t-* variables applied last time
  let last = "";

  function apply(t) {
    const key = JSON.stringify(t);
    if (key === last) return;
    last = key;
    if (t.accent) {
      root.setProperty("--accent", t.accent);
      root.setProperty("--accent-dim", t.dim);
    }
    const vars = (t.theme && t.theme.vars) || {};
    for (const k of set) if (!(k in vars)) root.removeProperty(k);
    set.clear();
    for (const k in vars) { root.setProperty(k, vars[k]); set.add(k); }
    // the theme's fonts (the overlay's own <link> already has its default ones)
    const url = t.theme && t.theme.fonts_url;
    let link = document.getElementById("theme-fonts");
    if (url && !link) {
      link = document.createElement("link");
      link.id = "theme-fonts";
      link.rel = "stylesheet";
      document.head.appendChild(link);
    }
    if (url && link.getAttribute("href") !== url) link.setAttribute("href", url);
    if (!url && link) link.remove();
    window.dispatchEvent(new CustomEvent("themechange", { detail: t }));
  }

  if (params.has("themepreview")) {
    addEventListener("message", (e) => {
      if (e.origin === location.origin && e.data && e.data.type === "theme-preview") apply(e.data.theme || {});
    });
    if (parent !== window) parent.postMessage({ type: "theme-preview-ready" }, location.origin);
    return;
  }

  async function poll() {
    try {
      apply(await (await fetch("/api/theme", { cache: "no-store" })).json());
    } catch (e) {
      // keep the current look; try again on the next tick
    }
    setTimeout(poll, 5000);
  }
  poll();
})();
