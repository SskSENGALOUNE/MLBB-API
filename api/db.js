// SQLite storage for users, teams and players (api/data.db, created on first start).
// settings.json still holds the live-room settings: judge ID, recent judges and per-side team names.
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const Database = require("better-sqlite3");

// DB_FILE in .env / the environment points elsewhere (e.g. a test database); default api/data.db
const db = new Database(process.env.DB_FILE || path.join(__dirname, "data.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

const LANES = ["exp", "jungle", "mid", "roam", "gold"];

db.exec(`
  CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- role 'live' = the one person running the broadcast (everything);
  -- role 'media' = prepares teams, logos, players and photos only
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('live', 'media')),
    pw_version    INTEGER NOT NULL DEFAULT 1,   -- bumped on password change, logs old sessions out
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- At most one live user
  CREATE UNIQUE INDEX IF NOT EXISTS users_one_live ON users (role) WHERE role = 'live';

  CREATE TABLE IF NOT EXISTS teams (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    short      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- game_id = the in-game Game ID (roleid in the MLBB API). Photo: images/players/<game_id>.png
  CREATE TABLE IF NOT EXISTS players (
    game_id    TEXT PRIMARY KEY,
    name       TEXT NOT NULL DEFAULT '',
    team_id    INTEGER REFERENCES teams (id) ON DELETE SET NULL,
    lane       TEXT NOT NULL DEFAULT '' CHECK (lane IN ('', 'exp', 'jungle', 'mid', 'roam', 'gold')),
    -- 1 = substitute. A sub keeps their own lane; a starter is sub = 0 with a lane (one per lane per team)
    sub        INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS players_team ON players (team_id);

  -- Tournaments / events. One row is the "active" one whose name, logo, series info and
  -- accent colour feed the overlays. Logo file: images/logo/tournament-<id>.png
  CREATE TABLE IF NOT EXISTS tournaments (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL DEFAULT '',
    bo         INTEGER NOT NULL DEFAULT 0,
    match      TEXT NOT NULL DEFAULT '',
    game       TEXT NOT NULL DEFAULT '',
    title      TEXT NOT NULL DEFAULT '',
    accent     TEXT NOT NULL DEFAULT '#f2b155',
    active     INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Rounds / stages shared across tournaments (e.g. "รอบ 4 ทีม", "GRAND FINAL").
  -- The Live page picks the current round; its title + best-of feed the overlays.
  CREATE TABLE IF NOT EXISTS rounds (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL DEFAULT '',
    title      TEXT NOT NULL DEFAULT '',
    bo         INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

`);

// ---- migrations for columns added after the first release ----
const tournamentColNames = db.prepare("PRAGMA table_info(tournaments)").all().map(c => c.name);
if (!tournamentColNames.includes("record")) {
  db.exec("ALTER TABLE tournaments ADD COLUMN record INTEGER NOT NULL DEFAULT 0");
}
// category: '' | 'men' | 'women' | 'mixed' (division of the event)
if (!tournamentColNames.includes("category")) {
  db.exec("ALTER TABLE tournaments ADD COLUMN category TEXT NOT NULL DEFAULT ''");
}

// Themes: how an event looks on the overlays (colours, fonts; logo + background are files in
// images/themes). Tournaments point at one, so an event's divisions share it. An empty colour or
// font means "the overlay's own default", so a new theme changes nothing until something is picked.
db.exec(`
  CREATE TABLE IF NOT EXISTS themes (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL DEFAULT '',
    primary_color   TEXT NOT NULL DEFAULT '',
    secondary_color TEXT NOT NULL DEFAULT '',
    font_head  TEXT NOT NULL DEFAULT '',
    font_body  TEXT NOT NULL DEFAULT '',
    -- how much the background photo is toned down behind text, in %: dark veil on the stats
    -- scenes, light veil on the MVP card
    fade_stats INTEGER NOT NULL DEFAULT 60,
    fade_mvp   INTEGER NOT NULL DEFAULT 30,
    -- the built-in look (the first theme): read-only, so today's look is always there to go back to
    locked     INTEGER NOT NULL DEFAULT 0,
    -- the fields before the last change (JSON), for "Restore previous"
    previous   TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
{
  const themeColNames = db.prepare("PRAGMA table_info(themes)").all().map(c => c.name);
  if (!themeColNames.includes("fade_stats")) db.exec("ALTER TABLE themes ADD COLUMN fade_stats INTEGER NOT NULL DEFAULT 60");
  if (!themeColNames.includes("fade_mvp")) db.exec("ALTER TABLE themes ADD COLUMN fade_mvp INTEGER NOT NULL DEFAULT 30");
  if (!themeColNames.includes("previous")) db.exec("ALTER TABLE themes ADD COLUMN previous TEXT NOT NULL DEFAULT ''");
  if (!themeColNames.includes("locked")) {
    db.exec("ALTER TABLE themes ADD COLUMN locked INTEGER NOT NULL DEFAULT 0");
    db.exec("UPDATE themes SET locked = 1 WHERE id = (SELECT MIN(id) FROM themes) AND name = 'Default'");
  }
}
if (!tournamentColNames.includes("theme_id")) {
  db.exec("ALTER TABLE tournaments ADD COLUMN theme_id INTEGER REFERENCES themes (id) ON DELETE SET NULL");
}
// Every tournament has a theme: the first one, made from today's look (all defaults)
if (!db.prepare("SELECT 1 FROM themes LIMIT 1").get()) {
  db.prepare("INSERT INTO themes (name, locked) VALUES ('Default', 1)").run();
}
db.prepare("UPDATE tournaments SET theme_id = (SELECT MIN(id) FROM themes) WHERE theme_id IS NULL").run();

const teamColNames = db.prepare("PRAGMA table_info(teams)").all().map(c => c.name);
if (!teamColNames.includes("category")) {
  db.exec("ALTER TABLE teams ADD COLUMN category TEXT NOT NULL DEFAULT ''");
}

// sub: before it existed, a player with no lane was the sub
const playerColNames = db.prepare("PRAGMA table_info(players)").all().map(c => c.name);
if (!playerColNames.includes("sub")) {
  db.exec("ALTER TABLE players ADD COLUMN sub INTEGER NOT NULL DEFAULT 0; UPDATE players SET sub = 1 WHERE lane = '';");
}

// ---------- recorded stats (schema v2) ----------
// games        one row per finished game; battle_id is the game's own id, so a game can
//              belong to one tournament only. Deleting a tournament deletes its games.
// game_teams   the two sides of a game. team_id links the registry; team_short/team_name are
//              the names at the time, used when the team isn't (or is no longer) registered.
// player_records / ban_records hang off a game; deleting a game deletes them.
// round_id links the round; round_name keeps the name at the time.
const STATS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS games (
    battle_id     TEXT PRIMARY KEY,
    tournament_id INTEGER NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
    round_id      INTEGER REFERENCES rounds (id) ON DELETE SET NULL,
    round_name    TEXT NOT NULL DEFAULT '',
    match_no      TEXT NOT NULL DEFAULT '',
    game_no       TEXT NOT NULL DEFAULT '',
    game_time     INTEGER NOT NULL DEFAULT 0,
    win_campid    INTEGER CHECK (win_campid IN (1, 2)),
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS games_tour ON games (tournament_id);

  CREATE TABLE IF NOT EXISTS game_teams (
    battle_id  TEXT NOT NULL REFERENCES games (battle_id) ON DELETE CASCADE,
    campid     INTEGER NOT NULL CHECK (campid IN (1, 2)),
    team_id    INTEGER REFERENCES teams (id) ON DELETE SET NULL,
    team_short TEXT NOT NULL DEFAULT '',
    team_name  TEXT NOT NULL DEFAULT '',
    win        INTEGER NOT NULL DEFAULT 0 CHECK (win IN (0, 1)),
    PRIMARY KEY (battle_id, campid)
  );
  CREATE INDEX IF NOT EXISTS game_teams_team ON game_teams (team_id);

  CREATE TABLE IF NOT EXISTS player_records (
    id          INTEGER PRIMARY KEY,
    battle_id   TEXT NOT NULL,
    campid      INTEGER NOT NULL,
    game_id     TEXT NOT NULL DEFAULT '',
    player_name TEXT NOT NULL DEFAULT '',
    hero_id     INTEGER NOT NULL DEFAULT 0,
    lane        TEXT NOT NULL DEFAULT '',
    kills       INTEGER NOT NULL DEFAULT 0,
    deaths      INTEGER NOT NULL DEFAULT 0,
    assists     INTEGER NOT NULL DEFAULT 0,
    gold        INTEGER NOT NULL DEFAULT 0,
    damage      INTEGER NOT NULL DEFAULT 0,
    tp          REAL,
    level       INTEGER NOT NULL DEFAULT 0,
    mvp         INTEGER NOT NULL DEFAULT 0 CHECK (mvp IN (0, 1)),
    FOREIGN KEY (battle_id, campid) REFERENCES game_teams (battle_id, campid) ON DELETE CASCADE,
    UNIQUE (battle_id, game_id)
  );
  CREATE INDEX IF NOT EXISTS player_records_side ON player_records (battle_id, campid);
  CREATE INDEX IF NOT EXISTS player_records_player ON player_records (game_id);

  CREATE TABLE IF NOT EXISTS ban_records (
    battle_id TEXT NOT NULL REFERENCES games (battle_id) ON DELETE CASCADE,
    campid    INTEGER NOT NULL CHECK (campid IN (1, 2)),
    hero_id   INTEGER NOT NULL,
    ban_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (battle_id, campid, ban_order)
  );

  -- Games an admin deleted. Automatic recording skips them; recording one by hand clears the mark.
  CREATE TABLE IF NOT EXISTS deleted_games (
    battle_id  TEXT PRIMARY KEY,
    deleted_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Each team's total gold through a game, for the gold graph: one row every 15 s of game time,
  -- written while the game is live (before it is in games, so no foreign key). gold_1 = left (camp 1).
  CREATE TABLE IF NOT EXISTS gold_timeline (
    battle_id TEXT    NOT NULL,
    game_sec  INTEGER NOT NULL,
    gold_1    INTEGER NOT NULL,
    gold_2    INTEGER NOT NULL,
    PRIMARY KEY (battle_id, game_sec)
  );
`;

// v1 kept everything per player row (tournament_id, team_short, round_name ... repeated 10x per game)
const v1RecordCols = db.prepare("PRAGMA table_info(player_records)").all().map(c => c.name);
if (v1RecordCols.includes("tournament_id")) {
  db.transaction(() => {
    if (!v1RecordCols.includes("game_time")) db.exec("ALTER TABLE player_records ADD COLUMN game_time INTEGER NOT NULL DEFAULT 0");
    const hasBans = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ban_records'").get();
    // old indexes keep their names after a rename and would block the new ones
    db.exec(`DROP INDEX IF EXISTS player_records_tour; DROP INDEX IF EXISTS player_records_player; DROP INDEX IF EXISTS ban_records_tour;
      ALTER TABLE player_records RENAME TO player_records_v1;`);
    if (hasBans) db.exec("ALTER TABLE ban_records RENAME TO ban_records_v1");
    db.exec(STATS_SCHEMA);

    // only games whose tournament still exists; a game kept once (its first tournament)
    db.exec(`
      INSERT INTO games (battle_id, tournament_id, round_id, round_name, match_no, game_no, game_time, win_campid, created_at)
      SELECT r.battle_id, r.tournament_id,
             (SELECT id FROM rounds WHERE name = r.round_name AND r.round_name <> '' ORDER BY id LIMIT 1),
             r.round_name, r.match_no, r.game_no, MAX(r.game_time),
             (SELECT campid FROM player_records_v1 w WHERE w.battle_id = r.battle_id AND w.win = 1 AND w.campid IN (1, 2) LIMIT 1),
             MIN(r.created_at)
      FROM player_records_v1 r
      WHERE r.tournament_id IN (SELECT id FROM tournaments)
        AND r.id = (SELECT MIN(id) FROM player_records_v1 f WHERE f.battle_id = r.battle_id AND f.tournament_id IN (SELECT id FROM tournaments))
      GROUP BY r.battle_id;

      INSERT INTO game_teams (battle_id, campid, team_id, team_short, team_name, win)
      SELECT r.battle_id, r.campid,
             (SELECT id FROM teams t WHERE t.short = r.team_short AND r.team_short <> ''),
             MAX(r.team_short), MAX(r.team_name), MAX(r.win)
      FROM player_records_v1 r JOIN games g ON g.battle_id = r.battle_id AND g.tournament_id = r.tournament_id
      WHERE r.campid IN (1, 2)
      GROUP BY r.battle_id, r.campid;

      INSERT OR IGNORE INTO player_records (id, battle_id, campid, game_id, player_name, hero_id, lane,
        kills, deaths, assists, gold, damage, tp, level, mvp)
      SELECT r.id, r.battle_id, r.campid, r.game_id, r.player_name, r.hero_id, r.lane,
        r.kills, r.deaths, r.assists, r.gold, r.damage, r.tp, r.level, CASE WHEN r.mvp THEN 1 ELSE 0 END
      FROM player_records_v1 r JOIN games g ON g.battle_id = r.battle_id AND g.tournament_id = r.tournament_id
      WHERE r.campid IN (1, 2);
    `);
    if (hasBans) db.exec(`
      INSERT OR IGNORE INTO ban_records (battle_id, campid, hero_id, ban_order)
      SELECT b.battle_id, b.campid, b.hero_id, b.ban_order
      FROM ban_records_v1 b JOIN games g ON g.battle_id = b.battle_id AND g.tournament_id = b.tournament_id
      WHERE b.campid IN (1, 2) AND b.hero_id > 0;
    `);

    // every kept player row must have come across, or nothing changes
    const want = db.prepare(`SELECT COUNT(*) n FROM player_records_v1 r JOIN games g
      ON g.battle_id = r.battle_id AND g.tournament_id = r.tournament_id WHERE r.campid IN (1, 2)`).get().n;
    const got = db.prepare("SELECT COUNT(*) n FROM player_records").get().n;
    if (want !== got) throw new Error(`stats migration: expected ${want} player rows, got ${got}`);
    const bad = db.prepare("PRAGMA foreign_key_check").all();
    if (bad.length) throw new Error(`stats migration: ${bad.length} foreign key problems`);

    db.exec("DROP TABLE player_records_v1");
    if (hasBans) db.exec("DROP TABLE ban_records_v1");
    console.log(`DB: stats moved to schema v2 (${db.prepare("SELECT COUNT(*) n FROM games").get().n} games, ${got} player rows)`);
  })();
} else {
  db.exec(STATS_SCHEMA);
}

// At most one active tournament (enforced by the database, like users_one_live)
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS tournaments_one_active ON tournaments (active) WHERE active = 1");

// ---------- automatic backups ----------
// A full copy of the database taken right before a destructive change (deleting a tournament
// or a game). Only the newest AUTO_BACKUP_KEEP auto-*.db files are kept; other files in the
// folder (manual backups) are never touched. Default folder: ../backups (~/mlbb/backups on the VPS).
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(__dirname, "..", "backups");
const AUTO_BACKUP_KEEP = 20;
async function autoBackup(reason) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const tag = String(reason || "change").replace(/[^a-z0-9-]+/gi, "-").slice(0, 40);
  const file = path.join(BACKUP_DIR, `auto-${stamp}-${tag}.db`);
  await db.backup(file);
  const autos = fs.readdirSync(BACKUP_DIR).filter(f => /^auto-.*\.db$/.test(f)).sort();
  for (const f of autos.slice(0, Math.max(0, autos.length - AUTO_BACKUP_KEEP))) fs.rmSync(path.join(BACKUP_DIR, f), { force: true });
  return file;
}

// ---------- meta ----------
function getMeta(key) {
  return db.prepare("SELECT value FROM meta WHERE key = ?").get(key)?.value ?? null;
}
function setMeta(key, value) {
  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(key, value);
}

// Random secret for signing login cookies, kept in the database so sessions survive restarts
function sessionSecret() {
  let secret = getMeta("session_secret");
  if (!secret) {
    secret = crypto.randomBytes(32).toString("hex");
    setMeta("session_secret", secret);
  }
  return secret;
}

// ---------- passwords (scrypt, salted) ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}
function checkPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored || "").split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(String(password), Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}
// Hash to compare against when the username doesn't exist, so a wrong name takes as long as a wrong password
const DUMMY_HASH = hashPassword(crypto.randomBytes(8).toString("hex"));

// ---------- users ----------
const userCols = "id, username, role, pw_version, created_at";
const users = {
  count: () => db.prepare("SELECT COUNT(*) n FROM users").get().n,
  list: () => db.prepare(`SELECT ${userCols} FROM users ORDER BY role = 'live' DESC, username`).all(),
  get: id => db.prepare(`SELECT ${userCols} FROM users WHERE id = ?`).get(id),
  // Returns the user when the login is right, otherwise null
  verify(username, password) {
    const row = db.prepare("SELECT * FROM users WHERE username = ?").get(String(username));
    const ok = checkPassword(password, row ? row.password_hash : DUMMY_HASH);
    return row && ok ? users.get(row.id) : null;
  },
  create(username, password, role) {
    const info = db.prepare("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)")
      .run(String(username), hashPassword(password), role);
    return users.get(info.lastInsertRowid);
  },
  setPassword(id, password) {
    db.prepare("UPDATE users SET password_hash = ?, pw_version = pw_version + 1 WHERE id = ?").run(hashPassword(password), id);
  },
  remove: id => db.prepare("DELETE FROM users WHERE id = ?").run(id).changes
};

// ---------- teams ----------
const teams = {
  list: () => db.prepare(`
    SELECT t.id, t.name, t.short, t.category, COUNT(p.game_id) AS players
    FROM teams t LEFT JOIN players p ON p.team_id = t.id
    GROUP BY t.id ORDER BY t.name COLLATE NOCASE`).all(),
  get: id => db.prepare("SELECT id, name, short, category FROM teams WHERE id = ?").get(id),
  byShort: short => db.prepare("SELECT id, name, short, category FROM teams WHERE short = ?").get(String(short)),
  save({ id, name, short, category }) {
    const cat = ["men", "women", "mixed"].includes(category) ? category : "";
    if (id) {
      db.prepare("UPDATE teams SET name = ?, short = ?, category = ?, updated_at = datetime('now') WHERE id = ?").run(name, short, cat, id);
      return teams.get(id);
    }
    const info = db.prepare("INSERT INTO teams (name, short, category) VALUES (?, ?, ?)").run(name, short, cat);
    return teams.get(info.lastInsertRowid);
  },
  remove: id => db.prepare("DELETE FROM teams WHERE id = ?").run(id).changes,
  // The registered team most of these Game IDs belong to (e.g. the 5 players on one side), or null
  detect(gameIds) {
    const ids = [...new Set((gameIds || []).map(String))];
    if (!ids.length) return null;
    const row = db.prepare(`
      SELECT t.id, t.name, t.short, COUNT(*) AS n
      FROM players p JOIN teams t ON t.id = p.team_id
      WHERE p.game_id IN (${ids.map(() => "?").join(",")})
      GROUP BY t.id ORDER BY n DESC LIMIT 1`).get(...ids);
    return row || null;
  }
};

// ---------- players ----------
const players = {
  list: () => db.prepare(`
    SELECT p.game_id, p.name, p.team_id, p.lane, p.sub, t.name AS team_name, t.short AS team_short
    FROM players p LEFT JOIN teams t ON t.id = p.team_id
    ORDER BY t.name COLLATE NOCASE, (p.sub = 1 OR p.lane = ''), p.name COLLATE NOCASE`).all(),
  get: gameId => db.prepare("SELECT game_id, name, team_id, lane, sub FROM players WHERE game_id = ?").get(String(gameId)),
  lane: gameId => db.prepare("SELECT lane FROM players WHERE game_id = ?").get(String(gameId))?.lane || "",
  // Insert or update; only the fields given are changed
  upsert(gameId, fields) {
    const current = players.get(gameId) || { name: "", team_id: null, lane: "", sub: 0 };
    const next = { ...current, ...fields };
    db.prepare(`
      INSERT INTO players (game_id, name, team_id, lane, sub) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (game_id) DO UPDATE SET name = excluded.name, team_id = excluded.team_id,
        lane = excluded.lane, sub = excluded.sub, updated_at = datetime('now')`)
      .run(String(gameId), next.name ?? "", next.team_id ?? null, next.lane ?? "", next.sub ? 1 : 0);
    return players.get(gameId);
  },
  // upsert, keeping one starter per lane per team. If this player ends up starting in a lane another
  // starter holds, that one swaps into this player's old lane when this player was a starter of the
  // same team before (so moving a starter between lanes never leaves a hole), else becomes a sub
  // (keeping the lane).
  place(gameId, fields) {
    const tx = db.transaction(() => {
      const before = players.get(gameId);
      const after = players.upsert(gameId, fields);
      if (!after.team_id || !after.lane || after.sub) return after;
      const wasStarter = before && before.team_id === after.team_id && before.lane && !before.sub && before.lane !== after.lane;
      const others = db.prepare("SELECT game_id FROM players WHERE team_id = ? AND lane = ? AND sub = 0 AND game_id <> ?")
        .all(after.team_id, after.lane, after.game_id);
      others.forEach((o, i) => {
        if (wasStarter && i === 0) db.prepare("UPDATE players SET lane = ?, updated_at = datetime('now') WHERE game_id = ?").run(before.lane, o.game_id);
        else db.prepare("UPDATE players SET sub = 1, updated_at = datetime('now') WHERE game_id = ?").run(o.game_id);
      });
      return after;
    });
    return tx();
  },
  remove: gameId => db.prepare("DELETE FROM players WHERE game_id = ?").run(String(gameId)).changes,
  // The registered players of one team (starters first by lane order, then subs)
  byTeam: teamId => db.prepare(`
    SELECT game_id, name, lane, sub FROM players WHERE team_id = ?
    ORDER BY (sub = 1 OR lane = ''), lane, name COLLATE NOCASE`).all(teamId),
  // Put one player in a team's lane slot (see place: a starter from another lane swaps, else the
  // one there becomes a sub). game_id null moves the lane's starter to the subs (keeping the lane).
  setLineup(teamId, lane, gameId) {
    if (gameId) players.place(gameId, { lane, team_id: teamId, sub: 0 });
    else db.prepare("UPDATE players SET sub = 1, updated_at = datetime('now') WHERE team_id = ? AND lane = ? AND sub = 0").run(teamId, lane);
    return players.byTeam(teamId);
  },
  // Import a team's players from a file in one go. rows: [{ game_id, name, lane?, sub? }]; a field left
  // undefined keeps the player's current value. The file's starters end up exactly as written, whatever
  // the row order: other starters of those lanes become subs (keeping the lane), and when the file
  // names two starters for one lane the first keeps it. Returns the lanes that were named twice.
  importRows(teamId, rows) {
    const tx = db.transaction(() => {
      const taken = new Set(), twice = [];
      const starters = [];
      for (const r of rows) {
        const fields = { team_id: teamId };
        if (r.name) fields.name = r.name; // an empty name keeps the current one
        if (r.lane !== undefined) fields.lane = r.lane;
        if (r.sub !== undefined) fields.sub = r.sub;
        const p = players.upsert(r.game_id, fields);
        if (!p.lane || p.sub) continue;
        if (taken.has(p.lane)) { twice.push(p.lane); players.upsert(r.game_id, { sub: 1 }); continue; }
        taken.add(p.lane);
        starters.push(p);
      }
      const bump = db.prepare("UPDATE players SET sub = 1, updated_at = datetime('now') WHERE team_id = ? AND lane = ? AND sub = 0 AND game_id <> ?");
      for (const p of starters) bump.run(teamId, p.lane, p.game_id);
      return twice;
    });
    return tx();
  }
};

// ---------- tournaments ----------
const tournamentCols = "id, name, bo, match, game, title, accent, active, record, category, theme_id";
const tournaments = {
  // only the theme (the Themes page's "Use for" buttons)
  setTheme: (id, themeId) => db.prepare("UPDATE tournaments SET theme_id = ? WHERE id = ?").run(themeId, id).changes,
  // games = recorded games (distinct battles) in this tournament's stats
  list: () => db.prepare(`SELECT ${tournamentCols},
      (SELECT COUNT(*) FROM games g WHERE g.tournament_id = tournaments.id) AS games
    FROM tournaments ORDER BY active DESC, name COLLATE NOCASE, id`).all(),
  games: id => db.prepare("SELECT COUNT(*) n FROM games WHERE tournament_id = ?").get(id).n,
  get: id => db.prepare(`SELECT ${tournamentCols} FROM tournaments WHERE id = ?`).get(id),
  getActive: () => db.prepare(`SELECT ${tournamentCols} FROM tournaments WHERE active = 1 LIMIT 1`).get() || null,
  count: () => db.prepare("SELECT COUNT(*) n FROM tournaments").get().n,
  // theme_id: kept when not given (or unknown); a new tournament gets the first theme
  save({ id, name, bo, match, game, title, accent, record, category, theme_id }) {
    const rec = record ? 1 : 0;
    const cat = ["men", "women", "mixed"].includes(category) ? category : "";
    const theme = theme_id && themes.get(theme_id) ? Number(theme_id) : null;
    if (id) {
      db.prepare(`UPDATE tournaments SET name = ?, bo = ?, match = ?, game = ?, title = ?, accent = ?,
        record = ?, category = ?, theme_id = COALESCE(?, theme_id), updated_at = datetime('now') WHERE id = ?`)
        .run(name, bo, match, game, title, accent, rec, cat, theme, id);
      return tournaments.get(id);
    }
    const first = tournaments.count() === 0;
    const info = db.prepare(`INSERT INTO tournaments (name, bo, match, game, title, accent, active, record, category, theme_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, (SELECT MIN(id) FROM themes)))`).run(name, bo, match, game, title, accent, first ? 1 : 0, rec, cat, theme);
    return tournaments.get(info.lastInsertRowid);
  },
  setActive(id) {
    const tx = db.transaction(() => {
      db.prepare("UPDATE tournaments SET active = 0 WHERE active = 1").run();
      db.prepare("UPDATE tournaments SET active = 1 WHERE id = ?").run(id);
    });
    tx();
    return tournaments.get(id);
  },
  // Removes the tournament together with its recorded stats (they'd be unreachable otherwise)
  remove(id) {
    const row = tournaments.get(id);
    const changes = db.transaction(() => {
      // games cascade to their sides, player rows and bans
      db.prepare("DELETE FROM games WHERE tournament_id = ?").run(id);
      return db.prepare("DELETE FROM tournaments WHERE id = ?").run(id).changes;
    })();
    // If the active one was removed, promote the next tournament so there's always an active one
    if (changes && row?.active) {
      const next = db.prepare("SELECT id FROM tournaments ORDER BY id LIMIT 1").get();
      if (next) tournaments.setActive(next.id);
    }
    return changes;
  }
};

const THEME_COLS = "id, name, primary_color, secondary_color, font_head, font_body, fade_stats, fade_mvp, locked, previous <> '' AS has_previous, updated_at";
const themes = {
  list: () => db.prepare(`SELECT ${THEME_COLS},
      (SELECT COUNT(*) FROM tournaments t WHERE t.theme_id = themes.id) AS used
    FROM themes ORDER BY id`).all(),
  get: id => db.prepare(`SELECT ${THEME_COLS} FROM themes WHERE id = ?`).get(id) || null,
  save({ id, name, primary_color, secondary_color, font_head, font_body, fade_stats = 60, fade_mvp = 30 }) {
    const v = [name, primary_color, secondary_color, font_head, font_body, fade_stats, fade_mvp];
    if (id) {
      db.prepare(`UPDATE themes SET name = ?, primary_color = ?, secondary_color = ?, font_head = ?, font_body = ?,
        fade_stats = ?, fade_mvp = ?, updated_at = datetime('now') WHERE id = ?`).run(...v, id);
      return themes.get(id);
    }
    const info = db.prepare(`INSERT INTO themes (name, primary_color, secondary_color, font_head, font_body, fade_stats, fade_mvp)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(...v);
    return themes.get(info.lastInsertRowid);
  },
  // the tournaments using it, by name
  usedBy: id => db.prepare("SELECT id, name, category, accent FROM tournaments WHERE theme_id = ? ORDER BY id").all(id),
  // only a theme no tournament uses, and never the last one
  remove(id) {
    if (themes.usedBy(id).length || db.prepare("SELECT COUNT(*) n FROM themes").get().n <= 1) return 0;
    return db.prepare("DELETE FROM themes WHERE id = ?").run(id).changes;
  },
  touch: id => db.prepare("UPDATE themes SET updated_at = datetime('now') WHERE id = ?").run(id),
  // the fields before the last change, as saved by setPrevious (null: none)
  previous(id) {
    const row = db.prepare("SELECT previous FROM themes WHERE id = ?").get(id);
    try { return row?.previous ? JSON.parse(row.previous) : null; } catch { return null; }
  },
  setPrevious: (id, fields) => db.prepare("UPDATE themes SET previous = ? WHERE id = ?").run(fields ? JSON.stringify(fields) : "", id)
};

const rounds = {
  list: () => db.prepare("SELECT id, name, title, bo FROM rounds ORDER BY id").all(),
  get: id => db.prepare("SELECT id, name, title, bo FROM rounds WHERE id = ?").get(id),
  save({ id, name, title, bo }) {
    if (id) {
      db.prepare("UPDATE rounds SET name = ?, title = ?, bo = ?, updated_at = datetime('now') WHERE id = ?")
        .run(name, title, bo, id);
      return rounds.get(id);
    }
    const info = db.prepare("INSERT INTO rounds (name, title, bo) VALUES (?, ?, ?)").run(name, title, bo);
    return rounds.get(info.lastInsertRowid);
  },
  remove: id => db.prepare("DELETE FROM rounds WHERE id = ?").run(id).changes
};

// ---------- player records / stats ----------
// One row per player, as the stats code reads it: game + side + player joined back together.
// team_short/team_name follow the registry when the side is linked to a team, else the names
// saved at the time; round_name follows the round the same way.
const RECORD_ROW = `
  SELECT p.id, g.tournament_id, g.battle_id, COALESCE(rd.name, g.round_name) AS round_name,
         g.match_no, g.game_no, g.game_time, g.created_at,
         p.campid, gt.team_id, COALESCE(t.short, gt.team_short) AS team_short, COALESCE(t.name, gt.team_name) AS team_name,
         p.game_id, p.player_name, p.hero_id, p.lane, p.kills, p.deaths, p.assists, p.gold, p.damage,
         p.tp, p.level, p.mvp, gt.win
  FROM player_records p
  JOIN game_teams gt ON gt.battle_id = p.battle_id AND gt.campid = p.campid
  JOIN games g ON g.battle_id = p.battle_id
  LEFT JOIN teams t ON t.id = gt.team_id
  LEFT JOIN rounds rd ON rd.id = g.round_id`;
const ROUND_NAME = "COALESCE((SELECT name FROM rounds WHERE id = g.round_id), g.round_name)";

const records = {
  // Which tournament holds this game (a game belongs to one tournament only), or null
  recordedIn: battleId => {
    const r = db.prepare("SELECT tournament_id FROM games WHERE battle_id = ?").get(String(battleId));
    return r ? r.tournament_id : null;
  },

  // Has this exact game been saved for this tournament?
  hasGame: (tournamentId, battleId) =>
    !!db.prepare("SELECT 1 FROM games WHERE tournament_id = ? AND battle_id = ?").get(tournamentId, String(battleId)),

  // Did an admin delete this game?
  wasDeleted: battleId => !!db.prepare("SELECT 1 FROM deleted_games WHERE battle_id = ?").get(String(battleId)),

  // Save one finished game: the game, its two sides and every player row. A game already saved
  // (in any tournament) is left alone. meta: round_id, round_name, match_no, game_no, game_time.
  // rows: campid, team_short, team_name, game_id, player_name, hero_id, lane, kills ... mvp, win.
  // Returns player rows inserted.
  saveGame(tournamentId, battleId, meta, rows) {
    const bid = String(battleId);
    let inserted = 0;
    db.transaction(() => {
      if (db.prepare("SELECT 1 FROM games WHERE battle_id = ?").get(bid)) return;
      const winRow = rows.find(r => r.win && [1, 2].includes(Number(r.campid)));
      const roundId = meta?.round_id && db.prepare("SELECT id FROM rounds WHERE id = ?").get(meta.round_id) ? meta.round_id : null;
      db.prepare(`INSERT INTO games (battle_id, tournament_id, round_id, round_name, match_no, game_no, game_time, win_campid)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(bid, tournamentId, roundId, meta?.round_name || "", meta?.match_no || "",
        meta?.game_no || "", Number(meta?.game_time) || 0, winRow ? Number(winRow.campid) : null);
      db.prepare("DELETE FROM deleted_games WHERE battle_id = ?").run(bid);

      const side = db.prepare(`INSERT INTO game_teams (battle_id, campid, team_id, team_short, team_name, win) VALUES (?, ?, ?, ?, ?, ?)`);
      for (const campid of [1, 2]) {
        const r = rows.find(x => Number(x.campid) === campid);
        if (!r) continue;
        const team = r.team_short ? db.prepare("SELECT id FROM teams WHERE short = ?").get(r.team_short) : null;
        side.run(bid, campid, team?.id ?? null, r.team_short || "", r.team_name || "", r.win ? 1 : 0);
      }

      const stmt = db.prepare(`INSERT OR IGNORE INTO player_records
        (battle_id, campid, game_id, player_name, hero_id, lane, kills, deaths, assists, gold, damage, tp, level, mvp)
        VALUES (@battle_id, @campid, @game_id, @player_name, @hero_id, @lane, @kills, @deaths, @assists, @gold, @damage, @tp, @level, @mvp)`);
      for (const r of rows) {
        if (![1, 2].includes(Number(r.campid))) continue;
        inserted += stmt.run({
          battle_id: bid, campid: Number(r.campid), game_id: String(r.game_id || ""), player_name: r.player_name || "",
          hero_id: Number(r.hero_id) || 0, lane: r.lane || "",
          kills: Number(r.kills) || 0, deaths: Number(r.deaths) || 0, assists: Number(r.assists) || 0,
          gold: Number(r.gold) || 0, damage: Number(r.damage) || 0, tp: r.tp == null ? null : Number(r.tp),
          level: Number(r.level) || 0, mvp: r.mvp ? 1 : 0
        }).changes;
      }
    })();
    return inserted;
  },

  // Player rows for a tournament (optionally one round), oldest first
  rows(tournamentId, roundName) {
    const where = ["g.tournament_id = @tid"];
    const params = { tid: tournamentId };
    if (roundName) { where.push("COALESCE(rd.name, g.round_name) = @rn"); params.rn = roundName; }
    return db.prepare(`${RECORD_ROW} WHERE ${where.join(" AND ")} ORDER BY p.id`).all(params);
  },

  // Distinct round names seen for a tournament
  roundNames: tournamentId =>
    db.prepare(`SELECT DISTINCT ${ROUND_NAME} AS round_name FROM games g WHERE g.tournament_id = ? AND ${ROUND_NAME} <> '' ORDER BY 1`)
      .all(tournamentId).map(r => r.round_name),

  // Tournament ids that have any saved games
  tournamentIds: () => db.prepare("SELECT DISTINCT tournament_id FROM games").all().map(r => r.tournament_id),

  // Save the banned heroes of a game that is already saved (deduped by battle + side + ban order)
  saveBans(battleId, bans) {
    const bid = String(battleId);
    if (!db.prepare("SELECT 1 FROM games WHERE battle_id = ?").get(bid)) return 0;
    const stmt = db.prepare("INSERT OR IGNORE INTO ban_records (battle_id, campid, hero_id, ban_order) VALUES (?, ?, ?, ?)");
    let n = 0;
    db.transaction(() => {
      for (const b of bans) {
        if (!b.hero_id || ![1, 2].includes(Number(b.campid))) continue;
        n += stmt.run(bid, Number(b.campid), Number(b.hero_id), Number(b.ban_order) || 0).changes;
      }
    })();
    return n;
  },

  // Ban rows for a tournament (optionally one round)
  banRows(tournamentId, roundName) {
    const where = ["g.tournament_id = @tid"];
    const params = { tid: tournamentId };
    if (roundName) { where.push(`${ROUND_NAME} = @rn`); params.rn = roundName; }
    return db.prepare(`SELECT b.battle_id, b.campid, b.hero_id, b.ban_order, g.tournament_id, ${ROUND_NAME} AS round_name
      FROM ban_records b JOIN games g ON g.battle_id = b.battle_id
      WHERE ${where.join(" AND ")} ORDER BY b.battle_id, b.ban_order`).all(params);
  },

  // Correct which registered team played one side of a recorded game (admin fix after the fact)
  setGameTeam(tournamentId, battleId, campid, short, name) {
    const team = db.prepare("SELECT id FROM teams WHERE short = ?").get(short);
    return db.prepare(`UPDATE game_teams SET team_id = ?, team_short = ?, team_name = ?
      WHERE campid = ? AND battle_id = (SELECT battle_id FROM games WHERE tournament_id = ? AND battle_id = ?)`)
      .run(team?.id ?? null, short, name, Number(campid), tournamentId, String(battleId)).changes
      ? db.prepare("SELECT COUNT(*) n FROM player_records WHERE battle_id = ? AND campid = ?").get(String(battleId), Number(campid)).n
      : 0;
  },

  // Move recorded games to another round (roundId null = no round). Returns games changed.
  setGamesRound(tournamentId, battleIds, roundId) {
    const round = roundId ? rounds.get(roundId) : null;
    if (roundId && !round) return 0;
    const stmt = db.prepare("UPDATE games SET round_id = ?, round_name = ? WHERE tournament_id = ? AND battle_id = ?");
    return db.transaction(() => battleIds.reduce((n, id) =>
      n + stmt.run(round?.id ?? null, round?.name ?? "", tournamentId, String(id)).changes, 0))();
  },

  // Delete one game; its sides, player rows and bans go with it. Returns player rows removed.
  removeGame(tournamentId, battleId) {
    const bid = String(battleId);
    return db.transaction(() => {
      const n = db.prepare(`SELECT COUNT(*) n FROM player_records p JOIN games g ON g.battle_id = p.battle_id
        WHERE g.tournament_id = ? AND g.battle_id = ?`).get(tournamentId, bid).n;
      const gone = db.prepare("DELETE FROM games WHERE tournament_id = ? AND battle_id = ?").run(tournamentId, bid).changes;
      if (gone) db.prepare("INSERT OR IGNORE INTO deleted_games (battle_id) VALUES (?)").run(bid);
      return n;
    })();
  }
};

// One-time import of lanes saved in settings.json before the database existed
function importLegacyLanes(settingsPlayers) {
  if (getMeta("imported_settings_lanes")) return 0;
  let n = 0;
  const tx = db.transaction(() => {
    for (const [gameId, p] of Object.entries(settingsPlayers || {})) {
      if (!/^\d+$/.test(gameId) || !LANES.includes(p?.lane) || players.get(gameId)) continue;
      players.upsert(gameId, { lane: p.lane });
      n++;
    }
    setMeta("imported_settings_lanes", new Date().toISOString());
  });
  tx();
  return n;
}

module.exports = { db, LANES, autoBackup, users, teams, players, tournaments, themes, rounds, records, sessionSecret, importLegacyLanes };
