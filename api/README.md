# MLBB Live Data

A local proxy for the Mobile Legends esports data API plus browser overlays for vMix
(draft pick/ban, end-match scoreboard, player of the game) and an admin panel to manage
teams, players, tournaments and the on-screen look.

## Requirements

- Node.js 20 or newer
- The MLBB esports `authkey` (judge/tournament access)

## Setup

```bash
cd api
npm install
cp .env.example .env     # then put MLBB_AUTHKEY in .env
npm start                # http://localhost:3000
```

On first start the SQLite database (`data.db`) is created and, if present, legacy
`settings.json` values are migrated into the first tournament.

### Environment (`.env`)

| Variable | Purpose |
| --- | --- |
| `MLBB_AUTHKEY` | **Required.** Esports API key |
| `PORT` | Server port (default 3000) |
| `MLBB_API_BASE` | API base URL |
| `ADMIN_USER` / `ADMIN_PASSWORD` | First live user, created on first start when the DB has no users |
| `DB_FILE` | Database path (default `api/data.db`) |
| `SESSION_SECRET` | Login-cookie secret (default: random, stored in DB) |

## Scripts

```bash
npm start     # run the server
npm test      # unit tests (node --test)
```

## Pages

| URL | What |
| --- | --- |
| `/admin` | Live control: status, on-screen team names, judge id, vMix links, users |
| `/admin/teams` | Team & player registry, photos, starter lineup (5 lanes, no duplicates) |
| `/admin/tournaments` | Manage tournaments (name + logo + theme colour); the active one feeds every overlay |
| `/admin/rounds` | Manage rounds/stages (name, overlay title, best-of); the Live page picks the current one |
| `/admin/settings` | Users (live/media) and change-my-password |
| `/draft-overlay` | Draft pick/ban overlay (`?demo=1&bg=1` to preview) |
| `/endmatch` | End-match scoreboard |
| `/mvp-overlay` | Player of the game |

## Overlay data (read-only, used by vMix)

- `/vmix-data`, `/ingame`, `/draft` — live game data
- `/postdata` — post-match data (`?battleid=` to re-show an earlier game)
- `/api/theme` — accent colour + active tournament name (public)
- `/api/registry/teams` — registered teams with starters/subs (public)

## Layout

```
api/
  server.js        app bootstrap + routes (being split into src/ modules)
  db.js            SQLite layer: users, teams, players, tournaments
  src/
    images.js      image path/URL helpers (Jimp, cache-busting)
  public/          admin pages + overlays
  images/          hero/ban/item/spell art + uploaded logos & photos
  test/            unit tests
```

Uploaded files (`images/players`, `images/teams`, tournament logos) and `settings.json`
and `data.db` are per-machine and git-ignored — back them up together.
