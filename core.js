/*
 * Trip Guard — shared core (runs in the page's MAIN world).
 *
 * Provides the on-screen HUD + banner, small geo helpers, and alert
 * de-duplication. Provider adapters (uber.js, ninetynine.js) acquire the trip
 * data, run their own detection, and drive this UI. On-screen only; no network
 * calls of its own. `notify()` is a stub for adding phone/desktop alerts later.
 */
(() => {
  "use strict";
  if (window.__tripGuard) return; // one instance per page

  // ---- geo helpers (metres) ----
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  function haversine(a, b) {
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const x = Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  // Google-style encoded polyline (precision 5). Used by the Uber adapter.
  function decodePolyline(str, precision = 5) {
    let i = 0, lat = 0, lng = 0, shift, res, byte;
    const out = [], f = Math.pow(10, precision);
    while (i < str.length) {
      shift = 0; res = 0;
      do { byte = str.charCodeAt(i++) - 63; res |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20);
      lat += res & 1 ? ~(res >> 1) : res >> 1;
      shift = 0; res = 0;
      do { byte = str.charCodeAt(i++) - 63; res |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20);
      lng += res & 1 ? ~(res >> 1) : res >> 1;
      out.push({ lat: lat / f, lng: lng / f });
    }
    return out;
  }
  // Perpendicular distance (metres) from point p to a polyline route.
  const MPD = 111320;
  const toXY = (p, ref) => ({
    x: (p.lng - ref.lng) * Math.cos((ref.lat * Math.PI) / 180) * MPD,
    y: (p.lat - ref.lat) * MPD,
  });
  function distToSeg(p, a, b) {
    const P = toXY(p, p), A = toXY(a, p), B = toXY(b, p);
    const dx = B.x - A.x, dy = B.y - A.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy));
  }
  function distToRoute(p, route) {
    let min = Infinity;
    for (let i = 1; i < route.length; i++) min = Math.min(min, distToSeg(p, route[i - 1], route[i]));
    return min;
  }

  // ---- on-screen UI (DOM + textContent only; no innerHTML) ----
  let hud = null, banner = null, titleText = "Trip Guard";
  const rows = new Map(); // label -> value node
  function makeRow(label) {
    const row = document.createElement("div");
    const l = document.createElement("span");
    l.textContent = label + ": ";
    l.style.color = "#888";
    const v = document.createElement("b");
    row.append(l, v);
    row.style.display = "none";
    return { row, v };
  }
  function ensureUI() {
    if (hud || !document.body) return;
    hud = document.createElement("div");
    hud.style.cssText =
      "position:fixed;top:12px;right:12px;z-index:2147483647;font:13px/1.4 system-ui;" +
      "background:#111;color:#fff;padding:10px 12px;border-radius:10px;min-width:210px;" +
      "box-shadow:0 8px 30px rgba(0,0,0,.4);border:1px solid #333";
    const title = document.createElement("b");
    title.textContent = titleText;
    const waiting = document.createElement("div");
    waiting.textContent = "armed — waiting for data…";
    waiting.style.color = "#888";
    const updated = document.createElement("div");
    updated.style.color = "#888";
    hud.append(title, waiting);
    hud._waiting = waiting;
    hud._updated = updated;
    hud._body = document.createElement("div");
    hud.append(hud._body, updated);
    document.body.appendChild(hud);

    banner = document.createElement("div");
    banner.style.cssText =
      "position:fixed;top:0;left:0;right:0;z-index:2147483647;display:none;background:#d70015;" +
      "color:#fff;font:700 18px/1.3 system-ui;padding:16px;text-align:center;" +
      "box-shadow:0 4px 20px rgba(0,0,0,.5)";
    document.body.appendChild(banner);
  }

  function setTitle(t) { titleText = t; if (hud) hud.firstChild.textContent = t; }

  // rows: array of { label, value, color? }
  function setHUD(fields) {
    ensureUI();
    if (!hud) return;
    hud._waiting.style.display = "none";
    for (const f of fields) {
      let r = rows.get(f.label);
      if (!r) { r = makeRow(f.label); rows.set(f.label, r); hud._body.appendChild(r.row); }
      r.row.style.display = "";
      r.v.textContent = f.value;
      r.v.style.color = f.color || "#fff";
    }
    hud._updated.textContent = "updated " + new Date().toLocaleTimeString();
  }

  const fired = new Set();
  function alert(key, msg) {
    if (fired.has(key)) return;
    fired.add(key);
    console.warn("[tripGuard]", msg);
    ensureUI();
    if (banner) {
      banner.textContent = "⚠ " + msg;
      banner.style.display = "block";
      try { navigator.vibrate?.([200, 100, 200]); } catch (_) {}
    }
    notify(key, msg);
  }

  // ---- notification stub (fill in later: webhook / phone / desktop) ----
  function notify(_key, _msg) {
    // Empty for the on-screen-only version. To add notifications: message an
    // isolated-world content script that calls chrome.notifications, or POST to
    // your own webhook. See README.
  }

  if (document.body) ensureUI();
  else document.addEventListener("DOMContentLoaded", ensureUI, { once: true });

  window.__tripGuard = {
    haversine, decodePolyline, distToRoute,
    setTitle, setHUD, alert,
    reset() { fired.clear(); if (banner) banner.style.display = "none"; },
    stop() { hud?.remove(); banner?.remove(); delete window.__tripGuard; },
  };
})();
