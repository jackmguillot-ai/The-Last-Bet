// DealerController: speaks lines. Drives the DealerView (gestures, jaw),
// the voice (audio) and the dialogue box (via callbacks), with a
// deliberate typewriter cadence that pauses on punctuation.
import { Emitter } from '../core/events.js';
import { DEALER_NAME } from '../../shared/dealerLines.js';

export class DealerController extends Emitter {
  constructor({ view, audio, settings, onText, onHide }) {
    super();
    this.view = view;
    this.audio = audio;
    this.settings = settings;
    this.onText = onText || (() => {});
    this.onHide = onHide || (() => {});
    this.cur = null;
    this.queue = [];
  }

  // line: { text, gesture, target:{x,y}|null, duration(ms), interrupt=true }
  say(line) {
    if (!line || !line.text) return;
    if (line.interrupt === false && this.cur) { this.queue.push(line); return; }
    this.queue = [];
    this._start(line);
  }

  _start(line) {
    const duration = line.duration || 1300 + line.text.length * 48;
    const speed = this.settings.get('textSpeed') || 1;
    // finish typing within ~70% of the hold time
    const cps = Math.max(18 * speed, line.text.length / ((duration / 1000) * 0.7));
    this.cur = { ...line, shown: 0, acc: 0, pause: 0, hold: duration / 1000, elapsed: 0, cps, blip: 0 };
    this.view.gesture(line.gesture || 'idle', { target: line.target || null, duration: Math.max(1500, duration) });
    if (line.gesture === 'lean') this.view.stare(1);
    this.onText(DEALER_NAME, '', false);
    this.emit('line', line);
  }

  clear() {
    this.cur = null; this.queue = [];
    this.onHide();
  }

  update(dt) {
    const c = this.cur;
    if (!c) return;
    c.elapsed += dt;
    if (c.shown < c.text.length) {
      if (c.pause > 0) { c.pause -= dt; return; }
      c.acc += dt * c.cps;
      while (c.acc >= 1 && c.shown < c.text.length) {
        c.acc -= 1;
        const ch = c.text[c.shown++];
        if (/[A-Za-z0-9$]/.test(ch)) {
          this.view.mouth();
          this.audio.voice((ch.toLowerCase().charCodeAt(0) % 11) / 11); // one soft click per letter
        }
        if (ch === '.' || ch === '?' || ch === '!') { c.pause = c.text[c.shown] === '.' ? 0.12 : 0.28; break; }
        if (ch === ',') { c.pause = 0.14; break; }
      }
      this.onText(DEALER_NAME, c.text.slice(0, c.shown), c.shown >= c.text.length);
    } else if (c.elapsed > c.hold + 0.6) {
      this.cur = null;
      if (this.queue.length) this._start(this.queue.shift());
      else this.onHide();
    }
  }
}
