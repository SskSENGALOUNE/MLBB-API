// Shared helpers for the three admin pages (Live / Teams / Tournaments).
const $ = id => document.getElementById(id);

// Session expired or logged out elsewhere: any API call answering 401 sends us to the login page
const rawFetch = window.fetch.bind(window);
window.fetch = async (...args) => {
  const res = await rawFetch(...args);
  if (res.status === 401) location.href = "/login";
  return res;
};

// JSON fetch that throws the server's error message
async function api(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `ไม่สำเร็จ (${res.status})`);
  return data;
}

function say(id, cls, text) {
  const el = $(id);
  if (!el) return;
  el.className = "msg " + cls;
  el.textContent = text;
}

const readFile = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error("อ่านไฟล์ไม่ได้"));
  reader.readAsDataURL(file);
});

// Image URLs from the server point at localhost:3000; use just the path so they load wherever this page is opened
const localUrl = url => { try { const u = new URL(url); return u.pathname + u.search; } catch { return url; } };

function button(text, onClick, secondary) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "small" + (secondary ? " secondary" : "");
  b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}

// Shows who is logged in and hides what their role can't use (elements are optional per page)
function applyMe(me, auth) {
  if ($("logout")) $("logout").hidden = !auth;
  if ($("myPassCard")) $("myPassCard").hidden = !auth;
  const meName = $("meName");
  if (meName) {
    meName.innerHTML = "";
    if (auth && me?.username) {
      const name = document.createElement("b");
      name.textContent = me.username;
      const role = document.createElement("span");
      role.className = "badge-role";
      role.textContent = me.role;
      meName.append(name, " ", role);
    }
  }
  document.body.classList.toggle("role-media", me?.role === "media");
}

// Wire the logout button + highlight the current nav link
document.addEventListener("DOMContentLoaded", () => {
  const lo = $("logout");
  if (lo) lo.addEventListener("click", async () => {
    await rawFetch("/api/logout", { method: "POST" }).catch(() => {});
    location.href = "/login";
  });
  for (const a of document.querySelectorAll(".nav a")) {
    if (a.getAttribute("href") === location.pathname) a.classList.add("active");
  }
});
