# Trip Guard

A Chrome extension (Manifest V3) that watches a **shared trip** page for **Uber**
or **99** and alerts you — on screen, by sound, and with a desktop notification —
if the ride leaves the planned route, the destination changes, or the trip is
flagged abnormal. It is a personal safety aid for a ride you were given a share
link to.

Everything runs locally in your browser. Nothing about your trip is sent to any
third party — the only network call the extension makes is re-reading 99's own
public status endpoint (Uber's data is read passively from the page).

## Alerts

When something trips, Trip Guard raises all of these at once:

- **On-screen banner** across the top of the page (also announced to screen
  readers via `role="alert"`).
- **Sound** — a short two-tone beep (Web Audio; mutable, volume adjustable).
- **Desktop notification** titled "Trip Guard" via `chrome.notifications`, so you
  see it even if the tab is in the background.

Every alert is also written to a capped **log** you can review from the popup.

## What it watches

The two apps expose live trip data very differently, so each has its own adapter.

### Uber (`m.uber.com/go/share/*`)

The Uber share page polls its GraphQL endpoint ~1×/sec for the driver's live
position and the planned route. The adapter hooks that poll and, each tick,
measures the car's distance to the **current** planned route.

- **OFF_ROUTE** — car is more than `uberOffRouteM` metres off the planned line
  for `uberConfirm` consecutive polls. Measuring against the *current* route (not
  one locked at the start) means an Uber-initiated reroute the car is following
  does **not** false-trigger; only a car that has left even the current plan does.
- **DEST_CHANGED** — the dropoff moved from the first-seen destination.
- **ETA_BALLOON** — ETA grew to more than double the first estimate (and by
  >10 min), a sign of a big detour or stop.
- **Trip end** — Uber never sends a "completed" status; it just stops polling
  and navigates to a post-trip page. So the HUD dims and shows "no live updates"
  once no poll has arrived for ~15 s (see the staleness watchdog).

### 99 (`page.99taxis.mobi/ibt/trip-share/*`)

99 (DiDi) is built differently: its readable status endpoint
(`common.didiglobal.com/heimdallr-outer/passenger-share/get-order-status`)
returns trip metadata and **99's own server-side `is_trip_abnormal` flag**, but
**not** the live car coordinate (that lives in a separate signed protobuf feed we
don't touch). So the 99 adapter polls the status endpoint and watches metadata.

- **ABNORMAL** — 99 itself flagged the trip abnormal. This is 99's server-side
  judgment, often a stronger signal than a client-side line check.
- **DEST_CHANGED** — the dropoff coordinate moved from the baseline.
- **CANCELLED** — the trip was cancelled; the adapter then stops.

> The 99 adapter shows no ETA on purpose: the status endpoint's `arrive_time` is
> not the human-facing ETA the 99 page displays, so showing it would mislead.

## Options popup

Click the toolbar icon for a popup where you can:

- Toggle the whole extension on/off, mute sound, set volume.
- Enable/disable each alert type individually.
- Tune every threshold (Uber off-route distance, confirm count, destination-move
  distances, 99 poll interval).
- Review and clear the recent-alerts log.

Settings persist in `chrome.storage` and apply live to any open trip tab.

## How it works technically

The page-facing adapters run as content scripts in the page's **MAIN world** at
`document_start` — required so the Uber adapter can hook `XMLHttpRequest` before
the app runs, and so they aren't blocked by the page's CSP. MAIN world has no
access to `chrome.*`, so a second content script (`bridge.js`) in the isolated
world relays alerts to the service worker (for notifications) and pushes stored
settings back to the page.

```
manifest.json   permissions, content scripts, background worker, action popup
core.js         MAIN world: HUD, banner, sound, geo helpers, alert log, settings
uber.js         MAIN world: Uber adapter (XHR hook + route/ETA/end logic)
ninetynine.js   MAIN world: 99 adapter (polls get-order-status + metadata logic)
bridge.js       isolated world: relays alerts → SW, settings → page
sw.js           service worker: chrome.notifications + persists the alert log
popup.html/js   options UI (settings + log)
icon16/48/128   toolbar / notification icons
```

## Permissions

- `notifications` — desktop alerts.
- `storage` — save your settings and the alert log.
- host `https://common.didiglobal.com/*` — the 99 status poll. (Uber needs no
  host permission; its data is read from the page itself.)

## Install (unpacked, developer mode)

1. Clone or download this folder.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and select this folder.
5. Open an Uber or 99 share link. The **Trip Guard** HUD appears top-right.

See [`TESTING.md`](./TESTING.md) for a full test plan.

## Known limitations

- **99 has no live off-route-line check** — the live car coordinate isn't in the
  readable endpoint. It relies on 99's own `is_trip_abnormal` flag plus
  destination/cancellation changes.
- **Runs only while the share tab is open** and the app keeps serving data. On
  arrival Uber may navigate to a post-trip page the extension does not run on; if
  the on-trip page lingers instead, the staleness watchdog dims the HUD after
  ~15 s rather than showing a definitive "arrived".
- **Desktop notifications need OS/Chrome permission** for notifications to be
  granted to Chrome the first time.

## What's next

The alert relay already flows MAIN → bridge → service worker, so adding a
**webhook or phone push** (e.g. Telegram/Twilio) is a small addition in `sw.js`:
send the alert onward from the same handler that raises the desktop notification.

## Disclaimer

This is an independent, unofficial project. It is **not affiliated with,
endorsed by, or associated with** Uber Technologies, Inc. or 99 / DiDi. "Uber"
and "99" are trademarks of their respective owners and are used here only to
describe which sites the extension works with. The software is provided "as is",
without warranty of any kind (see the license), and does not guarantee accurate
or timely detection — do not rely on it as your only safety measure.

## License

[MIT](./LICENSE) © 2026 ernanicastro92
