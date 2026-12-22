// Event themes: colours, fonts, logo and background shared by a tournament's overlays.
// The overlays read CSS variables (--t-*) and fall back to their own built-in look when one is not
// set, so an empty theme looks exactly like the overlays did before themes existed.

// Fonts the admin can pick: Google Fonts, with the weights each one has (asking Google for a weight
// a font doesn't have fails the whole stylesheet). Lao and Thai text always falls back to Noto Sans.
const FONTS = {
  "Anton": "", "Bebas Neue": "", "Russo One": "", "Black Ops One": "",
  "Oswald": "wght@400;500;600;700", "Teko": "wght@400;500;600;700", "Saira Condensed": "wght@400;500;600;700",
  "Barlow Condensed": "wght@400;500;600;700", "Rajdhani": "wght@400;500;600;700", "Kanit": "wght@400;500;600;700",
  "Chakra Petch": "wght@400;500;600;700", "Roboto Condensed": "wght@400;500;700", "Montserrat": "wght@400;500;600;700",
  // with Lao letters (the others show Lao names in Noto Sans Lao)
  "Phetsarath": "wght@400;700", "Noto Sans Lao": "wght@400;500;600;700", "Noto Sans Lao Looped": "wght@400;500;600;700"
};
const LAO_FONTS = ["Phetsarath", "Noto Sans Lao", "Noto Sans Lao Looped"];
const DEFAULT_FONTS = { head: "Anton", body: "Oswald" };
const isHex = v => /^#[0-9a-f]{6}$/i.test(v || "");

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = c => `#${c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
const mix = (hex, to, amount) => { const a = rgb(hex), b = rgb(to); return toHex(a.map((v, i) => v + (b[i] - v) * amount)); };

// Google Fonts stylesheet for the fonts a theme picked (null when it keeps the defaults)
function fontsUrl(families) {
  const list = [...new Set(families)].filter(f => f in FONTS); // also a default: not every overlay loads both
  if (!list.length) return null;
  return "https://fonts.googleapis.com/css2?" +
    list.map(f => `family=${f.replace(/ /g, "+")}${FONTS[f] ? `:${FONTS[f]}` : ""}`).join("&") + "&display=swap";
}

// Fields from the admin form
function cleanTheme(body) {
  const color = v => (isHex(String(v || "").trim()) ? String(v).trim().toLowerCase() : "");
  const font = v => (String(v || "") in FONTS ? String(v) : "");
  // 0-90 %, in steps of 5; missing: the default
  const fade = (v, d) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? d
    : Math.min(90, Math.max(0, Math.round(Number(v) / 5) * 5)));
  return {
    name: String(body?.name ?? "").trim().slice(0, 60),
    primary_color: color(body?.primary_color),
    secondary_color: color(body?.secondary_color),
    font_head: font(body?.font_head),
    font_body: font(body?.font_body),
    fade_stats: fade(body?.fade_stats, 60),
    fade_mvp: fade(body?.fade_mvp, 30)
  };
}

const fadeOf = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.min(90, Math.max(0, Number(v))) : d);

// What the overlays get: CSS variables (only those the theme sets) and the fonts stylesheet
function themeVars(theme, { logo, background } = {}) {
  const vars = {};
  if (theme && isHex(theme.primary_color)) {
    const p = theme.primary_color;
    vars["--t-primary"] = p;
    vars["--t-primary-rgb"] = rgb(p).join(", ");
    vars["--t-primary-bright"] = mix(p, "#ffffff", 0.2);
    vars["--t-primary-deep"] = mix(p, "#000000", 0.3);
    vars["--t-primary-soft"] = mix(p, "#ffffff", 0.65);
  }
  if (theme && isHex(theme.secondary_color)) {
    vars["--t-second"] = theme.secondary_color;
    vars["--t-second-rgb"] = rgb(theme.secondary_color).join(", ");
    vars["--t-second-soft"] = mix(theme.secondary_color, "#ffffff", 0.5);
    vars["--t-second-deep"] = mix(theme.secondary_color, "#000000", 0.3);
  }
  if (theme?.font_head) vars["--t-font-head"] = `"${theme.font_head}"`;
  if (theme?.font_body) vars["--t-font-body"] = `"${theme.font_body}"`;
  const fadeStats = fadeOf(theme?.fade_stats, 60), fadeMvp = fadeOf(theme?.fade_mvp, 30);
  // the MVP card is a light design (dark text): a light veil over the photo
  if (background) vars["--t-bg"] = `linear-gradient(rgba(238, 242, 247, ${fadeMvp / 100}), rgba(238, 242, 247, ${fadeMvp / 100})), url("${background}")`;
  return {
    id: theme?.id || null, name: theme?.name || "",
    fade_stats: fadeStats, fade_mvp: fadeMvp,
    vars, fonts_url: fontsUrl([theme?.font_head, theme?.font_body]),
    logo: logo || null, background: background || null
  };
}

module.exports = { FONTS, LAO_FONTS, DEFAULT_FONTS, cleanTheme, themeVars, fontsUrl };
