/* Trip Guard — popup: read/write settings and show the alert log. */
"use strict";

const DEFAULTS = {
  enabled: true,
  mute: false,
  volume: 0.3,
  uberOffRouteM: 250,
  uberConfirm: 3,
  uberDestMoveM: 120,
  uberEtaBalloon: true,
  ninetyDestMoveM: 150,
  ninetyPollMs: 3000,
  alerts: { OFF_ROUTE: true, DEST_CHANGED: true, ABNORMAL: true, CANCELLED: true, ETA_BALLOON: true },
};

const NUMS = ["uberOffRouteM", "uberConfirm", "uberDestMoveM", "ninetyDestMoveM", "ninetyPollMs"];
const BOOLS = ["enabled", "mute"];
const ALERTS = ["OFF_ROUTE", "ETA_BALLOON", "ABNORMAL", "DEST_CHANGED", "CANCELLED"];
const $ = (id) => document.getElementById(id);

function render(s) {
  BOOLS.forEach((k) => ($(k).checked = !!s[k]));
  $("volume").value = s.volume;
  NUMS.forEach((k) => ($(k).value = s[k]));
  ALERTS.forEach((k) => ($("a_" + k).checked = s.alerts[k] !== false));
  // ETA balloon master mirrors its alert toggle
}

function collect() {
  const s = { ...DEFAULTS, alerts: { ...DEFAULTS.alerts } };
  BOOLS.forEach((k) => (s[k] = $(k).checked));
  s.volume = parseFloat($("volume").value);
  NUMS.forEach((k) => (s[k] = Number($(k).value)));
  ALERTS.forEach((k) => (s.alerts[k] = $("a_" + k).checked));
  s.uberEtaBalloon = s.alerts.ETA_BALLOON;
  return s;
}

function save() {
  chrome.storage.local.set({ settings: collect() });
}

function renderLog(log) {
  const box = $("log");
  box.textContent = "";
  if (!log || !log.length) {
    const d = document.createElement("div");
    d.className = "none"; d.textContent = "No alerts yet.";
    box.appendChild(d);
    return;
  }
  for (const e of log) {
    const d = document.createElement("div");
    const time = new Date(e.t).toLocaleTimeString();
    const strong = document.createElement("span");
    strong.className = "amber"; strong.textContent = e.key + " ";
    d.append(strong, document.createTextNode(`${e.msg} · ${time}`));
    box.appendChild(d);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  chrome.storage.local.get(["settings", "log"], (o) => {
    render({ ...DEFAULTS, ...(o.settings || {}), alerts: { ...DEFAULTS.alerts, ...((o.settings || {}).alerts || {}) } });
    renderLog(o.log);
  });

  document.querySelectorAll("input").forEach((el) => el.addEventListener("change", save));
  $("reset").addEventListener("click", () => { render(DEFAULTS); save(); });
  $("clearLog").addEventListener("click", () => chrome.storage.local.set({ log: [] }, () => renderLog([])));

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === "local" && ch.log) renderLog(ch.log.newValue);
  });
});
