import { useEffect, useRef, useState } from "react";
import { Minus, Plus, ArrowLeftRight, Upload } from "lucide-react";
import { api } from "@/lib/api";
import { localUrl, cn } from "@/lib/utils";
import { useCanEdit } from "@/lib/useMe";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Dialog } from "@/components/ui/dialog";
import { CopyId } from "@/components/CopyId";
import { useImageChange, ImageChangeDialog } from "@/components/ImageChange";

const STATE_LABELS = {
  init: "Lobby",
  ban: "Ban",
  pick: "Pick",
  adjust: "Adjust",
  loading: "Loading",
  play: "Playing",
  end: "Ended",
};
const BO_LABEL = { 0: "", 1: "BO1", 3: "BO3", 5: "BO5", 7: "BO7" };
const LANE_LABELS = {
  exp: "EXP",
  jungle: "JGL",
  mid: "Mid",
  roam: "Roam",
  gold: "Gold",
};
const LANE_ORDER = ["exp", "jungle", "mid", "roam", "gold"];
const SIDE_LABELS = { 1: "Blue side", 2: "Red side" };

function formatTime(sec) {
  if (typeof sec !== "number") return "-";
  return (
    String(Math.floor(sec / 60)).padStart(2, "0") +
    ":" +
    String(sec % 60).padStart(2, "0")
  );
}

const TOUR_CAT = { men: "Men", women: "Women", mixed: "Mixed" };
// Match number: digits only, 1–99 (no leading zero, empty allowed)
const cleanMatch = (v) =>
  String(v ?? "")
    .replace(/\D/g, "")
    .replace(/^0+/, "")
    .slice(0, 2);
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
  const hold = (ref) => {
    ref.current = Date.now() + 3000;
  };
  const [confirmReset, setConfirmReset] = useState(false);
  const [logoPreview, setLogoPreview] = useState(null);
  useEffect(() => {
    if (!logoPreview) return;
    const h = (e) => {
      if (e.key === "Escape") setLogoPreview(null);
    };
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
      await api("/api/teams", {
        method: "POST",
        body: { teams: { 1: teamObj(next[1]), 2: teamObj(next[2]) } },
      });
      if (okText) toast.ok(okText);
    } catch (err) {
      toast.error(err.message);
    }
  }
  function changeSide(side, short) {
    const next = { ...sel, [side]: short };
    setSel(next);
    const t = regTeams.find((x) => x.short === short);
    saveMatchup(
      next,
      t ? `${SIDE_LABELS[side]}: ${t.short}` : `${SIDE_LABELS[side]}: Auto`,
    );
  }
  function swap() {
    const next = { 1: sel[2], 2: sel[1] };
    setSel(next);
    saveMatchup(next, "Sides swapped");
  }
  function clearSides() {
    const next = { 1: "", 2: "" };
    setSel(next);
    saveMatchup(next, "Both sides set to Auto");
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
  function resetScores() {
    setConfirmReset(true);
  }
  function doReset() {
    setConfirmReset(false);
    resetScoresQuiet();
    toast.ok("Score reset");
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

  // Which tournament finished games are recorded into: shown big so a women's match never lands in the men's event
  const [tours, setTours] = useState([]);
  useEffect(() => {
    api("/api/tournaments")
      .then((d) => setTours(d.tournaments || []))
      .catch(() => {});
  }, []);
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
  const teamFits = (t) =>
    division === "mixed" || !division || !t.category || t.category === division;
  async function switchTour(id) {
    if (!id || String(id) === String(activeTour?.id)) return;
    try {
      await api(`/api/tournaments/${id}/active`, { method: "POST" });
      const t = tours.find((x) => String(x.id) === String(id));
      toast.ok(
        `Recording into ${t?.name || "tournament"}${TOUR_CAT[t?.category] ? ` (${TOUR_CAT[t.category]})` : ""}`,
      );
      window.dispatchEvent(new Event("active-tour"));
      loadStatus();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Live" />

      <Dialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Reset score?"
        description="คะแนนทุกทีมกลับเป็น 0 ทันที ย้อนกลับไม่ได้"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={doReset}>
              Reset
            </Button>
          </>
        }
      />

      {/* status */}
      <Card>
        <CardHeader>
          <CardTitle>Status</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            className={cn(
              "flex items-center gap-2 text-sm font-medium",
              health.color,
            )}
          >
            <span
              className={cn("inline-block size-2.5 rounded-full", health.dot)}
            />
            {health.text}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="Judge ID" value={status?.judgeId || "-"} />
            {live.judgeName && <Stat label="Judge" value={live.judgeName} />}
            <Stat label="Room" value={live.roomname || "-"} />
            <Stat
              label="State"
              value={live.state ? STATE_LABELS[live.state] || live.state : "-"}
            />
            <Stat label="Time" value={formatTime(live.gameTime)} />
            <Stat label="Battle ID" value={live.battleId || "-"} />
          </div>
          {status?.players?.length > 0 &&
            (() => {
              const missing = status.players.filter((p) => !p.registered);
              return (
                <div
                  className={cn(
                    "border-t border-border pt-3 text-sm",
                    missing.length ? "text-amber-400" : "text-emerald-400",
                  )}
                >
                  {missing.length ? (
                    <>
                      ⚠ Not registered ({missing.length}):{" "}
                      <span className="text-foreground">
                        {missing
                          .map((p) => p.name || `ID ${p.roleid}`)
                          .join(", ")}
                      </span>
                    </>
                  ) : (
                    <>✓ All {status.players.length} players registered</>
                  )}
                </div>
              );
            })()}
        </CardContent>
      </Card>

      {/* match setup: division → tournament, round, match number (set once per match) */}
      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle>Match setup</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* step 1: division (men / women / mixed), step 2: a tournament of that division.
                The active tournament decides where finished games are recorded. */}
            {tours.length > 0 && (
              <div className="space-y-3">
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">
                    1. Division
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(TOUR_CAT).map(([cat, label]) => {
                      const on = division === cat;
                      const n = tours.filter(
                        (t) => tourDivision(t) === cat,
                      ).length;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => pickDivision(cat)}
                          className={cn(
                            "rounded-lg border px-5 py-2 text-base font-bold transition-colors",
                            on
                              ? DIV_ON[cat]
                              : "border-border bg-card text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {on && "✓ "}
                          {label}
                          <span className="ml-1.5 text-xs font-normal opacity-70">
                            ({n})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                {division && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">
                      2. Tournament{" "}
                      {tourInDivision ? (
                        activeTour?.record ? (
                          <span className="text-emerald-400">● REC</span>
                        ) : (
                          <span>(stats off)</span>
                        )
                      ) : (
                        <span className="text-amber-400">
                          ⚠ ยังไม่ได้เลือกทัวร์ {TOUR_CAT[division]} —
                          ตอนนี้ยังบันทึกเข้า {activeTour?.name || "-"}
                        </span>
                      )}
                    </div>
                    {divTours.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        No {TOUR_CAT[division]} tournament yet — add one in
                        Tournaments
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {divTours.map((t) => {
                          const on = String(t.id) === String(activeTour?.id);
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => switchTour(t.id)}
                              title={t.name}
                              className={cn(
                                "flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors",
                                on
                                  ? DIV_ON[division]
                                  : "border-border bg-card text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {on && <span>✓</span>}
                              <span className="max-w-72 truncate">
                                {t.name}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="text-xs font-medium text-muted-foreground">
              {tours.length > 0 ? "3. " : ""}Round &amp; Match
            </div>
            <RoundSection
              toast={toast}
              scores={scores}
              resetScores={resetScoresQuiet}
            />
          </CardContent>
        </Card>
      )}
      {/* teams + series score: used all game long, so it sits right under the status */}
      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle>Score</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {[1, 2].map((side) => {
                const other = sel[side === 1 ? 2 : 1];
                const short = sel[side];
                const n = Number(scores[short]) || 0;
                return (
                  <div
                    key={side}
                    className={cn(
                      "rounded-lg border p-4",
                      side === 1 ? "border-blue-500/40" : "border-red-500/40",
                    )}
                  >
                    <h3
                      className={cn(
                        "mb-2 text-sm font-semibold",
                        side === 1 ? "text-blue-400" : "text-red-400",
                      )}
                    >
                      {SIDE_LABELS[side]} (camp {side})
                    </h3>
                    <Select
                      value={short}
                      onChange={(e) => changeSide(side, e.target.value)}
                    >
                      <option value="">— Auto (from players) —</option>
                      {regTeams
                        .filter((t) => teamFits(t) || t.short === short)
                        .map((t) => (
                          <option
                            key={t.short}
                            value={t.short}
                            disabled={t.short === other && t.short !== short}
                          >
                            {!teamFits(t) ? "⚠ " : ""}
                            {t.short} · {t.name}
                            {TOUR_CAT[t.category]
                              ? ` (${TOUR_CAT[t.category]})`
                              : ""}
                          </option>
                        ))}
                    </Select>
                    {(() => {
                      const t = regTeams.find((x) => x.short === short);
                      return t && !teamFits(t) ? (
                        <p className="mt-1.5 text-xs text-amber-400">
                          ⚠ {TOUR_CAT[t.category]} team, but division is{" "}
                          {TOUR_CAT[division]}
                        </p>
                      ) : null;
                    })()}
                    {(() => {
                      const logo = regTeams.find(
                        (x) => x.short === short,
                      )?.logo;
                      return logo ? (
                        <div
                          className="mt-2 flex justify-center cursor-pointer"
                          title="View logo"
                          onClick={() => setLogoPreview(localUrl(logo))}
                        >
                          <img
                            src={localUrl(logo)}
                            alt=""
                            className="h-14 max-w-full object-contain rounded hover:opacity-80 transition-opacity"
                          />
                        </div>
                      ) : null;
                    })()}
                    {short ? (
                      <div className="mt-3 flex items-center justify-center gap-4">
                        <Button
                          variant="outline"
                          size="icon"
                          className="size-14"
                          title="Series score −1"
                          onClick={() => setScore(short, n - 1)}
                        >
                          <Minus className="size-7" />
                        </Button>
                        <span className="w-14 text-center text-5xl font-extrabold tabular-nums">
                          {n}
                        </span>
                        <Button
                          variant="outline"
                          size="icon"
                          className="size-14"
                          title="Series score +1"
                          onClick={() => setScore(short, n + 1)}
                        >
                          <Plus className="size-7" />
                        </Button>
                      </div>
                    ) : (
                      <div className="mt-3 py-4 text-center text-sm text-muted-foreground">
                        Pick a team to score
                      </div>
                    )}
                    <div className="mt-2 text-center text-[11px] text-muted-foreground">
                      Keys {side === 1 ? "A / S" : "K / L"}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={swap}>
                <ArrowLeftRight /> Swap
              </Button>
              <Button variant="outline" onClick={clearSides}>
                Clear sides
              </Button>
              <span className="ml-auto">
                <Button variant="destructive" onClick={resetScores}>
                  Reset score
                </Button>
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* roster (collapsible) */}
      <RosterCard status={status} toast={toast} onChange={loadStatus} />

      {/* logo lightbox */}
      {logoPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => setLogoPreview(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-[90vw] p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={logoPreview}
              alt=""
              className="max-h-[80vh] max-w-[80vw] object-contain drop-shadow-2xl"
            />
            <button
              onClick={() => setLogoPreview(null)}
              className="absolute top-2 right-2 rounded-full bg-white/10 p-1.5 hover:bg-white/20 transition-colors"
            >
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
  if (!status || status._down)
    return {
      color: "text-destructive",
      dot: "bg-destructive",
      text: "⚠ ติดต่อ server ไม่ได้",
    };
  const age = live.updatedAt
    ? Math.round((Date.now() - live.updatedAt) / 1000)
    : null;
  if (live.error && (!live.updatedAt || live.errorAt > live.updatedAt))
    return live.updatedAt
      ? {
          color: "text-amber-400",
          dot: "bg-amber-400",
          text: "Using cached data — " + live.error,
        }
      : {
          color: "text-destructive",
          dot: "bg-destructive",
          text: "⚠ ดึงข้อมูลไม่ได้ — " + live.error,
        };
  if (age === null)
    return {
      color: "text-muted-foreground",
      dot: "bg-muted-foreground",
      text: "Waiting for game data…",
    };
  if (age > 10)
    return {
      color: "text-amber-400",
      dot: "bg-amber-400",
      text: `⚠ ไม่มีข้อมูลใหม่ ${age}s — เช็ค Judge ID / เน็ต`,
    };
  return {
    color: "text-emerald-400",
    dot: "bg-emerald-400",
    text: `Live · updated ${age}s ago`,
  };
}

// ---- Round & current game (rendered inside the matchup card) ----
function RoundSection({ toast, scores, resetScores }) {
  const [rounds, setRounds] = useState([]);
  const [roundId, setRoundId] = useState("");
  const [match, setMatch] = useState("");
  const [game, setGame] = useState("");
  const [caster, setCaster] = useState("");
  const [itemBuild, setItemBuild] = useState(false);
  const [ibBusy, setIbBusy] = useState(false);
  const savedCaster = useRef("");
  const init = useRef(false);
  const prevBo = useRef(null);

  // Game = games played + 1, but once a team has won the series it stays on the last game
  const bo = boForId(roundId);
  const vals = Object.values(scores || {}).map((v) => Number(v) || 0);
  const played = vals.reduce((a, v) => a + v, 0);
  const seriesOver = bo > 0 && Math.max(0, ...vals) >= Math.ceil(bo / 2);
  const autoGame = String(
    Math.max(
      1,
      seriesOver ? played : bo > 0 ? Math.min(played + 1, bo) : played + 1,
    ),
  );

  function boForId(id) {
    if (!id) return 0;
    const r = rounds.find((r) => String(r.id) === id);
    return r ? r.bo : 0;
  }

  async function load() {
    try {
      const { rounds: rr, current, caster: c, item_build: ib } = await api("/api/rounds");
      setRounds(rr);
      setItemBuild(!!ib);
      if (!init.current) {
        setCaster(c || "");
        savedCaster.current = c || "";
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
      toast.ok("Round changed — score reset");
    } else {
      toast.ok("Round changed");
    }
    prevBo.current = newBo;
    setRoundId(id);
    const g = boChanged ? "1" : autoGame;
    setGame(g);
    await saveRound(id, match, g);
  }

  async function toggleItemBuild() {
    setIbBusy(true);
    try {
      const r = await api("/api/item-build", { method: "POST", body: { on: !itemBuild } });
      setItemBuild(!!r.item_build);
      toast.ok(r.item_build ? "Item build ON" : "Item build OFF");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setIbBusy(false);
    }
  }

  async function saveCaster() {
    const c = caster.replace(/\s+/g, " ").trim();
    if (c === savedCaster.current) return;
    try {
      await api("/api/caster", { method: "POST", body: { caster: c } });
      savedCaster.current = c;
      setCaster(c);
      toast.ok(c ? "Casters saved" : "Casters cleared");
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function saveRound(rid, m, g) {
    try {
      await api("/api/round", {
        method: "POST",
        body: { round_id: rid || null, match: m, game: g },
      });
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          variant={!roundId ? "default" : "outline"}
          size="sm"
          onClick={() => selectRound("")}
        >
          None
        </Button>
        {rounds.map((r) => (
          <Button
            key={r.id}
            variant={String(r.id) === roundId ? "default" : "outline"}
            size="sm"
            onClick={() => selectRound(String(r.id))}
          >
            {r.name}
            {BO_LABEL[r.bo] ? ` · ${BO_LABEL[r.bo]}` : ""}
          </Button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex h-10 items-center overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
          <span className="flex h-full items-center border-r border-input bg-secondary px-3 text-sm font-semibold">
            Match
          </span>
          <input
            value={match}
            maxLength={2}
            inputMode="numeric"
            placeholder="1–99"
            title="Match 1–99"
            onChange={(e) => setMatch(cleanMatch(e.target.value))}
            onBlur={() => saveRound(roundId, match, game)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className="h-full w-full bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div
          className="flex h-10 items-center overflow-hidden rounded-md border border-input bg-background opacity-70"
          title="Counted from the score"
        >
          <span className="flex h-full items-center border-r border-input bg-secondary px-3 text-sm font-semibold">
            Game
          </span>
          <span className="px-3 text-sm">
            {autoGame}
            {bo > 0 ? ` / ${bo}` : ""}{" "}
            {seriesOver ? (
              <span className="text-xs font-semibold text-emerald-400">
                · Series over
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">(auto)</span>
            )}
          </span>
        </div>
      </div>
      {/* casters' names for the Winter Clash in-game HUD ("CASTER ..."); empty hides the bar */}
      <div className="flex h-10 items-center overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
        <span className="flex h-full items-center border-r border-input bg-secondary px-3 text-sm font-semibold">
          Casters
        </span>
        <input
          value={caster}
          maxLength={60}
          placeholder="e.g. NO, MOLOGO (empty = hide)"
          title="Shown on the in-game HUD as CASTER ..."
          onChange={(e) => setCaster(e.target.value)}
          onBlur={saveCaster}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          className="h-full w-full bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      {/* shows / hides the ITEM BUILD panel on the Winter Clash in-game HUD */}
      <div className="flex items-center justify-between gap-3 rounded-md border border-input bg-background px-3 py-2">
        <div className="text-sm">
          <span className="font-semibold">Item build</span>
          <span className="ml-2 text-xs text-muted-foreground">panel on the in-game HUD (Winter Clash)</span>
        </div>
        <Button
          size="sm"
          disabled={ibBusy}
          variant={itemBuild ? "default" : "outline"}
          onClick={toggleItemBuild}
          className="min-w-24 font-bold"
        >
          {itemBuild ? "ON · Hide" : "OFF · Show"}
        </Button>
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
    const handler = (e) => {
      if (e.key === "Escape") setPreview(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [preview]);
  const photoInput = useRef(null);
  const uploadFor = useRef(null);
  const pic = useImageChange({ onError: (m) => toast.error(m) }); // preview first, saved only on Save
  const players = status?.players || [];
  const lanes = status?.lanes || [];
  const teams = status?.teams || {};

  async function saveLane(roleid, lane) {
    try {
      await api(`/api/players/${roleid}`, { method: "POST", body: { lane } });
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
  function onPhoto(e) {
    const roleid = uploadFor.current;
    if (!roleid) return;
    const p = players.find((x) => String(x.roleid) === String(roleid));
    pic.pick(e.target.files[0], {
      title: `Change ${p?.name || "player"}'s photo?`,
      before: p?.photo || null,
      shape: "photo",
      save: async (image) => {
        await api(`/api/players/${roleid}/photo`, { method: "POST", body: { image } });
        toast.ok("Photo saved");
        onChange();
      },
    });
  }

  return (
    <Card>
      <button
        type="button"
        className="flex w-full items-center justify-between px-6 py-4"
        onClick={() => setExpanded(!expanded)}
      >
        <span className="text-lg font-semibold">
          Players in room ({players.length})
        </span>
        <span
          className={cn(
            "text-muted-foreground transition-transform",
            expanded && "rotate-180",
          )}
        >
          ▼
        </span>
      </button>
      {expanded && (
        <CardContent className="space-y-4 pt-0">
          {players.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No players yet — waiting for the game
            </p>
          ) : (
            <div className="space-y-5">
              {[1, 2].map((campid) => (
                <div key={campid}>
                  <h3
                    className={cn(
                      "mb-3 text-sm font-semibold",
                      campid === 1 ? "text-blue-400" : "text-red-400",
                    )}
                  >
                    {SIDE_LABELS[campid]}
                    {teams?.[campid]?.name ? " · " + teams[campid].name : ""}
                  </h3>
                  <div className="grid grid-cols-5 gap-2">
                    {players
                      .filter((p) => p.campid === campid)
                      .sort((a, b) => {
                        const ai = LANE_ORDER.indexOf(a.lane);
                        const bi = LANE_ORDER.indexOf(b.lane);
                        if (ai === -1 && bi === -1)
                          return (a.pos || 0) - (b.pos || 0);
                        if (ai === -1) return 1;
                        if (bi === -1) return -1;
                        return ai - bi;
                      })
                      .map((p) => {
                        const photoSrc = p.photo
                          ? localUrl(p.photo)
                          : "/images/players/_default.png";
                        return (
                          <div
                            key={p.roleid}
                            className="flex flex-col rounded-xl border border-border bg-card overflow-hidden shadow-sm"
                          >
                            {/* Photo — click to preview, upload button in corner */}
                            <div
                              className="relative group cursor-pointer"
                              onClick={() =>
                                p.photo && setPreview(localUrl(p.photo))
                              }
                            >
                              <div className="aspect-[3/4] overflow-hidden bg-secondary">
                                <img
                                  src={photoSrc}
                                  alt=""
                                  className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                                />
                              </div>

                              {/* Hover overlay */}
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-1.5">
                                <div className="flex justify-end">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      pickPhoto(p.roleid);
                                    }}
                                    className="rounded bg-black/60 p-1 hover:bg-black/80 transition-colors"
                                    title="Upload photo"
                                  >
                                    <Upload className="size-3 text-white" />
                                  </button>
                                </div>
                                {p.photo && (
                                  <div className="text-center text-[10px] text-white/80 font-medium">
                                    View
                                  </div>
                                )}
                              </div>
                              {/* Lane icon */}
                              {p.lane && (
                                <img
                                  src={`/images/lanes/${p.lane}.png`}
                                  alt={p.lane}
                                  className="absolute top-1.5 left-1.5 size-5 drop-shadow-lg"
                                />
                              )}
                              {/* Registered badge */}
                              {p.registered && (
                                <span className="absolute bottom-1.5 right-1.5 rounded bg-emerald-600/90 px-1 py-0.5 text-[8px] font-bold text-white leading-none">
                                  {p.team || "✓"}
                                </span>
                              )}
                            </div>
                            {/* Info */}
                            <div className="px-2 py-1.5 space-y-1.5">
                              <div className="truncate text-xs font-semibold text-center text-foreground">
                                {p.name || `ID ${p.roleid}`}
                              </div>
                              <div className="flex justify-center">
                                <CopyId id={p.roleid} className="text-[10px]" />
                              </div>
                              <Select
                                value={p.lane || ""}
                                onChange={(e) =>
                                  saveLane(p.roleid, e.target.value)
                                }
                                searchable={false}
                                className="h-7 gap-1 rounded-md bg-muted px-2 text-xs shadow-none"
                              >
                                <option value="">— Lane —</option>
                                {LANE_ORDER.map((l) => (
                                  <option key={l} value={l}>
                                    <img
                                      src={`/images/lanes/${l}.png`}
                                      alt=""
                                      className="mr-1.5 inline-block size-4 align-[-3px]"
                                    />
                                    {LANE_LABELS[l] || l}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              ))}
            </div>
          )}
          <input
            ref={photoInput}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            onChange={onPhoto}
          />
          <ImageChangeDialog pic={pic} />
          {/* Lightbox */}
          {preview && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
              onClick={() => setPreview(null)}
            >
              <div
                className="relative max-h-[90vh] max-w-[90vw]"
                onClick={(e) => e.stopPropagation()}
              >
                <img
                  src={preview}
                  alt=""
                  className="max-h-[85vh] max-w-[85vw] rounded-xl object-contain shadow-2xl"
                />
                <button
                  onClick={() => setPreview(null)}
                  className="absolute -top-3 -right-3 rounded-full bg-white/10 p-1.5 hover:bg-white/20 transition-colors"
                >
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
