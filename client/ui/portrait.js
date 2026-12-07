// Character portraits for menus and the HUD: photographs of the same
// sculpted 3D models that sit at the table (see world/portraits.js). Models
// are built in the background, so a portrait may not exist yet: paint()
// draws a dark stand-in and repaints the canvas the moment it's ready.
let service = null;
const cache = new Map();        // id:size:sheet -> quantized canvas
const waiting = new Set();      // { cv, id, size, sheet }

export function setPortraitService(s) {
  service = s;
  s.onReady((id, sheet) => {
    for (const w of [...waiting]) {
      if (w.id !== id || w.sheet !== sheet) continue;
      waiting.delete(w);
      paintPortrait(w.cv, w.id, w.size, { sheet: w.sheet });
    }
  });
}

function placeholder(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const bg = ctx.createRadialGradient(size * 0.45, size * 0.3, 1, size * 0.5, size * 0.5, size * 0.8);
  bg.addColorStop(0, '#3a1410'); bg.addColorStop(0.6, '#180605'); bg.addColorStop(1, '#060202');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, size, size);
  // a figure in the dark: head and shoulders, not yet lit
  ctx.fillStyle = '#0a0303';
  ctx.beginPath(); ctx.ellipse(size * 0.5, size * 0.42, size * 0.16, size * 0.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(size * 0.5, size * 1.0, size * 0.42, size * 0.32, 0, 0, Math.PI * 2); ctx.fill();
  return c;
}

// a portrait canvas (size x size); a stand-in while the model is still being built
export function portraitCanvas(characterId, size = 48, { sheet = false } = {}) {
  const key = characterId + ':' + size + ':' + sheet;
  if (cache.has(key)) return cache.get(key);
  if (!service) return placeholder(size);
  const p = service.paint(characterId, size, sheet);
  if (!p.ready) return placeholder(size);
  cache.set(key, p.canvas);
  return p.canvas;
}

export function portraitReady(characterId, size = 48, { sheet = false } = {}) {
  return cache.has(characterId + ':' + size + ':' + sheet);
}

// draw a portrait into cv now, and again when the real one arrives
export function paintPortrait(cv, characterId, size = cv.width, { sheet = false } = {}) {
  const src = portraitCanvas(characterId, size, { sheet });
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(src, 0, 0, cv.width, cv.height);
  for (const w of waiting) if (w.cv === cv) waiting.delete(w);
  if (!portraitReady(characterId, size, { sheet })) waiting.add({ cv, id: characterId, size, sheet: !!sheet });
  return cv;
}
