import { useEffect, useState } from "react";
import { api } from "./api";

// What the stats overlay (/overlay/stats) is showing. Every page shares it through the
// "overlay-changed" event, so the ON AIR bar updates right after ON AIR / HIDE.
export const OBS_PATH = "/overlay/stats";
export const SCENES = {
  top5: { label: "Top 5", hint: "Leaderboard of 5 players" },
  player: { label: "Player", hint: "One player's card" },
  h2h: { label: "Team vs Team", hint: "Compare 2 teams" },
  duel: { label: "Lane Duel", hint: "2 players, same lane" },
  heroes: { label: "Hero Meta", hint: "Top picks / bans" },
  standings: { label: "Standings", hint: "Team table" },
  allstar: { label: "All-Star", hint: "Best player per lane" },
  lower: { label: "Lower-third", hint: "Small bar at the bottom" },
  fmvp: { label: "Finals MVP", hint: "Award card for the whole final series" },
};
export const LANES = { exp: "EXP", jungle: "Jungle", mid: "Mid", roam: "Roam", gold: "Gold" };
export const POSITIONS = { center: "Center (full)", left: "Left (small)", right: "Right (small)" };
export const BACKGROUNDS = { clear: "Transparent (see the game)", full: "Full-screen graphic", glass: "Glass panels", solid: "Solid panels" };
export const HERO_KINDS = { both: "Picks + Bans", pick: "Top Picks", ban: "Top Bans" };
export const LOOP_INTERVALS = [5, 8, 10, 15, 20, 30, 60];
export const METRICS = { kills: "Top Kills", kda: "Top KDA", assists: "Top Assists", damage_avg: "Top Damage", mvp: "Top MVP" };
export const HIDE_AFTER = [
  { v: 0, label: "Stay until HIDE" },
  { v: 10, label: "Hide after 10 s" },
  { v: 15, label: "Hide after 15 s" },
  { v: 30, label: "Hide after 30 s" },
  { v: 60, label: "Hide after 60 s" },
];

const changed = () => window.dispatchEvent(new Event("overlay-changed"));

export async function showOverlay(cfg) {
  const r = await api("/api/overlay/show", { method: "POST", body: { cfg } });
  changed();
  return r.state;
}
export async function hideOverlay() {
  const r = await api("/api/overlay/hide", { method: "POST" });
  changed();
  return r.state;
}

// Rotate through presets until HIDE
export async function playLoop(ids, interval) {
  const r = await api("/api/overlay/loop", { method: "POST", body: { ids, interval } });
  changed();
  return r.state;
}

// Polls every 3 s (and right away after a change) while mounted
export function useOverlayState() {
  const [data, setData] = useState({ state: null, presets: [] });
  useEffect(() => {
    let alive = true;
    const load = () => api("/api/overlay").then((d) => alive && setData(d)).catch(() => {});
    load();
    const i = setInterval(load, 2000);
    window.addEventListener("overlay-changed", load);
    return () => { alive = false; clearInterval(i); window.removeEventListener("overlay-changed", load); };
  }, []);
  return { ...data, reload: changed };
}

// The view for a config, for the preview; debounced so typing/picking doesn't flood the server
export function usePreview(cfg) {
  const [res, setRes] = useState({ view: null, error: "", loading: false });
  const key = JSON.stringify(cfg || null);
  useEffect(() => {
    if (!cfg) return setRes({ view: null, error: "", loading: false });
    let alive = true;
    setRes((r) => ({ ...r, loading: true }));
    const t = setTimeout(() => {
      api(`/api/overlay/preview?cfg=${encodeURIComponent(key)}`)
        .then((d) => alive && setRes({ view: d.view, error: "", loading: false }))
        .catch((err) => alive && setRes({ view: null, error: err.message, loading: false }));
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [key]);
  return res;
}
