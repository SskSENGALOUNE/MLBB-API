import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, ChevronRight, ImageOff } from "lucide-react";
import { api } from "@/lib/api";
import { localUrl } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

const LANE_ORDER = ["exp", "jungle", "mid", "roam", "gold"];

export default function Teams() {
  const navigate = useNavigate();
  const toast = useToast();
  const [registry, setRegistry] = useState({ teams: [], players: [] });
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [short, setShort] = useState("");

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

  async function addTeam(e) {
    e.preventDefault();
    try {
      const t = await api("/api/registry/teams", { method: "POST", body: { name, short } });
      toast.ok(`เพิ่มทีม ${t.name} แล้ว — กดที่ทีมเพื่อเพิ่มนักแข่ง`);
      setName("");
      setShort("");
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="ทีม" description="กดที่ทีมเพื่อจัดการนักแข่ง ตัวจริง และโลโก้ของทีมนั้น" />

      <Card>
        <CardHeader>
          <CardTitle>เพิ่มทีม</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={addTeam} className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
            <Input value={name} maxLength={40} placeholder="ชื่อทีม เช่น LEON ESPORTS" required onChange={(e) => setName(e.target.value)} />
            <Input value={short} maxLength={12} placeholder="ชื่อย่อ เช่น LEON" required onChange={(e) => setShort(e.target.value)} />
            <Button type="submit"><Plus /> เพิ่มทีม</Button>
          </form>
        </CardContent>
      </Card>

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
                    <div className="font-medium">{t.name} <span className="text-muted-foreground">({t.short})</span></div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      <span>นักแข่ง {teamPlayers.length} คน</span>
                      <Badge variant={starters === 5 ? "success" : "secondary"}>ตัวจริง {starters}/5</Badge>
                      {!t.logo && <Badge variant="secondary">ยังไม่มีโลโก้</Badge>}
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
