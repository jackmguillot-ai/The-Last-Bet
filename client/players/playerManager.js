// PlayerManager: the local player's profile (username, character), money
// and lifetime statistics. Persisted locally; sent to tables as a profile.
//
// MONEY is kept per identity (your Arka name on Arka, this browser
// otherwise). You start with TABLE.STARTING_BALANCE; whatever a table's
// authority says you carry out of a night is saved here, and the next table
// you sit at is told about it. Die and the authority hands you $1000 again.
import { storage } from '../core/storage.js';
import { Emitter } from '../core/events.js';
import { CHARACTER_IDS, getCharacter } from '../../shared/characters.js';
import { TABLE } from '../../shared/constants.js';
import { cleanMoney } from '../../shared/bots.js';
import { cleanVault } from '../../shared/vault.js';

const DEFAULT_STATS = {
  gamesPlayed: 0, wins: 0, timesSettled: 0, roundsSurvived: 0, bestFinish: null,
  totalWinnings: 0, biggestPot: 0, tablesJoined: 0, firstVisit: null, lastVisit: null, history: [], richest: 0,
};
const STRANGER_NAMES = ['Stranger', 'Drifter', 'Nobody', 'Lucky', 'Ashen', 'Mercy', 'Crow'];

export class PlayerManager extends Emitter {
  constructor() {
    super();
    const p = storage.get('profile', null);
    this.profile = p && p.username ? p : {
      username: STRANGER_NAMES[Math.floor(Math.random() * STRANGER_NAMES.length)] + ' ' + (10 + Math.floor(Math.random() * 89)),
      characterId: CHARACTER_IDS[Math.floor(Math.random() * CHARACTER_IDS.length)],
      createdAt: Date.now(),
    };
    this.stats = { ...DEFAULT_STATS, ...(storage.get('stats', {}) || {}) };
    if (!this.stats.firstVisit) this.stats.firstVisit = Date.now();
    this.stats.lastVisit = Date.now();
    this.identity = 'local';
    this.wallets = storage.get('wallets', null) || {};
    // the briefcase: money put away, per identity like the wallet
    this.vaults = storage.get('vaults', null) || {};
    this.save();
  }
  // whose wallet: 'arka:<name>' on Arka, 'local' anywhere else
  setIdentity(id) {
    const key = String(id || 'local').slice(0, 64);
    if (key === this.identity) return;
    this.identity = key;
    this.emit('money', this.money);
    this.emit('vault', this.vault);
  }
  get money() {
    const v = this.wallets[this.identity];
    return v == null ? TABLE.STARTING_BALANCE : cleanMoney(v);
  }
  // what the table's authority says you carry now (saved at once)
  setMoney(n) {
    const v = cleanMoney(n);
    if (this.wallets[this.identity] === v) return false;
    this.wallets[this.identity] = v;
    if (v > (this.stats.richest || 0)) this.stats.richest = v;
    storage.set('wallets', this.wallets);
    storage.set('stats', this.stats);
    this.emit('money', v);
    return true;
  }
  // what is in your briefcase
  get vault() { return cleanVault(this.vaults[this.identity] || 0); }
  // move money between your pocket and the case together (both saved at once)
  setVault(money, vault) {
    this.vaults[this.identity] = cleanVault(vault);
    storage.set('vaults', this.vaults);
    if (!this.setMoney(money)) this.emit('money', this.money);
    this.emit('vault', this.vault);
  }
  save() {
    storage.set('profile', this.profile);
    storage.set('stats', this.stats);
  }
  get character() { return getCharacter(this.profile.characterId); }
  get startingBalance() { return TABLE.STARTING_BALANCE; }

  setUsername(name) {
    const clean = String(name || '').replace(/[^\w .'\-]/g, '').trim().slice(0, 16);
    if (!clean) return false;
    this.profile.username = clean;
    this.save(); this.emit('profile', this.profile);
    return true;
  }
  setCharacter(id) {
    if (!CHARACTER_IDS.includes(id)) return;
    this.profile.characterId = id;
    this.save(); this.emit('profile', this.profile);
  }
  // What we send to a table when sitting down.
  tableProfile() {
    return { username: this.profile.username, characterId: this.profile.characterId, wins: this.stats.wins, gamesPlayed: this.stats.gamesPlayed, money: this.money };
  }

  recordTableJoined() { this.stats.tablesJoined++; this.save(); }
  recordGame({ place, players, rounds, balance, won }) {
    const s = this.stats;
    s.gamesPlayed++;
    if (won) s.wins++; else s.timesSettled++;
    s.roundsSurvived += rounds || 0;
    if (place && (s.bestFinish == null || place < s.bestFinish)) s.bestFinish = place;
    if (won) { s.totalWinnings += balance; s.biggestPot = Math.max(s.biggestPot, balance); }
    s.history.unshift({ at: Date.now(), place, players, rounds, won, balance: balance || 0 });
    s.history = s.history.slice(0, 8);
    this.save(); this.emit('stats', s);
  }
  resetStats() {
    // the ledger burns; the money in your pocket does not
    this.stats = { ...DEFAULT_STATS, firstVisit: Date.now(), lastVisit: Date.now(), history: [], richest: this.money };
    this.save(); this.emit('stats', this.stats);
  }
}
