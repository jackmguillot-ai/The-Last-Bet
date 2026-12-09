// VaultPanel: the deposit / withdraw controls shown beside your briefcase.
// It only asks; main.js checks the rules (shared/vault.js), moves the money
// and tells the case to drop or lift the bills.
import { $, h, money } from './dom.js';
import { VAULT, maxDeposit, maxWithdraw } from '../../shared/vault.js';

const STEPS = [100, 1000, 5000, 10000];

export class VaultPanel {
  constructor({ onDeposit, onWithdraw, onClose, sound }) {
    Object.assign(this, { onDeposit, onWithdraw, onClose, sound });
    this.el = $('#vault');
    this.amount = 0;
    this.money = 0; this.vault = 0;
    this.ready = false;
    this._build();
  }
  _build() {
    const E = this.el;
    E.innerHTML = '';
    const btn = (label, cls, fn, extra = {}) => h('button', { class: 'btn ' + cls, onclick: (e) => { e.stopPropagation(); if (this.sound) this.sound(); fn(); }, ...extra }, label);
    this.vMoney = h('span', { class: 'vr-v' });
    this.vIn = h('span', { class: 'vr-v gold' });
    this.fill = h('div', { class: 'vault-fill' });
    this.cap = h('div', { class: 'vault-cap' });
    this.input = h('input', { id: 'vault-amount', type: 'text', inputmode: 'numeric', maxlength: '7', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Amount' });
    this.input.addEventListener('input', () => { this.amount = this._parse(this.input.value); this._refresh(false); });
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { this.input.blur(); this.onClose(); }
      if (e.key === 'Enter') { this.input.blur(); this._do('in'); }
    });
    this.dep = btn('DEPOSIT', 'primary', () => this._do('in'), { 'data-vault': 'deposit' });
    this.wd = btn('WITHDRAW', '', () => this._do('out'), { 'data-vault': 'withdraw' });
    this.depMax = btn('ALL I CAN', 'tiny', () => { this._set(maxDeposit(this.money, this.vault)); }, { title: 'Everything over $5,000, as far as the case holds', 'data-vault': 'max' });
    this.wdAll = btn('EMPTY IT', 'tiny', () => { this._set(maxWithdraw(this.vault)); }, { title: 'Everything in the case', 'data-vault': 'all' });
    this.msg = h('div', { class: 'vault-msg', 'aria-live': 'polite' });
    E.append(h('div', { class: 'vault-box' },
      h('div', { class: 'vault-title' }, 'THE BRIEFCASE'),
      h('div', { class: 'vault-row' }, h('span', { class: 'vr-l' }, 'ON YOU'), this.vMoney),
      h('div', { class: 'vault-row' }, h('span', { class: 'vr-l' }, 'IN THE CASE'), this.vIn),
      h('div', { class: 'vault-meter', title: `The case holds ${money(VAULT.MAX)}` }, this.fill),
      this.cap,
      h('div', { class: 'vault-amt' },
        btn('−', 'tiny', () => this._set(Math.max(0, this.amount - this._step())), { 'aria-label': 'Less' }),
        h('span', { class: 'va-cur' }, '$'), this.input,
        btn('+', 'tiny', () => this._set(this.amount + this._step()), { 'aria-label': 'More' })),
      h('div', { class: 'vault-steps' }, STEPS.map((s) => btn('+' + money(s).replace(',000', 'K'), 'tiny', () => this._set(this.amount + s), { 'data-step': s })), btn('CLEAR', 'tiny', () => this._set(0))),
      h('div', { class: 'btn-row vault-go' }, this.dep, this.wd),
      h('div', { class: 'btn-row vault-quick' }, this.depMax, this.wdAll),
      this.msg,
      h('div', { class: 'vault-note' }, `You must keep ${money(VAULT.MIN_ON_PERSON)} on you. The case holds ${money(VAULT.MAX)}.`),
      btn('CLOSE THE CASE  [ESC]', 'small vault-back', () => this.onClose(), { 'data-vault': 'close' })));
  }
  _step() { return this.amount >= 10000 ? 1000 : 100; }
  _parse(v) { const n = Math.floor(Number(String(v).replace(/[^\d]/g, '')) || 0); return Math.min(n, 9999999); }
  _set(n) { this.amount = Math.max(0, Math.floor(n / VAULT.BILL) * VAULT.BILL); this.input.value = this.amount ? this.amount.toLocaleString('en-US') : ''; this._refresh(false); }
  _do(dir) {
    if (!this.ready) return;
    const a = this.amount;
    const r = dir === 'in' ? this.onDeposit(a) : this.onWithdraw(a);
    if (r && r.error) this.say(r.error, true);
    else if (r && r.ok) { this.say(dir === 'in' ? `${money(a)} put away.` : `${money(a)} taken out.`); this._set(0); }
  }
  say(text, bad = false) {
    this.msg.textContent = text;
    this.msg.classList.toggle('bad', bad);
    this.msg.classList.remove('flash'); void this.msg.offsetWidth; this.msg.classList.add('flash');
  }
  update(moneyNow, vaultNow) {
    this.money = moneyNow; this.vault = vaultNow;
    this._refresh(true);
  }
  _refresh(all) {
    if (all) {
      this.vMoney.textContent = money(this.money);
      this.vIn.textContent = money(this.vault);
      this.fill.style.width = `${(100 * this.vault / VAULT.MAX).toFixed(1)}%`;
      this.cap.textContent = `${money(this.vault)} / ${money(VAULT.MAX)}`;
    }
    const a = this.amount, md = maxDeposit(this.money, this.vault), mw = maxWithdraw(this.vault);
    this.dep.disabled = !this.ready || !(a > 0) || a > md;
    this.wd.disabled = !this.ready || !(a > 0) || a > mw;
    this.depMax.disabled = !this.ready || md <= 0;
    this.wdAll.disabled = !this.ready || mw <= 0;
    this.dep.title = md > 0 ? `You can put away up to ${money(md)}` : this.vault >= VAULT.MAX ? 'The case is full.' : `You need more than ${money(VAULT.MIN_ON_PERSON)} on you to put any away.`;
    this.wd.title = mw > 0 ? `You can take out up to ${money(mw)}` : 'The case is empty.';
  }
  show() { this.el.classList.remove('hidden'); this.say(''); this._set(0); }
  setReady(r) { this.ready = r; this.el.classList.toggle('locked', !r); this._refresh(true); }
  hide() { this.el.classList.add('hidden'); this.setReady(false); this.input.blur(); }
  get visible() { return !this.el.classList.contains('hidden'); }
}
