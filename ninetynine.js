/*
 * 99 (DiDi) adapter. Runs in MAIN world after core.js.
 *
 * 99's readable status endpoint (get-order-status) returns trip metadata and
 * 99's own `is_trip_abnormal` flag, but NOT the live car coordinate (that lives
 * in a separate signed protobuf route feed we don't touch). So this adapter
 * polls the status endpoint and watches metadata: 99's abnormal flag, a moved
 * destination, cancellation, and trip end.
 */
(() => {
  "use strict";
  const G = window.__tripGuard;
  if (!G) return;
  G.setTitle("Trip Guard · 99");

  const PARAMS = new URLSearchParams(location.search); // share-link params incl. sign
  const ENDPOINT = "https://common.didiglobal.com/heimdallr-outer/passenger-share/get-order-status";
  function statusUrl() {
    const u = new URL(ENDPOINT);
    PARAMS.set("newPage", "1");
    u.search = PARAMS.toString();
    return u.toString();
  }
  function statusLabel(n) {
    return ({ 1: "driver on the way", 4: "in progress", 5: "completed" }[n]) || ("status " + n);
  }

  let baseDest = null;
  let ended = false;
  let timer = null;

  async function poll() {
    if (ended) return;
    let j;
    try {
      const r = await fetch(statusUrl());
      j = await r.json();
    } catch (e) {
      G.setHUD([{ label: "status", value: "fetch error", color: "#ff9f0a" }]);
      return schedule();
    }
    if (!j || j.errno) return schedule();
    G.heartbeat(); // a poll arrived → feed is live

    if (!baseDest && typeof j.toLat === "number") baseDest = { lat: j.toLat, lng: j.toLng };

    if (j.is_trip_abnormal === true) G.alert("ABNORMAL", "99 flagged this trip as abnormal");

    const destChanged = baseDest && typeof j.toLat === "number" &&
      G.haversine(baseDest, { lat: j.toLat, lng: j.toLng }) > G.getSetting("ninetyDestMoveM");
    if (destChanged) G.alert("DEST_CHANGED", "Destination changed");

    if (j.cancelTime && j.cancelTime > 0) {
      G.alert("CANCELLED", "Trip was cancelled");
      ended = true;
      G.setHUD([{ label: "trip", value: "cancelled", color: "#ff453a" }]);
      return; // stop polling
    }

    G.setHUD([
      { label: "trip", value: statusLabel(j.orderStatus), color: j.is_trip_abnormal ? "#ff453a" : "#30d158" },
      { label: "abnormal", value: j.is_trip_abnormal ? "YES" : "no", color: j.is_trip_abnormal ? "#ff453a" : "#30d158" },
      { label: "destination", value: destChanged ? "CHANGED" : "stable", color: destChanged ? "#ff453a" : "#fff" },
    ]);
    schedule();
  }

  function schedule() {
    if (ended) return;
    clearTimeout(timer);
    timer = setTimeout(poll, G.getSetting("ninetyPollMs"));
  }

  poll();
  console.log("[tripGuard/99] armed.");
})();
