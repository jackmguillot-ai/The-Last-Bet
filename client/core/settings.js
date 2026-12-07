// Player settings with defaults, persistence and change notifications.
import { storage } from './storage.js';
import { Emitter } from './events.js';

export const DEFAULT_SETTINGS = Object.freeze({
  master: 0.8,
  music: 0.55,
  sfx: 0.8,
  ambience: 0.7,
  voice: 0.8,
  textSpeed: 1,        // 0.5 slow .. 2 fast
  flicker: 1,          // 0 = calm lights (photosensitivity) .. 1 = full
  grain: 0.6,
  bloom: true,
  limitedPalette: true,
  dither: true,
  scanlines: true,
  integerScale: false,
  smoke: 1,
});

class Settings extends Emitter {
  constructor() {
    super();
    this.values = { ...DEFAULT_SETTINGS, ...(storage.get('settings', {}) || {}) };
  }
  get(k) { return this.values[k]; }
  set(k, v) {
    this.values[k] = v;
    storage.set('settings', this.values);
    this.emit('change', k, v, this.values);
  }
  reset() {
    this.values = { ...DEFAULT_SETTINGS };
    storage.set('settings', this.values);
    for (const k of Object.keys(this.values)) this.emit('change', k, this.values[k], this.values);
  }
}
export const settings = new Settings();
