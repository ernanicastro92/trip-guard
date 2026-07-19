# Uber Trip Guard

A minimal Chrome extension (Manifest V3) that watches an Uber **shared trip**
page and warns you on screen if the car leaves the planned route or the
destination changes mid-trip. It is a personal safety aid for a ride you were
given a share link to.

Everything runs locally in your browser. The extension makes **no network
requests** and sends **no data anywhere** — it only reads the data the Uber
page is already receiving and draws an overlay on top of it.

## How it works

The Uber share page (`https://m.uber.com/go/share/on-trip?share_token=…`)
polls its own GraphQL endpoint about once a second for the driver's live
position. The content script runs in the page's **MAIN world**, hooks
`XMLHttpRequest`, and reads each response:

- `status.coordinate` — the car's live latitude/longitude.
- `status.trips[0].polylines` — the planned route (Google-encoded polylines,
  decoded locally).
- `status.trips[0].waypoints` — pickup and dropoff, used to detect a
  destination change.

On the first poll it **locks the planned route as a baseline**. On every poll
after that it measures the car's perpendicular distance to that route. If the
car is more than `OFF_ROUTE_M` metres off the line for `CONFIRM` consecutive
polls, or the dropoff waypoint moves by more than `DEST_MOVE_M` metres, it
raises a red banner and updates the status HUD.

## Install (unpacked, developer mode)

1. Clone or download this folder.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and select this folder.
5. Open an Uber share link. The **Uber Guard** HUD appears top-right and starts
   updating on the next poll.

No icons are bundled (they are optional in MV3); Chrome shows a default
placeholder icon, which does not affect functionality.

## Tuning

Edit the constants at the top of `content.js`:

| Constant | Default | Meaning |
| --- | --- | --- |
| `OFF_ROUTE_M` | `250` | Metres off the planned line that count as a deviation. |
| `CONFIRM` | `3` | Consecutive off-route polls before firing (debounces GPS jitter). |
| `DEST_MOVE_M` | `120` | Dropoff moving more than this = destination changed. |

## Known limitations

- **The baseline is locked at trip start.** If Uber itself re-routes for
  traffic, that can register as a deviation (a false positive). Raise
  `OFF_ROUTE_M` if you see this on congested trips.
- **It runs only while the share tab is open** and Uber keeps polling. When the
  trip ends the HUD simply stops updating.
- **On-screen alerts only.** There is no phone/desktop notification yet — see
  below.

## Adding notifications later

The content script runs in the MAIN world and deliberately has no access to
`chrome.*` APIs. The `notify()` function in `content.js` is an empty stub. To
add real notifications, add a second content script in the default (isolated)
world, `postMessage` the alert from MAIN → isolated, and from there call
`chrome.notifications` or POST to your own webhook. Add the matching
`permissions` (`"notifications"`) and any `host_permissions` to
`manifest.json`.

## A note on use

This reads live personal-location data for a ride you have a share link to.
Keep it to your own use, don't run it at scale or hammer the endpoint (it only
reads the page's existing polls, so there is nothing extra to throttle), and be
aware that automated access to Uber may be restricted by their terms of
service.

## License

[MIT](./LICENSE) © 2026 Ernani Castro
