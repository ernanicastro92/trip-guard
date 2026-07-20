/*
 * Uber adapter. Runs in MAIN world after core.js.
 *
 * Hooks the share page's /go/graphql poll, decodes the planned route, and
 * flags when the car strays past a threshold or the dropoff waypoint moves.
 */
(() => {
  "use strict";
  const G = window.__tripGuard;
  if (!G) return;
  G.setTitle("Trip Guard · Uber");

  const OFF_ROUTE_M = 250; // metres off the planned line = a deviation
  const CONFIRM = 3;       // consecutive off-route polls before firing
  const DEST_MOVE_M = 120; // dropoff moving more than this = destination changed

  let route = null, dest = null, offStreak = 0;

  function onTick(status) {
    const c = status.coordinate;
    if (!c) return;
    const pos = { lat: c.latitude, lng: c.longitude };
    const trip = status.trips && status.trips[0];

    if (!route && trip?.polylines?.length) {
      route = trip.polylines.flatMap((seg) => G.decodePolyline(seg.polyline));
      const drop = trip.waypoints?.find((w) => w.type === "Dropoff") || trip.waypoints?.at(-1);
      if (drop?.coordinate) dest = { lat: drop.coordinate.latitude, lng: drop.coordinate.longitude };
      console.log("[tripGuard/uber] baseline locked:", route.length, "points");
    }

    let dev = null;
    if (route) {
      dev = G.distToRoute(pos, route);
      offStreak = dev > OFF_ROUTE_M ? offStreak + 1 : 0;
      if (offStreak >= CONFIRM) G.alert("OFF_ROUTE", `Off planned route by ${Math.round(dev)} m`);
    }

    const drop = trip?.waypoints?.find((w) => w.type === "Dropoff") || trip?.waypoints?.at(-1);
    if (dest && drop?.coordinate) {
      const moved = G.haversine(dest, { lat: drop.coordinate.latitude, lng: drop.coordinate.longitude });
      if (moved > DEST_MOVE_M) G.alert("DEST_CHANGED", `Destination changed (${Math.round(moved)} m)`);
    }

    const eta = trip?.etaToDestination ?? trip?.eta;
    const off = offStreak >= CONFIRM;
    G.setHUD([
      { label: "status", value: off ? "OFF ROUTE" : "on route", color: off ? "#ff453a" : "#30d158" },
      { label: "deviation", value: dev == null ? "…" : Math.round(dev) + " m" },
      { label: "ETA", value: eta != null ? eta + "s" : "…" },
    ]);
  }

  // The share page issues the poll via XHR. We run at document_start, so our
  // hook is in place before the app captures its own references.
  const O = XMLHttpRequest.prototype.open;
  const S = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u, ...rest) {
    this.__url = u;
    return O.call(this, m, u, ...rest);
  };
  XMLHttpRequest.prototype.send = function (body) {
    if (String(this.__url).includes("/go/graphql")) {
      this.addEventListener("load", () => {
        try {
          const s = JSON.parse(this.responseText)?.data?.status;
          if (s) onTick(s);
        } catch (_) {}
      });
    }
    return S.call(this, body);
  };
  console.log("[tripGuard/uber] armed.");
})();
