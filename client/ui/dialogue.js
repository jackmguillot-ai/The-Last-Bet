// DialogueBox: cinematic subtitles for the dealer.
import { $ } from './dom.js';

export class DialogueBox {
  constructor() {
    this.el = $('#dialogue');
    this.nameEl = this.el.querySelector('.dialogue-name');
    this.textEl = this.el.querySelector('.dialogue-text');
  }
  show(name, text, done) {
    this.el.classList.remove('hidden');
    this.nameEl.textContent = name;
    this.textEl.textContent = text;
    if (!done) {
      const caret = document.createElement('span');
      caret.className = 'caret';
      this.textEl.append(caret);
    }
  }
  hide() { this.el.classList.add('hidden'); }
}
