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

  assert.equal(store.players.get("2001").lane, ""); // now a sub
  assert.equal(store.players.get("2002").lane, "mid");

  const starters = store.players.byTeam(team.id).filter(p => p.lane);
  assert.equal(starters.length, 1);

  store.players.setLineup(team.id, "mid", null); // clear the slot
  assert.equal(store.players.get("2002").lane, "");
});

test("lineup: clearing one lane leaves other lanes untouched", () => {
  const team = store.teams.save({ name: "Nova", short: "NOVA" });
  store.players.upsert("3001", { name: "A", team_id: team.id });
  store.players.upsert("3002", { name: "B", team_id: team.id });
  store.players.setLineup(team.id, "exp", "3001");
  store.players.setLineup(team.id, "gold", "3002");
  store.players.setLineup(team.id, "exp", null); // only exp cleared
  assert.equal(store.players.get("3001").lane, "");
  assert.equal(store.players.get("3002").lane, "gold");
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
