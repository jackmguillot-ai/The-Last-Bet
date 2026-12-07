// House players that fill empty chairs. Pure data + tiny helpers.
import { CHARACTER_IDS } from './characters.js';
import { TABLE } from './constants.js';

export const BOT_NAMES = [
  'Vesper', 'Mr. Hollow', 'Ruth Ashby', 'Silas Crane', 'Dove', 'Old Marlowe',
  'Ines Vale', 'Jonah Pike', 'Grey', 'Lottie Black', 'Abel Thorn', 'Mother Kell',
  'Cass', 'August Ruin', 'Nell', 'Quill', 'Hester', 'Bram',
];

export function pickBotIdentity(rng, takenNames, takenCharacters) {
  const names = BOT_NAMES.filter((n) => !takenNames.includes(n));
  const chars = CHARACTER_IDS.filter((c) => !takenCharacters.includes(c));
  return {
    username: names.length ? rng.pick(names) : 'Stranger ' + rng.int(10, 99),
    characterId: chars.length ? rng.pick(chars) : rng.pick(CHARACTER_IDS),
    wins: rng.int(0, 40),
  };
}

// Money someone brings to a table: a whole number of dollars, at least one,
// at most TABLE.MAX_MONEY; anything else (missing, broke, garbage) is the
// house's stake of TABLE.STARTING_BALANCE.
export function cleanMoney(v) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 1) return TABLE.STARTING_BALANCE;
  return Math.min(TABLE.MAX_MONEY, n);
}

export function sanitizeProfile(profile = {}) {
  let username = String(profile.username || '').replace(/[^\w .'\-]/g, '').trim().slice(0, 16);
  if (!username) username = 'Stranger';
  const characterId = CHARACTER_IDS.includes(profile.characterId) ? profile.characterId : CHARACTER_IDS[0];
  const wins = Math.max(0, Math.min(99999, Number(profile.wins) | 0));
  const gamesPlayed = Math.max(0, Math.min(99999, Number(profile.gamesPlayed) | 0));
  return { username, characterId, wins, gamesPlayed, money: cleanMoney(profile.money) };
}
