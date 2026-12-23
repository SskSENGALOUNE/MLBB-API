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
| `/events/<event>/<page>` | Overlays made for one event, e.g. `/events/lwc/draft` (see below) |
| `/endpoints` | Every overlay, demo and JSON URL on one page, by event (general first, then each event folder) |

## Event overlays

An event with a design of its own gets a folder in `public/events/<event>/` (lower-case letters,
digits and `-`), instead of new routes in `server.js`:

```
public/events/
  core.js            shared by all event pages: polling, fit to the window, element placing, fonts
  lwc/               UNITEL LEGENDARY WINTER CLASH 2026
    event.json       name + the links listed in Settings > Events and /endpoints (label, path, demo),
                     and "json": the data endpoints its pages read
    draft.html       served at /events/lwc/draft
    ingame.html      /events/lwc/ingame (?part=items for the item build only)
    result.html, winner.html, mvp.html
    objective.html   TURTLE / LORD SLAIN and SPAWN banners (from /ingame); TURTLE SLAIN and LORD SPAWN only the first time in a game; SLAIN shows the logo of the team that took it
    assets/          its pictures; pages load them as "assets/x.png"
```

Every page reads the same data endpoints (`/draftv2`, `/ingame`, `/postdata`, `/win_mvp`), so a
fix to the data reaches all events. For a new event, copy a folder, rename it, change the look,
and edit `event.json`. Settings > Events lists every event with its links and an on/off switch:
an event that is off answers all its links with an empty, see-through page (open pages follow
within ~15 s, and come back when it is switched on again). Nothing has to be deleted.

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
  events.js        event overlays: /events/<event>/<page>, their on/off switch
  xlsx.js          small .xlsx writer / reader (players template)
  src/
    images.js      image path/URL helpers (Jimp, cache-busting)
  public/          admin pages + overlays
  images/          hero/ban/item/spell art + uploaded logos & photos
  test/            unit tests
```

Uploaded files (`images/players`, `images/teams`, tournament logos) and `settings.json`
and `data.db` are per-machine and git-ignored — back them up together.
