# MASTER PROMPT — Stage: THE CHAMBER

> Build a new game mode for **The Last Bet**: **THE CHAMBER**, a revolver
> game in which **the trigger is auctioned**. It takes the slot already
> reserved in `shared/games/registry.js` (`id: 'chamber'`, "Six chambers. One
> truth.") and becomes the fourth playable game, with its own lobbies like
> Hold'em, Baccarat and Blackjack.
>
> Quality over speed. Treat every line of this document as a checklist item.
> Nothing here is optional, and no animation may be cheap, placeholder or
> skipped.

---

## 1. Identity and originality

- The tension of the genre (a loaded gun, known odds, unknown order), but the
  mechanics are our own: **sealed-bid auctions for the trigger**, a
  **turntable** in the middle of the felt, **brass cups** for the sealed bids,
  **odds-scaled payouts** for shooting yourself, and **bribes** paid to the
  dealer.
- No shotgun, no items or pickups copied from any existing game, no borrowed
  dealer design, names, art or sounds. The weapon is the same revolver the
  game already uses.
- THE HOUSE is the existing dealer. **He is not a player**: he never bids,
  never shoots, never wins the pot. He loads, supervises, enforces, takes
  bribes and talks.

## 2. Players and the night

- 2 to 6 seated players. HOUSE players (the existing, clearly labelled bots)
  may fill chairs at private tables and offline, exactly as in the other
  games; they need their own decision-making (section 10).
- Everyone seated and ready starts the night. The dealer's directions play
  first and can be skipped by majority vote (existing system).
- Players who join mid-night watch from the rail and get a chair when the
  night ends (existing lobby behaviour).

## 3. Money: the allowance and your own money

- **Allowance: $2,000 per player per night**, lent by the house. It is enough
  to bid, bluff and buy a few bribes over a whole night without being a
  windfall.
- **Bring-in (optional):** before readying up, a player may add their own money
  on top, in $500 steps, **up to $25,000**, from what they carry (the vault is
  never touched). The default is $0.
- Spending draws on the **allowance first**, then on your own money.
- Anything you win from the pot is **your own money**.
- **When the night ends:** unspent allowance goes back to the house. You keep
  your own money: what is left of your bring-in, plus your winnings.
- **Only the bring-in is at risk.** What you carry and did not bring to the
  table (your *pocket*) is never touched, live or die.
- **Final death** (losing your third life): your own money on the table (what
  is left of your bring-in, and your winnings) is the **bounty**: it slides to
  whoever shot you (into the pot if you shot yourself or forfeited). You leave
  with your pocket, never less than $1,000. The vault is safe.
- **Cashing out at THE DOOR** (section 8): you take your own money off the
  table and leave alive with pocket + own money; the allowance goes back.
- A night that is called off (Arka host hand-over, as today) returns every
  bring-in in full; the allowance is simply withdrawn.

## 4. The loading

- Six chambers. Each loading, THE HOUSE chooses how many are live (2 to 4; 2-3
  in the first cylinder, 3-4 later, the last at least 2). The count is public.
- **A night is at most three cylinders** (two when only two players are in
  it). The last one is THE LAST BET (section 8).
- **Animation:** the dealer lays the six rounds upright on the felt in a row
  and counts them aloud ("Two live. Four empty.").
  - **Live rounds:** brass casing, dark lead tip.
  - **Empty rounds:** dull steel casing, crimped shut, no tip.
  - Shapes and colours must be distinct at the game's pixel resolution.

  He then opens the cylinder and loads them one by one with his own hands
  (skeletal fingers, a click per round), spins it (sound and blur), snaps it
  shut with a flick and sets the revolver on the **turntable** at the centre of
  the table.
- The order lives **only** on the authority (server, Arka host or offline
  engine) and is never in any snapshot.
- **Reload rule:** a fresh loading happens when the cylinder is empty **or**
  when no live round remains. The dealer then says so: "Nothing left in there
  worth fearing."
- Spent rounds are set down beside the turntable, so anyone can count what is
  left. The HUD also shows "LIVE x · EMPTY y left".

## 5. A pull of the trigger (the auction)

Each pull has three short phases. Everyone acts at the same time; nobody
waits through other players' turns.

### 5.1 Sealed bids (12 seconds)
- Every living player chooses a bid: $0 or more, in $50 steps, up to the chips
  they have. They may change it until the timer ends.
- **Animation:** each player's chips slide under an upturned **brass cup** in
  front of their seat. Other players see the cup, never the amount.
- Bribes from the "during the bidding" group (section 7) can be bought here.

### 5.2 The reveal
- All cups lift **at once**, with a single shared sound, and every bid shows.
- The **highest bidder wins the gun**.
  - A tie for highest: the dealer cuts a card from a deck between the tied
    players, and the highest card wins (shown on the felt).
- The **lowest bidder is exposed**, marked on the table chart and by a spotlight
  on their seat.
  - A tie for lowest: the dealer cuts a card again; the lowest card is exposed.
- **Every bid goes into the pot**, win or lose.

### 5.3 The aim (8 seconds) and the shot
- The turntable turns the revolver toward the winner.
- **Animation:** the winner's character reaches across, lifts the gun and aims.
  - **At another player:** a two-handed aim across the table, at the target's
    head. The target sees the barrel come round toward them.
  - **At themselves:** the barrel to the temple, or under the jaw, depending
    on the character. The hand trembles more when the odds are worse.
- If the winner does not choose in time, the gun swings to the **exposed
  lowest bidder** and fires.
- Bribes from the "before the shot" group (section 7) can be bought during the
  aim window.
- The hammer is cocked (sound and close-up), a short silence, then the trigger:
  - **Empty round:** a dry click. The target flinches and breathes out.
  - **Live round:** the target loses a life (section 6).
- **Shooting yourself on an empty round pays out of the pot** (section 8).
  Shooting someone else on an empty round pays nothing: you paid for a miss.

## 6. Lives, revivals and death

- **Three lives each.** Lives show as three marks on the table chart and on
  your own plate.
- **Losing a life (first and second time): shot, then revival.** Nothing here
  may be cheap; it is the centrepiece of the stage.
  - **Hit:** muzzle flash, recoil in the shooter's arms, the head snaps back,
    blood spray onto the felt (the existing blood system), the body slumps.
    Then the body starts to die in the chair (the same throes as a real
    death, below): a stiff, shaking second, clonic jerks that slow and stop,
    the heels drumming on the chair legs, agonal breaths dragging the jaw
    open, and fingers twitching on their own.
  - **Revival: the rig.** Something lets go in the dark overhead and a rig
    comes down out of the ceiling on a rod: an iron yoke wound with copper
    coils, a riveted copper helmet hanging under it, and an antenna hinged at
    each end of the yoke. The helmet is lowered onto the dead head and
    strapped on; the antennas swing down until their brass balls hang beside
    the electrodes at the temples. The coils hum and glow as they charge and
    the room's lamps brown out. Then three shocks, each stronger: arcs jump
    from the antennas into the electrodes, the body goes rigid against the
    chair, the back arched, the elbows driven out and the fists clenched up at
    the chest, the eyes rolled up white, the whole body shaking; between the
    shocks it twitches. The last overloads the rig in a shower of sparks. The
    helmet lets go, the antennas fold up, and the rig is winched back into
    the dark, smoking.
  - **After the rig:** the body jerks. The spine cracks upright in stages, the
    hands claw at the table edge, and the head rolls back into place. There is
    a wet, rasping breath, and the eyes open wrong.
  - **Brought back undead:** from the first shock on, the body is a corpse
    walking: the skin goes the grey-green of the dead (deeper after the second
    revival), the veins come up dark, the eyes sink into bruised pits, the
    lips go blue and the nails black, and each electrode leaves a charred
    burn at the temple. The bullet wound stays open: a black hole ringed raw
    and stippled with powder, a dried run of blood down from it.
  - **Damage stays for the rest of the night and gets worse:**
    - **Second life:** a torn cheek and a missing ear, with a blood streak.
    - **Last life:** a hanging jaw, an empty eye socket and a split scalp.

    Every character model needs these damage stages: sculpted geometry, not
    decals.
  - **Your own view when you are hit:**
    - Black screen, ringing in the ears, a heartbeat.
    - Then the view tears back in with a red, cracked, slower edge.
    - The marks on your plate drop by one.
- **The third life: death.** The existing execution gore plays: head
  deformation, blood spray, pooled stains. Then the death itself, over about
  seven seconds, with its sounds: the body locks rigid and shakes, the
  clonic jerks slow and stop, the heels drum on the chair legs, three agonal
  breaths drag the jaw open (each weaker), the fingers keep twitching on
  their own, and at last the breath goes out in a rattle and the body slides
  down into the chair, the head rolling over, the jaw hanging, the eyes left
  half open and not looking the same way. Then a permanent slump. The death camera
  takes the victim to the security feeds. The player is out of the night.
- At the next lobby, the dead get up and the damage is mopped away (existing
  reset), along with the new revival damage.

## 7. Bribes (paid to THE HOUSE)

Formerly called "favours". A bribe is paid to the dealer and leaves play: it
does **not** feed the pot. Each bribe's price **rises 50% every time anyone
buys it** during the night.

Nobody sees who bought a bribe until it takes effect. The dealer acknowledges
each one with a line and a gesture.

| Bribe | Starting price | Bought | Effect | Animation |
|---|---|---|---|---|
| **PEEK** | $300 | during the bidding | The dealer shows *you alone* the next chamber. | He tilts the cylinder toward your seat for a moment, behind his other hand. |
| **WHISPER** | $250 | during the bidding | See one chosen player's bid *as it stands*; they may still change it. | He leans toward your seat and murmurs. A small reveal appears only on your HUD. |
| **RESPIN** | $350 | before the shot | The cylinder is spun again; knowledge from a PEEK is gone. | He spins the cylinder on the turntable. |
| **POCKET** | $500 | before the shot | The dealer removes one round at random, unseen. Nobody learns what it was. The counts show "one unknown removed". | He palms a round into his vest pocket. |
| **VETO** | $600 | before the shot (not by the winner) | Cancels the winner's aim; the gun turns to the exposed lowest bidder. | His hand pushes the barrel aside, and the turntable swings. |
| **SECOND CHAMBER** | $700 | before the shot (winner only) | The shot fires twice at the same target. Each trigger pull is resolved on its own. | He thumbs the hammer back a second time and smiles. |

- **Order at the shot:** POCKET, then RESPIN, then VETO, then SECOND CHAMBER,
  then fire.
- If two players buy VETO, it is applied once, and both pay.

## 8. The pot and the odds

- `p` = live rounds left ÷ rounds left, **at the moment of the shot**.
- **Shooting yourself and surviving pays `floor(0.9 × p × pot)`**, rounded down
  to $10, taken from the pot:

  | Live chance (p) | Share of the pot |
  |---|---|
  | 1 in 6 | 15% |
  | 2 in 6 | 30% |
  | 3 in 6 | 45% |
  | 4 in 6 | 60% |
  | 5 in 6 | 75% |
  | 0 (known empty) | 0% |

  Worse odds pay more; safe odds pay little.
- With SECOND CHAMBER aimed at yourself, each survived trigger pays on its own
  at its own odds.
- **Before choosing a target**, the HUD shows the current odds and what
  shooting yourself would pay ("2 in 5 live · aim at yourself: 36% = $1,080").
- **What is not paid out stays in the pot** and builds from loading to loading.

### THE DOOR (before every reload)
- Before each reload after the first, the door opens for 10 seconds. Everyone
  still alive chooses at once, unseen: **STAY** or **CASH OUT**. Silence
  means stay. The table sees who has chosen, never what.
- Those who cash out take their own money (what is left of their bring-in plus
  winnings and bounties), sit back from the table alive, and are out of the
  night. The pot stays for those who stay.
- If one player is left after the door, they take the pot. If nobody stays,
  **the house keeps the pot**.

### THE LAST BET (the final)
- The last cylinder of the night: the third, or the second once only two
  players are left (a table that drops to two mid-cylinder unloads what is
  left, opens the door, and goes to THE LAST BET). The dealer stops everything:
  - **Lighting:** the room darkens and a single lamp lights the table.
  - **Sound:** the music drops to a low drone.
  - **The dealer:** a special line; the title "THE LAST BET" fades in.

  Then a fresh loading.
- The rules stay the same. When the last cylinder runs dry there is no reload:
  **everyone still in the chair splits the pot by lives left** (the odd $10s to
  the most lives); a lone survivor takes it all. Shown as a chip cascade sliding
  to each seat by share.

## 9. Disconnects and fairness

- A player who doesn't bid in time bids $0. A player who disconnects keeps
  their chair through the existing grace period, bidding $0. After the grace
  period they forfeit, and their death plays as a slump without an execution.
- Every intent is checked by the authority:
  - bids must be whole $50 steps, within your chips, during the bid window;
  - only the winner may aim;
  - bribes must be affordable and bought in their window;
  - forged, repeated or late messages are refused.
- Private information (the cylinder order, PEEK results, WHISPER results) goes
  only to its owner, through the existing private channel. The public snapshot
  never contains it.
- An Arka host hand-over calls the night off and returns bring-ins (section 3).

## 10. HOUSE players (bots)

- They bid according to their chips, the odds and how threatening each player
  is. They sometimes bluff high and sometimes stay low.
- They aim at the biggest threat, or at themselves when the payout is worth the
  odds.
- They buy bribes occasionally and sensibly.
- They are always labelled HOUSE (existing labelling).

## 11. The dealer's voice

New lines in `shared/dealerLines.js` (every one in his existing voice), for:
- the directions (rules of THE CHAMBER) and the program
- loading and counting
- bids revealed, and ties cut
- the winner taking the gun; aiming at someone else; aiming at yourself
- empty clicks; a hit; a revival; a death
- each bribe being taken
- the reload ("nothing left worth fearing")
- THE LAST BET
- the survivor paid, the pot split, the house keeping it
- THE DOOR opening and shutting, a cash-out, a bounty

Several variants per moment, chosen as the other games do. He never refers to
any other game's mechanics.

## 12. HUD

- **Phase banner and timers:** BIDS 12 → REVEAL → AIM 8 → SHOT.
- **Bid control:** −/+ $50, +$100 / +$500 / +$1K, ALL, CLEAR; your chips and
  how much of them is allowance.
- **Bribe row:**
  - each bribe with its current price;
  - greyed out when you can't afford it or it is the wrong window;
  - a WHISPER target chosen by clicking a name.
- **While you are the winner:**
  - target buttons: a name for each living player, and YOURSELF;
  - odds and payout shown;
  - the camera follows your aim.
- **Table chart (existing):**
  - lives as three marks;
  - bids after the reveal;
  - the gun icon on the current holder;
  - EXPOSED on the lowest bidder;
  - the flashing turn box on the winner while they aim.
- **Pot display:** with "LIVE x · EMPTY y left".
- **Lobby screens:** the PLAY card and the LOBBIES group for THE CHAMBER, like
  the other games, show the allowance.
- **Before readying:** the bring-in control.

## 13. Animation and art checklist

Every item gets real geometry, rigging and timing, checked with screenshots and
frame captures. **Nothing clips**: not the gun through hands, faces, the table
or the turntable; not chips through cups; not cups through the felt.

1. The turntable (wood and brass) at the table's centre, turning smoothly to
   any seat.
2. Brass bid cups: chips slide under them, and all lift together on the reveal.
3. Six rounds, live and empty easy to tell apart. They are laid out, counted,
   loaded one by one, and set down when spent.
4. The dealer:
   - loading
   - spinning
   - snapping the cylinder shut
   - PEEK tilt
   - WHISPER lean
   - POCKET palm
   - VETO push
   - SECOND CHAMBER hammer
   - cutting cards for ties
5. Player arm rigs: lifting the gun from the turntable, a two-handed aim at any
   seat (with inverse kinematics, so the hands meet the grip and the barrel
   points at the target's head), self-aim at the temple or under the jaw,
   trembling scaled by the odds, cocking, recoil, setting the gun back down.
6. First-person versions for your own seat: your hands lift the gun; aiming at
   yourself, the barrel comes into view from the side.
7. Hit, slump and the staged grotesque **revival**, plus persistent damage
   stages for every character.
8. Final death: the existing execution gore, triggered by a player's shot
   rather than the dealer's.
9. THE LAST BET: the lighting change, the title, the drone.
10. The pot paid out: a chip cascade to each survivor by share (or back to the house); a cash-out sends the walker's chips home; a bounty slides to the shooter.
11. Sound for all of it: cup lift, cylinder clicks and spin, hammer, dry click,
    shot, revival breaths and cracks, heartbeat and ringing.

## 14. Engineering

- **The night:** `shared/games/chamberTable.js` holds a `ChamberNight` class
  run by `TableEngine`, like Baccarat and Blackjack. It provides:
  - `snapshot(viewer)`
  - `privateFor(id)`
  - `onRemove` / `onDisconnect` / `onReconnect`

  Pure rules (the auction, odds, payouts, bribe order, money) go in
  `shared/games/chamber.js` with no I/O.
- **Registry:** `chamber` becomes `ready`, with `minSeats: 2`.
  `shared/lobbies.js` gains it in `LOBBY_GAMES`. It gets a game card in PLAY,
  its own group in LOBBIES, and a picker entry for private tables.
- **Client:**
  - `client/world/chamber3d.js` holds the turntable, cups, rounds, gun and the
    dealer's actions.
  - Player and first-person aim rigs, damage stages and revival go alongside
    the existing seating and execution code.
  - `client/ui/chamberHud.js` holds the HUD.
- Works on every transport: the Node server, Arka (host-authoritative, private
  messages per player) and offline with HOUSE players.

## 15. Tests (all must pass before shipping)

- **Unit tests:**
  - the payout table and rounding
  - the reload rule
  - bid validation, windows and ties
  - lowest-bidder exposure and timeouts
  - each bribe, their order, rising prices and affordability
  - allowance-first spending and the money at night's end (survivor, dead,
    called off)
  - lives, revival and death
  - the final with two players
  - disconnects and forfeits
  - forged and late intents
  - private information never in a public snapshot
- **Multi-tab e2e (Arka test mode):**
  - three players play a full night: bids, the reveal, aiming, an empty round,
    a hit and revival, a bribe of each kind, a death, THE LAST BET and the
    payout;
  - every tab agrees at each step;
  - someone joins mid-night to watch;
  - someone leaves mid-night;
  - no page errors.
- **Visual review:** screenshots and frame sequences of every animation in
  section 13, from a seated player, the shooter, the target and a watcher.
  Check for clipping and readability.
- Existing suites stay green.

## 16. Done means

Built, every checklist item above verified, all tests passing, the single HTML
file built and checked from `file://`, committed and pushed, the artifact
republished, and the HTML sent, with a checklist report against this
document.
