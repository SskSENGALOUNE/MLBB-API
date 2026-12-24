import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// A quick, styled tooltip for everything in the admin that has a title (icon buttons above all), so hovering an
// icon says what it does. The browser's own tooltip waits about a second and is easy to miss.
// Mounted once (main.jsx); on first hover an element's title moves to data-tip so the native one doesn't show too.
export function HoverTips() {
  const [tip, setTip] = useState(null); // { text, x, y, below }
  const box = useRef(null);
  const [shift, setShift] = useState(0);

  useEffect(() => {
    let timer = 0;
    let current = null;
    const hide = () => { clearTimeout(timer); current = null; setTip(null); };
    const over = (e) => {
      const el = e.target.closest?.("[title], [data-tip]");
      if (el === current) return;
      if (!el) return hide();
      if (el.hasAttribute("title")) { // React may set a new title later: it is picked up on the next hover
        const t = el.getAttribute("title");
        el.removeAttribute("title");
        if (t) el.dataset.tip = t;
      }
      const text = el.dataset.tip;
      hide();
      if (!text) return;
      current = el;
      timer = setTimeout(() => {
        if (current !== el || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const below = r.top < 44; // no room above (top of the window): show it underneath
        setTip({ text, x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, below });
      }, 200);
    };
    const out = (e) => { if (current && !current.contains(e.relatedTarget)) hide(); };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("pointerdown", hide);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("pointerdown", hide);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  // keep it inside the window near the left / right edge
  useLayoutEffect(() => {
    if (!tip || !box.current) return setShift(0);
    const r = box.current.getBoundingClientRect();
    const half = r.width / 2;
    setShift(Math.max(8 + half - tip.x, Math.min(0, window.innerWidth - 8 - half - tip.x)));
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div ref={box} role="tooltip"
      className="pointer-events-none fixed z-[200] max-w-xs rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background shadow-lg animate-in fade-in"
      style={{ left: tip.x + shift, top: tip.y, transform: `translate(-50%, ${tip.below ? "0" : "-100%"})` }}>
      {tip.text}
    </div>,
    document.body
  );
}
