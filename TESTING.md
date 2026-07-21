# Trip Guard — test plan (Chrome extension)

A checklist for testing the extension in desktop Chrome. Nothing here runs
automatically — follow it when you have a live share link to test against.

## 0. Prerequisites

- Desktop Chrome (the extension will not load on mobile Chrome).
- This repo cloned locally.
- **A live share link.** Both share pages only return data while the trip is in
  progress, then go dead (Uber shows "Loading", 99 goes stale). Real end-to-end
  testing needs an actual active Uber or 99 ride, or use the console-simulation
  fallback in step 5.

## 1. Load the extension

1. Open `chrome://extensions`.
2. Toggle **Developer mode** on (top-right).
3. Click **Load unpacked** and select this folder.
4. Confirm the card shows **Trip Guard 0.2.0** with no errors. If a red
   "Errors" button appears, open it — it surfaces manifest/parse problems before
   you open a link.

## 2. Uber path (needs a live Uber trip)

1. Open the Uber share URL in a tab.
2. Expect the dark **"Trip Guard · Uber"** HUD top-right within a second or two.
3. Watch it populate: `status: on route` (green), `deviation: <n> m`,
   `ETA: <n>s`, and the "updated" timestamp ticking each poll.
4. DevTools console should log `[tripGuard/uber] baseline locked: <N> points` —
   confirms the route decoded.
5. Let it run a few minutes; deviation should stay small while the car follows
   the route.

## 3. 99 path (needs a live 99 trip)

1. Open the 99 share URL in a tab.
2. Expect the **"Trip Guard · 99"** HUD with `trip: driver on the way`,
   `abnormal: no` (green), `destination: stable`.
3. Console should log `[tripGuard/99] armed. Polling every 3000 ms.` with no
   `fetch error` in the HUD.
4. Confirm it re-polls (timestamp updates every ~3s).

## 4. Verify the alert path fires

Triggering a real off-route/abnormal event is the hard part. Two options:

- **Opportunistic:** if a real trip deviates or the destination is edited,
  confirm the red banner drops from the top and stays (fires once per
  condition).
- **Forced (quick UI check):** in the console on either page, invoke the alert
  directly to prove the wiring:
  ```js
  window.__tripGuard.alert("TEST", "Test alert — banner works")
  ```
  You should see the red banner and a `[tripGuard]` console warning. Then
  `window.__tripGuard.reset()` clears it.

## 4b. Sound, desktop notification, and popup (needs unpacked load)

These use `chrome.*` APIs, so they only work when the extension is loaded
unpacked (not via console injection).

1. **Sound:** click anywhere on the page once (to satisfy autoplay policy), then
   trigger an alert (real or the forced `alert()` above). You should hear a short
   two-tone beep. Toggle **Mute** / **Volume** in the popup and confirm it
   responds.
2. **Desktop notification:** trigger an alert and confirm a system notification
   titled **"Trip Guard"** appears (grant Chrome notification permission if the
   OS prompts the first time). It should appear even with the tab backgrounded.
3. **Popup:** click the toolbar icon. Change a threshold (e.g. Uber off-route
   metres) and confirm it persists after closing/reopening the popup. Confirm the
   **Recent alerts** list shows fired alerts and **Clear log** empties it.
4. **Enabled toggle:** turn **Enabled** off in the popup and confirm the HUD
   hides and no alerts fire on the open trip tab; turn it back on to resume.

## 5. Simulate detection without a live trip (fallback)

If you cannot get a live ride, prove the logic (not just the banner):

- **Uber:** temporarily lower `OFF_ROUTE_M` in `uber.js` to something tiny
  (e.g. `5`), reload against a live-ish link, and confirm it flips to OFF ROUTE.
  Revert after.
- **99:** temporarily lower `DEST_MOVE_M` in `ninetynine.js` to `1` so minor
  dropoff jitter trips DEST_CHANGED, or point `ENDPOINT` at a local JSON stub
  with `is_trip_abnormal: true`. Revert after.

## 6. Regression / hygiene checks

- No console errors on either page beyond the app's own noise.
- HUD does not duplicate on re-navigation (the `if (window.__tripGuard) return`
  guard prevents a second HUD).
- Wrong pages are untouched: open a normal `m.uber.com` or `99app.com` page (not
  a `/share/` URL) and confirm no HUD injects — validates the manifest
  `matches`.
- After editing any file, click the reload icon on the extension card, then
  hard-reload the trip tab.

## 7. Sign-off criteria

- [ ] Both HUDs appear on their respective share links and update live.
- [ ] Uber deviation reads sensibly and absorbs a reroute (no false OFF_ROUTE
      when the car follows an Uber-updated route).
- [ ] 99 shows status/abnormal/destination and re-polls without fetch errors.
- [ ] Banner fires (real event or forced `alert()`) and de-dupes.
- [ ] Sound plays (after a page click) and respects mute/volume.
- [ ] Desktop notification appears and shows even when the tab is backgrounded.
- [ ] Popup edits persist and apply live; alert log populates and clears.
- [ ] Enabled toggle hides the HUD and suppresses alerts.
- [ ] No injection on non-share pages.

## Caveats during testing

- An Uber-side traffic reroute can read as a false OFF_ROUTE — raise
  `OFF_ROUTE_M` if noisy.
- 99 has no live off-route line check by design. Its safety signal is 99's own
  `abnormal` flag plus destination/cancel changes, so there is no moving
  deviation number on the 99 HUD.
