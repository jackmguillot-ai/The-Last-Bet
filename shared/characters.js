// The roster of original characters. Pure data: the client's characterArt.js
// interprets `look` to paint each one; the server uses ids/names only.
export const CHARACTERS = [
  {
    id: 'widow',
    name: 'The Widow',
    bio: 'Buried three husbands. Kept their luck. Wears black so the stains never show.',
    look: {
      build: 'slim', skin: '#d9c2b0', hair: { style: 'bun', color: '#140e10' },
      hat: { type: 'veil', color: '#0d0a0c' },
      coat: { style: 'dress', color: '#17111a', trim: '#2b2030' }, shirt: '#2b2030',
      tie: { type: 'none' },
      face: { lipstick: '#7a1018', brows: 'thin' },
      accessory: 'pearls', smokes: true,
    },
  },
  {
    id: 'butcher',
    name: 'The Butcher',
    bio: 'Counts chips the way he counts cuts. Never wipes the apron. Never needs to.',
    look: {
      build: 'broad', skin: '#c89272', hair: { style: 'bald', color: '#2a1a12' },
      hat: null,
      coat: { style: 'apron', color: '#3d3026', trim: '#5b1712' }, shirt: '#b5aa96',
      tie: { type: 'none' },
      face: { beard: 'stubble', scar: true, brows: 'heavy' },
      accessory: null, smokes: false,
    },
  },
  {
    id: 'gent',
    name: 'The Gentleman',
    bio: 'Owns half the city. Bets the other half. His monocle has seen men beg.',
    look: {
      build: 'normal', skin: '#e0b998', hair: { style: 'short', color: '#5a5048' },
      hat: { type: 'bowler', color: '#1a1614' },
      coat: { style: 'suit', color: '#3a3836', trim: '#26231f' }, shirt: '#d8cfbf',
      tie: { type: 'cravat', color: '#6e1414' },
      face: { mustache: 'waxed', monocle: true, brows: 'normal' },
      accessory: null, smokes: true,
    },
  },
  {
    id: 'drifter',
    name: 'The Drifter',
    bio: 'No name. No past. No tells. Rode in on the rain and means to ride out on it.',
    look: {
      build: 'normal', skin: '#b98a68', hair: { style: 'long', color: '#2b2018' },
      hat: { type: 'wide', color: '#2a2018' },
      coat: { style: 'coat', color: '#4a3b2b', trim: '#30251a' }, shirt: '#6b5a48',
      tie: { type: 'none' },
      face: { beard: 'stubble', brows: 'heavy', shadowEyes: true },
      accessory: 'toothpick', smokes: false,
    },
  },
  {
    id: 'debtor',
    name: 'The Debtor',
    bio: 'Owes more than he is worth. Tonight, one way or another, the debt is settled.',
    look: {
      build: 'slim', skin: '#cdb39a', hair: { style: 'messy', color: '#3a2c22' },
      hat: null,
      coat: { style: 'shirt', color: '#bfb49e', trim: '#8c7f68' }, shirt: '#bfb49e',
      tie: { type: 'loose', color: '#3d1c1c' },
      face: { bandage: true, sweat: true, brows: 'worried', eyeBags: true },
      accessory: null, smokes: true,
    },
  },
  {
    id: 'saint',
    name: 'The Saint',
    bio: 'Prays before every hand. Never to God. One eye clouded white; it sees enough.',
    look: {
      build: 'slim', skin: '#d4b8a2', hair: { style: 'greybun', color: '#a49c94' },
      hat: null,
      coat: { style: 'dress', color: '#231c18', trim: '#3a2e26' }, shirt: '#3a2e26',
      tie: { type: 'none' },
      face: { cataract: true, wrinkles: true, brows: 'thin' },
      accessory: 'rosary', smokes: false,
    },
  },
  {
    id: 'kid',
    name: 'The Kid',
    bio: 'Too young for this room. The room does not care. Lucky, so far.',
    look: {
      build: 'slim', skin: '#e3c0a0', hair: { style: 'short', color: '#7a4a28' },
      hat: { type: 'cap', color: '#3b3a33' },
      coat: { style: 'jacket', color: '#5b4632', trim: '#3d2f22' }, shirt: '#7c6f5c',
      tie: { type: 'none' },
      face: { freckles: true, brows: 'normal' },
      accessory: 'scarf', smokes: false,
    },
  },
  {
    id: 'masque',
    name: 'The Masque',
    bio: 'Nobody has seen the face beneath the porcelain. Nobody who wanted to sleep again.',
    look: {
      build: 'normal', skin: '#cfb8a6', hair: { style: 'slick', color: '#0c0a0a' },
      hat: null,
      coat: { style: 'tux', color: '#121014', trim: '#232028' }, shirt: '#e2dccf',
      tie: { type: 'bow', color: '#0a0a0a' },
      face: { mask: true, brows: 'none' },
      accessory: 'carnation', smokes: false,
    },
  },
];

export const CHARACTER_IDS = CHARACTERS.map((c) => c.id);
export function getCharacter(id) {
  return CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
}

// THE HOUSE: the dealer's look (client-side art only)
export const DEALER_LOOK = {
  build: 'dealer', skin: '#9c8e76', hair: { style: 'slick', color: '#1a1410', recede: 1 },
  coat: { style: 'suit', color: '#5a1214', trim: '#2a0a0a' }, shirt: '#857c70',
  tie: { type: 'bow', color: '#0a0a0a' }, face: {}, hat: null,
};
