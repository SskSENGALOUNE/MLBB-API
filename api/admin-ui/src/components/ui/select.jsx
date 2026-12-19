import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

// Turn <option>/<optgroup> children (also inside arrays and fragments) into a flat list
function readOptions(children, group = null, out = []) {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) return readOptions(child.props.children, group, out);
    if (child.type === "optgroup") return readOptions(child.props.children, child.props.label, out);
    if (child.type === "option") {
      const label = child.props.children;
      const text = Children.toArray(label).filter((c) => typeof c === "string" || typeof c === "number").join("");
      out.push({
        value: String(child.props.value ?? text),
        label,
        text,
        disabled: !!child.props.disabled,
        group,
      });
    }
  });
  return out;
}

/**
 * Styled dropdown that keeps the native <select> interface, so callers don't change:
 *   <Select value={v} onChange={(e) => set(e.target.value)}><option value="a">A</option>…</Select>
 * className styles the trigger. A hidden native select carries required/name for forms.
 * The list opens in a portal (fixed position), so dialogs and scroll areas never clip it.
 */
export function Select({ value, defaultValue, onChange, children, className, disabled, required, name, id, placeholder, searchable }) {
  const options = useMemo(() => readOptions(children), [children]);
  const [inner, setInner] = useState(defaultValue ?? "");
  const current = String(value ?? inner ?? "");
  const selected = options.find((o) => o.value === current);

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState(null);
  const trigger = useRef(null);
  const list = useRef(null);
  const typed = useRef({ text: "", at: 0 });
  const listId = useId();
  const canSearch = searchable ?? options.length > 8;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.text.toLowerCase().includes(q)) : options;
  }, [options, query]);

  function choose(o) {
    if (!o || o.disabled) return;
    if (value === undefined) setInner(o.value);
    if (o.value !== current) onChange?.({ target: { value: o.value, name }, currentTarget: { value: o.value, name } });
    setOpen(false);
    trigger.current?.focus();
  }

  function place() {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const up = below < 260 && r.top > below;
    setPos({ left: r.left, width: r.width, top: up ? undefined : r.bottom + 6, bottom: up ? window.innerHeight - r.top + 6 : undefined, maxHeight: Math.max(160, Math.min(320, (up ? r.top : below) - 16)) });
  }

  function openList() {
    if (disabled) return;
    place();
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === current)));
    setOpen(true);
  }

  // keep the list attached while the page scrolls or resizes; close on outside click
  useLayoutEffect(() => {
    if (!open) return;
    const onMove = () => place();
    const onDown = (e) => {
      if (trigger.current?.contains(e.target) || list.current?.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  // keep the highlighted row in view
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function step(from, dir) {
    for (let i = from + dir; i >= 0 && i < shown.length; i += dir) if (!shown[i].disabled) return i;
    return from;
  }

  function onKey(e) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); openList(); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => step(i, 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => step(i, -1)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(step(-1, 1)); }
    else if (e.key === "End") { e.preventDefault(); setActive(step(shown.length, -1)); }
    else if (e.key === "Enter") { e.preventDefault(); choose(shown[active]); }
    else if (e.key === "Tab") setOpen(false);
    else if (!canSearch && e.key.length === 1) {
      // type-ahead: jump to the first option starting with what was typed
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + e.key.toLowerCase(), at: now };
      const i = shown.findIndex((o) => !o.disabled && o.text.toLowerCase().startsWith(typed.current.text));
      if (i >= 0) setActive(i);
    }
  }

  const label = selected ? selected.label : placeholder || options.find((o) => o.value === "")?.label || "—";
  const isPlaceholder = !selected || selected.value === "";

  return (
    <div className="relative">
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKey}
        className={cn(
          "flex h-10 w-full items-center gap-2 rounded-lg border border-input bg-background px-3 text-left text-sm shadow-sm transition-colors",
          "hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background",
          "disabled:cursor-not-allowed disabled:opacity-50",
          open && "border-primary ring-2 ring-primary/25",
          className
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", isPlaceholder && "text-muted-foreground")}>{label}</span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180 text-primary")} />
      </button>

      {/* keeps native form behaviour (required / name) */}
      <select tabIndex={-1} aria-hidden="true" name={name} required={required} value={current} onChange={() => {}}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0">
        {options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.text}</option>)}
      </select>

      {open && pos && createPortal(
        <div ref={list} id={listId} role="listbox" onKeyDown={onKey}
          style={{ position: "fixed", left: pos.left, width: Math.max(pos.width, 180), top: pos.top, bottom: pos.bottom, zIndex: 100 }}
          className="overflow-hidden rounded-xl border border-border bg-card text-sm shadow-2xl shadow-black/40 ring-1 ring-black/5 animate-in fade-in">
          {canSearch && (
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="size-4 shrink-0 text-muted-foreground" />
              <input autoFocus value={query} placeholder="Search…" onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
            </div>
          )}
          <div className="overflow-y-auto p-1" style={{ maxHeight: pos.maxHeight }}>
            {shown.length === 0 && <div className="px-3 py-6 text-center text-xs text-muted-foreground">No match</div>}
            {shown.map((o, i) => {
              const header = o.group && (i === 0 || shown[i - 1].group !== o.group);
              const isSel = o.value === current;
              return (
                <Fragment key={`${o.group ?? ""}:${o.value}`}>
                  {header && <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold text-muted-foreground">{o.group}</div>}
                  <div
                    role="option"
                    aria-selected={isSel}
                    aria-disabled={o.disabled}
                    data-i={i}
                    onMouseEnter={() => !o.disabled && setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(o)}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2",
                      i === active && !o.disabled && "bg-secondary",
                      isSel && "font-semibold text-primary",
                      o.disabled && "cursor-default text-muted-foreground/60"
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {isSel && <Check className="size-4 shrink-0" />}
                  </div>
                </Fragment>
              );
            })}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
