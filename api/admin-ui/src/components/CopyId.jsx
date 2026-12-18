import { useState } from "react";
import { Copy, Check } from "lucide-react";
import { cn } from "@/lib/utils";

// Copies text to the clipboard (falls back to a hidden textarea where the Clipboard API is blocked)
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

// Small "copy Game ID" button. Shows the id itself unless iconOnly; never triggers the parent's click.
// inButton: render as a span (role=button) for use inside another <button>.
export function CopyId({ id, iconOnly = false, inButton = false, className }) {
  const [done, setDone] = useState(false);
  if (!id) return null;
  async function onClick(e) {
    e.stopPropagation();
    e.preventDefault();
    if (await copyText(String(id))) {
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    }
  }
  const Tag = inButton ? "span" : "button";
  const extra = inButton
    ? { role: "button", tabIndex: 0, onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") onClick(e); } }
    : { type: "button" };
  return (
    <Tag {...extra} onClick={onClick} title={done ? "คัดลอกแล้ว" : `คัดลอก ID ${id}`}
      className={cn("inline-flex items-center gap-1 rounded px-1 py-0.5 font-mono text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
        done && "text-emerald-400 hover:text-emerald-400", className)}>
      {!iconOnly && <span>{id}</span>}
      {done ? <Check className="size-3.5 shrink-0" /> : <Copy className="size-3.5 shrink-0" />}
    </Tag>
  );
}
