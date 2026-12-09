// MainMenu: PLAY / LOBBIES / PRIVATE TABLE / DEPOSIT / CHARACTER / LEADERBOARD / STATISTICS / SETTINGS
// shown over the live gambling room.
import { $, $$ } from './dom.js';
import { ListNav } from './ui.js';
import { VERSION } from '../../shared/constants.js';
import { money as fmt } from './dom.js';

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
  setNetwork(mode, presence, notice) {
    const el = $('#net-status');
    const n = presence?.online || 1;
    const room = presence?.room;
    const where = room ? (room.isPublic ? 'public room' : room.code === 'LOCAL' ? 'test room' : `room ${room.code}`) : '';
    let text;
    const tables = presence && presence.tables ? ` · ${presence.tables} table${presence.tables === 1 ? '' : 's'}` : '';
    if (mode === 'arka') text = `● ARKA — ${n} player${n === 1 ? '' : 's'} in this ${where || 'room'}${tables}`;
    else if (mode === 'arka-test') text = `● ARKA TEST MODE — ${n} tab${n === 1 ? '' : 's'} in this room${tables}`;
    else if (mode === 'server') text = `● ONLINE — ${n} soul${n === 1 ? '' : 's'} in the building${tables}`;
    else text = '○ OFFLINE — the house plays alone';
    el.textContent = text;
    el.title = notice || '';
    el.classList.toggle('online', mode !== 'offline');
  }
  setPlayer(profile, character, platformName, money) {
    $('#menu-player').textContent = `${platformName || profile.username} · ${character.name}`;
    // your money, top right
    const box = $('#menu-money');
    box.classList.toggle('hidden', money == null);
    if (money != null) {
      const v = $('#menu-money-v'), txt = fmt(money);
      if (v.textContent && v.textContent !== txt) { box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump'); }
      v.textContent = txt;
    }
  }
  show() { this.el.classList.remove('hidden'); }
  hide() { this.el.classList.add('hidden'); this.nav.clear(); }
  get visible() { return !this.el.classList.contains('hidden'); }
}
