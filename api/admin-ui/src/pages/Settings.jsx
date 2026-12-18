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

const VMIX_LINKS = [
  {
    title: "JSON",
    badge: "default",
    hint: "ข้อมูลดิบ — ใส่ใน vMix Data Sources",
    items: [
      ["ระหว่างเกม", "/vmix-data"],
      ["หลังจบเกม", "/postdata"],
      ["ทีมชนะ + MVP", "/win_mvp"],
      ["Draft (เรียงตามช่อง)", "/draftv2"],
    ],
  },
  {
    title: "Overlay",
    badge: "secondary",
    hint: "หน้าเว็บ — ใส่ใน vMix เป็น Web Browser input",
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
    hint: "overlay พร้อมข้อมูลปลอม — ใช้ดูดีไซน์โดยไม่ต้องมีเกม",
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
      toast.ok("คัดลอกลิงก์แล้ว");
    } catch {
      toast.error("คัดลอกไม่ได้");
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
      <button type="button" onClick={copy} title="คัดลอก" className="text-muted-foreground hover:text-foreground">
        <Copy className="size-3.5" />
      </button>
    </div>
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
      toast.ok(`สร้างผู้ใช้ ${u.username} (${u.role}) แล้ว`);
      if (u.role === "live") return window.location.reload();
      loadUsers();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function resetPassword(u) {
    const pw = prompt(`รหัสผ่านใหม่ของ ${u.username} (อย่างน้อย 8 ตัว)`);
    if (!pw) return;
    try {
      await api(`/api/users/${u.id}/password`, { method: "POST", body: { password: pw } });
      toast.ok(`ตั้งรหัสใหม่ให้ ${u.username} แล้ว (ถูกออกจากระบบทุกเครื่อง)`);
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function removeUser(u) {
    if (!confirm(`ลบผู้ใช้ ${u.username}?`)) return;
    try {
      await api(`/api/users/${u.id}`, { method: "DELETE" });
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
      toast.ok("เปลี่ยนรหัสผ่านแล้ว — เครื่องอื่นที่ใช้บัญชีนี้จะถูกออกจากระบบ");
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="ตั้งค่า" description="Judge ID, vMix, ผู้ใช้ และรหัสผ่าน" />

      {/* Judge ID */}
      {canEdit && <JudgeCard toast={toast} />}

      {/* vMix Links */}
      <Card>
        <CardHeader><CardTitle>ลิงก์สำหรับ vMix</CardTitle></CardHeader>
        <CardContent className="space-y-5 text-sm">
          {VMIX_LINKS.map((group) => (
            <div key={group.title} className="space-y-2">
              <div className="flex items-center gap-2">
                <Badge variant={group.badge}>{group.title}</Badge>
                <span className="text-xs text-muted-foreground">{group.hint}</span>
              </div>
              {group.items.map(([label, path]) => (
                <LinkRow key={path} label={label} url={origin + path} toast={toast} />
              ))}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Users */}
      <Card>
        <CardHeader>
          <CardTitle>ผู้ใช้</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!isLive ? (
            <p className="rounded-md bg-secondary px-4 py-6 text-center text-sm text-muted-foreground">
              เฉพาะผู้ใช้ live เท่านั้นที่จัดการผู้ใช้ได้
            </p>
          ) : (
            <>
              {!auth ? (
                <div className="flex items-start gap-3 rounded-md border border-primary/30 bg-primary/5 p-4 text-sm">
                  <ShieldAlert className="mt-0.5 size-5 shrink-0 text-primary" />
                  <span>ยังไม่มีผู้ใช้ — ตอนนี้ใครก็เข้าหน้านี้ได้ สร้างผู้ใช้ <b>live</b> คนแรกเพื่อเปิดระบบ login</span>
                </div>
              ) : users.length === 0 ? (
                <p className="text-sm text-muted-foreground">ยังไม่มีผู้ใช้</p>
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
                          {u.role === "live" ? "คนคุมไลฟ์" : "สื่อ"} · สร้างเมื่อ {u.created_at}
                        </div>
                      </div>
                      {u.role === "media" && (
                        <div className="flex gap-2">
                          <Button variant="outline" size="icon" onClick={() => resetPassword(u)} title="ตั้งรหัสใหม่"><KeyRound /></Button>
                          <Button variant="outline" size="icon" onClick={() => removeUser(u)} title="ลบ"><Trash2 /></Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={addUser} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-[1fr_1fr_auto]">
                <Input value={uName} maxLength={32} placeholder="ชื่อผู้ใช้" autoComplete="off" required onChange={(e) => setUName(e.target.value)} />
                <Input value={uPass} type="password" minLength={8} placeholder="รหัสผ่าน (อย่างน้อย 8 ตัว)" autoComplete="new-password" required onChange={(e) => setUPass(e.target.value)} />
                <Button type="submit"><UserPlus /> {auth ? "เพิ่มผู้ใช้ media" : "สร้างผู้ใช้ live"}</Button>
              </form>

              <p className="text-xs text-muted-foreground">
<b>live</b> = ทำได้ทุกอย่าง (มีคนเดียว) · <b>media</b> = จัดการทีม/นักแข่ง/รูปเท่านั้น
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {/* Change my password */}
      {auth && (
        <Card>
          <CardHeader>
            <CardTitle>เปลี่ยนรหัสผ่านของฉัน</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={changeMyPassword} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Input value={curPass} type="password" placeholder="รหัสผ่านปัจจุบัน" autoComplete="current-password" required onChange={(e) => setCurPass(e.target.value)} />
              <Input value={newPass} type="password" minLength={8} placeholder="รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)" autoComplete="new-password" required onChange={(e) => setNewPass(e.target.value)} />
              <Button type="submit">เปลี่ยนรหัสผ่าน</Button>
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
      toast.ok(`บันทึกแล้ว — บัญชีนี้มีประวัติ ${data.battleCount} แมตช์`);
      setValue("");
      loadStatus();
    } catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  }

  return (
    <Card>
      <CardHeader><CardTitle>Judge ID (บัญชีกรรมการ)</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="text-sm text-muted-foreground">ใช้อยู่: <span className="font-medium text-foreground">{current || "—"}</span></div>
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
