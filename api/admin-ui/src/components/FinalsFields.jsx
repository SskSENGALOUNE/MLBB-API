import { useEffect, useState } from "react";
import { Select } from "@/components/ui/select";
import { api } from "@/lib/api";
import { cn, localUrl } from "@/lib/utils";
import { LANES } from "@/lib/overlay";

const time = (utc) => new Date(`${String(utc).replace(" ", "T")}Z`)
  .toLocaleString("en-GB", { timeZone: "Asia/Vientiane", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

// Finals MVP: pick the match, check which games count, then pick the player. The top 3 are only a
// suggestion: nobody is chosen until someone clicks, so the preview stays empty until then.
export function FinalsFields({ cfg, onChange }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [a, b] = cfg.teams || [];
  useEffect(() => {
    if (!cfg.tournament_id) return;
    let alive = true;
    const q = new URLSearchParams({ tournament_id: cfg.tournament_id, round: cfg.round || "", a: a || "", b: b || "" });
    if (cfg.match_round != null) q.set("match_round", cfg.match_round);
    api(`/api/overlay/finals?${q}`).then((d) => { if (alive) { setData(d); setError(""); } })
      .catch((err) => { if (alive) { setData(null); setError(err.message); } });
    return () => { alive = false; };
  }, [cfg.tournament_id, cfg.round, cfg.match_round, a, b]);

  // Follow what the server settled on: the latest match when these teams never met, and no
  // player left over from another scene or match
  const series = data?.series;
  useEffect(() => {
    if (!series) return;
    const samePair = [...series.teams].sort().join() === [a, b].sort().join();
    const known = !cfg.game_id || series.players.some((p) => String(p.game_id) === String(cfg.game_id));
    if (!samePair || !known || cfg.match_round !== series.round) onChange({ ...cfg, teams: series.teams, match_round: series.round, game_id: known ? cfg.game_id : "" });
  }, [series]);

  if (error) return <p className="text-sm text-destructive sm:col-span-2">{error}</p>;
  if (!data) return <p className="text-sm text-muted-foreground sm:col-span-2">Loading…</p>;
  if (!series) return <p className="text-sm text-muted-foreground sm:col-span-2">No games in this round yet</p>;

  const pick = (id) => onChange({ ...cfg, teams: series.teams, match_round: series.round, game_id: String(id) });
  const matchKey = (m) => `${m.teams.join(" vs ")} · ${m.round}`;
  return (
    <div className="space-y-3 sm:col-span-2">
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-muted-foreground">Match</div>
        <Select value={matchKey(series)} onChange={(e) => {
          const m = data.matches.find((x) => matchKey(x) === e.target.value);
          onChange({ ...cfg, teams: m.teams, match_round: m.round, game_id: "" });
        }}>
          {data.matches.map((m) => (
            <option key={matchKey(m)} value={matchKey(m)}>{m.teams[0]} {m.wins[0]}–{m.wins[1]} {m.teams[1]} · {m.round || "No round"} · {m.games} game{m.games === 1 ? "" : "s"}</option>
          ))}
        </Select>
      </div>

      <div className="rounded-lg border border-border bg-secondary/30 px-3 py-2 text-xs">
        <div className="mb-1 font-medium">Games counted: {series.games.length}</div>
        {series.games.map((g, i) => (
          <div key={g.battle_id} className="flex justify-between gap-3 tabular-nums text-muted-foreground">
            <span>Game {i + 1} · {time(g.created_at)} · {g.round || "No round"}</span>
            <span className="font-medium text-foreground">{g.winner || "?"} won</span>
          </div>
        ))}
        <div className="mt-1.5 text-muted-foreground">Wrong game here? Change its round in Stats → Games.</div>
      </div>

      <div className="space-y-1.5">
        <div className="text-xs font-medium text-muted-foreground">Suggested · you decide</div>
        <div className="grid grid-cols-3 gap-2">
          {series.players.slice(0, 3).map((p) => (
            <button key={p.game_id} type="button" onClick={() => pick(p.game_id)}
              className={cn("rounded-lg border p-2 text-left transition-colors",
                String(cfg.game_id) === String(p.game_id) ? "border-primary bg-primary/10" : "border-border hover:bg-secondary")}>
              <div className="flex items-center gap-2">
                {p.photo ? <img src={localUrl(p.photo)} alt="" className="h-10 w-8 shrink-0 rounded object-cover object-top" /> : <div className="h-10 w-8 shrink-0 rounded bg-secondary" />}
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{p.name}</div>
                  <div className="truncate text-[11px] text-muted-foreground">{[p.team, LANES[p.lane]].filter(Boolean).join(" · ")}</div>
                </div>
              </div>
              <div className="mt-1.5 text-[11px] tabular-nums text-muted-foreground">KDA {p.kda} ({p.kda_line})</div>
              <div className="text-[11px] tabular-nums text-muted-foreground">MVP {p.mvp}/{series.games.length}{p.tp != null ? ` · Teamfight ${p.tp}%` : ""}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="text-xs font-medium text-muted-foreground">Finals MVP</div>
        <Select value={String(cfg.game_id || "")} onChange={(e) => pick(e.target.value)} searchable>
          <option value="">— Pick a player —</option>
          {series.players.map((p) => <option key={p.game_id} value={String(p.game_id)}>{p.name} · {p.team} · KDA {p.kda}</option>)}
        </Select>
      </div>
    </div>
  );
}
