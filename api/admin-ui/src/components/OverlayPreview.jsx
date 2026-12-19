import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Maximize2, Radio, RotateCcw, X } from "lucide-react";
import { OBS_PATH } from "@/lib/overlay";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

// The real overlay page in an iframe. It gets the view by postMessage and never goes on air.
function OverlayFrame({ view, error, className, replay = 0 }) {
  const frame = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const onMsg = (e) => {
      if (e.origin === location.origin && e.data?.type === "stats-overlay-ready" && e.source === frame.current?.contentWindow) setReady(true);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // `replay` changes → send the same view again, so the entry animation plays once more
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ type: "stats-overlay-preview", view: error ? null : view }, location.origin);
  }, [ready, view, error, replay]);

  return <iframe ref={frame} src={`${OBS_PATH}?preview=1`} title="Overlay preview" style={{ colorScheme: "normal" }} className={cn("pointer-events-none absolute inset-0 size-full", className)} />;
}

// Backgrounds to judge the overlay against: what's behind it on stream varies
const BACKDROPS = {
  game: { label: "Game", style: { background: "radial-gradient(ellipse at 30% 20%, #3b5f3a 0%, #24402a 35%, #142217 70%), #142217" } },
  dark: { label: "Dark", style: { background: "#0d1117" } },
  light: { label: "Light", style: { background: "linear-gradient(135deg, #c9d6df, #e8eef2)" } },
  check: { label: "Checker", style: { background: "repeating-conic-gradient(#2a2f3a 0% 25%, #1c2029 0% 50%) 0 0 / 40px 40px" } },
};

// Small 16:9 preview; click it to check the overlay full screen before going on air
export function OverlayPreview({ view, error, loading, className, onAir, busy, label }) {
  const [full, setFull] = useState(false);
  const canOpen = !error && !!view;
  return (
    <>
      <button type="button" onClick={() => canOpen && setFull(true)} disabled={!canOpen} title={canOpen ? "Preview full screen" : undefined}
        className={cn("group relative block aspect-video w-full overflow-hidden rounded-lg border border-border bg-[#0d1117] text-left", canOpen && "cursor-zoom-in hover:border-primary/60", className)}>
        <OverlayFrame view={view} error={error} />
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 p-4 text-center text-sm text-amber-300">{error}</div>
        )}
        {loading && !error && <Loader2 className="absolute right-2 top-2 size-4 animate-spin text-muted-foreground" />}
        <span className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Preview</span>
        {canOpen && (
          <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px] font-medium text-white opacity-80 transition-opacity group-hover:opacity-100">
            <Maximize2 className="size-3.5" /> Full screen
          </span>
        )}
      </button>
      {full && <FullPreview view={view} label={label} onClose={() => setFull(false)} onAir={onAir} busy={busy} />}
    </>
  );
}

// Full-screen check: the overlay at real proportions over a chosen backdrop, then ON AIR or back
export function FullPreview({ view, label, onClose, onAir, busy }) {
  const [bg, setBg] = useState(() => localStorage.getItem("overlay.backdrop") || "game");
  const [replay, setReplay] = useState(0);
  useEffect(() => { try { localStorage.setItem("overlay.backdrop", bg); } catch { /* storage off */ } }, [bg]);

  // Esc closes only this (capture on window runs before the dialog's own Escape handler)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  async function goLive() {
    const ok = await onAir?.();
    if (ok !== false) onClose();
  }

  return createPortal(
    <div className="fixed inset-0 z-[90] flex flex-col bg-black animate-in fade-in">
      {/* stage: largest 16:9 that fits */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-3">
        <div className="relative aspect-video max-h-full w-full max-w-[calc((100vh-5.5rem)*16/9)] overflow-hidden rounded-lg ring-1 ring-white/10" style={BACKDROPS[bg]?.style}>
          <OverlayFrame view={view} replay={replay} />
        </div>
      </div>
      {/* controls */}
      <div className="flex flex-wrap items-center gap-3 border-t border-white/10 bg-card px-4 py-3">
        <span className="rounded bg-secondary px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Preview · not on air</span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
        <div className="flex items-center gap-1 rounded-lg border border-border p-0.5">
          {Object.entries(BACKDROPS).map(([k, b]) => (
            <button key={k} type="button" onClick={() => setBg(k)}
              className={cn("rounded-md px-2.5 py-1 text-xs font-medium transition-colors", bg === k ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {b.label}
            </button>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={() => setReplay((n) => n + 1)} title="Play the entry animation again">
          <RotateCcw /> Replay
        </Button>
        <Button variant="outline" onClick={onClose}>
          <X /> Back <span className="text-[10px] text-muted-foreground">Esc</span>
        </Button>
        {onAir && (
          <Button onClick={goLive} disabled={busy} className="h-11 bg-red-600 px-6 text-base font-semibold text-white hover:bg-red-600/90">
            <Radio /> ON AIR
          </Button>
        )}
      </div>
    </div>,
    document.body
  );
}
