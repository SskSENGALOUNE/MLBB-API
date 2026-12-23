// /endpoints: one page with every overlay and data URL, by event: the general overlays first, then
// each event folder (public/events/<event>, see events.js). Each has three groups: Overlay (vMix Web
// Browser input), Overlay demo (fake data, to check a design without a game) and JSON (data).
// All the URLs listed are public already; the page shows the address it was opened on.

// The general overlays and data, for any event
const GENERAL = {
  name: "General",
  note: "Overlays for any event (they follow the active tournament and its theme)",
  overlay: [
    { label: "Draft overlay", path: "/draft-overlay" },
    { label: "Draft overlay v2", path: "/draft-overlay-v2" },
    { label: "End-match", path: "/endmatch-overlay" },
    { label: "Player of the Game", path: "/mvp-overlay" },
    { label: "In-game HUD", path: "/ingame-hud" },
    { label: "Jungle intro", path: "/jungle-intro" },
    { label: "In-game events", path: "/event-overlay", note: "turtle / lord kills" },
    { label: "Stats", path: "/stats-overlay", note: "shown from the admin Overlay page" },
  ],
  demo: [
    { label: "Draft overlay", path: "/draft-overlay?demo=1&bg=1" },
    { label: "Draft overlay v2", path: "/draft-overlay-v2?demo=1&bg=1" },
    { label: "End-match", path: "/endmatch-overlay?demo=1&bg=1" },
    { label: "Player of the Game", path: "/mvp-overlay?demo=1&bg=1" },
    { label: "In-game HUD", path: "/ingame-hud?demo=1&bg=1" },
    { label: "Jungle intro", path: "/jungle-intro?demo=1&bg=1" },
    { label: "Turtle kill", path: "/event-overlay?test=turtle&bg=1" },
    { label: "Lord kill", path: "/event-overlay?test=lord&bg=1" },
  ],
  json: [
    { label: "In-game", path: "/ingame", note: "scoreboard, players, objectives" },
    { label: "In-game flat", path: "/ingamev2", note: "objectives flat for vMix (turtle / lord / tower)" },
    { label: "Draft", path: "/draft", note: "pick / ban" },
    { label: "Draft (by slot)", path: "/draftv2", note: "pick / ban by player slot" },
    { label: "Post-game", path: "/postdata", note: "both teams, MVP, items, spells; opening it records the latest game" },
    { label: "Winner + MVP", path: "/win_mvp", note: "the latest game's winner and MVP, flat" },
    { label: "Raw data", path: "/vmix-data", note: "everything from the game (?slim=1 for less)" },
    { label: "Stats overlay state", path: "/overlay-data/stats" },
    { label: "Theme", path: "/api/theme", note: "accent colour + active tournament" },
    { label: "Teams", path: "/api/registry/teams", note: "registered teams with starters / subs" },
  ],
};

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// events: listEvents() output; origin: e.g. https://lesf-live.duckdns.org
function renderEndpoints(events, origin) {
  const sections = [
    { id: "general", name: GENERAL.name, note: GENERAL.note, on: true,
      groups: [["Overlay", GENERAL.overlay], ["Overlay demo", GENERAL.demo], ["JSON", GENERAL.json]] },
    ...events.map(e => ({
      id: e.slug, name: e.name, note: `/events/${e.slug}`, on: e.on,
      groups: [
        ["Overlay", e.pages.map(p => ({ label: p.label, path: p.url }))],
        ["Overlay demo", e.pages.filter(p => p.demo).map(p => ({ label: p.label, path: p.demo }))],
        ["JSON", e.json.map(j => ({ label: j.label, path: j.url, note: j.note ? `used by: ${j.note}` : "" }))],
      ],
    })),
  ];
  const row = it => `
      <div class="row">
        <span class="label">${esc(it.label)}</span>
        <a class="url" href="${esc(it.path)}" target="_blank" rel="noreferrer">${esc(origin + it.path)}</a>
        <button type="button" class="copy" data-url="${esc(origin + it.path)}" title="Copy">Copy</button>
        ${it.note ? `<span class="note">${esc(it.note)}</span>` : ""}
      </div>`;
  const group = ([title, items]) => items.length ? `
    <div class="group">
      <h3><span class="tag tag-${title.split(" ").join("-").toLowerCase()}">${esc(title)}</span><span class="count">${items.length}</span></h3>
      ${items.map(row).join("")}
    </div>` : "";
  const section = s => `
  <section id="${esc(s.id)}" class="${s.on ? "" : "off"}">
    <h2>${esc(s.name)} ${s.on ? "" : '<span class="badge">OFF</span>'}</h2>
    <p class="sub">${esc(s.note)}${s.on ? "" : " · switched off in Settings › Events: these overlays show an empty page"}</p>
    ${s.groups.map(group).join("")}
  </section>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Endpoints — MLBB Live</title>
<style>
  :root { --bg: #0f1218; --card: #161b23; --line: #262d38; --text: #e6e9ef; --muted: #8b94a3; --accent: #f5a524; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
  header { position: sticky; top: 0; z-index: 2; background: rgba(15,18,24,.94); backdrop-filter: blur(6px); border-bottom: 1px solid var(--line); }
  .bar { max-width: 1100px; margin: 0 auto; padding: 14px 20px; display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; }
  h1 { font-size: 18px; margin: 0; }
  nav { display: flex; flex-wrap: wrap; gap: 6px; }
  nav a { color: var(--muted); text-decoration: none; border: 1px solid var(--line); border-radius: 999px; padding: 3px 10px; font-size: 12px; }
  nav a:hover { color: var(--text); border-color: var(--accent); }
  nav a.off { opacity: .5; }
  #q { margin-left: auto; background: var(--card); border: 1px solid var(--line); color: var(--text); border-radius: 8px; padding: 6px 10px; min-width: 220px; }
  main { max-width: 1100px; margin: 0 auto; padding: 8px 20px 60px; }
  section { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 18px 20px; margin-top: 18px; scroll-margin-top: 70px; }
  section.off .group { opacity: .5; }
  h2 { font-size: 17px; margin: 0; display: flex; align-items: center; gap: 8px; }
  .badge { font-size: 11px; border: 1px solid var(--muted); color: var(--muted); border-radius: 6px; padding: 0 6px; }
  .sub { color: var(--muted); margin: 2px 0 6px; font-size: 12px; }
  .group { margin-top: 14px; }
  h3 { margin: 0 0 6px; display: flex; align-items: center; gap: 8px; font-size: 13px; }
  .tag { border-radius: 6px; padding: 1px 8px; font-weight: 600; font-size: 12px; }
  .tag-overlay { background: var(--accent); color: #1a1200; }
  .tag-overlay-demo { border: 1px solid var(--line); color: var(--text); }
  .tag-json { background: #2d6cdf; color: #fff; }
  .count { color: var(--muted); font-size: 12px; font-weight: 400; }
  .row { display: grid; grid-template-columns: 170px auto auto 1fr; gap: 4px 10px; align-items: center; padding: 4px 4px; border-radius: 6px; }
  .row:hover { background: rgba(255,255,255,.03); }
  .label { color: var(--muted); }
  .url { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--accent); text-decoration: none; background: #1d232d; border-radius: 5px; padding: 2px 7px; overflow-wrap: anywhere; }
  .url:hover { text-decoration: underline; }
  .copy { background: none; border: 1px solid var(--line); color: var(--muted); border-radius: 5px; font-size: 11px; padding: 1px 7px; cursor: pointer; }
  .copy:hover { color: var(--text); border-color: var(--accent); }
  .copy.done { color: #3ecf8e; border-color: #3ecf8e; }
  .note { color: var(--muted); font-size: 12px; }
  .hidden { display: none; }
  @media (max-width: 720px) { .row { grid-template-columns: 1fr auto; } .label, .note { grid-column: 1 / -1; } }
</style>
</head>
<body>
<header><div class="bar">
  <h1>Endpoints</h1>
  <nav>${sections.map(s => `<a href="#${esc(s.id)}" class="${s.on ? "" : "off"}">${esc(s.name)}</a>`).join("")}</nav>
  <input id="q" type="search" placeholder="Filter (e.g. draft, json, demo)">
</div></header>
<main>${sections.map(section).join("")}
</main>
<script>
document.addEventListener("click", async e => {
  const b = e.target.closest(".copy");
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.url); } catch (err) {
    const t = document.createElement("textarea"); t.value = b.dataset.url; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove();
  }
  b.textContent = "Copied"; b.classList.add("done");
  setTimeout(() => { b.textContent = "Copy"; b.classList.remove("done"); }, 1200);
});
document.getElementById("q").addEventListener("input", e => {
  const q = e.target.value.trim().toLowerCase();
  for (const g of document.querySelectorAll(".group")) {
    const tag = g.querySelector("h3").textContent.toLowerCase();
    let any = false;
    for (const r of g.querySelectorAll(".row")) {
      const hit = !q || (tag + " " + r.textContent).toLowerCase().includes(q) || g.closest("section").querySelector("h2").textContent.toLowerCase().includes(q);
      r.classList.toggle("hidden", !hit); any = any || hit;
    }
    g.classList.toggle("hidden", !any);
  }
  for (const s of document.querySelectorAll("section")) s.classList.toggle("hidden", !s.querySelector(".group:not(.hidden)"));
});
</script>
</body>
</html>`;
}

module.exports = { renderEndpoints, GENERAL };
