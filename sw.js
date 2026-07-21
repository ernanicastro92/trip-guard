/*
 * Trip Guard — service worker.
 *
 * Receives alerts from the bridge and raises a desktop notification, and keeps a
 * capped alert log in chrome.storage for the popup to display.
 */
const LOG_KEY = "log";
const LOG_MAX = 50;

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "tripguard-alert") return;

  chrome.notifications.create("", {
    type: "basic",
    iconUrl: "icon128.png",
    title: "Trip Guard",
    message: msg.msg,
    priority: 2,
  });

  chrome.storage.local.get(LOG_KEY, (o) => {
    const log = Array.isArray(o[LOG_KEY]) ? o[LOG_KEY] : [];
    log.unshift({ t: Date.now(), key: msg.key, msg: msg.msg });
    chrome.storage.local.set({ [LOG_KEY]: log.slice(0, LOG_MAX) });
  });
});
