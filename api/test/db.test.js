// Unit tests for the SQLite layer (db.js). Run with: npm test
// Uses a throwaway database file so it never touches the real data.db.
const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("os");
const path = require("path");
const fs = require("fs");

// Point db.js at a fresh temp database BEFORE requiring it
const DB = path.join(os.tmpdir(), `mlbb-test-${process.pid}-${Date.now()}.db`);
process.env.DB_FILE = DB;
const store = require("../db");

test.after(() => {
  for (const ext of ["", "-wal", "-shm"]) fs.rmSync(DB + ext, { force: true });
});

test("teams: save, byShort, player count", () => {
  const t = store.teams.save({ name: "Leon Esports", short: "LEON" });
  assert.equal(t.short, "LEON");
  assert.equal(store.teams.byShort("leon").id, t.id); // short is case-insensitive
  assert.equal(store.teams.list().find(x => x.id === t.id).players, 0);
});

test("players: upsert only changes given fields", () => {
  const team = store.teams.save({ name: "Aurora", short: "AUR" });
  store.players.upsert("1001", { name: "Ace", team_id: team.id, lane: "mid" });
  store.players.upsert("1001", { lane: "exp" }); // name/team must survive
  const p = store.players.get("1001");
  assert.equal(p.name, "Ace");
  assert.equal(p.team_id, team.id);
  assert.equal(p.lane, "exp");
});

test("lineup: a lane is unique per team; replaced player becomes a sub", () => {
  const team = store.teams.save({ name: "Inferno", short: "INF" });
  for (const g of ["2001", "2002", "2003"]) store.players.upsert(g, { name: "P" + g, team_id: team.id });

  store.players.setLineup(team.id, "mid", "2001");
  store.players.setLineup(team.id, "mid", "2002"); // bumps 2001 off mid

  assert.equal(store.players.get("2001").sub, 1); // now a sub, keeps the lane
  assert.equal(store.players.get("2001").lane, "mid");
  assert.equal(store.players.get("2002").lane, "mid");
  assert.equal(store.players.get("2002").sub, 0);

  const starters = store.players.byTeam(team.id).filter(p => p.lane && !p.sub);
  assert.equal(starters.length, 1);

  store.players.setLineup(team.id, "mid", null); // clear the slot
  assert.equal(store.players.get("2002").sub, 1);
  assert.equal(store.players.get("2002").lane, "mid");
});

test("lineup: clearing one lane leaves other lanes untouched", () => {
  const team = store.teams.save({ name: "Nova", short: "NOVA" });
  store.players.upsert("3001", { name: "A", team_id: team.id });
  store.players.upsert("3002", { name: "B", team_id: team.id });
  store.players.setLineup(team.id, "exp", "3001");
  store.players.setLineup(team.id, "gold", "3002");
  store.players.setLineup(team.id, "exp", null); // only exp cleared
  assert.equal(store.players.get("3001").sub, 1);
  assert.equal(store.players.get("3002").lane, "gold");
  assert.equal(store.players.get("3002").sub, 0);
});

test("tournaments: first is active, switching and deleting keep exactly one active", () => {
  const a = store.tournaments.save({ name: "Cup A", bo: 3, match: "", game: "", title: "", accent: "#111111" });
  assert.equal(store.tournaments.getActive().id, a.id); // first one auto-active

  const b = store.tournaments.save({ name: "Cup B", bo: 5, match: "", game: "", title: "", accent: "#222222" });
  assert.equal(b.active, 0);

  store.tournaments.setActive(b.id);
  assert.equal(store.tournaments.getActive().id, b.id);

  store.tournaments.remove(b.id); // removing the active one promotes another
  assert.ok(store.tournaments.getActive(), "there is still an active tournament");
  assert.notEqual(store.tournaments.getActive().id, b.id);
});

test("subs can have a lane; a sub made starter bumps the old starter to sub", () => {
  const team = store.teams.save({ name: "Bench", short: "BNCH" });
  store.players.place("4001", { name: "A", team_id: team.id, lane: "roam", sub: 0 });
  store.players.place("4002", { name: "B", team_id: team.id, lane: "roam", sub: 1 }); // a sub claims nothing
  assert.equal(store.players.get("4001").sub, 0);
  assert.equal(store.players.get("4002").lane, "roam");

  store.players.place("4002", { sub: 0 });
  assert.equal(store.players.get("4001").sub, 1);
  assert.equal(store.players.get("4001").lane, "roam");
  assert.equal(store.players.get("4002").sub, 0);
});

test("a starter moved to another starter's lane swaps lanes with them", () => {
  const team = store.teams.save({ name: "Swap", short: "SWP" });
  store.players.place("5001", { team_id: team.id, lane: "exp", sub: 0 });
  store.players.place("5002", { team_id: team.id, lane: "mid", sub: 0 });
  store.players.setLineup(team.id, "mid", "5001");
  assert.deepEqual([store.players.get("5001").lane, store.players.get("5001").sub], ["mid", 0]);
  assert.deepEqual([store.players.get("5002").lane, store.players.get("5002").sub], ["exp", 0]);
  store.players.place("5002", { lane: "mid" }); // e.g. a lane fixed on the Live page
  assert.equal(store.players.get("5001").lane, "exp");
  assert.equal(store.players.byTeam(team.id).filter(p => !p.sub).length, 2);
});

test("import: the file's starters win whatever the row order; empty cells keep values", () => {
  const team = store.teams.save({ name: "Import Squad", short: "IMP" });
  store.players.place("5001", { name: "Old", team_id: team.id, lane: "exp", sub: 0 });
  store.players.place("5002", { name: "Keep", team_id: team.id, lane: "mid", sub: 0 });
  const twice = store.players.importRows(team.id, [
    { game_id: "5003", name: "New", lane: "exp", sub: 0 },   // takes exp from 5001
    { game_id: "5002", name: "Keep" },                        // no lane / role: stays mid starter
    { game_id: "5004", name: "Two", lane: "exp", sub: 0 },   // exp named twice: becomes a sub
    { game_id: "5005", name: "Bench", lane: "gold", sub: 1 },
  ]);
  assert.deepEqual(twice, ["exp"]);
  const by = Object.fromEntries(store.players.byTeam(team.id).map(p => [p.game_id, p]));
  assert.equal(by["5003"].sub, 0); assert.equal(by["5003"].lane, "exp");
  assert.equal(by["5001"].sub, 1); assert.equal(by["5001"].lane, "exp"); // bumped, keeps lane
  assert.equal(by["5002"].sub, 0); assert.equal(by["5002"].lane, "mid");
  assert.equal(by["5004"].sub, 1);
  assert.equal(by["5005"].sub, 1); assert.equal(by["5005"].lane, "gold");
});

test("import: an empty name keeps the player's name", () => {
  const team = store.teams.save({ name: "Names", short: "NMS" });
  store.players.upsert("6001", { name: "Kept", team_id: team.id });
  store.players.importRows(team.id, [{ game_id: "6001", name: "" }, { game_id: "6002", name: "" }]);
  assert.equal(store.players.get("6001").name, "Kept");
  assert.equal(store.players.get("6002").name, ""); // a new player may come without a name
  assert.equal(store.players.get("6002").team_id, team.id);
});
