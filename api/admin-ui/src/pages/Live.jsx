import { useEffect, useRef, useState } from "react";
import { Minus, Plus, ArrowLeftRight, Upload, Trash2, BarChart3 } from "lucide-react";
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
import { Dialog } from "@/components/ui/dialog";

const STATE_LABELS = { init: "เตรียมห้อง", ban: "แบนฮีโร่", pick: "เลือกฮีโร่", adjust: "ปรับก่อนเริ่ม", loading: "กำลังโหลด", play: "กำลังเล่น", end: "จบเกม" };
const BO_LABEL = { 0: "", 1: "BO1", 3: "BO3", 5: "BO5", 7: "BO7" };
const LANE_LABELS = { exp: "EXP", jungle: "JGL", mid: "Mid", roam: "Roam", gold: "Gold" };
const LANE_ORDER = ["exp", "jungle", "mid", "roam", "gold"];
const SIDE_LABELS = { 1: "ฝั่งน้ำเงิน", 2: "ฝั่งแดง" };
const SOURCE = { manual: "ตั้งเอง", registered: "จากนักแข่งที่ลงทะเบียน", api: "ชื่อทีมในเกม" };

function formatTime(sec) {
  if (typeof sec !== "number") return "-";
  return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
}

const TOUR_CAT = { men: "ชาย", women: "หญิง", mixed: "รวม" };
// Match number: digits only, 1–99 (no leading zero, empty allowed)
const cleanMatch = (v) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "").slice(0, 2);
// a tournament with no category counts as mixed
const tourDivision = (t) => (TOUR_CAT[t?.category] && t.category) || "mixed";
const DIV_ON = {
  men: "border-sky-500 bg-sky-500 text-white",
  women: "border-pink-500 bg-pink-500 text-white",
  mixed: "border-primary bg-primary text-primary-foreground",
};

export default function Live() {
  const canEdit = useCanEdit();
  const toast = useToast();

  const [status, setStatus] = useState(null);
  const [regTeams, setRegTeams] = useState([]);
  const [sel, setSel] = useState({ 1: "", 2: "" });
  const [scores, setScores] = useState({});
  // After a local change, ignore the polled value for a moment so it can't flip back before the save lands
  const holdSel = useRef(0);
  const holdScores = useRef(0);
  const hold = (ref) => { ref.current = Date.now() + 3000; };
  const [confirmReset, setConfirmReset] = useState(false);
  const [logoPreview, setLogoPreview] = useState(null);
  useEffect(() => {
    if (!logoPreview) return;
    const h = (e) => { if (e.key === "Escape") setLogoPreview(null); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [logoPreview]);

  const teamObj = (short) => {
    const t = regTeams.find((x) => x.short === short);
    return t ? { name: t.name, short: t.short } : {};
  };

  async function loadStatus() {
    try {
      const s = await api("/api/status");
      setStatus(s);
      // Follow the server so several devices stay in sync (another operator may change teams or score)
      if (Date.now() > holdScores.current) setScores(s.scores || {});
      if (Date.now() > holdSel.current && s.teams) {
        setSel({ 1: s.teams?.[1]?.short || "", 2: s.teams?.[2]?.short || "" });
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
    hold(holdSel);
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
  // Only scores are sent, never the teams, so a click can't overwrite a matchup changed on another device
  async function postScores(body) {
    hold(holdScores);
    try {
      const r = await api("/api/teams", { method: "POST", body });
      if (r?.scores) setScores(r.scores);
    } catch (err) {
      toast.error(err.message);
    }
  }
  function setScore(short, n) {
    const bo = status?.match_info?.bo || 0;
    const max = bo > 0 ? Math.ceil(bo / 2) : 99;
    const v = Math.max(0, Math.min(max, n));
    setScores((prev) => ({ ...prev, [short]: v }));
    postScores({ score: { short, n: v } });
  }
  function resetScoresQuiet() {
    setScores({});
    postScores({ scores: {} });
  }
  function resetScores() { setConfirmReset(true); }
  function doReset() { setConfirmReset(false); resetScoresQuiet(); toast.ok("รีเซ็ตคะแนนแล้ว"); }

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

  // Which tournament finished games are recorded into: shown big so a women's match never lands in the men's event
  const [tours, setTours] = useState([]);
  useEffect(() => { api("/api/tournaments").then((d) => setTours(d.tournaments || [])).catch(() => {}); }, []);
  const activeTour = status?.activeTournament;
  // Division picked by the operator; until then follow the active tournament's
  const [pickedDiv, setPickedDiv] = useState(null);
  const division = pickedDiv || (activeTour ? tourDivision(activeTour) : null);
  const divTours = tours.filter((t) => tourDivision(t) === division);
  const tourInDivision = !!activeTour && tourDivision(activeTour) === division;
  function pickDivision(cat) {
    setPickedDiv(cat);
    const list = tours.filter((t) => tourDivision(t) === cat);
    // only one tournament in that division: select it right away
    if (list.length === 1) switchTour(list[0].id);
  }
  // team fits the division: mixed takes everyone, otherwise same category (or none set)
  const teamFits = (t) => division === "mixed" || !division || !t.category || t.category === division;
  async function switchTour(id) {
    if (!id || String(id) === String(activeTour?.id)) return;
    try {
      await api(`/api/tournaments/${id}/active`, { method: "POST" });
      const t = tours.find((x) => String(x.id) === String(id));
      toast.ok(`เปลี่ยนเป็น ${t?.name || "ทัวร์"}${TOUR_CAT[t?.category] ? ` (${TOUR_CAT[t.category]})` : ""} แล้ว`);
      loadStatus();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Live" description="ควบคุมข้อมูลสดที่ขึ้นจอ vMix" />

      <Dialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="รีเซ็ตคะแนน?"
        description="คะแนนของทุกทีมจะกลับเป็น 0 ทันที ไม่สามารถย้อนกลับได้"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmReset(false)}>ยกเลิก</Button>
            <Button variant="destructive" onClick={doReset}>รีเซ็ต</Button>
          </>
        }
      />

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
            {live.judgeName && <Stat label="ชื่อกรรมการ" value={live.judgeName} />}
            <Stat label="ห้อง" value={live.roomname || "-"} />
            <Stat label="สถานะเกม" value={live.state ? STATE_LABELS[live.state] || live.state : "-"} />
            <Stat label="เวลาเกม" value={formatTime(live.gameTime)} />
            <Stat label="Battle ID" value={live.battleId || "-"} />
          </div>
          {(status?.players?.length > 0) && (() => {
            const missing = status.players.filter((p) => !p.registered);
            return (
              <div className={cn("border-t border-border pt-3 text-sm", missing.length ? "text-amber-400" : "text-emerald-400")}>
                {missing.length
                  ? <>⚠ ยังไม่ลงทะเบียน {missing.length} คน: <span className="text-foreground">{missing.map((p) => p.name || `ID ${p.roleid}`).join(", ")}</span> <span className="text-xs text-muted-foreground">— ดูที่ นักแข่งในห้อง ด้านล่าง</span></>
                  : <>✓ นักแข่งในห้องลงทะเบียนครบ {status.players.length} คน</>}
              </div>
            );
          })()}
        </CardContent>
      </Card>

      {/* stats recording (only when the active tournament has it on) */}
      {canEdit && status?.activeTournament?.record ? <CaptureCard toast={toast} /> : null}

      {/* teams + series score: used all game long, so it sits right under the status */}
      {canEdit && (
        <Card>
          <CardHeader><CardTitle>ทีม &amp; คะแนน</CardTitle></CardHeader>
          <CardContent className="space-y-4">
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
                      {regTeams
                        .filter((t) => teamFits(t) || t.short === short)
                        .map((t) => (
                          <option key={t.short} value={t.short} disabled={t.short === other && t.short !== short}>
                            {!teamFits(t) ? "⚠ " : ""}{t.short} · {t.name}{TOUR_CAT[t.category] ? ` (${TOUR_CAT[t.category]})` : ""}
                          </option>
                        ))}
                    </Select>
                    {(() => { const t = regTeams.find((x) => x.short === short); return t && !teamFits(t) ? (
                      <p className="mt-1.5 text-xs text-amber-400">⚠ ทีมนี้เป็นทีม{TOUR_CAT[t.category]} แต่เลือกประเภท{TOUR_CAT[division]}อยู่</p>
                    ) : null; })()}
                    {(() => { const logo = regTeams.find(x => x.short === short)?.logo; return logo ? (
                      <div className="mt-2 flex justify-center cursor-pointer" title="คลิกดู logo" onClick={() => setLogoPreview(localUrl(logo))}>
                        <img src={localUrl(logo)} alt="" className="h-14 max-w-full object-contain rounded hover:opacity-80 transition-opacity" />
                      </div>
                    ) : null; })()}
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
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={swap}><ArrowLeftRight /> สลับฝั่ง</Button>
              <Button variant="outline" onClick={clearSides}>ล้างทั้งสองฝั่ง</Button>
              <span className="ml-auto">
                <Button variant="destructive" onClick={resetScores}>รีเซ็ตคะแนน</Button>
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* match setup: division → tournament, round, match number (set once per match) */}
      {canEdit && (
        <Card>
          <CardHeader><CardTitle>ตั้งค่าแมตช์</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {/* step 1: division (men / women / mixed), step 2: a tournament of that division.
                The active tournament decides where finished games are recorded. */}
            {tours.length > 0 && (
              <div className="space-y-3">
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">1. ประเภท</div>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(TOUR_CAT).map(([cat, label]) => {
                      const on = division === cat;
                      const n = tours.filter((t) => tourDivision(t) === cat).length;
                      return (
                        <button key={cat} type="button" onClick={() => pickDivision(cat)}
                          className={cn("rounded-lg border px-5 py-2 text-base font-bold transition-colors",
                            on ? DIV_ON[cat] : "border-border bg-card text-muted-foreground hover:text-foreground")}>
                          {on && "✓ "}{label}
                          <span className="ml-1.5 text-xs font-normal opacity-70">({n})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                {division && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">
                      2. ทัวร์{TOUR_CAT[division]}{" "}
                      {tourInDivision
                        ? activeTour?.record ? <span className="text-emerald-400">● เกมที่จบจะบันทึกสถิติเข้าทัวร์ที่เลือก</span> : <span>(ทัวร์นี้ปิดเก็บสถิติอยู่)</span>
                        : <span className="text-amber-400">⚠ ยังไม่ได้เลือกทัวร์{TOUR_CAT[division]} — ตอนนี้ยังบันทึกเข้า {activeTour?.name || "-"}</span>}
                    </div>
                    {divTours.length === 0 ? (
                      <p className="text-sm text-muted-foreground">ยังไม่มีทัวร์{TOUR_CAT[division]} — สร้างได้ที่หน้าทัวร์นาเมนต์</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {divTours.map((t) => {
                          const on = String(t.id) === String(activeTour?.id);
                          return (
                            <button key={t.id} type="button" onClick={() => switchTour(t.id)} title={t.name}
                              className={cn("flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors",
                                on ? DIV_ON[division] : "border-border bg-card text-muted-foreground hover:text-foreground")}>
                              {on && <span>✓</span>}
                              <span className="max-w-72 truncate">{t.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="text-xs font-medium text-muted-foreground">{tours.length > 0 ? "3. " : ""}รอบ &amp; Match</div>
            <RoundSection toast={toast} scores={scores} resetScores={resetScoresQuiet} />
          </CardContent>
        </Card>
      )}

      {/* roster (collapsible) */}
      <RosterCard status={status} toast={toast} onChange={loadStatus} />

      {/* logo lightbox */}
      {logoPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm" onClick={() => setLogoPreview(null)}>
          <div className="relative max-h-[90vh] max-w-[90vw] p-8" onClick={(e) => e.stopPropagation()}>
            <img src={logoPreview} alt="" className="max-h-[80vh] max-w-[80vw] object-contain drop-shadow-2xl" />
            <button onClick={() => setLogoPreview(null)} className="absolute top-2 right-2 rounded-full bg-white/10 p-1.5 hover:bg-white/20 transition-colors">
              <span className="text-white text-sm font-bold">✕</span>
            </button>
          </div>
        </div>
      )}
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
  if (age === null) return { color: "text-muted-foreground", dot: "bg-muted-foreground", text: "ยังไม่มีข้อมูล — กำลังรอข้อมูลจากเกม" };
  if (age > 10) return { color: "text-amber-400", dot: "bg-amber-400", text: `ไม่ได้รับข้อมูลใหม่ ${age} วินาทีแล้ว — ตรวจสอบ Judge ID หรือสัญญาณเน็ต` };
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

  // Game = games played + 1, but once a team has won the series it stays on the last game
  const bo = boForId(roundId);
  const vals = Object.values(scores || {}).map((v) => Number(v) || 0);
  const played = vals.reduce((a, v) => a + v, 0);
  const seriesOver = bo > 0 && Math.max(0, ...vals) >= Math.ceil(bo / 2);
  const autoGame = String(Math.max(1, seriesOver ? played : bo > 0 ? Math.min(played + 1, bo) : played + 1));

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
        setMatch(cleanMatch(current?.match));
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
    // BO changed: scores are reset, so it's game 1; same BO: scores stay, keep counting from them
    const boChanged = prevBo.current !== null && newBo !== prevBo.current;
    if (boChanged) {
      resetScores();
      toast.ok("เปลี่ยนรอบแล้ว — รีเซ็ตคะแนน");
    } else {
      toast.ok("เปลี่ยนรอบแล้ว");
    }
    prevBo.current = newBo;
    setRoundId(id);
    const g = boChanged ? "1" : autoGame;
    setGame(g);
    await saveRound(id, match, g);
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
        <div className="flex h-10 items-center overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
          <span className="flex h-full items-center border-r border-input bg-secondary px-3 text-sm font-semibold">Match</span>
          <input value={match} maxLength={2} inputMode="numeric" placeholder="1–99" title="Match 1–99"
            onChange={(e) => setMatch(cleanMatch(e.target.value))}
            onBlur={() => saveRound(roundId, match, game)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            className="h-full w-full bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground" />
        </div>
        <div className="flex h-10 items-center overflow-hidden rounded-md border border-input bg-background opacity-70" title="Game นับอัตโนมัติจากคะแนน">
          <span className="flex h-full items-center border-r border-input bg-secondary px-3 text-sm font-semibold">Game</span>
          <span className="px-3 text-sm">{autoGame}{bo > 0 ? ` / ${bo}` : ""} {seriesOver
            ? <span className="text-xs font-semibold text-emerald-400">· จบซีรีส์</span>
            : <span className="text-xs text-muted-foreground">(อัตโนมัติ)</span>}</span>
        </div>
      </div>
    </div>
  );
}

// ---- Roster (in-room players, collapsible) ----
function RosterCard({ status, toast, onChange }) {
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!preview) return;
    const handler = (e) => { if (e.key === "Escape") setPreview(null); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [preview]);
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
    } catch (err) { toast.error(err.message); }
  }
  async function removePhoto(roleid) {
    try {
      await api(`/api/players/${roleid}/photo`, { method: "DELETE" });
      toast.ok(`ลบรูปของ Game ID ${roleid} แล้ว`);
      onChange();
    } catch (err) { toast.error(err.message); }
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
    } catch (err) { toast.error(err.message); }
  }

  return (
    <Card>
      <button type="button" className="flex w-full items-center justify-between px-6 py-4" onClick={() => setExpanded(!expanded)}>
        <span className="text-lg font-semibold">นักแข่งในห้อง ({players.length})</span>
        <span className={cn("text-muted-foreground transition-transform", expanded && "rotate-180")}>▼</span>
      </button>
      {expanded && (
        <CardContent className="space-y-4 pt-0">
          {players.length === 0 ? (
            <p className="text-sm text-muted-foreground">ยังไม่มีข้อมูล (รอ vMix ดึง /vmix-data)</p>
          ) : (
            <div className="space-y-5">
              {[1, 2].map((campid) => (
                <div key={campid}>
                  <h3 className={cn("mb-3 text-sm font-semibold", campid === 1 ? "text-blue-400" : "text-red-400")}>
                    {SIDE_LABELS[campid]}
                    {teams?.[campid]?.name ? " · " + teams[campid].name : ""}
                  </h3>
                  <div className="grid grid-cols-5 gap-2">
                    {players.filter((p) => p.campid === campid).sort((a, b) => {
                        const ai = LANE_ORDER.indexOf(a.lane); const bi = LANE_ORDER.indexOf(b.lane);
                        if (ai === -1 && bi === -1) return (a.pos || 0) - (b.pos || 0);
                        if (ai === -1) return 1; if (bi === -1) return -1;
                        return ai - bi;
                      }).map((p) => {
                      const photoSrc = p.photo ? localUrl(p.photo) : "/images/players/_default.png";
                      return (
                      <div key={p.roleid} className="flex flex-col rounded-xl border border-border bg-card overflow-hidden shadow-sm">
                        {/* Photo — click to preview, upload button in corner */}
                          <div className="relative group cursor-pointer" onClick={() => p.photo && setPreview(localUrl(p.photo))}>
                          <div className="aspect-[3/4] overflow-hidden bg-secondary">
                            <img src={photoSrc} alt="" className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-105" />
                          </div>

                          {/* Hover overlay */}
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-1.5">
                            <div className="flex justify-end">
                              <button type="button" onClick={(e) => { e.stopPropagation(); pickPhoto(p.roleid); }}
                                className="rounded bg-black/60 p-1 hover:bg-black/80 transition-colors" title="อัปโหลดรูป">
                                <Upload className="size-3 text-white" />
                              </button>
                            </div>
                            {p.photo && <div className="text-center text-[10px] text-white/80 font-medium">คลิกดูรูป</div>}
                          </div>
                          {/* Lane icon */}
                          {p.lane && <img src={`/images/lanes/${p.lane}.png`} alt={p.lane} className="absolute top-1.5 left-1.5 size-5 drop-shadow-lg" />}
                          {/* Registered badge */}
                          {p.registered && <span className="absolute bottom-1.5 right-1.5 rounded bg-emerald-600/90 px-1 py-0.5 text-[8px] font-bold text-white leading-none">{p.team || "✓"}</span>}
                        </div>
                        {/* Info */}
                        <div className="px-2 py-1.5 space-y-1.5">
                          <div className="truncate text-xs font-semibold text-center text-foreground">{p.name || `ID ${p.roleid}`}</div>
                          <div className="relative">
                            <select value={p.lane || ""} onChange={(e) => saveLane(p.roleid, e.target.value)}
                              className="w-full h-7 appearance-none rounded-md border border-border bg-muted px-2 pr-6 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring cursor-pointer">
                              <option value="">— เลน —</option>
                              {LANE_ORDER.map((l) => <option key={l} value={l}>{LANE_LABELS[l] || l}</option>)}
                            </select>
                            <svg className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 size-3 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                          </div>
                        </div>
                      </div>
                    );})}
                  </div>
                </div>
              ))}
            </div>
          )}
          <input ref={photoInput} type="file" accept="image/png,image/jpeg" hidden onChange={onPhoto} />
          {/* Lightbox */}
          {preview && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm" onClick={() => setPreview(null)}>
              <div className="relative max-h-[90vh] max-w-[90vw]" onClick={(e) => e.stopPropagation()}>
                <img src={preview} alt="" className="max-h-[85vh] max-w-[85vw] rounded-xl object-contain shadow-2xl" />
                <button onClick={() => setPreview(null)} className="absolute -top-3 -right-3 rounded-full bg-white/10 p-1.5 hover:bg-white/20 transition-colors">
                  <span className="text-white text-sm font-bold">✕</span>
                </button>
              </div>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}

