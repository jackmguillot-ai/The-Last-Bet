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
standing. You can stand up, ready up, LEAN IN [L], chat [ENTER], use six gestures
[1–6], and look around the table with the arrow keys. Characters also fidget on their own: they drum their fingers,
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
    room3d.js, portraits.js camera modes, CCTV views, UI anchors; portraits
  render/                   palette, card faces, title art, death cam
  room/                     table state: seating, dealer view (gestures),
                            table items (deal / flip / payout timings)
  players/playerManager.js  local profile + statistics (localStorage)
  dealer/dealerController   typewriter speech, voice blips, jaw movement
  audio/audio.js            fully synthesized Web Audio: music, rain,
                            room tone, SFX, dealer voice
  net/network.js            picks a transport: Arka, WsTransport (server),
                            LocalTransport (offline); same protocol
  net/arkaTransport.js      Arka kit transport, host-authoritative engine
  game/session.js           client-side mirror of the table you sit at
  ui/                       menu, panels, HUD, dialogue, portraits
  dev/                      world-test.html (the 3D room) / cards-test.html

server/                     zero-dependency Node HTTP + WebSocket server
tests/engine.test.mjs       engine tests on a virtual clock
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

- **A new game.** Add a module under `shared/games/` exposing the same shape
  as `highCard.js` (`anteFor`, `deal`, `resolve`, or whatever the game needs).
  Flip its status to `ready` in `registry.js`. Then call it from
  `TableEngine._runGame`. Dealer lines for it go in `dealerLines.js`.
- **New intents.** Add a case to `TableEngine.handle()`. Every transport
  forwards actions there unchanged, so a new intent works online, on Arka and
  offline at once.
- **New characters.** Add an entry with a `look` object to
  `shared/characters.js`. The models are sculpted from it in
  `world/anatomy.js`, so no image or model files are needed.
