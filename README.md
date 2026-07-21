# Trip Guard

A minimal Chrome extension (Manifest V3) that watches a **shared trip** page for
**Uber** or **99** and warns you on screen if the ride leaves the planned route,
the destination changes, or the trip is flagged abnormal. It is a personal
safety aid for a ride you were given a share link to.

Everything runs locally in your browser. The extension sends **no data
anywhere** — it only reads what the trip page already receives and draws an
overlay on top of it. (The 99 adapter re-reads 99's own public status endpoint;
see below.)

## What it watches

The two apps expose live trip data very differently, so each has its own
adapter and its own set of signals.

### Uber (`m.uber.com/go/share/*`)

The Uber share page polls its GraphQL endpoint ~1×/sec for the driver's live
position and the planned route. The adapter hooks that poll (`XMLHttpRequest`),
decodes the route, locks it as a baseline, and each tick measures the car's
perpendicular distance to it.

- **OFF_ROUTE** — car is more than `OFF_ROUTE_M` metres off the planned line for
  `CONFIRM` consecutive polls.
- **DEST_CHANGED** — the dropoff waypoint moved.
- HUD shows on/off-route status, live deviation in metres, and ETA.

### 99 (`page.99taxis.mobi/ibt/trip-share/*`)

99 (DiDi) is built differently. Its readable status endpoint —
`common.didiglobal.com/heimdallr-outer/passenger-share/get-order-status` —
returns trip metadata and, usefully, **99's own server-side `is_trip_abnormal`
flag**, but **not** the live car coordinate. The car position and planned route
live in a separate *signed protobuf* endpoint (`apimap …/navi/v1/passenger/
orderroute`) that is impractical to replay reliably. So the 99 adapter polls the
status endpoint directly (a plain cross-origin GET works — the share link's own
`sign` param is the only credential needed) and watches metadata instead of
doing Uber-style off-route-line detection.

- **ABNORMAL** — 99 itself flagged the trip abnormal (`is_trip_abnormal`). This
  is 99's server-side judgment (unusual stop, deviation, etc.), which is often a
  stronger signal than a client-side line check.
- **DEST_CHANGED** — the dropoff coordinate moved from the baseline.
- **CANCELLED** — the trip was cancelled (`cancelTime`).
- HUD shows the trip status, the abnormal flag, and whether the destination is
  stable.

> The 99 adapter does **not** show an ETA. The status endpoint's `arrive_time`
> field is not the human-facing ETA the 99 page displays (that comes from the
> signed route feed we don't touch), so showing it would be misleading.

## How it works technically

Both adapters run as MV3 content scripts in the page's **MAIN world** at
`document_start`. MAIN world is required so the Uber adapter can hook the page's
`XMLHttpRequest` before the app captures its own references, and so neither is
blocked by the page's Content-Security-Policy. `core.js` provides the shared HUD,
banner, geo helpers, and alert de-duplication; each provider file drives it.

```
manifest.json      two content_scripts entries (uber / 99)
core.js            shared UI + geo helpers (haversine, polyline, point-to-route)
uber.js            Uber adapter (XHR hook + off-route/route logic)
ninetynine.js      99 adapter (polls get-order-status + metadata logic)
```

## Install (unpacked, developer mode)

1. Clone or download this folder.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and select this folder.
5. Open an Uber or 99 share link. The **Trip Guard** HUD appears top-right and
   starts updating.

No icons are bundled (optional in MV3); Chrome shows a default placeholder,
which does not affect functionality.

## Tuning

**Uber** (`uber.js`): `OFF_ROUTE_M` (250 m), `CONFIRM` (3 polls),
`DEST_MOVE_M` (120 m).
**99** (`ninetynine.js`): `POLL_MS` (3000 ms), `DEST_MOVE_M` (150 m).

## Known limitations

- **Uber's baseline is locked at trip start.** An Uber-side traffic reroute can
  read as a deviation (false positive); raise `OFF_ROUTE_M` if you see this.
- **99 has no live off-route-line check** — the live car coordinate isn't in the
  readable endpoint. It relies on 99's own `is_trip_abnormal` flag plus
  destination/cancellation changes instead.
- **Runs only while the share tab is open** and the app keeps serving data. When
  the trip ends the HUD stops updating.
- **On-screen alerts only.** No phone/desktop notification yet — see below.

## Adding notifications later

The content scripts run in the MAIN world and deliberately have no access to
`chrome.*` APIs. `core.js` has an empty `notify()` stub. To add real
notifications, add a second content script in the default (isolated) world,
`postMessage` the alert from MAIN → isolated, and from there call
`chrome.notifications` or POST to your own webhook. Add the matching
`permissions` (`"notifications"`) to `manifest.json`.

## A note on use

This reads live personal-location data for a ride you have a share link to. Keep
it to your own use, don't run it at scale, and be aware that automated access to
Uber or 99/DiDi may be restricted by their terms of service. The 99 adapter
polls its status endpoint every few seconds — the same cadence the page itself
uses — so there is nothing extra to throttle.

## Disclaimer

This is an independent, unofficial project. It is **not affiliated with,
endorsed by, or associated with** Uber Technologies, Inc. or 99 / DiDi. "Uber"
and "99" are trademarks of their respective owners and are used here only to
describe which sites the extension works with. The software is provided "as is",
without warranty of any kind (see the license), and does not guarantee accurate
or timely detection — do not rely on it as your only safety measure.

## License

[MIT](./LICENSE) © 2026 ernanicastro92
