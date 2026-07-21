/*
 * Uber adapter. Runs in MAIN world after core.js.
 *
 * Hooks the share page's /go/graphql poll. Each tick it measures the car's
 * distance to the CURRENT planned route (not a route locked once at the start),
 * which naturally absorbs Uber-initiated reroutes: if Uber re-plans and the car
 * is on the new plan, no alert; only a car that has left even the current plan
 * trips OFF_ROUTE. Also flags a moved dropoff and a ballooning ETA, and detects
 * trip end.
 */
(() => {
  "use strict";
  const G = window.__tripGuard;
  if (!G) return;
  G.setTitle("Trip Guard · Uber");

  let dest0 = null;      // first-seen dropoff, for destination-change detection
  let eta0 = null;       // first-seen ETA, for balloon detection
  let offStreak = 0;
  let sawTrip = false;
  let ended = false;

  function onTick(status) {
    if (ended) return;
    G.heartbeat(); // a poll arrived → feed is live
    const trip = status.trips && status.trips[0];

    // trip ended: we had a trip and now there is none
    if (sawTrip && !trip) {
      ended = true;
      G.setHUD([{ label: "status", value: "trip ended", color: "#888" }]);
      return;
    }
    if (trip) sawTrip = true;

    const c = status.coordinate;
    if (!c || !trip) return;
    const pos = { lat: c.latitude, lng: c.longitude };

    // current planned route (decoded fresh each tick)
    const route = trip.polylines?.length
      ? trip.polylines.flatMap((seg) => G.decodePolyline(seg.polyline))
      : null;

    const drop = trip.waypoints?.find((w) => w.type === "Dropoff") || trip.waypoints?.at(-1);
    const dropPos = drop?.coordinate ? { lat: drop.coordinate.latitude, lng: drop.coordinate.longitude } : null;
    if (!dest0 && dropPos) dest0 = dropPos;

    // OFF_ROUTE — distance to the current planned route.
    // A route needs >= 2 points to have a line to measure against. During the
    // pickup phase Uber sends a degenerate (single-point) route, which would make
    // distToRoute return Infinity; skip off-route checking until there is a real
    // multi-point route so we don't false-fire.
    let dev = null;
    if (route && route.length >= 2) {
      const d = G.distToRoute(pos, route);
      if (Number.isFinite(d)) {
        dev = d;
        offStreak = dev > G.getSetting("uberOffRouteM") ? offStreak + 1 : 0;
        if (offStreak >= G.getSetting("uberConfirm")) {
          G.alert("OFF_ROUTE", `Off planned route by ${Math.round(dev)} m`);
        }
      } else {
        offStreak = 0;
      }
    } else {
      offStreak = 0;
    }

    // DEST_CHANGED — dropoff moved from the first-seen destination
    if (dest0 && dropPos) {
      const moved = G.haversine(dest0, dropPos);
      if (moved > G.getSetting("uberDestMoveM")) G.alert("DEST_CHANGED", `Destination changed (${Math.round(moved)} m)`);
    }

    // ETA_BALLOON — ETA grew far beyond the first-seen estimate
    const eta = trip.etaToDestination ?? trip.eta;
    if (G.getSetting("uberEtaBalloon") && typeof eta === "number") {
      if (eta0 == null) eta0 = eta;
      else if (eta > eta0 * 2 && eta - eta0 > 600) {
        G.alert("ETA_BALLOON", `ETA grew from ${Math.round(eta0 / 60)} to ${Math.round(eta / 60)} min`);
      }
    }

    const off = offStreak >= G.getSetting("uberConfirm");
    G.setHUD([
      { label: "status", value: off ? "OFF ROUTE" : "on route", color: off ? "#ff453a" : "#30d158" },
      { label: "deviation", value: dev == null ? "…" : Math.round(dev) + " m" },
      { label: "ETA", value: eta != null ? Math.round(eta / 60) + " min" : "…" },
    ]);
  }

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
