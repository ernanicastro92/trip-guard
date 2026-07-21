/*
 * Trip Guard — shared core (runs in the page's MAIN world).
 *
 * Provides the on-screen HUD + banner, alert sound (Web Audio), geo helpers,
 * alert de-duplication and log, and a postMessage channel to the extension's
 * isolated-world bridge (bridge.js) for desktop notifications and settings.
 *
 * MAIN world has no access to chrome.* APIs, so notifications and stored
 * settings are relayed through bridge.js. Sound and the on-screen UI are handled
 * here directly.
 */
(() => {
  "use strict";
  if (window.__tripGuard) return; // one instance per page

  // ---- settings (defaults; overwritten by bridge.js from chrome.storage) ----
  const DEFAULTS = {
    enabled: true,
    mute: false,
    volume: 0.3,
    uberOffRouteM: 250,
    uberConfirm: 3,
    uberDestMoveM: 120,
    uberEtaBalloon: true,
    ninetyDestMoveM: 150,
    ninetyPollMs: 3000,
    alerts: { OFF_ROUTE: true, DEST_CHANGED: true, ABNORMAL: true, CANCELLED: true, ETA_BALLOON: true },
  };
  let settings = { ...DEFAULTS };
  const getSetting = (k) => (k in settings ? settings[k] : DEFAULTS[k]);

  // ---- geo helpers (metres) ----
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  function haversine(a, b) {
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const x = Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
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

  // ---- alert sound (Web Audio; primed on first user gesture) ----
  let actx = null;
  function primeAudio() {
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {} }
    if (actx && actx.state === "suspended") actx.resume().catch(() => {});
  }
  window.addEventListener("pointerdown", primeAudio, true);
  window.addEventListener("keydown", primeAudio, true);
  function beep() {
    if (getSetting("mute")) return;
    primeAudio();
    if (!actx) return;
    const vol = Math.max(0, Math.min(1, getSetting("volume")));
    const now = actx.currentTime;
    // two short rising tones
    [[880, 0], [1320, 0.18]].forEach(([freq, at]) => {
      const osc = actx.createOscillator(), g = actx.createGain();
      osc.type = "sine"; osc.frequency.value = freq;
      g.gain.setValueAtTime(0, now + at);
      g.gain.linearRampToValueAtTime(vol, now + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.16);
      osc.connect(g).connect(actx.destination);
      osc.start(now + at); osc.stop(now + at + 0.17);
    });
  }

  // ---- on-screen UI (DOM + textContent only; no innerHTML) ----
  let hud = null, banner = null, titleText = "Trip Guard";
  const rows = new Map();
  function makeRow(label) {
    const row = document.createElement("div");
    const l = document.createElement("span");
    l.textContent = label + ": "; l.style.color = "#888";
    const v = document.createElement("b");
    row.append(l, v); row.style.display = "none";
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
    waiting.textContent = "armed — waiting for data…"; waiting.style.color = "#888";
    const updated = document.createElement("div"); updated.style.color = "#888";
    hud.append(title, waiting);
    hud._waiting = waiting; hud._updated = updated;
    hud._body = document.createElement("div");
    hud.append(hud._body, updated);
    document.body.appendChild(hud);

    banner = document.createElement("div");
    banner.setAttribute("role", "alert"); // screen-reader announcement
    banner.style.cssText =
      "position:fixed;top:0;left:0;right:0;z-index:2147483647;display:none;background:#d70015;" +
      "color:#fff;font:700 18px/1.3 system-ui;padding:16px;text-align:center;" +
      "box-shadow:0 4px 20px rgba(0,0,0,.5)";
    document.body.appendChild(banner);
    if (!getSetting("enabled")) hud.style.display = "none";
  }

  // Keep the HUD clear of the banner: when the banner is up, drop the HUD below
  // it (banner is full-width at top:0 and would otherwise cover the HUD).
  function layoutHud() {
    if (!hud) return;
    const bannerUp = banner && banner.style.display === "block";
    hud.style.top = bannerUp ? banner.offsetHeight + 12 + "px" : "12px";
  }

  function setTitle(t) { titleText = t; if (hud) hud.firstChild.textContent = t; }

  function setHUD(fields) {
    ensureUI();
    if (!hud) return;
    hud.style.display = getSetting("enabled") ? "" : "none";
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

  // ---- alerts ----
  const fired = new Set();
  const log = [];
  function alertFn(key, msg) {
    if (!getSetting("enabled")) return;
    const perAlert = getSetting("alerts") || {};
    if (perAlert[key] === false) return;
    if (fired.has(key)) return;
    fired.add(key);
    log.push({ t: Date.now(), key, msg });
    console.warn("[tripGuard]", msg);
    ensureUI();
    if (banner) {
      banner.textContent = "⚠ " + msg;
      banner.style.display = "block";
      layoutHud();
      try { navigator.vibrate?.([200, 100, 200]); } catch (_) {}
    }
    beep();
    // relay to the extension (bridge.js → service worker → chrome.notifications)
    try { window.postMessage({ __tg: "alert", key, msg }, location.origin); } catch (_) {}
  }

  // ---- staleness watchdog ----
  // Uber ends a trip by simply stopping its poll and navigating to a post-trip
  // page — it never sends a "completed" status. So if no heartbeat has arrived
  // for a while, treat the feed as no longer live and dim the HUD.
  const STALE_MS = 15000;
  let lastBeat = 0, stale = false;
  function heartbeat() {
    lastBeat = Date.now();
    if (stale) { stale = false; if (hud) hud.style.opacity = "1"; }
  }
  setInterval(() => {
    if (!lastBeat || stale) return;
    if (Date.now() - lastBeat > STALE_MS) {
      stale = true;
      if (hud) { hud.style.opacity = "0.55"; hud._updated.textContent = "⚠ no live updates — trip may have ended"; }
    }
  }, 5000);

  // ---- receive settings from bridge.js (isolated world) ----
  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (!d || d.__tg !== "settings") return;
    settings = { ...DEFAULTS, ...(d.settings || {}) };
    if (hud) hud.style.display = getSetting("enabled") ? "" : "none";
  });

  if (document.body) ensureUI();
  else document.addEventListener("DOMContentLoaded", ensureUI, { once: true });

  window.__tripGuard = {
    haversine, decodePolyline, distToRoute,
    getSetting, setTitle, setHUD, alert: alertFn, heartbeat, log,
    reset() { fired.clear(); if (banner) banner.style.display = "none"; layoutHud(); },
    stop() { hud?.remove(); banner?.remove(); delete window.__tripGuard; },
  };
})();
