# THE LAST BET — Stage 2: online tables

A browser game set in an underground gambling club that should have closed
decades ago. Stage 1 built the world, menus, players and dealer. Stage 2 adds
online play: 2–6 real players share a table, choose chairs, talk, gesture and
ready up. The real gambling games come in later stages.

No build step and no dependencies. Plain ES modules. (`npm run build:html`
bundles everything into one file, `dist/the-last-bet.html`.)

## Run it

```bash
npm start
```

Then open http://localhost:8080. This serves the game and a WebSocket
endpoint at `/ws`.

Any static file server works too, for example `python3 -m http.server`.

## Multiplayer

The game picks the first of these that works:

| Mode | When | Who decides outcomes |
|---|---|---|
| **ARKA** | hosted on Arka Games (`/player.html`) | the room's Arka host browser |
| **ONLINE** | served by `npm start` (WebSocket at `/ws`) | the Node server |
| **ARKA TEST MODE** | anywhere else with the Arka kit loaded | the first tab |
| **OFFLINE** | no network at all | this browser; chairs filled by HOUSE players |

The Arka kit loads from `<script src="https://arkagames.fun/sdk/arka-multiplayer.js">`
in `<head>`, before the game. Only its documented API is used:
`Arka.on/off`, `Arka.send`, `Arka.sendTo`, `Arka.players`, `Arka.me`,
`Arka.host`, `Arka.isHost`, `Arka.room`, `Arka.status`, `Arka.mode` and
`Arka.prompt.invite()`.

**Rooms on Arka.** Public matchmaking, private rooms, room codes, joining by
code and invites all live in Arka's own room menu. The kit has no call to
create or join a room from inside a game. The game shows the room you are in
(`Arka.room`), uses it as the table code, and offers INVITE FRIENDS. With our
own server, the game itself makes 4-letter private codes and runs quick-play.

**Authority.** Clients only send *intents* (sit, stand, ready, chat, emote,
lean, reveal, and host tools). `shared/tableEngine.js` validates every one,
then decides cards, payouts and eliminations. It runs on the Node server, or,
on Arka, in the Arka host's browser (as Arka's docs advise). That host
broadcasts state with every hidden card masked. Each player's own card goes
only to them (`Arka.sendTo`). Guests accept state only from `Arka.host`, so a
guest cannot forge balances or act for someone else. When the host leaves, the
next player Arka names takes over: chairs, balances and chat survive, and a
night in progress is called off, because nobody else ever held the hidden
cards. For a fully trusted referee, use the Node server.

**Lobby.** Everyone arrives standing and picks a chair (click an open chair).
The lobby shows the room code, host, counts, ready marks, the game, and who is
standing. You can stand up, ready up, LEAN IN [L], chat [ENTER], and use six
gestures [1–6]. Characters also fidget on their own: they drum their fingers,
look around and lean in. Public tables start themselves when every seated
player is ready. Private hosts get HOST TOOLS: number of chairs, game choice
(locked games shown), clearly labelled HOUSE players, asking someone to
stand, and BEGIN NOW.

**Reconnect.** A per-tab key in `sessionStorage` survives a reload. The table
holds your chair for 45 s, and a reload walks you straight back to it.

**Testing.** Open the game in several tabs of one browser: the Arka kit's test
mode puts them at one table. Add `#public` to the address for public-table
rules. `node tests/engine.test.mjs` runs the engine tests.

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
  net/network.js            picks a transport: Arka, WsTransport (server),
                            LocalTransport (offline); same protocol
  net/arkaTransport.js      Arka kit transport, host-authoritative engine
  game/session.js           client-side mirror of the table you sit at
  ui/                       menu, panels, HUD, dialogue, portraits
  dev/                      room-test.html / art-test.html for art work

server/                     zero-dependency Node HTTP + WebSocket server
tests/engine.test.mjs       engine tests on a virtual clock
```

## How it looks (and how to add to it)

- **2× pixels, relief-shaded.** Everything renders at 960×540 (layout units
  are 480×270). Faces, bodies, hands, the dealer, chairs and limbs are
  *relief sprites* (`render/relief.js`): a sampler gives height, colour and
  gloss per pixel and the renderer lights it from the hanging lamp, with
  cavity occlusion and self-shadowing. Sprites drawn rotated (arms, hands)
  are baked with `lightFor(angle)` so the lamp stays above them.
- **Depth.** The room is drawn in depth bands that shift at different rates as
  the pointer moves or you lean in (`GamblingRoom._off`). Bodies cast shadows
  on their chairs and darken where they sink behind the rail; the dealer
  throws a looming shadow on the wall.
- **Your hand of cards** (`room/handView.js`): cards are dealt into your left
  hand and fanned about the grip, so more than one card works for future
  games. PEEK bends the near corner up with your right thumb
  (`render/cardFold.js`); FLIP turns the card and lays it face up.
- **The dealer** (`render/dealerArt.js`): gaunt relief head and grin, a relief
  neck, collar and torso, and IK arms built from lit relief segments.

## Where things go next

- **A new game.** Add a module under `shared/games/` exposing the same shape
  as `highCard.js` (`anteFor`, `deal`, `resolve`, or whatever the game needs).
  Flip its status to `ready` in `registry.js`. Then call it from
  `TableEngine._runGame`. Dealer lines for it go in `dealerLines.js`.
- **New intents.** Add a case to `TableEngine.handle()`. Every transport
  forwards actions there unchanged, so a new intent works online, on Arka and
  offline at once.
- **New characters.** Add an entry with a `look` object to
  `shared/characters.js`. The art is procedural, so no image files are needed.
