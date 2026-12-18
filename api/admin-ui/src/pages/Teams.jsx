import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, ChevronRight, ImageOff, Upload, Search, X } from "lucide-react";
import { CopyId } from "@/components/CopyId";
import { api } from "@/lib/api";
import { localUrl, cn } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";

const LANE_ORDER = ["exp", "jungle", "mid", "roam", "gold"];
const LANE_LABELS = { exp: "EXP", jungle: "Jungle", mid: "Mid", roam: "Roam", gold: "Gold" };
const CATS = [
  { key: "men", label: "ชาย", on: "border-sky-500 bg-sky-500 text-white", soft: "border-sky-500/40 bg-sky-500/10 text-sky-400" },
  { key: "women", label: "หญิง", on: "border-pink-500 bg-pink-500 text-white", soft: "border-pink-500/40 bg-pink-500/10 text-pink-400" },
];
const catOf = (k) => CATS.find((c) => c.key === k);

function readFileAsDataURL(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

export default function Teams() {
  const navigate = useNavigate();
  const toast = useToast();
  const [registry, setRegistry] = useState({ teams: [], players: [] });
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [short, setShort] = useState("");
  const [logoPreview, setLogoPreview] = useState(null);
  const [logoData, setLogoData] = useState(null);
  const [saving, setSaving] = useState(false);
  const [category, setCategory] = useState("");
  const [filter, setFilter] = useState("all"); // all | men | women | none
  const [q, setQ] = useState(""); // search: player name / Game ID, or team name / short
  const query = q.trim().toLowerCase();
  const teamById = Object.fromEntries(registry.teams.map((t) => [t.id, t]));
  const foundPlayers = query
    ? registry.players.filter((p) => (p.name || "").toLowerCase().includes(query) || String(p.game_id).includes(query)).slice(0, 50)
    : [];
  const fileRef = useRef();

  async function load() {
    try {
      const data = await api("/api/registry");
      setRegistry(data);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);

  function openModal() { setName(""); setShort(""); setCategory(filter === "men" || filter === "women" ? filter : ""); setLogoPreview(null); setLogoData(null); setOpen(true); }

  async function setTeamCategory(t, cat) {
    const next = t.category === cat ? "" : cat; // click the active one again to clear
    try {
      await api("/api/registry/teams", { method: "POST", body: { id: t.id, name: t.name, short: t.short, category: next } });
      toast.ok(`${t.short}: ${catOf(next)?.label ? `ทีม${catOf(next).label}` : "ไม่ระบุประเภท"}`);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function pickLogo(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const data = await readFileAsDataURL(file);
    setLogoData(data);
    setLogoPreview(data);
  }

  async function addTeam(e) {
    e.preventDefault();
    if (!category) { toast.error("เลือกประเภททีม ชาย หรือ หญิง"); return; }
    setSaving(true);
    try {
      const t = await api("/api/registry/teams", { method: "POST", body: { name, short, category } });
      if (logoData) {
        await api(`/api/registry/teams/${t.id}/logo`, { method: "POST", body: { image: logoData } });
      }
      toast.ok(`เพิ่มทีม ${t.name} แล้ว`);
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <PageHeader title="ทีม" description="กดที่ทีมเพื่อจัดการนักแข่ง ตัวจริง และโลโก้ของทีมนั้น" />
        <Button onClick={openModal}><Plus className="size-4" /> เพิ่มทีม</Button>
      </div>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="เพิ่มทีมใหม่"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>ยกเลิก</Button>
            <Button type="submit" form="add-team-form" disabled={saving}>{saving ? "กำลังบันทึก…" : "เพิ่มทีม"}</Button>
          </>
        }
      >
        <form id="add-team-form" onSubmit={addTeam} className="space-y-4">
          {/* Logo picker */}
          <div className="flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex size-24 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-border bg-secondary transition-colors hover:border-primary"
            >
              {logoPreview
                ? <img src={logoPreview} alt="" className="size-full object-contain" />
                : <Upload className="size-6 text-muted-foreground" />}
            </button>
            <span className="text-xs text-muted-foreground">คลิกเพื่ออัปโหลดโลโก้ (ไม่บังคับ)</span>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pickLogo} />
          </div>

          <div className="space-y-1.5">
            <Label>ชื่อทีม</Label>
            <Input value={name} maxLength={40} placeholder="เช่น LEON ESPORTS" required autoFocus onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>ชื่อย่อ</Label>
            <Input value={short} maxLength={12} placeholder="เช่น LEON" required onChange={(e) => setShort(e.target.value.toUpperCase())} />
          </div>
          <div className="space-y-1.5">
            <Label>ประเภททีม</Label>
            <div className="grid grid-cols-2 gap-2">
              {CATS.map((c) => (
                <button key={c.key} type="button" onClick={() => setCategory(c.key)}
                  className={cn("h-10 rounded-md border text-sm font-semibold transition-colors", category === c.key ? c.on : "border-border text-muted-foreground hover:text-foreground")}>
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        </form>
      </Dialog>

      {/* search players (name or Game ID) across every team */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input id="team-search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off"
          placeholder="ค้นหานักแข่ง (ชื่อ หรือ Game ID) หรือชื่อทีม…"
          onKeyDown={(e) => { if (e.key === "Escape") setQ(""); }}
          className="flex h-11 w-full rounded-lg border border-input bg-background pl-9 pr-9 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        {q && (
          <button type="button" onClick={() => setQ("")} title="ล้าง" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </button>
        )}
      </div>

      {query && (
        <div>
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">นักแข่งที่พบ ({foundPlayers.length}{foundPlayers.length === 50 ? "+" : ""})</h2>
          {foundPlayers.length === 0 ? (
            <Card><CardContent className="py-6 text-center text-sm text-muted-foreground">ไม่พบนักแข่งที่ชื่อหรือ Game ID ตรงกับ "{q.trim()}"</CardContent></Card>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {foundPlayers.map((p) => {
                const t = teamById[p.team_id];
                return (
                  <div key={p.game_id} role="button" tabIndex={0}
                    onClick={() => t && navigate(`/teams/${t.id}`)}
                    onKeyDown={(e) => { if (e.key === "Enter" && t) navigate(`/teams/${t.id}`); }}
                    className={cn("flex items-center gap-3 rounded-xl border border-border bg-card p-2.5 text-left transition-colors", t && "cursor-pointer hover:border-primary/60")}>
                    <img src={localUrl(p.photo || "/images/players/_default.png")} alt="" className="h-14 w-10 shrink-0 rounded-md object-cover object-top" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{p.name || "(ไม่มีชื่อ)"}</div>
                      <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                        <CopyId id={p.game_id} />
                        {p.lane && <span>· {LANE_LABELS[p.lane] || p.lane}</span>}
                      </div>
                    </div>
                    {t ? (
                      <div className="flex shrink-0 items-center gap-1.5 text-xs">
                        {t.logo ? <img src={localUrl(t.logo)} alt="" className="size-6 rounded object-contain" /> : null}
                        <span className="font-semibold">{t.short}</span>
                        {catOf(t.category) && <span className={cn("rounded border px-1 text-[10px]", catOf(t.category).soft)}>{catOf(t.category).label}</span>}
                      </div>
                    ) : <span className="shrink-0 text-xs text-amber-400">ไม่มีทีม</span>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* summary: men / women / unset — click to filter */}
      {!loading && registry.teams.length > 0 && (() => {
        const count = (k) => registry.teams.filter((t) => (k === "none" ? !t.category : t.category === k)).length;
        const playersOf = (k) => registry.players.filter((p) => registry.teams.find((t) => t.id === p.team_id && (k === "all" || t.category === k))).length;
        const cards = [
          { key: "all", label: "ทีมทั้งหมด", n: registry.teams.length, players: playersOf("all"), cls: "border-border" , on: "border-primary ring-1 ring-primary" },
          { key: "men", label: "ทีมชาย", n: count("men"), players: playersOf("men"), cls: "border-sky-500/30", on: "border-sky-500 ring-1 ring-sky-500 bg-sky-500/10", text: "text-sky-400" },
          { key: "women", label: "ทีมหญิง", n: count("women"), players: playersOf("women"), cls: "border-pink-500/30", on: "border-pink-500 ring-1 ring-pink-500 bg-pink-500/10", text: "text-pink-400" },
        ];
        const unset = count("none");
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-3">
              {cards.map((c) => (
                <button key={c.key} type="button" onClick={() => setFilter(c.key)}
                  className={cn("rounded-xl border bg-card p-4 text-left transition-colors hover:bg-secondary/40", filter === c.key ? c.on : c.cls)}>
                  <div className="text-xs text-muted-foreground">{c.label}</div>
                  <div className={cn("text-3xl font-bold tabular-nums", c.text)}>{c.n}</div>
                  <div className="text-[11px] text-muted-foreground">นักแข่ง {c.players} คน</div>
                </button>
              ))}
            </div>
            {unset > 0 && (
              <button type="button" onClick={() => setFilter("none")}
                className={cn("w-full rounded-lg border px-3 py-2 text-left text-sm", filter === "none" ? "border-amber-500 bg-amber-500/10 text-amber-300" : "border-amber-500/40 text-amber-400")}>
                ⚠ ยังไม่ได้ระบุประเภท {unset} ทีม — กด ชาย / หญิง ที่การ์ดทีมด้านล่าง
              </button>
            )}
          </div>
        );
      })()}

      <div>
        <h2 className="mb-3 text-sm font-semibold text-muted-foreground">
          {filter === "men" ? "ทีมชาย" : filter === "women" ? "ทีมหญิง" : filter === "none" ? "ยังไม่ระบุประเภท" : "ทีมทั้งหมด"}
        </h2>
        {loading ? (
          <p className="text-sm text-muted-foreground">กำลังโหลด…</p>
        ) : registry.teams.length === 0 ? (
          <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">ยังไม่มีทีม — เพิ่มด้านบน</CardContent></Card>
        ) : (
          <div className="space-y-2">
            {registry.teams
              .filter((t) => filter === "all" || (filter === "none" ? !t.category : t.category === filter))
              .filter((t) => !query || t.name.toLowerCase().includes(query) || t.short.toLowerCase().includes(query)
                || registry.players.some((p) => p.team_id === t.id && ((p.name || "").toLowerCase().includes(query) || String(p.game_id).includes(query))))
              .map((t) => {
              const teamPlayers = registry.players.filter((p) => p.team_id === t.id);
              const starters = LANE_ORDER.filter((lane) => teamPlayers.some((p) => p.lane === lane)).length;
              return (
                <button
                  key={t.id}
                  onClick={() => navigate(`/teams/${t.id}`)}
                  className="flex w-full items-center gap-4 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary/60"
                >
                  <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary">
                    {t.logo ? <img src={localUrl(t.logo)} alt="" className="size-full object-contain" /> : <ImageOff className="size-5 text-muted-foreground" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {t.name} <span className="text-muted-foreground">({t.short})</span>
                      {catOf(t.category) && <span className={cn("rounded border px-1.5 py-0.5 text-[11px] font-semibold", catOf(t.category).soft)}>{catOf(t.category).label}</span>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      <span>นักแข่ง {teamPlayers.length} คน</span>
                      <Badge variant={starters === 5 ? "success" : "secondary"}>ตัวจริง {starters}/5</Badge>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1" onClick={(e) => e.stopPropagation()} title="กำหนดประเภททีม">
                    {CATS.map((c) => (
                      <span key={c.key} role="button" tabIndex={0} onClick={() => setTeamCategory(t, c.key)}
                        onKeyDown={(e) => { if (e.key === "Enter") setTeamCategory(t, c.key); }}
                        className={cn("rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors", t.category === c.key ? c.on : "border-border text-muted-foreground hover:text-foreground")}>
                        {c.label}
                      </span>
                    ))}
                  </div>
                  <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
