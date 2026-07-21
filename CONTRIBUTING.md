# Contributing to Trip Guard

Thanks for your interest in improving Trip Guard. It's a small, dependency-free
Manifest V3 extension, so contributing is deliberately low-ceremony.

## Before anything else: never share a real trip link

A live Uber or 99 share URL contains a token that exposes a real person's
**live location, driver, and destination**. Do not paste one into an issue, a
pull request, a commit, a screenshot, or a test file.

- Redact tokens and signatures: `share_token=…`, `sign=…`, `share_trip_id=…`,
  `wsgsig=…`, `uuid=…`, `oid=…`.
- Blur or crop driver names, photos, plates, and addresses out of screenshots.
- If you need sample data for a test, hand-write a fake payload — don't capture
  a real one.

## Project layout

```
manifest.json      permissions, content scripts, background worker, action popup
core.js            MAIN world: HUD, banner, sound, geo helpers, alert log, settings
uber.js            MAIN world: Uber adapter (XHR hook + route/ETA/end logic)
ninetynine.js      MAIN world: 99 adapter (polls get-order-status + metadata)
bridge.js          isolated world: relays alerts → service worker, settings → page
sw.js              service worker: chrome.notifications + alert log
popup.html/js      options UI (settings + log)
TESTING.md         manual test plan
```

There is no build step and there are no dependencies. Edit the files directly.
Icons are generated PNGs (a small dark square with an amber dot); regenerate them
with the script in the commit history if you change the design.

## Development loop

1. `chrome://extensions` → **Developer mode** → **Load unpacked** → this folder.
2. Make your change.
3. Click the reload icon on the extension card, then hard-reload the trip tab.
4. Work through the relevant parts of [`TESTING.md`](./TESTING.md).

## Coding conventions

- Plain ES2020, no frameworks, no dependencies, no bundler.
- Build UI from DOM nodes and `textContent` — **never `innerHTML`** (API strings
  flow into the HUD, so this avoids an XSS surface).
- Content scripts run in the page's **MAIN world**; they must not assume any
  `chrome.*` APIs. Cross-context messaging is how notifications will be added
  later (see the README).
- Keep each provider adapter self-contained; put anything shared in `core.js`.
- Match the existing style (two-space indent, comments only where intent isn't
  obvious).

## Adding support for another ride-hailing service

1. Add a `provider.js` adapter that acquires the trip data and calls the
   `window.__tripGuard` helpers (`setTitle`, `setHUD`, `alert`, `haversine`,
   etc.).
2. Add a `content_scripts` entry in `manifest.json` matching that service's
   share URL, loading `["core.js", "provider.js"]` in the MAIN world at
   `document_start`.
3. Document its signals and limitations in the README.
4. Note in the PR *how* you determined the data shape — without including any
   real captured payload.

## Pull requests

- Keep PRs focused; one change per PR where practical.
- Describe what you tested and how (redact any real data).
- By contributing, you agree your contributions are licensed under the project's
  [MIT License](./LICENSE).

## Scope and intent

Trip Guard is a personal safety aid for a ride you were given a share link to.
Contributions should keep it in that lane. Changes aimed at scraping at scale,
evading rate limits, or collecting other people's trip data will not be merged.
