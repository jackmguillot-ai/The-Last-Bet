// Character portraits for menus: painted with the same art code as the
// table, lit by a warm key light and quantized to the game palette.
import { drawCharacterBody, drawChair } from '../render/characterArt.js';
import { getCharacter } from '../../shared/characters.js';
import { quantizeImageData } from '../render/palette.js';

const cache = new Map();

export function portraitCanvas(characterId, size = 48, { sheet = false } = {}) {
  const key = characterId + ':' + size + ':' + sheet;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  // backdrop: dark wallpaper with a warm spot
  const bg = ctx.createRadialGradient(size * 0.45, size * 0.3, 2, size * 0.5, size * 0.5, size * 0.8);
  bg.addColorStop(0, '#5a1e18'); bg.addColorStop(0.6, '#250a08'); bg.addColorStop(1, '#0a0303');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, size, size);
  const s = size / 40;
  ctx.save();
  ctx.translate(size / 2, size * 0.42 + 57 * s);
  ctx.scale(s, s);
  ctx.globalAlpha = 0.6; drawChair(ctx); ctx.globalAlpha = 1;
  drawCharacterBody(ctx, getCharacter(characterId).look, { t: 1.3, turn: 0.25, sheet });
  ctx.restore();
  // key light from above-left + vignette
  ctx.globalCompositeOperation = 'multiply';
  const lg = ctx.createRadialGradient(size * 0.4, size * 0.15, 1, size * 0.5, size * 0.45, size * 0.85);
  lg.addColorStop(0, '#ffe6c8'); lg.addColorStop(0.5, '#b08070'); lg.addColorStop(1, '#2a1010');
  ctx.fillStyle = lg; ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';
  const img = ctx.getImageData(0, 0, size, size);
  quantizeImageData(img, 0.8, true);
  ctx.putImageData(img, 0, 0);
  cache.set(key, c);
  return c;
}
