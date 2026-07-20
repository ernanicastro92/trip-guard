/*
 * 99 (DiDi) adapter. Runs in MAIN world after core.js.
 *
 * 99 works differently from Uber. Its readable status endpoint
 *   common.didiglobal.com/heimdallr-outer/passenger-share/get-order-status
 * returns trip metadata (status, pickup/dropoff, ETA) and — usefully — 99's own
 * server-side `is_trip_abnormal` flag, but NOT the live car coordinate. The car
 * position + planned route live in a separate signed protobuf endpoint
 * (apimap .../navi/v1/passenger/orderroute) that is impractical to replay
 * reliably. So this adapter polls the status endpoint (a plain cross-origin GET
 * works — no signing needed beyond the share link's own `sign` param) and
 * watches metadata rather than doing Uber-style off-route-line detection.
 *
 * Alerts:
 *   - ABNORMAL       — 99 flagged the trip abnormal (is_trip_abnormal)
 *   - DEST_CHANGED   — dropoff coordinate moved from the baseline
 *   - CANCELLED      — cancelTime set
 */
(() => {
  "use strict";
  const G = window.__tripGuard;
  if (!G) return;
  G.setTitle("Trip Guard · 99");

  const POLL_MS = 3000;
  const DEST_MOVE_M = 150; // dropoff moving more than this = destination changed

  const STATUS_ORDER = new URLSearchParams(location.search); // share-link params incl. sign
  const ENDPOINT = "https://common.didiglobal.com/heimdallr-outer/passenger-share/get-order-status";

  function statusUrl() {
    const u = new URL(ENDPOINT);
    STATUS_ORDER.set("newPage", "1");
    u.search = STATUS_ORDER.toString();
    return u.toString();
  }

  // Best-effort label; unknown values shown as the raw number.
  function statusLabel(n) {
    return ({ 1: "driver on the way", 4: "in progress" }[n]) || ("status " + n);
  }

  // NOTE: this endpoint's `arrive_time` is not the human-facing ETA the 99 page
  // shows (that comes from the signed protobuf route feed we don't touch), so we
  // deliberately don't display an ETA here to avoid a misleading number.

  let baseDest = null;

  async function poll() {
    let j;
    try {
      const r = await fetch(statusUrl());
      j = await r.json();
    } catch (e) {
      G.setHUD([{ label: "status", value: "fetch error", color: "#ff9f0a" }]);
      return;
    }
    if (!j || j.errno) return;

    if (!baseDest && typeof j.toLat === "number") {
      baseDest = { lat: j.toLat, lng: j.toLng };
      console.log("[tripGuard/99] baseline destination locked");
    }

    if (j.is_trip_abnormal === true) G.alert("ABNORMAL", "99 flagged this trip as abnormal");
    if (baseDest && typeof j.toLat === "number") {
      const moved = G.haversine(baseDest, { lat: j.toLat, lng: j.toLng });
      if (moved > DEST_MOVE_M) G.alert("DEST_CHANGED", `Destination changed (${Math.round(moved)} m)`);
    }
    if (j.cancelTime && j.cancelTime > 0) G.alert("CANCELLED", "Trip was cancelled");

    const destChanged = baseDest && typeof j.toLat === "number" &&
      G.haversine(baseDest, { lat: j.toLat, lng: j.toLng }) > DEST_MOVE_M;
    G.setHUD([
      { label: "trip", value: statusLabel(j.orderStatus),
        color: j.is_trip_abnormal ? "#ff453a" : "#30d158" },
      { label: "abnormal", value: j.is_trip_abnormal ? "YES" : "no",
        color: j.is_trip_abnormal ? "#ff453a" : "#30d158" },
      { label: "destination", value: destChanged ? "CHANGED" : "stable",
        color: destChanged ? "#ff453a" : "#fff" },
    ]);
  }

  poll();
  setInterval(poll, POLL_MS);
  console.log("[tripGuard/99] armed. Polling every", POLL_MS, "ms.");
})();
