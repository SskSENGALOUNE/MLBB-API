import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { ArrowLeft, Upload, ImageOff, Pencil, Trash2, Plus, X, UserPlus, Users, Shield, Download, FileUp } from "lucide-react";
import { api, readFileAsDataUrl } from "@/lib/api";
import { localUrl, cn } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { CopyId } from "@/components/CopyId";

const LANE_LABELS = { exp: "EXP", jungle: "Jungle", mid: "Mid", roam: "Roam", gold: "Gold" };
const LANE_COLORS = { exp: "bg-orange-500/15 text-orange-400 border-orange-500/30", jungle: "bg-green-500/15 text-green-400 border-green-500/30", mid: "bg-blue-500/15 text-blue-400 border-blue-500/30", roam: "bg-purple-500/15 text-purple-400 border-purple-500/30", gold: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30" };
const LANE_ORDER = ["exp", "jungle", "mid", "roam", "gold"];
const EMPTY_PLAYER = { game_id: "", name: "", lane: "", editing: false, photoFile: null };

export default function TeamDetail() {
  const teamId = Number(useParams().id);
  const navigate = useNavigate();
  const toast = useToast();

  const [team, setTeam] = useState(null);
  const [players, setPlayers] = useState([]);
  const [notFound, setNotFound] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", short: "" });
  const [pf, setPf] = useState(EMPTY_PLAYER);
  const [addOpen, setAddOpen] = useState(false);
  const [selectingLane, setSelectingLane] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const logoInput = useRef(null);
  const photoInput = useRef(null);
  const uploadFor = useRef(null);
  const importInput = useRef(null);

  async function load() {
    try {
      const reg = await api("/api/registry");
      const t = reg.teams.find((x) => x.id === teamId);
      if (!t) { setNotFound(true); return; }
      setTeam(t);
      setPlayers(reg.players.filter((p) => p.team_id === teamId));
    } catch (err) { toast.error(err.message); }
  }

  useEffect(() => {
    load();
    const i = setInterval(load, 10000);
    return () => clearInterval(i);
  }, [teamId]);

  async function savePlayer(e) {
    e.preventDefault();
    try {
      const newId = pf.game_id.trim();
      const oldId = pf._origId;
      const idChanged = pf.editing && oldId && oldId !== newId;
      // Save under the new ID first: the server refuses an ID already registered (any team),
      // and the old entry is removed only after that succeeded, so nothing is lost on a refusal.
      const p = await api("/api/registry/players", { method: "POST", body: {
        game_id: newId, name: pf.name, team_id: teamId, lane: pf.lane,
        mode: pf.editing && !idChanged ? "update" : "create",
        old_game_id: pf.editing ? oldId : undefined
      } });
      if (idChanged) await api(`/api/registry/players/${oldId}`, { method: "DELETE" });
      if (pf.photoFile) {
        const dataUrl = await readFileAsDataUrl(pf.photoFile);
        await api(`/api/players/${p.game_id}/photo`, { method: "POST", body: { image: dataUrl } });
      }
      toast.ok(`บันทึก ${p.name || "Game ID " + p.game_id} แล้ว`);
      setPf(EMPTY_PLAYER);
      setAddOpen(false);
      load();
    } catch (err) { toast.error(err.message); }
  }

  async function removePlayer(p) {
    setDeleteTarget(p);
  }

  async function doDeletePlayer() {
    const p = deleteTarget;
    setDeleteTarget(null);
    try {
      await api(`/api/registry/players/${p.game_id}`, { method: "DELETE" });
      toast.ok("ลบแล้ว");
      load();
    } catch (err) { toast.error(err.message); }
  }

  function pickPhoto(gameId) {
    uploadFor.current = gameId;
    photoInput.current.value = "";
    photoInput.current.click();
  }

  async function onPhoto(e) {
    const file = e.target.files[0];
    if (!file || !uploadFor.current) return;
    if (file.size > 10 * 1024 * 1024) return toast.error("ไฟล์ใหญ่เกิน 10 MB");
    try {
      await api(`/api/players/${uploadFor.current}/photo`, { method: "POST", body: { image: await readFileAsDataUrl(file) } });
      toast.ok("อัปโหลดรูปแล้ว");
      load();
    } catch (err) { toast.error(err.message); }
  }

  async function onLogo(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast.error("ไฟล์ใหญ่เกิน 10 MB");
    try {
      await api(`/api/registry/teams/${teamId}/logo`, { method: "POST", body: { image: await readFileAsDataUrl(file) } });
      toast.ok("อัปโหลดโลโก้แล้ว");
      load();
    } catch (err) { toast.error(err.message); }
  }

  async function removeLogo() {
    try {
      await api(`/api/registry/teams/${teamId}/logo`, { method: "DELETE" });
      load();
    } catch (err) { toast.error(err.message); }
  }

  function downloadTemplate() {
    const a = document.createElement("a");
    a.href = `/api/registry/teams/${teamId}/template.csv`;
    a.download = `${team?.short || teamId}-players.csv`;
    a.click();
  }

  async function onImportFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = "";
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const start = lines[0]?.toLowerCase().replace(/\s/g, "").includes("game_id") ? 1 : 0;
      function parseCSVLine(line) {
        const cols = []; let cur = "", inQ = false;
        for (let i = 0; i < line.length; i++) {
          const c = line[i];
          if (inQ) { if (c === '"' && line[i+1] === '"') { cur += '"'; i++; } else if (c === '"') inQ = false; else cur += c; }
          else { if (c === '"') inQ = true; else if (c === ',') { cols.push(cur); cur = ""; } else cur += c; }
        }
        cols.push(cur); return cols;
      }
      const players = lines.slice(start).map(line => {
        const cols = parseCSVLine(line);
        return { game_id: (cols[0] || "").trim(), name: (cols[1] || "").trim() };
      }).filter(p => p.game_id);
      if (!players.length) return toast.error("ไม่พบข้อมูลในไฟล์");
      const result = await api(`/api/registry/teams/${teamId}/import`, { method: "POST", body: { players } });
      if (result.errors?.length) toast.error(result.errors.join(" | "));
      if (result.imported > 0) { toast.ok(`Import สำเร็จ ${result.imported} คน`); load(); }
    } catch (err) { toast.error(err.message); }
  }

  async function saveEdit() {
    try {
      await api("/api/registry/teams", { method: "POST", body: { id: teamId, name: editForm.name, short: editForm.short } });
      toast.ok("บันทึกแล้ว");
      setEditOpen(false);
      load();
    } catch (err) { toast.error(err.message); }
  }

  async function assignLane(gameId, lane) {
    try {
      const prev = players.find(p => p.lane === lane);
      if (gameId) {
        const target = players.find(p => p.game_id === gameId);
        if (!target) return;
        if (prev && prev.game_id !== gameId) {
          await api("/api/registry/players", { method: "POST", body: { game_id: prev.game_id, name: prev.name, team_id: teamId, lane: "" } });
        }
        await api("/api/registry/players", { method: "POST", body: { game_id: target.game_id, name: target.name, team_id: teamId, lane } });
      } else if (prev) {
        await api("/api/registry/players", { method: "POST", body: { game_id: prev.game_id, name: prev.name, team_id: teamId, lane: "" } });
      }
      setSelectingLane(null);
      load();
    } catch (err) { toast.error(err.message); }
  }

  async function deleteTeam() {
    if (!confirm(`ลบทีม ${team.name}? นักแข่งของทีมนี้จะยังอยู่ แต่ไม่มีทีม`)) return;
    try {
      await api(`/api/registry/teams/${teamId}`, { method: "DELETE" });
      navigate("/teams");
    } catch (err) { toast.error(err.message); }
  }

  if (notFound)
    return (
      <div className="space-y-4">
        <BackLink />
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">ไม่พบทีมนี้ (อาจถูกลบไปแล้ว)</CardContent></Card>
      </div>
    );
  if (!team) return <p className="text-sm text-muted-foreground">กำลังโหลด…</p>;

  const starters = LANE_ORDER.map(lane => {
    const p = players.find(pl => pl.lane === lane);
    return { lane, player: p || null };
  });
  const subs = players.filter(p => !p.lane);

  return (
    <div className="space-y-6">
      <BackLink />

      {/* ===== TEAM HEADER ===== */}
      <Card className="overflow-hidden">
        <div className="relative bg-gradient-to-r from-card to-secondary/30 p-6">
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => { logoInput.current.value = ""; logoInput.current.click(); }}
              className="group relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-border bg-background shadow-lg transition-all hover:border-primary"
              title={team.logo ? "เปลี่ยนโลโก้" : "อัปโหลดโลโก้"}
            >
              {team.logo
                ? <img src={localUrl(team.logo)} alt="" className="size-full object-contain" />
                : <ImageOff className="size-7 text-muted-foreground" />
              }
              <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                <Upload className="size-5 text-white" />
              </div>
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold tracking-tight">{team.name}</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">{team.short}</p>
              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <Users className="size-3.5" />
                <span>{players.length} นักแข่ง</span>
                <span className="text-border">·</span>
                <span>{players.filter(p => p.lane).length}/5 ตัวจริง</span>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="icon" onClick={() => { setEditForm({ name: team.name, short: team.short }); setEditOpen(true); }} title="แก้ไขชื่อ"><Pencil className="size-4" /></Button>
              {team.logo && <Button variant="outline" size="icon" onClick={removeLogo} title="ลบโลโก้"><ImageOff className="size-4" /></Button>}
              <Button variant="outline" size="icon" onClick={deleteTeam} title="ลบทีม" className="hover:border-destructive hover:text-destructive"><Trash2 className="size-4" /></Button>
            </div>
          </div>
        </div>
        <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onLogo} />
        <input ref={importInput} type="file" accept=".csv,.xlsx,.xls,text/csv" hidden onChange={onImportFile} />
      </Card>

      {/* ===== LINEUP - ตัวจริง ===== */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Shield className="size-5 text-primary" />
            <CardTitle>ตัวจริง</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          {players.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">ยังไม่มีนักแข่ง — เพิ่มด้านล่างก่อน</p>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-5">
                {starters.map(({ lane, player }) => (
                  <button key={lane} type="button" onClick={() => setSelectingLane(selectingLane === lane ? null : lane)} className={cn("flex flex-col items-center gap-2 rounded-xl border p-3 transition-all", selectingLane === lane ? "border-primary ring-2 ring-primary/30 bg-primary/5" : "border-border bg-secondary/30 hover:border-primary/50")}>
                    <div className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${LANE_COLORS[lane]}`}>
                      {LANE_LABELS[lane]}
                    </div>
                    {player ? (
                      <>
                        <div className="w-16 h-32 overflow-hidden rounded-xl border-2 border-border bg-background">
                          <img src={player.photo ? localUrl(player.photo) : "/images/players/_default.png"} alt="" className="size-full object-cover object-top" />
                        </div>
                        <span className="max-w-full truncate text-sm font-medium leading-tight">{player.name || "(ไม่มีชื่อ)"}</span>
                        {player.game_id && <CopyId id={player.game_id} inButton className="text-xs font-semibold text-foreground/80" />}
                      </>
                    ) : (
                      <>
                        <div className="flex size-12 items-center justify-center rounded-full border-2 border-dashed border-border bg-background">
                          <Plus className="size-4 text-muted-foreground" />
                        </div>
                        <span className="text-xs text-muted-foreground">กดเพื่อเลือก</span>
                      </>
                    )}
                  </button>
                ))}
              </div>
              {selectingLane && (
                <div className="mt-3 rounded-xl border border-primary/30 bg-primary/5 p-3 animate-in fade-in slide-in-from-top-1">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-sm font-medium">เลือกผู้เล่นสำหรับ <span className={`inline-flex rounded-full border px-2 py-px text-[10px] font-semibold ${LANE_COLORS[selectingLane]}`}>{LANE_LABELS[selectingLane]}</span></p>
                    <Button variant="ghost" size="icon" className="size-6" onClick={() => setSelectingLane(null)}><X className="size-3.5" /></Button>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-3">
                    {players.map(p => (
                      <button key={p.game_id} type="button" onClick={() => assignLane(p.game_id, selectingLane)} className={cn("flex items-center gap-2.5 rounded-lg border p-2 text-left text-sm transition-colors", p.lane === selectingLane ? "border-primary bg-primary/10 font-medium" : "border-border hover:bg-secondary")}>
                        <img src={p.photo ? localUrl(p.photo) : "/images/players/_default.png"} alt="" className="size-8 shrink-0 rounded-full object-cover" />
                        <span className="min-w-0 truncate">{p.name || "(ไม่มีชื่อ)"}</span>
                        {p.lane && p.lane !== selectingLane && <span className={`ml-auto inline-flex shrink-0 rounded-full border px-1.5 py-px text-[9px] font-semibold ${LANE_COLORS[p.lane]}`}>{LANE_LABELS[p.lane]}</span>}
                        {p.lane === selectingLane && <span className="ml-auto text-[10px] text-primary">✓</span>}
                      </button>
                    ))}
                  </div>
                  {starters.find(s => s.lane === selectingLane)?.player && (
                    <button type="button" onClick={() => assignLane("", selectingLane)} className="mt-2 text-xs text-destructive hover:underline">ถอดผู้เล่นออกจากเลนนี้</button>
                  )}
                </div>
              )}
            </>
          )}
          {subs.length > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              สำรอง: {subs.map(p => p.name || p.game_id).join(", ")}
            </p>
          )}
        </CardContent>
      </Card>

      {/* ===== PLAYERS LIST ===== */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="size-5 text-primary" />
              <CardTitle>นักแข่งทั้งหมด</CardTitle>
              <Badge variant="outline" className="ml-1">{players.length}</Badge>
            </div>
            <div className="flex gap-1.5">
              <Button size="sm" variant="outline" onClick={downloadTemplate} title="ดาวน์โหลด template CSV">
                <Download className="size-4" /><span className="hidden sm:inline ml-1.5">Template</span>
              </Button>
              <Button size="sm" variant="outline" onClick={() => importInput.current.click()} title="Import จาก CSV">
                <FileUp className="size-4" /><span className="hidden sm:inline ml-1.5">Import</span>
              </Button>
              <Button size="sm" onClick={() => { setPf(EMPTY_PLAYER); setAddOpen(!addOpen); }}>
                {addOpen ? <><X className="size-4" /> ปิด</> : <><UserPlus className="size-4" /> เพิ่มนักแข่ง</>}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Add / Edit form */}
          {(addOpen || pf.editing) && (
            <form onSubmit={savePlayer} className="rounded-xl border border-primary/30 bg-primary/5 p-4">
              <p className="mb-3 text-sm font-semibold">{pf.editing ? "แก้ไขนักแข่ง" : "เพิ่มนักแข่งใหม่"}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">Game ID</Label>
                  <Input value={pf.game_id} inputMode="numeric" maxLength={20} placeholder="เช่น 71278562"
                    onChange={(e) => setPf({ ...pf, game_id: e.target.value })}
                    onBlur={async (e) => {
                      const id = e.target.value.trim();
                      if (!id || pf.name) return;
                      try {
                        const r = await api(`/api/lookup/player/${id}`);
                        if (r.name) setPf(prev => ({ ...prev, name: r.name }));
                      } catch {}
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">ชื่อในเกม <span className="text-muted-foreground">(ดึงอัตโนมัติถ้ากำลังเล่นอยู่)</span></Label>
                  <Input value={pf.name} maxLength={40} placeholder="เช่น Kairi" onChange={(e) => setPf({ ...pf, name: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">เลน</Label>
                  <Select value={pf.lane} onChange={(e) => setPf({ ...pf, lane: e.target.value })}>
                    <option value="">— ไม่ระบุ (สำรอง) —</option>
                    {LANE_ORDER.map((l) => <option key={l} value={l}>{LANE_LABELS[l]}</option>)}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">รูปนักแข่ง</Label>
                  <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-3 text-sm transition-colors hover:bg-accent">
                    <Upload className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate text-muted-foreground">{pf.photoFile ? pf.photoFile.name : "เลือกไฟล์รูป…"}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files[0]; if (f && f.size > 10*1024*1024) { toast.error("ไฟล์ใหญ่เกิน 10 MB"); return; } setPf({ ...pf, photoFile: f || null }); }} />
                  </label>
                </div>
              </div>
              <div className="mt-4 flex gap-2">
                <Button type="submit">{pf.editing ? "บันทึก" : <><Plus className="size-4" /> เพิ่มนักแข่ง</>}</Button>
                <Button type="button" variant="outline" onClick={() => { setPf(EMPTY_PLAYER); setAddOpen(false); }}>ยกเลิก</Button>
              </div>
            </form>
          )}

          {/* Player list */}
          {players.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">ยังไม่มีนักแข่ง — กดปุ่ม "เพิ่มนักแข่ง" เพื่อเริ่มต้น</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {players.map((p) => (
                <div key={p.game_id} className="group flex items-center gap-3 rounded-xl border border-border p-3 transition-colors hover:bg-secondary/40">
                  <button type="button" onClick={() => pickPhoto(p.game_id)} className="relative w-12 h-24 shrink-0 overflow-hidden rounded-xl border border-border bg-secondary" title={p.photo ? "เปลี่ยนรูป" : "อัปโหลดรูป"}>
                    <img src={p.photo ? localUrl(p.photo) : "/images/players/_default.png"} alt="" className="size-full object-cover object-top" />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                      <Upload className="size-4 text-white" />
                    </div>
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{p.name || "(ไม่มีชื่อ)"}</span>
                      {p.lane && <span className={`inline-flex rounded-full border px-2 py-px text-[10px] font-semibold ${LANE_COLORS[p.lane]}`}>{LANE_LABELS[p.lane]}</span>}
                      {p.in_room && <Badge variant="success" className="text-[10px]">LIVE</Badge>}
                    </div>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">ID <CopyId id={p.game_id} /></p>
                  </div>
                  <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <Button variant="ghost" size="icon" className="size-8" onClick={() => { setPf({ game_id: p.game_id, _origId: p.game_id, name: p.name || "", lane: p.lane || "", editing: true, photoFile: null }); setAddOpen(true); }} title="แก้ไข"><Pencil className="size-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="size-8 hover:text-destructive" onClick={() => removePlayer(p)} title="ลบ"><Trash2 className="size-3.5" /></Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <input ref={photoInput} type="file" accept="image/png,image/jpeg" hidden onChange={onPhoto} />
        </CardContent>
      </Card>

      {/* Delete player dialog */}
      <Dialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="ลบนักแข่งคนนี้?"
        description={`${deleteTarget?.name || deleteTarget?.game_id} จะถูกลบพร้อมรูป ไม่สามารถย้อนกลับได้`}
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>ยกเลิก</Button>
            <Button variant="destructive" onClick={doDeletePlayer}>ลบ</Button>
          </>
        }
      />

      {/* Edit team dialog */}
      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="แก้ไขชื่อทีม"
        footer={<><Button variant="outline" onClick={() => setEditOpen(false)}>ยกเลิก</Button><Button onClick={saveEdit}>บันทึก</Button></>}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>ชื่อทีม</Label>
            <Input value={editForm.name} maxLength={40} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>ชื่อย่อ</Label>
            <Input value={editForm.short} maxLength={12} onChange={(e) => setEditForm({ ...editForm, short: e.target.value })} />
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function BackLink() {
  return (
    <Link to="/teams" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary">
      <ArrowLeft className="size-4" /> กลับไปรายชื่อทีม
    </Link>
  );
}
