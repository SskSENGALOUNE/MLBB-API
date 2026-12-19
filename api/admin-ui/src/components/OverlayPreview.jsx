import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { OBS_PATH } from "@/lib/overlay";
import { cn } from "@/lib/utils";

// The real overlay page in a small 16:9 frame. It gets the view by postMessage and never goes on air.
export function OverlayPreview({ view, error, loading, className }) {
  const frame = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const onMsg = (e) => {
      if (e.origin === location.origin && e.data?.type === "stats-overlay-ready" && e.source === frame.current?.contentWindow) setReady(true);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ type: "stats-overlay-preview", view: error ? null : view }, location.origin);
  }, [ready, view, error]);

  return (
    <div className={cn("relative aspect-video w-full overflow-hidden rounded-lg border border-border bg-[#0d1117]", className)}>
      <iframe ref={frame} src={`${OBS_PATH}?preview=1`} title="Overlay preview" className="absolute inset-0 size-full" />
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60 p-4 text-center text-sm text-amber-300">{error}</div>
      )}
      {loading && !error && <Loader2 className="absolute right-2 top-2 size-4 animate-spin text-muted-foreground" />}
      <span className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Preview</span>
    </div>
  );
}
