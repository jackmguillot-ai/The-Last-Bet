// UIManager: stage scaling, screen switching, toasts, UI sounds and
// keyboard navigation. Screens/panels are separate modules.
import { Emitter } from '../core/events.js';
import { $, $$ } from './dom.js';

export class UIManager extends Emitter {
  constructor({ audio, settings }) {
    super();
    this.audio = audio;
    this.settings = settings;
    this.stage = $('#stage');
    this.root = $('#ui-root');
    this.crt = $('#crt');
    this.scale = 1;
    this._toastTimer = null;
    window.addEventListener('resize', () => this.layout());
    document.addEventListener('fullscreenchange', () => this.layout());
    this.layout();
    this._wireSounds();
  }

  layout() {
    const vw = window.innerWidth, vh = window.innerHeight;
    let s = Math.min(vw / 480, vh / 270);
    if (this.settings.get('integerScale') && s >= 1) s = Math.floor(s);
    this.scale = s;
    this.stage.style.width = `${480 * s}px`;
    this.stage.style.height = `${270 * s}px`;
    this.root.style.transform = `scale(${s})`;
    this.stage.style.setProperty('--px', `${Math.max(2, s)}px`);
    this.crt.classList.toggle('off', !this.settings.get('scanlines') || s < 2);
  }

  show(id) { $('#' + id).classList.remove('hidden'); }
  hide(id) { $('#' + id).classList.add('hidden'); }
  isShown(id) { return !$('#' + id).classList.contains('hidden'); }

  toast(msg, ms = 2600) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
  }

  _wireSounds() {
    let last = null, lastAt = 0;
    const sel = '.btn, .menu-item, .char-cell, .toggle, .plate:not(.empty), .panel-close, .my-plate';
    this.root.addEventListener('pointerover', (e) => {
      const el = e.target.closest(sel);
      if (!el || el === last || el.disabled) return;
      last = el;
      const now = performance.now();
      if (now - lastAt > 45) { this.audio.hover(); lastAt = now; }
    });
    this.root.addEventListener('pointerout', (e) => { if (!e.relatedTarget || !e.relatedTarget.closest?.(sel)) last = null; });
    this.root.addEventListener('click', (e) => {
      const el = e.target.closest(sel);
      if (!el || el.disabled) return;
      if (el.matches('.panel-close, [data-close]')) this.audio.back(); else this.audio.click();
    });
  }
}

// Keyboard navigation for a vertical list of buttons (main menu).
export class ListNav {
  constructor(items, onActivate) {
    this.items = items;
    this.index = -1;
    this.onActivate = onActivate;
    items.forEach((el, i) => el.addEventListener('pointerenter', () => this.focus(i, false)));
  }
  focus(i, sound = true) {
    this.items.forEach((el) => el.classList.remove('focus'));
    this.index = (i + this.items.length) % this.items.length;
    this.items[this.index].classList.add('focus');
    return sound;
  }
  key(e) {
    if (e.key === 'ArrowDown' || e.key === 's') { this.focus(this.index + 1); return 'move'; }
    if (e.key === 'ArrowUp' || e.key === 'w') { this.focus(this.index < 0 ? this.items.length - 1 : this.index - 1); return 'move'; }
    if ((e.key === 'Enter' || e.key === ' ') && this.index >= 0) { this.onActivate(this.items[this.index]); return 'activate'; }
    return null;
  }
  clear() { this.items.forEach((el) => el.classList.remove('focus')); this.index = -1; }
}
