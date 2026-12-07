// Namespaced persistent storage (localStorage with in-memory fallback).
const NS = 'thelastbet:';
const mem = new Map();
function ls() {
  try { const k = NS + '__t'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return localStorage; } catch { return null; }
}
const store = ls();
export const storage = {
  get(key, fallback) {
    try {
      const raw = store ? store.getItem(NS + key) : mem.get(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  },
  set(key, value) {
    const raw = JSON.stringify(value);
    if (store) { try { store.setItem(NS + key, raw); return; } catch {} }
    mem.set(key, raw);
  },
  remove(key) { if (store) store.removeItem(NS + key); mem.delete(key); },
};
