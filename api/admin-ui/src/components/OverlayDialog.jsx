import { useEffect, useState } from "react";
import { Radio, Bookmark } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { OverlayPreview } from "@/components/OverlayPreview";
import { api } from "@/lib/api";
import { METRICS, HIDE_AFTER, SCENES, showOverlay, usePreview } from "@/lib/overlay";

// The few choices a scene needs. players / teams come from the Stats data of the chosen tournament.
export function SceneFields({ cfg, onChange, players = [], teams = [] }) {
  const set = (patch) => onChange({ ...cfg, ...patch });
  const teamOptions = teams.map((t) => <option key={t.short} value={t.short}>{t.short}{t.name && t.name !== t.short ? ` · ${t.name}` : ""}</option>);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {cfg.scene === "top5" && (
        <Field label="Ranking">
          <Select value={cfg.metric} onChange={(e) => set({ metric: e.target.value })}>
            {Object.entries(METRICS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
      )}
      {cfg.scene === "player" && (
        <Field label="Player">
          <Select value={cfg.game_id || ""} onChange={(e) => set({ game_id: e.target.value })} searchable>
            <option value="">— Pick a player —</option>
            {[...players].sort((a, b) => (a.name || "").localeCompare(b.name || "")).map((p) => (
              <option key={p.game_id} value={String(p.game_id)}>{p.name || p.game_id}{p.team_short ? ` · ${p.team_short}` : ""}</option>
            ))}
          </Select>
        </Field>
      )}
      {cfg.scene === "h2h" && (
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
      )}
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

// Opened from the 📺 buttons on the Stats page: the scene is already set up; check the preview and press ON AIR.
export function OverlayDialog({ cfg: initial, onClose, players, teams }) {
  const toast = useToast();
  const [cfg, setCfg] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (initial) setCfg(initial); }, [initial]);
  const preview = usePreview(cfg);

  async function onAir() {
    setBusy(true);
    try {
      await showOverlay(cfg);
      toast.ok("On air");
      onClose();
    } catch (err) {
      toast.error(err.message);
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
          <OverlayPreview {...preview} />
          <SceneFields cfg={cfg} onChange={setCfg} players={players} teams={teams} />
          <div className="flex items-center justify-between gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={savePreset} disabled={!!preview.error}>
              <Bookmark /> Save preset
            </Button>
            <Button onClick={onAir} disabled={busy || !!preview.error || preview.loading} className="h-11 bg-red-600 px-6 text-base font-semibold text-white hover:bg-red-600/90">
              <Radio /> ON AIR
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
