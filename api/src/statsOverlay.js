// Stats overlay: what /overlay/stats shows on air, chosen from the admin page.
// The admin picks a scene for a tournament + round and presses ON AIR (or plays a loop of presets);
// the overlay page polls /overlay-data/stats and animates the change in.
// State lives in settings.json (statsOverlay, overlayPresets, overlayPlaylist) so it survives a restart.
const crypto = require("crypto");

const METRICS = {
  kda: { label: "Top KDA", unit: "KDA", fmt: v => Number(v || 0).toFixed(2) },
  kills: { label: "Top Kills", unit: "Kills", fmt: v => String(v || 0) },
  assists: { label: "Top Assists", unit: "Assists", fmt: v => String(v || 0) },
  damage_avg: { label: "Top Damage", unit: "Avg damage", fmt: v => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v || 0)) },
  mvp: { label: "Top MVP", unit: "MVP", fmt: v => String(v || 0) }
};
const SCENES = ["top5", "player", "h2h", "heroes", "standings", "allstar", "duel", "lower"];
const HIDE_AFTER = [0, 10, 15, 30, 60];
const POSITIONS = ["center", "left", "right"];
const BACKGROUNDS = ["clear", "full", "glass", "solid"];
const LOOP_INTERVALS = [5, 8, 10, 15, 20, 30, 60];
const LANES = ["exp", "jungle", "mid", "roam", "gold"];
const LANE_LABEL = { exp: "EXP", jungle: "Jungle", mid: "Mid", roam: "Roam", gold: "Gold" };
const DIVISION = { men: "Men", women: "Women", mixed: "Mixed" };

// Strip the host so the overlay loads images from whichever host served it
const local = u => String(u || "").replace(/^https?:\/\/[^/]+/, "");
const one = n => (Math.round(n * 10) / 10).toFixed(1);
const fmtSecs = s => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "-");

module.exports = function createStatsOverlay({ store, aggregateRecords, getTeamLogo, tournamentLogoUrl, getSettings, saveSettings, defaultAccent }) {
  // ---- config checking ----
  const twoTeams = raw => {
    const t = Array.isArray(raw.teams) ? raw.teams.map(s => String(s || "").trim()) : [];
    if (!t[0] || !t[1]) throw new Error("เลือกทีมให้ครบ 2 ทีม");
    if (t[0] === t[1]) throw new Error("เลือกทีมที่ต่างกัน");
    return [t[0], t[1]];
  };
  const needPlayer = raw => {
    const id = String(raw.game_id || "").trim();
    if (!id) throw new Error("เลือกผู้เล่นก่อน");
    return id;
  };

  function cleanCfg(raw = {}) {
    const scene = SCENES.includes(raw.scene) ? raw.scene : null;
    if (!scene) throw new Error("เลือก scene ก่อน");
    const tournament_id = Number(raw.tournament_id);
    if (!tournament_id || !store.tournaments.get(tournament_id)) throw new Error("ไม่พบทัวร์นาเมนต์");
    const cfg = { scene, tournament_id, round: String(raw.round || "").slice(0, 100) };
    const hide = Number(raw.hide_after) || 0;
    cfg.hide_after = HIDE_AFTER.includes(hide) ? hide : 0;
    // the lower-third always sits at the bottom
    if (scene !== "lower") cfg.position = POSITIONS.includes(raw.position) ? raw.position : "center";
    cfg.bg = BACKGROUNDS.includes(raw.bg) ? raw.bg : "clear";
    // a full-screen graphic fills the frame: always centred, and a lower-third keeps its own bar
    if (cfg.bg === "full") { if (scene === "lower") cfg.bg = "solid"; else cfg.position = "center"; }
    if (scene === "top5") cfg.metric = METRICS[raw.metric] ? raw.metric : "kills";
    if (scene === "player") cfg.game_id = needPlayer(raw);
    if (scene === "h2h") cfg.teams = twoTeams(raw);
    if (scene === "heroes") cfg.hero_kind = ["both", "pick", "ban"].includes(raw.hero_kind) ? raw.hero_kind : "both";
    if (scene === "duel") {
      cfg.teams = twoTeams(raw);
      if (!LANES.includes(raw.lane)) throw new Error("เลือกตำแหน่ง (lane) ก่อน");
      cfg.lane = raw.lane;
    }
    if (scene === "lower") {
      cfg.lower_kind = raw.lower_kind === "leaders" ? "leaders" : "player";
      if (cfg.lower_kind === "player") cfg.game_id = needPlayer(raw);
      else cfg.metric = METRICS[raw.metric] ? raw.metric : "kills";
    }
    return cfg;
  }

  // Short label for the admin's ON AIR bar and presets
  function labelOf(cfg) {
    if (!cfg) return "";
    const tour = store.tournaments.get(cfg.tournament_id);
    const div = DIVISION[tour?.category] || "";
    const withDiv = s => `${s}${div ? ` · ${div}` : ""}`;
    const playerName = id => store.players.get(id)?.name || id;
    switch (cfg.scene) {
      case "top5": return withDiv(METRICS[cfg.metric]?.label || "Top 5");
      case "player": return `Player · ${playerName(cfg.game_id)}`;
      case "h2h": return `${cfg.teams[0]} vs ${cfg.teams[1]}`;
      case "heroes": return withDiv(cfg.hero_kind === "pick" ? "Top Picks" : cfg.hero_kind === "ban" ? "Top Bans" : "Hero Meta");
      case "standings": return withDiv("Team Standings");
      case "allstar": return withDiv("All-Star per Lane");
      case "duel": return `Lane Duel · ${LANE_LABEL[cfg.lane]} · ${cfg.teams[0]} vs ${cfg.teams[1]}`;
      case "lower": return cfg.lower_kind === "player" ? `Lower-third · ${playerName(cfg.game_id)}` : `Lower-third · ${METRICS[cfg.metric]?.label}`;
      default: return cfg.scene;
    }
  }

  // ---- what the overlay draws ----
  function resolve(cfg) {
    const tour = store.tournaments.get(cfg.tournament_id);
    if (!tour) throw new Error("ไม่พบทัวร์นาเมนต์");
    const agg = aggregateRecords(tour.id, cfg.round);
    const rows = store.records.rows(tour.id, cfg.round);
    if (!rows.length) throw new Error("ยังไม่มีข้อมูลในทัวร์/รอบนี้");

    // team short → logo (prefer the registered team the games were saved under)
    const logos = {};
    for (const r of rows) {
      if (!r.team_short || logos[r.team_short]) continue;
      const reg = r.team_id ? store.teams.get(r.team_id) : null;
      logos[r.team_short] = local(getTeamLogo(reg || r.team_short));
    }
    const teamNames = {};
    for (const t of agg.teams) teamNames[t.short] = t.name;

    const category = DIVISION[tour.category] ? tour.category : "mixed";
    const head = {
      scene: cfg.scene,
      position: cfg.position || "center",
      bg: cfg.bg || "clear",
      tournament: tour.name,
      tournament_logo: tournamentLogoUrl(tour.id) || "",
      round: cfg.round || "",
      division: DIVISION[category],
      category,
      // the tournament's theme colour (set in /admin/tournaments), same as the draft / end-match / MVP overlays
      color: /^#[0-9a-f]{6}$/i.test(tour.accent || "") ? tour.accent : defaultAccent
    };
    const playerCard = p => ({
      game_id: p.game_id, name: p.name || p.game_id, team: p.team_short || "", team_logo: logos[p.team_short] || "",
      lane: p.lane || "", photo: local(p.photo)
    });
    const heroesOf = p => p.hero_pool.slice(0, 3).map(h => ({ name: h.name, image: local(h.image), games: h.games }));
    const findPlayer = id => {
      const p = agg.players.find(x => String(x.game_id) === String(id));
      if (!p) throw new Error("ผู้เล่นคนนี้ยังไม่มีเกมในทัวร์/รอบนี้");
      return p;
    };
    const ranked = metric => [...agg.players].sort((a, b) => (b[metric] ?? 0) - (a[metric] ?? 0) || b.games - a.games);
    const playerStats = p => ({
      ...playerCard(p), team_name: teamNames[p.team_short] || "",
      games: p.games, wins: p.wins, winrate: p.winrate,
      kills: p.kills, deaths: p.deaths, assists: p.assists, kda: p.kda.toFixed(2),
      damage_avg: METRICS.damage_avg.fmt(p.damage_avg), mvp: p.mvp,
      heroes: heroesOf(p)
    });

    switch (cfg.scene) {
      case "top5": {
        const m = METRICS[cfg.metric];
        return {
          ...head, title: m.label, unit: m.unit,
          items: ranked(cfg.metric).slice(0, 5).map((p, i) => ({
            rank: i + 1, ...playerCard(p),
            value: m.fmt(p[cfg.metric]),
            detail: `${p.kills}/${p.deaths}/${p.assists} · ${p.games} game${p.games === 1 ? "" : "s"}`
          }))
        };
      }

      case "player": {
        const p = findPlayer(cfg.game_id);
        return {
          ...head, title: "Player Spotlight",
          player: {
            ...playerStats(p),
            recent: p.recent.map(g => ({ win: g.win, mvp: g.mvp, hero: local(g.hero_image), k: g.kills, d: g.deaths, a: g.assists, vs: g.vs }))
          }
        };
      }

      case "h2h": {
        const [a, b] = cfg.teams;
        const side = short => {
          const t = agg.teams.find(x => x.short === short);
          if (!t) throw new Error(`ทีม ${short} ยังไม่มีเกมในทัวร์/รอบนี้`);
          const mine = rows.filter(r => r.team_short === short);
          const times = new Map(), heroes = {};
          for (const r of mine) {
            times.set(r.battle_id, r.game_time || 0);
            if (r.hero_id) heroes[r.hero_id] = (heroes[r.hero_id] || 0) + 1;
          }
          const durations = [...times.values()].filter(s => s > 0);
          const avg = durations.length ? Math.round(durations.reduce((s, v) => s + v, 0) / durations.length) : 0;
          const star = agg.players.filter(p => p.team_short === short).sort((x, y) => y.kda - x.kda || y.games - x.games)[0];
          const pool = agg.players.flatMap(p => p.hero_pool);
          const heroList = Object.entries(heroes).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([id]) => {
            const h = pool.find(x => x.hero_id === Number(id));
            return { name: h?.name || "", image: local(h?.image) };
          });
          return {
            short, name: t.name || short, logo: logos[short] || "",
            games: t.games, wins: t.wins, losses: t.losses, winrate: t.winrate,
            kills_per_game: t.games ? one(t.kills / t.games) : "0",
            avg_time: fmtSecs(avg),
            star: star ? { ...playerCard(star), kda: star.kda.toFixed(2), kda_line: `${star.kills}/${star.deaths}/${star.assists}` } : null,
            heroes: heroList
          };
        };
        const left = side(a), right = side(b);
        // meetings: games where these two teams faced each other
        const meet = { games: 0, [a]: 0, [b]: 0 };
        for (const g of agg.games) {
          const shorts = g.teams.map(t => t.short);
          if (!shorts.includes(a) || !shorts.includes(b)) continue;
          meet.games++;
          const w = g.teams.find(t => t.win);
          if (w) meet[w.short]++;
        }
        return { ...head, title: "Head to Head", teams: [left, right], meetings: { games: meet.games, wins: [meet[a], meet[b]] } };
      }

      case "heroes": {
        const hero = h => ({ name: h.name, image: local(h.image) });
        const picks = agg.topPicks.slice(0, 5).map(h => ({ ...hero(h), count: h.picks, rate: h.pick_rate, win_rate: h.win_rate }));
        const bans = agg.topBans.slice(0, 5).map(h => ({ ...hero(h), count: h.bans, rate: h.ban_rate }));
        const kind = cfg.hero_kind;
        if ((kind === "pick" && !picks.length) || (kind === "ban" && !bans.length)) throw new Error("ยังไม่มีข้อมูล hero ในทัวร์/รอบนี้");
        return {
          ...head, kind, games: agg.totals.games,
          title: kind === "pick" ? "Top Picks" : kind === "ban" ? "Top Bans" : "Hero Meta",
          picks: kind === "ban" ? [] : picks, bans: kind === "pick" ? [] : bans
        };
      }

      case "standings": {
        return {
          ...head, title: "Team Standings",
          teams: agg.teams.slice(0, 10).map((t, i) => ({
            rank: i + 1, short: t.short, name: t.name || t.short, logo: logos[t.short] || "",
            games: t.games, wins: t.wins, losses: t.losses, winrate: t.winrate,
            kills_per_game: t.games ? one(t.kills / t.games) : "0"
          }))
        };
      }

      case "allstar": {
        const lanes = LANES.map(lane => {
          const p = agg.players.filter(x => x.lane === lane).sort((a, b) => b.kda - a.kda || b.games - a.games)[0];
          return p ? { lane, label: LANE_LABEL[lane], ...playerCard(p), kda: p.kda.toFixed(2), kda_line: `${p.kills}/${p.deaths}/${p.assists}`, games: p.games } : { lane, label: LANE_LABEL[lane], empty: true };
        });
        if (lanes.every(l => l.empty)) throw new Error("ยังไม่มีผู้เล่นที่มีตำแหน่ง (lane)");
        return { ...head, title: "All-Star Team", lanes };
      }

      case "duel": {
        const side = short => {
          const p = agg.players.filter(x => x.team_short === short && x.lane === cfg.lane).sort((a, b) => b.games - a.games)[0];
          if (!p) throw new Error(`ทีม ${short} ไม่มีผู้เล่นตำแหน่ง ${LANE_LABEL[cfg.lane]} ในทัวร์/รอบนี้`);
          return {
            ...playerStats(p),
            kills_pg: one(p.kills / p.games), deaths_pg: one(p.deaths / p.games), assists_pg: one(p.assists / p.games),
            damage_raw: p.damage_avg
          };
        };
        return { ...head, title: "Lane Duel", lane: cfg.lane, lane_label: LANE_LABEL[cfg.lane], players: [side(cfg.teams[0]), side(cfg.teams[1])] };
      }

      case "lower": {
        if (cfg.lower_kind === "player") {
          return { ...head, title: "", kind: "player", player: playerStats(findPlayer(cfg.game_id)) };
        }
        const m = METRICS[cfg.metric];
        return {
          ...head, kind: "leaders", title: m.label,
          items: ranked(cfg.metric).slice(0, 3).map((p, i) => ({ rank: i + 1, ...playerCard(p), value: m.fmt(p[cfg.metric]) }))
        };
      }
    }
    throw new Error("ไม่รู้จัก scene นี้");
  }

  // ---- on-air state ----
  let cache = { rev: -1, view: null };
  const state = () => {
    const s = getSettings();
    if (!s.statsOverlay) s.statsOverlay = { on: false, cfg: null, shownAt: 0, rev: 0 };
    return s.statsOverlay;
  };
  const loop = () => {
    const s = getSettings();
    if (!s.overlayPlaylist) s.overlayPlaylist = { on: false, ids: [], interval: 10, index: 0, nextAt: 0 };
    return s.overlayPlaylist;
  };
  const presetList = () => getSettings().overlayPresets || [];
  const hideAt = st => (st.on && st.cfg?.hide_after ? st.shownAt + st.cfg.hide_after * 1000 : 0);

  // Put a config on air (resolving it first, so nothing changes when there is nothing to show)
  function put(rawCfg) {
    const cfg = cleanCfg(rawCfg);
    const view = resolve(cfg);
    const st = state();
    Object.assign(st, { on: true, cfg, shownAt: Date.now(), rev: st.rev + 1 });
    cache = { rev: st.rev, view };
    return cfg;
  }
  function stopLoop() {
    const pl = loop();
    if (pl.on) pl.on = false;
  }

  // Next preset of the loop; presets that can't be shown (deleted tournament, no data) are skipped
  function advance() {
    const pl = loop();
    const presets = presetList();
    for (let tries = 0; tries < pl.ids.length; tries++) {
      pl.index = (pl.index + 1) % pl.ids.length;
      const p = presets.find(x => x.id === pl.ids[pl.index]);
      if (!p) continue;
      try { put({ ...p.cfg, hide_after: 0 }); pl.nextAt = Date.now() + pl.interval * 1000; return true; }
      catch { /* try the next one */ }
    }
    pl.on = false;
    return false;
  }

  // What is on air follows the data: a game recorded (or a name fixed) while a scene is up changes
  // the numbers on screen. Checked every REFRESH_MS; a new rev only when the view really changed.
  const REFRESH_MS = 5000;
  let checkedAt = 0;
  function refresh() {
    const st = state();
    if (!st.on || !st.cfg || cache.rev !== st.rev || !cache.view) return false;
    let view;
    try { view = resolve(st.cfg); } catch { return false; } // keep what is on screen
    if (JSON.stringify(view) === JSON.stringify(cache.view)) return false;
    st.rev++;
    cache = { rev: st.rev, view };
    return true;
  }

  // Called every second by the server: auto-hide, the loop, and live data
  function tick() {
    const st = state(), pl = loop();
    let dirty = false;
    if (pl.on && Date.now() >= pl.nextAt) { advance(); dirty = true; }
    if (!pl.on && st.on && hideAt(st) && Date.now() >= hideAt(st)) { st.on = false; st.rev++; dirty = true; }
    if (Date.now() - checkedAt >= REFRESH_MS) {
      checkedAt = Date.now();
      try { if (refresh()) dirty = true; } catch { /* never break the tick */ }
    }
    if (dirty) saveSettings();
  }

  function adminState() {
    const st = state(), pl = loop();
    const presets = presetList();
    return {
      on: st.on, cfg: st.cfg, label: labelOf(st.cfg), shownAt: st.shownAt, hideAt: pl.on ? 0 : hideAt(st), rev: st.rev,
      loop: pl.on ? {
        ids: pl.ids, interval: pl.interval, index: pl.index, count: pl.ids.length, nextAt: pl.nextAt,
        current: presets.find(p => p.id === pl.ids[pl.index])?.name || ""
      } : null
    };
  }

  return {
    METRICS: Object.fromEntries(Object.entries(METRICS).map(([k, m]) => [k, m.label])),
    LOOP_INTERVALS,
    cleanCfg, resolve, labelOf, tick, adminState,

    // what the overlay page polls (public)
    publicState() {
      const st = state();
      if (!st.on || !st.cfg) return { rev: st.rev, on: false };
      if (cache.rev !== st.rev || !cache.view) {
        try { cache = { rev: st.rev, view: resolve(st.cfg) }; }
        catch { cache = { rev: st.rev, view: null }; }
      }
      return { rev: st.rev, on: !!cache.view, view: cache.view };
    },

    show(rawCfg) {
      put(rawCfg);
      stopLoop(); // a manual ON AIR takes over from the loop
      saveSettings();
      return adminState();
    },

    hide() {
      const st = state();
      stopLoop();
      if (st.on) { st.on = false; st.rev++; }
      saveSettings();
      return adminState();
    },

    // Rotate through presets every `interval` seconds until HIDE (or a manual ON AIR)
    playLoop(ids, interval) {
      const presets = presetList();
      const list = (Array.isArray(ids) ? ids : []).map(String).filter(id => presets.some(p => p.id === id));
      if (list.length < 2) throw new Error("เลือก preset อย่างน้อย 2 อัน");
      const secs = Number(interval);
      const pl = loop();
      Object.assign(pl, { on: true, ids: [...new Set(list)], interval: LOOP_INTERVALS.includes(secs) ? secs : 10, index: -1 });
      if (!advance()) { saveSettings(); throw new Error("ไม่มี preset ไหนที่มีข้อมูลให้แสดง"); }
      saveSettings();
      return adminState();
    },

    presets() {
      return presetList().map(p => ({ ...p, label: labelOf(p.cfg) }));
    },
    savePreset(name, rawCfg) {
      const cfg = cleanCfg(rawCfg);
      const s = getSettings();
      const preset = { id: crypto.randomBytes(4).toString("hex"), name: String(name || "").trim().slice(0, 60) || labelOf(cfg), cfg };
      s.overlayPresets = [...presetList(), preset];
      saveSettings();
      return preset;
    },
    renamePreset(id, name) {
      const p = presetList().find(x => x.id === id);
      if (!p) return false;
      p.name = String(name || "").trim().slice(0, 60) || labelOf(p.cfg);
      saveSettings();
      return true;
    },
    removePreset(id) {
      const s = getSettings();
      const before = presetList().length;
      s.overlayPresets = presetList().filter(p => p.id !== id);
      const pl = loop();
      if (pl.on && pl.ids.includes(id)) {
        pl.ids = pl.ids.filter(x => x !== id);
        if (pl.ids.length < 2) pl.on = false;
        else if (pl.index >= pl.ids.length) pl.index = 0;
      }
      saveSettings();
      return before !== s.overlayPresets.length;
    }
  };
};
