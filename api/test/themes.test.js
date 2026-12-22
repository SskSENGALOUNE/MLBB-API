// Event themes: table + migration, which tournament uses which theme, what the overlays get.
// Throwaway database, never the real data.db.
const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("os");
const path = require("path");
const fs = require("fs");

const DB = path.join(os.tmpdir(), `mlbb-themes-${process.pid}-${Date.now()}.db`);
process.env.DB_FILE = DB;
const store = require("../db");
const { cleanTheme, themeVars, fontsUrl } = require("../src/themes");
test.after(() => { for (const ext of ["", "-wal", "-shm"]) fs.rmSync(DB + ext, { force: true }); });

const T = { bo: 3, match: "", game: "", title: "", accent: "#e30613", record: 1, category: "men" };

test("a first theme exists with nothing set, and new tournaments get it", () => {
  const [first] = store.themes.list();
  assert.equal(first.name, "Default");
  assert.deepEqual([first.primary_color, first.secondary_color, first.font_head, first.font_body], ["", "", "", ""]);
  const t = store.tournaments.save({ ...T, name: "Cup" });
  assert.equal(t.theme_id, first.id);
});

test("a tournament keeps its theme unless another known one is given", () => {
  const other = store.themes.save({ name: "Next", primary_color: "#00aa55", secondary_color: "", font_head: "Teko", font_body: "" });
  const t = store.tournaments.save({ ...T, name: "Cup 2" });
  assert.equal(store.tournaments.save({ ...T, id: t.id, name: "Cup 2", theme_id: other.id }).theme_id, other.id);
  assert.equal(store.tournaments.save({ ...T, id: t.id, name: "Cup 2" }).theme_id, other.id);          // not given
  assert.equal(store.tournaments.save({ ...T, id: t.id, name: "Cup 2", theme_id: 999 }).theme_id, other.id); // unknown
  assert.equal(store.themes.remove(other.id), 0); // in use
  store.tournaments.save({ ...T, id: t.id, name: "Cup 2", theme_id: store.themes.list()[0].id });
  assert.equal(store.themes.remove(other.id), 1);
  assert.equal(store.themes.remove(store.themes.list()[0].id), 0); // used, and the last one
});

test("the first theme is locked; a theme keeps its previous version; a division switches theme", () => {
  const [first] = store.themes.list();
  assert.equal(first.locked, 1);
  const th = store.themes.save({ name: "Event", primary_color: "#112233", secondary_color: "", font_head: "", font_body: "" });
  assert.equal(th.locked, 0);
  assert.equal(th.has_previous, 0);
  assert.equal(store.themes.previous(th.id), null);
  store.themes.setPrevious(th.id, { name: "Event", primary_color: "#445566" });
  assert.equal(store.themes.get(th.id).has_previous, 1);
  assert.deepEqual(store.themes.previous(th.id), { name: "Event", primary_color: "#445566" });
  const t = store.tournaments.save({ ...T, name: "Cup 3" });
  assert.equal(store.tournaments.setTheme(t.id, th.id), 1);
  assert.equal(store.tournaments.get(t.id).theme_id, th.id);
  store.tournaments.setTheme(t.id, first.id);
});

test("an empty theme gives the overlays no variables: they keep their own look", () => {
  const v = themeVars({ id: 1, name: "Default", primary_color: "", secondary_color: "", font_head: "", font_body: "" });
  assert.deepEqual(v.vars, {});
  assert.equal(v.fonts_url, null);
});

test("colours, fonts and background become CSS variables", () => {
  const v = themeVars({ primary_color: "#e30613", secondary_color: "#00aaff", font_head: "Bebas Neue", font_body: "Oswald" }, { background: "/images/themes/theme-1-bg.jpg?v=1" });
  assert.equal(v.vars["--t-primary"], "#e30613");
  assert.equal(v.vars["--t-primary-rgb"], "227, 6, 19");
  assert.equal(v.vars["--t-second-rgb"], "0, 170, 255");
  assert.match(v.vars["--t-primary-soft"], /^#[0-9a-f]{6}$/);
  assert.match(v.vars["--t-second-deep"], /^#[0-9a-f]{6}$/);
  assert.equal(v.vars["--t-font-head"], '"Bebas Neue"');
  // the MVP card's light veil (default 30 %) over the photo; the stats scenes get fade_stats
  assert.equal(v.vars["--t-bg"], 'linear-gradient(rgba(238, 242, 247, 0.3), rgba(238, 242, 247, 0.3)), url("/images/themes/theme-1-bg.jpg?v=1")');
  assert.deepEqual([v.fade_stats, v.fade_mvp], [60, 30]);
  const faded = themeVars({ fade_stats: 0, fade_mvp: 75 }, { background: "/b.jpg" });
  assert.deepEqual([faded.fade_stats, faded.fade_mvp], [0, 75]);
  assert.match(faded.vars["--t-bg"], /0\.75\)\), url\("\/b\.jpg"\)$/);
  assert.equal(v.fonts_url, "https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Oswald:wght@400;500;600;700&display=swap");
});

test("the form is cleaned: unknown fonts and bad colours are dropped", () => {
  assert.deepEqual(cleanTheme({ name: "  X ", primary_color: "red", secondary_color: "#ABCDEF", font_head: "Comic Sans", font_body: "Kanit" }),
    { name: "X", primary_color: "", secondary_color: "#abcdef", font_head: "", font_body: "Kanit", fade_stats: 60, fade_mvp: 30 });
  // fades: 0-90 %, in steps of 5; from the query string too
  const f = cleanTheme({ name: "Y", fade_stats: "42", fade_mvp: 200 });
  assert.deepEqual([f.fade_stats, f.fade_mvp], [40, 90]);
  assert.deepEqual([cleanTheme({ fade_stats: -5 }).fade_stats, cleanTheme({ fade_stats: "x" }).fade_stats], [0, 60]);
  assert.equal(fontsUrl(["Nope"]), null);
});
