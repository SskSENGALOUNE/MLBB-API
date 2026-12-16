import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Minus, Plus, ArrowLeftRight, Upload, Trash2, Save, BarChart3 } from "lucide-react";
import { api, readFileAsDataUrl } from "@/lib/api";
import { localUrl, cn } from "@/lib/utils";
import { useCanEdit } from "@/lib/useMe";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

const STATE_LABELS = { end: "จบเกม" };
const BO_LABEL = { 0: "", 1: "BO1", 3: "BO3", 5: "BO5", 7: "BO7" };
const LANE_LABELS = { exp: "EXP", jungle: "Jungle", mid: "Mid", roam: "Roam", gold: "Gold" };
const SIDE_LABELS = { 1: "ฝั่งน้ำเงิน", 2: "ฝั่งแดง" };
const SOURCE = { manual: "ตั้งเอง", registered: "จากนักแข่งที่ลงทะเบียน", api: "ชื่อทีมในเกม" };

function formatTime(sec) {
  if (typeof sec !== "number") return "-";
  return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
}

export default function Live() {
  const canEdit = useCanEdit();
  const toast = useToast();

  const [status, setStatus] = useState(null);
  const [regTeams, setRegTeams] = useState([]);
  const [sel, setSel] = useState({ 1: "", 2: "" });
  const [scores, setScores] = useState({});
  const selInit = useRef(false);

  const origin = window.location.origin;

  const teamObj = (short) => {
    const t = regTeams.find((x) => x.short === short);
    return t ? { name: t.name, short: t.short } : {};
  };

  async function loadStatus() {
    try {
      const s = await api("/api/status");
      setStatus(s);
      setScores(s.scores || {});
      if (!selInit.current && s.teams) {
        setSel({ 1: s.teams?.[1]?.short || "", 2: s.teams?.[2]?.short || "" });
        selInit.current = true;
      }
    } catch {
      setStatus((p) => (p ? { ...p, _down: true } : { _down: true }));
    }
  }
  async function loadTeamOptions() {
    try {
      const { teams } = await api("/api/registry/teams");
      setRegTeams(teams);
    } catch {
      /* registry may be empty */
    }
  }

  useEffect(() => {
    loadStatus();
    loadTeamOptions();
    const s = setInterval(loadStatus, 2000);
    const t = setInterval(loadTeamOptions, 15000);
    return () => {
      clearInterval(s);
      clearInterval(t);
    };
  }, []);

  // ---- matchup ----
  async function saveMatchup(next, okText) {
    try {
      await api("/api/teams", { method: "POST", body: { teams: { 1: teamObj(next[1]), 2: teamObj(next[2]) } } });
      if (okText) toast.ok(okText + " — กราฟิกเปลี่ยนในรอบที่ vMix ดึงถัดไป");
    } catch (err) {
      toast.error(err.message);
    }
  }
  function changeSide(side, short) {
    const next = { ...sel, [side]: short };
    setSel(next);
    const t = regTeams.find((x) => x.short === short);
    saveMatchup(next, t ? `ตั้งฝั่งเป็น ${t.short} แล้ว` : "ฝั่งนี้กลับไปอัตโนมัติแล้ว");
  }
  function swap() {
    const next = { 1: sel[2], 2: sel[1] };
    setSel(next);
    saveMatchup(next, "สลับฝั่งแล้ว");
  }
  function clearSides() {
    const next = { 1: "", 2: "" };
    setSel(next);
    saveMatchup(next, "กลับไปอัตโนมัติทั้งสองฝั่งแล้ว");
  }

  // ---- series score (keyed by team short) ----
  async function saveScores(nextScores) {
    try {
      await api("/api/teams", { method: "POST", body: { teams: { 1: teamObj(sel[1]), 2: teamObj(sel[2]) }, scores: nextScores } });
    } catch (err) {
      toast.error(err.message);
    }
  }
  function setScore(short, n) {
    const bo = status?.match_info?.bo || 0;
    const max = bo > 0 ? Math.ceil(bo / 2) : 99;
    const next = { ...scores, [short]: Math.max(0, Math.min(max, n)) };
    setScores(next);
    saveScores(next);
  }
  function resetScoresQuiet() {
    setScores({});
    saveScores({});
  }
  function resetScores() {
    if (!confirm("รีเซ็ตคะแนนทุกทีมเป็น 0?")) return;
    resetScoresQuiet();
    toast.ok("รีเซ็ตคะแนนแล้ว");
  }

  // Keyboard: A/S = left −/+, K/L = right −/+ (ignored while typing in a field)
  useEffect(() => {
    function onKey(e) {
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea") return;
      const map = { a: [1, -1], s: [1, 1], k: [2, -1], l: [2, 1] };
      const hit = map[e.key.toLowerCase()];
      if (!hit) return;
      const [side, delta] = hit;
      const short = sel[side];
      if (!short) return;
      e.preventDefault();
      setScore(short, (Number(scores[short]) || 0) + delta);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel, scores]);

  const live = status?.live || {};
  const health = computeHealth(status, live);

  return (
    <div className="space-y-6">
      <PageHeader title="Live" description="ควบคุมข้อมูลสดที่ขึ้นจอ vMix" />

      {/* status */}
      <Card>
        <CardHeader><CardTitle>สถานะตอนนี้</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className={cn("flex items-center gap-2 text-sm font-medium", health.color)}>
            <span className={cn("inline-block size-2.5 rounded-full", health.dot)} />
            {health.text}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="Judge ID" value={status?.judgeId || "-"} />
            <Stat label="ห้อง" value={live.roomname || "-"} />
            <Stat label="สถานะเกม" value={live.state ? STATE_LABELS[live.state] || live.state : "-"} />
            <Stat label="เวลาเกม" value={formatTime(live.gameTime)} />
            <Stat label="Battle ID" value={live.battleId || "-"} />
          </div>
        </CardContent>
      </Card>

      {/* stats recording (only when the active tournament has it on) */}
      {canEdit && status?.activeTournament?.record ? <CaptureCard toast={toast} /> : null}

      {/* round + matchup combined */}
      {canEdit && (
        <Card>
          <CardHeader><CardTitle>รอบ &amp; คู่แข่ง</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <RoundSection toast={toast} scores={scores} resetScores={resetScoresQuiet} />
            <div className="grid gap-4 sm:grid-cols-2">
              {[1, 2].map((side) => {
                const other = sel[side === 1 ? 2 : 1];
                const liveSide = (live.sideTeams || []).find((x) => x.campid === side);
                const short = sel[side];
                const n = Number(scores[short]) || 0;
                return (
                  <div key={side} className={cn("rounded-lg border p-4", side === 1 ? "border-blue-500/40" : "border-red-500/40")}>
                    <h3 className={cn("mb-2 text-sm font-semibold", side === 1 ? "text-blue-400" : "text-red-400")}>{SIDE_LABELS[side]} (camp {side})</h3>
                    <Select value={short} onChange={(e) => changeSide(side, e.target.value)}>
                      <option value="">— อัตโนมัติ (ตามผู้เล่น) —</option>
                      {regTeams.map((t) => (
                        <option key={t.short} value={t.short} disabled={t.short === other && t.short !== short}>{t.short} · {t.name}</option>
                      ))}
                    </Select>
                    {short ? (
                      <div className="mt-3 flex items-center justify-center gap-4">
                        <Button variant="outline" size="icon" className="size-14" title="ลดคะแนน" onClick={() => setScore(short, n - 1)}><Minus className="size-7" /></Button>
                        <span className="w-14 text-center text-5xl font-extrabold tabular-nums">{n}</span>
                        <Button variant="outline" size="icon" className="size-14" title="เพิ่มคะแนน" onClick={() => setScore(short, n + 1)}><Plus className="size-7" /></Button>
                      </div>
                    ) : (
                      <div className="mt-3 py-4 text-center text-sm text-muted-foreground">— เลือกทีมก่อนถึงใส่คะแนนได้ —</div>
                    )}
                    <div className="mt-2 text-center text-[11px] text-muted-foreground">คีย์ลัด {side === 1 ? "A / S" : "K / L"}</div>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={swap}><ArrowLeftRight /> สลับฝั่ง</Button>
              <Button variant="outline" onClick={clearSides}>ล้างทั้งสองฝั่ง</Button>
              <Button variant="outline" onClick={resetScores}>รีเซ็ตคะแนน</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* roster */}
      <RosterCard status={status} toast={toast} onChange={loadStatus} />

      {/* active tournament (compact — it's set once on the Tournaments page) */}
      <Card>
        <CardContent className="flex items-center gap-3 py-4 text-sm">
          {status?.activeTournament?.logo && <img src={localUrl(status.activeTournament.logo)} alt="" className="size-9 shrink-0 object-contain" />}
          <span className="text-muted-foreground">ทัวร์:</span>
          <span className="font-medium">{status?.activeTournament?.name || "(ยังไม่ตั้ง)"}</span>
          <Link to="/tournaments" className="ml-auto text-primary hover:underline">เปลี่ยน →</Link>
        </CardContent>
      </Card>

      {/* judge id (setup — rarely touched during a broadcast) */}
      {canEdit && <JudgeCard status={status} toast={toast} onSaved={loadStatus} />}

      {/* vMix links */}
      <Card>
        <CardHeader><CardTitle>ลิงก์สำหรับ vMix</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {[
            ["ระหว่างเกม", "/vmix-data"],
            ["หลังจบเกม", "/postdata"],
            ["Draft overlay", "/draft-overlay"],
            ["End-match", "/endmatch-overlay"],
            ["Player of the Game", "/mvp-overlay"],
          ].map(([label, path]) => (
            <div key={path} className="flex flex-wrap items-center gap-2">
              <span className="w-40 text-muted-foreground">{label}:</span>
              <code className="rounded bg-secondary px-2 py-0.5 text-xs">{origin + path}</code>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate font-semibold">{value}</div>
    </div>
  );
}

function computeHealth(status, live) {
  if (!status || status._down) return { color: "text-destructive", dot: "bg-destructive", text: "ติดต่อเซิร์ฟเวอร์ไม่ได้ — ตรวจว่า server ยังเปิดอยู่" };
  const age = live.updatedAt ? Math.round((Date.now() - live.updatedAt) / 1000) : null;
  if (live.error && (!live.updatedAt || live.errorAt > live.updatedAt))
    return live.updatedAt
      ? { color: "text-amber-400", dot: "bg-amber-400", text: "ใช้ข้อมูลสำรองอยู่ — " + live.error }
      : { color: "text-destructive", dot: "bg-destructive", text: "ดึงข้อมูลไม่ได้ — " + live.error };
  if (age === null) return { color: "text-muted-foreground", dot: "bg-muted-foreground", text: "ยังไม่มีข้อมูล (รอ vMix ดึง /vmix-data)" };
  if (age > 10) return { color: "text-amber-400", dot: "bg-amber-400", text: `ไม่มีข้อมูลใหม่ ${age} วินาทีแล้ว — vMix ยังดึงข้อมูลอยู่ไหม?` };
  return { color: "text-emerald-400", dot: "bg-emerald-400", text: `ข้อมูลมาปกติ · อัปเดตล่าสุด ${age} วินาทีที่แล้ว` };
}

// ---- Manual stats capture ----
function CaptureCard({ toast }) {
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(null);

  async function loadCount() {
    try {
      const d = await api("/api/records");
      setCount(d.games?.length ?? 0);
    } catch {
      /* ignore */
    }
  }
  useEffect(() => {
    loadCount();
  }, []);

  async function capture() {
    setBusy(true);
    try {
      const r = await api("/api/records/capture", { method: "POST" });
      if (r.duplicate) toast.info(`เกม ${r.battle_id} ถูกบันทึกไว้แล้ว`);
      else toast.ok(`บันทึกผลเกม ${r.battle_id} แล้ว (${r.inserted} คน)`);
      loadCount();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="border-primary/30">
      <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5">
        <div className="flex items-start gap-3">
          <BarChart3 className="mt-0.5 size-5 shrink-0 text-primary" />
          <div>
            <div className="text-sm font-medium">เก็บสถิติเปิดอยู่ · ทัวร์นี้เก็บแล้ว <span className="text-primary">{count ?? "…"}</span> เกม</div>
            <div className="text-xs text-muted-foreground">จบเกมเก็บอัตโนมัติ · กดถ้า vMix ไม่ได้เปิด · ย้อนหลังที่หน้า สถิติ</div>
          </div>
        </div>
        <Button variant="outline" onClick={capture} disabled={busy}>{busy ? "กำลังบันทึก…" : "บันทึกผลเกมนี้ตอนนี้"}</Button>
      </CardContent>
    </Card>
  );
}

// ---- Round & current game (rendered inside the matchup card) ----
function RoundSection({ toast, scores, resetScores }) {
  const [rounds, setRounds] = useState([]);
  const [roundId, setRoundId] = useState("");
  const [match, setMatch] = useState("");
  const [game, setGame] = useState("");
  const init = useRef(false);
  const prevBo = useRef(null);

  const autoGame = String(Object.values(scores || {}).reduce((s, v) => s + (Number(v) || 0), 0) + 1);

  function boForId(id) {
    if (!id) return 0;
    const r = rounds.find((r) => String(r.id) === id);
    return r ? r.bo : 0;
  }

  async function load() {
    try {
      const { rounds: rr, current } = await api("/api/rounds");
      setRounds(rr);
      if (!init.current) {
        const cid = current?.id ? String(current.id) : "";
        setRoundId(cid);
        setMatch(current?.match || "");
        setGame(current?.game || "");
        const r = rr.find((r) => String(r.id) === cid);
        prevBo.current = r ? r.bo : 0;
        init.current = true;
      }
    } catch {
      /* rounds may be empty */
    }
  }
  useEffect(() => {
    load();
    const i = setInterval(load, 15000);
    return () => clearInterval(i);
  }, []);

  useEffect(() => {
    if (!init.current) return;
    if (game !== autoGame) {
      setGame(autoGame);
      saveRound(roundId, match, autoGame);
    }
  }, [autoGame]);

  async function selectRound(id) {
    const newBo = boForId(id);
    if (prevBo.current !== null && newBo !== prevBo.current) {
      resetScores();
      toast.ok("เปลี่ยนรอบแล้ว — รีเซ็ตคะแนน");
    } else {
      toast.ok("เปลี่ยนรอบแล้ว");
    }
    prevBo.current = newBo;
    setRoundId(id);
    try {
      await api("/api/round", { method: "POST", body: { round_id: id || null, match, game: "1" } });
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function saveRound(rid, m, g) {
    try {
      await api("/api/round", { method: "POST", body: { round_id: rid || null, match: m, game: g } });
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant={!roundId ? "default" : "outline"} size="sm" onClick={() => selectRound("")}>ไม่ระบุ</Button>
        {rounds.map((r) => (
          <Button key={r.id} variant={String(r.id) === roundId ? "default" : "outline"} size="sm" onClick={() => selectRound(String(r.id))}>
            {r.name}{BO_LABEL[r.bo] ? ` · ${BO_LABEL[r.bo]}` : ""}
          </Button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input value={match} maxLength={10} inputMode="numeric" placeholder="Match เช่น 1" onChange={(e) => setMatch(e.target.value)} onBlur={() => saveRound(roundId, match, game)} />
        <Input value={autoGame} disabled className="opacity-70" placeholder="Game (อัตโนมัติ)" />
      </div>
    </div>
  );
}

// ---- Roster (in-room players) ----
function RosterCard({ status, toast, onChange }) {
  const photoInput = useRef(null);
  const uploadFor = useRef(null);
  const players = status?.players || [];
  const lanes = status?.lanes || [];
  const teams = status?.teams || {};

  async function saveLane(roleid, lane) {
    try {
      await api(`/api/players/${roleid}`, { method: "POST", body: { lane } });
      toast.ok(`บันทึกเลนของ Game ID ${roleid} แล้ว`);
      onChange();
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function removePhoto(roleid) {
    try {
      await api(`/api/players/${roleid}/photo`, { method: "DELETE" });
      toast.ok(`ลบรูปของ Game ID ${roleid} แล้ว`);
      onChange();
    } catch (err) {
      toast.error(err.message);
    }
  }
  function pickPhoto(roleid) {
    uploadFor.current = roleid;
    photoInput.current.value = "";
    photoInput.current.click();
  }
  async function onPhoto(e) {
    const file = e.target.files[0];
    const roleid = uploadFor.current;
    if (!file || !roleid) return;
    if (file.size > 10 * 1024 * 1024) return toast.error("ไฟล์ใหญ่เกิน 10 MB");
    try {
      await api(`/api/players/${roleid}/photo`, { method: "POST", body: { image: await readFileAsDataUrl(file) } });
      toast.ok(`อัปโหลดรูปของ Game ID ${roleid} แล้ว`);
      onChange();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle>นักแข่งในห้องตอนนี้ (รูป + เลน)</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {players.length === 0 ? (
          <p className="text-sm text-muted-foreground">ยังไม่มีข้อมูล (รอ vMix ดึง /vmix-data)</p>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            {[1, 2].map((campid) => (
              <div key={campid}>
                <h3 className={cn("mb-2 text-sm font-semibold", campid === 1 ? "text-blue-400" : "text-red-400")}>
                  {SIDE_LABELS[campid]}
                  {teams?.[campid]?.name ? " · " + teams[campid].name : ""}
                </h3>
                <div className="space-y-2">
                  {players.filter((p) => p.campid === campid).sort((a, b) => (a.pos || 0) - (b.pos || 0)).map((p) => (
                    <div key={p.roleid} className="flex items-center gap-3 rounded-md border border-border p-2.5">
                      <img src={p.photo ? localUrl(p.photo) : "/images/players/_default.png"} alt="" className="h-14 w-10 shrink-0 rounded object-cover" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{p.name}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span>ID {p.roleid}</span>
                          <Badge variant={p.registered ? "success" : "secondary"}>{p.registered ? p.team || "ลงทะเบียนแล้ว" : "ยังไม่ลงทะเบียน"}</Badge>
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <Select value={p.lane || ""} className="h-8 text-xs" onChange={(e) => saveLane(p.roleid, e.target.value)}>
                            <option value="">— เลน —</option>
                            {lanes.map((l) => <option key={l} value={l}>{LANE_LABELS[l] || l}</option>)}
                          </Select>
                          <Button variant="outline" size="icon" className="size-8" onClick={() => pickPhoto(p.roleid)} title="อัปโหลดรูป"><Upload /></Button>
                          {p.photo && <Button variant="outline" size="icon" className="size-8" onClick={() => removePhoto(p.roleid)} title="ลบรูป"><Trash2 /></Button>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        <input ref={photoInput} type="file" accept="image/png,image/jpeg" hidden onChange={onPhoto} />
      </CardContent>
    </Card>
  );
}

// ---- Judge ID ----
function JudgeCard({ status, toast, onSaved }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const recent = status?.recentJudges || [];
  const current = status?.judgeId;

  async function submit(judgeId) {
    const id = (judgeId ?? value).trim();
    if (!id) return;
    setBusy(true);
    try {
      const data = await api("/api/settings", { method: "POST", body: { judgeId: id } });
      toast.ok(`บันทึกแล้ว — บัญชีนี้มีประวัติ ${data.battleCount} แมตช์`);
      setValue("");
      onSaved();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle>เปลี่ยน Judge ID (บัญชีกรรมการ)</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <Input value={value} inputMode="numeric" autoComplete="off" placeholder="Game ID ของบัญชีกรรมการ เช่น 76751172" onChange={(e) => setValue(e.target.value)} />
          <Button type="submit" disabled={busy}>{busy ? "กำลังตรวจสอบ…" : "ตรวจสอบและบันทึก"}</Button>
        </form>
        {recent.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs text-muted-foreground">ID ที่เคยใช้ล่าสุด</div>
            <div className="flex flex-wrap gap-2">
              {recent.map((id) => (
                <Button key={id} variant={id === current ? "default" : "outline"} size="sm" disabled={id === current || busy} onClick={() => submit(id)}>
                  {id === current ? `${id} ✓ ใช้อยู่` : id}
                </Button>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
