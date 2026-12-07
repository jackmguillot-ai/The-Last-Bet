// Registry of games the table can host. Stage 1 ships only the opening
// "High Card" ritual (used to exercise rounds, payouts and eliminations).
// The real gambling games are declared here so menus/dealer can introduce
// them, but they are locked until later stages.
import { highCard } from './highCard.js';

export const GAMES = [
  { id: 'high-card', name: 'High Card', subtitle: 'The opening ritual', status: 'ready', impl: highCard },
  { id: 'poker', name: 'Poker', subtitle: 'Five cards. Many lies.', status: 'locked' },
  { id: 'baccarat', name: 'Baccarat', subtitle: 'Player. Banker. Blood.', status: 'locked' },
  { id: 'roulette', name: 'Roulette', subtitle: 'The wheel remembers.', status: 'locked' },
  { id: 'chamber', name: 'The Chamber', subtitle: 'Six chambers. One truth.', status: 'locked' },
];

export function getGame(id) {
  return GAMES.find((g) => g.id === id);
}
