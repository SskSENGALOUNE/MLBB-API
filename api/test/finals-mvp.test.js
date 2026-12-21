// Finals MVP + moving games between rounds. Throwaway database, never the real data.db.
const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("os");
const path = require("path");
const fs = require("fs");

const DB = path.join(os.tmpdir(), `mlbb-finals-${process.pid}-${Date.now()}.db`);
process.env.DB_FILE = DB;
const store = require("../db");
test.after(() => { for (const ext of ["", "-wal", "-shm"]) fs.rmSync(DB + ext, { force: true }); });

// A small stand-in for the server's aggregateRecords: the games (newest first) and player photos
function aggregateRecords(tid, round) {
  const games = new Map();
  for (const r of store.records.rows(tid, round)) {
    const g = games.get(r.battle_id) || { battle_id: r.battle_id, round_name: r.round_name, created_at: r.created_at, teams: [] };
    games.set(r.battle_id, g);
    let t = g.teams.find(x => x.campid === r.campid);
    if (!t) g.teams.push(t = { campid: r.campid, short: r.team_short, win: r.win, players: [] });
    t.players.push({ game_id: r.game_id, name: r.player_name, lane: r.lane, kills: r.kills, deaths: r.deaths, assists: r.assists, damage: r.damage, mvp: !!r.mvp });
  }
  return { games: [...games.values()].reverse(), teams: [], players: [] };
}
const settings = {};
const overlay = require("../src/statsOverlay")({
  store, aggregateRecords, getTeamLogo: () => "", tournamentLogoUrl: () => "",
  getSettings: () => settings, saveSettings() {}, defaultAccent: "#e30613"
});

const tid = store.tournaments.save({ name: "Cup", bo: 3, match: "", game: "", title: "", accent: "#e30613", record: 1, category: "men" }).id;
const final = store.rounds.list().find(r => r.name === "Final") || store.rounds.save({ name: "Final", title: "FINAL", bo: 3 });
const grand = store.rounds.list().find(r => r.name === "Grand Final") || store.rounds.save({ name: "Grand Final", title: "GRAND FINAL", bo: 5 });

// p: [id, kills, deaths, assists, mvp] for each side; the first side wins when aWins
const play = (id, a, pa, b, pb, aWins) => store.records.saveGame(tid, id, { round_id: final.id, round_name: "Final" }, [
  { campid: 1, team_short: a, game_id: pa[0], player_name: pa[0], kills: pa[1], deaths: pa[2], assists: pa[3], mvp: pa[4], damage: 1000, tp: 50, lane: "mid", win: aWins },
  { campid: 2, team_short: b, game_id: pb[0], player_name: pb[0], kills: pb[1], deaths: pb[2], assists: pb[3], mvp: pb[4], damage: 1000, tp: 50, lane: "mid", win: !aWins }
]);
play("100001", "AAA", ["1", 9, 1, 0, 1], "CCC", ["3", 0, 9, 0, 1], true);  // semi-final, same round name
play("100002", "AAA", ["1", 5, 1, 5, 1], "BBB", ["2", 9, 1, 9, 1], true);
play("100003", "BBB", ["2", 9, 1, 9, 1], "AAA", ["1", 1, 2, 1, 1], true);
play("100004", "AAA", ["1", 4, 0, 2, 1], "BBB", ["2", 1, 4, 1, 1], true);

test("a series is only the games those two teams played against each other", () => {
  const f = overlay.finals(tid, "Final", []);
  assert.deepEqual(f.matches.map(m => m.games), [3, 1]); // latest match first
  assert.deepEqual(f.series.teams, ["AAA", "BBB"]);      // the winner first
  assert.deepEqual(f.series.wins, [2, 1]);
});

test("winning side is suggested first and an MVP in a lost game doesn't count", () => {
  const [first, second] = overlay.finals(tid, "Final", ["BBB", "AAA"]).series.players;
  assert.equal(first.game_id, "1");   // the loser has the better KDA
  assert.equal(first.mvp, 2);
  assert.equal(second.mvp, 1);
  assert.equal(first.kda_line, "10/3/8"); // the semi-final's 9 kills are not in it
});

test("the card needs a player of that series", () => {
  const cfg = { scene: "fmvp", tournament_id: tid, round: "Final", teams: ["AAA", "BBB"] };
  assert.throws(() => overlay.cleanCfg(cfg));
  assert.throws(() => overlay.resolve(overlay.cleanCfg({ ...cfg, game_id: "3" })));
  const v = overlay.resolve(overlay.cleanCfg({ ...cfg, game_id: "1" }));
  assert.equal(v.player.kda, "6.00");
  assert.deepEqual(v.games.map(g => g.win), [true, false, true]);
});

test("moving games to another round", () => {
  assert.equal(store.records.setGamesRound(tid, ["100002", "100003", "100004"], grand.id), 3);
  assert.equal(store.records.setGamesRound(tid + 99, ["100001"], grand.id), 0); // another tournament's game
  assert.equal(store.records.setGamesRound(tid, ["100001"], 9999), 0);          // unknown round
  assert.deepEqual(overlay.finals(tid, "Grand Final", []).matches.map(m => m.games), [3]);
  assert.deepEqual(overlay.finals(tid, "Final", []).matches.map(m => m.games), [1]);
  assert.equal(store.records.setGamesRound(tid, ["100001"], null), 1);
  assert.deepEqual(store.records.roundNames(tid), ["Grand Final"]);
});

test("the same two teams in two rounds are two matches when All rounds is chosen", () => {
  assert.equal(store.records.setGamesRound(tid, ["100002"], final.id), 1);
  const f = overlay.finals(tid, "", ["AAA", "BBB"]);
  assert.deepEqual([f.series.round, f.series.games.length], ["Grand Final", 2]); // the latest one
  assert.deepEqual(overlay.finals(tid, "", ["AAA", "BBB"], "Final").series.wins, [1, 0]);
  const cfg = { scene: "fmvp", tournament_id: tid, round: "", teams: ["AAA", "BBB"], game_id: "1" };
  assert.equal(overlay.resolve(overlay.cleanCfg(cfg)).series.games, 2); // a preset saved before this
  const v = overlay.resolve(overlay.cleanCfg({ ...cfg, match_round: "Final" }));
  assert.deepEqual([v.round, v.series.games], ["Final", 1]);
  assert.equal(store.records.setGamesRound(tid, ["100002"], grand.id), 1);
});

test("a deleted game is remembered until it is recorded by hand again", () => {
  assert.equal(store.records.wasDeleted("100004"), false);
  assert.equal(store.records.removeGame(tid + 99, "100004"), 0); // not this tournament's game
  assert.equal(store.records.wasDeleted("100004"), false);
  assert.equal(store.records.removeGame(tid, "100004"), 2);
  assert.equal(store.records.wasDeleted("100004"), true);
  assert.equal(store.records.recordedIn("100004"), null);
  play("100004", "AAA", ["1", 4, 0, 2, 1], "BBB", ["2", 1, 4, 1, 1], true);
  assert.equal(store.records.wasDeleted("100004"), false);
  assert.equal(store.records.recordedIn("100004"), tid);
});
