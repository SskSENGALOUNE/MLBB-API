import { useEffect, useState } from "react";
import { Radio, Bookmark } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { DownloadPng, OverlayPreview } from "@/components/OverlayPreview";
import { FinalsFields } from "@/components/FinalsFields";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { METRICS, HIDE_AFTER, SCENES, LANES, POSITIONS, BACKGROUNDS, HERO_KINDS, showOverlay, usePreview } from "@/lib/overlay";

// The few choices a scene needs. players / teams come from the Stats data of the chosen tournament.
export function SceneFields({ cfg, onChange, players = [], teams = [] }) {
  const set = (patch) => onChange({ ...cfg, ...patch });
  const teamOptions = teams.map((t) => <option key={t.short} value={t.short}>{t.short}{t.name && t.name !== t.short ? ` · ${t.name}` : ""}</option>);
  const metricField = (
    <Field label="Ranking">
      <Select value={cfg.metric || "kills"} onChange={(e) => set({ metric: e.target.value })}>
        {Object.entries(METRICS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </Select>
    </Field>
  );
  const playerField = (
    <Field label="Player">
      <Select value={cfg.game_id || ""} onChange={(e) => set({ game_id: e.target.value })} searchable>
        <option value="">— Pick a player —</option>
        {[...players].sort((a, b) => (a.name || "").localeCompare(b.name || "")).map((p) => (
          <option key={p.game_id} value={String(p.game_id)}>{p.name || p.game_id}{p.team_short ? ` · ${p.team_short}` : ""}</option>
        ))}
      </Select>
    </Field>
  );
  const twoTeams = (
    <>
      <Field label="Team (left)">
        <Select value={cfg.teams?.[0] || ""} onChange={(e) => set({ teams: [e.target.value, cfg.teams?.[1] || ""] })}>
          <option value="">— Pick a team —</option>{teamOptions}
        </Select>
      </Field>
      <Field label="Team (right)">
        <Select value={cfg.teams?.[1] || ""} onChange={(e) => set({ teams: [cfg.teams?.[0] || "", e.target.value] })}>
          <option value="">— Pick a team —</option>{teamOptions}
        </Select>
      </Field>
    </>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {cfg.scene === "fmvp" && <FinalsFields cfg={cfg} onChange={onChange} />}
      {cfg.scene === "top5" && metricField}
      {cfg.scene === "player" && playerField}
      {cfg.scene === "heroes" && (
        <Field label="Show">
          <Select value={cfg.hero_kind || "both"} onChange={(e) => set({ hero_kind: e.target.value })}>
            {Object.entries(HERO_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
      )}
      {cfg.scene === "duel" && (
        <>
          <Field label="Lane">
            <Select value={cfg.lane || ""} onChange={(e) => set({ lane: e.target.value })}>
              <option value="">— Pick a lane —</option>
              {Object.entries(LANES).map(([k, l]) => <option key={k} value={k}><img src={`/images/lanes/${k}.png`} alt="" className="mr-1.5 inline-block size-4 align-[-3px]" />{l}</option>)}
            </Select>
          </Field>
          <div className="hidden sm:block" />
          {twoTeams}
        </>
      )}
      {cfg.scene === "lower" && (
        <>
          <Field label="Bar shows">
            <Select value={cfg.lower_kind || "player"} onChange={(e) => set({ lower_kind: e.target.value })}>
              <option value="player">One player</option>
              <option value="leaders">Top 3 of a ranking</option>
            </Select>
          </Field>
          {(cfg.lower_kind || "player") === "player" ? playerField : metricField}
        </>
      )}
      {cfg.scene === "h2h" && twoTeams}
      {cfg.scene !== "lower" && cfg.bg !== "full" && (
        <Field label="Position">
          <Select value={cfg.position || "center"} onChange={(e) => set({ position: e.target.value })}>
            {Object.entries(POSITIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
      )}
      <Field label="Background">
        <Select value={cfg.scene === "lower" && cfg.bg === "full" ? "solid" : cfg.bg || "clear"} onChange={(e) => set({ bg: e.target.value, ...(e.target.value === "full" ? { position: "center" } : {}) })}>
          {Object.entries(BACKGROUNDS).filter(([k]) => !(k === "full" && cfg.scene === "lower")).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </Field>
      <Field label="On screen">
        <Select value={String(cfg.hide_after || 0)} onChange={(e) => set({ hide_after: Number(e.target.value) })}>
          {HIDE_AFTER.map((h) => <option key={h.v} value={String(h.v)}>{h.label}</option>)}
        </Select>
      </Field>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

const isOnePlayer = (c) => c.scene === "player" || (c.scene === "lower" && (c.lower_kind || "player") === "player");

// Opened from the 📺 buttons on the Stats page: the scene is already set up; check the preview and press ON AIR.
export function OverlayDialog({ cfg: initial, onClose, players, teams }) {
  const toast = useToast();
  const [cfg, setCfg] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (initial) setCfg(initial); }, [initial]);
  const preview = usePreview(cfg);

  // returns false when it failed, so the full-screen preview stays open
  async function onAir() {
    setBusy(true);
    try {
      await showOverlay(cfg);
      toast.ok("On air");
      onClose();
      return true;
    } catch (err) {
      toast.error(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function savePreset() {
    try {
      await api("/api/overlay/presets", { method: "POST", body: { cfg } });
      toast.ok("Saved to presets (Overlay page)");
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <Dialog open={!!initial} onClose={onClose} title={cfg ? `Overlay · ${SCENES[cfg.scene]?.label}` : ""} className="max-w-2xl">
      {cfg && (
        <div className="space-y-4">
          <OverlayPreview {...preview} onAir={onAir} busy={busy} label={`${SCENES[cfg.scene]?.label} · ${preview.view?.title || ""}`} />
          {isOnePlayer(cfg) && (
            <div className="flex gap-2">
              {[["player", "Full card"], ["lower", "Lower-third bar"]].map(([scene, label]) => (
                <button key={scene} type="button" onClick={() => setCfg({ ...cfg, scene, lower_kind: "player" })}
                  className={cn("flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                    cfg.scene === scene ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-secondary")}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <SceneFields cfg={cfg} onChange={setCfg} players={players} teams={teams} />
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" onClick={savePreset} disabled={!!preview.error}>
                <Bookmark /> Save preset
              </Button>
              <DownloadPng cfg={cfg} disabled={!!preview.error || preview.loading} />
            </div>
            <Button onClick={onAir} disabled={busy || !!preview.error || preview.loading} className="h-11 bg-red-600 px-6 text-base font-semibold text-white hover:bg-red-600/90">
              <Radio /> ON AIR
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
