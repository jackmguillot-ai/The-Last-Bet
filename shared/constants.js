// Shared constants used by both the browser client and the Node server.
export const VERSION = '0.2.0-multiplayer';

export const TABLE = Object.freeze({
  MIN_SEATS: 2,
  MAX_SEATS: 6,
  QUICKPLAY_SEATS: 6,
  STARTING_BALANCE: 1000,    // what you start with, and start again with after you die
  EXECUTION_MS: 4300,        // from "eliminated" to the dealer's next word: the revolver is taken up, aimed, fired
  MAX_MONEY: 1e12,           // the most money anyone can carry (sanity cap on saved wallets)
  BASE_ANTE: 100,
  ANTE_STEP: 100,
  REVEAL_TIMEOUT_MS: 12000,
  LOBBY_COUNTDOWN_MS: 3500,
  RECONNECT_GRACE_MS: 45000,  // a dropped player's chair is held this long
  MAX_MEMBERS: 12,            // everyone in the room, seated or standing
  CHAT_MAX: 120,              // characters per message
  CHAT_HISTORY: 30,
});

// Emotes a player can make at the table (synced to everyone).
export const EMOTES = Object.freeze([
  { id: 'nod', label: 'NOD', icon: '▲' },
  { id: 'shake', label: 'SHAKE HEAD', icon: '✕' },
  { id: 'knock', label: 'KNOCK', icon: '♦' },
  { id: 'laugh', label: 'LAUGH', icon: '☻' },
  { id: 'glare', label: 'GLARE', icon: '◉' },
  { id: 'shrug', label: 'SHRUG', icon: '?' },
]);
export const EMOTE_IDS = EMOTES.map((e) => e.id);

// Player status at the table.
export const STATUS = Object.freeze({
  STANDING: 'standing',      // in the room, not seated
  WAITING: 'waiting',        // seated, not ready
  READY: 'ready',            // seated, ready for the game
  PLAYING: 'playing',        // alive in a running game
  ELIMINATED: 'eliminated',  // out of the game
  WINNER: 'winner',          // last one standing
  DISCONNECTED: 'disconnected',
});

export const STATUS_LABEL = Object.freeze({
  standing: 'STANDING',
  waiting: 'WAITING',
  ready: 'READY',
  playing: 'ALIVE',
  eliminated: 'SETTLED',
  winner: 'SURVIVOR',
  disconnected: 'GONE',
});

// Table phase.
export const PHASE = Object.freeze({
  LOBBY: 'lobby',
  COUNTDOWN: 'countdown',
  INTRO: 'intro',
  PLAYING: 'playing',
  ENDED: 'ended',
});

// Network message types.
export const MSG = Object.freeze({
  // client -> server
  HELLO: 'hello',
  QUICKPLAY: 'quickplay',
  CREATE_PRIVATE: 'create_private',
  JOIN_PRIVATE: 'join_private',
  LEAVE: 'leave',
  READY: 'ready',
  START: 'start',
  ADD_BOT: 'add_bot',
  REMOVE_BOT: 'remove_bot',
  ACTION: 'action',
  REMATCH: 'rematch',
  MONEY: 'money',            // your money, for the online leaderboard
  // server -> client
  WELCOME: 'welcome',
  JOINED: 'joined',
  LEFT: 'left',
  STATE: 'state',
  EVENT: 'event',
  ERROR: 'error',
  LEADERBOARD: 'leaderboard', // online players and their money, richest first
  PRESENCE: 'presence',
});

export const SUITS = ['clubs', 'diamonds', 'hearts', 'spades']; // ascending tiebreak order
export const SUIT_GLYPH = { clubs: '♣', diamonds: '♦', hearts: '♥', spades: '♠' };
export const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export function cardLabel(card) {
  if (!card || card.hidden) return '??';
  return (RANK_LABEL[card.rank] || String(card.rank)) + SUIT_GLYPH[card.suit];
}
