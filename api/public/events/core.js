// Shared by every event's overlay pages (/events/<event>/<page>): what all of them do the same way,
// so an event's page only holds its own layout and look. Loaded with <script src="/events/core.js">.
//
//   Overlay.params            the page's query (?demo=1, ?bg=1 ...)
//   Overlay.localUrl(url)     the server builds image URLs as http://localhost:PORT/...: load them from this host
//   Overlay.fit(stage, opts)  scale the 1920x1080 stage to the window, whole picture showing
//                             (opts.bottom: pin to the bottom instead of centring up and down)
//   Overlay.placer(stage, axis, opts)  el(cls, x, y, w, side, html, axis): an absolutely placed element at
//                             design coordinates; side 2 is the mirror across `axis` (960 = middle of the
//                             screen). It gets width w unless opts.width is false (widths from the CSS).
//   Overlay.poll(url, ms, onData, onError)  fetch JSON every ms (never cached); errors keep the last picture
//   Overlay.fonts(list)       resolves once these fonts are loaded (or failed), e.g. ['400 100px "Anton"']
//
// When the event is switched off in the admin (Settings > Events), the page reloads within ~15 s
// and the server sends an empty, transparent page instead; it comes back the same way.
(function () {
  const params = new URLSearchParams(location.search);
  const localUrl = url => (url || "").replace(/^https?:\/\/[^/]+/, "");

  function fit(stage, opts = {}) {
    const apply = () => {
      const s = Math.min(innerWidth / 1920, innerHeight / 1080);
      const y = opts.bottom ? innerHeight - 1080 * s : (innerHeight - 1080 * s) / 2;
      stage.style.transform = `translate(${(innerWidth - 1920 * s) / 2}px, ${y}px) scale(${s})`;
    };
    addEventListener("resize", apply);
    apply();
    return apply;
  }

  function placer(stage, defaultAxis = 960, opts = {}) {
    return function el(cls, x, y, w, side = 1, html = "", axis = defaultAxis) {
      const e = document.createElement("div");
      e.className = `abs ${cls}${side === 2 ? " side-2" : ""}`;
      e.style.left = `${side === 2 ? 2 * axis - x - w : x}px`;
      e.style.top = `${y}px`;
      if (opts.width !== false) e.style.width = `${w}px`;
      e.innerHTML = html;
      stage.appendChild(e);
      return e;
    };
  }

  function poll(url, ms, onData, onError) {
    const run = async () => {
      try {
        const res = await fetch(typeof url === "function" ? url() : url, { cache: "no-store" });
        onData(await res.json());
      } catch (err) {
        if (onError) onError(err); // otherwise keep what is on screen; try again next time
      } finally {
        setTimeout(run, ms);
      }
    };
    run();
  }

  function fonts(list) {
    if (!document.fonts) return Promise.resolve();
    return Promise.all(list.map(f => document.fonts.load(f))).catch(() => {});
  }

  // Switched off in the admin: reload, and the server answers with the empty page
  const m = /^\/events\/([a-z0-9-]+)\//.exec(location.pathname);
  if (m && !params.has("demo")) {
    setInterval(async () => {
      try {
        const s = await (await fetch(`/events/${m[1]}/status`, { cache: "no-store" })).json();
        if (s && s.on === false) location.reload();
      } catch (e) { /* server restarting: ask again later */ }
    }, 15000);
  }

  window.Overlay = { params, localUrl, fit, placer, poll, fonts };
})();
