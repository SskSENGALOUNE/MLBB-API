// Image path + URL helpers. All overlay image URLs are built as http://localhost:<port>/images/...
// (the overlays strip the host and load from whichever host served the page).
// Created as a factory so the module stays free of global state and is easy to test.
const path = require("path");
const fs = require("fs");

module.exports = function createImages({ root, port, host }) {
  const IMAGES = path.join(root, "images");
  const PLAYER_DIR = path.join(IMAGES, "players");
  const TEAM_DIR = path.join(IMAGES, "teams");
  const LOGO_DIR = path.join(IMAGES, "logo");
  const EVENT_LOGO = path.join(LOGO_DIR, "event.png");
  // Default to localhost (the overlays strip the host anyway). Set PUBLIC_BASE_URL to the
  // server's public address (e.g. http://139.180.187.59:3000) so image URLs in the JSON
  // endpoints (/ingame, /vmix-data, /postdata) are reachable when vMix binds them directly.
  host = (host || `http://localhost:${port}`).replace(/\/+$/, "");
  const mtime = file => Math.round(fs.statSync(file).mtimeMs);

  // Hero art for a pick or ban slot (images/<type>/<heroId>.<ext>)
  function getHeroImage(heroId, type = "pick") {
    for (const ext of [".JPG", ".jpg", ".png", ".jpeg"]) {
      const file = path.join(IMAGES, type, `${heroId}${ext}`);
      if (fs.existsSync(file)) return `${host}/images/${type}/${heroId}${ext}`;
    }
    return "";
  }

  const playerPhotoPath = roleid => path.join(PLAYER_DIR, `${roleid}.png`);

  // Player photo; _default.png is the silhouette when the player has none (unless fallback: false)
  function getPlayerImage(roleid, { fallback = true } = {}) {
    for (const file of [`${roleid}.png`, ...(fallback ? ["_default.png"] : [])]) {
      const full = path.join(PLAYER_DIR, file);
      if (fs.existsSync(full)) return `${host}/images/players/${file}?v=${mtime(full)}`;
    }
    return "";
  }

  function getItemImage(itemId) {
    if (!itemId || !fs.existsSync(path.join(IMAGES, "items", `${itemId}.png`))) return "";
    return `${host}/images/items/${itemId}.png`;
  }

  const SPELL_ID_MAP = {
    20020: "Retribution",
    20030: "Inspire",
    20040: "Sprint",
    20050: "Revitalize",
    20070: "Petrify",
    20100: "Flicker",
    20160: "Arrival",
    20190: "Vengeance",
    20080: "Purify",
    20060: "Aegis", // seen in game (DOBACKEND, Gord, 23 Dec 2026)
    20140: "Flameshot", // images/spells/20140.png is the Flameshot icon
    20150: "Execute", // the one left once 20140 is Flameshot; seen on Hanabi, Karina, Nana, MelecioJay, huyY, nadya
  };
  function getSpellImage(skillId) {
    if (!skillId) return "";
    const name = SPELL_ID_MAP[skillId];
    if (name) {
      const libPath = path.join(IMAGES, "spells", "library", `${name}.png`);
      if (fs.existsSync(libPath)) return `${host}/images/spells/library/${name}.png`;
    }
    const direct = path.join(IMAGES, "spells", `${skillId}.png`);
    if (fs.existsSync(direct)) return `${host}/images/spells/${skillId}.png`;
    return "";
  }

  const teamLogoPath = id => path.join(TEAM_DIR, `team-${id}.png`);

  // `team` is a registered team ({ id, short }) or a plain short name
  function getTeamLogo(team) {
    if (!team) return "";
    const files = typeof team === "object" ? [`team-${team.id}.png`, `${team.short}.png`] : [`${team}.png`];
    for (const file of files) {
      const full = path.join(TEAM_DIR, file);
      if (fs.existsSync(full)) return `${host}/images/teams/${encodeURIComponent(file)}?v=${mtime(full)}`;
    }
    return "";
  }

  const tournamentLogoPath = id => path.join(LOGO_DIR, `tournament-${id}.png`);

  // Cache-busted logo URL (relative path), or null when no file exists
  function tournamentLogoUrl(id) {
    if (!id) return null;
    try { return `/images/logo/tournament-${id}.png?v=${mtime(tournamentLogoPath(id))}`; }
    catch { return null; }
  }

  // A theme's logo (PNG) and full-screen background (JPEG): images/themes/theme-<id>-logo.png / -bg.jpg
  const THEME_DIR = path.join(IMAGES, "themes");
  const themeFilePath = (id, kind) => path.join(THEME_DIR, kind === "bg" ? `theme-${id}-bg.jpg` : `theme-${id}-logo.png`);
  // the file before the last change, for "Restore previous"
  const themePrevPath = (id, kind) => path.join(THEME_DIR, "prev", path.basename(themeFilePath(id, kind)));
  function themeFileUrl(id, kind) {
    if (!id) return null;
    const file = themeFilePath(id, kind);
    try { return `/images/themes/${path.basename(file)}?v=${mtime(file)}`; }
    catch { return null; }
  }

  return {
    THEME_DIR, themeFilePath, themePrevPath, themeFileUrl,
    IMAGES, PLAYER_DIR, TEAM_DIR, LOGO_DIR, EVENT_LOGO,
    getHeroImage, playerPhotoPath, getPlayerImage, getItemImage, getSpellImage,
    teamLogoPath, getTeamLogo, tournamentLogoPath, tournamentLogoUrl
  };
};
