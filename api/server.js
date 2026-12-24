const express = require("express");
const axios = require("axios");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { Jimp, HorizontalAlign, VerticalAlign } = require("jimp");


const equipNames = require("./equipNames");
const heroNames = require("./heroNames");
const heroName = id => heroNames[Number(id)] || (id ? `Hero ${id}` : "");
const app = express();

// Settings and secrets come from api/.env (not committed; copy .env.example to start).
// Values already set in the real environment win, e.g. PORT=3100 npm start
try {
  process.loadEnvFile(path.join(__dirname, ".env"));
} catch (err) {
  if (err.code !== "ENOENT") throw err;
}

const { buildXlsx, readXlsx, zip } = require("./xlsx");
const { mountEvents, listEvents } = require("./events");
const { renderEndpoints } = require("./src/endpoints");
const store = require("./db"); // SQLite: users, registered teams and players (after .env, which may set DB_FILE)

const AUTHKEY = process.env.MLBB_AUTHKEY;
if (!AUTHKEY) {
  console.error("MLBB_AUTHKEY is missing. Copy .env.example to .env in the api folder and put the authkey in it.");
  process.exit(1);
}
const PORT = Number(process.env.PORT) || 3000;
const API_BASE = process.env.MLBB_API_BASE || "https://esportsdata-sg.mobilelegends.com";

// Image path/URL helpers (see src/images.js). Kept under the same names used below.
const {
  getHeroImage, playerPhotoPath, getPlayerImage, getItemImage, getSpellImage,
  teamLogoPath, getTeamLogo, tournamentLogoPath, tournamentLogoUrl,
  THEME_DIR, themeFilePath, themePrevPath, themeFileUrl,
  PLAYER_DIR, TEAM_DIR, LOGO_DIR, EVENT_LOGO
} = require("./src/images")({ root: __dirname, port: PORT, host: process.env.PUBLIC_BASE_URL });
const { FONTS, LAO_FONTS, DEFAULT_FONTS, cleanTheme, themeVars } = require("./src/themes");
// Only re-check which battle is latest every few seconds, so each vMix poll costs one API call instead of two
const BATTLE_LIST_TTL = 5000;

let currentDataId = 0;
let cachedBattleId = null;
let cachedBattleIdAt = 0;
// Last good responses, served again when the API errors (e.g. 10012 "request fast") so graphics don't go blank
let lastVmixData = null;
let lastVmixDataAt = 0;
let lastPostData = null;
// What the admin page shows; updated on every /vmix-data poll
let liveStatus = {};

// Settings changed from the admin page, kept in settings.json so they survive a restart
const SETTINGS_FILE = path.join(__dirname, "settings.json");
// teams: display names per side (campid 1 = blue, 2 = red); empty means use the registered / API team
// players: legacy per Game ID lanes; moved into the database (players table) on first start
const DEFAULT_SETTINGS = {
  judgeId: "76751172",
  teams: { 1: { name: "", short: "" }, 2: { name: "", short: "" } },
  players: {},
  // Last judge IDs that passed the check in /admin, newest first, for one-click switching
  recentJudges: [],
  // Accent colour shared by the draft / end-match / MVP overlays, set from /admin (HEX)
  theme: { accent: "#f2b155" },
  // Tournament / event name shown on the draft overlay header, set from /admin
  eventName: "",
  // Series info shown on end-match / MVP overlays (bo = best-of, title = e.g. GRAND FINAL), set from /admin
  matchInfo: { bo: 0, match: "", game: "", title: "" },
  // The round picked on the Live page: which round (id, from the rounds table) + the current match/game number
  round: { id: null, match: "", game: "" },
  // Series score keyed by team short (e.g. { NM: 2, WW: 1 }), set on the Live page; follows the team across side swaps
  scores: {}
};
const MAX_RECENT_JUDGES = 5;

// Pick slots in the Draft pick PSD, in order (left to right for the blue side, mirrored for red)
const LANES = ["exp", "jungle", "mid", "roam", "gold"];
// Twice the 151x301 pick slot in the PSD, so photos stay sharp
const PLAYER_PHOTO_SIZE = { w: 302, h: 602 };

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")) };
  } catch (err) {
    if (err.code !== "ENOENT") console.error("Could not read settings.json, using defaults:", err.message);
    return { ...DEFAULT_SETTINGS };
  }
}

let settings = loadSettings();

function saveSettings() {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

const imported = store.importLegacyLanes(settings.players);
if (imported) console.log(`Moved ${imported} player lane(s) from settings.json into the database`);

// Lane of a Game ID as registered in the database ('' when not set)
const playerLane = roleid => store.players.lane(roleid);

// Which team to show for a side, in order:
//   1. the name typed for that side in /admin (a manual override)
//   2. the registered team most of that side's players belong to (follows the team when sides swap)
//   3. the in-game team name from the API
// `roleids` are the Game IDs of the players on that side.
function displayTeam(campid, apiName, apiShort, roleids = []) {
  const out = buildTeam(campid, apiName, apiShort, roleids);
  out.score = Number(settings.scores?.[out.short]) || 0; // series score keyed by team short, so it follows the team on a side swap
  return out;
}
function buildTeam(campid, apiName, apiShort, roleids = []) {
  const custom = settings.teams?.[campid] || {};
  if (custom.name || custom.short) {
    const registered = custom.short ? store.teams.byShort(custom.short) : null;
    return {
      // the registry's name first: the Live page saves a copy of the name when a side is picked, and a
      // team renamed on the Teams page afterwards must show its new name without picking it again
      name: registered?.name || custom.name || apiName || `Camp ${campid}`,
      short: custom.short || apiShort || "",
      logo: getTeamLogo(registered || custom.short),
      source: "manual"
    };
  }
  const detected = store.teams.detect(roleids);
  if (detected) return { name: detected.name, short: detected.short, logo: getTeamLogo(detected), source: "registered" };
  return {
    name: apiName || `Camp ${campid}`,
    short: apiShort || "",
    logo: getTeamLogo(apiShort || apiName),
    source: "api"
  };
}

function apiError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function fetchBattleList(judgeId) {
  const judgeRes = await axios.post(`${API_BASE}/battlelist/judge?authkey=${AUTHKEY}&judgeid=${judgeId}`);
  return judgeRes.data;
}

async function getLatestBattleId() {
  if (cachedBattleId && Date.now() - cachedBattleIdAt < BATTLE_LIST_TTL) return cachedBattleId;

  const { code, message, result } = await fetchBattleList(settings.judgeId);

  if (code === 0 && Array.isArray(result) && result.length > 0) {
    const battleId = result[0].battleid;
    if (battleId !== cachedBattleId) currentDataId = 0; // dataid belongs to a single battle
    cachedBattleId = battleId;
    cachedBattleIdAt = Date.now();
    return battleId;
  }
  // Rate limited or other API error: keep using the battle we already know
  if (cachedBattleId) return cachedBattleId;
  if (code === 0) throw apiError("No battles found", 404);
  throw apiError(`MLBB API error ${code}: ${message}`, 503);
}

// Serve local hero images
app.use('/images', express.static(path.join(__dirname, 'images')));

// ---------- tournaments: one active row feeds every overlay ----------
const DEFAULT_TOURNAMENT = { id: 0, name: "", bo: 0, match: "", game: "", title: "", accent: "#f2b155" };
// The active tournament, or sensible defaults when none exists yet
function activeTournament() {
  return store.tournaments.getActive() || DEFAULT_TOURNAMENT;
}

// The round picked on the Live page (bo + title come from here), or null when none is selected
function currentRound() {
  const id = settings.round?.id;
  return id ? (store.rounds.get(id) || null) : null;
}

// Series info the overlays show: best-of + title from the selected round (falling back to the
// active tournament's legacy fields), with the match/game counters set live from the Live page.
function matchInfo() {
  const r = currentRound();
  const t = activeTournament();
  return {
    bo: r ? r.bo : t.bo,
    title: r ? r.title : t.title,
    round: r ? r.name : "",
    match: settings.round?.match || t.match || "",
    game: settings.round?.game || t.game || "",
    caster: settings.caster || "" // the casters' names, typed on the Live page (in-game HUD)
  };
}

// Save every player's line from one finished game, when the active tournament has recording on.
// Safe to call repeatedly: the same game (battle id) is only stored once. Never throws.
// A game an admin deleted stays deleted unless byHand (the Record buttons).
function recordFinishedGame(battleId, rawPlayers, winCamp, camps, gameTime = 0, byHand = false) {
  try {
    const tour = activeTournament();
    if (!tour?.id || !tour.record) return { skipped: "off" };
    if (!byHand && store.records.wasDeleted(battleId)) return { skipped: "deleted", inserted: 0 };

    const mi = matchInfo();

    // A game is stored in one tournament only. If it is already recorded anywhere (e.g. it was
    // moved to another tournament), only backfill its bans there and never record it again.
    const heldBy = store.records.recordedIn(battleId);

    // Banned heroes of this game: each camp carries its 5 bans and their global order.
    // Saved even for a game already recorded, so older games can be backfilled with bans.
    const bans = [];
    for (const camp of camps) {
      const list = camp.ban_hero_list || [];
      const order = camp.ban_hero_order || [];
      list.forEach((heroId, idx) => {
        if (heroId) bans.push({ campid: camp.campid, hero_id: heroId, ban_order: order[idx] ?? idx });
      });
    }
    // Already recorded: only backfill bans it may be missing
    if (heldBy != null) {
      if (bans.length) store.records.saveBans(battleId, bans);
      return { duplicate: true, inserted: 0, tournament_id: heldBy };
    }
    const rows = [];
    for (const camp of camps) {
      const campPlayers = rawPlayers.filter(p => p.campid === camp.campid);
      const team = displayTeam(camp.campid, camp.team_name, camp.team_simple_name, campPlayers.map(p => p.roleid));
      for (const p of campPlayers) {
        rows.push({
          campid: camp.campid,
          team_short: team.short || "",
          team_name: team.name || "",
          game_id: p.roleid,
          player_name: p.name || "",
          hero_id: p.heroid || 0,
          lane: playerLane(p.roleid) || seatLaneFor(p.roleid) || "",
          kills: p.kill_num || 0,
          deaths: p.dead_num || 0,
          assists: p.assist_num || 0,
          gold: p.total_money || 0,
          damage: p.total_damage || 0,
          tp: p.offered_rate ?? null,
          level: p.level || 0,
          mvp: !!p.mvp,
          win: camp.campid === winCamp
        });
      }
    }
    const inserted = store.records.saveGame(tour.id, battleId, { round_id: settings.round?.id || null, round_name: mi.round, match_no: mi.match, game_no: mi.game, game_time: gameTime }, rows);
    if (bans.length) store.records.saveBans(battleId, bans);
    if (inserted) console.log(`Recorded game ${battleId}: ${inserted} player rows (tournament ${tour.id})`);
    // Auto-update player names in registry if the in-game name has changed
    for (const p of rawPlayers) {
      if (!p.roleid || !p.name || p.judger) continue;
      const reg = store.players.get(String(p.roleid));
      if (reg && reg.name !== p.name) {
        store.players.upsert(String(p.roleid), { name: p.name });
        console.log(`Auto-updated name: ${reg.name} → ${p.name} (ID ${p.roleid})`);
      }
    }
    return { inserted };
  } catch (err) {
    console.error("recordFinishedGame error:", err.message);
    return { error: err.message };
  }
}

// One-time: seed the first tournament from the legacy settings.json fields and the old event.png
function migrateTournaments() {
  if (store.tournaments.count() > 0) return;
  const mi = settings.matchInfo || {};
  const t = store.tournaments.save({
    name: settings.eventName || "",
    bo: Number(mi.bo) || 0, match: mi.match || "", game: mi.game || "", title: mi.title || "",
    accent: /^#[0-9a-fA-F]{6}$/.test(settings.theme?.accent || "") ? settings.theme.accent : "#f2b155"
  });
  store.tournaments.setActive(t.id);
  // Carry the old single event logo over to the new per-tournament path
  try { if (fs.existsSync(EVENT_LOGO)) fs.copyFileSync(EVENT_LOGO, tournamentLogoPath(t.id)); } catch {}
  console.log(`Seeded tournament #${t.id} from settings.json`);
}
migrateTournaments();

// `team` is a registered team ({ id, short }) or a short name
// 8634 -> "8.6K", 950 -> "950"
function formatGold(n) {
  // camp.total_money is already shortened upstream (e.g. "16.1k"); Number() of that is NaN
  if (typeof n === "string" && /^\d+(\.\d+)?k$/i.test(n)) return n.toUpperCase();
  const v = Number(n) || 0;
  return v >= 1000 ? `${(v / 1000).toFixed(1)}K` : String(v);
}

// One entry per pick slot (EXP, Jungle, Mid, Roam, Gold). Players without a lane, or whose lane
// another player already has, fill the remaining slots in seat order
function laneSlots(players) {
  const slots = LANES.map(lane => players.find(p => p.lane === lane) || null);
  const rest = players.filter(p => !slots.includes(p)).sort((a, b) => (a.pos || 0) - (b.pos || 0));
  return slots.map((p, i) => ({ slot_lane: LANES[i], ...(p || rest.shift() || {}) }));
}

// Trim the full /vmix-data response down to only the fields the overlays use.
// Returned by /vmix-data?slim=1 so vMix sees a small, flat, predictable table.
// view: "ingame" = scoreboard only (no draft), "draft" = pick/ban only (no player stats),
// anything else = both.
function buildSlimVmix(data, picks, bans, view) {
  const d = data || {};
  const gt = Number(d.game_time) || 0;
  const game_time = `${String(Math.floor(gt / 60)).padStart(2, '0')}:${String(gt % 60).padStart(2, '0')}`;

  const teams = (d.camp_list || []).map(camp => ({
    campid: camp.campid,
    name: camp.team_name || "",
    short: camp.team_simple_name || "",
    series_score: camp.series_score || 0,
    logo: camp.team_logo || "",
    kills: camp.score ?? 0,
    money: camp.total_money ?? "0",
    tower: camp.kill_tower ?? 0,
    tortoise: camp.kill_tortoise ?? 0,
    lord: camp.kill_lord ?? 0,
    // One entry per lane slot (EXP, Jungle, Mid, Roam, Gold), always 5
    players: (camp.lane_slots || []).map(p => ({
      lane: p.slot_lane,
      name: p.name || "",
      hero_id: p.heroid || 0,
      image: p.slot_image || "",       // hero if picked, else player photo
      hero_image: p.pick_image || "",
      player_image: p.player_image || "",
      ban_image: p.ban_image || "",
      ban_hero_id: p.ban_heroid || 0,
      kill: p.kill_num ?? 0,
      death: p.dead_num ?? 0,
      assist: p.assist_num ?? 0,
      items: p.equip_names || [],
      item_ids: Array.isArray(p.equip_list) ? p.equip_list : [],
      gold: p.gold ?? p.total_money ?? 0, // the player's gold so far (live data calls it gold)
      // for the LWC in-game player panels: seat (the game's own list is in seat order), level,
      // dead + seconds to revive, ultimate / battle spell cooldowns in seconds (0 = ready)
      pos: p.pos || 0,
      level: p.level || 0,
      dead: !!p.dead,
      revive: p.revive_left_time || 0,
      ult_cd: p.major_left_time || 0,
      spell_cd: p.skill_left_time || 0,
      spell_image: p.skillid ? getSpellImage(p.skillid) : "",
      picking: !!p.picking,
      banning: !!p.banning
    }))
  }));

  const draft = {
    picks: (picks || []).map(p => ({
      order: p.pick_order,
      hero_id: p.hero_id,
      image: getHeroImage(p.hero_id, 'pick'),
      player: p.player_name,
      team: p.team,
      lane: p.lane
    })),
    bans: (bans || []).map(b => ({
      order: b.ban_order,
      hero_id: b.hero_id,
      image: getHeroImage(b.hero_id, 'ban'),
      team: b.team
    }))
  };

  // /ingame — scoreboard + players only (drop the draft block)
  if (view === "ingame") {
    // Center fields, pre-computed so vMix can bind them directly (left = camp 1, right = camp 2)
    const camp = id => (d.camp_list || []).find(c => c.campid === id) || {};
    const killsOf = c => (c.lane_slots || []).reduce((sum, p) => sum + (p.kill_num || 0), 0);
    const c1 = camp(1), c2 = camp(2);
    const center = {
      score: { left: c1.series_score || 0, right: c2.series_score || 0 },
      kills: { left: killsOf(c1), right: killsOf(c2) },
      gold: { left: c1.total_money ?? "0", right: c2.total_money ?? "0" }
    };
    const objectives = {
      left_turtle: c1.kill_tortoise ?? 0,
      left_lord: c1.kill_lord ?? 0,
      left_tower: c1.kill_tower ?? 0,
      right_turtle: c2.kill_tortoise ?? 0,
      right_lord: c2.kill_lord ?? 0,
      right_tower: c2.kill_tower ?? 0
    };
    const teamsWithMeta = teams.map(t => ({ ...t, state: d.state || "", game_time, roomname: d.roomname || "" }));
    // match_info: round / match / best-of from the Live page, for the in-game HUD
    // seconds until the turtle / lord (re)spawns, 0 = up or not coming (LWC in-game HUD)
    const spawn = { turtle_spawn: d.tortoise_left_time || 0, lord_spawn: d.lord_left_time || 0 };
    // item_build: the ITEM BUILD panel switched on from the Live page (LWC in-game HUD)
    return { state: d.state || "", game_time, roomname: d.roomname || "", ...center, ...objectives, ...spawn, item_build: !!settings.item_build, teams: teamsWithMeta, match_info: matchInfo() };
  }
  // /ingamev2 — flat data for vMix (left = camp 1, right = camp 2), no nested arrays
  if (view === "ingamev2") {
    const c = id => (d.camp_list || []).find(c => c.campid === id) || {};
    const kills = camp => (camp.lane_slots || []).reduce((s, p) => s + (p.kill_num || 0), 0);
    const c1 = c(1), c2 = c(2);
    return {
      state: d.state || "",
      game_time,
      roomname: d.roomname || "",
      left_name:   c1.team_name        || "",
      left_short:  c1.team_simple_name || "",
      left_logo:   c1.team_logo        || "",
      left_score:  c1.series_score     ?? 0,
      left_kills:  kills(c1),
      left_gold:   formatGold(c1.total_money),
      left_turtle: c1.kill_tortoise    ?? 0,
      left_lord:   c1.kill_lord        ?? 0,
      left_tower:  c1.kill_tower       ?? 0,
      right_name:  c2.team_name        || "",
      right_short: c2.team_simple_name || "",
      right_logo:  c2.team_logo        || "",
      right_score: c2.series_score     ?? 0,
      right_kills: kills(c2),
      right_gold:  formatGold(c2.total_money),
      right_turtle: c2.kill_tortoise   ?? 0,
      right_lord:  c2.kill_lord        ?? 0,
      right_tower: c2.kill_tower       ?? 0
    };
  }
  // /draft — pick/ban only (drop per-player stats). Also carries what /draft-overlay needs:
  // the countdown, whose turn it is, each team's 5 pick slots and its bans in order
  if (view === "draft") {
    const camps = d.camp_list || [];
    // The API flags the player(s) currently banning or picking; two players can pick at once
    let turn = null;
    for (const camp of camps) {
      for (const p of camp.player_list || []) {
        if (p.banning || p.picking) turn = { campid: camp.campid, action: p.banning ? "ban" : "pick" };
      }
    }
    return {
      state: d.state || "",
      state_left_time: d.state_left_time ?? 0,
      paused: !!(d.paused || d.banpick_paused),
      game_time,
      turn,
      // Active tournament name for the centre header; the overlay's ?title= still overrides it
      event: activeTournament().name || "",
      bo: matchInfo().bo || 0,
      game: matchInfo().game || "",
      teams: teams.map(t => {
        const camp = camps.find(c => c.campid === t.campid) || {};
        return {
          campid: t.campid,
          name: t.name,
          short: t.short,
          score: t.series_score || 0,
          logo: t.logo,
          players: t.players.map(p => ({
            lane: p.lane, name: p.name, hero_id: p.hero_id, image: p.image,
            hero_image: p.hero_image, player_image: p.player_image, picking: p.picking,
            // The hero this player banned, as the large pick art so it stays sharp in the wide ban strip
            ban_hero_id: p.ban_hero_id,
            ban_image: p.ban_hero_id ? getHeroImage(p.ban_hero_id, "pick") : "",
            banning: p.banning
          })),
          // Every player has a ban slot (ban_order); ban_heroid 0 means not banned yet or skipped
          bans: (camp.player_list || [])
            .filter(p => p.ban_order !== undefined)
            .sort((a, b) => a.ban_order - b.ban_order)
            .map(p => ({ order: p.ban_order, hero_id: p.ban_heroid || 0, image: p.ban_image || "", banning: !!p.banning }))
        };
      }),
      draft
    };
  }
  // default — everything
  return { state: d.state || "", game_time, roomname: d.roomname || "", teams, draft };
}


// The seat-based lane for a Game ID, read from the last live /vmix-data (which already
// slotted players by lane/seat). Lets /postdata report a lane even though it has no pos field.
function seatLaneFor(roleid) {
  for (const camp of lastVmixData?.data?.camp_list || []) {
    const slot = (camp.lane_slots || []).find(s => String(s.roleid) === String(roleid));
    if (slot && slot.slot_lane) return slot.slot_lane;
  }
  return "";
}


// Fetch + process battle data from MLBB API and update lastVmixData / liveStatus.
// Called by the background poller every 500 ms and by the first request when cache is cold.
async function fetchAndCacheBattleData() {
  const battleId = await getLatestBattleId();
  const dataRes = await axios.post(
    `${API_BASE}/battledata?authkey=${AUTHKEY}&battleid=${battleId}&dataid=${currentDataId}`
  );
  const battleData = dataRes.data;
  if (battleData.code !== 0) throw apiError(`MLBB API error ${battleData.code}: ${battleData.message}`, 503);

  currentDataId = battleData.dataid;
  const state = battleData.data?.state;
  maybeAutoRecord(battleId, state);
  liveStatus = {
    battleId,
    roomname: battleData.data?.roomname,
    state,
    gameTime: battleData.data?.game_time,
    apiTeams: (battleData.data?.camp_list || [])
      .filter(camp => Array.isArray(camp.player_list) && camp.player_list.some(p => !p.judger))
      .map(camp => ({ campid: camp.campid, name: camp.team_name, short: camp.team_simple_name })),
    judgeName: (battleData.data?.camp_list || []).flatMap(camp => camp.player_list || []).find(p => p.judger)?.name || "",
    players: (battleData.data?.camp_list || []).flatMap(camp => (camp.player_list || [])
      .filter(p => !p.judger)
      .map(p => ({ campid: camp.campid, roleid: p.roleid, name: p.name, pos: p.pos }))),
    sideTeams: (battleData.data?.camp_list || [])
      .filter(camp => camp.campid === 1 || camp.campid === 2)
      .map(camp => {
        const roleids = (camp.player_list || []).filter(p => !p.judger).map(p => p.roleid);
        const t = displayTeam(camp.campid, camp.team_name, camp.team_simple_name, roleids);
        return { campid: camp.campid, name: t.name, short: t.short, source: t.source, score: t.score };
      }),
    updatedAt: Date.now(),
    error: null
  };

  const pickList = [];
  const banList = [];

  if (battleData?.data?.camp_list && typeof battleData.data.game_time !== 'undefined') {
    const gameTime = battleData.data.game_time;
    const minutes = String(Math.floor(gameTime / 60)).padStart(2, '0');
    const seconds = String(gameTime % 60).padStart(2, '0');
    const formattedTime = `${minutes}:${seconds}`;

    // Drop the referee camp (campid 5, all judger accounts) so only the two teams remain
    battleData.data.camp_list = battleData.data.camp_list
      .filter(camp => Array.isArray(camp.player_list) && camp.player_list.some(p => !p.judger))
      .map(camp => {
        const team = displayTeam(camp.campid, camp.team_name, camp.team_simple_name,
          camp.player_list.filter(p => !p.judger).map(p => p.roleid));
        const teamName = team.name;
        camp.team_name = team.name;
        camp.team_simple_name = team.short;
        camp.team_logo = team.logo;
        camp.series_score = team.score;
        camp.game_time = formattedTime;
        camp.total_money = (typeof camp.total_money === 'number' && camp.total_money >= 1000)
          ? Math.round(camp.total_money / 100) / 10 + 'k'
          : camp.total_money?.toString() || '0';
        camp.state_left_time = battleData?.data?.state_left_time;

        camp.player_list = camp.player_list.map(player => {
          const pickImage = (player.heroid) ? getHeroImage(player.heroid, 'pick') : '';
          const banImage = (player.ban_heroid) ? getHeroImage(player.ban_heroid, 'ban') : '';
          const playerImage = getPlayerImage(player.roleid);
          const lane = playerLane(player.roleid) || player.lane || seatLaneFor(player.roleid) || "";

          if (player.pick_order !== undefined) {
            pickList.push({
              pick_order: player.pick_order,
              hero_id: player.heroid,
              roleid: player.roleid,
              player_name: player.name,
              player_image: playerImage,
              lane,
              team: teamName,
              equip_list: player.equip_list,
              equip_names: Array.isArray(player.equip_list) ? player.equip_list.map(eid => equipNames[eid] || "") : []
            });
          }
          if (player.ban_order !== undefined) {
            banList.push({
              ban_order: player.ban_order,
              hero_id: player.ban_heroid,
              roleid: player.roleid,
              team: teamName,
              equip_list: player.equip_list,
              equip_names: Array.isArray(player.equip_list) ? player.equip_list.map(eid => equipNames[eid] || "") : []
            });
          }

          return {
            ...player,
            pick_image: pickImage,
            ban_image: banImage,
            player_image: playerImage,
            slot_image: pickImage || playerImage,
            lane,
            equip_names: Array.isArray(player.equip_list) ? player.equip_list.map(eid => equipNames[eid] || "") : []
          };
        });
        camp.lane_slots = laneSlots(camp.player_list);
        return camp;
      });
  }

  pickList.sort((a, b) => a.pick_order - b.pick_order);
  banList.sort((a, b) => a.ban_order - b.ban_order);

  lastVmixData = {
    ...battleData,
    state_left_time: battleData?.data?.state_left_time,
    draft: { picks: pickList, bans: banList }
  };
  lastVmixDataAt = Date.now();
}

// Auto-record: when the poller sees a game go from in-progress to "end", the server records it
// itself, so stats don't depend on vMix or the End-match overlay requesting /postdata.
// Only games watched ending count, so a restart never records an old game into today's tournament.
const autoRecord = { seen: new Map(), done: new Set(), busy: false, lastTry: 0 };
function maybeAutoRecord(battleId, state) {
  if (!battleId) return;
  const id = String(battleId);
  if (state !== "end") {
    if (state) autoRecord.seen.set(id, state);
    return;
  }
  if (!autoRecord.seen.has(id) || autoRecord.done.has(id) || autoRecord.busy) return;
  const tour = activeTournament();
  if (!tour?.id || !tour.record) return;
  // The result can lag the "end" state for a few seconds: retry every 5 s until it has a winner
  if (Date.now() - autoRecord.lastTry < 5000) return;
  autoRecord.lastTry = Date.now();
  autoRecord.busy = true;
  captureGame(id)
    .then(r => {
      autoRecord.done.add(id);
      autoRecord.seen.delete(id);
      if (r.inserted) console.log(`Auto-recorded game ${id} into "${tour.name}" (${r.inserted} players)`);
    })
    .catch(err => { if (err.status !== 400) console.error(`Auto-record ${id}:`, err.message); })
    .finally(() => { autoRecord.busy = false; });
}

// Background poller: keep lastVmixData fresh every 500 ms so every request is instant.
setInterval(async () => {
  try {
    await fetchAndCacheBattleData();
  } catch (err) {
    liveStatus = { ...liveStatus, error: err.message, errorAt: Date.now() };
  }
}, 500);

// ------------------- /vmix-data (Live Game Data with Pick/Ban Orders) -------------------
// Same handler serves three routes:
//   /vmix-data         full raw data (add ?slim=1 for the trimmed shape)
//   /ingame            trimmed scoreboard + players only
//   /ingamev2          flat data for vMix (array-wrapped, no nested arrays)
//   /draft             trimmed pick/ban only
app.get(["/vmix-data", "/ingame", "/ingamev2", "/draft"], async (req, res) => {
  const view = req.path === "/ingame" ? "ingame"
    : req.path === "/ingamev2" ? "ingamev2"
    : req.path === "/draft" ? "draft"
    : req.query.view;
  const slim = view !== undefined || req.query.slim !== undefined;
  try {
    // Serve from cache when fresh; fetch now only on the very first request (cache cold)
    if (!lastVmixData || Date.now() - lastVmixDataAt > 1000) {
      await fetchAndCacheBattleData();
    }
    if (slim) {
      const result = buildSlimVmix(lastVmixData.data, lastVmixData.draft?.picks, lastVmixData.draft?.bans, view);
      return res.json(view === "ingamev2" || view === "ingame" ? [result] : result);
    }
    res.json(lastVmixData);
  } catch (error) {
    console.error("Error in /vmix-data:", error.message);
    liveStatus = { ...liveStatus, error: error.message, errorAt: Date.now() };
    if (lastVmixData) {
      if (slim) {
        const staleResult = { ...buildSlimVmix(lastVmixData.data, lastVmixData.draft?.picks, lastVmixData.draft?.bans, view), stale: true };
        return res.json(view === "ingamev2" || view === "ingame" ? [staleResult] : staleResult);
      }
      return res.json({ ...lastVmixData, stale: true });
    }
    res.status(error.status || 500).json({ error: error.message || "Error retrieving data" });
  }
});

// ------------------- /postdata (Match Result Data with MVPs) -------------------
// ?battleid=<id> shows that battle instead of the judge's latest one (e.g. to re-show an earlier game)
app.get("/postdata", async (req, res) => {
  const requested = req.query.battleid !== undefined ? String(req.query.battleid) : null;
  if (requested !== null && !/^\d{5,25}$/.test(requested)) return res.status(400).json({ error: "battleid must be digits" });
  try {
    const battleId = requested || await getLatestBattleId();

    const postRes = await axios.post(`${API_BASE}/postdata?authkey=${AUTHKEY}&battleid=${battleId}`);
    const postData = postRes.data;
    if (postData.code !== 0) throw apiError(`MLBB API error ${postData.code}: ${postData.message}`, 503);


    const gameTime = postData?.data?.game_time || 0;
    const minutes = String(Math.floor(gameTime / 60)).padStart(2, '0');
    const seconds = String(gameTime % 60).padStart(2, '0');
    const formattedTime = `${minutes}:${seconds}`;
    const winCamp = postData?.data?.win_camp;

    // Players are in data.hero_list (flat, tagged with campid); camp_list holds team info only
    // Blue then red only, so mvps[0] is always blue and mvps[1] red (camp_list can include the referee camp 5)
    const camps = (postData?.data?.camp_list || [])
      .filter(camp => camp.campid === 1 || camp.campid === 2)
      .sort((a, b) => a.campid - b.campid);
    const players = (postData?.data?.hero_list || []).filter(p => !p.judger);

    const mvpResults = camps.map(camp => {
      const campPlayers = players.filter(p => p.campid === camp.campid);
      // API flags the winning MVP; the losing side often has no flag, so fall back to
      // highest post-game rating (score), then kill + assist, then gold
      let mvp = campPlayers.find(p => p.mvp === true);
      if (!mvp && campPlayers.length > 0) {
        mvp = campPlayers.reduce((best, p) => {
          if ((p.score || 0) !== (best.score || 0)) return (p.score || 0) > (best.score || 0) ? p : best;
          const bestKA = (best.kill_num || 0) + (best.assist_num || 0);
          const pKA = (p.kill_num || 0) + (p.assist_num || 0);
          if (pKA !== bestKA) return pKA > bestKA ? p : best;
          return (p.total_money || 0) > (best.total_money || 0) ? p : best;
        });
      }
      const team = displayTeam(camp.campid, camp.team_name, camp.team_simple_name, campPlayers.map(p => p.roleid));
      return {
        team: team.name,
        team_short: team.short,
        team_logo: team.logo,
        series_score: team.score,
        is_win: camp.campid === winCamp,
        mvp: mvp ? {
          player_name: mvp.name,
          heroid: mvp.heroid,
          lane: playerLane(mvp.roleid) || seatLaneFor(mvp.roleid) || "",
          pick_image: getHeroImage(mvp.heroid, 'pick'),
          player_image: getPlayerImage(mvp.roleid),
          kill: mvp.kill_num,
          death: mvp.dead_num,
          assist: mvp.assist_num,
          gold: mvp.total_money,
          rating: mvp.score
        } : null
      };
    });

    const winningResult = mvpResults.find(r => r.is_win);

    // Full scoreboard per team for the post-game screen. Only display fields are copied out:
    // hero_list also carries players' IP addresses and connection stats, which must not leave the server
    const teams = camps.map(camp => {
      const campPlayers = players
        .filter(p => p.campid === camp.campid)
        .map(p => ({ ...p, lane: playerLane(p.roleid) || seatLaneFor(p.roleid) || "" }));
      const team = displayTeam(camp.campid, camp.team_name, camp.team_simple_name, campPlayers.map(p => p.roleid));
      // Best player per camp: API only flags the winner's MVP, so calculate for both sides
      let campMvp = campPlayers.find(p => p.mvp === true);
      if (!campMvp && campPlayers.length > 0) {
        campMvp = campPlayers.reduce((best, p) => {
          if ((p.score || 0) !== (best.score || 0)) return (p.score || 0) > (best.score || 0) ? p : best;
          const bestKA = (best.kill_num || 0) + (best.assist_num || 0);
          const pKA = (p.kill_num || 0) + (p.assist_num || 0);
          if (pKA !== bestKA) return pKA > bestKA ? p : best;
          return (p.total_money || 0) > (best.total_money || 0) ? p : best;
        });
      }
      return {
        campid: camp.campid,
        name: team.name,
        short: team.short,
        score: team.score,
        logo: team.logo,
        is_win: camp.campid === winCamp,
        kills: campPlayers.reduce((sum, p) => sum + (p.kill_num || 0), 0),
        gold: camp.total_money || 0,
        gold_text: formatGold(camp.total_money),
        tower: camp.kill_tower || 0,
        lord: camp.kill_lord || 0,
        turtle: camp.kill_totoise ?? camp.kill_tortoise ?? 0, // the API spells it "totoise" here
        total_damage: campPlayers.reduce((s, p) => s + (p.total_damage || 0), 0),
        total_damage_text: formatGold(campPlayers.reduce((s, p) => s + (p.total_damage || 0), 0)),
        // Same EXP, Jungle, Mid, Roam, Gold order as the draft
        players: laneSlots(campPlayers).map(p => ({
          // Post-game data has no seat or lane, so only send a lane we actually know
          // (set in /admin, or seen during the live game); '' = unknown, the overlay hides the icon
          lane: p.lane || "",
          name: p.name || "",
          hero_id: p.heroid || 0,
          hero_image: p.heroid ? getHeroImage(p.heroid, "pick") : "",
          player_image: p.roleid ? getPlayerImage(p.roleid) : "",
          level: p.level || 0,
          kill: p.kill_num || 0,
          death: p.dead_num || 0,
          assist: p.assist_num || 0,
          gold: p.total_money || 0,
          gold_text: formatGold(p.total_money),
          items: (p.equip_list || []).map(id => equipNames[id] || ""),
          item_images: (p.equip_list || []).map(getItemImage),
          damage: p.total_damage || 0,
          damage_percent: p.damage_percent ?? null,
          damage_taken: p.total_hurt || 0, // the API calls it total_hurt
          // Team participation: (kills + assists) / team kills, in %; the API calls it offered_rate
          tp: p.offered_rate ?? null,
          spell_id: p.skillid || 0,
          spell_image: getSpellImage(p.skillid),
          mvp: campMvp?.roleid === p.roleid,
          rating: p.score ?? null
        }))
      };
    });

    const result = {
      battle_id: battleId,
      duration: formattedTime,
      winner_team: winningResult ? winningResult.team : null,
      winner_mvp_name: winningResult?.mvp ? winningResult.mvp.player_name : null,
      mvps: mvpResults,
      teams,
      // Series info from the active tournament; the overlays' URL params still override it
      match_info: {
        ...matchInfo(),
        // Win counts per campid side for the pips; auto-updated after each game
        series_wins: {
          1: teams.find(t => t.campid === 1)?.score || 0,
          2: teams.find(t => t.campid === 2)?.score || 0
        }
      }
    };
    // A specific battle asked for by ?battleid= is a one-off; keep the cache for the live game
    if (!requested) lastPostData = result;
    // Auto-record the live game once it has a winner (deduped by battle id). Never blocks the response.
    if (!requested && winCamp) recordFinishedGame(battleId, players, winCamp, camps, gameTime);
    res.json(result);
  } catch (error) {
    console.error("Error in /postdata:", error.message);
    if (lastPostData && !requested) return res.json({ ...lastPostData, stale: true });
    res.status(error.status || 500).json({ error: error.message || "Error retrieving post-match data" });
  }
});

// ------------------- /win_mvp (Winning team + MVP, flat for vMix) -------------------
app.get("/win_mvp", async (req, res) => {
  try {
    const battleId = await getLatestBattleId();
    const postRes = await axios.post(`${API_BASE}/postdata?authkey=${AUTHKEY}&battleid=${battleId}`);
    const postData = postRes.data;
    if (postData.code !== 0) throw apiError(`MLBB API error ${postData.code}: ${postData.message}`, 503);

    const gameTime = postData?.data?.game_time || 0;
    const game_time = `${String(Math.floor(gameTime / 60)).padStart(2, '0')}:${String(gameTime % 60).padStart(2, '0')}`;
    const winCamp = postData?.data?.win_camp;
    const camps = (postData?.data?.camp_list || []).filter(c => c.campid === 1 || c.campid === 2);
    const players = (postData?.data?.hero_list || []).filter(p => !p.judger);
    const winCampData = camps.find(c => c.campid === winCamp);

    // Always the same array + columns, winner or not: vMix learns the columns from the first
    // response, so an { error } object mid-game left the Title fields with nothing to bind to.
    const winPlayers = winCampData ? players
      .filter(p => p.campid === winCamp)
      .map(p => ({ ...p, lane: playerLane(p.roleid) || seatLaneFor(p.roleid) || "" })) : [];
    const team = winCampData
      ? displayTeam(winCampData.campid, winCampData.team_name, winCampData.team_simple_name, winPlayers.map(p => p.roleid))
      : { name: "", short: "", logo: "" };

    let mvp = winPlayers.find(p => p.mvp === true);
    if (!mvp && winPlayers.length > 0) {
      mvp = winPlayers.reduce((best, p) => {
        if ((p.score || 0) !== (best.score || 0)) return (p.score || 0) > (best.score || 0) ? p : best;
        const bestKA = (best.kill_num || 0) + (best.assist_num || 0);
        const pKA = (p.kill_num || 0) + (p.assist_num || 0);
        if (pKA !== bestKA) return pKA > bestKA ? p : best;
        return (p.total_money || 0) > (best.total_money || 0) ? p : best;
      });
    }

    res.json([{
      status: winCampData ? "done" : "no winner yet",
      battle_id: battleId,
      game_time,
      team_name: team.name,
      team_short: team.short,
      team_logo: team.logo,
      mvp_name: mvp?.name || "",
      mvp_hero_id: mvp?.heroid || 0,
      mvp_hero_name: mvp ? heroName(mvp.heroid) : "",
      mvp_hero_image: mvp ? getHeroImage(mvp.heroid, "pick") : "",
      mvp_player_image: mvp ? getPlayerImage(mvp.roleid) : "",
      mvp_lane: mvp ? (playerLane(mvp.roleid) || seatLaneFor(mvp.roleid) || "") : "",
      mvp_kill: mvp?.kill_num || 0,
      mvp_death: mvp?.dead_num || 0,
      mvp_assist: mvp?.assist_num || 0,
      mvp_gold: mvp ? formatGold(mvp.total_money) : "",
      mvp_rating: mvp?.score ?? 0,
      mvp_tp: mvp?.offered_rate ?? 0,
      mvp_damage: mvp?.total_damage || 0,
      mvp_damage_percent: mvp?.damage_percent ?? 0,
      mvp_spell_image: mvp ? getSpellImage(mvp.skillid) : "",
      ...Object.fromEntries(
        Array.from({ length: 6 }, (_, i) => [
          `mvp_item_${i + 1}`,
          mvp && (mvp.equip_list || [])[i] ? getItemImage((mvp.equip_list || [])[i]) : ""
        ])
      )
    }]);
  } catch (error) {
    console.error("Error in /win_mvp:", error.message);
    res.status(error.status || 500).json({ error: error.message || "Error retrieving win MVP data" });
  }
});

// ------------------- /admin (change settings without editing code) -------------------
const isRoleId = value => /^\d+$/.test(String(value));

// ---- Logins: users table in data.db (role 'live' = one broadcast operator, 'media' = prepares data) ----
// The read-only URLs vMix uses (/draft, /ingame, /postdata, /vmix-data, the overlays, /images)
// stay open. With no users at all nothing is locked, which is fine on a local machine only.

// First start: create the live user from ADMIN_USER / ADMIN_PASSWORD in .env. After that the
// database is the source of truth and logins are managed on the admin page.
if (store.users.count() === 0 && process.env.ADMIN_PASSWORD) {
  const u = store.users.create(process.env.ADMIN_USER || "admin", process.env.ADMIN_PASSWORD, "live");
  console.log(`Created live user "${u.username}" from .env`);
}
const authEnabled = () => store.users.count() > 0;

// Compare via hashes so the check takes the same time whatever the input
function sameSecret(a, b) {
  const hash = value => crypto.createHash("sha256").update(String(value)).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

const SESSION_COOKIE = "mlbb_admin";
const SESSION_HOURS = 24;
// Signs the login cookie; a random secret kept in the database unless SESSION_SECRET is set
const SESSION_SECRET = process.env.SESSION_SECRET || store.sessionSecret();
// Behind Cloudflare / nginx, set TRUST_PROXY=1 so the real visitor IP is used for the login limit
if (process.env.TRUST_PROXY) app.set("trust proxy", 1);

const sign = payload => crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");

// Cookie = base64url({ uid, v: password version, exp }) + "." + HMAC. Changing a user's
// password bumps the version, which logs that user out everywhere.
function makeSession(user) {
  const payload = Buffer.from(JSON.stringify({ uid: user.id, v: user.pw_version, exp: Date.now() + SESSION_HOURS * 3600e3 }))
    .toString("base64url");
  return `${payload}.${sign(payload)}`;
}

// The logged-in user ({ id, username, role }) or null
function readSession(req) {
  const cookie = (req.headers.cookie || "").split(";").map(c => c.trim()).find(c => c.startsWith(SESSION_COOKIE + "="));
  if (!cookie) return null;
  const [payload, sig] = cookie.slice(SESSION_COOKIE.length + 1).split(".");
  if (!payload || !sig || !sameSecret(sig, sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!(data.exp > Date.now())) return null;
    const user = store.users.get(data.uid);
    return user && user.pw_version === data.v ? user : null;
  } catch {
    return null;
  }
}

function setSessionCookie(req, res, value, maxAgeSec) {
  const secure = req.secure ? "; Secure" : "";
  res.set("Set-Cookie", `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`);
}

// At most 10 wrong logins per IP in 15 minutes
const LOGIN_LIMIT = 10, LOGIN_WINDOW_MS = 15 * 60e3;
const loginFails = new Map(); // ip -> { count, first }
function loginBlocked(ip) {
  const f = loginFails.get(ip);
  if (!f) return false;
  if (Date.now() - f.first > LOGIN_WINDOW_MS) { loginFails.delete(ip); return false; }
  return f.count >= LOGIN_LIMIT;
}
function noteLoginFail(ip) {
  const f = loginFails.get(ip);
  if (!f || Date.now() - f.first > LOGIN_WINDOW_MS) loginFails.set(ip, { count: 1, first: Date.now() });
  else f.count++;
}

// Where to go after logging in: ?next= when it is a page of this site (/endpoints), else the admin
const LOGIN_NEXT = new Set(["/admin", "/endpoints"]);
const loginNext = req => (LOGIN_NEXT.has(String(req.query.next || "")) ? String(req.query.next) : "/admin");

app.get("/login", (req, res) => {
  if (!authEnabled() || readSession(req)) return res.redirect(loginNext(req));
  res.sendFile(path.join(__dirname, "public", "login.html"));
});

// Registered before the /api lock below, so they work without a session
app.post("/api/login", express.json(), (req, res) => {
  if (!authEnabled()) return res.json({ ok: true });
  const ip = req.ip;
  if (loginBlocked(ip)) {
    return res.status(429).json({ error: "ใส่รหัสผิดหลายครั้งเกินไป ลองใหม่อีกครั้งใน 15 นาที" });
  }
  const user = store.users.verify(String(req.body?.user ?? "").trim(), String(req.body?.password ?? ""));
  if (!user) {
    noteLoginFail(ip);
    console.warn(`Admin login failed from ${ip}`);
    return res.status(401).json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
  }
  loginFails.delete(ip);
  setSessionCookie(req, res, makeSession(user), SESSION_HOURS * 3600);
  res.json({ ok: true, role: user.role });
});

app.post("/api/logout", (req, res) => {
  setSessionCookie(req, res, "", 0);
  res.json({ ok: true });
});

// Everything else under /admin and /api needs a login: the page goes to /login, API calls get 401.
// Without any users (local use) everyone counts as the live user.
function requireLogin(req, res, next) {
  // Public GET endpoints the overlays / external tools may read without logging in
  if (req.method === "GET" && req.baseUrl === "/api" && ["/theme", "/registry/teams"].includes(req.path)) return next();
  if (!authEnabled()) { req.user = { id: 0, username: "", role: "live" }; return next(); }
  const user = readSession(req);
  if (user) { req.user = user; return next(); }
  if (req.baseUrl === "/admin" && req.method === "GET") return res.redirect("/login");
  res.status(401).json({ error: "กรุณาเข้าสู่ระบบ" });
}

// For routes only the live user may use: judge ID, per-side team names, managing logins
function liveOnly(req, res, next) {
  if (req.user?.role === "live") return next();
  res.status(403).json({ error: "เฉพาะผู้ใช้ live (คนคุมไลฟ์) เท่านั้น" });
}

// Before any other /admin or /api route, so all of them are covered
app.use(["/admin", "/api"], requireLogin);

// An imported .xlsx comes as base64, over the global JSON parser's 100kb default (the route is further down)
app.post("/api/registry/teams/:id/import", express.json({ limit: "5mb" }));

// Registered before the global JSON parser, which would reject photos over its 100kb default
app.post("/api/players/:roleid/photo", express.json({ limit: "15mb" }), async (req, res) => {
  const { roleid } = req.params;
  if (!isRoleId(roleid)) return res.status(400).json({ error: "Game ID ไม่ถูกต้อง" });

  const match = /^data:image\/(png|jpe?g);base64,(.+)$/.exec(req.body?.image || "");
  if (!match) return res.status(400).json({ error: "รองรับเฉพาะไฟล์ PNG หรือ JPG" });

  try {
    const image = await Jimp.read(Buffer.from(match[2], "base64"));
    // Fill the pick slot's shape, keeping the top of the photo (the face) when cropping
    image.cover({ ...PLAYER_PHOTO_SIZE, align: HorizontalAlign.CENTER | VerticalAlign.TOP });
    fs.mkdirSync(PLAYER_DIR, { recursive: true });
    fs.writeFileSync(playerPhotoPath(roleid), await image.getBuffer("image/png"));
    res.json({ roleid, player_image: getPlayerImage(roleid) });
  } catch (error) {
    console.error("Error in photo upload:", error.message);
    res.status(400).json({ error: "อ่านไฟล์รูปไม่ได้: " + error.message });
  }
});

app.delete("/api/players/:roleid/photo", (req, res) => {
  const { roleid } = req.params;
  if (!isRoleId(roleid)) return res.status(400).json({ error: "Game ID ไม่ถูกต้อง" });
  fs.rmSync(playerPhotoPath(roleid), { force: true });
  res.json({ roleid, player_image: getPlayerImage(roleid) });
});

// Team logo upload, also before the global JSON parser. Saved as images/teams/team-<id>.png,
// scaled down to fit 512x512 with transparency kept
app.post("/api/registry/teams/:id/logo", express.json({ limit: "15mb" }), async (req, res) => {
  const team = store.teams.get(Number(req.params.id));
  if (!team) return res.status(404).json({ error: "ไม่พบทีม" });
  const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(req.body?.image || "");
  if (!match) return res.status(400).json({ error: "รองรับเฉพาะไฟล์ PNG, JPG หรือ WEBP" });
  try {
    const image = await Jimp.read(Buffer.from(match[2], "base64"));
    if (image.width > 512 || image.height > 512) image.scaleToFit({ w: 512, h: 512 });
    fs.mkdirSync(TEAM_DIR, { recursive: true });
    fs.writeFileSync(teamLogoPath(team.id), await image.getBuffer("image/png"));
    res.json({ id: team.id, logo: getTeamLogo(team) });
  } catch (error) {
    console.error("Error in logo upload:", error.message);
    res.status(400).json({ error: "อ่านไฟล์รูปไม่ได้: " + error.message });
  }
});

app.delete("/api/registry/teams/:id/logo", (req, res) => {
  const team = store.teams.get(Number(req.params.id));
  if (!team) return res.status(404).json({ error: "ไม่พบทีม" });
  fs.rmSync(teamLogoPath(team.id), { force: true });
  res.json({ id: team.id, logo: getTeamLogo(team) });
});

// Team logo downloads from the admin: one team's PNG, or every logo in one ZIP (named by short name).
// The file the overlays use: team-<id>.png, else an old <short>.png
function teamLogoFile(team) {
  for (const file of [`team-${team.id}.png`, `${team.short}.png`]) {
    const full = path.join(TEAM_DIR, file);
    if (fs.existsSync(full)) return full;
  }
  return null;
}
const logoFileName = (team, taken) => {
  const base = String(team.short || team.name || `team-${team.id}`).replace(/[\\/:*?"<>|\x00-\x1f]+/g, "_").trim() || `team-${team.id}`;
  let name = `${base}.png`;
  for (let n = 2; taken && taken.has(name.toLowerCase()); n++) name = `${base}-${n}.png`;
  taken?.add(name.toLowerCase());
  return name;
};
const attachment = name => `attachment; filename="${name.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;

app.get("/api/registry/teams/:id/logo.png", (req, res) => {
  const team = store.teams.get(Number(req.params.id));
  if (!team) return res.status(404).json({ error: "ไม่พบทีม" });
  const file = teamLogoFile(team);
  if (!file) return res.status(404).json({ error: "ทีมนี้ยังไม่มีโลโก้" });
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Content-Disposition", attachment(logoFileName(team)));
  res.send(fs.readFileSync(file));
});

// ?category=men | women | none (no division) narrows it like the filter on the Teams page
app.get("/api/registry/teams/logos.zip", (req, res) => {
  const cat = String(req.query.category || "all");
  const taken = new Set();
  const files = store.teams.list()
    .filter(t => cat === "all" || (cat === "none" ? !t.category : t.category === cat))
    .map(t => ({ t, file: teamLogoFile(t) }))
    .filter(x => x.file)
    .map(({ t, file }) => ({ name: logoFileName(t, taken), data: fs.readFileSync(file) }));
  if (!files.length) return res.status(404).json({ error: "ยังไม่มีโลโก้ทีม" });
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", attachment(cat === "all" ? "team-logos.zip" : `team-logos-${cat}.zip`));
  res.send(zip(files));
});

// Per-tournament logo upload (images/logo/tournament-<id>.png), shown on the draft & end-match overlays
app.post("/api/tournaments/:id/logo", express.json({ limit: "15mb" }), async (req, res) => {
  const id = Number(req.params.id);
  if (!store.tournaments.get(id)) return res.status(404).json({ error: "ไม่พบทัวร์นาเมนต์" });
  const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(req.body?.image || "");
  if (!match) return res.status(400).json({ error: "รองรับเฉพาะไฟล์ PNG, JPG หรือ WEBP" });
  try {
    const image = await Jimp.read(Buffer.from(match[2], "base64"));
    if (image.width > 1024 || image.height > 1024) image.scaleToFit({ w: 1024, h: 1024 });
    fs.mkdirSync(LOGO_DIR, { recursive: true });
    fs.writeFileSync(tournamentLogoPath(id), await image.getBuffer("image/png"));
    res.json({ id, logo: tournamentLogoUrl(id) });
  } catch (error) {
    console.error("Error in tournament logo upload:", error.message);
    res.status(400).json({ error: "อ่านไฟล์รูปไม่ได้: " + error.message });
  }
});

app.delete("/api/tournaments/:id/logo", (req, res) => {
  const id = Number(req.params.id);
  fs.rmSync(tournamentLogoPath(id), { force: true });
  res.json({ id, logo: null });
});

// Theme logo (PNG, up to 1024 px) or background (JPEG, cover-cropped to 1920x1080).
// Before the global JSON parser, which would reject images over its 100kb default
app.post(["/api/themes/:id/logo", "/api/themes/:id/background"], liveOnly, express.json({ limit: "25mb" }), async (req, res) => {
  const id = Number(req.params.id);
  if (!store.themes.get(id)) return res.status(404).json({ error: "ไม่พบธีม" });
  if (store.themes.get(id).locked) return res.status(403).json({ error: LOCKED_THEME });
  const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(req.body?.image || "");
  if (!match) return res.status(400).json({ error: "รองรับเฉพาะไฟล์ PNG, JPG หรือ WEBP" });
  try {
    const image = await Jimp.read(Buffer.from(match[2], "base64"));
    fs.mkdirSync(THEME_DIR, { recursive: true });
    snapshotTheme(id);
    if (req.path.endsWith("/logo")) {
      if (image.width > 1024 || image.height > 1024) image.scaleToFit({ w: 1024, h: 1024 });
      fs.writeFileSync(themeFilePath(id, "logo"), await image.getBuffer("image/png"));
    } else {
      image.cover({ w: 1920, h: 1080 });
      fs.writeFileSync(themeFilePath(id, "bg"), await image.getBuffer("image/jpeg", { quality: 85 }));
    }
    store.themes.touch(id);
    res.json(themeRow(store.themes.get(id)));
  } catch (error) {
    console.error("Error in theme image upload:", error.message);
    res.status(400).json({ error: "อ่านไฟล์รูปไม่ได้: " + error.message });
  }
});

app.use(express.json());

const cleanText = (value, max = 40) => String(value ?? "").trim().slice(0, max);

// Lane of a player in the room (from the roster on the admin page); stored in the players table
app.post("/api/players/:roleid", (req, res) => {
  const { roleid } = req.params;
  const lane = String(req.body?.lane ?? "");
  if (!isRoleId(roleid)) return res.status(400).json({ error: "Game ID ไม่ถูกต้อง" });
  if (lane && !LANES.includes(lane)) return res.status(400).json({ error: "เลนไม่ถูกต้อง" });
  try {
    store.players.place(roleid, { lane }); // a starter moved here swaps lanes with the one there
    res.json({ roleid, lane });
  } catch (error) {
    console.error("Error in /api/players:", error.message);
    res.status(500).json({ error: "บันทึกไม่สำเร็จ: " + error.message });
  }
});

// Look up a player's in-game name from the current live battle cache
app.get("/api/lookup/player/:gameId", (req, res) => {
  const gameId = String(req.params.gameId).trim();
  const heroList = lastVmixData?.data?.hero_list || [];
  const campPlayers = (lastVmixData?.data?.camp_list || []).flatMap(c => c.player_list || []);
  const all = [...heroList, ...campPlayers];
  const found = all.find(p => String(p.roleid) === gameId && !p.judger);
  res.json({ name: found?.name || null, found: !!found });
});

// ---------- registry: teams and players registered ahead of the event ----------
app.get("/api/registry", (req, res) => {
  const inRoom = new Set((liveStatus.players || []).map(p => String(p.roleid)));
  res.json({
    teams: store.teams.list().map(t => ({ ...t, logo: getTeamLogo(t) })),
    players: store.players.list().map(p => ({
      ...p,
      photo: getPlayerImage(p.game_id, { fallback: false }),
      in_room: inRoom.has(p.game_id)
    }))
  });
});

// Public: all registered teams with their starter lineup (by lane) and subs
app.get("/api/registry/teams", (req, res) => {
  const teams = store.teams.list().map(t => {
    const roster = store.players.byTeam(t.id).map(p => ({
      game_id: p.game_id, name: p.name, lane: p.lane || null, sub: !!p.sub || !p.lane,
      photo: getPlayerImage(p.game_id, { fallback: false })
    }));
    // Starters ordered exp → jungle → mid → roam → gold; subs keep their own lane (or none)
    const starters = LANES.map(lane => roster.find(p => !p.sub && p.lane === lane)).filter(Boolean);
    const subs = roster.filter(p => !starters.includes(p));
    return { id: t.id, name: t.name, short: t.short, category: t.category || "", players: t.players, logo: getTeamLogo(t), starters, subs };
  });
  res.json({ teams });
});

app.post("/api/registry/teams", (req, res) => {
  const id = req.body?.id ? Number(req.body.id) : null;
  const name = cleanText(req.body?.name);
  const short = cleanText(req.body?.short, 12).toUpperCase();
  if (!name || !short) return res.status(400).json({ error: "ต้องใส่ทั้งชื่อทีมและชื่อย่อ" });
  const existing = id ? store.teams.get(id) : null;
  if (id && !existing) return res.status(404).json({ error: "ไม่พบทีม" });
  // category (men/women/mixed): keep the stored one when the request leaves it out
  const category = req.body?.category !== undefined ? req.body.category : (existing?.category || "");
  const clash = store.teams.byShort(short);
  if (clash && clash.id !== id) return res.status(409).json({ error: `ชื่อย่อ ${short} ใช้กับทีม ${clash.name} แล้ว` });
  res.json(store.teams.save({ id, name, short, category }));
});

// Players of a deleted team stay registered, just without a team
app.delete("/api/registry/teams/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!store.teams.remove(id)) return res.status(404).json({ error: "ไม่พบทีม" });
  fs.rmSync(teamLogoPath(id), { force: true });
  res.json({ ok: true });
});

// Register or update a player by Game ID; only the fields sent are changed
// "Game ID 123 ลงทะเบียนแล้ว: Name (ทีม HV)" — for refusing a second registration of the same ID
function duplicatePlayerMessage(p) {
  const team = p.team_id ? store.teams.get(p.team_id) : null;
  return `Game ID ${p.game_id} ลงทะเบียนแล้ว: ${p.name || "(ไม่มีชื่อ)"}${team ? ` (ทีม ${team.short})` : " (ยังไม่มีทีม)"}`;
}

app.post("/api/registry/players", (req, res) => {
  let gameId = String(req.body?.game_id ?? "").trim();
  if (!gameId) {
    gameId = String(Date.now());
  } else if (!isRoleId(gameId) || gameId.length > 20) {
    return res.status(400).json({ error: "Game ID ต้องเป็นตัวเลขเท่านั้น" });
  }
  const fields = {};
  if (req.body.name !== undefined) fields.name = cleanText(req.body.name);
  if (req.body.lane !== undefined) {
    fields.lane = String(req.body.lane || "");
    if (fields.lane && !LANES.includes(fields.lane)) return res.status(400).json({ error: "เลนไม่ถูกต้อง" });
  }
  if (req.body.sub !== undefined) fields.sub = req.body.sub ? 1 : 0;
  if (req.body.team_id !== undefined) {
    fields.team_id = req.body.team_id ? Number(req.body.team_id) : null;
    if (fields.team_id && !store.teams.get(fields.team_id)) return res.status(400).json({ error: "ไม่พบทีมที่เลือก" });
  }
  const oldGameId = req.body?.old_game_id ? String(req.body.old_game_id).trim() : null;
  // A Game ID is registered once, whatever the team. Refuse it when it already belongs to another
  // team, or (mode "create": adding a new player, or changing a player's ID) when it exists at all.
  const existing = store.players.get(gameId);
  if (existing && oldGameId !== gameId) {
    const targetTeam = fields.team_id !== undefined ? fields.team_id : existing.team_id;
    const otherTeam = existing.team_id && existing.team_id !== targetTeam;
    if (otherTeam || req.body?.mode === "create") {
      return res.status(409).json({ error: duplicatePlayerMessage(existing), game_id: gameId });
    }
  }
  // If game_id changed, move photo from old path to new path so it isn't lost
  if (oldGameId && oldGameId !== gameId) {
    const oldPhoto = playerPhotoPath(oldGameId);
    const newPhoto = playerPhotoPath(gameId);
    if (fs.existsSync(oldPhoto) && !fs.existsSync(newPhoto)) {
      try { fs.renameSync(oldPhoto, newPhoto); } catch {}
    }
  }
  res.json(store.players.place(gameId, fields)); // one starter per lane: see place
});

app.delete("/api/registry/players/:gameId", (req, res) => {
  const { gameId } = req.params;
  if (!isRoleId(gameId)) return res.status(400).json({ error: "Game ID ไม่ถูกต้อง" });
  store.players.remove(gameId);
  fs.rmSync(playerPhotoPath(gameId), { force: true });
  res.json({ ok: true });
});

// Set a team's starter lineup: put one player in a lane slot (or clear it), keeping lanes unique per team.
// The one replaced becomes a sub and keeps the lane. body: { lane, game_id | null }
app.post("/api/registry/teams/:id/lineup", (req, res) => {
  const teamId = Number(req.params.id);
  if (!store.teams.get(teamId)) return res.status(404).json({ error: "ไม่พบทีม" });
  const lane = String(req.body?.lane || "");
  if (!LANES.includes(lane)) return res.status(400).json({ error: "เลนไม่ถูกต้อง" });
  const gameId = req.body?.game_id != null ? String(req.body.game_id).trim() : null;
  if (gameId) {
    const p = store.players.get(gameId);
    if (!p) return res.status(404).json({ error: "ไม่พบนักแข่ง" });
  }
  res.json({ players: store.players.setLineup(teamId, lane, gameId) });
});

// The players template: game_id, name, lane, role. Filled with the team's players (starters in lane
// order, then subs), or blank rows with the five lanes and two subs. As .xlsx it has drop-down lists.
const LANE_NAMES = { exp: "EXP", jungle: "Jungle", mid: "Mid", roam: "Roam", gold: "Gold" };
const ROLE_NAMES = ["Starter", "Sub"];
function templateRows(teamId) {
  const rank = p => (p.sub || !p.lane ? 10 : 0) + ((LANES.indexOf(p.lane) + 1) || 9);
  const existing = store.players.byTeam(teamId).sort((a, b) => rank(a) - rank(b));
  const rows = [["game_id", "name", "lane", "role"]];
  if (existing.length) {
    for (const p of existing) rows.push([p.game_id, p.name || "", LANE_NAMES[p.lane] || "", ROLE_NAMES[p.sub || !p.lane ? 1 : 0]]);
  } else {
    for (const lane of LANES) rows.push(["", "", LANE_NAMES[lane], ROLE_NAMES[0]]);
    rows.push(["", "", "", ROLE_NAMES[1]], ["", "", "", ROLE_NAMES[1]]);
  }
  return rows;
}

app.get("/api/registry/teams/:id/template.xlsx", (req, res) => {
  const id = Number(req.params.id);
  const team = store.teams.get(id);
  if (!team) return res.status(404).json({ error: "ไม่พบทีม" });
  const buf = buildXlsx(templateRows(id), {
    sheet: team.short || "Players",
    widths: [16, 26, 12, 12],
    textCols: [0],
    listRows: 40,
    lists: [
      { col: 2, values: Object.values(LANE_NAMES), title: "Lane", error: "Choose EXP, Jungle, Mid, Roam or Gold" },
      { col: 3, values: ROLE_NAMES, title: "Role", error: "Choose Starter or Sub" },
    ],
  });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${team.short}-players.xlsx"`);
  res.send(buf);
});

app.get("/api/registry/teams/:id/template.csv", (req, res) => {
  const id = Number(req.params.id);
  const team = store.teams.get(id);
  if (!team) return res.status(404).json({ error: "ไม่พบทีม" });
  const cell = v => /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  const csv = templateRows(id).map(r => r.map(cell).join(",")).join("\n") + "\n";
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${team.short}-players.csv"`);
  res.send("\uFEFF" + csv); // UTF-8 BOM so Excel opens Thai names correctly
});

// Rows of a sheet (header first) as players: columns found by header name, else game_id, name, lane, role
function sheetPlayers(rows) {
  const clean = rows.filter(r => r.some(v => String(v ?? "").trim()));
  const head = (clean[0] || []).map(h => String(h).toLowerCase().replace(/[\s_]/g, ""));
  const hasHead = head.includes("gameid");
  const col = (names, fallback) => hasHead ? head.findIndex(h => names.includes(h)) : fallback;
  const ix = { game_id: col(["gameid"], 0), name: col(["name"], 1), lane: col(["lane"], 2), role: col(["role", "sub"], 3) };
  return clean.slice(hasHead ? 1 : 0).map(r => {
    const get = k => ix[k] >= 0 ? String(r[ix[k]] ?? "").trim() : "";
    return { game_id: get("game_id"), name: get("name"), lane: get("lane"), role: get("role") };
  }).filter(p => p.game_id);
}

// Lane and role cells of an imported file, as people write them ("EXP Lane", "Jungler", "Roamer",
// "Gold lane", "SUB", "สำรอง"...). Unknown text gives null.
function importLane(text) {
  const t = String(text).toLowerCase().replace(/[^a-z]/g, "").replace(/lane$/, "");
  const aliases = { exp: "exp", explaner: "exp", jungle: "jungle", jungler: "jungle", jg: "jungle", mid: "mid", middle: "mid",
    midlaner: "mid", roam: "roam", roamer: "roam", support: "roam", gold: "gold", goldlaner: "gold", mm: "gold", marksman: "gold" };
  return aliases[t] || null;
}
function importRole(text) {
  const t = String(text).trim().toLowerCase();
  if (["sub", "substitute", "s", "reserve", "สำรอง", "ตัวสำรอง", "ສຳຮອງ", "ສໍາຮອງ", "ຕົວສຳຮອງ"].includes(t)) return 1;
  if (["starter", "start", "main", "ตัวจริง", "ຕົວຈິງ"].includes(t)) return 0;
  return null;
}

// Bulk import players: { players: [...] } from a CSV the page parsed, or { xlsx: base64 } for an Excel file
app.post("/api/registry/teams/:id/import", (req, res) => {
  const id = Number(req.params.id);
  const team = store.teams.get(id);
  if (!team) return res.status(404).json({ error: "ไม่พบทีม" });
  let rows = req.body?.players;
  if (req.body?.xlsx) { // an .xlsx file, base64
    try { rows = sheetPlayers(readXlsx(Buffer.from(String(req.body.xlsx), "base64"))); }
    catch (e) { return res.status(400).json({ error: "อ่านไฟล์ Excel ไม่ได้: " + e.message }); }
  }
  if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: "ไม่มีข้อมูล" });
  const imported = [], errors = [];
  for (const row of rows) {
    const game_id = String(row.game_id ?? "").trim();
    const name = cleanText(String(row.name ?? ""));
    if (!game_id) continue;
    if (!isRoleId(game_id) || game_id.length > 20) { errors.push(`Game ID "${game_id}" ไม่ถูกต้อง`); continue; }
    // never move a player away from another team by importing a file
    const existing = store.players.get(game_id);
    if (existing && existing.team_id && existing.team_id !== id) { errors.push(duplicatePlayerMessage(existing)); continue; }
    // lane / role: an empty cell (or an old file without these columns) keeps what the player has
    const p = { game_id };
    if (name) p.name = name; // an empty name cell keeps the name the player has
    const laneText = String(row.lane ?? "").trim();
    if (laneText) {
      const lane = importLane(laneText);
      if (lane) p.lane = lane;
      else errors.push(`${name || game_id}: ไม่รู้จักเลน "${laneText}" (exp, jungle, mid, roam, gold)`);
    }
    const roleText = String(row.role ?? "").trim();
    if (roleText) {
      const sub = importRole(roleText);
      if (sub !== null) p.sub = sub;
      else errors.push(`${name || game_id}: role "${roleText}" ต้องเป็น starter หรือ sub`);
    }
    imported.push(p);
  }
  const twice = store.players.importRows(id, imported);
  for (const lane of twice) errors.push(`เลน ${lane} มีตัวจริงมากกว่า 1 คนในไฟล์: คนแรกเป็นตัวจริง คนอื่นเป็นตัวสำรอง`);
  res.json({ imported: imported.length, players: imported, errors });
});

// ---------- logins ----------
const validPassword = pw => typeof pw === "string" && pw.length >= 8 && pw.length <= 200;

app.get("/api/users", liveOnly, (req, res) => res.json({ users: store.users.list() }));

// The live user adds media users. With no users yet (local use), the first login made must be the live one.
app.post("/api/users", liveOnly, (req, res) => {
  const username = cleanText(req.body?.username, 32);
  const password = req.body?.password;
  const role = authEnabled() ? "media" : "live";
  if (!/^[\p{L}\p{N}._-]{3,32}$/u.test(username)) return res.status(400).json({ error: "ชื่อผู้ใช้ 3–32 ตัว ใช้ตัวอักษร ตัวเลข . _ - เท่านั้น" });
  if (!validPassword(password)) return res.status(400).json({ error: "รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร" });
  try {
    const user = store.users.create(username, password, role);
    // Making the first login switches the lock on; keep the person who made it logged in
    if (role === "live") setSessionCookie(req, res, makeSession(user), SESSION_HOURS * 3600);
    res.json(user);
  } catch (error) {
    if (/UNIQUE/.test(error.message)) return res.status(409).json({ error: `มีผู้ใช้ชื่อ ${username} แล้ว` });
    throw error;
  }
});

app.delete("/api/users/:id", liveOnly, (req, res) => {
  const user = store.users.get(Number(req.params.id));
  if (!user) return res.status(404).json({ error: "ไม่พบผู้ใช้" });
  if (user.role === "live") return res.status(400).json({ error: "ลบผู้ใช้ live ไม่ได้ (ต้องมีคนคุมไลฟ์ 1 คนเสมอ)" });
  store.users.remove(user.id);
  res.json({ ok: true });
});

// The live user resets a media user's password (logs that user out)
app.post("/api/users/:id/password", liveOnly, (req, res) => {
  const user = store.users.get(Number(req.params.id));
  if (!user) return res.status(404).json({ error: "ไม่พบผู้ใช้" });
  if (user.role === "live") return res.status(400).json({ error: "เปลี่ยนรหัสของตัวเองที่ \"เปลี่ยนรหัสผ่านของฉัน\"" });
  if (!validPassword(req.body?.password)) return res.status(400).json({ error: "รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร" });
  store.users.setPassword(user.id, req.body.password);
  res.json({ ok: true });
});

// Anyone logged in changes their own password; their other sessions are logged out
app.post("/api/me/password", (req, res) => {
  if (!req.user?.id) return res.status(400).json({ error: "ยังไม่มีผู้ใช้ในระบบ" });
  const me = store.users.verify(req.user.username, String(req.body?.current ?? ""));
  if (!me) return res.status(400).json({ error: "รหัสผ่านปัจจุบันไม่ถูกต้อง" });
  if (!validPassword(req.body?.password)) return res.status(400).json({ error: "รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร" });
  store.users.setPassword(me.id, req.body.password);
  setSessionCookie(req, res, makeSession(store.users.get(me.id)), SESSION_HOURS * 3600);
  res.json({ ok: true });
});

// Admin is a React single-page app (Vite build in public/admin-dist). The hashed JS/CSS
// are served from /admin/assets; every other /admin or /admin/* path returns the app shell
// and React Router takes over. requireLogin (mounted on /admin above) still guards it all.
const ADMIN_DIST = path.join(__dirname, "public", "admin-dist");
app.use("/admin/assets", express.static(path.join(ADMIN_DIST, "assets")));
app.get(/^\/admin(\/.*)?$/, (req, res) => res.sendFile(path.join(ADMIN_DIST, "index.html")));
// Draft pick/ban graphic for a vMix Web Browser input (1920x1080, transparent; add ?bg=1 for a dark background)
app.get("/draft-overlay", (req, res) => res.sendFile(path.join(__dirname, "public", "draft-overlay.html")));
// draftv2 — same pick/ban data but players sorted by roleid (game slot), no lane dependency
app.get("/draftv2", async (req, res) => {
  try {
    if (!lastVmixData || Date.now() - lastVmixDataAt > 1000) await fetchAndCacheBattleData();
    const d = lastVmixData?.data || {};
    const camps = d.camp_list || [];
    let turn = null;
    for (const camp of camps) {
      for (const p of camp.player_list || []) {
        if (p.banning || p.picking) turn = { campid: camp.campid, action: p.banning ? "ban" : "pick" };
      }
    }
    const result = {
      state: d.state || "",
      state_left_time: d.state_left_time ?? 0,
      paused: !!(d.paused || d.banpick_paused),
      turn,
      event: activeTournament().name || "",
      bo: matchInfo().bo || 0,
      game: matchInfo().game || "",
      // the round picked on the Live page (the LWC draft shows it in the centre)
      round: matchInfo().round || "",
      round_title: matchInfo().title || "",
      teams: camps.filter(c => c.campid === 1 || c.campid === 2).map(camp => {
        const dbTeam = displayTeam(camp.campid, camp.team_name, camp.team_simple_name, (camp.player_list || []).map(p => p.roleid));
        // Sort by pos (in-game seat 1-10) — stable order, no lane mapping needed
        const players = (camp.player_list || []).slice().sort((a, b) => (a.pos || 0) - (b.pos || 0));
        return {
          campid: camp.campid,
          name: dbTeam.name,
          short: dbTeam.short,
          score: dbTeam.series_score || camp.series_score || 0,
          logo: dbTeam.logo,
          players: players.map(p => ({
            lane: playerLane(p.roleid) || seatLaneFor(p.roleid) || "",
            name: p.name || "",
            hero_id: p.heroid || 0,
            hero_image: p.heroid ? getHeroImage(p.heroid, "pick") : "",
            player_image: p.roleid ? getPlayerImage(p.roleid) : "",
            picking: !!p.picking,
            ban_hero_id: p.ban_heroid || 0,
            ban_image: p.ban_heroid ? getHeroImage(p.ban_heroid, "pick") : "",
            banning: !!p.banning
          }))
        };
      })
    };
    res.json(result);
  } catch (err) {
    if (lastVmixData) {
      return res.json({ error: err.message, stale: true });
    }
    res.status(500).json({ error: err.message });
  }
});
app.get("/draft-overlay-v2", (req, res) => res.sendFile(path.join(__dirname, "public", "draft-overlay-v2.html")));
// Event overlays: public/events/<event>/<page>.html at /events/<event>/<page> (see events.js);
// switched on / off per event in the admin (Settings > Events), kept in settings.events
mountEvents(app, {
  dir: path.join(__dirname, "public", "events"),
  getFlags: () => settings.events || {},
  setFlag: (slug, on) => {
    const flags = { ...(settings.events || {}) };
    if (on) delete flags[slug]; else flags[slug] = false;
    settings.events = flags;
    saveSettings();
  },
  liveOnly,
});

// Every overlay / demo / JSON URL on one page, by event (general first, then public/events/*).
// Logged-in users only (the URLs on it stay open, for vMix); others go to the login page and back.
app.get("/endpoints", (req, res) => {
  if (authEnabled() && !readSession(req)) return res.redirect("/login?next=/endpoints");
  const proto = String(req.get("x-forwarded-proto") || req.protocol).split(",")[0].trim();
  const events = listEvents(path.join(__dirname, "public", "events"), settings.events || {});
  res.set("Cache-Control", "no-cache").type("html").send(renderEndpoints(events, `${proto}://${req.get("host")}`));
});
// Post-game scoreboard (1920x1080 full screen); see the comment at the top of the file for URL options
// End-match scoreboard overlay. /endmatch is kept as an alias so old vMix inputs keep working.
app.get(["/endmatch-overlay", "/endmatch"], (req, res) => res.sendFile(path.join(__dirname, "public", "endmatch.html")));
// Player of the Game (the winning team's MVP by default)
app.get("/mvp-overlay", (req, res) => res.sendFile(path.join(__dirname, "public", "mvp-overlay.html")));
// In-game event alerts (TURTLE / LORD slain), transparent, laid over the game feed
app.get("/event-overlay", (req, res) => res.sendFile(path.join(__dirname, "public", "event-overlay.html")));

app.get("/jungle-intro", (req, res) => res.sendFile(path.join(__dirname, "public", "jungle-intro.html")));

app.get("/ingame-hud", (req, res) => res.sendFile(path.join(__dirname, "public", "ingame-hud.html")));

app.get("/newyear-invite", (req, res) => res.sendFile(path.join(__dirname, "public", "newyear-invite.html")));

app.get("/api/status", (req, res) => {
  const players = (liveStatus.players || []).map(p => {
    const reg = store.players.get(p.roleid);
    const team = reg?.team_id ? store.teams.get(reg.team_id) : null;
    return {
      ...p,
      lane: reg?.lane || "",
      registered: Boolean(reg),
      team: team ? team.short : "",
      photo: getPlayerImage(p.roleid, { fallback: false })
    };
  });
  // Older settings.json files have no history yet; start it with the judge in use
  const recentJudges = settings.recentJudges?.length ? settings.recentJudges : [settings.judgeId];
  res.json({
    judgeId: settings.judgeId, recentJudges, teams: settings.teams, scores: settings.scores || { 1: 0, 2: 0 }, lanes: LANES, players, live: liveStatus,
    activeTournament: withLogo(activeTournament()),
    match_info: matchInfo(),
    auth: authEnabled(), // the admin page hides its log-out button when there is no login
    me: { username: req.user.username, role: req.user.role }
  });
});

app.post("/api/teams", liveOnly, (req, res) => {
  const clean = value => String(value ?? "").trim().slice(0, 40);
  // Teams change only when sent, so a score click from another device can't overwrite the matchup
  let teams = settings.teams;
  if (req.body?.teams && typeof req.body.teams === "object") {
    teams = {};
    for (const campid of [1, 2]) {
      const t = req.body.teams[campid] || {};
      teams[campid] = { name: clean(t.name), short: clean(t.short) };
    }
  }
  // Scores are keyed by team short: `scores` replaces the whole map (reset = {}),
  // `score: { short, n }` sets one team only (the +/- buttons, safe with several devices)
  const bo = matchInfo().bo || 0;
  const maxScore = bo > 0 ? Math.ceil(bo / 2) : 99;
  const scoreKey = short => String(short ?? "").trim().toUpperCase().slice(0, 12);
  const scoreVal = n => Math.max(0, Math.min(maxScore, Math.round(Number(n) || 0)));
  let scores = settings.scores || {};
  if (req.body?.scores && typeof req.body.scores === "object") {
    scores = {};
    for (const [short, n] of Object.entries(req.body.scores)) {
      const key = scoreKey(short);
      if (key) scores[key] = scoreVal(n);
    }
  }
  if (req.body?.score && typeof req.body.score === "object") {
    const key = scoreKey(req.body.score.short);
    if (key) scores = { ...scores, [key]: scoreVal(req.body.score.n) };
  }
  try {
    settings = { ...settings, teams, scores };
    saveSettings();
    res.json({ teams, scores });
  } catch (error) {
    console.error("Error in /api/teams:", error.message);
    res.status(500).json({ error: "บันทึกไม่สำเร็จ: " + error.message });
  }
});

app.post("/api/settings", liveOnly, async (req, res) => {
  const judgeId = String(req.body?.judgeId ?? "").trim();
  if (!/^\d+$/.test(judgeId)) return res.status(400).json({ error: "Judge ID ต้องเป็นตัวเลขเท่านั้น" });

  try {
    // Check the ID with the MLBB API before saving; retry briefly if rate limited
    let data;
    for (let attempt = 0; attempt < 6; attempt++) {
      data = await fetchBattleList(judgeId);
      if (data.code !== 10012) break;
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    if (data.code === 10006) return res.status(400).json({ error: `Judge ID ${judgeId} ไม่ใช่บัญชีกรรมการ (MLBB API error 10006)` });
    if (data.code !== 0) return res.status(503).json({ error: `ตรวจสอบกับ MLBB API ไม่ได้ (error ${data.code}: ${data.message}) ลองใหม่อีกครั้ง` });

    // Keep the judge being replaced too (older settings.json files have no history yet)
    const previous = settings.recentJudges?.length ? settings.recentJudges : [settings.judgeId];
    const recentJudges = [judgeId, ...previous.filter(id => id && id !== judgeId)].slice(0, MAX_RECENT_JUDGES);
    settings = { ...settings, judgeId, recentJudges };
    saveSettings();

    const battles = Array.isArray(data.result) ? data.result : [];

    // Forget everything from the previous judge so vMix doesn't keep showing their battle.
    // Reuse the battle list we just fetched, so the next poll doesn't hit the rate limit asking again.
    cachedBattleId = battles.length > 0 ? battles[0].battleid : null;
    cachedBattleIdAt = battles.length > 0 ? Date.now() : 0;
    currentDataId = 0;
    lastVmixData = null;
    lastPostData = null;
    liveStatus = {};

    res.json({ judgeId, battleCount: battles.length, recentBattles: battles.slice(0, 5) });
  } catch (error) {
    console.error("Error in /api/settings:", error.message);
    res.status(500).json({ error: "บันทึกไม่สำเร็จ: " + error.message });
  }
});

// ------------------- theme / tournaments (overlay appearance, set from /admin/tournaments) -------------------
const DEFAULT_ACCENT = "#f2b155";
// The active tournament's accent plus a translucent "dim" version, ready for the overlays' CSS variables
function themePayload() {
  const accent = accentOf(activeTournament());
  const r = parseInt(accent.slice(1, 3), 16), g = parseInt(accent.slice(3, 5), 16), b = parseInt(accent.slice(5, 7), 16);
  return { accent, dim: `rgba(${r}, ${g}, ${b}, 0.35)` };
}
// A division's accent colour: its own, or (empty) its theme's primary colour, else the built-in one
function accentOf(t) {
  if (/^#[0-9a-fA-F]{6}$/.test(t?.accent || "")) return t.accent;
  const primary = t?.theme_id ? store.themes.get(t.theme_id)?.primary_color : "";
  return /^#[0-9a-fA-F]{6}$/.test(primary || "") ? primary : DEFAULT_ACCENT;
}
// A tournament's theme as the overlays use it (CSS variables, fonts, logo, background)
function themeOfTournament(t) {
  const theme = t?.theme_id ? store.themes.get(t.theme_id) : null;
  return themeVars(theme, { logo: themeFileUrl(theme?.id, "logo"), background: themeFileUrl(theme?.id, "bg") });
}
// The tournament's own logo, else its theme's
const eventLogoUrl = id => tournamentLogoUrl(id) || themeFileUrl(store.tournaments.get(id)?.theme_id, "logo");

// Public: the overlays poll this so a colour / event-name change in /admin shows up without editing files.
// ?tournament_id= for another tournament than the active one.
app.get("/api/theme", (req, res) => {
  const other = req.query.tournament_id ? store.tournaments.get(Number(req.query.tournament_id)) : null;
  const t = other || activeTournament();
  res.json({ ...(other ? {} : themePayload()), eventName: t.name || "", theme: themeOfTournament(t) });
});
// Shared script the overlays load to apply the accent at runtime
app.get("/theme.js", (req, res) => res.sendFile(path.join(__dirname, "public", "theme.js")));
app.get("/icon-turtle.png", (req, res) => res.sendFile(path.join(__dirname, "public", "icon-turtle.png")));
app.get("/icon-lord.png", (req, res) => res.sendFile(path.join(__dirname, "public", "icon-lord.png")));
// Public: the active tournament's logo at a stable URL (the draft overlay loads this)
app.get("/event-logo.png", (req, res) => {
  const t = activeTournament();
  // its own logo, else its theme's
  for (const file of [t.id && tournamentLogoPath(t.id), t.theme_id && themeFilePath(t.theme_id, "logo")]) {
    if (file && fs.existsSync(file)) { res.set("Cache-Control", "no-cache"); return res.sendFile(file); }
  }
  res.status(404).end();
});

// Clean a tournament's fields coming from the form
function cleanTournament(body) {
  const bo = Number(body?.bo) || 0;
  const accent = String(body?.accent ?? "").trim();
  return {
    name: String(body?.name ?? "").trim().slice(0, 60),
    bo: [0, 1, 3, 5, 7].includes(bo) ? bo : 0,
    match: String(body?.match ?? "").trim().slice(0, 10),
    game: String(body?.game ?? "").trim().slice(0, 10),
    title: String(body?.title ?? "").trim().slice(0, 40),
    accent: /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : "", // empty: follow the theme's primary colour
    record: body?.record ? 1 : 0,
    category: ["men", "women", "mixed"].includes(body?.category) ? body.category : "",
    theme_id: Number(body?.theme_id) || null // unknown or missing: unchanged (a new one: the first theme)
  };
}
// Add the logo URL and active flag to a tournament row for the client
const withLogo = t => t && { ...t, logo: tournamentLogoUrl(t.id), theme_logo: themeFileUrl(t.theme_id, "logo"), color: accentOf(t) };

app.get("/api/tournaments", (req, res) => {
  res.json({ tournaments: store.tournaments.list().map(withLogo), activeId: activeTournament().id || null });
});

app.post("/api/tournaments", liveOnly, (req, res) => {
  const id = req.body?.id ? Number(req.body.id) : null;
  if (id && !store.tournaments.get(id)) return res.status(404).json({ error: "ไม่พบทัวร์นาเมนต์" });
  const fields = cleanTournament(req.body);
  if (!id && !fields.name) return res.status(400).json({ error: "ต้องใส่ชื่อทัวร์นาเมนต์" });
  if (!fields.category) return res.status(400).json({ error: "ต้องเลือกประเภท ชาย / หญิง / รวม" });
  const t = store.tournaments.save({ id, ...fields });
  res.json(withLogo(t));
});

// Only the theme (the Themes page's "Use for" buttons)
app.post("/api/tournaments/:id/theme", liveOnly, (req, res) => {
  const id = Number(req.params.id), themeId = Number(req.body?.theme_id);
  if (!store.tournaments.get(id)) return res.status(404).json({ error: "ไม่พบทัวร์นาเมนต์" });
  if (!store.themes.get(themeId)) return res.status(404).json({ error: "ไม่พบธีม" });
  store.tournaments.setTheme(id, themeId);
  res.json(withLogo(store.tournaments.get(id)));
});
app.post("/api/tournaments/:id/active", liveOnly, (req, res) => {
  const id = Number(req.params.id);
  if (!store.tournaments.get(id)) return res.status(404).json({ error: "ไม่พบทัวร์นาเมนต์" });
  store.tournaments.setActive(id);
  res.json({ activeId: id });
});

app.delete("/api/tournaments/:id", liveOnly, async (req, res) => {
  const id = Number(req.params.id);
  const t = store.tournaments.get(id);
  if (!t) return res.status(404).json({ error: "ไม่พบทัวร์นาเมนต์" });
  // Never drop the active one: games would silently start recording into another tournament
  if (t.active) return res.status(409).json({ error: "ทัวร์นี้ใช้งานอยู่ — เปลี่ยนทัวร์ที่หน้า Live ก่อนลบ" });
  // Recorded stats go with it, so the client must confirm with ?force=1
  const games = store.tournaments.games(id);
  if (games > 0 && req.query.force !== "1") return res.status(409).json({ error: `ทัวร์นี้มีสถิติ ${games} เกม`, games });
  // Full database copy first; no backup, no delete
  try {
    const file = await store.autoBackup(`tournament-${id}`);
    console.log(`Backup before deleting tournament ${id} (${games} games): ${file}`);
  } catch (err) {
    console.error("Backup before delete failed:", err.message);
    return res.status(500).json({ error: "สำรองข้อมูลก่อนลบไม่สำเร็จ — ยังไม่ได้ลบ" });
  }
  const changes = store.tournaments.remove(id);
  if (!changes) return res.status(404).json({ error: "ไม่พบทัวร์นาเมนต์" });
  fs.rmSync(tournamentLogoPath(id), { force: true });
  res.json({ removed: id, activeId: activeTournament().id || null });
});

// ------------------- themes (how an event looks on the overlays; tournaments pick one) -------------------
const LOCKED_THEME = "ธีม Default แก้ไม่ได้ (เป็นหน้าตาเดิมไว้กลับมาใช้) — กด Copy แล้วแก้ที่ธีมใหม่";
const THEME_FIELDS = ["name", "primary_color", "secondary_color", "font_head", "font_body", "fade_stats", "fade_mvp"];
const THEME_FILES = ["logo", "bg"];
const themeFields = th => Object.fromEntries(THEME_FIELDS.map(k => [k, th[k]]));
// Keep the theme as it is now (fields + logo/background files), for "Restore previous"
function snapshotTheme(id) {
  const th = store.themes.get(id);
  if (!th) return;
  fs.mkdirSync(path.dirname(themePrevPath(id, "bg")), { recursive: true });
  for (const kind of THEME_FILES) {
    if (fs.existsSync(themeFilePath(id, kind))) fs.copyFileSync(themeFilePath(id, kind), themePrevPath(id, kind));
    else fs.rmSync(themePrevPath(id, kind), { force: true });
  }
  store.themes.setPrevious(id, themeFields(th));
}
const themeRow = th => th && {
  ...th, logo: themeFileUrl(th.id, "logo"), background: themeFileUrl(th.id, "bg"),
  tournaments: store.themes.usedBy(th.id)
};
app.get("/api/themes", (req, res) => {
  res.json({ themes: store.themes.list().map(themeRow), fonts: Object.keys(FONTS), laoFonts: LAO_FONTS, defaults: { ...DEFAULT_FONTS, primary: "#e4141b", secondary: "#f5b335" } });
});
// What the overlays would get from unsaved form values (the admin's preview); logo + background as saved
app.get("/api/themes/preview", (req, res) => {
  const id = Number(req.query.id) || null;
  res.json(themeVars({ id, ...cleanTheme(req.query) }, { logo: themeFileUrl(id, "logo"), background: themeFileUrl(id, "bg") }));
});
app.post("/api/themes", liveOnly, (req, res) => {
  const id = req.body?.id ? Number(req.body.id) : null;
  if (id && !store.themes.get(id)) return res.status(404).json({ error: "ไม่พบธีม" });
  if (id && store.themes.get(id).locked) return res.status(403).json({ error: LOCKED_THEME });
  const fields = cleanTheme(req.body);
  if (!fields.name) return res.status(400).json({ error: "ต้องใส่ชื่อธีม" });
  if (id) snapshotTheme(id);
  res.json(themeRow(store.themes.save({ id, ...fields })));
});
// Back to how the theme was before its last change (fields and pictures); again = redo
app.post("/api/themes/:id/restore", liveOnly, (req, res) => {
  const id = Number(req.params.id);
  const th = store.themes.get(id);
  if (!th) return res.status(404).json({ error: "ไม่พบธีม" });
  if (th.locked) return res.status(403).json({ error: LOCKED_THEME });
  const prev = store.themes.previous(id);
  if (!prev) return res.status(400).json({ error: "ยังไม่มีเวอร์ชันก่อนหน้า" });
  // swap the files: current -> .swap, previous -> current, .swap -> previous
  for (const kind of THEME_FILES) {
    const cur = themeFilePath(id, kind), old = themePrevPath(id, kind), tmp = old + ".swap";
    fs.rmSync(tmp, { force: true });
    if (fs.existsSync(cur)) fs.renameSync(cur, tmp);
    if (fs.existsSync(old)) fs.renameSync(old, cur);
    if (fs.existsSync(tmp)) fs.renameSync(tmp, old);
  }
  const now = themeFields(th);
  store.themes.save({ id, ...cleanTheme(prev) });
  store.themes.setPrevious(id, now);
  res.json(themeRow(store.themes.get(id)));
});
// A copy with its logo and background, to start the next event from this one
app.post("/api/themes/:id/copy", liveOnly, (req, res) => {
  const from = store.themes.get(Number(req.params.id));
  if (!from) return res.status(404).json({ error: "ไม่พบธีม" });
  const copy = store.themes.save({ ...themeFields(from), id: null, name: `${from.name} (copy)`.slice(0, 60) });
  for (const kind of ["logo", "bg"]) {
    try { if (fs.existsSync(themeFilePath(from.id, kind))) fs.copyFileSync(themeFilePath(from.id, kind), themeFilePath(copy.id, kind)); } catch {}
  }
  res.json(themeRow(copy));
});
app.delete("/api/themes/:id", liveOnly, (req, res) => {
  const id = Number(req.params.id);
  if (!store.themes.get(id)) return res.status(404).json({ error: "ไม่พบธีม" });
  if (store.themes.get(id).locked) return res.status(403).json({ error: LOCKED_THEME });
  if (!store.themes.remove(id)) return res.status(400).json({ error: "ธีมนี้ยังมีทัวร์ใช้อยู่ (หรือเป็นธีมสุดท้าย) — เปลี่ยนธีมของทัวร์ก่อน" });
  for (const kind of THEME_FILES) {
    fs.rmSync(themeFilePath(id, kind), { force: true });
    fs.rmSync(themePrevPath(id, kind), { force: true });
  }
  res.json({ removed: id });
});
app.delete(["/api/themes/:id/logo", "/api/themes/:id/background"], liveOnly, (req, res) => {
  const id = Number(req.params.id);
  if (!store.themes.get(id)) return res.status(404).json({ error: "ไม่พบธีม" });
  if (store.themes.get(id).locked) return res.status(403).json({ error: LOCKED_THEME });
  snapshotTheme(id);
  fs.rmSync(themeFilePath(id, req.path.endsWith("/logo") ? "logo" : "bg"), { force: true });
  store.themes.touch(id);
  res.json(themeRow(store.themes.get(id)));
});

// ------------------- rounds (stages shared across tournaments; the Live page picks the current one) -------------------
app.get("/api/rounds", (req, res) => {
  res.json({ rounds: store.rounds.list(), current: settings.round || { id: null, match: "", game: "" }, caster: settings.caster || "", item_build: !!settings.item_build });
});

app.post("/api/rounds", liveOnly, (req, res) => {
  const id = req.body?.id ? Number(req.body.id) : null;
  if (id && !store.rounds.get(id)) return res.status(404).json({ error: "ไม่พบรอบ" });
  const bo = Number(req.body?.bo) || 0;
  const fields = {
    name: String(req.body?.name ?? "").trim().slice(0, 40),
    title: String(req.body?.title ?? "").trim().slice(0, 40),
    bo: [0, 1, 3, 5, 7].includes(bo) ? bo : 0
  };
  if (!fields.name) return res.status(400).json({ error: "ต้องใส่ชื่อรอบ" });
  res.json(store.rounds.save({ id, ...fields }));
});

app.delete("/api/rounds/:id", liveOnly, (req, res) => {
  const id = Number(req.params.id);
  const changes = store.rounds.remove(id);
  if (!changes) return res.status(404).json({ error: "ไม่พบรอบ" });
  if (settings.round?.id === id) { settings.round = { id: null, match: "", game: "" }; saveSettings(); }
  res.json({ removed: id });
});

// The casters' names for the in-game HUD (Live page); empty hides the caster bar
app.post("/api/caster", liveOnly, (req, res) => {
  settings.caster = String(req.body?.caster ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  saveSettings();
  res.json({ caster: settings.caster });
});

// ITEM BUILD panel on the LWC in-game HUD, switched on / off from the Live page
app.post("/api/item-build", liveOnly, (req, res) => {
  settings.item_build = !!req.body?.on;
  saveSettings();
  res.json({ item_build: settings.item_build });
});

// The Live page sets the current round + match/game counters that feed the overlays
app.post("/api/round", liveOnly, (req, res) => {
  const id = req.body?.round_id ? Number(req.body.round_id) : null;
  if (id && !store.rounds.get(id)) return res.status(404).json({ error: "ไม่พบรอบ" });
  const match = String(req.body?.match ?? "").trim();
  if (match && !/^[1-9]\d?$/.test(match)) return res.status(400).json({ error: "Match ต้องเป็นตัวเลข 1–99" });
  settings.round = {
    id,
    match,
    game: String(req.body?.game ?? "").trim().slice(0, 10)
  };
  // Re-cap existing scores when round changes
  const bo = matchInfo().bo || 0;
  if (bo > 0) {
    const max = Math.ceil(bo / 2);
    const scores = settings.scores || {};
    for (const key of Object.keys(scores)) {
      scores[key] = Math.min(scores[key], max);
    }
    settings.scores = scores;
  }
  saveSettings();
  res.json({ round: settings.round, match_info: matchInfo() });
});

// ------------------- player records / stats -------------------
// Aggregate the saved rows into per-player totals (and a game list) for the Stats page
function aggregateRecords(tournamentId, roundName) {
  const rows = store.records.rows(tournamentId, roundName);

  // MLBB names an MVP on each side of a game. Like the big leagues, one per game counts here:
  // the winning side's.
  const isMvp = r => !!(r.mvp && r.win);

  // battle → campid → team short, to name the opponent in a player's recent games
  const campTeam = new Map();
  for (const r of rows) {
    if (!campTeam.has(r.battle_id)) campTeam.set(r.battle_id, {});
    if (r.team_short) campTeam.get(r.battle_id)[r.campid] = r.team_short;
  }

  // per player
  const byPlayer = new Map();
  for (const r of rows) {
    let p = byPlayer.get(r.game_id);
    if (!p) {
      p = { game_id: r.game_id, name: r.player_name, team_short: r.team_short, games: 0, kills: 0, deaths: 0, assists: 0, damage: 0, tpSum: 0, tpCount: 0, mvp: 0, wins: 0, heroes: {}, lanes: {}, recent: [] };
      byPlayer.set(r.game_id, p);
    }
    p.recent.push({
      battle_id: r.battle_id, created_at: r.created_at, hero_id: r.hero_id || 0,
      kills: r.kills, deaths: r.deaths, assists: r.assists, damage: r.damage, win: !!r.win, mvp: isMvp(r), lane: r.lane,
      vs: campTeam.get(r.battle_id)?.[r.campid === 1 ? 2 : 1] || ""
    });
    p.name = r.player_name || p.name;         // keep the most recent name/team
    p.team_short = r.team_short || p.team_short;
    p.games += 1;
    p.kills += r.kills; p.deaths += r.deaths; p.assists += r.assists;
    p.damage += r.damage;
    if (r.tp != null) { p.tpSum += r.tp; p.tpCount += 1; }
    p.mvp += isMvp(r) ? 1 : 0; p.wins += r.win;
    if (r.hero_id) p.heroes[r.hero_id] = (p.heroes[r.hero_id] || 0) + 1;
    if (r.lane) p.lanes[r.lane] = (p.lanes[r.lane] || 0) + 1;
  }
  const players = [...byPlayer.values()].map(p => {
    const topHeroId = Object.keys(p.heroes).sort((a, b) => p.heroes[b] - p.heroes[a])[0];
    const lane = Object.keys(p.lanes).sort((a, b) => p.lanes[b] - p.lanes[a])[0] || "";
    const kda = p.deaths ? (p.kills + p.assists) / p.deaths : p.kills + p.assists;
    return {
      game_id: p.game_id, name: p.name, team_short: p.team_short, lane, games: p.games,
      kills: p.kills, deaths: p.deaths, assists: p.assists,
      kda: Math.round(kda * 100) / 100,
      damage: p.damage, damage_avg: Math.round(p.damage / p.games),
      tp_avg: p.tpCount ? Math.round(p.tpSum / p.tpCount) : null,
      mvp: p.mvp, wins: p.wins, winrate: Math.round((p.wins / p.games) * 100),
      top_hero: topHeroId ? { hero_id: Number(topHeroId), name: heroName(topHeroId), image: getHeroImage(Number(topHeroId), "pick"), games: p.heroes[topHeroId] } : null,
      hero_count: Object.keys(p.heroes).length,
      // hero pool, most played first
      hero_pool: Object.entries(p.heroes).sort((a, b) => b[1] - a[1])
        .map(([id, games]) => ({ hero_id: Number(id), name: heroName(id), image: getHeroImage(Number(id), "pick"), games })),
      // last 5 games, newest first
      recent: p.recent.sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 5)
        .map(g => ({ ...g, hero_name: heroName(g.hero_id), hero_image: g.hero_id ? getHeroImage(g.hero_id, "pick") : "" })),
      photo: getPlayerImage(Number(p.game_id)) || getPlayerImage(p.game_id) || ""
    };
  }).sort((a, b) => b.games - a.games || b.kda - a.kda);

  // team ranking: wins / win rate / total kills per registered short
  const byTeam = new Map();
  for (const r of rows) {
    if (!r.team_short) continue;
    let t = byTeam.get(r.team_short);
    if (!t) { t = { short: r.team_short, name: r.team_name, gameSet: new Set(), winSet: new Set(), kills: 0 }; byTeam.set(r.team_short, t); }
    t.name = r.team_name || t.name;
    t.gameSet.add(r.battle_id);
    if (r.win) t.winSet.add(r.battle_id);
    t.kills += r.kills;
  }
  const teams = [...byTeam.values()].map(t => ({
    short: t.short, name: t.name, games: t.gameSet.size, wins: t.winSet.size,
    losses: t.gameSet.size - t.winSet.size,
    winrate: t.gameSet.size ? Math.round((t.winSet.size / t.gameSet.size) * 100) : 0,
    kills: t.kills
  })).sort((a, b) => b.winrate - a.winrate || b.wins - a.wins || b.kills - a.kills);

  // tournament totals
  const gameTimes = new Map(); // battle_id → game_time (seconds)
  let totalKills = 0, totalMvp = 0;
  for (const r of rows) {
    totalKills += r.kills; totalMvp += isMvp(r) ? 1 : 0;
    if (!gameTimes.has(r.battle_id)) gameTimes.set(r.battle_id, r.game_time || 0);
  }
  const durations = [...gameTimes.values()].filter(s => s > 0);
  const totals = {
    games: gameTimes.size,
    players: byPlayer.size,
    kills: totalKills,
    mvp: totalMvp,
    kills_per_game: gameTimes.size ? Math.round((totalKills / gameTimes.size) * 10) / 10 : 0,
    avg_time: durations.length ? Math.round(durations.reduce((s, v) => s + v, 0) / durations.length) : 0,
    longest: durations.length ? Math.max(...durations) : 0,
    shortest: durations.length ? Math.min(...durations) : 0
  };

  // top picks
  const pickCounts = {};
  for (const r of rows) {
    if (!r.hero_id) continue;
    if (!pickCounts[r.hero_id]) pickCounts[r.hero_id] = { hero_id: r.hero_id, picks: 0, wins: 0 };
    pickCounts[r.hero_id].picks++;
    if (r.win) pickCounts[r.hero_id].wins++;
  }
  const topPicks = Object.values(pickCounts)
    .sort((a, b) => b.picks - a.picks)
    .slice(0, 10)
    .map(h => ({ ...h, name: heroName(h.hero_id), win_rate: Math.round((h.wins / h.picks) * 100), pick_rate: totals.games ? Math.round((h.picks / totals.games) * 100) : 0, image: getHeroImage(h.hero_id, "pick") }));

  // top bans
  const banCounts = {};
  for (const b of store.records.banRows(tournamentId, roundName)) {
    if (!b.hero_id) continue;
    banCounts[b.hero_id] = (banCounts[b.hero_id] || 0) + 1;
  }
  const topBans = Object.entries(banCounts)
    .map(([hero_id, bans]) => ({ hero_id: Number(hero_id), name: heroName(hero_id), bans, ban_rate: totals.games ? Math.round((bans / totals.games) * 100) : 0, image: getHeroImage(Number(hero_id), "pick") }))
    .sort((a, b) => b.bans - a.bans)
    .slice(0, 10);

  // per game
  const byGame = new Map();
  for (const r of rows) {
    let g = byGame.get(r.battle_id);
    if (!g) {
      g = { battle_id: r.battle_id, round_name: r.round_name, match_no: r.match_no, game_no: r.game_no, created_at: r.created_at, game_time: r.game_time || 0, teams: {} };
      byGame.set(r.battle_id, g);
    }
    const key = r.campid;
    // A team is "registered" if its short still matches a team in the registry; otherwise the
    // name came straight from the in-game room and should be flagged.
    if (!g.teams[key]) g.teams[key] = { campid: r.campid, short: r.team_short, name: r.team_name, win: r.win, kills: 0, registered: !!r.team_id, players: [], bans: [] };
    g.teams[key].kills += r.kills;
    g.teams[key].players.push({
      game_id: r.game_id, name: r.player_name, lane: r.lane,
      kills: r.kills, deaths: r.deaths, assists: r.assists, damage: r.damage, mvp: !!r.mvp,
      hero_id: r.hero_id || 0, hero_name: heroName(r.hero_id),
      hero_image: r.hero_id ? getHeroImage(r.hero_id, "pick") : "",
      photo: getPlayerImage(Number(r.game_id)) || ""
    });
    if (isMvp(r)) g.mvp = { name: r.player_name, game_id: r.game_id, campid: r.campid, team_short: r.team_short, photo: getPlayerImage(Number(r.game_id)) || "", hero_name: heroName(r.hero_id), hero_image: r.hero_id ? getHeroImage(r.hero_id, "pick") : "" };
  }
  // Banned heroes per game and side, in draft order
  for (const b of store.records.banRows(tournamentId, roundName)) {
    const t = byGame.get(b.battle_id)?.teams[b.campid];
    if (t) t.bans.push({ hero_id: b.hero_id, name: heroName(b.hero_id), order: b.ban_order, image: getHeroImage(b.hero_id, "pick") });
  }
  const games = [...byGame.values()].map(g => {
    const teams = Object.values(g.teams).sort((a, b) => a.campid - b.campid);
    for (const t of teams) {
      t.bans.sort((a, b) => a.order - b.order);
      const laneIdx = l => (LANES.indexOf(l) + 1) || 99; // unknown lane last
      t.players.sort((a, b) => laneIdx(a.lane) - laneIdx(b.lane));
    }
    return { ...g, teams, unregistered: teams.some(t => !t.registered) };
  }).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  return { players, games, rounds: store.records.roundNames(tournamentId), topPicks, topBans, teams, totals };
}

// Player stats for a tournament (default: the active one), optionally filtered to one round
app.get("/api/records", (req, res) => {
  const tournamentId = Number(req.query.tournament_id) || activeTournament().id || null;
  if (!tournamentId) return res.json({ tournament_id: null, players: [], games: [], rounds: [] });
  const round = String(req.query.round || "");
  res.json({ tournament_id: tournamentId, round, ...aggregateRecords(tournamentId, round) });
});

// ------------------- stats overlay (/overlay/stats, controlled from the admin's Stats / Overlay pages) -------------------
const statsOverlay = require("./src/statsOverlay")({
  store, aggregateRecords, getTeamLogo, tournamentLogoUrl: eventLogoUrl, themeOfTournament, accentOf,
  getSettings: () => settings, saveSettings, defaultAccent: DEFAULT_ACCENT
});
const overlayError = (res, err) => res.status(400).json({ error: err.message });
setInterval(() => statsOverlay.tick(), 1000).unref(); // auto-hide + preset loop
// Public: the OBS browser source page and what it should show right now
app.get(["/overlay/stats", "/stats-overlay"], (req, res) => res.sendFile(path.join(__dirname, "public", "stats-overlay.html")));
app.get("/overlay-data/stats", (req, res) => res.json(statsOverlay.publicState()));
// Admin (any logged-in user)
app.get("/api/overlay", (req, res) => res.json({ state: statsOverlay.adminState(), presets: statsOverlay.presets(), metrics: statsOverlay.METRICS, loopIntervals: statsOverlay.LOOP_INTERVALS }));
app.get("/api/overlay/preview", (req, res) => {
  try { res.json({ view: statsOverlay.resolve(statsOverlay.cleanCfg(JSON.parse(String(req.query.cfg || "{}")))) }); }
  catch (err) { overlayError(res, err); }
});
// Finals MVP: the match-ups of a round, and the games + suggested players of the chosen one
app.get("/api/overlay/finals", (req, res) => {
  try { res.json(statsOverlay.finals(Number(req.query.tournament_id), String(req.query.round || ""), [req.query.a, req.query.b], req.query.match_round)); }
  catch (err) { overlayError(res, err); }
});
app.post("/api/overlay/show", (req, res) => {
  try { res.json({ state: statsOverlay.show(req.body?.cfg) }); }
  catch (err) { overlayError(res, err); }
});
app.post("/api/overlay/hide", (req, res) => res.json({ state: statsOverlay.hide() }));
app.post("/api/overlay/loop", (req, res) => {
  try { res.json({ state: statsOverlay.playLoop(req.body?.ids, req.body?.interval) }); }
  catch (err) { overlayError(res, err); }
});
app.post("/api/overlay/presets", (req, res) => {
  try { res.json({ preset: statsOverlay.savePreset(req.body?.name, req.body?.cfg), presets: statsOverlay.presets() }); }
  catch (err) { overlayError(res, err); }
});
app.post("/api/overlay/presets/:id", (req, res) => {
  if (!statsOverlay.renamePreset(req.params.id, req.body?.name)) return res.status(404).json({ error: "ไม่พบ preset" });
  res.json({ presets: statsOverlay.presets() });
});
app.delete("/api/overlay/presets/:id", (req, res) => {
  if (!statsOverlay.removePreset(req.params.id)) return res.status(404).json({ error: "ไม่พบ preset" });
  res.json({ presets: statsOverlay.presets() });
});

// Fetch one finished game's result from the MLBB API and record it in the active tournament.
// Shared by the server's auto-recorder and /api/records/capture. Throws apiError on failure.
async function captureGame(battleId, byHand = false) {
  const postRes = await axios.post(`${API_BASE}/postdata?authkey=${AUTHKEY}&battleid=${battleId}`);
  const d = postRes.data;
  if (d.code !== 0) throw apiError(`MLBB API error ${d.code}: ${d.message}`, 503);
  const winCamp = d?.data?.win_camp;
  if (!winCamp) throw apiError("เกมนี้ยังไม่จบ (ยังไม่มีผู้ชนะ)", 400);
  const camps = (d.data.camp_list || []).filter(c => c.campid === 1 || c.campid === 2).sort((a, b) => a.campid - b.campid);
  const players = (d.data.hero_list || []).filter(p => !p.judger);
  const result = recordFinishedGame(battleId, players, winCamp, camps, d?.data?.game_time || 0, byHand);
  if (result.error) throw apiError(result.error, 500);
  return result;
}

// Record a past game by battle id (Stats page backfill), or the judge's latest game
app.post("/api/records/capture", liveOnly, async (req, res) => {
  try {
    const tour = activeTournament();
    if (!tour?.id || !tour.record) return res.status(400).json({ error: "ทัวร์ที่ใช้งานอยู่ไม่ได้เปิดเก็บสถิติ" });
    const asked = req.body?.battle_id ? String(req.body.battle_id) : "";
    if (asked && !/^\d{5,25}$/.test(asked)) return res.status(400).json({ error: "Battle ID ไม่ถูกต้อง" });
    const battleId = asked || await getLatestBattleId();
    if (!battleId) return res.status(400).json({ error: "ยังไม่มีเกม (หา Battle ID ไม่ได้)" });
    const result = await captureGame(battleId, true);
    res.json({ battle_id: battleId, inserted: result.inserted || 0, duplicate: !!result.duplicate });
  } catch (error) {
    console.error("Error in /api/records/capture:", error.message);
    res.status(error.status || 500).json({ error: error.message || "บันทึกไม่สำเร็จ" });
  }
});

// Recent games of the current judge, each flagged whether it's already saved for this tournament.
// Lets the Live/Stats page backfill a game that was missed (vMix wasn't showing the result screen).
app.get("/api/records/battles", liveOnly, async (req, res) => {
  try {
    const tour = activeTournament();
    const data = await fetchBattleList(settings.judgeId);
    if (data.code !== 0) return res.status(503).json({ error: `ดึงรายการเกมไม่ได้ (error ${data.code})` });
    const battles = (Array.isArray(data.result) ? data.result : []).slice(0, 15).map(b => ({
      battle_id: b.battleid,
      time: b.reporttime,
      recorded: store.records.recordedIn(b.battleid) != null
    }));
    res.json({ tournament_id: tour?.id || null, tournament_name: tour?.name || "", record: !!tour?.record, battles });
  } catch (error) {
    console.error("Error in /api/records/battles:", error.message);
    res.status(500).json({ error: error.message || "ดึงรายการเกมไม่สำเร็จ" });
  }
});

// Fix the team of one side of a saved game; short must be a registered team
app.post("/api/records/games/:battleId/team", liveOnly, (req, res) => {
  const tournamentId = Number(req.body?.tournament_id) || activeTournament().id;
  const campid = Number(req.body?.campid);
  if (!tournamentId) return res.status(400).json({ error: "ไม่พบทัวร์นาเมนต์" });
  if (campid !== 1 && campid !== 2) return res.status(400).json({ error: "ฝั่งไม่ถูกต้อง" });
  const team = store.teams.byShort(String(req.body?.short || ""));
  if (!team) return res.status(400).json({ error: "ไม่พบทีมนี้ในทีมที่ลงทะเบียน" });
  const changed = store.records.setGameTeam(tournamentId, req.params.battleId, campid, team.short, team.name);
  if (!changed) return res.status(404).json({ error: "ไม่พบเกมนี้ในสถิติ" });
  res.json({ changed, short: team.short, name: team.name });
});

// Move saved games to another round. body: { tournament_id, battle_ids: [], round_id | null }
app.post("/api/records/games/round", liveOnly, (req, res) => {
  const tournamentId = Number(req.body?.tournament_id);
  const ids = (Array.isArray(req.body?.battle_ids) ? req.body.battle_ids : []).map(String).filter(id => /^\d{5,25}$/.test(id));
  const roundId = req.body?.round_id ? Number(req.body.round_id) : null;
  if (!tournamentId || !ids.length) return res.status(400).json({ error: "เลือกเกมก่อน" });
  if (roundId && !store.rounds.get(roundId)) return res.status(404).json({ error: "ไม่พบรอบ" });
  const changed = store.records.setGamesRound(tournamentId, ids, roundId);
  if (!changed) return res.status(404).json({ error: "ไม่พบเกมนี้ในสถิติ" });
  res.json({ changed, round: roundId ? store.rounds.get(roundId).name : "" });
});

// Remove one saved game (fix a mistake / a wrong matchup)
app.delete("/api/records/games/:battleId", liveOnly, async (req, res) => {
  const tournamentId = Number(req.query.tournament_id) || activeTournament().id;
  if (!tournamentId) return res.status(400).json({ error: "ไม่พบทัวร์นาเมนต์" });
  if (!store.records.hasGame(tournamentId, req.params.battleId)) return res.status(404).json({ error: "ไม่พบเกมนี้ในสถิติ" });
  // Full database copy first; no backup, no delete
  try {
    const file = await store.autoBackup(`game-${req.params.battleId}`);
    console.log(`Backup before deleting game ${req.params.battleId}: ${file}`);
  } catch (err) {
    console.error("Backup before delete failed:", err.message);
    return res.status(500).json({ error: "สำรองข้อมูลก่อนลบไม่สำเร็จ — ยังไม่ได้ลบ" });
  }
  const removed = store.records.removeGame(tournamentId, req.params.battleId);
  if (!removed) return res.status(404).json({ error: "ไม่พบเกมนี้ในสถิติ" });
  res.json({ removed });
});

// Express 5 calls this callback with an error too, e.g. when the port is taken
app.listen(PORT, err => {
  if (err?.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already used by another program. Close it, or start on another port, e.g. PORT=3100 npm start`);
    process.exit(1);
  }
  if (err) throw err;
  console.log(`Proxy running at http://localhost:${PORT}/vmix-data`);
  console.log(`Proxy running at http://localhost:${PORT}/ingame`);
  console.log(`Proxy running at http://localhost:${PORT}/draft`);
  console.log(`Draft overlay:   http://localhost:${PORT}/draft-overlay`);
  console.log(`End-match:       http://localhost:${PORT}/endmatch-overlay`);
  console.log(`Player of game:  http://localhost:${PORT}/mvp-overlay`);

  console.log(`Admin page:      http://localhost:${PORT}/admin`);
  if (!authEnabled()) console.warn("No logins yet: /admin is open to anyone who can reach this server. Create the live user on the admin page, or set ADMIN_PASSWORD in .env.");
});
