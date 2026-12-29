const GUESTS = [
  { id: 'ari', name: 'Ari', place: 'Garden', item: 'Map', look: 'Sunhat' },
  { id: 'bea', name: 'Bea', place: 'Market', item: 'Sketchbook', look: 'Scarf' },
  { id: 'cleo', name: 'Cleo', place: 'Garden', item: 'Lantern', look: 'Round glasses' },
  { id: 'dev', name: 'Dev', place: 'Reading room', item: 'Map', look: 'Scarf' },
  { id: 'imani', name: 'Imani', place: 'Reading room', item: 'Sketchbook', look: 'Round glasses' },
  { id: 'jules', name: 'Jules', place: 'Market', item: 'Lantern', look: 'Sunhat' },
  { id: 'mika', name: 'Mika', place: 'Market', item: 'Map', look: 'Round glasses' },
  { id: 'noor', name: 'Noor', place: 'Reading room', item: 'Lantern', look: 'Scarf' },
];
const MAX_GUESSES = 3;

function nextGuest(previous) {
  const remaining = GUESTS.filter(({ id }) => id !== previous);
  return remaining[Math.floor(Math.random() * remaining.length)];
}

function guestClues(guest) {
  const location = 'They stopped by the ' + guest.place.toLowerCase() + '.';
  const object = 'They’re carrying a ' + guest.item.toLowerCase() + '.';
  const outfit = 'They’re wearing ' + (guest.look === 'Round glasses' ? '' : 'a ') + guest.look.toLowerCase() + '.';
  if (Math.random() < 0.5) return [location, object, outfit];
  return [object, outfit, location];
}

function createMystery(round, previous) {
  const target = nextGuest(previous?.target);
  return { ...round, target: target.id, clues: guestClues(target), shown: 1, guesses: [] };
}

function mysteryMove(state, player, move) {
  if (move?.action === 'clue' && state.shown < state.clues.length) {
    state.shown += 1;
    state.lastMove = { action: 'clue' };
    return true;
  }
  if (move?.action !== 'guess' || !GUESTS.some(({ id }) => id === move.guest) || state.guesses.includes(move.guest)) {
    return false;
  }
  state.guesses.push(move.guest);
  state.lastMove = { action: 'guess', guest: move.guest };
  if (move.guest === state.target) state.result = 'won';
  else if (state.guesses.length === MAX_GUESSES) state.result = 'lost';
  return true;
}

function mysteryView(state) {
  return {
    guests: GUESTS.map((guest) => ({ ...guest })),
    clues: state.clues.slice(0, state.shown),
    hasClue: state.shown < state.clues.length,
    guesses: [...state.guesses],
    remaining: MAX_GUESSES - state.guesses.length,
    answer: state.result ? state.target : null,
  };
}

const PROMPT_SETS = [
  ['B', 'A food', 'An animal', 'A thing at the beach', 'Something to wear'],
  ['C', 'A food', 'An animal', 'A thing in the kitchen', 'A way to get around'],
  ['D', 'An animal', 'A food', 'A thing you can open', 'A thing you can play'],
  ['M', 'A food', 'An animal', 'Something outdoors', 'A thing you can hear'],
  ['P', 'A food', 'An animal', 'A thing in a school', 'A thing at the park'],
  ['R', 'A food', 'An animal', 'A thing that moves', 'Something to wear'],
  ['S', 'An animal', 'A food', 'A thing that makes a sound', 'A thing you can see in the sky'],
  ['T', 'A food', 'An animal', 'A thing in a bathroom', 'A way to get around'],
];
const TEXT_LIMIT = 36;
const VALID_TEXT = /^\p{L}[\p{L}\p{M}\p{N} .,'’&-]*$/u;

function createCategories(round, previous) {
  const options = PROMPT_SETS.filter(([letter]) => letter !== previous?.letter);
  const [letter, ...prompts] = options[Math.floor(Math.random() * options.length)];
  return { ...round, letter, prompts, answers: [], pending: null };
}

function readSuggestion(value, letter) {
  if (typeof value !== 'string' || value.length > 80) return null;
  const text = value.trim().replace(/\s+/g, ' ').normalize('NFC');
  if (text.length > TEXT_LIMIT || !VALID_TEXT.test(text)) return null;
  if (text.normalize('NFD')[0].toUpperCase() !== letter) return null;
  return text;
}

function categoryMove(state, player, move) {
  if (!move || state.answers.length === state.prompts.length) return false;
  const { action } = move;
  const index = state.answers.length;
  const { pending } = state;
  if (action === 'propose') {
    if (pending) return false;
    const text = readSuggestion(move.text, state.letter);
    if (text === null) return false;
    state.pending = { player, text };
  } else {
    if (!pending) return false;
    if (action === 'withdraw') {
      if (pending.player !== player) return false;
    } else {
      if (pending.player === player || (action !== 'accept' && action !== 'retry')) return false;
      if (action === 'accept') {
        state.answers.push(pending.text);
        if (state.answers.length === state.prompts.length) state.result = 'won';
      }
    }
    state.pending = null;
  }
  state.lastMove = { action, index };
  return true;
}

function categoryView(state) {
  return {
    letter: state.letter,
    prompts: [...state.prompts],
    answers: [...state.answers],
    pending: state.pending ? { ...state.pending } : null,
    maxLength: TEXT_LIMIT,
  };
}

export const gameRules = {
  'mystery-guest': { create: createMystery, move: mysteryMove, view: mysteryView, freePlay: true },
  'category-challenge': { create: createCategories, move: categoryMove, view: categoryView, freePlay: true },
};
