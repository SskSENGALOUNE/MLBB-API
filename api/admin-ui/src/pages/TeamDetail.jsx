import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { ArrowLeft, Upload, ImageOff, Pencil, Trash2, Plus, X } from "lucide-react";
import { api, readFileAsDataUrl } from "@/lib/api";
import { localUrl } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";

const LANE_LABELS = { exp: "EXP", jungle: "Jungle", mid: "Mid", roam: "Roam", gold: "Gold" };
const LANE_ORDER = ["exp", "jungle", "mid", "roam", "gold"];
const EMPTY_PLAYER = { game_id: "", name: "", lane: "", editing: false };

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

  const logoInput = useRef(null);
  const photoInput = useRef(null);
  const uploadFor = useRef(null);

  async function load() {
    try {
      const reg = await api("/api/registry");
      const t = reg.teams.find((x) => x.id === teamId);
      if (!t) {
        setNotFound(true);
        return;
      }
      setTeam(t);
      setPlayers(reg.players.filter((p) => p.team_id === teamId));
    } catch (err) {
      toast.error(err.message);
    }
  }

  useEffect(() => {
    load();
    const i = setInterval(load, 10000);
    return () => clearInterval(i);
  }, [teamId]);

  // ---- lineup ----
  async function setLineup(lane, gameId) {
    try {
      await api(`/api/registry/teams/${teamId}/lineup`, { method: "POST", body: { lane, game_id: gameId || null } });
      toast.ok("บันทึกตัวจริงแล้ว");
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  // ---- players ----
  async function savePlayer(e) {
    e.preventDefault();
    try {
      const p = await api("/api/registry/players", { method: "POST", body: { game_id: pf.game_id.trim(), name: pf.name, team_id: teamId, lane: pf.lane } });
      toast.ok(`บันทึก ${p.name || "Game ID " + p.game_id} แล้ว`);
      setPf(EMPTY_PLAYER);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function removePlayer(p) {
    if (!confirm(`ลบนักแข่ง ${p.name || p.game_id} พร้อมรูป?`)) return;
    try {
      await api(`/api/registry/players/${p.game_id}`, { method: "DELETE" });
      toast.ok("ลบแล้ว");
      load();
    } catch (err) {
      toast.error(err.message);
    }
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
    } catch (err) {
      toast.error(err.message);
    }
  }

  // ---- team logo / edit / delete ----
  async function onLogo(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast.error("ไฟล์ใหญ่เกิน 10 MB");
    try {
      await api(`/api/registry/teams/${teamId}/logo`, { method: "POST", body: { image: await readFileAsDataUrl(file) } });
      toast.ok("อัปโหลดโลโก้แล้ว");
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function removeLogo() {
    try {
      await api(`/api/registry/teams/${teamId}/logo`, { method: "DELETE" });
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function saveEdit() {
    try {
      await api("/api/registry/teams", { method: "POST", body: { id: teamId, name: editForm.name, short: editForm.short } });
      toast.ok("บันทึกแล้ว");
      setEditOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function deleteTeam() {
    if (!confirm(`ลบทีม ${team.name}? นักแข่งของทีมนี้จะยังอยู่ แต่ไม่มีทีม`)) return;
    try {
      await api(`/api/registry/teams/${teamId}`, { method: "DELETE" });
      navigate("/teams");
    } catch (err) {
      toast.error(err.message);
    }
  }

  if (notFound)
    return (
      <div className="space-y-4">
        <BackLink />
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">ไม่พบทีมนี้ (อาจถูกลบไปแล้ว)</CardContent></Card>
      </div>
    );
  if (!team) return <p className="text-sm text-muted-foreground">กำลังโหลด…</p>;

  const subs = players.filter((p) => !p.lane);

  return (
    <div className="space-y-6">
      <BackLink />

      {/* header */}
      <Card>
        <CardContent className="pt-5">
          <div className="flex items-center gap-4">
            <div className="flex size-18 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-secondary" style={{ width: 72, height: 72 }}>
              {team.logo ? <img src={localUrl(team.logo)} alt="" className="size-full object-contain" /> : <ImageOff className="size-6 text-muted-foreground" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xl font-bold">{team.name}</div>
              <div className="text-sm text-muted-foreground">{team.short}</div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => { logoInput.current.value = ""; logoInput.current.click(); }}><Upload /> {team.logo ? "เปลี่ยนโลโก้" : "อัปโหลดโลโก้"}</Button>
            {team.logo && <Button variant="outline" size="sm" onClick={removeLogo}><ImageOff /> ลบโลโก้</Button>}
            <Button variant="outline" size="sm" onClick={() => { setEditForm({ name: team.name, short: team.short }); setEditOpen(true); }}><Pencil /> แก้ไขชื่อ</Button>
            <Button variant="outline" size="sm" onClick={deleteTeam}><Trash2 /> ลบทีม</Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">โลโก้: PNG พื้นโปร่งใสดีที่สุด (ระบบย่อให้ไม่เกิน 512×512) · ขึ้นทุกหน้า overlay อัตโนมัติ</p>
          <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onLogo} />
        </CardContent>
      </Card>

      {/* lineup */}
      <Card>
        <CardHeader>
          <CardTitle>ตัวจริง 5 คน (เลนไม่ซ้ำ)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {players.length === 0 ? (
            <p className="text-sm text-muted-foreground">ยังไม่มีนักแข่งในทีมนี้ — เพิ่มด้านล่างก่อน</p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                {LANE_ORDER.map((lane) => {
                  const cur = players.find((p) => p.lane === lane);
                  return (
                    <div key={lane} className="flex items-center gap-3">
                      <span className="w-14 shrink-0 text-sm font-semibold text-muted-foreground">{LANE_LABELS[lane]}</span>
                      <Select value={cur ? cur.game_id : ""} onChange={(e) => setLineup(lane, e.target.value)}>
                        <option value="">— ว่าง (สำรอง) —</option>
                        {players.map((p) => (
                          <option key={p.game_id} value={p.game_id}>{(p.name || "(ไม่มีชื่อ)") + " · " + p.game_id}</option>
                        ))}
                      </Select>
                    </div>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {subs.length ? "สำรอง: " + subs.map((p) => p.name || p.game_id).join(", ") : "ครบ 5 ตัวจริง · ไม่มีตัวสำรอง"}
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {/* players */}
      <Card>
        <CardHeader>
          <CardTitle>นักแข่งในทีม</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={savePlayer} className="grid gap-3 sm:grid-cols-[150px_1fr_150px_auto]">
            <Input value={pf.game_id} inputMode="numeric" maxLength={20} placeholder="Game ID *" required disabled={pf.editing} onChange={(e) => setPf({ ...pf, game_id: e.target.value })} />
            <Input value={pf.name} maxLength={40} placeholder="ชื่อในเกม" onChange={(e) => setPf({ ...pf, name: e.target.value })} />
            <Select value={pf.lane} onChange={(e) => setPf({ ...pf, lane: e.target.value })}>
              <option value="">— เลน —</option>
              {LANE_ORDER.map((l) => <option key={l} value={l}>{LANE_LABELS[l]}</option>)}
            </Select>
            <div className="flex gap-2">
              <Button type="submit">{pf.editing ? "บันทึก" : <><Plus /> เพิ่ม</>}</Button>
              {pf.editing && <Button type="button" variant="outline" size="icon" onClick={() => setPf(EMPTY_PLAYER)}><X /></Button>}
            </div>
          </form>

          {players.length === 0 ? (
            <p className="text-sm text-muted-foreground">ยังไม่มีนักแข่ง</p>
          ) : (
            <div className="space-y-2">
              {players.map((p) => (
                <div key={p.game_id} className="flex items-center gap-3 rounded-md border border-border p-3">
                  <div className="h-16 w-12 shrink-0 overflow-hidden rounded bg-secondary">
                    <img src={p.photo ? localUrl(p.photo) : "/images/players/_default.png"} alt="" className="size-full object-cover" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{p.name || "(ไม่มีชื่อ)"}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>Game ID {p.game_id} · {LANE_LABELS[p.lane] || "ไม่ระบุเลน"}</span>
                      {p.in_room && <Badge variant="success">อยู่ในห้อง</Badge>}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="icon" onClick={() => pickPhoto(p.game_id)} title={p.photo ? "เปลี่ยนรูป" : "อัปโหลดรูป"}><Upload /></Button>
                    <Button variant="outline" size="icon" onClick={() => setPf({ game_id: p.game_id, name: p.name || "", lane: p.lane || "", editing: true })} title="แก้ไข"><Pencil /></Button>
                    <Button variant="outline" size="icon" onClick={() => removePlayer(p)} title="ลบ"><Trash2 /></Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Game ID ดูได้ที่โปรไฟล์ในเกม (เลขชุดแรก ไม่ต้องใส่เลข Server) · ใส่ Game ID ที่มีอยู่แล้ว = แก้ไขคนนั้น
          </p>
          <input ref={photoInput} type="file" accept="image/png,image/jpeg" hidden onChange={onPhoto} />
        </CardContent>
      </Card>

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
