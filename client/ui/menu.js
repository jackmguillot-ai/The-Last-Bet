// MainMenu: PLAY / PRIVATE TABLE / CHARACTER / STATISTICS / SETTINGS
// shown over the live gambling room.
import { $, $$ } from './dom.js';
import { ListNav } from './ui.js';
import { VERSION } from '../../shared/constants.js';

export class MainMenu {
  constructor({ ui, onAction }) {
    this.ui = ui;
    this.el = $('#menu');
    this.items = $$('.menu-item', this.el);
    this.nav = new ListNav(this.items, (el) => el.click());
    this.items.forEach((el) => el.addEventListener('click', () => onAction(el.dataset.action)));
    $('#version').textContent = 'v' + VERSION;
  }
  setActive(action) {
    this.items.forEach((el) => el.classList.toggle('active', el.dataset.action === action));
  }
  setNetwork(mode, presence) {
    const el = $('#net-status');
    if (mode === 'online') {
      el.textContent = `● ONLINE — ${presence?.online || 1} soul${(presence?.online || 1) === 1 ? '' : 's'} in the building`;
      el.classList.add('online');
    } else {
      el.textContent = '○ OFFLINE — the house plays alone';
      el.classList.remove('online');
    }
  }
  setPlayer(profile, character) {
    $('#menu-player').textContent = `${profile.username} · ${character.name}`;
  }
  show() { this.el.classList.remove('hidden'); }
  hide() { this.el.classList.add('hidden'); this.nav.clear(); }
  get visible() { return !this.el.classList.contains('hidden'); }
}
