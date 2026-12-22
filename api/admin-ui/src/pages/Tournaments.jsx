import { useEffect, useRef, useState } from "react";
import { Plus, Pencil, Trash2, Upload, ImageOff, BarChart3, Palette } from "lucide-react";
import { Link } from "react-router-dom";
import { api, readFileAsDataUrl } from "@/lib/api";
import { useCanEdit } from "@/lib/useMe";
import { localUrl, cn } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Select } from "@/components/ui/select";

// accent "" = follow the theme's primary colour
const EMPTY = { id: null, name: "", accent: "", record: true, category: "", logo: null, theme_id: "" };
const CATEGORY = { men: "Men", women: "Women", mixed: "Mixed" };
// same colours as the division buttons on the Live page
const CAT_STYLE = {
  men: { on: "border-sky-500 bg-sky-500 text-white", text: "text-sky-400", border: "border-sky-500/50" },
  women: { on: "border-pink-500 bg-pink-500 text-white", text: "text-pink-400", border: "border-pink-500/50" },
  mixed: { on: "border-primary bg-primary text-primary-foreground", text: "text-primary", border: "border-primary/50" },
};
const GROUPS = [["men", "Men"], ["women", "Women"], ["mixed", "Mixed"], ["", "No division"]];
const isHex = (v) => /^#[0-9a-fA-F]{6}$/.test(v || "");

const BO_LABEL = { 0: "—", 1: "BO1", 3: "BO3", 5: "BO5", 7: "BO7" };
const EMPTY_ROUND = { id: null, name: "", title: "", bo: 0 };

export default function Tournaments() {
  const canEdit = useCanEdit();
  const toast = useToast();
  const [tournaments, setTournaments] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  // logo picked in the dialog: { dataUrl } to upload on save, or { remove: true }
  const [logoEdit, setLogoEdit] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const fileInput = useRef(null);
  const [themes, setThemes] = useState([]); // for the theme picker

  async function load() {
    try {
      const [{ tournaments, activeId }, th] = await Promise.all([api("/api/tournaments"), api("/api/themes").catch(() => ({ themes: [] }))]);
      setTournaments(tournaments);
      setActiveId(activeId);
      setThemes(th.themes);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);

  function openForm(t) {
    setForm(t ? { id: t.id, name: t.name || "", accent: isHex(t.accent) ? t.accent : "", record: !!t.record, category: t.category || "", logo: t.logo || null, theme_id: String(t.theme_id || "") } : { ...EMPTY, theme_id: String(themes[0]?.id || "") });
    setLogoEdit(null);
    setOpen(true);
  }

  async function save() {
    if (!form.name.trim()) return toast.error("Name is required");
    if (!form.category) return toast.error("Pick a division: Men / Women / Mixed");
    if (form.accent && !isHex(form.accent)) return toast.error("Accent colour: use #rrggbb, or pick \"Theme's colour\"");
    try {
      const t = await api("/api/tournaments", { method: "POST", body: { id: form.id || undefined, name: form.name.trim(), accent: form.accent, record: form.record, category: form.category, theme_id: Number(form.theme_id) || undefined } });
      if (logoEdit?.dataUrl) await api(`/api/tournaments/${t.id}/logo`, { method: "POST", body: { image: logoEdit.dataUrl } });
      else if (logoEdit?.remove && form.logo) await api(`/api/tournaments/${t.id}/logo`, { method: "DELETE" });
      toast.ok(`${form.id ? "Saved" : "Added"} ${t.name}${logoEdit ? " — reload open overlays to see the new logo" : ""}`);
      window.dispatchEvent(new Event("active-tour"));
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  // a tournament with stats is deleted only after typing its division and game count, e.g. "Women 10"
  const [confirmText, setConfirmText] = useState("");
  const confirmPhrase = toDelete?.games > 0 ? `${CATEGORY[toDelete.category] || "Delete"} ${toDelete.games}` : "";
  const canDelete = !confirmPhrase || confirmText.trim().replace(/\s+/g, " ").toLowerCase() === confirmPhrase.toLowerCase();
  useEffect(() => { setConfirmText(""); }, [toDelete]);

  async function remove() {
    const t = toDelete;
    if (!canDelete) return;
    try {
      await api(`/api/tournaments/${t.id}${t.games > 0 ? "?force=1" : ""}`, { method: "DELETE" });
      toast.ok(`Deleted ${t.name}`);
      setToDelete(null);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function onFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast.error("File too large (max 10 MB)");
    setLogoEdit({ dataUrl: await readFileAsDataUrl(file) });
  }
  // the colour a division gets when it follows its theme
  const themeAccent = (() => { const c = themes.find((x) => String(x.id) === String(form.theme_id))?.primary_color; return isHex(c) ? c : "#f2b155"; })();
  const themeLogo = themes.find((x) => String(x.id) === String(form.theme_id))?.logo || null;
  const dialogLogo = logoEdit?.dataUrl || (logoEdit?.remove ? null : form.logo ? localUrl(form.logo) : null);

  const groups = GROUPS.map(([cat, label]) => [cat, label, tournaments.filter((t) => (CATEGORY[t.category] ? t.category : "") === cat)])
    .filter(([, , list]) => list.length > 0);

  return (
    <div>
      <PageHeader
        title="Tournaments"
        actions={canEdit && <Button onClick={() => openForm(null)}><Plus /> Add tournament</Button>}
      />

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : tournaments.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No tournaments yet</CardContent></Card>
      ) : (
        <div className="space-y-6">
          {groups.map(([cat, label, list]) => (
            <section key={cat || "none"} className="space-y-2">
              <h2 className={cn("text-sm font-semibold", cat ? CAT_STYLE[cat].text : "text-amber-400")}>
                {label} <span className="font-normal text-muted-foreground">({list.length})</span>
                {!cat && <span className="ml-2 text-xs font-normal">— edit to set Men / Women / Mixed</span>}
              </h2>
              {list.map((t) => {
                const active = t.id === activeId;
                return (
                  <Card key={t.id} className={cn(active && (cat ? CAT_STYLE[cat].border : "border-primary/60"))}>
                    <CardContent className="flex items-center gap-4 py-4">
                      <button type="button" disabled={!canEdit} onClick={() => openForm(t)} title={canEdit ? "Edit / change logo" : undefined}
                        className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary enabled:hover:opacity-80">
                        {t.logo ? <img src={localUrl(t.logo)} alt="" className="size-full object-contain" />
                          : t.theme_logo ? <img src={localUrl(t.theme_logo)} alt="" title="The theme's logo" className="size-full object-contain opacity-70" />
                          : <ImageOff className="size-5 text-muted-foreground" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 font-medium">
                          <span className="inline-block size-3 shrink-0 rounded-full" title={isHex(t.accent) ? "Own accent colour" : "Accent: the theme's colour"} style={{ background: t.color || "#f2b155" }} />
                          {t.name || "(no name)"}
                          {active && <Badge variant="success">Active</Badge>}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {t.record ? (
                            <span className="flex items-center gap-1 text-emerald-400"><BarChart3 className="size-3" /> Stats on · {t.games || 0} games</span>
                          ) : (
                            <span>Stats off{t.games > 0 ? ` · ${t.games} games` : ""}</span>
                          )}
                          {themes.length > 0 && (
                            <span className="flex items-center gap-1"><Palette className="size-3" /> {themes.find((x) => x.id === t.theme_id)?.name || "No theme"}</span>
                          )}
                        </div>
                      </div>
                      {canEdit && (
                        <div className="flex gap-2">
                          <Button variant="outline" size="icon" title="Edit" onClick={() => openForm(t)}><Pencil /></Button>
                          <Button variant="outline" size="icon" disabled={active} title={active ? "Active — switch tournament on Live before deleting" : "Delete"} onClick={() => setToDelete(t)}><Trash2 /></Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </section>
          ))}
        </div>
      )}

      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onFile} />

      <Dialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title={`Delete ${toDelete?.name || ""}?`}
        description={toDelete?.games > 0
          ? `สถิติ ${toDelete.games} เกมของทัวร์นี้ (นักแข่ง + แบน) จะถูกลบด้วย`
          : "No stats recorded yet"}
        footer={
          <>
            <Button variant="outline" onClick={() => setToDelete(null)}>Cancel</Button>
            <Button variant="destructive" onClick={remove} disabled={!canDelete}>{toDelete?.games > 0 ? `Delete with ${toDelete.games} games` : "Delete"}</Button>
          </>
        }
      >
        {toDelete && (
          <div className="space-y-3 text-sm">
            {confirmPhrase && (
              <div className="space-y-1.5">
                <Label htmlFor="tour-delete-confirm">
                  Type <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono font-semibold text-destructive">{confirmPhrase}</span> to confirm
                </Label>
                <Input id="tour-delete-confirm" value={confirmText} autoFocus autoComplete="off" placeholder={confirmPhrase}
                  onChange={(e) => setConfirmText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && canDelete) remove(); }} />
              </div>
            )}
            <p className="text-xs text-muted-foreground">The database is backed up before every delete.</p>
          </div>
        )}
      </Dialog>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "Edit tournament" : "Add tournament"}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save}>{form.id ? "Save" : "Add"}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input value={form.name} maxLength={60} placeholder="e.g. MPL LS SEASON 14" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Division</Label>
            <div className="flex gap-2">
              {Object.entries(CATEGORY).map(([cat, label]) => (
                <button key={cat} type="button" onClick={() => setForm({ ...form, category: cat })}
                  className={cn("flex-1 rounded-md border px-3 py-2 text-sm font-semibold transition-colors",
                    form.category === cat ? CAT_STYLE[cat].on : "border-border bg-card text-muted-foreground hover:text-foreground")}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Theme</Label>
            <Select value={form.theme_id} onChange={(e) => setForm({ ...form, theme_id: e.target.value })}>
              {themes.map((th) => <option key={th.id} value={String(th.id)}>{th.name || "(no name)"}</option>)}
            </Select>
            <p className="text-xs text-muted-foreground">Colours, fonts, logo and background of the overlays · <Link to="/themes" className="underline hover:text-foreground">edit themes</Link></p>
          </div>
          <div className="space-y-1.5">
            <Label>Logo <span className="font-normal text-muted-foreground">— optional, else the theme's logo</span></Label>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => { fileInput.current.value = ""; fileInput.current.click(); }} title="Choose file"
                className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-input bg-secondary hover:opacity-80">
                {dialogLogo ? <img src={dialogLogo} alt="" className="size-full object-contain" />
                  : themeLogo ? <img src={localUrl(themeLogo)} alt="" className="size-full object-contain opacity-60" />
                  : <ImageOff className="size-5 text-muted-foreground" />}
              </button>
              <Button type="button" variant="outline" size="sm" onClick={() => { fileInput.current.value = ""; fileInput.current.click(); }}>
                <Upload className="size-4" /> {dialogLogo ? "Change" : "Upload"}
              </Button>
              {dialogLogo && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setLogoEdit(form.logo ? { remove: true } : null)}>Remove</Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {dialogLogo ? "This division's own logo." : themeLogo ? "Using the theme's logo. Upload only if this division needs another one." : "No logo yet: add one to the theme, or upload one here."}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>Accent colour <span className="font-normal text-muted-foreground">— draft frame, stats titles</span></Label>
            <div className="flex gap-2">
              {[["", "Theme's colour"], ["own", "Own colour"]].map(([k, label]) => {
                const on = k === "" ? !form.accent : !!form.accent;
                return (
                  <button key={k} type="button" onClick={() => setForm({ ...form, accent: k === "" ? "" : (form.accent || themeAccent) })}
                    className={cn("flex flex-1 items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-medium transition-colors",
                      on ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground")}>
                    {k === "" && <span className="size-3 rounded-full ring-1 ring-white/20" style={{ background: themeAccent }} />}
                    {label}
                  </button>
                );
              })}
            </div>
            {form.accent ? (
              <div className="flex items-center gap-3">
                <input type="color" value={isHex(form.accent) ? form.accent : themeAccent} onChange={(e) => setForm({ ...form, accent: e.target.value })} className="h-10 w-14 cursor-pointer rounded-md border border-input bg-background p-1" />
                <Input value={form.accent} maxLength={7} className="w-32 font-mono" onChange={(e) => setForm({ ...form, accent: e.target.value.trim() || "#" })} />
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Follows the theme's primary colour: change the theme, and this division changes with it.</p>
            )}
          </div>
          <div className="flex items-start justify-between gap-4 rounded-md border border-border p-3">
            <div>
              <div className="text-sm font-medium text-foreground">Record stats</div>
              <div className="mt-0.5 text-xs text-muted-foreground">Save KDA, damage, MVP of every finished game to Stats</div>
            </div>
            <Switch checked={form.record} onCheckedChange={(v) => setForm({ ...form, record: v })} />
          </div>
        </div>
      </Dialog>

      {/* ========== ROUNDS SECTION ========== */}
      <RoundsSection canEdit={canEdit} toast={toast} />
    </div>
  );
}

function RoundsSection({ canEdit, toast }) {
  const [rounds, setRounds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY_ROUND);
  const [open, setOpen] = useState(false);
  const [toDelete, setToDelete] = useState(null);

  async function load() {
    try {
      const { rounds } = await api("/api/rounds");
      setRounds(rounds);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function save() {
    if (!form.name.trim()) return toast.error("Name is required");
    try {
      await api("/api/rounds", { method: "POST", body: { ...form, bo: Number(form.bo) } });
      toast.ok(form.id ? "Round saved" : "Round added");
      setOpen(false);
      load();
    } catch (err) { toast.error(err.message); }
  }

  async function remove() {
    const r = toDelete;
    setToDelete(null);
    try {
      await api(`/api/rounds/${r.id}`, { method: "DELETE" });
      toast.ok(`Deleted ${r.name}`);
      load();
    } catch (err) { toast.error(err.message); }
  }

  return (
    <>
      <Card className="mt-8">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Rounds</CardTitle>
            {canEdit && <Button size="sm" onClick={() => { setForm(EMPTY_ROUND); setOpen(true); }}><Plus className="size-4" /> Add round</Button>}
          </div>
          <p className="text-sm text-muted-foreground">Shared by every tournament · pick the current one on Live</p>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : rounds.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No rounds yet</p>
          ) : (
            <div className="space-y-2">
              {rounds.map((r) => (
                <div key={r.id} className="flex items-center gap-4 rounded-lg border border-border p-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{r.name}</div>
                    <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                      {r.bo > 0 && <Badge variant="secondary">{BO_LABEL[r.bo]}</Badge>}
                      {r.title && <span>{r.title}</span>}
                    </div>
                  </div>
                  {canEdit && (
                    <div className="flex gap-2">
                      <Button variant="outline" size="icon" title="Edit" onClick={() => { setForm({ id: r.id, name: r.name, title: r.title || "", bo: r.bo || 0 }); setOpen(true); }}><Pencil className="size-4" /></Button>
                      <Button variant="outline" size="icon" title="Delete" onClick={() => setToDelete(r)}><Trash2 className="size-4" /></Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title={`Delete ${toDelete?.name || ""}?`}
        description="Games already recorded keep their round name."
        footer={<><Button variant="outline" onClick={() => setToDelete(null)}>Cancel</Button><Button variant="destructive" onClick={remove}>Delete</Button></>}
      />

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "Edit round" : "Add round"}
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={save}>{form.id ? "Save" : "Add"}</Button></>}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input value={form.name} maxLength={40} placeholder="e.g. Semi Final" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>End-match title <span className="text-muted-foreground">(optional)</span></Label>
            <Input value={form.title} maxLength={40} placeholder="e.g. GRAND FINAL" onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Best of</Label>
            <Select value={form.bo} onChange={(e) => setForm({ ...form, bo: Number(e.target.value) })}>
              <option value={0}>—</option>
              <option value={1}>BO1</option>
              <option value={3}>BO3</option>
              <option value={5}>BO5</option>
              <option value={7}>BO7</option>
            </Select>
          </div>
        </div>
      </Dialog>
    </>
  );
}
