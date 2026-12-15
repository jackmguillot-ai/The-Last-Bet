// Registry of games the table can host. Texas Hold'em is the house game;
// Baccarat and blackjack are house-banked: everyone bets against the dealer
// (`house: true`, a `night` class, one player is enough to begin). "High
// Card", the opening ritual, can still be chosen at a private table.
// The Chamber is a revolver auctioned pull by pull: players against each
// other, the house only loads and supervises (a `night` class, two to begin).
// The Shells is house-banked too: three cups, a glass eye, his quick hands.
// Roulette is declared so the dealer can name it, but is locked (and not
// offered in the menus) until a later stage.
import { highCard } from './highCard.js';
import { BaccaratNight } from './baccaratTable.js';
import { BlackjackNight } from './blackjackTable.js';
import { ChamberNight } from './chamberTable.js';
import { ShellsNight } from './shellsTable.js';

export const GAMES = [
  { id: 'holdem', name: 'Texas Hold\'em', short: 'POKER', subtitle: 'Two cards. Five on the felt. Many lies.', status: 'ready', impl: null, minSeats: 2 },
  { id: 'baccarat', name: 'Baccarat', short: 'BACCARAT', subtitle: 'Player. Banker. Blood.', status: 'ready', house: true, night: BaccaratNight, minSeats: 1 },
  { id: 'blackjack', name: 'Blackjack', short: 'BLACKJACK', subtitle: 'Twenty-one. The house stands on seventeen.', status: 'ready', house: true, night: BlackjackNight, minSeats: 1 },
  { id: 'high-card', name: 'High Card', short: 'HIGH CARD', subtitle: 'The opening ritual', status: 'ready', impl: highCard, minSeats: 2 },
  { id: 'roulette', name: 'Roulette', subtitle: 'The wheel remembers.', status: 'locked' },
  { id: 'shells', name: 'The Shells', short: 'THE SHELLS', subtitle: 'Three cups. One eye. Watch his hands.', status: 'ready', house: true, night: ShellsNight, minSeats: 1 },
  { id: 'chamber', name: 'The Chamber', short: 'THE CHAMBER', subtitle: 'Six chambers. One truth.', status: 'ready', night: ChamberNight, minSeats: 2, allowance: 2000 },
];

export function getGame(id) {
  return GAMES.find((g) => g.id === id);
}

// The games a player may choose to play (menus, the host's picker).
export const PLAYABLE = GAMES.filter((g) => g.status === 'ready');
export const minSeatsFor = (id) => (getGame(id) || {}).minSeats || 2;
