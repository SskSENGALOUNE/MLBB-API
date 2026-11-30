const express = require("express");
const axios = require("axios");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { Jimp, HorizontalAlign, VerticalAlign } = require("jimp");


const equipNames = require("./equipNames");
const app = express();

// Settings and secrets come from api/.env (not committed; copy .env.example to start).
// Values already set in the real environment win, e.g. PORT=3100 npm start
try {
  process.loadEnvFile(path.join(__dirname, ".env"));
} catch (err) {
  if (err.code !== "ENOENT") throw err;
}

const AUTHKEY = process.env.MLBB_AUTHKEY;
if (!AUTHKEY) {
  console.error("MLBB_AUTHKEY is missing. Copy .env.example to .env in the api folder and put the authkey in it.");
  process.exit(1);
}
const PORT = Number(process.env.PORT) || 3000;
const API_BASE = process.env.MLBB_API_BASE || "https://esportsdata-sg.mobilelegends.com";
// Only re-check which battle is latest every few seconds, so each vMix poll costs one API call instead of two
const BATTLE_LIST_TTL = 5000;

let currentDataId = 0;
let cachedBattleId = null;
let cachedBattleIdAt = 0;
// Last good responses, served again when the API errors (e.g. 10012 "request fast") so graphics don't go blank
let lastVmixData = null;
let lastPostData = null;
// What the admin page shows; updated on every /vmix-data poll
let liveStatus = {};

// Settings changed from the admin page, kept in settings.json so they survive a restart
const SETTINGS_FILE = path.join(__dirname, "settings.json");
// teams: display names per side (campid 1 = blue, 2 = red); empty means use the name from the API
// players: per Game ID (roleid) settings, e.g. { "56852599": { lane: "jungle" } }
const DEFAULT_SETTINGS = {
  judgeId: "76751172",
  teams: { 1: { name: "", short: "" }, 2: { name: "", short: "" } },
  players: {},
  // Last judge IDs that passed the check in /admin, newest first, for one-click switching
  recentJudges: []
};
const MAX_RECENT_JUDGES = 5;

// Pick slots in the Draft pick PSD, in order (left to right for the blue side, mirrored for red)
const LANES = ["exp", "jungle", "mid", "roam", "gold"];
const PLAYER_DIR = path.join(__dirname, "images", "players");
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

// The API's team names are set in-game and can differ between endpoints, so the admin page can override them
function displayTeam(campid, apiName, apiShort) {
  const custom = settings.teams?.[campid] || {};
  return {
    name: custom.name || apiName || `Camp ${campid}`,
    short: custom.short || apiShort || ""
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

// Helper to get hero image path based on ID and type (pick or ban)
function getHeroImage(heroId, type = 'pick') {
  const basePath = path.join(__dirname, `images/${type}`);
  const extensions = ['.JPG', '.jpg', '.png', '.jpeg'];
  for (const ext of extensions) {
    const filePath = path.join(basePath, `${heroId}${ext}`);
    if (fs.existsSync(filePath)) {
      return `http://localhost:${PORT}/images/${type}/${heroId}${ext}`;
    }
  }
  return '';
}

// Player photos are stored as images/players/<roleid>.png; _default.png is the silhouette for players without one
function playerPhotoPath(roleid) {
  return path.join(PLAYER_DIR, `${roleid}.png`);
}

function getPlayerImage(roleid, { fallback = true } = {}) {
  for (const file of [`${roleid}.png`, ...(fallback ? ["_default.png"] : [])]) {
    const filePath = path.join(PLAYER_DIR, file);
    if (fs.existsSync(filePath)) {
      // ?v= changes when the photo is replaced, so vMix doesn't keep showing a cached old photo
      return `http://localhost:${PORT}/images/players/${file}?v=${Math.round(fs.statSync(filePath).mtimeMs)}`;
    }
  }
  return '';
}

// Item icons are stored as images/items/<equipment id>.png; '' when we have no icon for that item
function getItemImage(itemId) {
  if (!itemId || !fs.existsSync(path.join(__dirname, "images", "items", `${itemId}.png`))) return "";
  return `http://localhost:${PORT}/images/items/${itemId}.png`;
}

// Battle spell icons are stored as images/spells/<skillid>.png. Only IDs whose spell is known get a
// file; the 12 icons by spell name are in images/spells/library/ to copy in once an ID is confirmed
function getSpellImage(skillId) {
  if (!skillId || !fs.existsSync(path.join(__dirname, "images", "spells", `${skillId}.png`))) return "";
  return `http://localhost:${PORT}/images/spells/${skillId}.png`;
}

// Team logos are stored as images/teams/<SHORT NAME>.png (the short name set in /admin)
function getTeamLogo(key) {
  if (!key) return "";
  const file = path.join(__dirname, "images", "teams", `${key}.png`);
  if (!fs.existsSync(file)) return "";
  return `http://localhost:${PORT}/images/teams/${encodeURIComponent(key)}.png?v=${Math.round(fs.statSync(file).mtimeMs)}`;
}

// 8634 -> "8.6K", 950 -> "950"
function formatGold(n) {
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
    score: camp.score ?? 0,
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
    return { state: d.state || "", game_time, roomname: d.roomname || "", teams };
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
      teams: teams.map(t => {
        const camp = camps.find(c => c.campid === t.campid) || {};
        return {
          campid: t.campid,
          name: t.name,
          short: t.short,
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


// ------------------- /vmix-data (Live Game Data with Pick/Ban Orders) -------------------
// Same handler serves three routes:
//   /vmix-data         full raw data (add ?slim=1 for the trimmed shape)
//   /ingame            trimmed scoreboard + players only
//   /draft             trimmed pick/ban only
app.get(["/vmix-data", "/ingame", "/draft"], async (req, res) => {
  // Which trimmed view to send: the route decides, or ?view= / ?slim= on /vmix-data
  const view = req.path === "/ingame" ? "ingame"
    : req.path === "/draft" ? "draft"
    : req.query.view;
  const slim = view !== undefined || req.query.slim !== undefined;
  try {
    const battleId = await getLatestBattleId();

    const dataRes = await axios.post(
      `${API_BASE}/battledata?authkey=${AUTHKEY}&battleid=${battleId}&dataid=${currentDataId}`
    );
    const battleData = dataRes.data;
    if (battleData.code !== 0) throw apiError(`MLBB API error ${battleData.code}: ${battleData.message}`, 503);

    currentDataId = battleData.dataid;
    const state = battleData.data?.state;
    liveStatus = {
      battleId,
      roomname: battleData.data?.roomname,
      state,
      gameTime: battleData.data?.game_time,
      // Names as the API sends them, so the admin page can show them next to the overrides
      apiTeams: (battleData.data?.camp_list || [])
        .filter(camp => Array.isArray(camp.player_list) && camp.player_list.some(p => !p.judger))
        .map(camp => ({ campid: camp.campid, name: camp.team_name, short: camp.team_simple_name })),
      // Players in the room, for the admin page's photo and lane settings
      players: (battleData.data?.camp_list || []).flatMap(camp => (camp.player_list || [])
        .filter(p => !p.judger)
        .map(p => ({ campid: camp.campid, roleid: p.roleid, name: p.name, pos: p.pos }))),
      updatedAt: Date.now(),
      error: null
    };

    // Add draft pick and ban list by order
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
        const team = displayTeam(camp.campid, camp.team_name, camp.team_simple_name);
        const teamName = team.name;
        camp.team_name = team.name;
        camp.team_simple_name = team.short;
        camp.game_time = formattedTime;
        camp.total_money = (typeof camp.total_money === 'number' && camp.total_money >= 1000)
          ? Math.round(camp.total_money / 100) / 10 + 'k'
          : camp.total_money?.toString() || '0';

        // Add state_left_time to each camp (if available at top level)
        camp.state_left_time = battleData?.data?.state_left_time;

        camp.player_list = camp.player_list.map(player => {
          const pickImage = (player.heroid) ? getHeroImage(player.heroid, 'pick') : '';
          const banImage = (player.ban_heroid) ? getHeroImage(player.ban_heroid, 'ban') : '';
          const playerImage = getPlayerImage(player.roleid);
          const lane = settings.players?.[player.roleid]?.lane || "";

          // Add to pick/ban lists (use roleid instead of player name)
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
            // Player photo until a hero is picked, then the hero
            slot_image: pickImage || playerImage,
            lane,
            equip_names: Array.isArray(player.equip_list) ? player.equip_list.map(eid => equipNames[eid] || "") : []
          };
        });
        camp.lane_slots = laneSlots(camp.player_list);

        return camp;
      });
    }

    // Sort pick/ban lists by order
    pickList.sort((a, b) => a.pick_order - b.pick_order);
    banList.sort((a, b) => a.ban_order - b.ban_order);

    // Print draft pick/ban lists and camp_list in terminal for debugging
    // console.log('Draft Picks:', JSON.stringify(pickList, null, 2));
    // console.log('Draft Bans:', JSON.stringify(banList, null, 2));
    // console.log('Camp List:', JSON.stringify(battleData.data.camp_list, null, 2));

    // If the game state is 'end', automatically trigger the /postdata logic
    // if (state === 'end') {
    //   try {
    //     const judgeRes = await axios.post(`https://esportsdata-sg.mobilelegends.com/battlelist/judge?authkey=${AUTHKEY}&judgeid=${JUDGEID}`);
    //     const battles = judgeRes.data.result;
    //     if (battles && battles.length > 0) {
    //       const latestBattle = battles[0];
    //       const battleId = latestBattle.battleid;
    //       const postRes = await axios.post(`https://esportsdata-sg.mobilelegends.com/postdata?authkey=${AUTHKEY}&battleid=${battleId}`);
    //       const postData = postRes.data;
    //       // Optionally, log or process postData here
    //       console.log('Auto /postdata result:', JSON.stringify(postData, null, 2));
    //     }
    //   } catch (err) {
    //     console.error('Auto /postdata error:', err.message);
    //   }
    // }

    lastVmixData = {
      ...battleData,
      state_left_time: battleData?.data?.state_left_time,
      draft: {
        picks: pickList,
        bans: banList
      }
    };
    if (slim) return res.json(buildSlimVmix(lastVmixData.data, pickList, banList, view));
    res.json(lastVmixData);
  } catch (error) {
    console.error("Error in /vmix-data:", error.message);
    liveStatus = { ...liveStatus, error: error.message, errorAt: Date.now() };
    if (lastVmixData) {
      if (slim) {
        return res.json({ ...buildSlimVmix(lastVmixData.data, lastVmixData.draft?.picks, lastVmixData.draft?.bans, view), stale: true });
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
      const team = displayTeam(camp.campid, camp.team_name, camp.team_simple_name);
      return {
        team: team.name,
        team_short: team.short,
        is_win: camp.campid === winCamp,
        mvp: mvp ? {
          player_name: mvp.name,
          heroid: mvp.heroid,
          lane: settings.players?.[mvp.roleid]?.lane || seatLaneFor(mvp.roleid) || "",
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
      const team = displayTeam(camp.campid, camp.team_name, camp.team_simple_name);
      const campPlayers = players
        .filter(p => p.campid === camp.campid)
        .map(p => ({ ...p, lane: settings.players?.[p.roleid]?.lane || seatLaneFor(p.roleid) || "" }));
      return {
        campid: camp.campid,
        name: team.name,
        short: team.short,
        logo: getTeamLogo(team.short || team.name),
        is_win: camp.campid === winCamp,
        kills: campPlayers.reduce((sum, p) => sum + (p.kill_num || 0), 0),
        gold: camp.total_money || 0,
        gold_text: formatGold(camp.total_money),
        tower: camp.kill_tower || 0,
        lord: camp.kill_lord || 0,
        turtle: camp.kill_totoise ?? camp.kill_tortoise ?? 0, // the API spells it "totoise" here
        red_buff: camp.red_buff_num || 0,
        blue_buff: camp.blue_buff_num || 0,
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
          // Team participation: (kills + assists) / team kills, in %; the API calls it offered_rate
          tp: p.offered_rate ?? null,
          spell_id: p.skillid || 0,
          spell_image: getSpellImage(p.skillid),
          mvp: !!p.mvp,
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
      teams
    };
    // A specific battle asked for by ?battleid= is a one-off; keep the cache for the live game
    if (!requested) lastPostData = result;
    res.json(result);
  } catch (error) {
    console.error("Error in /postdata:", error.message);
    if (lastPostData && !requested) return res.json({ ...lastPostData, stale: true });
    res.status(error.status || 500).json({ error: error.message || "Error retrieving post-match data" });
  }
});

// ------------------- /admin (change settings without editing code) -------------------
const isRoleId = value => /^\d+$/.test(String(value));

// Password for /admin and /api/* (everything that changes settings or photos), set in .env.
// The read-only URLs vMix uses (/draft, /ingame, /postdata, /vmix-data, /draft-overlay, /images)
// stay open. Without ADMIN_PASSWORD nothing is locked, which is fine on a local machine only.
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";

// Compare via hashes so the check takes the same time whatever the input
function sameSecret(a, b) {
  const hash = value => crypto.createHash("sha256").update(String(value)).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

// HTTP Basic auth: the browser shows its own login box and remembers it until it is closed
function requireAdmin(req, res, next) {
  if (!ADMIN_PASSWORD) return next();
  const [scheme, encoded] = (req.headers.authorization || "").split(" ");
  if (scheme === "Basic" && encoded) {
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    const split = decoded.indexOf(":");
    const user = decoded.slice(0, split);
    const pass = decoded.slice(split + 1);
    if (split !== -1 && sameSecret(user, ADMIN_USER) && sameSecret(pass, ADMIN_PASSWORD)) return next();
    console.warn(`Admin login failed from ${req.ip}`);
  }
  res.set("WWW-Authenticate", 'Basic realm="MLBB Admin", charset="UTF-8"');
  res.status(401).send("Login required");
}

// Before any /admin or /api route, so all of them are covered
app.use(["/admin", "/api"], requireAdmin);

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

app.use(express.json());

app.post("/api/players/:roleid", (req, res) => {
  const { roleid } = req.params;
  const lane = String(req.body?.lane ?? "");
  if (!isRoleId(roleid)) return res.status(400).json({ error: "Game ID ไม่ถูกต้อง" });
  if (lane && !LANES.includes(lane)) return res.status(400).json({ error: "เลนไม่ถูกต้อง" });

  try {
    settings = { ...settings, players: { ...settings.players, [roleid]: { ...settings.players?.[roleid], lane } } };
    saveSettings();
    res.json({ roleid, lane });
  } catch (error) {
    console.error("Error in /api/players:", error.message);
    res.status(500).json({ error: "บันทึกไม่สำเร็จ: " + error.message });
  }
});

app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.html")));
// Draft pick/ban graphic for a vMix Web Browser input (1920x1080, transparent; add ?bg=1 for a dark background)
app.get("/draft-overlay", (req, res) => res.sendFile(path.join(__dirname, "public", "draft-overlay.html")));
// Post-game scoreboard (1920x1080 full screen); see the comment at the top of the file for URL options
app.get("/postgame-overlay", (req, res) => res.sendFile(path.join(__dirname, "public", "postgame-overlay.html")));
// Player of the Game (the winning team's MVP by default)
app.get("/mvp-overlay", (req, res) => res.sendFile(path.join(__dirname, "public", "mvp-overlay.html")));

app.get("/api/status", (req, res) => {
  const players = (liveStatus.players || []).map(p => ({
    ...p,
    lane: settings.players?.[p.roleid]?.lane || "",
    photo: getPlayerImage(p.roleid, { fallback: false })
  }));
  // Older settings.json files have no history yet; start it with the judge in use
  const recentJudges = settings.recentJudges?.length ? settings.recentJudges : [settings.judgeId];
  res.json({ judgeId: settings.judgeId, recentJudges, teams: settings.teams, lanes: LANES, players, live: liveStatus });
});

app.post("/api/teams", (req, res) => {
  const clean = value => String(value ?? "").trim().slice(0, 40);
  const teams = {};
  for (const campid of [1, 2]) {
    const t = req.body?.teams?.[campid] || {};
    teams[campid] = { name: clean(t.name), short: clean(t.short) };
  }
  try {
    settings = { ...settings, teams };
    saveSettings();
    res.json({ teams });
  } catch (error) {
    console.error("Error in /api/teams:", error.message);
    res.status(500).json({ error: "บันทึกไม่สำเร็จ: " + error.message });
  }
});

app.post("/api/settings", async (req, res) => {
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
  console.log(`Post-game:       http://localhost:${PORT}/postgame-overlay`);
  console.log(`Player of game:  http://localhost:${PORT}/mvp-overlay`);

  console.log(`Admin page:      http://localhost:${PORT}/admin`);
  if (!ADMIN_PASSWORD) console.warn("ADMIN_PASSWORD is not set: /admin is open to anyone who can reach this server.");
});
