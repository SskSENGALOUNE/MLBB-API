import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Copy, ImageOff, Plus, Radio, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { api, readFileAsDataUrl } from "@/lib/api";
import { useCanEdit } from "@/lib/useMe";
import { cn, localUrl } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { OverlayPreview } from "@/components/OverlayPreview";

// An event's look on every overlay: colours, fonts, logo, background. Tournaments pick a theme
// (Tournaments page); empty fields keep the overlays' built-in look.
const CATEGORY = { men: "Men", women: "Women", mixed: "Mixed" };
const SAMPLE = "MVP 12/3/8  ·  ທີມລາວ  ·  ทีมไทย";
const isHex = (v) => /^#[0-9a-fA-F]{6}$/.test(v || "");
const fields = (t) => ({ id: t.id, name: t.name || "", primary_color: t.primary_color || "", secondary_color: t.secondary_color || "", font_head: t.font_head || "", font_body: t.font_body || "",
  fade_stats: t.fade_stats ?? 60, fade_mvp: t.fade_mvp ?? 30 });
const dimOf = (hex) => (isHex(hex) ? `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, 0.35)` : "");

export default function Themes() {
  const canEdit = useCanEdit();
  const toast = useToast();
  const [themes, setThemes] = useState([]);
  const [fonts, setFonts] = useState([]);
  const [defaults, setDefaults] = useState({ head: "Anton", body: "Oswald", primary: "#e4141b", secondary: "#f5b335" });
  const [tournaments, setTournaments] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [selId, setSelId] = useState(null);
  const [form, setForm] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [busy, setBusy] = useState(false);

  async function load(pick) {
    try {
      const [th, tr] = await Promise.all([api("/api/themes"), api("/api/tournaments")]);
      setThemes(th.themes);
      setFonts(th.fonts);
      setDefaults(th.defaults);
      setTournaments(tr.tournaments);
      setActiveId(tr.activeId);
      const active = tr.tournaments.find((t) => t.id === tr.activeId);
      const id = pick ?? selId ?? active?.theme_id ?? th.themes[0]?.id;
      const t = th.themes.find((x) => x.id === id) || th.themes[0];
      setSelId(t?.id ?? null);
      if (pick !== undefined || !form || form.id !== t?.id) setForm(t ? fields(t) : null);
    } catch (err) {
      toast.error(err.message);
    }
  }
  useEffect(() => { load(); }, []);

  // every font of the list, so the samples below the pickers show in it
  useEffect(() => {
    if (!fonts.length) return;
    const link = Object.assign(document.createElement("link"), {
      rel: "stylesheet",
      href: `https://fonts.googleapis.com/css2?${fonts.map((f) => `family=${f.replace(/ /g, "+")}`).join("&")}&display=swap`,
    });
    document.head.appendChild(link);
    return () => link.remove();
  }, [fonts]);

  const theme = themes.find((t) => t.id === selId);
  const dirty = !!theme && !!form && JSON.stringify(fields(theme)) !== JSON.stringify(form);
  const onAir = theme?.tournaments.some((t) => t.id === activeId);

  function select(id) {
    if (dirty && !window.confirm("Discard the changes to this theme?")) return;
    const t = themes.find((x) => x.id === id);
    setSelId(id);
    setForm(t ? fields(t) : null);
  }

  async function save() {
    if (!form.name.trim()) return toast.error("Name is required");
    setBusy(true);
    try {
      await api("/api/themes", { method: "POST", body: form });
      toast.ok(onAir ? "Saved — on air within 5 seconds" : "Saved");
      await load(form.id);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }
  async function create() {
    try {
      const t = await api("/api/themes", { method: "POST", body: { name: "New theme" } });
      toast.ok("Theme added — pick its colours, fonts and pictures");
      await load(t.id);
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function copy() {
    try {
      const t = await api(`/api/themes/${theme.id}/copy`, { method: "POST" });
      toast.ok(`Copied as “${t.name}”`);
      await load(t.id);
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function remove() {
    try {
      await api(`/api/themes/${toDelete.id}`, { method: "DELETE" });
      toast.ok(`Deleted ${toDelete.name}`);
      setToDelete(null);
      await load(null);
    } catch (err) {
      toast.error(err.message);
    }
  }
  // logo / background: uploaded right away (the theme exists already)
  async function upload(kind, file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) return toast.error("File too large (max 20 MB)");
    try {
      await api(`/api/themes/${theme.id}/${kind}`, { method: "POST", body: { image: await readFileAsDataUrl(file) } });
      toast.ok(kind === "logo" ? "Logo saved" : "Background saved");
      const keep = form;
      await load(theme.id);
      setForm(keep); // keep the unsaved fields
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function removeImage(kind) {
    try {
      await api(`/api/themes/${theme.id}/${kind}`, { method: "DELETE" });
      const keep = form;
      await load(theme.id);
      setForm(keep);
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Themes"
        description="How an event looks on the overlays. Each tournament picks its theme on the Tournaments page."
        actions={canEdit && <Button onClick={create}><Plus /> New theme</Button>}
      />

      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* list */}
        <div className="space-y-2">
          {themes.map((t) => (
            <button key={t.id} type="button" onClick={() => select(t.id)}
              className={cn("flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors",
                t.id === selId ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-secondary/60")}>
              <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary">
                {t.logo ? <img src={localUrl(t.logo)} alt="" className="size-full object-contain" /> : <ImageOff className="size-4 text-muted-foreground" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 truncate text-sm font-semibold">
                  {t.name || "(no name)"}
                  {t.tournaments.some((x) => x.id === activeId) && <Radio className="size-3.5 shrink-0 text-red-500" title="Active tournament uses it" />}
                </div>
                <div className="mt-1 flex items-center gap-1">
                  {[t.primary_color || defaults.primary, t.secondary_color || defaults.secondary].map((c, i) => (
                    <span key={i} className="size-3 rounded-full ring-1 ring-white/20" style={{ background: c }} />
                  ))}
                  <span className="ml-1 truncate text-[11px] text-muted-foreground">
                    {t.tournaments.length ? t.tournaments.map((x) => CATEGORY[x.category] || x.name).join(" · ") : "Not used"}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* editor + preview */}
        {theme && form && (
          <Card>
            <CardContent className="grid gap-6 pt-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
              <div className="space-y-4">
                {onAir && (
                  <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                    The active tournament uses this theme: saving changes the overlays on screen within 5 seconds.
                    To prepare the next look, <button type="button" className="underline" onClick={copy} disabled={!canEdit}>copy it</button> and switch the tournament when ready.
                  </p>
                )}
                <div className="space-y-1.5">
                  <Label>Name</Label>
                  <Input value={form.name} maxLength={60} disabled={!canEdit} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <ImageField label="Logo" hint="PNG with a transparent background" url={theme.logo} contain disabled={!canEdit}
                    onPick={(f) => upload("logo", f)} onRemove={() => removeImage("logo")} />
                  <ImageField label="Background" hint="1920×1080 photo · full-screen graphics and the MVP card" url={theme.background} disabled={!canEdit}
                    onPick={(f) => upload("background", f)} onRemove={() => removeImage("background")} />
                </div>

                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
                  <ColorField label="Primary colour" hint="left team · MVP · the accent of divisions that follow the theme" value={form.primary_color} fallback={defaults.primary} disabled={!canEdit}
                    onChange={(v) => setForm({ ...form, primary_color: v })} />
                  <ColorField label="Secondary colour" hint="right team · gold accents" value={form.secondary_color} fallback={defaults.secondary} disabled={!canEdit}
                    onChange={(v) => setForm({ ...form, secondary_color: v })} />
                </div>

                {theme.background && (
                  <div className="space-y-2">
                    <Label>Background fade <span className="font-normal text-muted-foreground">— tone the photo down so the text stays readable</span></Label>
                    <FadeField label="Stats scenes" hint="dark veil" value={form.fade_stats} disabled={!canEdit} onChange={(v) => setForm({ ...form, fade_stats: v })} />
                    <FadeField label="MVP card" hint="light veil" value={form.fade_mvp} disabled={!canEdit} onChange={(v) => setForm({ ...form, fade_mvp: v })} />
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <FontField label="Heading font" hint="titles and big numbers" value={form.font_head} fallback={defaults.head} fonts={fonts} disabled={!canEdit}
                    onChange={(v) => setForm({ ...form, font_head: v })} big />
                  <FontField label="Text font" hint="names and everything else" value={form.font_body} fallback={defaults.body} fonts={fonts} disabled={!canEdit}
                    onChange={(v) => setForm({ ...form, font_body: v })} />
                </div>

                <div className="text-xs text-muted-foreground">
                  Used by: {theme.tournaments.length ? theme.tournaments.map((t) => t.name + (CATEGORY[t.category] ? ` (${CATEGORY[t.category]}${isHex(t.accent) ? ", own accent colour" : ""})` : "")).join(", ") : "no tournament yet"}
                  {" · "}<Link to="/tournaments" className="underline hover:text-foreground">pick a theme for a tournament</Link>
                </div>

                {canEdit && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
                    <Button onClick={save} disabled={busy || !dirty}><Save /> Save</Button>
                    {dirty && <Button variant="ghost" onClick={() => setForm(fields(theme))}><RotateCcw /> Undo changes</Button>}
                    <span className="flex-1" />
                    <Button variant="outline" size="sm" onClick={copy}><Copy /> Copy</Button>
                    <Button variant="outline" size="sm" onClick={() => setToDelete(theme)} disabled={theme.tournaments.length > 0 || themes.length <= 1}
                      title={theme.tournaments.length ? "Tournaments use it" : "Delete"}><Trash2 /></Button>
                  </div>
                )}
              </div>

              <ThemePreview form={form} theme={theme} tournaments={tournaments} activeId={activeId} />
            </CardContent>
          </Card>
        )}
      </div>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)} title={`Delete ${toDelete?.name || ""}?`}
        description="Its logo and background are deleted too."
        footer={<><Button variant="outline" onClick={() => setToDelete(null)}>Cancel</Button><Button variant="destructive" onClick={remove}>Delete</Button></>} />
    </div>
  );
}

function ImageField({ label, hint, url, contain, disabled, onPick, onRemove }) {
  const input = useRef(null);
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <button type="button" disabled={disabled} onClick={() => { input.current.value = ""; input.current.click(); }}
        className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-md border border-dashed border-input bg-secondary/40 enabled:hover:border-primary/60">
        {url ? <img src={localUrl(url)} alt="" className={cn("size-full", contain ? "object-contain p-2" : "object-cover")} />
          : <span className="flex flex-col items-center gap-1 text-xs text-muted-foreground"><Upload className="size-4" /> Upload</span>}
      </button>
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>{hint}</span>
        {url && !disabled && <button type="button" className="text-destructive hover:underline" onClick={onRemove}>Remove</button>}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => onPick(e.target.files[0])} />
    </div>
  );
}

// Empty = the overlays' own colour (shown, and marked "default")
function ColorField({ label, hint, value, fallback, disabled, onChange }) {
  const shown = value || fallback;
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <input type="color" value={shown} disabled={disabled} onChange={(e) => onChange(e.target.value)}
          className="h-9 w-12 shrink-0 cursor-pointer rounded-md border border-input bg-background p-1" />
        <Input value={value} placeholder={`${fallback} (default)`} maxLength={7} disabled={disabled} className="h-9 min-w-0 flex-1 font-mono"
          onChange={(e) => onChange(e.target.value.trim())} />
        {value && !disabled && <Button type="button" variant="ghost" size="icon" className="size-9 shrink-0" onClick={() => onChange("")} title="Back to the default colour"><RotateCcw /></Button>}
      </div>
      <div className="text-[11px] text-muted-foreground">{hint}{value && !isHex(value) ? " · not a colour (#rrggbb): the default is used" : ""}</div>
    </div>
  );
}

function FadeField({ label, hint, value, disabled, onChange }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="w-24 shrink-0">{label} <span className="block text-[11px] text-muted-foreground">{hint}</span></span>
      <input type="range" min={0} max={90} step={5} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))}
        className="min-w-0 flex-1 accent-primary" />
      <span className="w-10 shrink-0 text-right tabular-nums text-muted-foreground">{value}%</span>
    </div>
  );
}

function FontField({ label, hint, value, fallback, fonts, disabled, onChange, big }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">{fallback} (default)</option>
        {fonts.filter((f) => f !== fallback).map((f) => <option key={f} value={f}>{f}</option>)}
      </Select>
      <div className={cn("truncate rounded-md bg-secondary/40 px-2 py-1", big ? "text-xl" : "text-sm")}
        style={{ fontFamily: `"${value || fallback}", "Noto Sans Lao", "Noto Sans Thai", sans-serif` }}>{SAMPLE}</div>
      <div className="text-[11px] text-muted-foreground">{hint}</div>
    </div>
  );
}

// The real overlays with the form's (unsaved) theme: the stats overlay with this event's data, and
// the end-match + draft overlays in their demo mode
const TABS = { stats: "Stats", mvp: "MVP", endmatch: "End-match", draft: "Draft", hud: "HUD" };
const FRAME_SRC = {
  mvp: "/mvp-overlay?demo=1&themepreview=1",
  endmatch: "/endmatch?demo=1&themepreview=1",
  draft: "/draft-overlay-v2?demo=1&themepreview=1",
  hud: "/ingame-hud?demo=1&themepreview=1",
};
function ThemePreview({ form, theme, tournaments, activeId }) {
  const [tab, setTab] = useState("stats");
  const [payload, setPayload] = useState(null);
  const [view, setView] = useState(null);
  const [error, setError] = useState("");

  // a tournament that uses this theme (with games, for the stats), else the active one
  const tour = useMemo(() => {
    const mine = tournaments.filter((t) => t.theme_id === theme.id);
    return mine.find((t) => t.id === activeId && t.games) || mine.find((t) => t.games) || mine[0]
      || tournaments.find((t) => t.id === activeId) || tournaments[0];
  }, [tournaments, theme.id, activeId]);

  // theme variables for the form as it is (debounced)
  const key = JSON.stringify(form) + theme.updated_at + (theme.logo || "") + (theme.background || "");
  useEffect(() => {
    const t = setTimeout(() => {
      api(`/api/themes/preview?${new URLSearchParams({ ...form, id: theme.id })}`).then(setPayload).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [key]);

  useEffect(() => {
    if (!tour) return;
    setError("");
    api(`/api/overlay/preview?cfg=${encodeURIComponent(JSON.stringify({ scene: "top5", metric: "kills", tournament_id: tour.id, round: "", bg: "full" }))}`)
      .then((d) => setView(d.view)).catch((err) => { setView(null); setError(err.message); });
  }, [tour?.id]);

  // the division's own accent, else (it follows the theme) the form's primary colour
  const accent = isHex(tour?.accent) ? tour.accent : isHex(form.primary_color) ? form.primary_color : "#f2b155";
  const message = payload && { accent, dim: dimOf(accent), eventName: tour?.name || "", theme: { ...payload, logo: payload.logo } };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        {Object.entries(TABS).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={cn("whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors", tab === k ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>
            {label}
          </button>
        ))}
              </div>
      <div className="truncate text-[11px] text-muted-foreground">{tab === "stats" ? `${tour?.name || ""} · Top 5` : "Demo data"} · not on air</div>
      {tab === "stats"
        ? <OverlayPreview view={view && payload ? { ...view, theme: payload, color: accent } : null} error={error} loading={!view && !error} label="Theme preview" />
        : <ThemedFrame src={FRAME_SRC[tab]} message={message} />}
      <p className="text-[11px] text-muted-foreground">Unsaved changes show here first. The logo and background are saved as soon as you upload them.</p>
    </div>
  );
}

// An overlay page at 1920x1080, scaled to the box, with the theme sent in by postMessage
function ThemedFrame({ src, message }) {
  const box = useRef(null);
  const frame = useRef(null);
  const [scale, setScale] = useState(0.3);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / 1920));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    setReady(false);
    const onMsg = (e) => { if (e.origin === location.origin && e.source === frame.current?.contentWindow && e.data?.type === "theme-preview-ready") setReady(true); };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [src]);
  useEffect(() => {
    if (ready && message) frame.current?.contentWindow?.postMessage({ type: "theme-preview", theme: message }, location.origin);
  }, [ready, message && JSON.stringify(message)]);
  return (
    <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-lg border border-border"
      style={{ background: "radial-gradient(ellipse at 30% 20%, #3b5f3a 0%, #24402a 35%, #142217 70%), #142217" }}>
      <iframe ref={frame} key={src} src={src} title="Overlay preview" style={{ width: 1920, height: 1080, transform: `scale(${scale})`, transformOrigin: "0 0", colorScheme: "normal" }}
        className="pointer-events-none absolute left-0 top-0 border-0" />
    </div>
  );
}
