import { useEffect, useState } from "react";
import { Trophy, Trash2, BarChart3, ChartNoAxesColumn, Tv, Swords } from "lucide-react";
import { api } from "@/lib/api";
import { localUrl, cn } from "@/lib/utils";

const LANE_LABELS = { exp: "EXP", jungle: "Jungle", mid: "Mid", roam: "Roam", gold: "Gold" };
const LANE_ORDER = ["exp", "jungle", "mid", "roam", "gold"];
const CATEGORY = { men: "Men", women: "Women", mixed: "Mixed" };
// A tournament without a division counts as mixed
const divOf = (t) => (t && CATEGORY[t.category] ? t.category : "mixed");
const DIV_STYLE = {
  men: { on: "border-sky-500 bg-sky-500 text-white", dot: "bg-sky-400" },
  women: { on: "border-pink-500 bg-pink-500 text-white", dot: "bg-pink-400" },
  mixed: { on: "border-primary bg-primary text-primary-foreground", dot: "bg-primary" },
};
// What this browser last looked at on the Stats page (viewing only; never changes what Live records)
const VIEW_KEY = "stats.view";
const readView = () => { try { return JSON.parse(localStorage.getItem(VIEW_KEY)) || {}; } catch { return {}; } };
const saveView = (v) => { try { localStorage.setItem(VIEW_KEY, JSON.stringify(v)); } catch { /* storage off */ } };
const fmtTime = (s) => s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "-";
// created_at is stored as UTC ("YYYY-MM-DD HH:MM:SS"); show it in Laos time
const fmtLaos = (utc) => {
  if (!utc) return "-";
  const d = new Date(utc.replace(" ", "T") + "Z");
  if (isNaN(d)) return utc;
  return d.toLocaleString("en-GB", { timeZone: "Asia/Vientiane", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
};
const utcDate = (utc) => new Date(String(utc || "").replace(" ", "T") + "Z");
const fmtLaosTime = (utc) => {
  const d = utcDate(utc);
  return isNaN(d) ? "-" : d.toLocaleTimeString("en-GB", { timeZone: "Asia/Vientiane", hour: "2-digit", minute: "2-digit", hour12: false });
};
const laosDay = (utc) => {
  const d = utcDate(utc);
  return isNaN(d) ? "-" : d.toLocaleDateString("en-GB", { timeZone: "Asia/Vientiane", day: "2-digit", month: "2-digit", year: "numeric" });
};
// Games come newest first, so groups come out newest day first
const groupByLaosDay = (games) => {
  const groups = [];
  for (const g of games) {
    const day = laosDay(g.created_at);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.games.push(g);
    else groups.push({ day, games: [g] });
  }
  return groups;
};
// A finished game shorter than this is almost always a remake
const SHORT_GAME_SEC = 180;

function SortTh({ label, k, sort, onSort, className }) {
  const active = sort.key === k;
  return (
    <th className={cn("cursor-pointer select-none px-3 py-2 font-medium hover:text-foreground", active && "text-foreground", className)} onClick={() => onSort(k)}>
      <span className="inline-flex items-center gap-1">{label}{active && (sort.dir === "desc" ? " ▼" : " ▲")}</span>
    </th>
  );
}
import { useCanEdit } from "@/lib/useMe";
import { Dialog } from "@/components/ui/dialog";
import { CopyId } from "@/components/CopyId";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { OverlayDialog } from "@/components/OverlayDialog";

// 📺: put this card on the stats overlay (opens a preview first)
function OverlayBtn({ onClick, label = "Show on overlay" }) {
  return (
    <button type="button" onClick={onClick} title={label}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-red-500/15 hover:text-red-400">
      <Tv className="size-4" />
    </button>
  );
}

const RANK_BADGE = ["bg-yellow-500 text-black", "bg-gray-300 text-black", "bg-amber-700 text-white", "bg-secondary text-muted-foreground", "bg-secondary text-muted-foreground"];

function RankingCards({ players, teamLogos, onSelect, onOverlay }) {
  const categories = [
    { label: "Top KDA", key: "kda", format: (v) => v.toFixed(2), color: "text-yellow-400" },
    { label: "Top Kills", key: "kills", format: (v) => v, color: "text-red-400" },
    { label: "Top Damage (avg)", key: "damage_avg", format: (v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v, color: "text-orange-400" },
    { label: "Top MVP", key: "mvp", format: (v) => v, color: "text-primary" },
  ];
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      {categories.map(({ label, key, format, color }) => {
        const top5 = [...players].sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0)).slice(0, 5);
        if (!top5.length) return null;
        return (
          <div key={key} className="rounded-xl border border-border bg-card p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs text-muted-foreground font-medium">{label}</span>
              {onOverlay && <OverlayBtn onClick={() => onOverlay(key)} />}
            </div>
            <div className="flex flex-col gap-1">
              {top5.map((p, i) => (
                <button key={p.game_id} type="button" onClick={() => onSelect?.(p)}
                  className="flex items-center gap-2 rounded-lg p-1.5 text-left hover:bg-secondary/60 transition-colors">
                  <span className={cn("shrink-0 rounded-full w-5 h-5 flex items-center justify-center text-[11px] font-bold", RANK_BADGE[i])}>{i + 1}</span>
                  {p.photo
                    ? <img src={localUrl(p.photo)} alt="" className="h-9 w-7 shrink-0 rounded object-cover object-top" />
                    : <div className="h-9 w-7 shrink-0 rounded bg-secondary" />}
                  {teamLogos[p.team_short]
                    ? <img src={localUrl(teamLogos[p.team_short])} alt="" className="size-5 shrink-0 rounded object-contain" />
                    : <div className="size-5 shrink-0 rounded bg-secondary" />}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{p.name || p.game_id}</div>
                    <div className="text-[10px] text-muted-foreground truncate">{[p.team_short, LANE_LABELS[p.lane]].filter(Boolean).join(" · ")}</div>
                  </div>
                  <span className={cn("shrink-0 text-base font-bold tabular-nums", i === 0 ? color : "text-foreground")}>{format(p[key] ?? 0)}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Top Pick / Top Ban as a ranked list: hero image + name, % bar of games, count
function HeroList({ title, items, kind, onOverlay }) {
  const ban = kind === "ban";
  const max = Math.max(1, ...items.map((h) => (ban ? h.bans : h.picks)));
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className={ban ? "text-red-400" : "text-primary"}>{title}</CardTitle>
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
          {ban ? "bans · % of games" : "picks · % of games · win %"}
          {onOverlay && items.length > 0 && <OverlayBtn onClick={onOverlay} />}
        </span>
      </CardHeader>
      <CardContent className="space-y-1">
        {items.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No data yet</p>}
        {items.map((h, i) => {
          const count = ban ? h.bans : h.picks;
          const rate = ban ? h.ban_rate : h.pick_rate;
          return (
            <div key={h.hero_id} className="flex items-center gap-3 rounded-lg p-1.5">
              <span className={cn("shrink-0 rounded-full w-5 h-5 flex items-center justify-center text-[11px] font-bold", RANK_BADGE[i] || RANK_BADGE[4])}>{i + 1}</span>
              <img src={localUrl(h.image)} alt="" className={cn("size-10 shrink-0 rounded-lg object-cover border border-border", ban && "grayscale")} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium">{h.name || `Hero ${h.hero_id}`}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    <span className="font-semibold text-foreground">{count}</span>{rate != null && ` · ${rate}%`}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-secondary">
                  <div className={cn("h-full rounded-full", ban ? "bg-red-500/80" : "bg-primary")} style={{ width: `${(count / max) * 100}%` }} />
                </div>
              </div>
              {!ban && (
                <span className={cn("w-12 shrink-0 text-right text-xs font-semibold tabular-nums", h.win_rate >= 50 ? "text-emerald-400" : "text-muted-foreground")}>{h.win_rate}% W</span>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

export default function Stats() {
  const canEdit = useCanEdit();
  const toast = useToast();
  const [tournaments, setTournaments] = useState([]);
  const [tid, setTid] = useState("");
  const [div, setDiv] = useState("women"); // division picked first, then a tournament of it
  useEffect(() => { if (tid) saveView({ tid }); }, [tid]);
  const [round, setRound] = useState("");
  const [data, setData] = useState({ players: [], games: [], rounds: [], topPicks: [], topBans: [], teams: [], totals: null });
  const [loading, setLoading] = useState(true);
  const [teamLogos, setTeamLogos] = useState({}); // short → logo url
  const [detail, setDetail] = useState(null); // player row shown in the detail dialog
  const [gameDetail, setGameDetail] = useState(null); // recorded game shown in the game dialog
  const [regTeams, setRegTeams] = useState([]); // registered teams, for fixing a game's team
  const [tab, setTab] = useState("overview"); // overview | players | heroes | games
  const [overlayCfg, setOverlayCfg] = useState(null); // scene being prepared for the stats overlay
  // Same tournament + round as on screen here
  const toOverlay = (scene) => setOverlayCfg({ tournament_id: Number(tid), round, hide_after: 0, ...scene });

  // tournament list + team logos
  useEffect(() => {
    api("/api/tournaments")
      .then(({ tournaments, activeId }) => {
        setTournaments(tournaments);
        // last tournament viewed here if it still exists, else the one being recorded
        const saved = readView().tid;
        const pick = tournaments.find((t) => String(t.id) === String(saved)) || tournaments.find((t) => t.id === activeId) || tournaments[0];
        setTid(String(pick?.id || ""));
        setDiv(divOf(pick));
      })
      .catch((err) => toast.error(err.message));
    api("/api/registry/teams")
      .then(({ teams }) => {
        const map = {};
        teams.forEach((t) => { if (t.short && t.logo) map[t.short] = t.logo; });
        setTeamLogos(map);
        setRegTeams(teams.filter((t) => t.short));
      })
      .catch(() => {});
  }, []);

  async function load() {
    if (!tid) return;
    setLoading(true);
    try {
      const d = await api(`/api/records?tournament_id=${tid}${round ? `&round=${encodeURIComponent(round)}` : ""}`);
      setData(d);
      if (round && !d.rounds.includes(round)) setRound(""); // its last game was moved or deleted
      return d;
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function changeGameTeam(battleId, campid, short) {
    if (!short) return;
    try {
      const r = await api(`/api/records/games/${battleId}/team`, { method: "POST", body: { tournament_id: tid, campid, short } });
      toast.ok(`Side ${campid} set to ${r.short} — stats recalculated`);
      const d = await load();
      const fresh = d?.games.find((g) => g.battle_id === battleId);
      if (fresh) setGameDetail(fresh);
    } catch (err) {
      toast.error(err.message);
    }
  }
  useEffect(() => {
    if (tid) load();
  }, [tid, round]);

  async function deleteGame(battleId) {
    try {
      await api(`/api/records/games/${battleId}?tournament_id=${tid}`, { method: "DELETE" });
      toast.ok("Game deleted");
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  // ---- backfill: record a past game that was missed ----
  const [battles, setBattles] = useState(null);
  const [bfLoading, setBfLoading] = useState(false);
  const [bfOpen, setBfOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  // ---- move recorded games to another round (tick several, or from the game dialog) ----
  const [rounds, setRounds] = useState([]);
  const [ticked, setTicked] = useState([]); // battle ids
  const [moveTo, setMoveTo] = useState("");
  useEffect(() => { api("/api/rounds").then((d) => setRounds(d.rounds || [])).catch(() => {}); }, []);
  useEffect(() => { setTicked([]); setMoveTo(""); }, [tid, round]);
  const toggleTick = (id) => setTicked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  async function moveGames(battleIds, roundId) {
    try {
      const r = await api("/api/records/games/round", { method: "POST", body: { tournament_id: Number(tid), battle_ids: battleIds, round_id: roundId === "none" ? null : Number(roundId) } });
      toast.ok(`${r.changed} game${r.changed === 1 ? "" : "s"} moved to ${r.round || "no round"}`);
      setTicked([]); setMoveTo("");
      const d = await load();
      setGameDetail((g) => g && (d?.games.find((x) => x.battle_id === g.battle_id) || null));
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function loadBattles() {
    setBfLoading(true);
    try {
      const d = await api("/api/records/battles");
      setBattles(d);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBfLoading(false);
    }
  }
  async function captureBattle(battleId) {
    try {
      const r = await api("/api/records/capture", { method: "POST", body: { battle_id: battleId } });
      if (r.duplicate) toast.info("Already recorded");
      else toast.ok(`Recorded ${battleId} (${r.inserted} players)`);
      loadBattles();
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  const activeTour = tournaments.find((t) => String(t.id) === String(tid));

  // lane filter + search + sortable table + pagination
  const [lane, setLane] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState({ key: "games", dir: "desc" });
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;
  function toggleSort(key) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }));
    setPage(1);
  }
  const view = data.players
    .filter((p) => !lane || p.lane === lane)
    .filter((p) => !search || p.name?.toLowerCase().includes(search.toLowerCase()) || String(p.game_id).includes(search))
    .slice()
    .sort((a, b) => {
      const av = a[sort.key] ?? 0, bv = b[sort.key] ?? 0;
      return sort.dir === "desc" ? bv - av : av - bv;
    });
  const totalPages = Math.max(1, Math.ceil(view.length / PAGE_SIZE));
  const paged = view.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // best player per lane (by KDA), and most versatile (distinct heroes)
  const laneLeaders = LANE_ORDER.map((l) => {
    const best = data.players.filter((p) => p.lane === l).sort((a, b) => b.kda - a.kda)[0];
    return { lane: l, player: best };
  }).filter((x) => x.player);
  const versatile = [...data.players].sort((a, b) => (b.hero_count ?? 0) - (a.hero_count ?? 0) || b.games - a.games).slice(0, 5);

  return (
    <div className="space-y-6">
      <PageHeader title="Stats" />
      <OverlayDialog cfg={overlayCfg} onClose={() => setOverlayCfg(null)} players={data.players} teams={data.teams} />

      {/* player detail */}
      <Dialog open={!!detail} onClose={() => setDetail(null)} title="Player" className="max-w-3xl">
        {detail && (() => {
          const team = regTeams.find((t) => t.short === detail.team_short);
          return (
            <div className="max-h-[75vh] space-y-5 overflow-y-auto pr-1">
              {/* header: photo + identity + key numbers */}
              <div className="flex flex-col gap-5 sm:flex-row">
                <div className="mx-auto w-40 shrink-0 overflow-hidden rounded-xl border border-border bg-secondary sm:mx-0">
                  {detail.photo
                    ? <img src={localUrl(detail.photo)} alt="" className="aspect-[3/4] w-full object-cover object-top" />
                    : <div className="flex aspect-[3/4] w-full items-center justify-center text-xs text-muted-foreground">No photo</div>}
                </div>
                <div className="min-w-0 flex-1 space-y-3">
                  <div>
                    <div className="break-words text-2xl font-bold leading-tight">{detail.name || detail.game_id}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                      {teamLogos[detail.team_short]
                        ? <img src={localUrl(teamLogos[detail.team_short])} alt="" className="size-6 rounded object-contain" />
                        : null}
                      <span className="font-semibold">{detail.team_short || "—"}</span>
                      {team?.name && <span className="text-muted-foreground">{team.name}</span>}
                      {detail.lane && (
                        <span className="flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-xs">
                          <img src={`/images/lanes/${detail.lane}.png`} alt="" className="size-3.5" />{LANE_LABELS[detail.lane]}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">ID <CopyId id={detail.game_id} className="text-foreground" /></div>
                    <Button variant="outline" size="sm" className="mt-2 hover:border-red-500/50 hover:text-red-400"
                      onClick={() => { const id = String(detail.game_id); setDetail(null); toOverlay({ scene: "player", game_id: id }); }}>
                      <Tv /> Show on overlay
                    </Button>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { label: "KDA", value: detail.kda.toFixed(2), accent: "text-primary" },
                      { label: "Win %", value: detail.winrate + "%", accent: detail.winrate >= 50 ? "text-emerald-400" : "" },
                      { label: "Games", value: detail.games },
                      { label: "MVP", value: detail.mvp, accent: detail.mvp > 0 ? "text-yellow-400" : "" },
                    ].map((s) => (
                      <div key={s.label} className="rounded-lg border border-border bg-secondary/40 p-2 text-center">
                        <div className={cn("text-xl font-bold tabular-nums", s.accent)}>{s.value}</div>
                        <div className="text-[11px] text-muted-foreground">{s.label}</div>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-x-4 gap-y-1.5 rounded-lg border border-border px-3 py-2 text-sm sm:grid-cols-6">
                    {[
                      { label: "Kill", value: detail.kills },
                      { label: "Death", value: detail.deaths, accent: "text-red-400" },
                      { label: "Assist", value: detail.assists },
                      { label: "Avg DMG", value: detail.damage_avg >= 1000 ? `${(detail.damage_avg / 1000).toFixed(1)}k` : detail.damage_avg },
                      { label: "TP%", value: detail.tp_avg != null ? detail.tp_avg : "-" },
                      { label: "Hero", value: detail.hero_count ?? "-" },
                    ].map((s) => (
                      <div key={s.label}>
                        <div className={cn("font-semibold tabular-nums", s.accent)}>{s.value}</div>
                        <div className="text-[10px] text-muted-foreground">{s.label}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* last 5 games */}
              {detail.recent?.length > 0 && (
                <div>
                  <div className="mb-2 text-sm font-semibold">Last {detail.recent.length} games</div>
                  <div className="space-y-1.5">
                    {detail.recent.map((g) => {
                      const kda = g.deaths ? (g.kills + g.assists) / g.deaths : g.kills + g.assists;
                      return (
                        <div key={g.battle_id} className={cn("flex items-center gap-3 rounded-lg border-l-4 bg-secondary/40 p-2", g.win ? "border-l-emerald-500" : "border-l-red-500/70")}>
                          {g.hero_image
                            ? <img src={localUrl(g.hero_image)} alt="" className="size-11 shrink-0 rounded-lg object-cover" />
                            : <div className="size-11 shrink-0 rounded-lg bg-secondary" />}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 truncate text-sm font-semibold">
                              {g.hero_name || "-"}
                              {g.mvp && <span className="rounded bg-primary px-1 text-[9px] font-bold text-primary-foreground">MVP</span>}
                            </div>
                            <div className="truncate text-[11px] text-muted-foreground">
                              {g.vs ? `vs ${g.vs}` : "—"} · {laosDay(g.created_at)} {fmtLaosTime(g.created_at)}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="text-sm font-semibold tabular-nums">
                              {g.kills}<span className="text-muted-foreground">/</span><span className="text-red-400">{g.deaths}</span><span className="text-muted-foreground">/</span>{g.assists}
                            </div>
                            <div className="text-[10px] tabular-nums text-muted-foreground">KDA {kda.toFixed(1)} · DMG {g.damage >= 1000 ? `${(g.damage / 1000).toFixed(1)}k` : g.damage}</div>
                          </div>
                          <span className={cn("w-12 shrink-0 rounded-md py-1 text-center text-xs font-bold", g.win ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/10 text-red-400")}>{g.win ? "WIN" : "LOSE"}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* hero pool */}
              {detail.hero_pool?.length > 0 && (
                <div>
                  <div className="mb-2 text-sm font-semibold">Hero pool ({detail.hero_pool.length})</div>
                  <div className="flex flex-wrap gap-2">
                    {detail.hero_pool.map((h) => (
                      <div key={h.hero_id} className="flex items-center gap-2 rounded-lg border border-border bg-secondary/30 py-1 pl-1 pr-3">
                        <img src={localUrl(h.image)} alt="" className="size-8 rounded-md object-cover" />
                        <div className="leading-tight">
                          <div className="text-xs font-medium">{h.name}</div>
                          <div className="text-[10px] text-muted-foreground">{h.games} games</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </Dialog>

      <Dialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete this game?"
        description="สถิติของเกมนี้จะหายถาวร (มี backup ก่อนลบ)"
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => deleteGame(deleteTarget)}>Delete game</Button>
          </>
        }
      />

      {!loading && tournaments.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <BarChart3 className="size-10 text-muted-foreground" />
            <p className="font-medium">No tournaments yet</p>
            <p className="text-sm text-muted-foreground">Create one in <strong>Tournaments</strong> and turn on Record stats</p>
          </CardContent>
        </Card>
      )}

      {/* filters: division → tournament → round, for every tab. Viewing only: the tournament
          being recorded is set on the Live page and isn't changed from here. */}
      {tournaments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {["men", "women", "mixed"].map((d) => {
            const list = tournaments.filter((t) => divOf(t) === d);
            const on = div === d;
            return (
              <button key={d} type="button" disabled={!list.length}
                onClick={() => {
                  setDiv(d);
                  if (divOf(tournaments.find((t) => String(t.id) === tid)) === d) return;
                  // switch to this division's recording tournament, else the one with most games
                  const pick = list.find((t) => t.active) || [...list].sort((a, b) => (b.games || 0) - (a.games || 0))[0];
                  if (pick) { setTid(String(pick.id)); setRound(""); setPage(1); }
                }}
                className={cn("flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                  on ? DIV_STYLE[d].on : "border-border bg-card text-muted-foreground hover:text-foreground")}>
                {!on && <span className={cn("size-2 rounded-full", DIV_STYLE[d].dot)} />}
                {CATEGORY[d]}
                <span className={cn("rounded px-1.5 text-[11px] tabular-nums", on ? "bg-black/20" : "bg-secondary")}>{list.length}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <div className="min-w-48 flex-[2]">
          <Select value={tid} onChange={(e) => { setTid(e.target.value); setRound(""); setPage(1); }}>
            {tournaments.filter((t) => divOf(t) === div).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name || "(no name)"}{` · ${t.games || 0} games`}{t.active ? " · ● Recording" : ""}{t.record ? "" : " · Stats off"}
              </option>
            ))}
          </Select>
        </div>
        <div className="min-w-40 flex-1">
          <Select value={round} onChange={(e) => { setRound(e.target.value); setPage(1); }}>
            <option value="">All rounds</option>
            {data.rounds.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
        </div>
      </div>

      {activeTour && !activeTour.record && (
        <Card><CardContent className="py-4 text-sm text-muted-foreground">⚠ ทัวร์นี้ปิดเก็บสถิติอยู่ — เปิดได้ที่ Tournaments</CardContent></Card>
      )}

      {/* tabs */}
      {tournaments.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-border">
          {[
            { key: "overview", label: "Overview" },
            { key: "players", label: "Players", count: data.players.length },
            { key: "heroes", label: "Hero" },
            { key: "games", label: "Games", count: data.games.length },
          ].map((t) => (
            <button key={t.key} type="button" onClick={() => setTab(t.key)}
              className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors",
                tab === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {t.label}
              {t.count > 0 && <span className="ml-1.5 rounded bg-secondary px-1.5 py-0.5 text-[10px] tabular-nums">{t.count}</span>}
            </button>
          ))}
        </div>
      )}

      {loading && tournaments.length > 0 && <p className="text-sm text-muted-foreground">Loading…</p>}

      {/* ---------- tab: overview ---------- */}
      {tab === "overview" && !loading && (
        <div className="space-y-6">
          {data.games.length === 0 && (
            <Card>
              <CardContent className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
                <BarChart3 className="size-8" />
                <p>No stats yet — finished games show up here</p>
              </CardContent>
            </Card>
          )}
      {/* tournament totals */}
      {!loading && data.totals && data.totals.games > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { label: "Games", value: data.totals.games },
            { label: "Players", value: data.totals.players },
            { label: "Kills / game", value: data.totals.kills_per_game },
            { label: "Avg time", value: fmtTime(data.totals.avg_time) },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-border bg-card p-3 text-center">
              <div className="text-xl font-bold tabular-nums">{s.value}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>
      )}
      {/* ranking cards */}
      {!loading && data.players.length > 0 && (
        <RankingCards players={data.players} teamLogos={teamLogos} onSelect={setDetail} onOverlay={(metric) => toOverlay({ scene: "top5", metric })} />
      )}
          {(data.teams?.length > 0 || laneLeaders.length > 0) && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* team ranking */}
      {!loading && data.teams?.length > 0 && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Team ranking</CardTitle>
            <div className="flex items-center gap-1">
              <OverlayBtn label="Standings on overlay" onClick={() => toOverlay({ scene: "standings" })} />
              <button type="button" title="Team vs Team on overlay" onClick={() => toOverlay({ scene: "h2h", teams: [data.teams[0]?.short || "", data.teams[1]?.short || ""] })}
                className="inline-flex items-center rounded-md px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-red-500/15 hover:text-red-400">
                <Swords className="size-4" />
              </button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Team</th>
                    <th className="px-3 py-2 text-center font-medium">G</th>
                    <th className="px-3 py-2 text-center font-medium">W</th>
                    <th className="px-3 py-2 text-center font-medium">L</th>
                    <th className="px-3 py-2 text-center font-medium">Win %</th>
                    <th className="px-3 py-2 text-center font-medium">Kills</th>
                  </tr>
                </thead>
                <tbody>
                  {data.teams.map((t, i) => (
                    <tr key={t.short} className="border-b border-border/60 last:border-0">
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="w-5 shrink-0 text-right text-xs text-muted-foreground">{i + 1}</span>
                          {teamLogos[t.short]
                            ? <img src={localUrl(teamLogos[t.short])} alt="" className="size-7 shrink-0 rounded object-contain" />
                            : <div className="size-7 shrink-0 rounded bg-secondary" />}
                          <div className="min-w-0">
                            <div className="font-medium">{t.short}</div>
                            <div className="text-xs text-muted-foreground truncate">{t.name}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 text-center tabular-nums">{t.games}</td>
                      <td className="px-3 text-center tabular-nums text-emerald-400 font-semibold">{t.wins}</td>
                      <td className="px-3 text-center tabular-nums text-muted-foreground">{t.losses}</td>
                      <td className="px-3 text-center tabular-nums font-semibold">{t.winrate}%</td>
                      <td className="px-3 text-center tabular-nums">{t.kills.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
              {laneLeaders.length > 0 && (
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle>Best per lane (KDA)</CardTitle>
              <OverlayBtn label="All-Star on overlay" onClick={() => toOverlay({ scene: "allstar" })} />
            </CardHeader>
            <CardContent className="space-y-1">
              {laneLeaders.map(({ lane, player }) => (
                <button key={lane} type="button" onClick={() => setDetail(player)}
                  className="flex w-full items-center gap-3 rounded-lg p-1.5 text-left hover:bg-secondary/60 transition-colors">
                  <img src={`/images/lanes/${lane}.png`} alt={lane} className="size-6 shrink-0" />
                  <span className="w-10 shrink-0 text-xs text-muted-foreground">{LANE_LABELS[lane]}</span>
                  {player.photo
                    ? <img src={localUrl(player.photo)} alt="" className="h-9 w-7 shrink-0 rounded object-cover object-top" />
                    : <div className="h-9 w-7 shrink-0 rounded bg-secondary" />}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{player.name || player.game_id}</div>
                    <div className="text-[10px] text-muted-foreground">{player.team_short}</div>
                  </div>
                  <span className="shrink-0 text-base font-bold tabular-nums text-primary">{player.kda.toFixed(2)}</span>
                </button>
              ))}
            </CardContent>
          </Card>
              )}
            </div>
          )}
        </div>
      )}

      {/* ---------- tab: players ---------- */}
      {tab === "players" && !loading && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
        <div className="min-w-32 flex-1">
          <Select value={lane} onChange={(e) => { setLane(e.target.value); setPage(1); }}>
            <option value="">All lanes</option>
            {LANE_ORDER.map((l) => <option key={l} value={l}>{LANE_LABELS[l]}</option>)}
          </Select>
        </div>
        <div className="min-w-48 flex-1">
          <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search name or ID…"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
          </div>
      {/* player table */}
      <Card>
        <CardHeader><CardTitle>Players</CardTitle></CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : data.players.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
              <BarChart3 className="size-8 text-muted-foreground" />
              <p>No stats yet — finished games show up here</p>
            </div>
          ) : (
            <>
            <div className="mb-3 text-xs text-muted-foreground">{paged.length} of {view.length} players</div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[800px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Player</th>
                    <SortTh label="G" k="games" sort={sort} onSort={toggleSort} className="text-center" />
                    <SortTh label="KDA" k="kda" sort={sort} onSort={toggleSort} className="text-center" />
                    <SortTh label="Kill" k="kills" sort={sort} onSort={toggleSort} className="text-center" />
                    <SortTh label="Assist" k="assists" sort={sort} onSort={toggleSort} className="text-center" />
                    <SortTh label="Avg DMG" k="damage_avg" sort={sort} onSort={toggleSort} className="text-center" />
                    <SortTh label="TP%" k="tp_avg" sort={sort} onSort={toggleSort} className="text-center" />
                    <SortTh label="MVP" k="mvp" sort={sort} onSort={toggleSort} className="text-center" />
                    <SortTh label="Win %" k="winrate" sort={sort} onSort={toggleSort} className="text-center" />
                    <th className="px-3 py-2 text-center font-medium">Hero</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((p, i) => (
                    <tr key={p.game_id} onClick={() => setDetail(p)} className="border-b border-border/60 last:border-0 cursor-pointer hover:bg-secondary/50 transition-colors">
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="w-5 shrink-0 text-right text-xs text-muted-foreground">{(page - 1) * PAGE_SIZE + i + 1}</span>
                          {p.photo
                            ? <img src={localUrl(p.photo)} alt="" className="size-10 w-7 shrink-0 rounded object-cover object-top" />
                            : <div className="size-10 w-7 shrink-0 rounded bg-secondary" />}
                          {teamLogos[p.team_short]
                            ? <img src={localUrl(teamLogos[p.team_short])} alt="" className="size-6 shrink-0 rounded object-contain" />
                            : <div className="size-6 shrink-0 rounded bg-secondary" />}
                          <div>
                            <div className="font-medium">{p.name || p.game_id}</div>
                            <div className="text-xs text-muted-foreground">{[p.team_short, LANE_LABELS[p.lane]].filter(Boolean).join(" · ")} · <CopyId id={p.game_id} /></div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 text-center">{p.games}</td>
                      <td className="px-3 text-center font-semibold text-primary">{p.kda.toFixed(2)}</td>
                      <td className="px-3 text-center tabular-nums">{p.kills}</td>
                      <td className="px-3 text-center tabular-nums">{p.assists}</td>
                      <td className="px-3 text-center tabular-nums">{p.damage_avg.toLocaleString()}</td>
                      <td className="px-3 text-center">{p.tp_avg != null ? p.tp_avg : "-"}</td>
                      <td className="px-3 text-center">{p.mvp > 0 ? <Badge variant="default">{p.mvp}</Badge> : <span className="text-muted-foreground">0</span>}</td>
                      <td className="px-3 text-center">{p.winrate}%</td>
                      <td className="px-3 text-center">
                        {p.top_hero ? (
                          <div className="flex flex-col items-center gap-0.5" title={`${p.top_hero.name} · ${p.top_hero.games} games`}>
                            <img src={localUrl(p.top_hero.image)} alt="" className="size-8 rounded object-cover" />
                            <span className="max-w-16 truncate text-[10px] text-muted-foreground">{p.top_hero.name}</span>
                          </div>
                        ) : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="mt-4 flex items-center justify-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>← Prev</Button>
                <span className="text-sm text-muted-foreground">{page} / {totalPages}</span>
                <Button variant="outline" size="sm" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}>Next →</Button>
              </div>
            )}
            </>
          )}
        </CardContent>
      </Card>
        </div>
      )}

      {/* ---------- tab: heroes ---------- */}
      {tab === "heroes" && !loading && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <HeroList title="Top Pick" items={data.topPicks || []} kind="pick" onOverlay={() => toOverlay({ scene: "heroes", hero_kind: "pick" })} />
            <HeroList title="Top Ban" items={data.topBans || []} kind="ban" onOverlay={() => toOverlay({ scene: "heroes", hero_kind: "ban" })} />
          </div>
          {data.players.length > 0 && (
          <Card>
            <CardHeader><CardTitle>Widest hero pool</CardTitle></CardHeader>
            <CardContent className="space-y-1">
              {versatile.map((p, i) => (
                <button key={p.game_id} type="button" onClick={() => setDetail(p)}
                  className="flex w-full items-center gap-3 rounded-lg p-1.5 text-left hover:bg-secondary/60 transition-colors">
                  <span className={cn("shrink-0 rounded-full w-5 h-5 flex items-center justify-center text-[11px] font-bold", RANK_BADGE[i])}>{i + 1}</span>
                  {p.photo
                    ? <img src={localUrl(p.photo)} alt="" className="h-9 w-7 shrink-0 rounded object-cover object-top" />
                    : <div className="h-9 w-7 shrink-0 rounded bg-secondary" />}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{p.name || p.game_id}</div>
                    <div className="text-[10px] text-muted-foreground">{[p.team_short, LANE_LABELS[p.lane]].filter(Boolean).join(" · ")}</div>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{p.hero_count} <span className="text-[10px] text-muted-foreground">hero · {p.games} games</span></span>
                </button>
              ))}
            </CardContent>
          </Card>
          )}
        </div>
      )}

      {/* ---------- tab: games ---------- */}
      {tab === "games" && !loading && (
        <div className="space-y-4">
          {data.games.length === 0 && (
            <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No recorded games yet</CardContent></Card>
          )}
      {/* games list, grouped by Laos date */}
      {data.games.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Recorded games ({data.games.length})</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            {canEdit && (
              !ticked.length ? <p className="flex min-h-[50px] items-center text-xs text-muted-foreground">Game in the wrong round? Tick it to move it.</p> :
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-primary/60 px-3 py-2 text-sm">
                <span className="text-muted-foreground">{ticked.length} selected · change round to</span>
                <Select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="h-8 w-40 text-xs">
                  <option value="">— Round —</option>
                  {rounds.map((r) => <option key={r.id} value={String(r.id)}>{r.name}</option>)}
                  <option value="none">No round</option>
                </Select>
                <Button size="sm" disabled={!moveTo} onClick={() => moveGames(ticked, moveTo)}>Move</Button>
              </div>
            )}
            {groupByLaosDay(data.games).map(({ day, games }) => (
              <div key={day} className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <span>📅 {day}</span>
                  <span className="rounded bg-secondary px-1.5 py-0.5">{games.length} games</span>
                  <span className="h-px flex-1 bg-border" />
                </div>
                {games.map((g) => {
                  const [a, b] = g.teams;
                  const short = g.game_time > 0 && g.game_time < SHORT_GAME_SEC;
                  return (
                    <div key={g.battle_id} onClick={() => setGameDetail(g)}
                      className={cn("flex cursor-pointer items-center gap-3 rounded-md border p-3 text-sm transition-colors hover:bg-secondary/50", short ? "border-amber-500/50" : "border-border")}>
                      {canEdit && (
                        <button type="button" role="checkbox" aria-checked={ticked.includes(g.battle_id)} aria-label="Select game"
                          onClick={(e) => { e.stopPropagation(); toggleTick(g.battle_id); }}
                          className={cn("flex size-5 shrink-0 items-center justify-center rounded border text-xs font-bold",
                            ticked.includes(g.battle_id) ? "border-primary bg-primary text-primary-foreground" : "border-border text-transparent hover:border-primary/60")}>✓</button>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 font-medium">
                          <span className={cn(a?.win && "text-emerald-400", a && !a.registered && "text-amber-400")}>{a?.short || "?"}</span>
                          <span className="text-muted-foreground">vs</span>
                          <span className={cn(b?.win && "text-emerald-400", b && !b.registered && "text-amber-400")}>{b?.short || "?"}</span>
                          {a && b && <span className="text-muted-foreground">({a.kills}–{b.kills})</span>}
                          {g.unregistered && <Badge variant="secondary" className="border border-amber-500/40 text-amber-400">⚠ Unregistered team</Badge>}
                          {short && <Badge variant="secondary" className="border border-amber-500/40 text-amber-400">⚠ Very short — remake?</Badge>}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          <span>{[g.round_name, g.match_no && `Match ${g.match_no}`, g.game_no && `Game ${g.game_no}`].filter(Boolean).join(" · ") || "—"}</span>
                          <span>· 🕒 {fmtLaosTime(g.created_at)}</span>
                          {g.game_time > 0 && <span>· ⏱ {fmtTime(g.game_time)}</span>}
                        </div>
                      </div>
                      {g.mvp && (
                        <div className="hidden shrink-0 items-center gap-2 sm:flex" title="MVP">
                          {g.mvp.photo
                            ? <img src={localUrl(g.mvp.photo)} alt="" className="h-9 w-7 rounded object-cover object-top" />
                            : <div className="h-9 w-7 rounded bg-secondary" />}
                          <div className="text-xs leading-tight">
                            <div className="font-semibold text-primary">⭐ MVP</div>
                            <div className="max-w-24 truncate">{g.mvp.name}</div>
                            {g.mvp.hero_name && <div className="max-w-24 truncate text-[10px] text-muted-foreground">{g.mvp.hero_name}</div>}
                          </div>
                        </div>
                      )}
                      <Badge variant={a?.win ? "success" : "secondary"}><Trophy className="mr-1 size-3" />{a?.win ? a.short : b?.short}</Badge>
                      {canEdit && <Button variant="outline" size="icon" className="text-destructive hover:border-destructive/50" onClick={(e) => { e.stopPropagation(); setDeleteTarget(g.battle_id); }} title="Delete game"><Trash2 /></Button>}
                    </div>
                  );
                })}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {/* backfill: record a past game that was missed */}
      {canEdit && activeTour && activeTour.record && !bfOpen && (
        <button type="button" onClick={() => { setBfOpen(true); loadBattles(); }} className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
          Missing a game? Record it from the judge's recent games
        </button>
      )}
      {canEdit && activeTour && activeTour.record && bfOpen && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Record a missed game</CardTitle>
            <Button variant="outline" size="sm" onClick={loadBattles} disabled={bfLoading}>{bfLoading ? "Loading…" : "Refresh"}</Button>
          </CardHeader>
          <CardContent>
            {battles === null ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : battles.battles.length === 0 ? (
              <p className="text-sm text-muted-foreground">No games found</p>
            ) : (
              <div className="space-y-2">
                {battles.battles.map((b) => (
                  <div key={b.battle_id} className="flex items-center gap-3 rounded-md border border-border p-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-xs text-muted-foreground">{b.battle_id}</div>
                      <div className="text-xs text-muted-foreground">{b.time}</div>
                    </div>
                    {b.recorded ? (
                      <Badge variant="success">Recorded</Badge>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => captureBattle(b.battle_id)}>Record</Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
        </div>
      )}

      {/* game detail */}
      <Dialog open={!!gameDetail} onClose={() => setGameDetail(null)} className="max-w-4xl"
        title={gameDetail ? `${gameDetail.teams[0]?.short || "?"} vs ${gameDetail.teams[1]?.short || "?"}` : ""}
        description={gameDetail ? [
          [gameDetail.round_name, gameDetail.match_no && `Match ${gameDetail.match_no}`, gameDetail.game_no && `Game ${gameDetail.game_no}`].filter(Boolean).join(" · "),
          `🕒 ${fmtLaos(gameDetail.created_at)}`,
          gameDetail.game_time > 0 && `⏱ ${fmtTime(gameDetail.game_time)}`
        ].filter(Boolean).join("  ·  ") : ""}>
        {gameDetail && canEdit && (
          <div className="mb-4 flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Round</span>
            <Select value={String(rounds.find((r) => r.name === gameDetail.round_name)?.id || (gameDetail.round_name ? "" : "none"))}
              onChange={(e) => e.target.value && moveGames([gameDetail.battle_id], e.target.value)} className="h-8 w-44 text-xs">
              {gameDetail.round_name && !rounds.some((r) => r.name === gameDetail.round_name) && <option value="">{gameDetail.round_name}</option>}
              {rounds.map((r) => <option key={r.id} value={String(r.id)}>{r.name}</option>)}
              <option value="none">No round</option>
            </Select>
          </div>
        )}
        {gameDetail && (
          <div className="grid max-h-[70vh] gap-4 overflow-y-auto md:grid-cols-2">
            {gameDetail.teams.map((t) => (
              <div key={t.campid} className={cn("rounded-lg border p-3", t.win ? "border-emerald-500/50 bg-emerald-500/5" : "border-border")}>
                <div className="mb-3 flex items-center gap-2">
                  {teamLogos[t.short]
                    ? <img src={localUrl(teamLogos[t.short])} alt="" className="size-9 rounded object-contain" />
                    : <div className="size-9 rounded bg-secondary" />}
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{t.short || "?"}</div>
                    <div className="truncate text-xs text-muted-foreground">{t.name}</div>
                  </div>
                  <div className="text-right">
                    <div className={cn("text-xs font-bold", t.win ? "text-emerald-400" : "text-muted-foreground")}>{t.win ? "WIN" : "LOSE"}</div>
                    <div className="text-lg font-bold tabular-nums">{t.kills} <span className="text-xs font-normal text-muted-foreground">kill</span></div>
                  </div>
                </div>
                {canEdit && (
                  <div className="mb-3">
                    <div className="mb-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                      Fix team
                      {!t.registered && <span className="text-amber-400">(unregistered — pick the right team)</span>}
                    </div>
                    <Select value={t.registered ? t.short : ""} className="h-9 text-sm"
                      onChange={(e) => changeGameTeam(gameDetail.battle_id, t.campid, e.target.value)}>
                      <option value="" disabled>— Pick team —</option>
                      {regTeams.map((rt) => (
                        <option key={rt.short} value={rt.short}>{rt.short} · {rt.name}</option>
                      ))}
                    </Select>
                  </div>
                )}
                {t.bans?.length > 0 && (
                  <div className="mb-3">
                    <div className="mb-1 text-[11px] text-muted-foreground">Bans</div>
                    <div className="flex flex-wrap gap-1.5">
                      {t.bans.map((bn) => (
                        <div key={bn.order} className="flex w-11 flex-col items-center gap-0.5" title={`Ban #${bn.order} · ${bn.name}`}>
                          <img src={localUrl(bn.image)} alt="" className="size-9 rounded object-cover grayscale opacity-70" />
                          <span className="w-full truncate text-center text-[9px] text-muted-foreground">{bn.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="space-y-1">
                  {t.players.map((p) => (
                    <div key={p.game_id} className="flex items-center gap-2 rounded-md bg-secondary/40 p-1.5">
                      {p.hero_image
                        ? <img src={localUrl(p.hero_image)} alt="" className="size-9 shrink-0 rounded object-cover" />
                        : <div className="size-9 shrink-0 rounded bg-secondary" />}
                      {p.lane ? <img src={`/images/lanes/${p.lane}.png`} alt="" className="size-4 shrink-0" /> : <span className="size-4 shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 truncate text-sm font-medium">
                          {p.name || p.game_id}
                          {p.mvp && <span className="rounded bg-primary px-1 text-[9px] font-bold text-primary-foreground">MVP</span>}
                        </div>
                        <div className="truncate text-[10px] text-muted-foreground">{p.hero_name && <span className="text-foreground/80">{p.hero_name}</span>}{p.hero_name && " · "}DMG {p.damage.toLocaleString()}</div>
                      </div>
                      <div className="shrink-0 text-sm font-semibold tabular-nums">
                        {p.kills}<span className="text-muted-foreground">/</span><span className="text-red-400">{p.deaths}</span><span className="text-muted-foreground">/</span>{p.assists}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Dialog>
    </div>
  );
}
