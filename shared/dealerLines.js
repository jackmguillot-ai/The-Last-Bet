// The Dealer's voice. Short. Deliberate. Every line is chosen by the
// authoritative table engine so all players hear the same words.
// Each entry: { text, gesture } where gesture drives the dealer's animation.
// {name} {amount} {round} {seat} {count} {winner} are template fields.

export const DEALER_NAME = 'THE HOUSE';

export const LINES = {
  arrival: [
    { text: 'Sit.', gesture: 'point' },
    { text: 'Another chair... warm again.', gesture: 'tilt' },
    { text: '{name}. We were expecting you.', gesture: 'point' },
    { text: 'Welcome, {name}. Mind the stains.', gesture: 'point' },
    { text: '{name} takes a seat. Good.', gesture: 'tilt' },
  ],
  departure: [
    { text: '{name} has left the table.', gesture: 'idle' },
    { text: 'The chair is cold already.', gesture: 'tilt' },
  ],
  seated: [
    { text: '{name} takes a chair.', gesture: 'point' },
    { text: 'Sit, {name}. Get comfortable. It will not last.', gesture: 'point' },
    { text: 'That chair has had worse company, {name}.', gesture: 'tilt' },
  ],
  stood: [
    { text: '{name} stands. Second thoughts?', gesture: 'tilt' },
    { text: 'Standing, {name}? The floor does not pay.', gesture: 'idle' },
  ],
  unseated: [
    { text: '{name} has been asked to stand.', gesture: 'point' },
  ],
  dropped: [
    { text: '{name} has gone quiet. The chair will wait. Briefly.', gesture: 'tilt' },
    { text: 'We lost {name} to the dark. For now.', gesture: 'idle' },
  ],
  returned: [
    { text: '{name} returns. The chair kept warm.', gesture: 'point' },
    { text: 'Back so soon, {name}? Good.', gesture: 'tilt' },
  ],
  ledger: [
    { text: 'The lights failed. The night starts over.', gesture: 'present' },
  ],
  forfeit: [
    { text: '{name} tried to leave. No one leaves the table.', gesture: 'lean' },
    { text: '{name} walked away. The debt walks with them.', gesture: 'lean' },
  ],
  waiting: [
    { text: 'We wait.', gesture: 'idle' },
    { text: 'The table is patient. The clock is not.', gesture: 'tilt' },
    { text: 'Rain again.', gesture: 'idle' },
    { text: 'Don\'t mind the cameras.', gesture: 'tilt' },
    { text: 'Tick... tock.', gesture: 'tap' },
  ],
  countdown: [
    { text: 'Everyone is ready. How brave.', gesture: 'present' },
  ],
  intro: [
    { text: 'Welcome... to The Last Bet.', gesture: 'present' },
    { text: 'Every chip on this table is borrowed. Every breath, too.', gesture: 'lean' },
    { text: 'You begin with {amount}. Lose it all, and you are... settled.', gesture: 'tap' },
    { text: 'The last one breathing walks out that door.', gesture: 'door' },
  ],
  skipped: [
    { text: 'Impatient. Very well... we begin.', gesture: 'tap' },
    { text: 'You know the rules already? We shall see.', gesture: 'lean' },
    { text: 'Enough talk, then. Sit still.', gesture: 'present' },
  ],
  program: [
    { text: 'The cards. The wheel. The chamber. All in time.', gesture: 'reach' },
  ],
  programRitual: [
    { text: 'Tonight, we begin with an old ritual. High card.', gesture: 'present' },
  ],
  programHoldem: [
    { text: 'Tonight, the house deals Texas Hold\'em.', gesture: 'present' },
  ],
  rulesHoldem: [
    { text: 'Two cards each. Five on the felt. The best five cards take the pot.', gesture: 'tap' },
    { text: 'The blinds climb. Lose your last chip... and you are settled.', gesture: 'lean' },
  ],
  handStart: [
    { text: 'Hand {hand}. Blinds {sb} and {bb}.', gesture: 'tap' },
    { text: 'Hand {hand}. {sb}, {bb}. Pay to breathe.', gesture: 'tap' },
    { text: 'Hand {hand}. The button moves.', gesture: 'point' },
  ],
  blindsUp: [
    { text: 'The blinds rise. {sb} and {bb}.', gesture: 'lean' },
    { text: 'It gets more expensive to sit here. {sb}, {bb}.', gesture: 'tilt' },
  ],
  dealHoldem: [
    { text: 'Two each.', gesture: 'present' },
    { text: 'Cards.', gesture: 'present' },
    { text: 'Look at them. Don\'t let them look back.', gesture: 'tilt' },
  ],
  action: [
    { text: 'Bets. {name}, it\'s on you.', gesture: 'point' },
    { text: '{name}. Your action.', gesture: 'point' },
    { text: 'Betting is open. {name}.', gesture: 'point' },
  ],
  flop: [
    { text: 'The flop.', gesture: 'reach' },
    { text: 'Three on the felt.', gesture: 'reach' },
  ],
  turn: [
    { text: 'The turn.', gesture: 'reach' },
    { text: 'Fourth card.', gesture: 'reach' },
  ],
  river: [
    { text: 'The river.', gesture: 'lean' },
    { text: 'The last card. Pray.', gesture: 'lean' },
  ],
  pushAllIn: [
    { text: '{name} is all in.', gesture: 'lean' },
    { text: 'Everything. {name} pushes it all in.', gesture: 'lean' },
  ],
  runOut: [
    { text: 'No more bets. Turn them over.', gesture: 'reach' },
  ],
  showdown: [
    { text: 'Show them.', gesture: 'lean' },
    { text: 'Cards up.', gesture: 'reach' },
  ],
  winHand: [
    { text: '{name} takes {amount}. {hand}.', gesture: 'point' },
    { text: '{hand}. {amount} to {name}.', gesture: 'point' },
  ],
  sidePot: [
    { text: 'The side pot. {amount} to {name}.', gesture: 'point' },
  ],
  split: [
    { text: 'A split. {amount} each. {hand}.', gesture: 'present' },
  ],
  uncontested: [
    { text: '{name} takes it. {amount}. Nobody wanted to see.', gesture: 'point' },
    { text: 'Folded to {name}. {amount}.', gesture: 'point' },
  ],
  timeoutAct: [
    { text: 'Time, {name}.', gesture: 'tap' },
  ],
  nextHand: [
    { text: 'Again.', gesture: 'tap' },
    { text: 'Another hand.', gesture: 'present' },
  ],
  rules: [
    { text: 'Each round, all of you ante. One card each.', gesture: 'tap' },
    { text: 'Highest card takes the pot. Equal rank... the suit decides.', gesture: 'reach' },
  ],
  round: [
    { text: 'Round {round}. The ante is {amount}.', gesture: 'tap' },
    { text: 'Round {round}. {amount} to stay alive.', gesture: 'lean' },
    { text: 'Round {round}. Pay {amount}. Pay it all if you must.', gesture: 'tap' },
  ],
  deal: [
    { text: 'Cards.', gesture: 'present' },
    { text: 'Look at them. Don\'t let them look back.', gesture: 'tilt' },
    { text: 'One each. No more. No less.', gesture: 'present' },
  ],
  reveal: [
    { text: 'Turn them over.', gesture: 'reach' },
    { text: 'Show me.', gesture: 'lean' },
  ],
  outcome: [
    { text: '{name} takes {amount}.', gesture: 'point' },
    { text: 'The pot goes to {name}. {amount}.', gesture: 'point' },
    { text: '{name}. Lucky. For now.', gesture: 'point' },
  ],
  allIn: [
    { text: '{name} cannot cover the ante. Everything goes in.', gesture: 'lean' },
  ],
  elimination: [
    { text: '{name} has nothing left.', gesture: 'lean' },
    { text: '{name} is settled.', gesture: 'tilt' },
    { text: 'Pull a sheet over {name}.', gesture: 'present' },
    { text: 'The chair goes cold. Goodbye, {name}.', gesture: 'lean' },
  ],
  survivors: [
    { text: '{count} remain.', gesture: 'tap' },
    { text: '{count} still breathing.', gesture: 'tilt' },
  ],
  winner: [
    { text: '{name}. The last bet is yours.', gesture: 'present' },
  ],
  winnerTail: [
    { text: 'The door is open... for now.', gesture: 'door' },
  ],
  rematch: [
    { text: 'Another night? The house always has another night.', gesture: 'laugh' },
  ],
  timeout: [
    { text: 'Too slow. I\'ll turn it for you.', gesture: 'reach' },
  ],

  // ---- the house games: baccarat and blackjack
  programBaccarat: [
    { text: 'Tonight, the house deals baccarat. You do not play each other. You play me.', gesture: 'present' },
  ],
  rulesBaccarat: [
    { text: 'Player. Banker. Tie. Put your money where you think fate is.', gesture: 'tap' },
    { text: 'Closest to nine wins. Banker pays ninety-five cents on the dollar. A tie pays eight to one.', gesture: 'point' },
    { text: 'Ten hands. The minimum climbs. Run dry... and you are settled.', gesture: 'lean' },
  ],
  programBlackjack: [
    { text: 'Tonight, the house deals blackjack. Each of you against me. Alone.', gesture: 'present' },
  ],
  rulesBlackjack: [
    { text: 'Twenty-one. Get closer than I do, without going over.', gesture: 'tap' },
    { text: 'Blackjack pays three to two. I hit sixteen. I stand on seventeen. Always.', gesture: 'point' },
    { text: 'Ten hands. The minimum climbs. Run dry... and you are settled.', gesture: 'lean' },
  ],
  houseForced: [
    { text: '{name} hesitated. The house bets {amount} for you.', gesture: 'reach' },
    { text: 'Nobody sits a hand out. {amount} for {name}.', gesture: 'tap' },
  ],
  houseLastHand: [
    { text: 'The last hand. Minimum {amount}. Make it count.', gesture: 'lean' },
    { text: 'Hand {hand}. The last one. {amount} to play.', gesture: 'tilt' },
  ],
  houseBigWin: [
    { text: '{name} takes {amount} from the house. Enjoy it.', gesture: 'point' },
    { text: '{amount} to {name}. The house remembers.', gesture: 'tilt' },
  ],
  houseSurvivors: [
    { text: 'The tenth hand is paid. Whoever still breathes... walks out.', gesture: 'door' },
  ],
  houseSurvivor: [
    { text: '{name} walks out with {amount}.', gesture: 'present' },
  ],
  houseNobody: [
    { text: 'Nobody walks out tonight.', gesture: 'lean' },
  ],
  bacHand: [
    { text: 'Hand {hand}. Minimum {amount}. Place your bets.', gesture: 'tap' },
    { text: 'Hand {hand}. {amount} to play. Player, Banker... or Tie.', gesture: 'present' },
    { text: 'Hand {hand}. Bets, please. {amount} at least.', gesture: 'reach' },
  ],
  bacShoe: [
    { text: 'A fresh shoe. Six decks. Fresh luck... or so you think.', gesture: 'reach' },
  ],
  bacDeal: [
    { text: 'No more bets.', gesture: 'reach' },
    { text: 'Bets are closed. The cards.', gesture: 'reach' },
  ],
  bacShows: [
    { text: '{side}... {total}.', gesture: 'tap' },
    { text: '{side} shows {total}.', gesture: 'point' },
  ],
  bacNatural: [
    { text: 'A natural. {total}. Nobody draws.', gesture: 'present' },
  ],
  bacPlayerDraws: [
    { text: 'Player has {total}. Player draws.', gesture: 'reach' },
  ],
  bacBankerDraws: [
    { text: 'Banker has {total}. Banker draws.', gesture: 'reach' },
  ],
  bacPlayerWins: [
    { text: 'Player wins. {total} over {other}.', gesture: 'point' },
    { text: 'Player. {total} to {other}.', gesture: 'tap' },
  ],
  bacBankerWins: [
    { text: 'Banker wins. {total} over {other}.', gesture: 'point' },
    { text: 'The bank takes it. {total} to {other}.', gesture: 'laugh' },
  ],
  bacTie: [
    { text: 'A tie. {total} each. How rare.', gesture: 'tilt' },
  ],
  bjHand: [
    { text: 'Hand {hand}. Minimum {amount}. Bets.', gesture: 'tap' },
    { text: 'Hand {hand}. {amount} to sit with me.', gesture: 'present' },
    { text: 'Hand {hand}. Put {amount} down. Or more.', gesture: 'reach' },
  ],
  bjShuffle: [
    { text: 'A fresh deck. The old one knew too much.', gesture: 'reach' },
  ],
  bjDeal: [
    { text: 'No more bets.', gesture: 'reach' },
    { text: 'Cards.', gesture: 'reach' },
  ],
  bjBlackjack: [
    { text: 'Blackjack, {name}. Three to two.', gesture: 'point' },
    { text: '{name}. Twenty-one. Clean.', gesture: 'tilt' },
  ],
  bjInsurance: [
    { text: 'An ace. Insurance? Half your bet says I have it.', gesture: 'tap' },
  ],
  bjDealerBlackjack: [
    { text: 'Blackjack. The house.', gesture: 'laugh' },
    { text: 'I have twenty-one. I am sorry. I am not.', gesture: 'laugh' },
  ],
  bjNoBlackjack: [
    { text: 'Nothing underneath. Play on.', gesture: 'tap' },
  ],
  bjPlay: [
    { text: 'Your hands. Take your time. Not too much.', gesture: 'present' },
    { text: 'Hit. Stand. Choose.', gesture: 'tap' },
  ],
  bjTimeout: [
    { text: '{name} stands. I decided for you.', gesture: 'point' },
  ],
  bjDealerBust: [
    { text: '{total}. The house breaks.', gesture: 'tilt' },
    { text: '{total}. Too many. Even I go over sometimes.', gesture: 'laugh' },
  ],
  bjDealerStands: [
    { text: 'The house stands on {total}.', gesture: 'tap' },
    { text: '{total}.', gesture: 'lean' },
  ],
};

export function fillTemplate(text, params = {}) {
  return text.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? String(params[k]) : ''));
}

// How long (ms) a line should hold before the engine proceeds.
export function lineDuration(text) {
  return Math.min(5200, 1300 + text.length * 48);
}
