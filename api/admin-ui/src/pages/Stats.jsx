import { useEffect, useState } from "react";
import { Trophy, Trash2, BarChart3 } from "lucide-react";
import { api } from "@/lib/api";
import { localUrl } from "@/lib/utils";
import { useCanEdit } from "@/lib/useMe";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

export default function Stats() {
  const canEdit = useCanEdit();
  const toast = useToast();
  const [tournaments, setTournaments] = useState([]);
  const [tid, setTid] = useState("");
  const [round, setRound] = useState("");
  const [data, setData] = useState({ players: [], games: [], rounds: [] });
  const [loading, setLoading] = useState(true);

  // tournament list for the filter (only ones with recording are interesting, but show all)
  useEffect(() => {
    api("/api/tournaments")
      .then(({ tournaments, activeId }) => {
        setTournaments(tournaments);
        setTid(String(activeId || tournaments[0]?.id || ""));
      })
      .catch((err) => toast.error(err.message));
  }, []);

  async function load() {
    if (!tid) return;
    setLoading(true);
    try {
      const d = await api(`/api/records?tournament_id=${tid}${round ? `&round=${encodeURIComponent(round)}` : ""}`);
      setData(d);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (tid) load();
  }, [tid, round]);

  async function deleteGame(battleId) {
    if (!confirm("ลบผลเกมนี้ออกจากสถิติ?")) return;
    try {
      await api(`/api/records/games/${battleId}?tournament_id=${tid}`, { method: "DELETE" });
      toast.ok("ลบแล้ว");
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  const activeTour = tournaments.find((t) => String(t.id) === String(tid));

  return (
    <div className="space-y-6">
      <PageHeader title="สถิตินักกีฬา" description="สถิติผู้เล่นจากเกมที่บันทึกไว้ (เปิดเก็บสถิติต่อทัวร์ได้ที่หน้า ทัวร์)" />

      {/* filters */}
      <div className="flex flex-wrap gap-3">
        <div className="min-w-48 flex-1">
          <Select value={tid} onChange={(e) => { setTid(e.target.value); setRound(""); }}>
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>{t.name || "(ไม่มีชื่อ)"}{t.record ? "" : " · ปิดเก็บสถิติ"}</option>
            ))}
          </Select>
        </div>
        <div className="min-w-40 flex-1">
          <Select value={round} onChange={(e) => setRound(e.target.value)}>
            <option value="">ทุกรอบ</option>
            {data.rounds.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
        </div>
      </div>

      {activeTour && !activeTour.record && (
        <Card><CardContent className="py-4 text-sm text-muted-foreground">ทัวร์นี้ปิดการเก็บสถิติอยู่ — เปิดได้ที่หน้า ทัวร์ (เกมที่จบหลังเปิดถึงจะถูกบันทึก)</CardContent></Card>
      )}

      {/* player table */}
      <Card>
        <CardHeader><CardTitle>ตารางผู้เล่น</CardTitle></CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">กำลังโหลด…</p>
          ) : data.players.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
              <BarChart3 className="size-8 text-muted-foreground" />
              <p>ยังไม่มีสถิติ — จบเกมในทัวร์ที่เปิดเก็บสถิติแล้วจะขึ้นที่นี่</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">ผู้เล่น</th>
                    <th className="px-3 py-2 text-center font-medium">เกม</th>
                    <th className="px-3 py-2 text-center font-medium">KDA</th>
                    <th className="px-3 py-2 text-center font-medium">K / D / A</th>
                    <th className="px-3 py-2 text-center font-medium">DMG เฉลี่ย</th>
                    <th className="px-3 py-2 text-center font-medium">TP%</th>
                    <th className="px-3 py-2 text-center font-medium">MVP</th>
                    <th className="px-3 py-2 text-center font-medium">% ชนะ</th>
                    <th className="px-3 py-2 text-center font-medium">Hero</th>
                  </tr>
                </thead>
                <tbody>
                  {data.players.map((p, i) => (
                    <tr key={p.game_id} className="border-b border-border/60 last:border-0">
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="w-5 text-right text-xs text-muted-foreground">{i + 1}</span>
                          <div>
                            <div className="font-medium">{p.name || p.game_id}</div>
                            <div className="text-xs text-muted-foreground">{p.team_short}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 text-center">{p.games}</td>
                      <td className="px-3 text-center font-semibold text-primary">{p.kda.toFixed(2)}</td>
                      <td className="px-3 text-center tabular-nums">{p.kills}/{p.deaths}/{p.assists}</td>
                      <td className="px-3 text-center tabular-nums">{p.damage_avg.toLocaleString()}</td>
                      <td className="px-3 text-center">{p.tp_avg != null ? p.tp_avg : "-"}</td>
                      <td className="px-3 text-center">{p.mvp > 0 ? <Badge variant="default">{p.mvp}</Badge> : <span className="text-muted-foreground">0</span>}</td>
                      <td className="px-3 text-center">{p.winrate}%</td>
                      <td className="px-3 text-center">
                        {p.top_hero ? <img src={localUrl(p.top_hero.image)} alt="" title={`${p.top_hero.games} เกม`} className="mx-auto size-8 rounded object-cover" /> : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* games list */}
      {data.games.length > 0 && (
        <Card>
          <CardHeader><CardTitle>เกมที่บันทึก ({data.games.length})</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {data.games.map((g) => {
              const [a, b] = g.teams;
              return (
                <div key={g.battle_id} className="flex items-center gap-3 rounded-md border border-border p-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-medium">
                      <span className={a?.win ? "text-emerald-400" : ""}>{a?.short || "?"}</span>
                      <span className="text-muted-foreground">vs</span>
                      <span className={b?.win ? "text-emerald-400" : ""}>{b?.short || "?"}</span>
                      {a && b && <span className="text-muted-foreground">({a.kills}–{b.kills})</span>}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {[g.round_name, g.match_no && `Match ${g.match_no}`, g.game_no && `Game ${g.game_no}`].filter(Boolean).join(" · ") || "—"} · {g.created_at}
                    </div>
                  </div>
                  <Badge variant={a?.win ? "success" : "secondary"}><Trophy className="mr-1 size-3" />{a?.win ? a.short : b?.short}</Badge>
                  {canEdit && <Button variant="outline" size="icon" onClick={() => deleteGame(g.battle_id)} title="ลบเกมนี้"><Trash2 /></Button>}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
