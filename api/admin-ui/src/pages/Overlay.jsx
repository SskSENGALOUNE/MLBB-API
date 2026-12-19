import { useEffect, useState } from "react";
import { Radio, Bookmark, Trash2, Pencil, Trophy, User, Swords, Tv } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { CopyId } from "@/components/CopyId";
import { useToast } from "@/components/ui/toast";
import { OverlayPreview } from "@/components/OverlayPreview";
import { SceneFields } from "@/components/OverlayDialog";
import { OBS_PATH, SCENES, showOverlay, useOverlayState, usePreview } from "@/lib/overlay";

const DIVISION = { men: "Men", women: "Women", mixed: "Mixed" };
const divOf = (t) => (t && DIVISION[t.category] ? t.category : "mixed");
const DIV_ON = { men: "border-sky-500 bg-sky-500 text-white", women: "border-pink-500 bg-pink-500 text-white", mixed: "border-primary bg-primary text-primary-foreground" };
const SCENE_ICON = { top5: Trophy, player: User, h2h: Swords };
// Start on the tournament last viewed on the Stats page
const lastStatsTid = () => { try { return JSON.parse(localStorage.getItem("stats.view"))?.tid; } catch { return null; } };

export default function Overlay() {
  const toast = useToast();
  const { state, presets, reload } = useOverlayState();
  const [tournaments, setTournaments] = useState([]);
  const [div, setDiv] = useState("mixed");
  const [cfg, setCfg] = useState({ scene: "top5", metric: "kills", tournament_id: "", round: "", hide_after: 0 });
  const [data, setData] = useState({ players: [], teams: [], rounds: [] });
  const [busy, setBusy] = useState(false);
  const preview = usePreview(cfg.tournament_id ? cfg : null);
  const obsUrl = `${location.origin}${OBS_PATH}`;

  useEffect(() => {
    api("/api/tournaments").then(({ tournaments, activeId }) => {
      setTournaments(tournaments);
      const saved = lastStatsTid();
      const pick = tournaments.find((t) => String(t.id) === String(saved)) || tournaments.find((t) => t.id === activeId) || tournaments[0];
      if (pick) { setDiv(divOf(pick)); setCfg((c) => ({ ...c, tournament_id: pick.id })); }
    }).catch((err) => toast.error(err.message));
  }, []);

  // players / teams / rounds of the chosen tournament + round, for the pickers
  useEffect(() => {
    if (!cfg.tournament_id) return;
    api(`/api/records?tournament_id=${cfg.tournament_id}${cfg.round ? `&round=${encodeURIComponent(cfg.round)}` : ""}`)
      .then((d) => setData({ players: d.players || [], teams: d.teams || [], rounds: d.rounds || [] }))
      .catch(() => {});
  }, [cfg.tournament_id, cfg.round]);

  const inDiv = tournaments.filter((t) => divOf(t) === div);
  function pickDiv(d) {
    setDiv(d);
    const list = tournaments.filter((t) => divOf(t) === d);
    const pick = list.find((t) => t.active) || [...list].sort((a, b) => (b.games || 0) - (a.games || 0))[0];
    if (pick) setCfg((c) => ({ ...c, tournament_id: pick.id, round: "" }));
  }
  const setScene = (scene) => setCfg((c) => ({ ...c, scene, metric: c.metric || "kills", game_id: c.game_id || "", teams: c.teams || ["", ""] }));

  async function onAir(c = cfg) {
    setBusy(true);
    try { await showOverlay(c); toast.ok("On air"); }
    catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  }
  async function savePreset() {
    try { await api("/api/overlay/presets", { method: "POST", body: { cfg } }); reload(); toast.ok("Preset saved"); }
    catch (err) { toast.error(err.message); }
  }
  async function removePreset(id) {
    try { await api(`/api/overlay/presets/${id}`, { method: "DELETE" }); reload(); }
    catch (err) { toast.error(err.message); }
  }
  function editPreset(p) {
    const t = tournaments.find((x) => x.id === p.cfg.tournament_id);
    if (t) setDiv(divOf(t));
    setCfg({ ...p.cfg });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Overlay" />

      {/* OBS link: set once */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm">
        <Tv className="size-4 text-primary" />
        <span className="text-muted-foreground">OBS Browser Source (1920×1080):</span>
        <code className="rounded bg-secondary px-2 py-0.5 text-xs">{obsUrl}</code>
        <CopyId id={obsUrl} iconOnly className="p-1.5" />
      </div>

      <Card>
        <CardContent className="grid gap-6 pt-6 lg:grid-cols-[1fr_1.25fr]">
          {/* 1. what to show */}
          <div className="space-y-5">
            <Step n="1" label="Tournament">
              <div className="flex gap-2">
                {Object.keys(DIVISION).map((d) => {
                  const n = tournaments.filter((t) => divOf(t) === d).length;
                  return (
                    <button key={d} type="button" disabled={!n} onClick={() => pickDiv(d)}
                      className={cn("flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-40",
                        div === d ? DIV_ON[d] : "border-border hover:bg-secondary")}>
                      {DIVISION[d]}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <Select value={String(cfg.tournament_id || "")} onChange={(e) => setCfg((c) => ({ ...c, tournament_id: Number(e.target.value), round: "" }))}>
                  {inDiv.map((t) => <option key={t.id} value={String(t.id)}>{t.name} · {t.games || 0} games</option>)}
                </Select>
                <Select value={cfg.round} onChange={(e) => setCfg((c) => ({ ...c, round: e.target.value }))} className="w-36">
                  <option value="">All rounds</option>
                  {data.rounds.map((r) => <option key={r} value={r}>{r}</option>)}
                </Select>
              </div>
            </Step>

            <Step n="2" label="Scene">
              <div className="grid grid-cols-3 gap-2">
                {Object.entries(SCENES).map(([k, s]) => {
                  const Icon = SCENE_ICON[k];
                  return (
                    <button key={k} type="button" onClick={() => setScene(k)}
                      className={cn("flex flex-col items-center gap-1 rounded-lg border px-2 py-3 text-sm font-medium transition-colors",
                        cfg.scene === k ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-secondary")}>
                      <Icon className="size-5" />
                      {s.label}
                    </button>
                  );
                })}
              </div>
              <SceneFields cfg={cfg} onChange={setCfg} players={data.players} teams={data.teams} />
            </Step>
          </div>

          {/* 2. check and go */}
          <div className="space-y-3">
            <Step n="3" label="Check & go on air">
              <OverlayPreview {...preview} />
              <div className="flex items-center justify-between gap-2">
                <Button variant="ghost" size="sm" onClick={savePreset} disabled={!!preview.error || !cfg.tournament_id}>
                  <Bookmark /> Save preset
                </Button>
                <Button onClick={() => onAir()} disabled={busy || !!preview.error || preview.loading || !cfg.tournament_id}
                  className="h-11 bg-red-600 px-6 text-base font-semibold text-white hover:bg-red-600/90">
                  <Radio /> ON AIR
                </Button>
              </div>
            </Step>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>Presets</CardTitle>
          <span className="text-xs text-muted-foreground">Prepared before the show · one click to go on air</span>
        </CardHeader>
        <CardContent className="space-y-2">
          {presets.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">No presets yet — set up a scene above and press “Save preset”</p>
          )}
          {presets.map((p) => {
            const Icon = SCENE_ICON[p.cfg.scene] || Tv;
            const t = tournaments.find((x) => x.id === p.cfg.tournament_id);
            const live = state?.on && JSON.stringify(state.cfg) === JSON.stringify(p.cfg);
            return (
              <div key={p.id} className={cn("flex items-center gap-3 rounded-lg border border-border p-2.5", live && "border-red-500/60 bg-red-500/10")}>
                <Icon className="size-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{[t?.name, p.cfg.round || "All rounds"].filter(Boolean).join(" · ")}</div>
                </div>
                <Button size="icon" variant="ghost" onClick={() => editPreset(p)} title="Load into the editor"><Pencil /></Button>
                <Button size="icon" variant="ghost" className="text-destructive" onClick={() => removePreset(p.id)} title="Delete preset"><Trash2 /></Button>
                <Button size="sm" disabled={busy} onClick={() => onAir(p.cfg)} className="bg-red-600 text-white hover:bg-red-600/90">
                  <Radio /> {live ? "On air" : "ON AIR"}
                </Button>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}

function Step({ n, label, children }) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[11px] text-primary-foreground">{n}</span>
        {label}
      </div>
      {children}
    </div>
  );
}
