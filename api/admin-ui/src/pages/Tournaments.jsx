import { useEffect, useRef, useState } from "react";
import { Plus, Pencil, Trash2, Upload, ImageOff, BarChart3 } from "lucide-react";
import { api, readFileAsDataUrl } from "@/lib/api";
import { useCanEdit } from "@/lib/useMe";
import { localUrl } from "@/lib/utils";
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

const EMPTY = { id: null, name: "", accent: "#f2b155", record: false, category: "" };
const CATEGORY = { men: "ชาย", women: "หญิง", mixed: "รวม" };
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
  const logoForId = useRef(null);
  const fileInput = useRef(null);

  async function load() {
    try {
      const { tournaments, activeId } = await api("/api/tournaments");
      setTournaments(tournaments);
      setActiveId(activeId);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function save() {
    if (!form.name.trim()) return toast.error("ต้องใส่ชื่อทัวร์นาเมนต์");
    try {
      const t = await api("/api/tournaments", { method: "POST", body: { id: form.id || undefined, name: form.name.trim(), accent: form.accent, record: form.record, category: form.category } });
      toast.ok(`${form.id ? "แก้ไข" : "เพิ่ม"}ทัวร์ ${t.name} แล้ว`);
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function setActive(id) {
    try {
      await api(`/api/tournaments/${id}/active`, { method: "POST" });
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function remove(t) {
    if (!confirm(`ลบทัวร์ ${t.name}?`)) return;
    try {
      await api(`/api/tournaments/${t.id}`, { method: "DELETE" });
      toast.ok(`ลบ ${t.name} แล้ว`);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }
  async function removeLogo(t) {
    try {
      await api(`/api/tournaments/${t.id}/logo`, { method: "DELETE" });
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }
  function pickLogo(id) {
    logoForId.current = id;
    fileInput.current.value = "";
    fileInput.current.click();
  }
  async function onFile(e) {
    const file = e.target.files[0];
    if (!file || !logoForId.current) return;
    if (file.size > 10 * 1024 * 1024) return toast.error("ไฟล์ใหญ่เกิน 10 MB");
    try {
      await api(`/api/tournaments/${logoForId.current}/logo`, { method: "POST", body: { image: await readFileAsDataUrl(file) } });
      toast.ok("อัปโหลดโลโก้แล้ว (จอที่เปิดอยู่ต้องรีโหลด)");
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div>
      <PageHeader
        title="จัดการทัวร์นาเมนต์"
        description="ทัวร์ = ชื่องาน + โลโก้ + สีธีม · เลือกทัวร์ที่ใช้งานเพื่อให้ค่าไปขึ้นทุกจอ"
        actions={canEdit && <Button onClick={() => { setForm(EMPTY); setOpen(true); }}><Plus /> เพิ่มทัวร์</Button>}
      />

      {loading ? (
        <p className="text-sm text-muted-foreground">กำลังโหลด…</p>
      ) : tournaments.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">ยังไม่มีทัวร์นาเมนต์</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {tournaments.map((t) => {
            const active = t.id === activeId;
            return (
              <Card key={t.id} className={active ? "border-primary/60" : ""}>
                <CardContent className="flex items-center gap-4 py-4">
                  {canEdit && (
                    <input type="radio" name="activeT" checked={active} onChange={() => setActive(t.id)} className="size-4 accent-[hsl(var(--primary))]" title="ตั้งเป็นทัวร์ที่ใช้งาน" />
                  )}
                  <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary">
                    {t.logo ? <img src={localUrl(t.logo)} alt="" className="size-full object-contain" /> : <ImageOff className="size-5 text-muted-foreground" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {t.name || "(ไม่มีชื่อ)"}
                      {active && <Badge variant="success">ใช้งานอยู่</Badge>}
                      {t.category ? <Badge variant="outline" className="border-primary/50 text-primary">{CATEGORY[t.category]}</Badge> : null}
                      {t.record ? <Badge variant="secondary"><BarChart3 className="mr-1 size-3" /> เก็บสถิติ</Badge> : null}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                      <span className="inline-block size-3 rounded-sm" style={{ background: isHex(t.accent) ? t.accent : "#f2b155" }} />
                      {t.accent || "#f2b155"}
                    </div>
                  </div>
                  {canEdit && (
                    <div className="flex gap-2">
                      <Button variant="outline" size="icon" onClick={() => pickLogo(t.id)} title={t.logo ? "เปลี่ยนโลโก้" : "อัปโหลดโลโก้"}><Upload /></Button>
                      {t.logo && <Button variant="outline" size="icon" onClick={() => removeLogo(t)} title="ลบโลโก้"><ImageOff /></Button>}
                      <Button variant="outline" size="icon" onClick={() => { setForm({ id: t.id, name: t.name || "", accent: isHex(t.accent) ? t.accent : "#f2b155", record: !!t.record, category: t.category || "" }); setOpen(true); }}><Pencil /></Button>
                      <Button variant="outline" size="icon" onClick={() => remove(t)}><Trash2 /></Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onFile} />

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "แก้ไขทัวร์นาเมนต์" : "เพิ่มทัวร์นาเมนต์"}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>ยกเลิก</Button>
            <Button onClick={save}>{form.id ? "บันทึก" : "เพิ่ม"}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>ชื่องาน</Label>
            <Input value={form.name} maxLength={60} placeholder="เช่น MPL LS SEASON 14" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>ประเภท (สาย)</Label>
            <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              <option value="">ไม่ระบุ</option>
              <option value="men">ชาย (Men)</option>
              <option value="women">หญิง (Women)</option>
              <option value="mixed">รวม (Mixed)</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>สีธีม</Label>
            <div className="flex items-center gap-3">
              <input type="color" value={form.accent} onChange={(e) => setForm({ ...form, accent: e.target.value })} className="h-10 w-14 cursor-pointer rounded-md border border-input bg-background p-1" />
              <Input value={form.accent} maxLength={7} className="w-32" onChange={(e) => setForm({ ...form, accent: e.target.value })} />
            </div>
          </div>
          <div className="flex items-start justify-between gap-4 rounded-md border border-border p-3">
            <div>
              <div className="text-sm font-medium text-foreground">เก็บสถิติผู้เล่น</div>
              <div className="mt-0.5 text-xs text-muted-foreground">จบเกมแล้วบันทึกผล (KDA, DMG, MVP) ลงหน้า สถิติ อัตโนมัติ</div>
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
    if (!form.name.trim()) return toast.error("ต้องใส่ชื่อรอบ");
    try {
      await api("/api/rounds", { method: "POST", body: { ...form, bo: Number(form.bo) } });
      toast.ok(form.id ? "แก้ไขรอบแล้ว" : "เพิ่มรอบแล้ว");
      setOpen(false);
      load();
    } catch (err) { toast.error(err.message); }
  }

  async function remove(r) {
    if (!confirm(`ลบรอบ ${r.name}?`)) return;
    try {
      await api(`/api/rounds/${r.id}`, { method: "DELETE" });
      toast.ok("ลบแล้ว");
      load();
    } catch (err) { toast.error(err.message); }
  }

  return (
    <>
      <Card className="mt-8">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>จัดการรอบ</CardTitle>
            {canEdit && <Button size="sm" onClick={() => { setForm(EMPTY_ROUND); setOpen(true); }}><Plus className="size-4" /> เพิ่มรอบ</Button>}
          </div>
          <p className="text-sm text-muted-foreground">สร้างรอบไว้ล่วงหน้า (รอบ 4 ทีม, รอบชิง ฯลฯ) — เลือกรอบที่ใช้จริงที่หน้า Live</p>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">กำลังโหลด…</p>
          ) : rounds.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">ยังไม่มีรอบ</p>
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
                      <Button variant="outline" size="icon" onClick={() => { setForm({ id: r.id, name: r.name, title: r.title || "", bo: r.bo || 0 }); setOpen(true); }}><Pencil className="size-4" /></Button>
                      <Button variant="outline" size="icon" onClick={() => remove(r)}><Trash2 className="size-4" /></Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "แก้ไขรอบ" : "เพิ่มรอบ"}
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>ยกเลิก</Button><Button onClick={save}>{form.id ? "บันทึก" : "เพิ่ม"}</Button></>}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>ชื่อรอบ</Label>
            <Input value={form.name} maxLength={40} placeholder="เช่น รอบ 4 ทีม / รอบชิง" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>หัวข้อจอสรุป (ไม่ใส่ก็ได้)</Label>
            <Input value={form.title} maxLength={40} placeholder="เช่น GRAND FINAL" onChange={(e) => setForm({ ...form, title: e.target.value })} />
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
