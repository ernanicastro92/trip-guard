/*
 * Uber Trip Guard — content script (runs in the page's MAIN world).
 *
 * Reads the live status poll the Uber share page already makes to
 * `m.uber.com/go/graphql`, decodes the planned route, and flags on screen
 * when the car strays from that route or the destination changes.
 *
 * On-screen only for now: a HUD (top-right) and a banner (top). No network
 * calls, no data leaves the page. Notification hooks are stubbed at the bottom.
 */
(() => {
  "use strict";
  if (window.__uberGuard) return; // never double-install

  // ---- tunables ----
  const OFF_ROUTE_M = 250; // metres off the planned line that count as a deviation
  const CONFIRM = 3; // consecutive off-route polls before firing (debounce GPS jitter)
  const DEST_MOVE_M = 120; // dropoff moving more than this = destination changed

  // ---- geo helpers (metres, city-scale equirectangular projection) ----
  const MPD = 111320; // metres per degree of latitude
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
  function haversine(a, b) {
    const R = 6371000, rad = (d) => (d * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const x = Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  // Google-style encoded polyline (precision 5).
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

  // ---- on-screen UI (created lazily; body may not exist at document_start) ----
  // Built from DOM nodes with textContent only — no innerHTML, no XSS surface.
  let hud = null, banner = null;
  const ui = {}; // references to the value nodes we update each tick
  function makeRow(label) {
    const row = document.createElement("div");
    const l = document.createElement("span");
    l.textContent = label + ": ";
    l.style.color = "#888";
    const v = document.createElement("b");
    row.append(l, v);
    return { row, v };
  }
  function ensureUI() {
    if (hud || !document.body) return;
    hud = document.createElement("div");
    hud.style.cssText =
      "position:fixed;top:12px;right:12px;z-index:2147483647;font:13px/1.4 system-ui;" +
      "background:#111;color:#fff;padding:10px 12px;border-radius:10px;min-width:200px;" +
      "box-shadow:0 8px 30px rgba(0,0,0,.4);border:1px solid #333";

    const title = document.createElement("b");
    title.textContent = "Uber Guard";
    const waiting = document.createElement("div");
    waiting.textContent = "armed — waiting for next poll…";
    waiting.style.color = "#888";
    ui.waiting = waiting;

    const status = makeRow("status");
    const dev = makeRow("deviation");
    const eta = makeRow("ETA");
    const updated = document.createElement("div");
    updated.style.color = "#888";
    ui.status = status.v;
    ui.dev = dev.v;
    ui.eta = eta.v;
    ui.updated = updated;

    // rows start hidden until the first tick fills them
    for (const r of [status.row, dev.row, eta.row]) r.style.display = "none";
    hud.append(title, waiting, status.row, dev.row, eta.row, updated);
    document.body.appendChild(hud);

    banner = document.createElement("div");
    banner.style.cssText =
      "position:fixed;top:0;left:0;right:0;z-index:2147483647;display:none;background:#d70015;" +
      "color:#fff;font:700 18px/1.3 system-ui;padding:16px;text-align:center;" +
      "box-shadow:0 4px 20px rgba(0,0,0,.5)";
    document.body.appendChild(banner);
  }
  function showBanner(msg) {
    ensureUI();
    if (!banner) return;
    banner.textContent = "⚠ " + msg;
    banner.style.display = "block";
    try { navigator.vibrate?.([200, 100, 200]); } catch (_) {}
  }

  // ---- state + flags ----
  let route = null, dest = null, offStreak = 0;
  const fired = new Set();
  function flag(key, msg) {
    if (fired.has(key)) return;
    fired.add(key);
    console.warn("[uberGuard]", msg);
    showBanner(msg);
    notify(key, msg); // stub — see bottom
  }

  function onTick(status) {
    const c = status.coordinate;
    if (!c) return;
    const pos = { lat: c.latitude, lng: c.longitude };
    const trip = status.trips && status.trips[0];

    // lock the planned route + destination once, at the start of the trip
    if (!route && trip && trip.polylines && trip.polylines.length) {
      route = trip.polylines.flatMap((seg) => decodePolyline(seg.polyline));
      const drop = trip.waypoints?.find((w) => w.type === "Dropoff") || trip.waypoints?.at(-1);
      if (drop?.coordinate) dest = { lat: drop.coordinate.latitude, lng: drop.coordinate.longitude };
      console.log("[uberGuard] baseline locked:", route.length, "points");
    }

    // deviation from the planned route
    let dev = null;
    if (route) {
      dev = distToRoute(pos, route);
      offStreak = dev > OFF_ROUTE_M ? offStreak + 1 : 0;
      if (offStreak >= CONFIRM) flag("OFF_ROUTE", `Off planned route by ${Math.round(dev)} m`);
    }

    // destination changed mid-trip
    const drop = trip?.waypoints?.find((w) => w.type === "Dropoff") || trip?.waypoints?.at(-1);
    if (dest && drop?.coordinate) {
      const moved = haversine(dest, { lat: drop.coordinate.latitude, lng: drop.coordinate.longitude });
      if (moved > DEST_MOVE_M) flag("DEST_CHANGED", `Destination changed (${Math.round(moved)} m)`);
    }

    // HUD
    ensureUI();
    if (hud) {
      const eta = trip?.etaToDestination ?? trip?.eta;
      const off = offStreak >= CONFIRM;
      ui.waiting.style.display = "none";
      for (const node of [ui.status.parentNode, ui.dev.parentNode, ui.eta.parentNode]) {
        node.style.display = "";
      }
      ui.status.textContent = off ? "OFF ROUTE" : "on route";
      ui.status.style.color = off ? "#ff453a" : "#30d158";
      ui.dev.textContent = dev == null ? "…" : Math.round(dev) + " m";
      ui.dev.style.color = "#fff";
      ui.eta.textContent = eta != null ? eta + "s" : "…";
      ui.eta.style.color = "#fff";
      ui.updated.textContent = "updated " + new Date().toLocaleTimeString();
    }
  }

  // ---- hook the poll: the share page fetches /go/graphql via XHR ----
  const O = XMLHttpRequest.prototype.open;
  const S = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u, ...rest) {
    this.__uberUrl = u;
    return O.call(this, m, u, ...rest);
  };
  XMLHttpRequest.prototype.send = function (body) {
    if (String(this.__uberUrl).includes("/go/graphql")) {
      this.addEventListener("load", () => {
        try {
          const s = JSON.parse(this.responseText)?.data?.status;
          if (s) onTick(s);
        } catch (_) {}
      });
    }
    return S.call(this, body);
  };

  // build the HUD as soon as the body is available
  if (document.body) ensureUI();
  else document.addEventListener("DOMContentLoaded", ensureUI, { once: true });

  // ---- notification stub (fill in later: webhook / phone / desktop) ----
  function notify(_key, _msg) {
    // Intentionally empty for the on-screen-only version.
    // Later: postMessage to an isolated-world bridge that calls chrome.notifications,
    // or POST to your own webhook. See README.
  }

  // ---- control handle ----
  window.__uberGuard = {
    stop() {
      XMLHttpRequest.prototype.open = O;
      XMLHttpRequest.prototype.send = S;
      hud?.remove();
      banner?.remove();
      delete window.__uberGuard;
      console.log("[uberGuard] stopped");
    },
    reset() {
      route = null; dest = null; offStreak = 0; fired.clear();
      if (banner) banner.style.display = "none";
    },
  };
  console.log("[uberGuard] armed. Run __uberGuard.stop() in the console to remove.");
})();
