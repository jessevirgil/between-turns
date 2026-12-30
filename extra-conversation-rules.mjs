function shuffled(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function finishByScore(state, first, second) {
  state.result = first === second ? 'draw' : 'won';
  state.winner = first === second ? null : Number(second > first);
}

const COLORS = ['fern', 'sky', 'honey', 'plum'];
const SYMBOLS = ['spark', 'petal', 'wave', 'kite', 'orbit'];
const LINK_CARDS = COLORS.flatMap((color) => SYMBOLS.flatMap((symbol) =>
  [0, 1].map((copy) => ({ id: color + '-' + symbol + '-' + copy, color, symbol }))));

function createLinks(round) {
  const stock = shuffled(LINK_CARDS);
  const hands = [stock.splice(0, 5), stock.splice(0, 5)];
  return { ...round, hands, stock, trails: stock.splice(0, 2), blocked: 0 };
}

function linksMatch(card, trail) {
  return card.color === trail.color || card.symbol === trail.symbol;
}

function belongsToTrail(card, trails) {
  return trails.some((trail) => linksMatch(card, trail));
}

function linksMove(state, player, move) {
  const hand = state.hands[player];
  if (move.action === 'link') {
    if (!Number.isInteger(move.trail) || move.trail < 0 || move.trail >= state.trails.length) return false;
    const index = hand.findIndex(({ id }) => id === move.card);
    const trail = state.trails[move.trail];
    if (index < 0 || !linksMatch(hand[index], trail)) return false;
    const [card] = hand.splice(index, 1);
    state.trails[move.trail] = card;
    state.blocked = 0;
    state.lastMove = { kind: 'link', event: 'match', player, trail: move.trail, colorChanged: trail.color !== card.color };
    if (!hand.length) {
      state.result = 'won';
      state.winner = player;
    }
  } else if (move.action === 'draw') {
    if (hand.some((card) => belongsToTrail(card, state.trails))) return false;
    const card = state.stock.pop();
    if (card) hand.push(card);
    state.blocked = card ? 0 : state.blocked + 1;
    state.lastMove = { kind: card ? 'draw' : 'pass', player };
    if (state.blocked === 2) finishByScore(state, -state.hands[0].length, -state.hands[1].length);
  } else {
    return false;
  }
  if (!state.result) state.turn = 1 - player;
  return true;
}

function linksView(state, player) {
  const hand = state.hands[player] ?? [];
  return {
    hand: hand.map((card) => ({ ...card })),
    trails: state.trails.map((card) => ({ ...card })),
    handSizes: state.hands.map((cards) => cards.length),
    stockCount: state.stock.length,
    canDraw: !hand.some((card) => belongsToTrail(card, state.trails)),
  };
}

const FISH_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

function collectPair(state, player, rank) {
  const hand = state.hands[player];
  if (hand.filter((card) => card === rank).length === 2) {
    state.hands[player] = hand.filter((card) => card !== rank);
    state.pairs[player].push(rank);
  }
}

function createFish(round) {
  const stock = shuffled([...FISH_RANKS, ...FISH_RANKS]);
  const state = { ...round, stock, hands: [stock.splice(0, 4), stock.splice(0, 4)], pairs: [[], []] };
  for (const player of [0, 1]) {
    for (const rank of FISH_RANKS) collectPair(state, player, rank);
  }
  refillFishHand(state, state.turn);
  return state;
}

function refillFishHand(state, player) {
  if (!state.hands[player].length && state.stock.length) state.hands[player].push(state.stock.pop());
}

function fishMove(state, player, move) {
  const rank = move.rank;
  const hand = state.hands[player];
  if (!FISH_RANKS.includes(rank) || !hand.includes(rank)) return false;
  const other = 1 - player;
  const index = state.hands[other].indexOf(rank);
  const hit = index !== -1;
  const before = state.pairs[player].length;

  let goAgain = hit;
  if (hit) {
    state.hands[other].splice(index, 1);
    hand.push(rank);
    collectPair(state, player, rank);
  } else if (state.stock.length) {
    const caught = state.stock.pop();
    hand.push(caught);
    collectPair(state, player, caught);
    goAgain = caught === rank;
  }

  state.lastMove = { kind: hit ? 'hit' : 'miss', player, rank, turnEnded: true };
  if (state.pairs[player].length > before) state.lastMove.event = 'match';
  if (state.pairs[0].length + state.pairs[1].length === FISH_RANKS.length) {
    finishByScore(state, state.pairs[0].length, state.pairs[1].length);
  } else {
    state.turn = goAgain ? player : other;
    refillFishHand(state, state.turn);
  }
  return true;
}

function fishView(state, player) {
  return {
    hand: [...(state.hands[player] ?? [])].sort((first, second) => FISH_RANKS.indexOf(first) - FISH_RANKS.indexOf(second)),
    handSizes: state.hands.map((hand) => hand.length),
    pairs: state.pairs.map((pairs) => [...pairs]),
    stockCount: state.stock.length,
  };
}

const CHOICES = [
  ['Have a tiny dragon as a pet', 'Have a turtle big enough to ride'],
  ['Spend a day in a treehouse', 'Spend a day in a blanket fort'],
  ['Visit a museum after dark', 'Visit a zoo before it opens'],
  ['Explore a castle', 'Explore a shipwreck'],
  ['Make a new ice cream flavor', 'Name a newly discovered planet'],
  ['Learn a magic trick', 'Learn a dance routine'],
  ['Be able to speak with birds', 'Be able to speak with sea creatures'],
  ['Wear a cape everywhere for a day', 'Wear a crown everywhere for a day'],
  ['Have breakfast for dinner', 'Have dinner for breakfast'],
  ['Make a comic book', 'Make a short movie'],
  ['Go on a picnic by a lake', 'Have a picnic in a city park'],
  ['Draw with colors that never run out', 'Build with blocks that click together by themselves'],
  ['Find a secret door in a library', 'Find a secret path in a garden'],
  ['Be able to turn invisible for a minute', 'Be able to jump over a house'],
  ['Get to know a robot', 'Get to know a friendly ghost'],
  ['Spend the day learning to surf', 'Spend the day learning to make pottery'],
  ['Go to a kite festival', 'Go to a lantern festival'],
  ['Help invent a game', 'Help write a song'],
  ['Find a fossil', 'See a meteor shower'],
  ['Have shoes that light up', 'Have a jacket that changes color'],
];
const QUESTION_COUNT = 5;

function createChoices(round, previous) {
  const ids = CHOICES.map((_, index) => index);
  const firstChoices = ids.filter((id) => id !== previous?.questions?.[0]);
  const [first] = shuffled(firstChoices);
  const questions = [first, ...shuffled(ids.filter((id) => id !== first)).slice(0, QUESTION_COUNT - 1)];
  return { ...round, questions, index: 0, votes: [null, null] };
}

function choicesMove(state, player, move) {
  const revealed = state.votes.every((vote) => vote !== null);
  if (move.action === 'vote') {
    if (state.votes[player] !== null || !['a', 'b', 'pass'].includes(move.choice)) return false;
    state.votes[player] = move.choice;
    state.lastMove = state.votes.every((vote) => vote !== null) ? { kind: 'reveal' } : null;
    return true;
  }
  if (move.action !== 'skip' && !(move.action === 'next' && revealed)) return false;
  const skipping = move.action === 'skip';
  if (skipping || state.index + 1 < state.questions.length) state.votes = [null, null];
  if (state.index + 1 === state.questions.length) state.result = 'won';
  else state.index += 1;
  state.lastMove = { kind: skipping ? 'skip' : 'next' };
  return true;
}

function choicesView(state, player) {
  const revealed = state.votes.every((vote) => vote !== null);
  return {
    options: [...CHOICES[state.questions[state.index]]],
    number: state.index + 1,
    total: state.questions.length,
    ownVote: state.votes[player] ?? null,
    otherReady: state.votes[1 - player] != null,
    votes: revealed ? [...state.votes] : null,
  };
}

const FEELINGS = [
  'Calm', 'Excited', 'Curious', 'Proud', 'Confused', 'Shy', 'Tired', 'Hopeful',
  'Surprised', 'Brave', 'Lonely', 'Worried', 'Frustrated', 'Relieved', 'Bored',
  'Playful', 'Grateful', 'Disappointed', 'Joyful', 'Restless',
];
const BINGO_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

function createBingo(round) {
  const pool = shuffled(FEELINGS);
  const board = pool.slice(0, 9);
  return { ...round, board, deck: shuffled(pool.slice(0, 12)), drawn: [], marked: [], winning: [] };
}

function bingoMove(state, player, move) {
  if (move.action === 'draw') {
    if (!state.deck.length) return false;
    const feeling = state.deck.pop();
    state.drawn.push(feeling);
    state.lastMove = { kind: 'draw', feeling };
    return true;
  }
  const { index } = move;
  if (move.action !== 'mark' || !Number.isInteger(index) || !state.drawn.includes(state.board[index]) || state.marked.includes(index)) {
    return false;
  }
  state.marked.push(index);
  state.lastMove = { kind: 'mark', event: 'match', index };
  state.winning = BINGO_LINES.find((line) => line.every((cell) => state.marked.includes(cell))) ?? [];
  if (state.winning.length) state.result = 'won';
  return true;
}

function bingoView(state) {
  return {
    board: [...state.board],
    marked: [...state.marked],
    winning: [...state.winning],
    drawn: [...state.drawn],
    remaining: state.deck.length,
  };
}

export const gameRules = {
  'color-links': { create: createLinks, move: linksMove, view: linksView },
  'go-fish': { create: createFish, move: fishMove, view: fishView },
  'would-you-rather': { create: createChoices, move: choicesMove, view: choicesView, freePlay: true },
  'feelings-bingo': { create: createBingo, move: bingoMove, view: bingoView, freePlay: true },
};
