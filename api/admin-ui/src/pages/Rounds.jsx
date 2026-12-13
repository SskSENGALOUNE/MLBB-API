import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useCanEdit } from "@/lib/useMe";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";

const BO_LABEL = { 0: "—", 1: "BO1", 3: "BO3", 5: "BO5", 7: "BO7" };
const EMPTY = { id: null, name: "", title: "", bo: 0 };

export default function Rounds() {
  const canEdit = useCanEdit();
  const toast = useToast();
  const [rounds, setRounds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY);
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
  useEffect(() => {
    load();
  }, []);

  function openNew() {
    setForm(EMPTY);
    setOpen(true);
  }
  function openEdit(r) {
    setForm({ id: r.id, name: r.name, title: r.title || "", bo: r.bo || 0 });
    setOpen(true);
  }

  async function save() {
    if (!form.name.trim()) return toast.error("ต้องใส่ชื่อรอบ");
    try {
      await api("/api/rounds", { method: "POST", body: { ...form, bo: Number(form.bo) } });
      toast.ok(form.id ? "แก้ไขรอบแล้ว" : "เพิ่มรอบแล้ว");
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function remove(r) {
    if (!confirm(`ลบรอบ ${r.name}?`)) return;
    try {
      await api(`/api/rounds/${r.id}`, { method: "DELETE" });
      toast.ok("ลบแล้ว");
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div>
      <PageHeader
        title="จัดการรอบ"
        description="สร้างรอบไว้ล่วงหน้า (รอบ 4 ทีม, รอบชิง ฯลฯ) ใช้ร่วมได้ทุกทัวร์ — เลือกรอบที่ใช้จริงที่หน้า Live"
        actions={canEdit && <Button onClick={openNew}><Plus /> เพิ่มรอบ</Button>}
      />

      {loading ? (
        <p className="text-sm text-muted-foreground">กำลังโหลด…</p>
      ) : rounds.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">ยังไม่มีรอบ — เพิ่มด้านบน</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {rounds.map((r) => (
            <Card key={r.id}>
              <CardContent className="flex items-center gap-4 py-4">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{r.name}</div>
                  <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                    {r.bo > 0 && <Badge variant="secondary">{BO_LABEL[r.bo]}</Badge>}
                    {r.title && <span>{r.title}</span>}
                    {r.bo === 0 && !r.title && <span>—</span>}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex gap-2">
                    <Button variant="outline" size="icon" onClick={() => openEdit(r)}><Pencil /></Button>
                    <Button variant="outline" size="icon" onClick={() => remove(r)}><Trash2 /></Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "แก้ไขรอบ" : "เพิ่มรอบ"}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>ยกเลิก</Button>
            <Button onClick={save}>{form.id ? "บันทึก" : "เพิ่ม"}</Button>
          </>
        }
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
    </div>
  );
}
