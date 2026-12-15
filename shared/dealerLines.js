// The Dealer's voice. Short. Deliberate. Every line is chosen by the
// authoritative table engine so all players hear the same words.
// Each entry: { text, gesture } where gesture drives the dealer's animation.
// {name} {amount} {round} {seat} {count} {winner} are template fields.

import { MORE } from './dealerLinesMore.js';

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
  // ---- THE CHAMBER
  introChamber: [
    { text: 'Welcome... to The Last Bet.', gesture: 'present' },
    { text: 'Tonight the house lends each of you two thousand. Spend it. It was never yours.', gesture: 'tap' },
    { text: 'Whatever you brought of your own is on the table too. Die, and it belongs to whoever killed you.', gesture: 'lean' },
    { text: 'What you kept in your pocket is yours. Whatever happens to the rest of you.', gesture: 'tilt' },
  ],
  programChamber: [
    { text: 'Tonight... The Chamber. Six chambers. One truth. I do not play. I load, and I watch.', gesture: 'present' },
  ],
  rulesChamber: [
    { text: 'Every pull of the trigger is sold. You bid under the cup. Nobody sees. Not even me.', gesture: 'tap' },
    { text: 'The highest bid takes the gun. The lowest is exposed. Every bid feeds the pot.', gesture: 'point' },
    { text: 'Aim it at anyone. Aim it at yourself, and live, and the pot pays you. The worse the odds, the more.', gesture: 'lean' },
    { text: 'Three lives each. The first two... I give back. Not as they were.', gesture: 'tilt' },
    { text: 'My services are for sale as well. Bribes. They are paid to me, and they are not cheap.', gesture: 'reach' },
    { text: 'Finish someone, and what they had on the table is yours.', gesture: 'point' },
    { text: 'Before every reload I open the door. Take your money and go. Or stay for the pot.', gesture: 'door' },
    { text: 'Three cylinders a night. The third is the last bet. Whoever still breathes when it is spent shares the pot. One life, one share.', gesture: 'steeple' },
  ],
  chCount: [
    { text: '{live} live. {empty} empty.', gesture: 'tap' },
    { text: '{live} live. {empty} empty. Count them yourselves.', gesture: 'present' },
    { text: '{live} that bite. {empty} that do not.', gesture: 'tap' },
  ],
  chReload: [
    { text: 'Nothing left in there worth fearing.', gesture: 'reach' },
    { text: 'Nothing left in there worth fearing. Again, then.', gesture: 'tilt' },
  ],
  chReloadEmpty: [
    { text: 'Six chambers. All spent. Again.', gesture: 'reach' },
    { text: 'Empty. I will fix that.', gesture: 'tilt' },
  ],
  chFirstBids: [
    { text: 'The first pull is for sale. Bids under the cups.', gesture: 'present' },
    { text: 'Who wants the gun? Bid.', gesture: 'tap' },
  ],
  chBids: [
    { text: 'Bids.', gesture: 'tap' },
    { text: 'The next pull. Under the cups.', gesture: 'present' },
    { text: 'Bid. Or be the one it points at.', gesture: 'lean' },
    { text: 'Again. What is it worth to you?', gesture: 'tilt' },
  ],
  chHolder: [
    { text: '{name} pays {amount} for the gun.', gesture: 'point' },
    { text: 'The gun is {name}\'s. {amount}. Cheap, for a life.', gesture: 'point' },
    { text: '{name}. {amount}. Take it.', gesture: 'present' },
  ],
  chHolderFree: [
    { text: 'Nobody paid. The cards gave it to {name}.', gesture: 'point' },
    { text: 'Not one dollar between you. {name} takes it anyway.', gesture: 'tilt' },
  ],
  chTieHigh: [
    { text: '{amount}, and {amount}. The cards will settle it. Highest takes the gun.', gesture: 'reach' },
    { text: 'A tie at the top. Cut.', gesture: 'reach' },
  ],
  chTieLow: [
    { text: 'And at the bottom, a tie. Lowest card stands in the light.', gesture: 'reach' },
    { text: 'Two cheap ones. Cut. The low card is exposed.', gesture: 'reach' },
  ],
  chExposed: [
    { text: '{name} bid the least. Stand in the light, {name}.', gesture: 'point' },
    { text: '{name} is exposed. If the gun hesitates, it finds you.', gesture: 'point' },
    { text: 'The cheapest life at the table: {name}.', gesture: 'lean' },
  ],
  chAim: [
    { text: 'Eight seconds, {name}. Choose.', gesture: 'tap' },
    { text: 'Aim it, {name}.', gesture: 'present' },
  ],
  chAimOther: [
    { text: '{name} looks at {target}.', gesture: 'tilt' },
    { text: 'At {target}. Of course.', gesture: 'tilt' },
    { text: '{target}. Look down the barrel.', gesture: 'point' },
  ],
  chAimSelf: [
    { text: '{name} turns it around. Brave. Or greedy.', gesture: 'lean' },
    { text: 'At yourself, {name}? The pot is listening.', gesture: 'tilt' },
    { text: 'The temple. Good. Hold still.', gesture: 'lean' },
  ],
  chAimTimeout: [
    { text: 'Too slow, {name}. The gun finds {target}.', gesture: 'point' },
    { text: 'You hesitated. It goes to the exposed. {target}.', gesture: 'reach' },
  ],
  chClick: [
    { text: 'Click. Breathe, {name}.', gesture: 'tilt' },
    { text: 'Empty. {shooter} paid for air.', gesture: 'laugh' },
    { text: 'Nothing. {name} lives. For now.', gesture: 'tap' },
  ],
  chClickSelf: [
    { text: 'Click. {name} takes {amount} from the pot.', gesture: 'present' },
    { text: 'Empty. The pot pays {name} {amount}.', gesture: 'present' },
    { text: 'You lived, {name}. {amount}. You earned it.', gesture: 'point' },
  ],
  chClickSelfNothing: [
    { text: 'Click. Safe odds pay nothing, {name}.', gesture: 'tilt' },
  ],
  chHit: [
    { text: '{name}.', gesture: 'lean' },
    { text: 'There it is.', gesture: 'tilt' },
    { text: 'Down goes {name}.', gesture: 'lean' },
  ],
  chRevive: [
    { text: 'Get up, {name}. You owe me another.', gesture: 'reach' },
    { text: 'Not yet, {name}. Sit up.', gesture: 'point' },
    { text: 'Back you come. Less of you, this time.', gesture: 'tilt' },
  ],
  chReviveLast: [
    { text: 'Up, {name}. That was the last one I give back.', gesture: 'lean' },
    { text: 'One left, {name}. Look at you.', gesture: 'tilt' },
  ],
  chDeath: [
    { text: '{name} is finished. {shooter} saw to it.', gesture: 'lean' },
    { text: 'The third one. Goodbye, {name}.', gesture: 'tilt' },
    { text: 'Pull a sheet over {name}. What was in their pocket, they keep. What was on the table, they do not.', gesture: 'present' },
  ],
  chDeathSelf: [
    { text: '{name} bet on themselves. And lost.', gesture: 'lean' },
    { text: 'By their own hand. Goodbye, {name}.', gesture: 'tilt' },
  ],
  chVoid: [
    { text: 'Nobody holds it. It goes back on the wheel.', gesture: 'reach' },
  ],
  chPeek: [
    { text: 'A look, {name}? Just one. Lean in.', gesture: 'lean' },
    { text: 'For you, {name}. Only you.', gesture: 'lean' },
  ],
  chWhisper: [
    { text: 'Come closer, {name}...', gesture: 'lean' },
    { text: 'A word in your ear, {name}.', gesture: 'lean' },
  ],
  chBribeTaken: [
    { text: 'Noted.', gesture: 'tap' },
    { text: 'The house accepts.', gesture: 'tilt' },
    { text: 'Thank you. You will see.', gesture: 'tap' },
  ],
  chPocket: [
    { text: 'One round... gone. Do not ask which. {name} paid me not to tell.', gesture: 'reach' },
    { text: '{name} wanted one less. It is in my pocket now.', gesture: 'reach' },
  ],
  chRespin: [
    { text: 'Spin it again, {name} says. Whatever you saw is gone.', gesture: 'reach' },
    { text: 'Again it spins. Thank {name}.', gesture: 'reach' },
  ],
  chVeto: [
    { text: 'Not that way. {name} paid. It looks at {target} now.', gesture: 'reach' },
    { text: 'Vetoed, by {name}. {target}, it is yours.', gesture: 'point' },
  ],
  chSecond: [
    { text: '{name} paid for a second chamber. Twice, then.', gesture: 'laugh' },
    { text: 'Once more after this one. {name} insisted.', gesture: 'laugh' },
  ],
  chLastBet: [
    { text: 'Two of you. Only two. This... is the last bet.', gesture: 'present' },
    { text: '{name}. {other}. Everything in the pot goes to whoever is still breathing when it is spent. The last bet.', gesture: 'present' },
  ],
  chLastCylinder: [
    { text: 'The third cylinder. The last of the night. {n} of you still breathing. This... is the last bet.', gesture: 'present' },
    { text: 'One cylinder left. When it is empty, whoever is left shares the pot. The last bet.', gesture: 'steeple' },
    { text: '{n} chairs still warm, and one cylinder to go. The last bet.', gesture: 'stare' },
  ],
  chDoor: [
    { text: 'The door is open. Take what is yours and go. Or stay. The pot is {pot}.', gesture: 'door' },
    { text: 'Before I reload... anyone leaving? Your money goes with you. The pot stays.', gesture: 'door' },
    { text: 'The door. Ten seconds. Cowards keep their money. The brave keep the pot.', gesture: 'beckon' },
    { text: 'Out, or in. {pot} on the table for whoever stays.', gesture: 'present' },
  ],
  chDoorLast: [
    { text: 'Last chance to leave. After this, the last bet. {pot} in the pot.', gesture: 'door' },
    { text: 'The door, one last time. Walk out with what you have, or stay for {pot}.', gesture: 'beckon' },
    { text: 'The last bet is next. Anyone who wants to live to spend their money... the door.', gesture: 'door' },
  ],
  chDoorShut: [
    { text: 'Nobody? Good. I hate goodbyes.', gesture: 'chuckle' },
    { text: 'All of you stay. Greedy. I like that.', gesture: 'rub' },
    { text: 'The door shuts. Nobody walked.', gesture: 'tap' },
  ],
  chCashOut: [
    { text: '{name} takes {amount} and sits back. Watch, then, {name}.', gesture: 'door' },
    { text: '{name} walks with {amount}. Clever. Dull, but clever.', gesture: 'tilt' },
    { text: '{amount}, and out. Goodnight, {name}. For now.', gesture: 'point' },
    { text: '{name} has had enough. {amount}. The rest of you: that is what you could have had.', gesture: 'present' },
  ],
  chCashOutPoor: [
    { text: '{name} leaves with {amount}. Less than they came with. But breathing.', gesture: 'tilt' },
    { text: 'Out, {name}? With {amount}? Fear is expensive.', gesture: 'chuckle' },
    { text: '{name} crawls out with {amount}. Alive counts for something.', gesture: 'lean' },
  ],
  chBounty: [
    { text: '{dead}\'s money is {name}\'s now. {amount}.', gesture: 'point' },
    { text: '{amount}, from the corpse to {name}. The bounty.', gesture: 'present' },
    { text: '{name} collects. {amount}. {dead} will not miss it.', gesture: 'savor' },
    { text: 'To the shooter, the spoils. {amount}, {name}.', gesture: 'rub' },
  ],
  chSplit: [
    { text: '{n} of you still breathing. {amount} in the pot. A share for every life you kept.', gesture: 'present' },
    { text: 'The last bet is spent. {amount}, split by lives. Count yours.', gesture: 'steeple' },
    { text: 'Nobody won everything. Nobody lost everything. {amount}, shared out. How disappointing.', gesture: 'tilt' },
  ],
  chHouseKeeps: [
    { text: 'Everyone left. Then the pot is mine. {amount}. Thank you.', gesture: 'savor' },
    { text: '{amount}, and nobody stayed for it. The house keeps it.', gesture: 'rub' },
  ],
  chPaid: [
    { text: 'The pot. All of it. {amount} to {name}.', gesture: 'present' },
    { text: '{name} walks out with {amount} of other people\'s courage.', gesture: 'point' },
  ],

  // ---- THE SHELLS: three cups, a glass eye, his hands
  programShells: [
    { text: 'Tonight, the shells. Three cups. One eye. And my hands.', gesture: 'present' },
    { text: 'Tonight we play an old game. Older than cards. Three cups and something that looks back.', gesture: 'steeple' },
  ],
  rulesShells: [
    { text: 'I put the eye under a cup. I move the cups. You follow it, if you can.', gesture: 'tap' },
    { text: 'Put your money in front of the cup that hides it. Find the eye and I pay two to one.', gesture: 'point' },
    { text: 'Watch my hands. Not my face. My hands are quicker than your eyes... and sometimes quicker than honesty.', gesture: 'hush' },
    { text: 'Ten hands. Faster every time. Hesitate and I bet for you. Run dry... and you are settled.', gesture: 'lean' },
  ],
  shHand: [
    { text: 'Hand {hand}. Minimum {amount}. Watch closely.', gesture: 'tap' },
    { text: 'Hand {hand}. {amount} to play. Eyes on the cups.', gesture: 'present' },
    { text: 'Hand {hand}. The minimum is {amount}. Do not blink.', gesture: 'stare' },
    { text: 'Hand {hand}. {amount}. It is watching you too.', gesture: 'peer' },
    { text: 'Hand {hand}. {amount} at least. Follow it if you can.', gesture: 'squint' },
    { text: 'Hand {hand}. {amount}. My hands are warm now.', gesture: 'rub' },
    { text: 'Hand {hand}. {amount} to play. Look. Look closely.', gesture: 'peer' },
    { text: 'Hand {hand}. {amount}. I will go slowly. I lie.', gesture: 'chuckle' },
  ],
  shShow: [
    { text: 'The eye. Look at it. It is looking at you.', gesture: 'stare' },
    { text: 'Here it is. Under cup {cup}. Remember that.', gesture: 'peer' },
    { text: 'An eye. It belonged to someone who blinked.', gesture: 'savor' },
    { text: 'See it? Good. It sees you. Cup {cup}.', gesture: 'peer' },
    { text: 'It goes under {cup}. For now.', gesture: 'squint' },
    { text: 'The eye. Say goodbye to it.', gesture: 'chuckle' },
    { text: 'Cup {cup}. Hold on to that. Hold on hard.', gesture: 'squint' },
    { text: 'There. Under {cup}. Every one of you saw it.', gesture: 'stare' },
  ],
  shShuffle: [
    { text: 'Now... watch.', gesture: 'stare' },
    { text: 'Round and round.', gesture: 'savor' },
    { text: 'Follow the cup. Not my face.', gesture: 'squint' },
    { text: 'Here we go.', gesture: 'squint' },
    { text: 'Do not blink.', gesture: 'stare' },
    { text: 'Keep up.', gesture: 'chuckle' },
    { text: 'Where is it now? Where now?', gesture: 'peer' },
    { text: 'Faster than last time.', gesture: 'savor' },
  ],
  shClosed: [
    { text: 'No more bets. Let us look.', gesture: 'steeple' },
    { text: 'Hands off the felt. We lift them.', gesture: 'reach' },
    { text: 'Done. Now we find out what you saw.', gesture: 'peer' },
    { text: 'Your money is down. So is the eye.', gesture: 'tap' },
    { text: 'Bets are closed. Let us see who was watching.', gesture: 'squint' },
    { text: 'That is where you think it is? Let us see.', gesture: 'chuckle' },
  ],
  shFound: [
    { text: '{name} found it. Under {cup}. Sharp eyes, {name}. I may want them.', gesture: 'point' },
    { text: 'Cup {cup}. {name} was watching. I pay.', gesture: 'present' },
    { text: 'Well. {name} saw it. Two to one, under {cup}.', gesture: 'tilt' },
    { text: '{name}. Under {cup}. You kept your eyes open. Keep them a while.', gesture: 'stare' },
    { text: 'There it is, {name}. Under {cup}. It liked you.', gesture: 'savor' },
    { text: 'Found. {name}, you are no fun.', gesture: 'squint' },
  ],
  shFoundMany: [
    { text: 'Under {cup}. {count} of you saw it. The house pays.', gesture: 'present' },
    { text: 'Cup {cup}. {count} pairs of sharp eyes at my table. How irritating.', gesture: 'squint' },
    { text: '{cup}. You found it. I was too slow. It will not happen twice.', gesture: 'tilt' },
    { text: 'Under {cup}. {count} winners. Enjoy it. Faster next time.', gesture: 'rub' },
  ],
  shNobody: [
    { text: 'Under {cup}. None of you. Not one.', gesture: 'laugh' },
    { text: 'Cup {cup}. You were all looking somewhere else.', gesture: 'chuckle' },
    { text: 'It was under {cup} the whole time. Was it? Yes. Probably.', gesture: 'hush' },
    { text: '{cup}. Nobody. The house thanks your eyes for their effort.', gesture: 'savor' },
    { text: 'Under {cup}. You should watch my hands. Everyone says that, and nobody does.', gesture: 'steeple' },
    { text: 'Empty, empty... and there it is. {cup}. Nobody.', gesture: 'present' },
  ],
  shPalmed: [
    { text: 'Not there? How strange. It is under {cup}. It must have moved by itself.', gesture: 'hush' },
    { text: 'Empty? You were so sure. Under {cup}, see. Eyes wander.', gesture: 'chuckle' },
    { text: 'Oh. Cup {cup}. You did not see my hands, did you? Nobody ever does.', gesture: 'savor' },
    { text: 'You followed it perfectly. It just did not follow you. {cup}.', gesture: 'squint' },
    { text: 'Under {cup}. I would never cheat. Look at these hands. Look.', gesture: 'rub' },
  ],
};

// the wider pools (dealerLinesMore.js) join the ones above
for (const [k, list] of Object.entries(MORE)) {
  if (!LINES[k]) throw new Error('dealerLinesMore: unknown key ' + k);
  for (const [text, gesture] of list) LINES[k].push({ text, gesture });
}

export function fillTemplate(text, params = {}) {
  return text.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? String(params[k]) : ''));
}

// How long (ms) a line should hold before the engine proceeds.
export function lineDuration(text) {
  return Math.min(5200, 1300 + text.length * 48);
}
