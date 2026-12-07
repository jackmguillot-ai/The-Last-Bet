// Registry of games the table can host. Texas Hold'em is the house game;
// "High Card", the opening ritual, can still be chosen at a private table.
// The other gambling games are declared so menus and the dealer can name
// them, but they are locked until later stages.
import { highCard } from './highCard.js';

export const GAMES = [
  { id: 'holdem', name: 'Texas Hold\'em', subtitle: 'Two cards. Five on the felt. Many lies.', status: 'ready', impl: null },
  { id: 'high-card', name: 'High Card', subtitle: 'The opening ritual', status: 'ready', impl: highCard },
  { id: 'baccarat', name: 'Baccarat', subtitle: 'Player. Banker. Blood.', status: 'locked' },
  { id: 'roulette', name: 'Roulette', subtitle: 'The wheel remembers.', status: 'locked' },
  { id: 'chamber', name: 'The Chamber', subtitle: 'Six chambers. One truth.', status: 'locked' },
];

export function getGame(id) {
  return GAMES.find((g) => g.id === id);
}
