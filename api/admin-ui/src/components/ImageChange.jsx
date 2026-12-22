import { useState } from "react";
import { ArrowRight, ImageOff, Loader2 } from "lucide-react";
import { readFileAsDataUrl } from "@/lib/api";
import { cn, localUrl } from "@/lib/utils";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

// How the server stores each kind of picture, so the preview shows what will really be saved
export const SHAPES = {
  logo: { box: "aspect-square", fit: "object-contain p-3" },            // team / theme logo: whole picture
  photo: { box: "aspect-[302/602] w-28", fit: "object-cover object-top" }, // player photo: cropped, face kept
  background: { box: "aspect-video", fit: "object-cover" },              // 1920x1080, cropped to fill
};

// A picture change waits here: pick a file, see it next to the current one, then Save or Cancel.
// Nothing reaches the server before Save, so Cancel keeps the old picture. Also for removing one.
//   const pic = useImageChange();
//   <input type="file" onChange={(e) => pic.pick(e.target.files[0], { title, before, shape, save: (dataUrl) => api(...) })} />
//   <button onClick={() => pic.remove({ title, before, shape, save: () => api(... DELETE) })} />
//   <ImageChangeDialog pic={pic} />
export function useImageChange({ maxMb = 10, onError } = {}) {
  const [pending, setPending] = useState(null); // { title, before, after, shape, note, save, removing }
  const [busy, setBusy] = useState(false);
  async function pick(file, opts) {
    if (!file) return;
    if (file.size > maxMb * 1024 * 1024) return onError?.(`File too large (max ${maxMb} MB)`);
    try {
      setPending({ ...opts, after: await readFileAsDataUrl(file), removing: false });
    } catch (err) {
      onError?.(err.message);
    }
  }
  const remove = (opts) => setPending({ ...opts, after: null, removing: true });
  async function confirm() {
    setBusy(true);
    try {
      await pending.save(pending.after);
      setPending(null);
    } catch (err) {
      onError?.(err.message); // keep the dialog: try again or cancel
    } finally {
      setBusy(false);
    }
  }
  return { pending, busy, pick, remove, confirm, cancel: () => !busy && setPending(null) };
}

export function ImageChangeDialog({ pic }) {
  const p = pic.pending;
  const shape = SHAPES[p?.shape] || SHAPES.logo;
  return (
    <Dialog open={!!p} onClose={pic.cancel} title={p?.title} className="max-w-2xl"
      description={p?.removing ? "The picture below is removed when you press Remove. Cancel keeps it." : "Nothing changes until you press Save. Cancel keeps the current picture."}
      footer={p && <>
        <Button variant="outline" onClick={pic.cancel} disabled={pic.busy}>Cancel</Button>
        <Button variant={p.removing ? "destructive" : "default"} onClick={pic.confirm} disabled={pic.busy}>
          {pic.busy && <Loader2 className="animate-spin" />} {p.removing ? "Remove" : "Save"}
        </Button>
      </>}>
      {p && (
        <div className="space-y-3">
          <div className="flex items-center justify-center gap-3">
            <Pane label="Now" url={p.before} shape={shape} />
            <ArrowRight className="size-5 shrink-0 text-muted-foreground" />
            <Pane label={p.removing ? "After" : "New"} url={p.after} shape={shape} highlight={!p.removing} />
          </div>
          {p.note && <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">{p.note}</p>}
        </div>
      )}
    </Dialog>
  );
}

function Pane({ label, url, shape, highlight }) {
  const src = url?.startsWith("data:") ? url : localUrl(url || "");
  return (
    <div className={cn("min-w-0 space-y-1.5", shape.box.includes("w-") ? "" : "flex-1")}>
      <div className={cn("text-xs font-medium", highlight ? "text-primary" : "text-muted-foreground")}>{label}</div>
      <div className={cn("flex items-center justify-center overflow-hidden rounded-lg border bg-[repeating-conic-gradient(#2a2f3a_0%_25%,#1c2029_0%_50%)] bg-[length:20px_20px]",
        shape.box, highlight ? "border-primary/60" : "border-border")}>
        {url ? <img src={src} alt="" className={cn("size-full", shape.fit)} />
          : <span className="flex flex-col items-center gap-1 text-xs text-muted-foreground"><ImageOff className="size-5" /> None</span>}
      </div>
    </div>
  );
}
