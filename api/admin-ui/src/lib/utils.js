import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

// Strip the host so images served by whatever host runs the app still load (VPS-portable)
export function localUrl(url) {
  return (url || "").replace(/^https?:\/\/[^/]+/, "");
}
