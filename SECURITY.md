# Security Policy

## Reporting a vulnerability

Please report security issues **privately**, not in a public issue or pull
request.

Use GitHub's private vulnerability reporting: go to the repository's
**Security** tab → **Report a vulnerability** (or the **"Report a
vulnerability"** button under Security Advisories). This opens a private thread
visible only to the maintainer.

When you report, please include:

- A description of the issue and its impact.
- Steps to reproduce or a proof of concept.
- The extension version (from `manifest.json`) and your Chrome version.

Please give a reasonable window for a fix before any public disclosure.

## ⚠️ Never include real trip data in a report

A live Uber or 99 share URL exposes a real person's location, driver, and
destination. Do **not** include a real share link, token, or un-redacted
screenshot in a report or proof of concept. Redact `share_token`, `sign`,
`share_trip_id`, `wsgsig`, `uuid`, and `oid`, and blur driver names, photos,
plates, and addresses. Use hand-written fake data to demonstrate an issue.

## Scope

In scope:

- The extension's own code (`core.js`, `uber.js`, `ninetynine.js`,
  `manifest.json`) — e.g. XSS in the HUD, injection running on unintended
  pages, or the extension leaking trip data off-device.

Out of scope:

- Vulnerabilities in Uber's or 99/DiDi's own websites or APIs. Report those to
  the respective vendor, not here.
- The inherent exposure of a share link itself (that a link grants live
  tracking is by design of those services, not this extension).

## Security posture

By design, the extension:

- Runs entirely in the browser and **stores nothing**.
- Makes **no network calls of its own** on the Uber path; on the 99 path it
  re-reads 99's own public status endpoint at the page's normal cadence and
  sends that data **nowhere**.
- Builds all UI from DOM nodes and `textContent` (no `innerHTML`) to avoid an
  XSS surface from API-provided strings.
- Requests the minimum host permission needed (`common.didiglobal.com`, for the
  99 status poll) and injects only on the two share-page URL patterns.

If you add notifications or a webhook later, that changes this posture — review
it before shipping.
