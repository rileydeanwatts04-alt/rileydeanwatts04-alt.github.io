// Musi in a phone browser, for a host that only holds the starter files. Everything else comes from the published update.
// Musi in a phone browser. Keeps the newest published update on the phone, the same one the computer apps use, and opens without internet.
const API = "https://hhhbawzndqnnigjtlooa.supabase.co", KEY = "sb_publishable_FsCzcqr90f4SuYkeiwg0jg_kKYFv1N4";
const NOTES = "musi-notes", HOST = "musi-host", TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", webmanifest: "application/manifest+json", txt: "text/plain; charset=utf-8", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", ico: "image/x-icon", woff2: "font/woff2", woff: "font/woff", mp3: "audio/mpeg" };
const note = async (k) => { const r = await (await caches.open(NOTES)).match("/" + k); return r ? r.text() : ""; };
const write = async (k, v) => (await caches.open(NOTES)).put("/" + k, new Response(String(v)));
const wipe = async (keep) => { for (const k of await caches.keys()) if (/^musi-\d+$/.test(k) && k !== keep) await caches.delete(k); };
addEventListener("install", () => skipWaiting());
addEventListener("activate", (e) => e.waitUntil(clients.claim()));
// The page says so once it has started. An update that never starts is dropped after three tries.
addEventListener("message", (e) => { if (e.data?.started) e.waitUntil(write("started", e.data.started)); });

async function update() {
  const rows = await (await fetch(`${API}/rest/v1/app_config?key=eq.release&select=value`, { headers: { apikey: KEY } })).json();
  const r = rows[0] && JSON.parse(rows[0].value), now = await note("current"); if (!r) return { ok: true, changed: false };
  const host = await fetch("/version.json", { cache: "no-store" }).then((x) => x.json()).then((x) => x.build, () => 0);
  if (r.build <= host) { await write("current", ""); await wipe(""); return { ok: true, changed: !!now }; }
  if (String(r.build) === now) return { ok: true, changed: true };
  if (String(r.build) === (await note("bad")) || !/^\d+\.musi$/.test(r.file)) return { ok: false };
  const res = await fetch(`${API}/storage/v1/object/public/updates/${r.file}`); if (!res.ok) throw new Error("Download failed");
  const bytes = await res.arrayBuffer(), sum = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
  if (sum !== r.sha256) throw new Error("Damaged update");
  const pack = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  if (pack.app !== "musi" || pack.build !== r.build || !pack.files["home/index.html"]) throw new Error("Not a Musi update");
  const name = `musi-${r.build}`, box = await caches.open(name);
  for (const [path, data] of Object.entries(pack.files)) await box.put("/" + encodeURI(path), new Response(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), { headers: { "Content-Type": TYPES[path.split(".").pop()] || "application/octet-stream" } }));
  await write("tries", 0); await write("current", r.build); await wipe(name); return { ok: true, changed: true };
}
let doing = null;
const once = () => (doing ??= update().catch((e) => ({ ok: false, why: e.message })).finally(() => { doing = null; }));

// iPhones ask for sound in pieces, so answer with just the piece they want.
async function piece(res, want) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(want || ""); if (!m || res.status !== 200) return res;
  const all = await res.arrayBuffer(), size = all.byteLength, from = m[1] ? +m[1] : Math.max(0, size - +m[2]), to = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  return from > to ? new Response("", { status: 416, headers: { "Content-Range": `bytes */${size}` } }) : new Response(all.slice(from, to + 1), { status: 206, headers: { "Content-Type": res.headers.get("Content-Type"), "Content-Range": `bytes ${from}-${to}/${size}`, "Accept-Ranges": "bytes", "Content-Length": to - from + 1 } });
}
async function answer(req, path) {
  const page = req.mode === "navigate"; let now = await note("current");
  
  // Look for a newer Musi in the background at most every ten minutes. It is used the next time Musi opens.
  if (now && page && Date.now() - +(await note("looked")) > 600000) { await write("looked", Date.now()); once(); }
  const names = /\.[a-z0-9]+$/i.test(path) ? [path] : [path.replace(/\/*$/, "/index.html")];
  if (now) { const box = await caches.open(`musi-${now}`); for (const n of names) { const hit = await box.match(n); if (hit) return piece(hit, req.headers.get("range")); } const lost = page && (await box.match("/404.html")); if (lost) return new Response(lost.body, { status: 404, headers: lost.headers }); }
  const host = await caches.open(HOST);
  try { const res = await fetch(req); if (res.status === 200 && res.type === "basic" && !res.redirected) await host.put(names[0], res.clone()); return res; }
  catch (e) { const hit = await host.match(names[0]); if (hit) return piece(hit, req.headers.get("range")); throw e; }
}
addEventListener("fetch", (e) => {
  const u = new URL(e.request.url); if (u.origin !== location.origin || e.request.method !== "GET" || u.pathname === "/sw.js" || u.pathname === "/") return; // "/" is the download page
  if (u.pathname === "/__update") return e.respondWith(once().then((r) => new Response(JSON.stringify(r), { headers: { "Content-Type": "application/json" } })));
  e.respondWith(answer(e.request, u.pathname));
});
