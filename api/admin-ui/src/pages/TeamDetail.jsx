import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { ArrowLeft, Eye, Upload, ImageOff, Pencil, Trash2, Plus, X, UserPlus, Users, Shield, Download, FileUp } from "lucide-react";
import { api, readFileAsDataUrl } from "@/lib/api";
import { localUrl, cn } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { CopyId } from "@/components/CopyId";
import { useImageChange, ImageChangeDialog } from "@/components/ImageChange";

const LANE_LABELS = { exp: "EXP", jungle: "Jungle", mid: "Mid", roam: "Roam", gold: "Gold" };
const LANE_COLORS = { exp: "bg-orange-500/15 text-orange-400 border-orange-500/30", jungle: "bg-green-500/15 text-green-400 border-green-500/30", mid: "bg-blue-500/15 text-blue-400 border-blue-500/30", roam: "bg-purple-500/15 text-purple-400 border-purple-500/30", gold: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30" };
const LANE_ORDER = ["exp", "jungle", "mid", "roam", "gold"];
const DIVISIONS = [
  { key: "men", label: "Men", on: "border-sky-500 bg-sky-500 text-white", soft: "border-sky-500/40 bg-sky-500/10 text-sky-400" },
  { key: "women", label: "Women", on: "border-pink-500 bg-pink-500 text-white", soft: "border-pink-500/40 bg-pink-500/10 text-pink-400" },
];
const EMPTY_PLAYER = { game_id: "", name: "", lane: "", sub: false, editing: false, photoFile: null };
// A starter has a lane and isn't marked sub; anyone else (with or without a lane) is a sub
const isSub = (p) => !!p.sub || !p.lane;

export default function TeamDetail() {
  const teamId = Number(useParams().id);
  const navigate = useNavigate();
  const toast = useToast();
  // logo / photo changes: preview first, saved only on Save
  const pic = useImageChange({ onError: (m) => toast.error(m) });
  const [viewLogo, setViewLogo] = useState(false); // the current logo, big, with Upload / Remove
  const chooseLogo = () => { logoInput.current.value = ""; logoInput.current.click(); };

  const [team, setTeam] = useState(null);
  const [players, setPlayers] = useState([]);
  const [notFound, setNotFound] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", short: "", category: "" });
  const [confirmDeleteTeam, setConfirmDeleteTeam] = useState(false);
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
        game_id: newId, name: pf.name, team_id: teamId, lane: pf.lane, sub: pf.sub || !pf.lane,
        mode: pf.editing && !idChanged ? "update" : "create",
        old_game_id: pf.editing ? oldId : undefined
      } });
      if (idChanged) await api(`/api/registry/players/${oldId}`, { method: "DELETE" });
      if (pf.photoFile) {
        const dataUrl = await readFileAsDataUrl(pf.photoFile);
        await api(`/api/players/${p.game_id}/photo`, { method: "POST", body: { image: dataUrl } });
      }
      toast.ok(`Saved ${p.name || "Game ID " + p.game_id}`);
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
      toast.ok("Player deleted");
      load();
    } catch (err) { toast.error(err.message); }
  }

  function pickPhoto(gameId) {
    uploadFor.current = gameId;
    photoInput.current.value = "";
    photoInput.current.click();
  }

  function onPhoto(e) {
    const gameId = uploadFor.current;
    if (!gameId) return;
    const p = players.find((x) => x.game_id === gameId);
    pic.pick(e.target.files[0], {
      title: `Change ${p?.name || "player"}'s photo?`, before: p?.photo || null, shape: "photo",
      save: async (image) => {
        await api(`/api/players/${gameId}/photo`, { method: "POST", body: { image } });
        toast.ok("Photo saved");
        load();
      },
    });
  }

  function onLogo(e) {
    pic.pick(e.target.files[0], {
      title: `Change ${team?.short || team?.name || "the team"}'s logo?`, before: team?.logo || null, shape: "logo",
      save: async (image) => {
        await api(`/api/registry/teams/${teamId}/logo`, { method: "POST", body: { image } });
        toast.ok("Logo saved");
        load();
      },
    });
  }

  function removeLogo() {
    pic.remove({
      title: `Remove ${team?.short || team?.name || "the team"}'s logo?`, before: team?.logo || null, shape: "logo",
      save: async () => {
        await api(`/api/registry/teams/${teamId}/logo`, { method: "DELETE" });
        toast.ok("Logo removed");
        load();
      },
    });
  }

  function downloadTemplate() {
    const a = document.createElement("a");
    a.href = `/api/registry/teams/${teamId}/template.xlsx`; // Excel, with Lane / Role drop-downs
    a.download = `${team?.short || teamId}-players.xlsx`;
    a.click();
  }

  async function onImportFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = "";
    try {
      if (/\.xls$/i.test(file.name)) return toast.error("Old .xls files can't be read: save it as .xlsx or .csv");
      if (/\.xlsx$/i.test(file.name)) { // the server reads Excel files
        const bytes = new Uint8Array(await file.arrayBuffer());
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return showImport(await api(`/api/registry/teams/${teamId}/import`, { method: "POST", body: { xlsx: btoa(bin) } }));
      }
      const text = await file.text();
      const lines = text.replace(/^﻿/, "").split(/\r?\n/).map(l => l.trim()).filter(l => l.replace(/[,"\s]/g, ""));
      function parseCSVLine(line) {
        const cols = []; let cur = "", inQ = false;
        for (let i = 0; i < line.length; i++) {
          const c = line[i];
          if (inQ) { if (c === '"' && line[i+1] === '"') { cur += '"'; i++; } else if (c === '"') inQ = false; else cur += c; }
          else { if (c === '"') inQ = true; else if (c === ',') { cols.push(cur); cur = ""; } else cur += c; }
        }
        cols.push(cur); return cols;
      }
      // columns by header name (game_id, name, lane, role); without a header: game_id, name, lane, role
      const head = parseCSVLine(lines[0] || "").map(h => h.toLowerCase().replace(/[\s_]/g, ""));
      const hasHead = head.includes("gameid");
      const col = (names, fallback) => { const i = head.findIndex(h => names.includes(h)); return hasHead ? i : fallback; };
      const ix = { game_id: col(["gameid"], 0), name: col(["name"], 1), lane: col(["lane"], 2), role: col(["role", "sub"], 3) };
      const players = lines.slice(hasHead ? 1 : 0).map(line => {
        const cols = parseCSVLine(line);
        const get = k => (ix[k] >= 0 ? (cols[ix[k]] || "") : "").trim();
        return { game_id: get("game_id"), name: get("name"), lane: get("lane"), role: get("role") };
      }).filter(p => p.game_id);
      if (!players.length) return toast.error("No players found in the file");
      showImport(await api(`/api/registry/teams/${teamId}/import`, { method: "POST", body: { players } }));
    } catch (err) { toast.error(err.message); }
  }

  function showImport(result) {
    if (result.errors?.length) toast.error(result.errors.join(" | "));
    if (result.imported > 0) { toast.ok(`Imported ${result.imported} players`); load(); }
  }

  async function saveEdit() {
    try {
      await api("/api/registry/teams", { method: "POST", body: { id: teamId, name: editForm.name, short: editForm.short, category: editForm.category } });
      toast.ok("Team saved");
      setEditOpen(false);
      load();
    } catch (err) { toast.error(err.message); }
  }

  // Make a player the starter of a lane (the one there before becomes a sub, keeping the lane);
  // gameId "" moves the current starter to the subs
  async function assignLane(gameId, lane) {
    try {
      await api(`/api/registry/teams/${teamId}/lineup`, { method: "POST", body: { lane, game_id: gameId || null } });
      setSelectingLane(null);
      load();
    } catch (err) { toast.error(err.message); }
  }

  async function deleteTeam() {
    setConfirmDeleteTeam(false);
    try {
      await api(`/api/registry/teams/${teamId}`, { method: "DELETE" });
      navigate("/teams");
    } catch (err) { toast.error(err.message); }
  }

  if (notFound)
    return (
      <div className="space-y-4">
        <BackLink />
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Team not found (it may have been deleted)</CardContent></Card>
      </div>
    );
  if (!team) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const starters = LANE_ORDER.map(lane => {
    const p = players.find(pl => !isSub(pl) && pl.lane === lane);
    return { lane, player: p || null };
  });
  const subs = players.filter(p => !starters.some(s => s.player === p));
  // Starters in lane order, then subs (by their lane, then name)
  const laneRank = (p) => (LANE_ORDER.indexOf(p.lane) + 1) || 99;
  const sortedPlayers = [...players].sort((a, b) =>
    Number(subs.includes(a)) - Number(subs.includes(b)) || laneRank(a) - laneRank(b) || (a.name || "").localeCompare(b.name || ""));
  // starter of the lane the add/edit form puts this player in, if it isn't them
  const laneStarter = (lane, exceptId) => {
    const p = starters.find(s => s.lane === lane)?.player;
    return p && p.game_id !== exceptId ? p : null;
  };
  const formClash = !pf.sub && pf.lane ? laneStarter(pf.lane, pf._origId) : null;
  // editing a starter into a taken lane swaps them; otherwise the one there moves to the subs
  const formOrig = pf.editing ? players.find(p => p.game_id === pf._origId) : null;
  const formSwapTo = formClash && formOrig && !isSub(formOrig) && formOrig.lane !== pf.lane ? formOrig.lane : "";

  return (
    <div className="space-y-6">
      <BackLink />

      {/* ===== TEAM HEADER ===== */}
      <Card className="overflow-hidden">
        <div className="relative bg-gradient-to-r from-card to-secondary/30 p-6">
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => (team.logo ? setViewLogo(true) : chooseLogo())}
              className="group relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-border bg-background shadow-lg transition-all hover:border-primary"
              title={team.logo ? "View / change logo" : "Upload logo"}
            >
              {team.logo
                ? <img src={localUrl(team.logo)} alt="" className="size-full object-contain" />
                : <ImageOff className="size-7 text-muted-foreground" />
              }
              <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                {team.logo ? <Eye className="size-5 text-white" /> : <Upload className="size-5 text-white" />}
              </div>
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold tracking-tight">{team.name}</h1>
              <p className="mt-0.5 flex items-center gap-2 text-sm text-muted-foreground">
                {team.short}
                {DIVISIONS.find((d) => d.key === team.category)
                  ? <span className={cn("rounded border px-1.5 py-0.5 text-[11px] font-semibold", DIVISIONS.find((d) => d.key === team.category).soft)}>{DIVISIONS.find((d) => d.key === team.category).label}</span>
                  : <span className="text-xs text-amber-400">⚠ No division</span>}
              </p>
              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <Users className="size-3.5" />
                <span>{players.length} players</span>
                <span className="text-border">·</span>
                <span>Starters {players.filter(p => !isSub(p)).length}/5</span>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="icon" onClick={() => { setEditForm({ name: team.name, short: team.short, category: team.category || "" }); setEditOpen(true); }} title="Edit team"><Pencil className="size-4" /></Button>
              {team.logo && <a href={`/api/registry/teams/${teamId}/logo.png`} download className={buttonVariants({ variant: "outline", size: "icon" })} title="Download logo"><Download className="size-4" /></a>}
              {team.logo && <Button variant="outline" size="icon" onClick={removeLogo} title="Remove logo"><ImageOff className="size-4" /></Button>}
              <Button variant="outline" size="icon" onClick={() => setConfirmDeleteTeam(true)} title="Delete team" className="hover:border-destructive hover:text-destructive"><Trash2 className="size-4" /></Button>
            </div>
          </div>
        </div>
        <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onLogo} />
        <ImageChangeDialog pic={pic} />
        <Dialog open={viewLogo} onClose={() => setViewLogo(false)} title={`${team.short || team.name} logo`} className="max-w-md"
          description="The logo as the overlays use it. Upload a new one to see it next to this one before saving."
          footer={<>
            <Button variant="outline" className="mr-auto text-destructive hover:text-destructive" onClick={() => { setViewLogo(false); removeLogo(); }}><ImageOff className="size-4" /> Remove</Button>
            <Button variant="outline" onClick={() => setViewLogo(false)}>Close</Button>
            <a href={`/api/registry/teams/${teamId}/logo.png`} download className={buttonVariants({ variant: "outline" })}><Download className="size-4" /> Download</a>
            <Button onClick={() => { setViewLogo(false); chooseLogo(); }}><Upload className="size-4" /> Upload new logo</Button>
          </>}>
          {team.logo && (
            <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border border-border bg-[repeating-conic-gradient(#2a2f3a_0%_25%,#1c2029_0%_50%)] bg-[length:20px_20px]">
              <img src={localUrl(team.logo)} alt="" className="size-full object-contain p-4" />
            </div>
          )}
        </Dialog>
        <input ref={importInput} type="file" accept=".xlsx,.csv,text/csv" hidden onChange={onImportFile} />
      </Card>

      {/* ===== LINEUP - ตัวจริง ===== */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Shield className="size-5 text-primary" />
            <CardTitle>Starters</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          {players.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">No players yet — add them below</p>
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
                        <span className="max-w-full truncate text-sm font-medium leading-tight">{player.name || "(no name)"}</span>
                        {player.game_id && <CopyId id={player.game_id} inButton className="text-xs font-semibold text-foreground/80" />}
                      </>
                    ) : (
                      <>
                        <div className="flex size-12 items-center justify-center rounded-full border-2 border-dashed border-border bg-background">
                          <Plus className="size-4 text-muted-foreground" />
                        </div>
                        <span className="text-xs text-muted-foreground">Pick</span>
                      </>
                    )}
                  </button>
                ))}
              </div>
              {selectingLane && (
                <div className="mt-3 rounded-xl border border-primary/30 bg-primary/5 p-3 animate-in fade-in slide-in-from-top-1">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-sm font-medium">Player for <span className={`inline-flex rounded-full border px-2 py-px text-[10px] font-semibold ${LANE_COLORS[selectingLane]}`}>{LANE_LABELS[selectingLane]}</span></p>
                    <Button variant="ghost" size="icon" className="size-6" onClick={() => setSelectingLane(null)}><X className="size-3.5" /></Button>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-3">
                    {sortedPlayers.map(p => {
                      const here = !isSub(p) && p.lane === selectingLane;
                      return (
                        <button key={p.game_id} type="button" onClick={() => assignLane(p.game_id, selectingLane)} className={cn("flex items-center gap-2.5 rounded-lg border p-2 text-left text-sm transition-colors", here ? "border-primary bg-primary/10 font-medium" : "border-border hover:bg-secondary")}>
                          <img src={p.photo ? localUrl(p.photo) : "/images/players/_default.png"} alt="" className="size-8 shrink-0 rounded-full object-cover" />
                          <span className="min-w-0 truncate">{p.name || "(no name)"}</span>
                          <span className="ml-auto flex shrink-0 items-center gap-1">
                            {subs.includes(p) && <span className="rounded-full border border-border px-1.5 py-px text-[9px] font-semibold text-muted-foreground">SUB</span>}
                            {p.lane && !here && <span className={`inline-flex rounded-full border px-1.5 py-px text-[9px] font-semibold ${LANE_COLORS[p.lane]}`}>{LANE_LABELS[p.lane]}</span>}
                            {here && <span className="text-[10px] text-primary">✓</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {laneStarter(selectingLane) && (
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      A starter from another lane swaps with {laneStarter(selectingLane).name || laneStarter(selectingLane).game_id}; a sub takes the place and {laneStarter(selectingLane).name || laneStarter(selectingLane).game_id} moves to subs
                    </p>
                  )}
                  {starters.find(s => s.lane === selectingLane)?.player && (
                    <button type="button" onClick={() => assignLane("", selectingLane)} className="mt-2 text-xs text-destructive hover:underline">Move to subs</button>
                  )}
                </div>
              )}
            </>
          )}
          {subs.length > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              Subs: {subs.map(p => (p.name || p.game_id) + (p.lane ? ` (${LANE_LABELS[p.lane]})` : "")).join(", ")}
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
              <CardTitle>Players</CardTitle>
              <Badge variant="outline" className="ml-1">{players.length}</Badge>
            </div>
            <div className="flex gap-1.5">
              <Button size="sm" variant="outline" onClick={downloadTemplate} title="Download the Excel template (Lane / Role drop-downs)">
                <Download className="size-4" /><span className="hidden sm:inline ml-1.5">Template</span>
              </Button>
              <Button size="sm" variant="outline" onClick={() => importInput.current.click()} title="Import from CSV">
                <FileUp className="size-4" /><span className="hidden sm:inline ml-1.5">Import</span>
              </Button>
              <Button size="sm" onClick={() => { setPf(EMPTY_PLAYER); setAddOpen(!addOpen); }}>
                {addOpen ? <><X className="size-4" /> Close</> : <><UserPlus className="size-4" /> Add player</>}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Add / Edit form */}
          {(addOpen || pf.editing) && (
            <form onSubmit={savePlayer} className="rounded-xl border border-primary/30 bg-primary/5 p-4">
              <p className="mb-3 text-sm font-semibold">{pf.editing ? "Edit player" : "Add player"}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">Game ID</Label>
                  <Input value={pf.game_id} inputMode="numeric" maxLength={20} placeholder="e.g. 71278562"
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
                  <Label className="text-xs">In-game name <span className="text-muted-foreground">(auto-filled if in a game)</span></Label>
                  <Input value={pf.name} maxLength={40} placeholder="e.g. Kairi" onChange={(e) => setPf({ ...pf, name: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Lane</Label>
                  <Select value={pf.lane} onChange={(e) => {
                    const lane = e.target.value;
                    // adding: start in a free lane, else join the subs (pick Starter to take the lane)
                    setPf(pf.editing ? { ...pf, lane } : { ...pf, lane, sub: !!laneStarter(lane) });
                  }}>
                    <option value="">— No lane —</option>
                    {LANE_ORDER.map((l) => <option key={l} value={l}>{LANE_LABELS[l]}</option>)}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Role</Label>
                  <div className="flex h-9 rounded-md border border-input bg-background p-0.5">
                    {[{ sub: false, label: "Starter" }, { sub: true, label: "Sub" }].map((r) => {
                      const on = (pf.sub || !pf.lane) === r.sub;
                      return (
                        <button key={r.label} type="button" disabled={!pf.lane && !r.sub}
                          onClick={() => setPf({ ...pf, sub: r.sub })}
                          className={cn("flex-1 rounded px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                            on ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                          {r.label}
                        </button>
                      );
                    })}
                  </div>
                  {!pf.lane && <p className="text-[11px] text-muted-foreground">Pick a lane to make this player a starter</p>}
                  {formClash && (
                    <p className="text-[11px] text-amber-400">
                      {formClash.name || formClash.game_id} starts at {LANE_LABELS[pf.lane]} now and will
                      {formSwapTo ? ` move to ${LANE_LABELS[formSwapTo]} (swap)` : " move to subs"}
                    </p>
                  )}
                  {!pf.editing && pf.sub && pf.lane && laneStarter(pf.lane) && (
                    <p className="text-[11px] text-muted-foreground">{LANE_LABELS[pf.lane]} has a starter ({laneStarter(pf.lane).name || laneStarter(pf.lane).game_id}), so this player joins the subs</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Photo</Label>
                  <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-3 text-sm transition-colors hover:bg-accent">
                    <Upload className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate text-muted-foreground">{pf.photoFile ? pf.photoFile.name : "Choose image…"}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files[0]; if (f && f.size > 10*1024*1024) { toast.error("File too large (max 10 MB)"); return; } setPf({ ...pf, photoFile: f || null }); }} />
                  </label>
                </div>
              </div>
              <div className="mt-4 flex gap-2">
                <Button type="submit">{pf.editing ? "Save" : <><Plus className="size-4" /> Add player</>}</Button>
                <Button type="button" variant="outline" onClick={() => { setPf(EMPTY_PLAYER); setAddOpen(false); }}>Cancel</Button>
              </div>
            </form>
          )}

          {/* Player list */}
          {players.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No players yet — click "Add player"</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {sortedPlayers.map((p) => (
                <div key={p.game_id} className="group flex items-center gap-3 rounded-xl border border-border p-3 transition-colors hover:bg-secondary/40">
                  <button type="button" onClick={() => pickPhoto(p.game_id)} className="relative w-12 h-24 shrink-0 overflow-hidden rounded-xl border border-border bg-secondary" title={p.photo ? "Change photo" : "Upload photo"}>
                    <img src={p.photo ? localUrl(p.photo) : "/images/players/_default.png"} alt="" className="size-full object-cover object-top" />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                      <Upload className="size-4 text-white" />
                    </div>
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{p.name || "(no name)"}</span>
                      {p.lane && <span className={`inline-flex rounded-full border px-2 py-px text-[10px] font-semibold ${LANE_COLORS[p.lane]}`}>{LANE_LABELS[p.lane]}</span>}
                      {subs.includes(p) && <span className="inline-flex rounded-full border border-border px-2 py-px text-[10px] font-semibold text-muted-foreground">SUB</span>}
                      {p.in_room && <Badge variant="success" className="text-[10px]">LIVE</Badge>}
                    </div>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">ID <CopyId id={p.game_id} /></p>
                  </div>
                  <div className="flex gap-1 opacity-50 transition-opacity group-hover:opacity-100">
                    <Button variant="ghost" size="icon" className="size-8" onClick={() => { setPf({ game_id: p.game_id, _origId: p.game_id, name: p.name || "", lane: p.lane || "", sub: subs.includes(p), editing: true, photoFile: null }); setAddOpen(true); }} title="Edit"><Pencil className="size-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="size-8 hover:text-destructive" onClick={() => removePlayer(p)} title="Delete"><Trash2 className="size-3.5" /></Button>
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
        title="Delete player?"
        description={`${deleteTarget?.name || deleteTarget?.game_id} จะถูกลบพร้อมรูป ย้อนกลับไม่ได้`}
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={doDeletePlayer}>Delete</Button>
          </>
        }
      />

      {/* Delete team dialog */}
      <Dialog
        open={confirmDeleteTeam}
        onClose={() => setConfirmDeleteTeam(false)}
        title={`Delete ${team.name}?`}
        description="นักแข่งของทีมนี้ยังอยู่ แต่จะไม่มีทีม"
        footer={<><Button variant="outline" onClick={() => setConfirmDeleteTeam(false)}>Cancel</Button><Button variant="destructive" onClick={deleteTeam}>Delete team</Button></>}
      />

      {/* Edit team dialog */}
      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit team"
        footer={<><Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button><Button onClick={saveEdit}>Save</Button></>}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Team name</Label>
            <Input value={editForm.name} maxLength={40} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Short name</Label>
            <Input value={editForm.short} maxLength={12} onChange={(e) => setEditForm({ ...editForm, short: e.target.value.toUpperCase() })} />
          </div>
          <div className="space-y-1.5">
            <Label>Division</Label>
            <div className="grid grid-cols-2 gap-2">
              {DIVISIONS.map((d) => (
                <button key={d.key} type="button" onClick={() => setEditForm({ ...editForm, category: d.key })}
                  className={cn("h-10 rounded-md border text-sm font-semibold transition-colors", editForm.category === d.key ? d.on : "border-border text-muted-foreground hover:text-foreground")}>
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function BackLink() {
  return (
    <Link to="/teams" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary">
      <ArrowLeft className="size-4" /> Teams
    </Link>
  );
}
