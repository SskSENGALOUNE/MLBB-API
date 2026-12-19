// Stats overlay: what /overlay/stats shows on air, chosen from the admin page.
// The admin picks a scene (Top 5 / Player / Team vs Team) for a tournament + round and presses ON AIR;
// the overlay page polls /overlay-data/stats and animates the change in.
// State lives in settings.json (statsOverlay + overlayPresets) so it survives a restart.
const crypto = require("crypto");

const METRICS = {
  kda: { label: "Top KDA", unit: "KDA", fmt: v => Number(v || 0).toFixed(2) },
  kills: { label: "Top Kills", unit: "Kills", fmt: v => String(v || 0) },
  assists: { label: "Top Assists", unit: "Assists", fmt: v => String(v || 0) },
  damage_avg: { label: "Top Damage", unit: "Avg damage", fmt: v => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v || 0)) },
  mvp: { label: "Top MVP", unit: "MVP", fmt: v => String(v || 0) }
};
const SCENES = ["top5", "player", "h2h"];
const HIDE_AFTER = [0, 10, 15, 30, 60];
const DIVISION = { men: "Men", women: "Women", mixed: "Mixed" };
const DIVISION_COLOR = { men: "#38bdf8", women: "#ec4899" };

// Strip the host so the overlay loads images from whichever host served it
const local = u => String(u || "").replace(/^https?:\/\/[^/]+/, "");
const kdaOf = (k, d, a) => Math.round((d ? (k + a) / d : k + a) * 100) / 100;

module.exports = function createStatsOverlay({ store, aggregateRecords, getTeamLogo, tournamentLogoUrl, getSettings, saveSettings, defaultAccent }) {
  // ---- config checking ----
  function cleanCfg(raw = {}) {
    const scene = SCENES.includes(raw.scene) ? raw.scene : null;
    if (!scene) throw new Error("เลือก scene ก่อน");
    const tournament_id = Number(raw.tournament_id);
    if (!tournament_id || !store.tournaments.get(tournament_id)) throw new Error("ไม่พบทัวร์นาเมนต์");
    const cfg = { scene, tournament_id, round: String(raw.round || "").slice(0, 100) };
    const hide = Number(raw.hide_after) || 0;
    cfg.hide_after = HIDE_AFTER.includes(hide) ? hide : 0;
    if (scene === "top5") cfg.metric = METRICS[raw.metric] ? raw.metric : "kills";
    if (scene === "player") {
      cfg.game_id = String(raw.game_id || "").trim();
      if (!cfg.game_id) throw new Error("เลือกผู้เล่นก่อน");
    }
    if (scene === "h2h") {
      const t = Array.isArray(raw.teams) ? raw.teams.map(s => String(s || "").trim()) : [];
      if (!t[0] || !t[1]) throw new Error("เลือกทีมให้ครบ 2 ทีม");
      if (t[0] === t[1]) throw new Error("เลือกทีมที่ต่างกัน");
      cfg.teams = [t[0], t[1]];
    }
    return cfg;
  }

  // Short label for the admin's ON AIR bar and presets
  function labelOf(cfg) {
    if (!cfg) return "";
    const tour = store.tournaments.get(cfg.tournament_id);
    const div = DIVISION[tour?.category] || "";
    if (cfg.scene === "top5") return `${METRICS[cfg.metric]?.label || "Top 5"}${div ? ` · ${div}` : ""}`;
    if (cfg.scene === "player") {
      const p = store.players.get(cfg.game_id);
      return `Player · ${p?.name || cfg.game_id}`;
    }
    if (cfg.scene === "h2h") return `${cfg.teams[0]} vs ${cfg.teams[1]}`;
    return cfg.scene;
  }

  // ---- what the overlay draws ----
  function resolve(cfg) {
    const tour = store.tournaments.get(cfg.tournament_id);
    if (!tour) throw new Error("ไม่พบทัวร์นาเมนต์");
    const agg = aggregateRecords(tour.id, cfg.round);
    const rows = store.records.rows(tour.id, cfg.round);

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
      tournament: tour.name,
      tournament_logo: tournamentLogoUrl(tour.id) || "",
      round: cfg.round || "",
      division: DIVISION[category],
      category,
      color: DIVISION_COLOR[category] || (/^#[0-9a-f]{6}$/i.test(tour.accent || "") ? tour.accent : defaultAccent)
    };
    const playerCard = p => ({
      game_id: p.game_id, name: p.name || p.game_id, team: p.team_short || "", team_logo: logos[p.team_short] || "",
      lane: p.lane || "", photo: local(p.photo)
    });

    if (cfg.scene === "top5") {
      const m = METRICS[cfg.metric];
      const list = [...agg.players].sort((a, b) => (b[cfg.metric] ?? 0) - (a[cfg.metric] ?? 0) || b.games - a.games).slice(0, 5);
      if (!list.length) throw new Error("ยังไม่มีข้อมูลในทัวร์/รอบนี้");
      return {
        ...head, title: m.label, unit: m.unit,
        items: list.map((p, i) => ({
          rank: i + 1, ...playerCard(p),
          value: m.fmt(p[cfg.metric]),
          detail: `${p.kills}/${p.deaths}/${p.assists} · ${p.games} game${p.games === 1 ? "" : "s"}`
        }))
      };
    }

    if (cfg.scene === "player") {
      const p = agg.players.find(x => String(x.game_id) === cfg.game_id);
      if (!p) throw new Error("ผู้เล่นคนนี้ยังไม่มีเกมในทัวร์/รอบนี้");
      return {
        ...head, title: "Player Spotlight",
        player: {
          ...playerCard(p), team_name: teamNames[p.team_short] || "",
          games: p.games, wins: p.wins, winrate: p.winrate,
          kills: p.kills, deaths: p.deaths, assists: p.assists, kda: p.kda.toFixed(2),
          damage_avg: METRICS.damage_avg.fmt(p.damage_avg), mvp: p.mvp,
          heroes: p.hero_pool.slice(0, 3).map(h => ({ name: h.name, image: local(h.image), games: h.games })),
          recent: p.recent.map(g => ({ win: g.win, mvp: g.mvp, hero: local(g.hero_image), k: g.kills, d: g.deaths, a: g.assists, vs: g.vs }))
        }
      };
    }

    // h2h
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
      const heroList = Object.entries(heroes).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([id]) => {
        const pick = agg.topPicks.find(h => h.hero_id === Number(id));
        const fromPlayer = agg.players.flatMap(p => p.hero_pool).find(h => h.hero_id === Number(id));
        const h = pick || fromPlayer;
        return { name: h?.name || "", image: local(h?.image) };
      });
      return {
        short, name: t.name || short, logo: logos[short] || "",
        games: t.games, wins: t.wins, losses: t.losses, winrate: t.winrate,
        kills_per_game: t.games ? (t.kills / t.games).toFixed(1) : "0",
        avg_time: avg ? `${Math.floor(avg / 60)}:${String(avg % 60).padStart(2, "0")}` : "-",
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

  // ---- on-air state ----
  let cache = { rev: -1, view: null, error: "" };
  const state = () => {
    const s = getSettings();
    if (!s.statsOverlay) s.statsOverlay = { on: false, cfg: null, shownAt: 0, rev: 0 };
    return s.statsOverlay;
  };
  const hideAt = st => (st.on && st.cfg?.hide_after ? st.shownAt + st.cfg.hide_after * 1000 : 0);
  // Turn it off once its auto-hide time has passed
  function current() {
    const st = state();
    if (st.on && hideAt(st) && Date.now() >= hideAt(st)) {
      st.on = false; st.rev++; saveSettings();
    }
    return st;
  }

  return {
    METRICS: Object.fromEntries(Object.entries(METRICS).map(([k, m]) => [k, m.label])),
    cleanCfg, resolve, labelOf,

    // what the overlay page polls (public)
    publicState() {
      const st = current();
      if (!st.on || !st.cfg) return { rev: st.rev, on: false };
      if (cache.rev !== st.rev) {
        try { cache = { rev: st.rev, view: resolve(st.cfg), error: "" }; }
        catch (err) { cache = { rev: st.rev, view: null, error: err.message }; }
      }
      return { rev: st.rev, on: !!cache.view, view: cache.view };
    },

    // for the admin's ON AIR bar
    adminState() {
      const st = current();
      return { on: st.on, cfg: st.cfg, label: labelOf(st.cfg), shownAt: st.shownAt, hideAt: hideAt(st), rev: st.rev };
    },

    show(rawCfg) {
      const cfg = cleanCfg(rawCfg);
      const view = resolve(cfg); // fails here, before going on air, when there is nothing to show
      const st = state();
      Object.assign(st, { on: true, cfg, shownAt: Date.now(), rev: st.rev + 1 });
      cache = { rev: st.rev, view, error: "" };
      saveSettings();
      return this.adminState();
    },

    hide() {
      const st = state();
      if (st.on) { st.on = false; st.rev++; saveSettings(); }
      return this.adminState();
    },

    presets() {
      return (getSettings().overlayPresets || []).map(p => ({ ...p, label: labelOf(p.cfg) }));
    },
    savePreset(name, rawCfg) {
      const cfg = cleanCfg(rawCfg);
      const s = getSettings();
      const list = s.overlayPresets || [];
      const preset = { id: crypto.randomBytes(4).toString("hex"), name: String(name || "").trim().slice(0, 60) || labelOf(cfg), cfg };
      s.overlayPresets = [...list, preset];
      saveSettings();
      return preset;
    },
    removePreset(id) {
      const s = getSettings();
      const before = (s.overlayPresets || []).length;
      s.overlayPresets = (s.overlayPresets || []).filter(p => p.id !== id);
      saveSettings();
      return before !== s.overlayPresets.length;
    }
  };
};
