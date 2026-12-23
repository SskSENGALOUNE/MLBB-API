// Event overlays: each event (tournament) with a design of its own is a folder in public/events/<event>/:
//   <page>.html     one overlay page, served at /events/<event>/<page> (e.g. /events/lwc/draft)
//   assets/         its pictures, served at /events/<event>/assets/... (pages use relative "assets/x.png")
//   event.json      { "name": "...", "pages": [{ "label": "Draft", "path": "draft", "demo": "draft?demo=1" }],
//                     "json": [{ "label": "Draft", "path": "/draftv2", "note": "draft" }] }
//                   (optional: without it every .html is listed by its file name; json = data its pages read)
// All of them read the same data endpoints (/draftv2, /ingame, /postdata, /win_mvp) and share
// public/events/core.js. An event is on unless switched off in the admin (Settings > Events): an
// event that is off answers every page with an empty transparent page, so a vMix input left on it
// shows nothing, and comes back by itself when the event is switched on again.
const fs = require("fs");
const path = require("path");
const express = require("express");

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const RESERVED = new Set(["status", "assets"]); // not page names

function readEvent(dir, slug) {
  if (!SLUG.test(slug)) return null;
  const folder = path.join(dir, slug);
  let files;
  try { files = fs.readdirSync(folder); } catch { return null; }
  const html = files.filter(f => f.endsWith(".html")).map(f => f.slice(0, -5)).filter(p => SLUG.test(p) && !RESERVED.has(p));
  if (!html.length) return null;
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(folder, "event.json"), "utf8")); } catch { /* none or broken: defaults */ }
  const pages = Array.isArray(meta.pages) && meta.pages.length
    ? meta.pages.filter(p => p && typeof p.path === "string").map(p => ({ label: String(p.label || p.path), path: p.path, demo: p.demo || "" }))
    : html.map(p => ({ label: p, path: p, demo: `${p}?demo=1` }));
  // the data endpoints its pages read (listed on /endpoints)
  const json = Array.isArray(meta.json) ? meta.json.filter(j => j && typeof j.path === "string" && j.path.startsWith("/"))
    .map(j => ({ label: String(j.label || j.path), url: j.path, note: String(j.note || "") })) : [];
  return { slug, name: String(meta.name || slug), pages, json, files: html };
}

// Every event folder, with on/off from flags ({ slug: false } = off) and full page URLs
function listEvents(dir, flags = {}) {
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); } catch { return []; }
  return names.map(slug => readEvent(dir, slug)).filter(Boolean)
    .map(e => ({
      slug: e.slug, name: e.name, on: flags[e.slug] !== false,
      pages: e.pages.map(p => ({ label: p.label, url: `/events/${e.slug}/${p.path}`, demo: p.demo ? `/events/${e.slug}/${p.demo}` : "" })),
      json: e.json,
    }))
    .sort((a, b) => Number(b.on) - Number(a.on) || a.name.localeCompare(b.name));
}

// The page an event that is off sends: nothing to see; reloads once the event is on again
const offPage = slug => `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Off</title>
<style>html, body { margin: 0; background: transparent; }</style></head>
<body><script>
setInterval(async () => {
  try { const s = await (await fetch("/events/${slug}/status", { cache: "no-store" })).json(); if (s.on) location.reload(); } catch (e) {}
}, 10000);
</script></body></html>`;

// getFlags(): the { slug: false } map from settings; setFlag(slug, on) saves one
function mountEvents(app, { dir, getFlags, setFlag, liveOnly }) {
  const isOn = slug => getFlags()[slug] !== false;
  const statics = new Map();

  app.get("/events/core.js", (req, res) => res.sendFile(path.join(dir, "core.js"), { headers: { "Cache-Control": "no-cache" } }));

  app.use("/events/:event/assets", (req, res, next) => {
    const slug = req.params.event;
    if (!SLUG.test(slug)) return res.status(404).end();
    if (!statics.has(slug)) statics.set(slug, express.static(path.join(dir, slug, "assets"), { fallthrough: false }));
    statics.get(slug)(req, res, err => (err ? res.status(err.status || 404).end() : next()));
  });

  app.get("/events/:event/status", (req, res) => {
    const ev = readEvent(dir, req.params.event);
    if (!ev) return res.status(404).json({ error: "no such event" });
    res.set("Cache-Control", "no-store").json({ event: ev.slug, on: isOn(ev.slug) });
  });

  app.get("/events/:event/:page", (req, res, next) => {
    const { event, page } = req.params;
    const ev = readEvent(dir, event);
    if (!ev || !ev.files.includes(page)) return next();
    // pages load "assets/..." relative to their own address, so no trailing slash
    if (req.path.endsWith("/")) return res.redirect(301, req.originalUrl.replace(/\/(\?|$)/, "$1"));
    res.set("Cache-Control", "no-cache");
    if (!isOn(ev.slug)) return res.type("html").send(offPage(ev.slug));
    res.sendFile(path.join(dir, ev.slug, `${page}.html`));
  });

  app.get("/api/events", (req, res) => res.json({ events: listEvents(dir, getFlags()) }));

  app.post("/api/events/:event", liveOnly, (req, res) => {
    const ev = readEvent(dir, req.params.event);
    if (!ev) return res.status(404).json({ error: "ไม่พบงานนี้" });
    setFlag(ev.slug, !!req.body?.on);
    res.json({ event: ev.slug, on: isOn(ev.slug) });
  });
}

module.exports = { mountEvents, listEvents, readEvent, SLUG };
