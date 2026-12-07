// Shared constants used by both the browser client and the Node server.
export const VERSION = '0.1.0-foundation';

export const TABLE = Object.freeze({
  MIN_SEATS: 2,
  MAX_SEATS: 6,
  QUICKPLAY_SEATS: 6,
  STARTING_BALANCE: 1000,
  BASE_ANTE: 100,
  ANTE_STEP: 100,
  REVEAL_TIMEOUT_MS: 12000,
  LOBBY_COUNTDOWN_MS: 3500,
});

// Player status at the table.
export const STATUS = Object.freeze({
  WAITING: 'waiting',        // seated, not ready
  READY: 'ready',            // seated, ready for the game
  PLAYING: 'playing',        // alive in a running game
  ELIMINATED: 'eliminated',  // out of the game
  WINNER: 'winner',          // last one standing
  DISCONNECTED: 'disconnected',
});

export const STATUS_LABEL = Object.freeze({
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
  // server -> client
  WELCOME: 'welcome',
  JOINED: 'joined',
  LEFT: 'left',
  STATE: 'state',
  EVENT: 'event',
  ERROR: 'error',
  PRESENCE: 'presence',
});

export const SUITS = ['clubs', 'diamonds', 'hearts', 'spades']; // ascending tiebreak order
export const SUIT_GLYPH = { clubs: '♣', diamonds: '♦', hearts: '♥', spades: '♠' };
export const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export function cardLabel(card) {
  if (!card || card.hidden) return '??';
  return (RANK_LABEL[card.rank] || String(card.rank)) + SUIT_GLYPH[card.suit];
}
