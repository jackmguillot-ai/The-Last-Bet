# THE LAST BET — Stage 3: Texas Hold'em

A browser game set in an underground gambling club that should have closed
decades ago. Stage 1 built the world, menus, players and dealer. Stage 2 added
online play: 2–6 real players share a table, choose chairs, talk, gesture and
ready up. Stage 3 adds the first real game: no-limit Texas Hold'em.

## Texas Hold'em

2–6 players, everyone buys in with the same stack, and the night goes on until
one player holds every chip. Anyone who runs out of chips is settled for good.

- **Rules.** The dealer button moves left each hand. Small and big blinds are
  posted; heads up, the button posts the small blind and acts first before
  the flop. Two private cards each, then the flop (3), the turn (1) and the
  river (1), each after a burn card, with a betting round before and after.
  You can fold, check, call, bet, raise and go all in. A raise must be at least
  as big as the last full raise. An all-in for less than a full raise does not
  reopen the betting for players who already acted. Uncalled chips go back to
  the bettor.
- **Pots.** Side pots form at every all-in level. Each pot goes to the best
  hand among the players who paid into it. Ties split it, and the odd chip goes
  to the first winner left of the button. Chips left by a player who walks out
  stay in the pot.
- **Hands.** Best five of seven cards: straight flush (A-2-3-4-5 counts),
  four of a kind, full house, flush, straight, three of a kind, two pair, pair,
  high card, with kickers. Tests check the evaluator against the exact odds.
- **Blinds** go up every 6 hands ($10/$20, $15/$30, $25/$50, ...). Everyone
  plays the night with the money they carried in (see Money below).
- **Time.** 25 s to act, then the house checks or folds for you. A player who
  has dropped is checked or folded for at once, and keeps the chair if they
  come back. Between hands, the next hand starts when everyone clicks DEAL ME
  IN, or after 15 s.
- **Controls.** On your turn: FOLD [F], CHECK / CALL [C] (or [SPACE]), and a
  raise you size with the slider, − / + or the MIN, ½ POT, POT and MAX presets,
  then RAISE [R]. LOOK AT CARDS [P] lifts the corners of your cards. Your
  plate shows your two cards and what they make with the board.
- **On the table.** Cards are dealt from the dealer's hand. The flop rolls
  over one card at a time, and the turn and river come slowly while the lamp
  dims and a heartbeat plays. Bets slide out as chips and are swept into the
  pot, and the pot is pushed to the winner. At a showdown the cards turn over
  one hand at a time, and the winning five cards lift and glow. Plates show
  each player's bet, last move, D / SB / BB, folds, all-ins and whose turn it
  is (with a draining timer). The top centre shows the pot, any side pots and
  the board.
- **Privacy.** Each player gets their own cards and nothing else: the
  server sends each player a separate state, and an Arka host sends hole
  cards only to their owner (`Arka.sendTo`). Everyone else sees card backs
  until a showdown.

No build step and no dependencies. Plain ES modules. (`npm run build:html`
bundles everything into one file, `dist/the-last-bet.html`.)

## The Shells

A house game for one to six players. The dealer hides a glass eye under one
of three tin cups on a leather mat, moves the cups, and you bet on a cup.
Finding the eye pays 2 to 1. A night is ten hands, and the minimum bet rises
each hand. No more than ten times the minimum may go in front of a cup (the
table limit). Players who run out of money are settled with the revolver;
everyone else walks out with what they have.

- **Each hand.** He takes the eye from a skull-cap bowl, holds it up to the
  table, and puts it on the leather in front of a cup. The same hand slides
  that cup forward over it and draws it back into place. Then he moves the
  cups. In a swap, the cup in the lower place goes
  round the front and the other goes round the back. A feint starts the same
  way and comes back. Late in the night the moves get faster and more
  numerous. The betting opens only after the cups stop. When betting closes,
  the cups come up one at a time, starting with the one that has the most
  money in front of it. The cup with the eye is set down behind the eye so it
  stays in sight, and the eye goes back in the bowl after the payout (if his
  right hand still has it, he passes it to his left, which is the hand
  nearest the bowl).
- **His hands.** Sometimes, during a move of the cup that hides the eye, the
  cup lifts a little at its back lip and the eye rolls out into his curled
  fingers. If you watch closely you can see it happen. A palmed eye is under
  no cup at all. He loads it under the cup with the least money on it as he
  lifts that cup (choosing only once the bets are closed), and the hand that
  holds it is the hand that lifts that cup. The chance of a palm grows
  through the night.
- **Fair to everyone.** Every move is sent to every screen and played out
  exactly the same way, worked out from the time into the move, so a screen
  that joins in the middle of a shuffle picks it up at the same point. Where
  the eye ends up is never in anyone's state until its cup comes up.
- **Controls.** Pick a chip, then click CUP I, II or III, or press 1, 2 or 3.
  A chip on another cup moves your whole bet there. Players point at their
  cup as their money goes down.
- **Files.** `shared/games/shells.js` holds the rules (moves, the palm, the
  load, payouts). `shared/games/shellsTable.js` runs a night.
  `client/world/shells3d.js` is the mat, the cups, the eye, the bowl, and the
  dealer's hands. The models are Blender props: `shellCup`, `glassEye`,
  `skullBowl` and `shellMat`.

## Money and the leaderboard

- **Your money is saved.** A new player starts with $1,000. The money you carry
  is kept between nights, between visits and across reloads.
- **A night stakes everything you carry.** Win the night and you keep all the
  chips at the table. Die and you start again with $1,000. Walking out
  mid-night counts as dying: you go home with $1,000 and your chips stay in
  play.
- **Where it is kept.** The browser saves it (`localStorage`, key
  `thelastbet:wallets`), one wallet per identity: your Arka name on Arka, or
  `local` elsewhere. Arka has no per-player save, so a wallet lives in the
  browser that earned it.
- **Leaderboard.** LEADERBOARD in the menu, or the ♛ button at the table,
  lists the players online right now, richest first, with your row marked.
  - On Arka, each player publishes their money in the room's shared state
    (`lb:<id>`), and the host clears players who have gone.
  - On the Node server, the server builds the list from everyone connected.
    Anyone at a table counts their live chips.
  - Offline, it shows just you.
- **Richest ever (Arka).** Each player's best total is also submitted to
  Arka's global leaderboard (`money`, keeps the best). The panel shows the
  top ten.
- **Who decides.** At a table, the authority decides who wins money: the
  server, or the Arka host. Wallets themselves are kept by each browser, so a
  determined player could edit their own. Use a server-side account store if
  that ever matters.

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

**Lobbies.** A room holds any number of tables, each playing one game, named
HOLD'EM 1, BACCARAT 2 and so on (`shared/lobbies.js`). PLAY sits you at a table
of the game you chose that is still waiting for players and has a free chair,
or opens a new one. LOBBIES lists every table with people at it, grouped by
game and updated live: who is there, chairs taken, and whether a night is under
way. JOIN a waiting table; WATCH one mid-night (you stand at the rail and get a
chair when that night ends); or open a new table of any game. A table nobody
is at any more closes. On Arka the host's browser runs every table in the room
and sends each table's public snapshot to everyone, which is what the list is
drawn from and why a host hand-over rebuilds every table. With our own server
the list shows its public tables; private tables are found by code only.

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
standing. You can stand up, ready up, LEAN IN [L], chat [ENTER], use six gestures
[1–6], and look around the table with the arrow keys. Characters also fidget on their own: they drum their fingers,
look around and lean in. Public tables start themselves when every seated
player is ready. Private hosts get HOST TOOLS: number of chairs, game choice
(locked games shown), clearly labelled HOUSE players, asking someone to
stand, and BEGIN NOW.

**Reconnect.** A per-tab key in `sessionStorage` survives a reload. The table
holds your chair for 45 s, and a reload walks you straight back to it.

**Testing.** Open the game in several tabs of one browser: the Arka kit's test
mode puts them in one room, with as many tables as they open. Add `#public` to the address for public-table
rules. `npm test` runs the engine, hold'em rules and hold'em table tests
(two players, six players, folding, all-ins, side pots, disconnects, hand
rankings, simultaneous clicks, timeouts), the money tests (stakes, death
resets to $1,000, walk-outs, carry-over between nights), and the lobby tests
(several players' Arka transports in one stand-in room: a table per game,
quick play, the list, joining mid-night, switching, host hand-over).
`npm run test:e2e` drives the real game in several browser tabs, including
`tests/lobbies.e2e.cjs` (watching and switching between all three games).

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
  games/registry.js         list of games (Texas Hold'em is playable;
                            baccarat, roulette, chamber are locked)
  games/holdem.js           hold'em rules: deck, hand evaluator, blinds,
                            betting, side pots, showdown (pure, no I/O)
  games/holdemTable.js      runs a night of hold'em on the table engine:
                            turns, timers, dealer lines, private cards
  games/holdemBot.js        HOUSE players (Monte Carlo hand strength)
  games/highCard.js         the old high-card ritual (still selectable)
  games/shells.js           THE SHELLS rules: shuffle plans, the palm, the load
  games/shellsTable.js      a night of THE SHELLS on the table engine
  lobbies.js                the lobby list: table names, quick-play choice
  bots.js, rng.js

client/
  main.js                   boot + wiring between systems; frame loop
  world/                    the 3D game (three.js, vendor/three/):
    world3d.js              renderer, camera rig, HUD projection
    post.js                 the pixel overlay (supersample, bloom, palette
                            quantize, Bayer dither, grain, vignette)
    bar.js, textures.js     the room: walls, window, door, clock, shrine,
                            TV, bar, neon, cameras, lamp; procedural textures
    sculpt.js, anatomy.js   SDF sculpting + meshing; the characters' bodies
    builder.js, buildWorker sculpting runs in a worker pool
    characterModel.js       skinned model: skeleton, IK arms, hands, face
    cast.js                 seats everyone, poses them, the dealer
    layout3d.js             the room in metres; chairs spread evenly round
                            the table, the dealer at the far end
    cardMotion.js           card moves (deal, peek, flip) as plain maths,
                            for any number of cards a hand
    table3d.js, hand3d.js   cards and chips on the felt; your own body
    house3d.js              the house games' felt, bets and cards
    shells3d.js             THE SHELLS: mat, cups, eye, bowl, his hands
    room3d.js, portraits.js camera modes, CCTV views, UI anchors; portraits
  render/                   palette, card faces, title art, death cam
  room/                     table state: seating, dealer view (gestures),
                            table items (deal / flip / payout timings)
  players/playerManager.js  local profile + statistics (localStorage)
  dealer/dealerController   typewriter speech, his murmured voice, jaw
  audio/                    every sound physically modelled, no samples:
    dsp.js                  modal bodies, contact forces, stick-slip
                            friction, blast waves, a glottis and vocal tract
    room.js                 the bar's acoustics: image-source reflections
                            and a band-by-band tail (the reverb's impulse)
    sfx/*.js                the recipes: revolver, table, bodies, rig,
                            ambience, music (bowed basses, a music box, an
                            old upright piano)
    bank.js                 renders takes into buffers in idle slices
    audio.js                plays them placed round your head (HRTF), into
                            the room, through your ears (deafened by a shot)
    chamberSfx.js           THE CHAMBER's events onto the bank
  net/network.js            picks a transport: Arka, WsTransport (server),
                            LocalTransport (offline); same protocol
  net/arkaTransport.js      Arka kit transport, host-authoritative engine
  game/session.js           client-side mirror of the table you sit at
  ui/                       menu, panels, HUD, dialogue, portraits
  dev/                      world-test.html (the 3D room) / cards-test.html

server/                     zero-dependency Node HTTP + WebSocket server
tests/engine.test.mjs       engine tests on a virtual clock
tests/holdem.test.mjs       hold'em rules, rankings, pots
tests/holdemTable.test.mjs  hold'em nights: 2p, 6p, all-ins, disconnects
tests/audio.test.mjs        every sound renders sane, quick, and exists
tests/shells.test.mjs       THE SHELLS rules and nights; shells.e2e.cjs two tabs
```

## How it looks (and how to add to it)

- **A real 3D room under a pixel overlay.** The bar is a three.js scene
  rendered at 1280×720, box-filtered down to 640×360, then pushed through
  `world/post.js`: ACES tone mapping, bloom, vignette, film grain, a 4×4
  Bayer dither and quantization to the game palette. CSS scales the canvas
  up with crisp pixels. No sprites draw the world: walls, furniture,
  bottles, the neon, chips and cards are all meshes, lit by the hanging lamp
  (shadow-casting spot), the neon, the window's lightning, the TV and candles.
- **Every body is sculpted.** Characters are signed-distance sculptures
  (`world/sculpt.js`, `world/anatomy.js`): torso, limbs, faces, ears, teeth,
  eyes, hair, hats, clothes and fully jointed hands (every finger has three
  bones) are blended shapes meshed into one polygon surface with vertex
  colour, then skinned to a skeleton. No tubes, boxes or spheres stand in
  for a body part. Sculpting runs in a worker pool (`world/builder.js`); in
  the single-file build the worker is inlined and started from a Blob.
- **Animation.** `world/cast.js` poses everyone from the table state: heads
  and eyes track the dealer, a peeked card or you; hands move on springs and
  IK (tap, knock, reach, spread); smokers take drags. The dealer gestures
  from `room/dealerView.js` with two-bone IK arms and glowing eyes.
- **Cards on the felt.** Every card lies face down in front of its owner
  (`world/table3d.js`). PEEK: the owner's hand comes to it and the thumb
  lifts the near corner, bending it up to read the index underneath. SHOW:
  the hand takes the near edge, lifts it and turns the card over its far
  edge toward the dealer; it lands face up and stays. Every player does
  this, bots and other people as well as you. The moves are plain maths in
  `world/cardMotion.js`, and the per-card clocks in `room/tableItems.js`
  take a hand of any size (`p.cards` or `p.card`), so hold'em, baccarat or
  draw only need their own deal order and reveal rules.
- **Your seat is your view.** The camera sits in your own chair, wherever it
  is at the table (in multiplayer everyone sees from their own seat). The
  arrow keys turn your head, far enough to see everyone at the table but
  never round behind you; the pointer still moves your view a little. Your
  eyes drop to your card on their own while you work it.
- **Portraits** (`world/portraits.js`) are photographs of the same models,
  quantized to the palette.
- **The dead watch through the cameras.** CCTV views are real cameras in the
  room (`CCTV` in `world/room3d.js`); `render/deathCam.js` adds the lens,
  scanlines and tape noise. Before that, the blood: one solid red curtain
  with a soft, rounded front pours down the screen.

## Where things go next

- **A new game.** Add a module under `shared/games/`, as `holdem.js` (rules)
  and `holdemTable.js` (the night) do. Flip its status to `ready` in
  `registry.js`. Then call it from `TableEngine._runGame`. Dealer lines for it go in `dealerLines.js`.
- **New intents.** Add a case to `TableEngine.handle()`. Every transport
  forwards actions there unchanged, so a new intent works online, on Arka and
  offline at once.
- **New characters.** Add an entry with a `look` object to
  `shared/characters.js`. The models are sculpted from it in
  `world/anatomy.js`, so no image or model files are needed.
