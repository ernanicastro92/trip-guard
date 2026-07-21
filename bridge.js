/*
 * Trip Guard — bridge (runs in the ISOLATED world; has chrome.* access).
 *
 * The page-facing logic runs in the MAIN world and cannot touch chrome.* APIs.
 * This bridge connects the two:
 *   - MAIN → here → service worker: forwards alerts for desktop notifications.
 *   - chrome.storage → here → MAIN: pushes settings to the page-side code.
 */
(() => {
  "use strict";

  // MAIN → service worker (desktop notification + log)
  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (!d || d.__tg !== "alert") return;
    try {
      chrome.runtime.sendMessage({ type: "tripguard-alert", key: d.key, msg: d.msg });
    } catch (_) {}
  });

  // chrome.storage → MAIN
  function pushSettings(s) {
    try { window.postMessage({ __tg: "settings", settings: s || {} }, location.origin); } catch (_) {}
  }
  try {
    chrome.storage.local.get("settings", (o) => pushSettings(o && o.settings));
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area === "local" && ch.settings) pushSettings(ch.settings.newValue);
    });
  } catch (_) {}
})();
