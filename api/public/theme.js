// Shared overlay theming: pulls the accent colour set in /admin and applies it at runtime,
// so draft / end-match / MVP all stay in one colour scheme without editing each file.
// Draft reads --accent / --accent-dim (its frame), while end-match & MVP read --gold / --gold-dim.
(function () {
  let last = "";
  async function apply() {
    try {
      const res = await fetch("/api/theme", { cache: "no-store" });
      const t = await res.json();
      const key = `${t.accent}|${t.dim}`;
      if (t.accent && key !== last) {
        last = key;
        const s = document.documentElement.style;
        s.setProperty("--accent", t.accent);
        s.setProperty("--accent-dim", t.dim);
        s.setProperty("--gold", t.accent);
        s.setProperty("--gold-dim", t.dim);
      }
    } catch (e) {
      // Keep the current colour; try again on the next tick
    }
    setTimeout(apply, 5000);
  }
  apply();
})();
