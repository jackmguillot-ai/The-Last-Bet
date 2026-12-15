// Lobbies: every table in a room (Arka) or on the server, listed for the
// LOBBIES screen and used by quick play to choose where to sit.
//
// A lobby is one table playing one game. Each game mode has its own tables:
// quick play sits you at a table of that game that is still waiting for
// players and has a free chair, and opens a new one when there is none.
// The list shows every table with someone at it; one mid-night can be
// joined to watch, with a chair when that night ends.
import { PHASE, TABLE } from './constants.js';
import { getGame } from './games/registry.js';

// the games that have their own lobbies, in the order the menus show them
export const LOBBY_GAMES = ['holdem', 'baccarat', 'blackjack', 'shells', 'chamber'];

const ready = (id) => { const g = getGame(id); return !!(g && g.status === 'ready'); };
export const lobbyGame = (id) => (ready(id) ? id : 'holdem');

// "HOLD'EM 2": the lowest number no other table of that game is using
export function nextTableName(game, takenNames) {
  const g = getGame(game) || getGame('holdem');
  const base = (g.short === 'POKER' ? 'HOLD\'EM' : g.short || g.name.toUpperCase());
  const taken = new Set(takenNames || []);
  for (let n = 1; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

// what the list shows of a table, from its public snapshot (no cards, no chat)
export function lobbyFromSnapshot(s) {
  if (!s) return null;
  const people = (s.players || []).filter((p) => !p.isBot);
  const seated = (s.players || []).filter((p) => p.seat != null);
  const inNight = s.phase === PHASE.INTRO || s.phase === PHASE.PLAYING;
  return {
    id: s.id,
    name: s.name || nextTableName(s.game, []),
    game: lobbyGame(s.game),
    isPrivate: !!s.isPrivate,
    code: s.code || null,
    seats: s.seats,
    seated: seated.length,
    humans: people.length,
    members: (s.players || []).length,
    maxMembers: s.maxMembers || TABLE.MAX_MEMBERS,
    phase: s.phase,
    inNight,
    alive: inNight ? seated.filter((p) => p.status === 'playing').length : 0,
    hand: s.poker ? s.poker.handNo || 0 : s.round || 0,
    host: (people.find((p) => p.id === s.hostId) || {}).username || null,
    // who is there, chairs first
    names: people.slice().sort((a, b) => (a.seat == null) - (b.seat == null) || (a.seat ?? 0) - (b.seat ?? 0))
      .map((p) => ({ name: p.username, seated: p.seat != null, connected: p.connected !== false })),
    bots: (s.players || []).filter((p) => p.isBot).length,
  };
}

// A table that a quick player can sit straight down at: same game, not in a
// night, a free chair, room for one more, and somebody already waiting.
export function canQuickSit(l, game) {
  return l && l.game === game && !l.inNight && l.phase !== PHASE.COUNTDOWN
    && l.seated < l.seats && l.members < l.maxMembers && l.humans > 0;
}
// the best such table: the fullest first (a night starts sooner), then the oldest name
export function pickLobby(list, game) {
  const g = lobbyGame(game);
  const open = (list || []).filter((l) => canQuickSit(l, g));
  open.sort((a, b) => b.seated - a.seated || b.humans - a.humans || String(a.name).localeCompare(String(b.name), 'en', { numeric: true }));
  return open[0] || null;
}

// the list as the LOBBIES screen orders it: by game, then by name
export function sortLobbies(list) {
  const order = (g) => { const i = LOBBY_GAMES.indexOf(g); return i < 0 ? 99 : i; };
  return (list || []).filter(Boolean).slice()
    .sort((a, b) => order(a.game) - order(b.game) || String(a.name).localeCompare(String(b.name), 'en', { numeric: true }));
}

// one line on what is happening at a table
export function lobbyStatus(l) {
  if (!l) return '';
  if (l.inNight) return l.hand ? `PLAYING · ${l.game === 'holdem' ? 'HAND' : 'ROUND'} ${l.hand}` : 'PLAYING · STARTING';
  if (l.phase === PHASE.COUNTDOWN) return 'STARTING';
  if (l.phase === PHASE.ENDED) return 'BETWEEN NIGHTS';
  return l.seated < l.seats ? 'WAITING FOR PLAYERS' : 'CHAIRS FULL';
}
