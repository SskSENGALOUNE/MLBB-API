// SQLite storage for users, teams and players (api/data.db, created on first start).
// settings.json still holds the live-room settings: judge ID, recent judges and per-side team names.
const path = require("path");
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
    SELECT t.id, t.name, t.short, COUNT(p.game_id) AS players
    FROM teams t LEFT JOIN players p ON p.team_id = t.id
    GROUP BY t.id ORDER BY t.name COLLATE NOCASE`).all(),
  get: id => db.prepare("SELECT id, name, short FROM teams WHERE id = ?").get(id),
  byShort: short => db.prepare("SELECT id, name, short FROM teams WHERE short = ?").get(String(short)),
  save({ id, name, short }) {
    if (id) {
      db.prepare("UPDATE teams SET name = ?, short = ?, updated_at = datetime('now') WHERE id = ?").run(name, short, id);
      return teams.get(id);
    }
    const info = db.prepare("INSERT INTO teams (name, short) VALUES (?, ?)").run(name, short);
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
    SELECT p.game_id, p.name, p.team_id, p.lane, t.name AS team_name, t.short AS team_short
    FROM players p LEFT JOIN teams t ON t.id = p.team_id
    ORDER BY t.name COLLATE NOCASE, p.lane = '', p.name COLLATE NOCASE`).all(),
  get: gameId => db.prepare("SELECT game_id, name, team_id, lane FROM players WHERE game_id = ?").get(String(gameId)),
  lane: gameId => db.prepare("SELECT lane FROM players WHERE game_id = ?").get(String(gameId))?.lane || "",
  // Insert or update; only the fields given are changed
  upsert(gameId, fields) {
    const current = players.get(gameId) || { name: "", team_id: null, lane: "" };
    const next = { ...current, ...fields };
    db.prepare(`
      INSERT INTO players (game_id, name, team_id, lane) VALUES (?, ?, ?, ?)
      ON CONFLICT (game_id) DO UPDATE SET name = excluded.name, team_id = excluded.team_id,
        lane = excluded.lane, updated_at = datetime('now')`)
      .run(String(gameId), next.name ?? "", next.team_id ?? null, next.lane ?? "");
    return players.get(gameId);
  },
  remove: gameId => db.prepare("DELETE FROM players WHERE game_id = ?").run(String(gameId)).changes,
  // The registered players of one team (starters first by lane order, then subs)
  byTeam: teamId => db.prepare(`
    SELECT game_id, name, lane FROM players WHERE team_id = ?
    ORDER BY lane = '', lane, name COLLATE NOCASE`).all(teamId),
  // Put one player in a team's lane slot so each lane is used by at most one player (the starter).
  // game_id null just clears whoever currently holds that lane (frees the slot). Others keep their lane.
  setLineup(teamId, lane, gameId) {
    const tx = db.transaction(() => {
      // Free this lane within the team
      db.prepare("UPDATE players SET lane = '', updated_at = datetime('now') WHERE team_id = ? AND lane = ?").run(teamId, lane);
      if (gameId) {
        db.prepare("UPDATE players SET lane = ?, team_id = ?, updated_at = datetime('now') WHERE game_id = ?")
          .run(lane, teamId, String(gameId));
      }
    });
    tx();
    return players.byTeam(teamId);
  }
};

// ---------- tournaments ----------
const tournamentCols = "id, name, bo, match, game, title, accent, active";
const tournaments = {
  list: () => db.prepare(`SELECT ${tournamentCols} FROM tournaments ORDER BY active DESC, name COLLATE NOCASE, id`).all(),
  get: id => db.prepare(`SELECT ${tournamentCols} FROM tournaments WHERE id = ?`).get(id),
  getActive: () => db.prepare(`SELECT ${tournamentCols} FROM tournaments WHERE active = 1 LIMIT 1`).get() || null,
  count: () => db.prepare("SELECT COUNT(*) n FROM tournaments").get().n,
  save({ id, name, bo, match, game, title, accent }) {
    if (id) {
      db.prepare(`UPDATE tournaments SET name = ?, bo = ?, match = ?, game = ?, title = ?, accent = ?,
        updated_at = datetime('now') WHERE id = ?`).run(name, bo, match, game, title, accent, id);
      return tournaments.get(id);
    }
    const first = tournaments.count() === 0;
    const info = db.prepare(`INSERT INTO tournaments (name, bo, match, game, title, accent, active)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(name, bo, match, game, title, accent, first ? 1 : 0);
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
  remove(id) {
    const row = tournaments.get(id);
    const changes = db.prepare("DELETE FROM tournaments WHERE id = ?").run(id).changes;
    // If the active one was removed, promote the next tournament so there's always an active one
    if (changes && row?.active) {
      const next = db.prepare("SELECT id FROM tournaments ORDER BY id LIMIT 1").get();
      if (next) tournaments.setActive(next.id);
    }
    return changes;
  }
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

module.exports = { db, LANES, users, teams, players, tournaments, rounds, sessionSecret, importLegacyLanes };
