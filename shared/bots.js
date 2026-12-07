// House players that fill empty chairs. Pure data + tiny helpers.
import { CHARACTER_IDS } from './characters.js';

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

export function sanitizeProfile(profile = {}) {
  let username = String(profile.username || '').replace(/[^\w .'\-]/g, '').trim().slice(0, 16);
  if (!username) username = 'Stranger';
  const characterId = CHARACTER_IDS.includes(profile.characterId) ? profile.characterId : CHARACTER_IDS[0];
  const wins = Math.max(0, Math.min(99999, Number(profile.wins) | 0));
  const gamesPlayed = Math.max(0, Math.min(99999, Number(profile.gamesPlayed) | 0));
  return { username, characterId, wins, gamesPlayed };
}
