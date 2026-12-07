# THE LAST BET — Stage 1 foundation

A browser game set in an underground gambling club that should have closed
decades ago. This stage builds the world, the menus, the players, the dealer
and the plumbing. The real games and real multiplayer come later.

No build step and no dependencies. Plain ES modules.

## Run it

```bash
npm start
```

Then open http://localhost:8080. This serves the game and a WebSocket
endpoint at `/ws`.

Any static file server works too, for example `python3 -m http.server`. Without
the Node server the game falls back to an in-browser table automatically
(OFFLINE mode, house players only).

## Layout

```
index.html, css/style.css   page shell; the UI lives in a 480×270 virtual box
assets/fonts/               bundled OFL pixel/serif fonts

shared/                     runs in browser AND Node (the server reuses it)
  constants.js              table rules, statuses, phases, network MSG types
  characters.js             the 8 original characters (bio + look data)
  dealerLines.js            everything THE HOUSE says, keyed by moment
  tableEngine.js            authoritative table: seats, lobby, countdown,
                            dealer script, rounds, eliminations, winner
  games/registry.js         list of games (poker, baccarat, roulette,
                            chamber are registered but locked)
  games/highCard.js         placeholder "ritual" used to exercise the flow
  bots.js, rng.js

client/
  main.js                   boot + wiring between systems; frame loop
  render/                   pixel renderer: palette, lighting, post FX,
                            room painter, props, particles, character,
                            dealer and title art
  room/                     the gambling room scene: seating, dealer view
                            (gestures/IK), table items (cards, chips)
  players/playerManager.js  local profile + statistics (localStorage)
  dealer/dealerController   typewriter speech, voice blips, jaw movement
  audio/audio.js            fully synthesized Web Audio: music, rain,
                            room tone, SFX, dealer voice
  net/network.js            transports: LocalTransport (in-browser engine)
                            and WsTransport (server), same protocol
  game/session.js           client-side mirror of the table you sit at
  ui/                       menu, panels, HUD, dialogue, portraits
  dev/                      room-test.html / art-test.html for art work

server/                     zero-dependency Node HTTP + WebSocket server
```

## Where things go next

- **A new game.** Add a module under `shared/games/` exposing the same shape
  as `highCard.js` (`anteFor`, `deal`, `resolve`, or whatever the game needs).
  Flip its status to `ready` in `registry.js`. Then call it from
  `TableEngine._runGame`. Dealer lines for it go in `dealerLines.js`.
- **Real multiplayer.** The client only ever talks through
  `network.send(MSG.*)` and listens for `state` / `event` messages. Point
  `Network.init` at a real server (or keep `server/server.js`, which already
  runs `TableEngine` authoritatively per room, with quick-play and 4-letter
  private codes). `snapshotFor(viewerId)` already hides other players'
  unrevealed cards.
- **New characters.** Add an entry with a `look` object to
  `shared/characters.js`. The art is procedural, so no image files are needed.
