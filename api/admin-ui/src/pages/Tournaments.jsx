import { useEffect, useRef, useState } from "react";
import { Plus, Pencil, Trash2, Upload, ImageOff, BarChart3 } from "lucide-react";
import { api, readFileAsDataUrl } from "@/lib/api";
import { useCanEdit } from "@/lib/useMe";
import { localUrl, cn } from "@/lib/utils";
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

const EMPTY = { id: null, name: "", accent: "#f2b155", record: true, category: "", logo: null };
const CATEGORY = { men: "ชาย", women: "หญิง", mixed: "รวม" };
// same colours as the division buttons on the Live page
const CAT_STYLE = {
  men: { on: "border-sky-500 bg-sky-500 text-white", text: "text-sky-400", border: "border-sky-500/50" },
  women: { on: "border-pink-500 bg-pink-500 text-white", text: "text-pink-400", border: "border-pink-500/50" },
  mixed: { on: "border-primary bg-primary text-primary-foreground", text: "text-primary", border: "border-primary/50" },
};
const GROUPS = [["men", "ทัวร์ชาย"], ["women", "ทัวร์หญิง"], ["mixed", "ทัวร์รวม"], ["", "ยังไม่ระบุประเภท"]];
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
  // logo picked in the dialog: { dataUrl } to upload on save, or { remove: true }
  const [logoEdit, setLogoEdit] = useState(null);
  const [toDelete, setToDelete] = useState(null);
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

  function openForm(t) {
    setForm(t ? { id: t.id, name: t.name || "", accent: isHex(t.accent) ? t.accent : "#f2b155", record: !!t.record, category: t.category || "", logo: t.logo || null } : EMPTY);
    setLogoEdit(null);
    setOpen(true);
  }

  async function save() {
    if (!form.name.trim()) return toast.error("ต้องใส่ชื่อทัวร์นาเมนต์");
    if (!form.category) return toast.error("ต้องเลือกประเภท ชาย / หญิง / รวม");
    try {
      const t = await api("/api/tournaments", { method: "POST", body: { id: form.id || undefined, name: form.name.trim(), accent: form.accent, record: form.record, category: form.category } });
      if (logoEdit?.dataUrl) await api(`/api/tournaments/${t.id}/logo`, { method: "POST", body: { image: logoEdit.dataUrl } });
      else if (logoEdit?.remove && form.logo) await api(`/api/tournaments/${t.id}/logo`, { method: "DELETE" });
      toast.ok(`${form.id ? "แก้ไข" : "เพิ่ม"}ทัวร์ ${t.name} แล้ว${logoEdit ? " (จอที่เปิดอยู่ต้องรีโหลดเพื่อเห็นโลโก้ใหม่)" : ""}`);
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  // a tournament with stats is deleted only after typing its division and game count, e.g. "หญิง 10"
  const [confirmText, setConfirmText] = useState("");
  const confirmPhrase = toDelete?.games > 0 ? `${CATEGORY[toDelete.category] || "ลบ"} ${toDelete.games}` : "";
  const canDelete = !confirmPhrase || confirmText.trim().replace(/\s+/g, " ") === confirmPhrase;
  useEffect(() => { setConfirmText(""); }, [toDelete]);

  async function remove() {
    const t = toDelete;
    if (!canDelete) return;
    try {
      await api(`/api/tournaments/${t.id}${t.games > 0 ? "?force=1" : ""}`, { method: "DELETE" });
      toast.ok(`ลบ ${t.name} แล้ว`);
      setToDelete(null);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function onFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast.error("ไฟล์ใหญ่เกิน 10 MB");
    setLogoEdit({ dataUrl: await readFileAsDataUrl(file) });
  }
  const dialogLogo = logoEdit?.dataUrl || (logoEdit?.remove ? null : form.logo ? localUrl(form.logo) : null);

  const groups = GROUPS.map(([cat, label]) => [cat, label, tournaments.filter((t) => (CATEGORY[t.category] ? t.category : "") === cat)])
    .filter(([, , list]) => list.length > 0);

  return (
    <div>
      <PageHeader
        title="จัดการทัวร์นาเมนต์"
        description="ทัวร์ = ชื่องาน + ประเภท + โลโก้ + สีธีม · เลือกทัวร์ที่ใช้งานได้ที่หน้า Live"
        actions={canEdit && <Button onClick={() => openForm(null)}><Plus /> เพิ่มทัวร์</Button>}
      />

      {loading ? (
        <p className="text-sm text-muted-foreground">กำลังโหลด…</p>
      ) : tournaments.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">ยังไม่มีทัวร์นาเมนต์</CardContent></Card>
      ) : (
        <div className="space-y-6">
          {groups.map(([cat, label, list]) => (
            <section key={cat || "none"} className="space-y-2">
              <h2 className={cn("text-sm font-semibold", cat ? CAT_STYLE[cat].text : "text-amber-400")}>
                {label} <span className="font-normal text-muted-foreground">({list.length})</span>
                {!cat && <span className="ml-2 text-xs font-normal">— กดแก้ไขเพื่อเลือก ชาย / หญิง / รวม</span>}
              </h2>
              {list.map((t) => {
                const active = t.id === activeId;
                return (
                  <Card key={t.id} className={cn(active && (cat ? CAT_STYLE[cat].border : "border-primary/60"))}>
                    <CardContent className="flex items-center gap-4 py-4">
                      <button type="button" disabled={!canEdit} onClick={() => openForm(t)} title={canEdit ? "แก้ไข / เปลี่ยนโลโก้" : undefined}
                        className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary enabled:hover:opacity-80">
                        {t.logo ? <img src={localUrl(t.logo)} alt="" className="size-full object-contain" /> : <ImageOff className="size-5 text-muted-foreground" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 font-medium">
                          <span className="inline-block size-3 shrink-0 rounded-full" title="สีธีม" style={{ background: isHex(t.accent) ? t.accent : "#f2b155" }} />
                          {t.name || "(ไม่มีชื่อ)"}
                          {active && <Badge variant="success">ใช้งานอยู่</Badge>}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {t.record ? (
                            <span className="flex items-center gap-1 text-emerald-400"><BarChart3 className="size-3" /> เก็บสถิติ · {t.games || 0} เกม</span>
                          ) : (
                            <span>ไม่เก็บสถิติ{t.games > 0 ? ` · มีอยู่ ${t.games} เกม` : ""}</span>
                          )}
                        </div>
                      </div>
                      {canEdit && (
                        <div className="flex gap-2">
                          <Button variant="outline" size="icon" title="แก้ไข" onClick={() => openForm(t)}><Pencil /></Button>
                          <Button variant="outline" size="icon" disabled={active} title={active ? "ใช้งานอยู่ — เปลี่ยนทัวร์ที่หน้า Live ก่อนลบ" : "ลบ"} onClick={() => setToDelete(t)}><Trash2 /></Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </section>
          ))}
        </div>
      )}

      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onFile} />

      <Dialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title={`ลบทัวร์ ${toDelete?.name || ""}?`}
        description={toDelete?.games > 0
          ? `สถิติที่เก็บไว้ ${toDelete.games} เกมของทัวร์นี้ (ทั้งสถิตินักแข่งและแบน) จะถูกลบด้วย`
          : "ทัวร์นี้ยังไม่มีสถิติ"}
        footer={
          <>
            <Button variant="outline" onClick={() => setToDelete(null)}>ยกเลิก</Button>
            <Button variant="destructive" onClick={remove} disabled={!canDelete}>{toDelete?.games > 0 ? `ลบพร้อมสถิติ ${toDelete.games} เกม` : "ลบ"}</Button>
          </>
        }
      >
        {toDelete && (
          <div className="space-y-3 text-sm">
            {confirmPhrase && (
              <div className="space-y-1.5">
                <Label htmlFor="tour-delete-confirm">
                  พิมพ์ <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono font-semibold text-destructive">{confirmPhrase}</span> เพื่อยืนยัน
                </Label>
                <Input id="tour-delete-confirm" value={confirmText} autoFocus autoComplete="off" placeholder={confirmPhrase}
                  onChange={(e) => setConfirmText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && canDelete) remove(); }} />
              </div>
            )}
            <p className="text-xs text-muted-foreground">ระบบสำรองฐานข้อมูลไว้ก่อนลบทุกครั้ง ถ้าลบผิดแจ้งผู้ดูแลระบบให้กู้คืนได้</p>
          </div>
        )}
      </Dialog>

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
            <Label>ประเภท</Label>
            <div className="flex gap-2">
              {Object.entries(CATEGORY).map(([cat, label]) => (
                <button key={cat} type="button" onClick={() => setForm({ ...form, category: cat })}
                  className={cn("flex-1 rounded-md border px-3 py-2 text-sm font-semibold transition-colors",
                    form.category === cat ? CAT_STYLE[cat].on : "border-border bg-card text-muted-foreground hover:text-foreground")}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>โลโก้</Label>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => { fileInput.current.value = ""; fileInput.current.click(); }} title="เลือกไฟล์"
                className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-input bg-secondary hover:opacity-80">
                {dialogLogo ? <img src={dialogLogo} alt="" className="size-full object-contain" /> : <ImageOff className="size-5 text-muted-foreground" />}
              </button>
              <Button type="button" variant="outline" size="sm" onClick={() => { fileInput.current.value = ""; fileInput.current.click(); }}>
                <Upload className="size-4" /> {dialogLogo ? "เปลี่ยน" : "อัปโหลด"}
              </Button>
              {dialogLogo && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setLogoEdit(form.logo ? { remove: true } : null)}>ลบโลโก้</Button>
              )}
            </div>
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
