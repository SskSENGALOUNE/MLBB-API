import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, ChevronRight, ImageOff, Upload } from "lucide-react";
import { api } from "@/lib/api";
import { localUrl } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";

const LANE_ORDER = ["exp", "jungle", "mid", "roam", "gold"];

function readFileAsDataURL(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

export default function Teams() {
  const navigate = useNavigate();
  const toast = useToast();
  const [registry, setRegistry] = useState({ teams: [], players: [] });
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [short, setShort] = useState("");
  const [category, setCategory] = useState("");
  const [logoPreview, setLogoPreview] = useState(null);
  const [logoData, setLogoData] = useState(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef();

  async function load() {
    try {
      const data = await api("/api/registry");
      setRegistry(data);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);

  function openModal() { setName(""); setShort(""); setCategory(""); setLogoPreview(null); setLogoData(null); setOpen(true); }

  async function pickLogo(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const data = await readFileAsDataURL(file);
    setLogoData(data);
    setLogoPreview(data);
  }

  async function addTeam(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const t = await api("/api/registry/teams", { method: "POST", body: { name, short, category } });
      if (logoData) {
        await api(`/api/registry/teams/${t.id}/logo`, { method: "POST", body: { image: logoData } });
      }
      toast.ok(`เพิ่มทีม ${t.name} แล้ว`);
      setOpen(false);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <PageHeader title="ทีม" description="กดที่ทีมเพื่อจัดการนักแข่ง ตัวจริง และโลโก้ของทีมนั้น" />
        <Button onClick={openModal}><Plus className="size-4" /> เพิ่มทีม</Button>
      </div>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="เพิ่มทีมใหม่"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>ยกเลิก</Button>
            <Button type="submit" form="add-team-form" disabled={saving}>{saving ? "กำลังบันทึก…" : "เพิ่มทีม"}</Button>
          </>
        }
      >
        <form id="add-team-form" onSubmit={addTeam} className="space-y-4">
          {/* Logo picker */}
          <div className="flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex size-24 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-border bg-secondary transition-colors hover:border-primary"
            >
              {logoPreview
                ? <img src={logoPreview} alt="" className="size-full object-contain" />
                : <Upload className="size-6 text-muted-foreground" />}
            </button>
            <span className="text-xs text-muted-foreground">คลิกเพื่ออัปโหลดโลโก้ (ไม่บังคับ)</span>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pickLogo} />
          </div>

          <div className="space-y-1.5">
            <Label>ชื่อทีม</Label>
            <Input value={name} maxLength={40} placeholder="เช่น LEON ESPORTS" required autoFocus onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>ชื่อย่อ</Label>
            <Input value={short} maxLength={12} placeholder="เช่น LEON" required onChange={(e) => setShort(e.target.value.toUpperCase())} />
          </div>
          <div className="space-y-1.5">
            <Label>ประเภท</Label>
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">ไม่ระบุ</option>
              <option value="men">ชาย (Men)</option>
              <option value="women">หญิง (Women)</option>
              <option value="mixed">รวม (Mixed)</option>
            </Select>
          </div>
        </form>
      </Dialog>

      <div>
        <h2 className="mb-3 text-sm font-semibold text-muted-foreground">ทีมทั้งหมด</h2>
        {loading ? (
          <p className="text-sm text-muted-foreground">กำลังโหลด…</p>
        ) : registry.teams.length === 0 ? (
          <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">ยังไม่มีทีม — เพิ่มด้านบน</CardContent></Card>
        ) : (
          <div className="space-y-2">
            {registry.teams.map((t) => {
              const teamPlayers = registry.players.filter((p) => p.team_id === t.id);
              const starters = LANE_ORDER.filter((lane) => teamPlayers.some((p) => p.lane === lane)).length;
              return (
                <button
                  key={t.id}
                  onClick={() => navigate(`/teams/${t.id}`)}
                  className="flex w-full items-center gap-4 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary/60"
                >
                  <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary">
                    {t.logo ? <img src={localUrl(t.logo)} alt="" className="size-full object-contain" /> : <ImageOff className="size-5 text-muted-foreground" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {t.name} <span className="text-muted-foreground">({t.short})</span>
                      {t.category === "men" && <Badge variant="outline" className="border-blue-500/50 text-blue-400">ชาย</Badge>}
                      {t.category === "women" && <Badge variant="outline" className="border-pink-500/50 text-pink-400">หญิง</Badge>}
                      {t.category === "mixed" && <Badge variant="outline" className="border-primary/50 text-primary">รวม</Badge>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      <span>นักแข่ง {teamPlayers.length} คน</span>
                      <Badge variant={starters === 5 ? "success" : "secondary"}>ตัวจริง {starters}/5</Badge>
                    </div>
                  </div>
                  <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
