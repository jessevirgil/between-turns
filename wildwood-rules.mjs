const suits = ['sun', 'leaf', 'wave', 'bloom'];
const ranks = [1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6, 'hop', 'grow'];
const cards = [
  ...suits.flatMap(suit => ranks.map(rank => ({ suit, rank }))),
  ...Array.from({ length: 4 }, () => ({ suit: null, rank: 'rainbow' })),
].map((card, id) => ({ ...card, id }));

function shuffle(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function matches(card, state) {
  return card.rank === 'rainbow' || card.suit === state.suit || card.rank === state.pile.at(-1).rank;
}

function takeCard(state, player) {
  if (!state.stock.length) state.stock = shuffle(state.pile.splice(0, state.pile.length - 1));
  const card = state.stock.pop();
  if (!card) return false;
  state.hands[player].push(card);
  return true;
}

export const wildwood = {
  create(round) {
    const stock = shuffle([...cards]);
    // Always open with a number. Special cards only take effect when played.
    const pile = stock.splice(stock.findIndex(card => typeof card.rank === 'number'), 1);
    const hands = [stock.splice(0, 5), stock.splice(0, 5)];
    return { ...round, suit: pile[0].suit, hands, stock, pile, passes: 0 };
  },
  move(state, player, { action, card, suit }) {
    const hand = state.hands[player];
    const other = 1 - player;
    if (action === 'draw') {
      if (hand.some(c => matches(c, state))) return false;
      const drew = takeCard(state, player);
      state.passes = drew ? 0 : state.passes + 1;
      state.lastMove = { kind: drew ? 'draw' : 'pass', player };
      if (state.passes === 2) state.result = 'draw';
      state.turn = other;
      return true;
    }
    if (action !== 'play') return false;
    const index = hand.findIndex(c => c.id === card);
    if (index === -1 || !matches(hand[index], state)) return false;
    const chosen = hand[index];
    const wild = chosen.rank === 'rainbow';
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
      if (chosen.rank === 'grow') takeCard(state, other);
      if (chosen.rank !== 'hop') state.turn = other;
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
      canDraw: ready && playable.length === 0,
      empty: !state.stock.length && state.pile.length === 1,
    };
  },
};
