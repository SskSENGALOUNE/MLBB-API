// Event overlay folders (events.js)
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { listEvents, readEvent } = require("../events");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlbb-events-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };

put("lwc/draft.html", "x"); put("lwc/ingame.html", "x"); put("lwc/assets/a.png", "x");
put("lwc/event.json", JSON.stringify({ name: "Winter Clash", pages: [{ label: "Draft", path: "draft", demo: "draft?demo=1" }, { label: "Items", path: "ingame?part=items" }] }));
put("old/result.html", "x"); put("old/status.html", "x"); // no event.json; "status" is not a page name
put("empty/readme.txt", "x");                              // no pages: not an event
put("Bad Name/draft.html", "x");                           // not a valid folder name

test("events: pages from event.json, or every .html; folders without pages are skipped", () => {
  const list = listEvents(dir, { old: false });
  assert.deepEqual(list.map(e => [e.slug, e.on]), [["lwc", true], ["old", false]]); // on first
  assert.deepEqual(list[0].pages, [
    { label: "Draft", url: "/events/lwc/draft", demo: "/events/lwc/draft?demo=1" },
    { label: "Items", url: "/events/lwc/ingame?part=items", demo: "" },
  ]);
  assert.deepEqual(list[1].pages, [{ label: "result", url: "/events/old/result", demo: "/events/old/result?demo=1" }]);
  assert.deepEqual(list[1].json, []);
});

test("events: only safe names are read", () => {
  assert.equal(readEvent(dir, "../lwc"), null);
  assert.equal(readEvent(dir, "Bad Name"), null);
  assert.deepEqual(readEvent(dir, "lwc").files.sort(), ["draft", "ingame"]);
});
