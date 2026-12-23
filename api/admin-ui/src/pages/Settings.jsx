import { useEffect, useState } from "react";
import { UserPlus, KeyRound, Trash2, ShieldAlert, Copy, ExternalLink } from "lucide-react";
import { api } from "@/lib/api";
import { useMe, useCanEdit } from "@/lib/useMe";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";

// users.created_at is stored as UTC ("YYYY-MM-DD HH:MM:SS"); show it in Laos time
const fmtLaos = (utc) => {
  const d = new Date(String(utc || "").replace(" ", "T") + "Z");
  return isNaN(d) ? utc || "-" : d.toLocaleString("en-GB", { timeZone: "Asia/Vientiane", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
};

const VMIX_LINKS = [
  {
    title: "JSON",
    badge: "default",
    hint: "Raw data — add as a vMix Data Source",
    items: [
      ["In-game", "/vmix-data"],
      ["Post-game", "/postdata"],
      ["Winner + MVP", "/win_mvp"],
      ["Draft (by slot)", "/draftv2"],
    ],
  },
  {
    title: "Overlay",
    badge: "secondary",
    hint: "Add as a vMix Web Browser input",
    items: [
      ["Draft overlay", "/draft-overlay"],
      ["Draft overlay v2", "/draft-overlay-v2"],
      ["End-match", "/endmatch-overlay"],
      ["Player of the Game", "/mvp-overlay"],
      ["In-game HUD", "/ingame-hud"],
      ["Jungle intro", "/jungle-intro"],
      ["In-game events", "/event-overlay"],
    ],
  },
  {
    title: "Demo",
    badge: "outline",
    hint: "Overlays with fake data, to check the design without a game",
    collapsed: true,
    items: [
      ["Draft overlay", "/draft-overlay?demo=1"],
      ["Draft overlay v2", "/draft-overlay-v2?demo=1"],
      ["End-match", "/endmatch-overlay?demo=1"],
      ["In-game HUD", "/ingame-hud?demo=1"],
      ["Jungle intro", "/jungle-intro?demo=1"],
    ],
  },
];

function LinkRow({ label, url, toast }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.ok("Link copied");
    } catch {
      toast.error("Copy failed");
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 pl-1">
      <span className="w-40 text-muted-foreground">{label}</span>
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-0.5 font-mono text-xs text-primary hover:underline"
      >
        {url}
        <ExternalLink className="size-3" />
      </a>
      <button type="button" onClick={copy} title="Copy" className="text-muted-foreground hover:text-foreground">
        <Copy className="size-3.5" />
      </button>
    </div>
  );
}

// Each event with a design of its own (public/events/<event>/): its overlay links, and an on/off switch.
// An event that is off shows an empty, see-through page at all its links (vMix inputs left on it show
// nothing); open pages follow within ~15 s, both ways.
function EventsCard({ toast, canSwitch, origin }) {
  const [events, setEvents] = useState(null);
  const [demoFor, setDemoFor] = useState(null);
  async function load() {
    try { setEvents((await api("/api/events")).events); } catch (err) { toast.error(err.message); }
  }
  useEffect(() => { load(); }, []);
  async function toggle(ev, on) {
    try {
      await api(`/api/events/${ev.slug}`, { method: "POST", body: { on } });
      toast.ok(`${ev.name}: ${on ? "on" : "off"}`);
      load();
    } catch (err) { toast.error(err.message); }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Events</CardTitle>
        <p className="text-xs text-muted-foreground">Overlays made for one event. Switch off the events you no longer use: their links then show an empty page.</p>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        {events === null && <p className="text-muted-foreground">Loading…</p>}
        {events?.length === 0 && <p className="text-muted-foreground">No events yet.</p>}
        {events?.map((ev) => (
          <div key={ev.slug} className="space-y-2">
            <div className="flex items-center gap-2">
              {canSwitch
                ? <Switch checked={ev.on} onCheckedChange={(v) => toggle(ev, v)} />
                : <Badge variant={ev.on ? "default" : "outline"}>{ev.on ? "On" : "Off"}</Badge>}
              <span className="font-medium">{ev.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{ev.slug}</span>
              {ev.pages.some((p) => p.demo) && (
                <button type="button" onClick={() => setDemoFor(demoFor === ev.slug ? null : ev.slug)} className="ml-auto text-xs text-primary hover:underline">
                  {demoFor === ev.slug ? "Hide demo" : "Demo"}
                </button>
              )}
            </div>
            <div className={ev.on ? "space-y-2" : "space-y-2 opacity-50"}>
              {ev.pages.map((p) => <LinkRow key={p.url} label={p.label} url={origin + p.url} toast={toast} />)}
              {demoFor === ev.slug && ev.pages.filter((p) => p.demo).map((p) => (
                <LinkRow key={p.demo} label={`${p.label} (demo)`} url={origin + p.demo} toast={toast} />
              ))}
            </div>
            {!ev.on && <p className="pl-1 text-xs text-muted-foreground">Off: these links show an empty page.</p>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export default function Settings() {
  const { me, auth, ready } = useMe();
  const canEdit = useCanEdit();
  const toast = useToast();
  const isLive = !auth || me?.role === "live";
  const origin = window.location.origin;

  const [users, setUsers] = useState([]);
  const [uName, setUName] = useState("");
  const [uPass, setUPass] = useState("");
  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [pwFor, setPwFor] = useState(null); // user getting a new password
  const [resetPw, setResetPw] = useState("");
  const [delUser, setDelUser] = useState(null);
  const [showDemo, setShowDemo] = useState(false);

  async function loadUsers() {
    if (!auth) return setUsers([]);
    try {
      const { users } = await api("/api/users");
      setUsers(users);
    } catch (err) {
      toast.error(err.message);
    }
  }

  useEffect(() => {
    if (ready && isLive) loadUsers();
  }, [ready, isLive, auth]);

  async function addUser(e) {
    e.preventDefault();
    try {
      const u = await api("/api/users", { method: "POST", body: { username: uName, password: uPass } });
      setUName("");
      setUPass("");
      toast.ok(`Created ${u.username} (${u.role})`);
      if (u.role === "live") return window.location.reload();
      loadUsers();
    } catch (err) {
      toast.error(err.message);
    }
  }

  // Reset password in a dialog (masked input), never a browser prompt that shows it in plain text
  async function resetPassword(e) {
    e.preventDefault();
    const u = pwFor;
    if (resetPw.length < 8) return toast.error("At least 8 characters");
    try {
      await api(`/api/users/${u.id}/password`, { method: "POST", body: { password: resetPw } });
      toast.ok(`New password set for ${u.username} — signed out everywhere`);
      setPwFor(null);
      setResetPw("");
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function removeUser() {
    const u = delUser;
    setDelUser(null);
    try {
      await api(`/api/users/${u.id}`, { method: "DELETE" });
      toast.ok(`Deleted ${u.username}`);
      loadUsers();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function changeMyPassword(e) {
    e.preventDefault();
    try {
      await api("/api/me/password", { method: "POST", body: { current: curPass, password: newPass } });
      setCurPass("");
      setNewPass("");
      toast.ok("Password changed — other devices are signed out");
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />

      <Dialog open={!!pwFor} onClose={() => { setPwFor(null); setResetPw(""); }} title={`New password for ${pwFor?.username || ""}`}
        description="ผู้ใช้นี้จะถูก sign out ทุกเครื่อง"
        footer={<><Button variant="outline" onClick={() => { setPwFor(null); setResetPw(""); }}>Cancel</Button><Button type="submit" form="reset-pw-form">Set password</Button></>}>
        <form id="reset-pw-form" onSubmit={resetPassword}>
          <Input value={resetPw} type="password" minLength={8} autoFocus autoComplete="new-password" placeholder="New password (min 8)" onChange={(e) => setResetPw(e.target.value)} />
        </form>
      </Dialog>

      <Dialog open={!!delUser} onClose={() => setDelUser(null)} title={`Delete ${delUser?.username || ""}?`}
        footer={<><Button variant="outline" onClick={() => setDelUser(null)}>Cancel</Button><Button variant="destructive" onClick={removeUser}>Delete</Button></>} />

      {/* Judge ID */}
      {canEdit && <JudgeCard toast={toast} />}

      {/* vMix Links */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>vMix links</CardTitle>
            <a href="/endpoints" target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline">
              All endpoints, by event <ExternalLink className="size-3" />
            </a>
          </div>
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          {VMIX_LINKS.map((group) => (
            <div key={group.title} className="space-y-2">
              <div className="flex items-center gap-2">
                <Badge variant={group.badge}>{group.title}</Badge>
                <span className="text-xs text-muted-foreground">{group.hint}</span>
                {group.collapsed && (
                  <button type="button" onClick={() => setShowDemo(!showDemo)} className="ml-auto text-xs text-primary hover:underline">
                    {showDemo ? "Hide" : `Show ${group.items.length}`}
                  </button>
                )}
              </div>
              {(!group.collapsed || showDemo) && group.items.map(([label, path]) => (
                <LinkRow key={path} label={label} url={origin + path} toast={toast} />
              ))}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Event overlays (public/events/<event>) */}
      <EventsCard toast={toast} canSwitch={isLive} origin={origin} />

      {/* Users */}
      <Card>
        <CardHeader>
          <CardTitle>Users</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!isLive ? (
            <p className="rounded-md bg-secondary px-4 py-6 text-center text-sm text-muted-foreground">
              Only the live user can manage users
            </p>
          ) : (
            <>
              {!auth ? (
                <div className="flex items-start gap-3 rounded-md border border-primary/30 bg-primary/5 p-4 text-sm">
                  <ShieldAlert className="mt-0.5 size-5 shrink-0 text-primary" />
                  <span>ยังไม่มีผู้ใช้ — ใครก็เข้าหน้านี้ได้ สร้างผู้ใช้ <b>live</b> คนแรกเพื่อเปิด login</span>
                </div>
              ) : users.length === 0 ? (
                <p className="text-sm text-muted-foreground">No users yet</p>
              ) : (
                <div className="space-y-2">
                  {users.map((u) => (
                    <div key={u.id} className="flex items-center gap-3 rounded-md border border-border p-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 font-medium">
                          {u.username}
                          <Badge variant={u.role === "live" ? "default" : "secondary"}>{u.role}</Badge>
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {u.role === "live" ? "Admin" : "Media"} · created {fmtLaos(u.created_at)}
                        </div>
                      </div>
                      {u.role === "media" && (
                        <div className="flex gap-2">
                          <Button variant="outline" size="icon" onClick={() => { setResetPw(""); setPwFor(u); }} title="Set new password"><KeyRound /></Button>
                          <Button variant="outline" size="icon" onClick={() => setDelUser(u)} title="Delete"><Trash2 /></Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={addUser} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-[1fr_1fr_auto]">
                <Input value={uName} maxLength={32} placeholder="Username" autoComplete="off" required onChange={(e) => setUName(e.target.value)} />
                <Input value={uPass} type="password" minLength={8} placeholder="Password (min 8)" autoComplete="new-password" required onChange={(e) => setUPass(e.target.value)} />
                <Button type="submit"><UserPlus /> {auth ? "Add media user" : "Create live user"}</Button>
              </form>

              <p className="text-xs text-muted-foreground">
<b>live</b> = everything (one user) · <b>media</b> = teams, players, photos only
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {/* Change my password */}
      {auth && (
        <Card>
          <CardHeader>
            <CardTitle>My password</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={changeMyPassword} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Input value={curPass} type="password" placeholder="Current password" autoComplete="current-password" required onChange={(e) => setCurPass(e.target.value)} />
              <Input value={newPass} type="password" minLength={8} placeholder="New password (min 8)" autoComplete="new-password" required onChange={(e) => setNewPass(e.target.value)} />
              <Button type="submit">Change password</Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function JudgeCard({ toast }) {
  const [status, setStatus] = useState(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadStatus() {
    try { setStatus(await api("/api/status")); } catch { /* ignore */ }
  }
  useEffect(() => { loadStatus(); }, []);

  const recent = status?.recentJudges || [];
  const current = status?.judgeId;

  async function submit(judgeId) {
    const id = (judgeId ?? value).trim();
    if (!id) return;
    setBusy(true);
    try {
      const data = await api("/api/settings", { method: "POST", body: { judgeId: id } });
      toast.ok(`Saved — this account has ${data.battleCount} matches`);
      setValue("");
      loadStatus();
    } catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  }

  return (
    <Card>
      <CardHeader><CardTitle>Judge ID</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="text-sm text-muted-foreground">Current: <span className="font-medium text-foreground">{current || "—"}</span></div>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <Input value={value} inputMode="numeric" autoComplete="off" placeholder="Judge account Game ID, e.g. 76751172" onChange={(e) => setValue(e.target.value)} />
          <Button type="submit" disabled={busy}>{busy ? "Checking…" : "Check & save"}</Button>
        </form>
        {recent.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs text-muted-foreground">Recent</div>
            <div className="flex flex-wrap gap-2">
              {recent.map((id) => (
                <Button key={id} variant={id === current ? "default" : "outline"} size="sm" disabled={id === current || busy} onClick={() => submit(id)}>
                  {id === current ? `${id} ✓` : id}
                </Button>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
