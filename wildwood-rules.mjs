const suits = ['sun', 'leaf', 'wave', 'bloom'];
// Keep stored suit and action keys compatible with rounds already in progress.
const ranks = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 'hop', 'reverse', '+2'];
const cards = [
  ...suits.flatMap(suit => [...ranks, ...ranks].map(rank => ({ suit, rank }))),
  ...['rainbow', '+4'].flatMap(rank => Array.from({ length: 4 }, () => ({ suit: null, rank }))),
].map((card, id) => ({ ...card, id }));
// "grow" is a +1 left in older deals. It never costs a turn.
const drawCounts = { grow: 1, '+2': 2, '+4': 4 };

function shuffle(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function matches(card, state) {
  return card.suit === null || card.suit === state.suit || card.rank === state.pile.at(-1).rank;
}

function takeCard(state, player) {
  if (!state.stock.length) state.stock = shuffle(state.pile.splice(0, state.pile.length - 1));
  const card = state.stock.pop();
  if (!card) return false;
  state.hands[player].push(card);
  return true;
}

function justDrew(state, player) {
  return state.lastMove?.kind === 'draw' && state.lastMove.player === player;
}

export const un = {
  create(round) {
    const stock = shuffle([...cards]);
    // Always open with a number. Special cards only take effect when played.
    const pile = stock.splice(stock.findIndex(card => typeof card.rank === 'number'), 1);
    const hands = [stock.splice(0, 7), stock.splice(0, 7)];
    return { ...round, suit: pile[0].suit, hands, stock, pile, passes: 0 };
  },
  move(state, player, { action, card, suit }) {
    const hand = state.hands[player];
    const other = 1 - player;
    if (action === 'pass' && justDrew(state, player)) {
      state.lastMove = { kind: 'pass', player };
      state.turn = other;
      return true;
    }
    if (action === 'draw') {
      if (hand.some(c => matches(c, state))) return false;
      const drew = takeCard(state, player);
      state.passes = drew ? 0 : state.passes + 1;
      state.lastMove = { kind: drew ? 'draw' : 'pass', player };
      if (state.passes === 2) state.result = 'draw';
      // Only the new card could match. Leave the choice to play it or pass
      // with its owner, without putting its identity in the shared last move.
      if (!drew || !matches(hand.at(-1), state)) state.turn = other;
      return true;
    }
    if (action !== 'play') return false;
    const index = hand.findIndex(c => c.id === card);
    if (index === -1 || !matches(hand[index], state)) return false;
    const chosen = hand[index];
    const wild = chosen.suit === null;
    if (wild ? !suits.includes(suit) : suit !== undefined) return false;
    state.passes = 0;
    hand.splice(index, 1);
    state.pile.push(chosen);
    state.suit = wild ? suit : chosen.suit;
    state.lastMove = { kind: 'play', player, event: 'match', turnEnded: true };
    if (hand.length === 0) {
      state.result = 'won';
      state.winner = player;
    } else {
      const penalty = drawCounts[chosen.rank] ?? 0;
      if (penalty) {
        state.lastMove.drawCount = 0;
        while (state.lastMove.drawCount < penalty && takeCard(state, other)) state.lastMove.drawCount++;
      }
      // With two players, reversing play immediately returns it to the sender.
      // Resolve forced draws in this same move so the other player can't respond.
      const playAgain = chosen.rank === 'hop' || chosen.rank === 'reverse' || penalty >= 2;
      state.turn = playAgain ? player : other;
    }
    return true;
  },
  view(state, player) {
    const hand = state.hands[player];
    const ready = state.turn === player && !state.result;
    const playable = ready ? hand.filter(card => matches(card, state)).map(card => card.id) : [];
    return {
      hand: hand.map(card => ({ ...card })), otherCount: state.hands[1 - player].length,
      top: { ...state.pile.at(-1) }, suit: state.suit, playable,
      canDraw: ready && playable.length === 0, canPass: ready && justDrew(state, player),
      empty: !state.stock.length && state.pile.length === 1,
    };
  },
};
