import { createContext, useContext, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, XCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

const ToastContext = createContext(null);
let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const remove = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (message, type = "info") => {
      const id = nextId++;
      setToasts((t) => [...t, { id, message, type }]);
      setTimeout(() => remove(id), 3200);
    },
    [remove]
  );

  const toast = {
    ok: (m) => push(m, "ok"),
    error: (m) => push(m, "error"),
    info: (m) => push(m, "info"),
  };

  return (
    <ToastContext.Provider value={toast}>
      {children}
      {createPortal(
        <div className="fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
          {toasts.map((t) => {
            const Icon = t.type === "ok" ? CheckCircle2 : t.type === "error" ? XCircle : Info;
            return (
              <div
                key={t.id}
                className={cn(
                  "flex items-start gap-3 rounded-lg border bg-card p-3 text-sm shadow-lg animate-in slide-in-from-right-4",
                  t.type === "ok" && "border-emerald-600/40",
                  t.type === "error" && "border-destructive/50"
                )}
              >
                <Icon
                  className={cn(
                    "mt-0.5 size-4 shrink-0",
                    t.type === "ok" && "text-emerald-500",
                    t.type === "error" && "text-destructive",
                    t.type === "info" && "text-primary"
                  )}
                />
                <span className="flex-1">{t.message}</span>
              </div>
            );
          })}
        </div>,
        document.body
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
