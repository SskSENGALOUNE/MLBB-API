import { useEffect, useRef, useState } from "react";
import { Radio, Bookmark, Trash2, Pencil, Trophy, User, Swords, Tv, Flame, ListOrdered, Star, PanelBottom, Crosshair, Repeat, Award } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { CopyId } from "@/components/CopyId";
import { useToast } from "@/components/ui/toast";
import { DownloadPng, OverlayPreview } from "@/components/OverlayPreview";
import { SceneFields } from "@/components/OverlayDialog";
import { OBS_PATH, SCENES, LOOP_INTERVALS, showOverlay, playLoop, useOverlayState, usePreview } from "@/lib/overlay";

const DIVISION = { men: "Men", women: "Women", mixed: "Mixed" };
const divOf = (t) => (t && DIVISION[t.category] ? t.category : "mixed");
const DIV_ON = { men: "border-sky-500 bg-sky-500 text-white", women: "border-pink-500 bg-pink-500 text-white", mixed: "border-primary bg-primary text-primary-foreground" };
const SCENE_ICON = { top5: Trophy, player: User, h2h: Swords, duel: Crosshair, heroes: Flame, standings: ListOrdered, allstar: Star, lower: PanelBottom, fmvp: Award };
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
  // keep what was picked for other scenes, so switching back and forth loses nothing
  // (two-team scenes start with the top 2 teams, Lane Duel with Mid)
  // The Finals MVP card is made for a full-screen graphic; the background comes back when leaving it
  const bgBefore = useRef(undefined);
  function setScene(scene) {
    if (scene === cfg.scene) return;
    let bg = cfg.bg;
    if (scene === "fmvp") { bgBefore.current = cfg.bg; bg = "full"; }
    else if (cfg.scene === "fmvp") bg = bgBefore.current;
    pickScene(scene, bg);
  }
  const pickScene = (scene, bg) => setCfg((c) => ({
    ...c, scene, bg, metric: c.metric || "kills", game_id: c.game_id || "",
    teams: c.teams?.[0] && c.teams?.[1] ? c.teams : [data.teams[0]?.short || "", data.teams[1]?.short || ""],
    hero_kind: c.hero_kind || "both", lane: c.lane || "mid", lower_kind: c.lower_kind || "player", position: c.position || "center",
  }));

  // ---- loop: tick presets, pick seconds, play ----
  const [picked, setPicked] = useState([]);
  const [interval, setIntervalSecs] = useState(10);
  const togglePick = (id) => setPicked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  async function startLoop() {
    setBusy(true);
    try { await playLoop(picked, interval); toast.ok(`Loop on air · ${picked.length} presets every ${interval}s`); }
    catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  }
  async function renamePreset(p) {
    const name = window.prompt("Preset name", p.name);
    if (name == null) return;
    try { await api(`/api/overlay/presets/${p.id}`, { method: "POST", body: { name } }); reload(); }
    catch (err) { toast.error(err.message); }
  }

  async function onAir(c = cfg) {
    setBusy(true);
    try { await showOverlay(c); toast.ok("On air"); return true; }
    catch (err) { toast.error(err.message); return false; }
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
                      title={s.hint}
                      className={cn("flex flex-col items-center gap-1 rounded-lg border px-1 py-2.5 text-xs font-medium transition-colors",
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
              <OverlayPreview {...preview} onAir={() => onAir()} busy={busy} label={`${SCENES[cfg.scene]?.label} · ${preview.view?.title || ""}`} />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={savePreset} disabled={!!preview.error || !cfg.tournament_id}>
                    <Bookmark /> Save preset
                  </Button>
                  <DownloadPng cfg={cfg} disabled={!!preview.error || preview.loading || !cfg.tournament_id} />
                </div>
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
        {presets.length > 1 && (
          <div className="mx-6 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm">
            <Repeat className="size-4 text-primary" />
            <span className="text-muted-foreground">Loop: tick 2+ presets, then</span>
            <Select value={String(interval)} onChange={(e) => setIntervalSecs(Number(e.target.value))} className="h-8 w-32 text-xs">
              {LOOP_INTERVALS.map((s) => <option key={s} value={String(s)}>every {s} s</option>)}
            </Select>
            <Button size="sm" disabled={busy || picked.length < 2} onClick={startLoop} className="ml-auto bg-red-600 text-white hover:bg-red-600/90">
              <Repeat /> Play loop ({picked.length})
            </Button>
          </div>
        )}
        <CardContent className="space-y-2">
          {presets.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">No presets yet — set up a scene above and press “Save preset”</p>
          )}
          {presets.map((p) => {
            const Icon = SCENE_ICON[p.cfg.scene] || Tv;
            const t = tournaments.find((x) => x.id === p.cfg.tournament_id);
            const inLoop = state?.loop?.ids?.[state.loop.index] === p.id;
            const live = state?.on && (inLoop || (!state.loop && JSON.stringify(state.cfg) === JSON.stringify(p.cfg)));
            const order = picked.indexOf(p.id);
            return (
              <div key={p.id} className={cn("flex items-center gap-3 rounded-lg border border-border p-2.5", live && "border-red-500/60 bg-red-500/10")}>
                {presets.length > 1 && (
                  <button type="button" onClick={() => togglePick(p.id)} title="Add to loop"
                    className={cn("flex size-6 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold",
                      order >= 0 ? "border-primary bg-primary text-primary-foreground" : "border-border text-transparent hover:border-primary/60")}>
                    {order >= 0 ? order + 1 : "·"}
                  </button>
                )}
                <Icon className="size-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => renamePreset(p)} title="Rename" className="block max-w-full truncate text-left text-sm font-medium hover:underline">{p.name}</button>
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
