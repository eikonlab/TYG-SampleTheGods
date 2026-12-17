/*
 * analytics.js — COMPTEUR D'UTILISATION LOCAL
 * ------------------------------------------------------------
 * Envoie les événements anonymes par lots vers /__analytics (serveur Vite
 * sur le Mac mini). Ne bloque jamais l'audio ni l'affichage et échoue en
 * silence si l'app est ouverte sans serveur.
 */

const ENDPOINT = `${import.meta.env.BASE_URL ?? "/"}__analytics`;
const FLUSH_MS = 5000;
const BATCH_SIZE = 25;
const MAX_QUEUE = 500;

let queue = [];
let timer = 0;
let listenersBound = false;

function bindUnload() {
  if (listenersBound || typeof window === "undefined") return;
  listenersBound = true;
  window.addEventListener("pagehide", () => flushAnalytics(true));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flushAnalytics(true);
  });
}

export function flushAnalytics(useBeacon = false) {
  if (timer) {
    clearTimeout(timer);
    timer = 0;
  }
  if (!queue.length) return;
  const payload = JSON.stringify({ events: queue });
  queue = [];

  try {
    if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      if (navigator.sendBeacon(ENDPOINT, blob)) return;
    }
    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // mode hors serveur : ignoré
  }
}

export function track(type, data = {}) {
  bindUnload();
  if (queue.length >= MAX_QUEUE) queue.shift();
  queue.push({ type, ts: Date.now(), ...data });
  if (queue.length >= BATCH_SIZE) {
    flushAnalytics(false);
  } else if (!timer) {
    timer = setTimeout(() => flushAnalytics(false), FLUSH_MS);
  }
}
