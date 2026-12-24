import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Radio, Users, Trophy, Settings as SettingsIcon, Menu, LogOut, Gamepad2, BarChart2, Tv, EyeOff, Palette } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useMe } from "@/lib/useMe";
import { useOverlayState, hideOverlay } from "@/lib/overlay";
import { useToast } from "@/components/ui/toast";

const NAV = [
  { to: "/", label: "Live", icon: Radio, end: true },
  { to: "/teams", label: "Teams", icon: Users },
  { to: "/tournaments", label: "Tournaments", icon: Trophy },
  { to: "/themes", label: "Themes", icon: Palette },
  { to: "/stats", label: "Stats", icon: BarChart2 },
  { to: "/overlay", label: "Overlay", icon: Tv },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];

const DIVISION = { men: "Men", women: "Women", mixed: "Mixed" };
const DIVISION_STYLE = {
  men: "border-sky-500/50 bg-sky-500/10 text-sky-300",
  women: "border-pink-500/50 bg-pink-500/10 text-pink-300",
  mixed: "border-primary/50 bg-primary/10 text-primary",
};

// Which tournament finished games are recorded into, visible on every page.
// Refreshes every 10 s and right away when a page fires "active-tour" after switching.
function ActiveTour() {
  const [tour, setTour] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => api("/api/tournaments")
      .then(({ tournaments, activeId }) => alive && setTour(tournaments.find((t) => t.id === activeId) || null))
      .catch(() => {});
    load();
    const i = setInterval(load, 10000);
    window.addEventListener("active-tour", load);
    return () => { alive = false; clearInterval(i); window.removeEventListener("active-tour", load); };
  }, []);
  if (!tour) return null;
  const div = DIVISION[tour.category] ? tour.category : "mixed";
  return (
    <NavLink to="/" title={tour.record ? "Finished games are recorded into this tournament" : "Stats recording is off for this tournament"}
      className={cn("mx-3 mb-3 block rounded-lg border px-3 py-2 text-xs", DIVISION_STYLE[div])}>
      <div className="flex items-center gap-1.5 font-semibold">
        {tour.record
          ? <><span className="inline-block size-2 animate-pulse rounded-full bg-red-500" /> REC · {DIVISION[div]}</>
          : <><span className="inline-block size-2 rounded-full bg-muted-foreground" /> Not recording · {DIVISION[div]}</>}
      </div>
      <div className="mt-0.5 truncate opacity-80">{tour.name}</div>
    </NavLink>
  );
}

// Red bar on every page while the stats overlay is on air, with a one-click HIDE
function OnAirBar() {
  const { state } = useOverlayState();
  const toast = useToast();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!state?.on || !(state.hideAt || state.loop)) return;
    const i = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(i);
  }, [state?.on, state?.hideAt, state?.loop]);
  if (!state?.on) return null;
  const left = state.hideAt ? Math.max(0, Math.ceil((state.hideAt - now) / 1000)) : 0;
  const loop = state.loop;
  const next = loop ? Math.max(0, Math.ceil((loop.nextAt - now) / 1000)) : 0;
  async function hide() {
    try { await hideOverlay(); } catch (err) { toast.error(err.message); }
  }
  return (
    <div className="sticky top-0 z-30 flex items-center gap-3 border-b border-red-500/40 bg-red-600/15 px-4 py-2 text-sm backdrop-blur md:px-8">
      <span className="inline-block size-2.5 animate-pulse rounded-full bg-red-500" />
      <span className="font-bold text-red-400">ON AIR</span>
      <span className="min-w-0 flex-1 truncate">{loop ? `${loop.current || state.label}` : state.label}</span>
      {loop && <span className="tabular-nums text-xs text-muted-foreground">Loop {loop.index + 1}/{loop.count} · next in {next}s</span>}
      {left > 0 && <span className="tabular-nums text-xs text-muted-foreground">hides in {left}s</span>}
      <Button size="sm" onClick={hide} className="bg-red-600 text-white hover:bg-red-600/90">
        <EyeOff /> HIDE
      </Button>
    </div>
  );
}

export function Layout({ children }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const { me, auth } = useMe();

  async function logout() {
    try {
      await api("/api/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    window.location.href = "/login";
  }

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex h-screen w-60 flex-col border-r border-border bg-card transition-transform md:sticky md:top-0 md:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex items-center gap-2 px-5 py-5 text-lg font-bold">
          <Gamepad2 className="size-6 text-primary" />
          <span>MLBB Live</span>
        </div>
        <ActiveTour />
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
                  isActive ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                )
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        {auth && (
          <div className="border-t border-border p-3">
            <div className="mb-2 px-2 text-sm">
              <div className="font-medium">{me?.username || "—"}</div>
              <div className="text-xs text-muted-foreground">{me?.role === "live" ? "Admin (live)" : "Media"}</div>
            </div>
            <Button variant="outline" size="sm" className="w-full" onClick={logout}>
              <LogOut className="size-4" /> Log out
            </Button>
          </div>
        )}
      </aside>

      {/* Overlay for mobile drawer */}
      {open && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={() => setOpen(false)} />}

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-border px-4 py-3 md:hidden">
          <Button variant="ghost" size="icon" onClick={() => setOpen(true)} title="Menu">
            <Menu />
          </Button>
          <span className="font-semibold">{NAV.find((n) => n.to === location.pathname)?.label || "Admin"}</span>
        </header>
        <OnAirBar />
        <main className="mx-auto w-full max-w-5xl flex-1 p-5 md:p-8">{children}</main>
      </div>
    </div>
  );
}
