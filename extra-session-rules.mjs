const MAX_STROKES = 64;
const STROKE_VALUES = 112;
const INKS = ['forest', 'blue', 'red', 'green', 'gold'];
const WORDS = [
  ['umbrella'], ['chocolate cake', 'cake'], ['kite'], ['sandcastle', 'sand castle'],
  ['backpack', 'school bag'], ['campfire', 'fire'], ['bicycle', 'bike'], ['rainbow'],
  ['a deep breath', 'deep breath', 'breathing'], ['headphones'], ['sunflower'],
  ['a quiet place', 'quiet place'], ['happy tears', 'tears of joy'],
  ['a warm blanket', 'warm blanket', 'blanket'], ['a helping hand', 'helping hand'],
  ['a cozy reading spot', 'reading spot', 'reading nook'], ['a rainy day', 'rainy day', 'rain'],
];
const REFERENCES = [
  [['rect', 'blue', 218, 490, 410, 300], ['triangle', 'red', 175, 490, 672, 490, 424, 234],
    ['rect', 'gold', 367, 600, 112, 190], ['circle', 'gold', 751, 264, 95]],
  [['triangle', 'red', 458, 180, 458, 631, 760, 631], ['triangle', 'green', 420, 312, 420, 631, 224, 631],
    ['triangle', 'blue', 170, 674, 815, 674, 662, 850], ['circle', 'gold', 215, 217, 100]],
  [['circle', 'forest', 324, 470, 162], ['circle', 'forest', 484, 337, 185], ['circle', 'forest', 635, 462, 156],
    ['rect', 'gold', 455, 520, 73, 281], ['circle', 'red', 329, 482, 38], ['circle', 'red', 651, 464, 38]],
  [['rect', 'blue', 193, 238, 615, 527], ['circle', 'gold', 642, 378, 83],
    ['triangle', 'green', 194, 730, 594, 730, 393, 431], ['triangle', 'forest', 390, 730, 808, 730, 625, 513]],
  [['circle', 'gold', 474, 490, 169], ['rect', 'blue', 159, 450, 666, 73],
    ['circle', 'red', 237, 278, 70], ['circle', 'forest', 745, 736, 93], ['circle', 'blue', 706, 262, 43]],
  [['triangle', 'blue', 237, 545, 501, 201, 769, 545], ['rect', 'blue', 386, 484, 230, 229],
    ['circle', 'gold', 499, 452, 64], ['triangle', 'red', 399, 750, 601, 750, 500, 893]],
];
const TOWER_ROWS = 10;
const TOWER_PROMPTS = [
  'What helps you slow down?',
  'Name something that took practice.',
  'What makes it easier to try again?',
  'What is one small win from today?',
];
const WHEEL_LABELS = [
  'One good thing', 'Name a feeling', 'Something that helped',
  'One small next step', 'Take a breath', 'Pass',
];

function chooseIndex(length, previous) {
  const skipPrevious = Number.isInteger(previous) && previous >= 0 && previous < length;
  const index = Math.floor(Math.random() * (length - Number(skipPrevious)));
  return skipPrevious && index >= previous ? index + 1 : index;
}

function editSketch(state, player, move, drawer) {
  if (player !== drawer || !move) return false;
  if (move.action === 'undo' && state.strokes.length > 0) {
    state.strokes.pop();
    state.lastMove = { action: 'undo', prompt: false };
    return true;
  }

  const { action, points, ink } = move;
  if (action !== 'stroke' || state.strokes.length >= MAX_STROKES || !INKS.includes(ink) ||
      !Array.isArray(points) || points.length < 2 || points.length > STROKE_VALUES || points.length % 2 ||
      !points.every(point => Number.isInteger(point) && point >= 0 && point <= 1000)) {
    return false;
  }
  state.strokes.push({ ink, points: [...points] });
  state.lastMove = { action: 'stroke', prompt: false };
  return true;
}

function sketchView(state) {
  return { strokes: state.strokes.map(({ ink, points }) => ({ ink, points: [...points] })) };
}

function normalizeGuess(text) {
  return text.toLowerCase().normalize('NFKC').replace(/[^a-z0-9]+/g, ' ').trim();
}

function withoutArticle(text) {
  return text.replace(/^(?:a|an|the) /, '');
}

function takeGuess(state, player, move) {
  if (player === state.drawer || typeof move.text !== 'string' || move.text.length > 64) return false;
  const guess = normalizeGuess(move.text);
  if (!guess) return false;
  state.guess = guess;
  if (WORDS[state.word].some(answer => withoutArticle(answer) === withoutArticle(guess))) {
    state.result = 'won';
    state.lastMove = { action: 'guess', turnEnded: true };
  } else {
    state.lastMove = { action: 'guess', prompt: false };
  }
  return true;
}

function towerSupports(row, layers) {
  const supports = layers[row].flatMap((block, column) => block ? [column - 1] : []);
  if (!supports.length) return false;
  let mass = 0;
  let moment = 0;
  for (let above = 0; above < row; above += 1) {
    layers[above].forEach((block, column) => {
      if (!block) return;
      mass += 1;
      if (above % 2 === row % 2) moment += column - 1;
    });
  }
  const center = moment / mass;
  return center >= supports[0] - 0.5 && center <= supports.at(-1) + 0.5;
}

function removeBlock(state, player, move) {
  const { row, column } = move ?? {};
  if (!Number.isInteger(row) || row < 2 || row >= state.layers.length ||
      !Number.isInteger(column) || column < 0 || column > 2 || !state.layers[row][column]) return false;
  state.layers[row][column] = false;
  state.pulls += 1;
  state.lastMove = { row, column };
  if (state.layers.some((_, layer) => layer >= 2 && !towerSupports(layer, state.layers))) {
    state.result = 'lost';
    state.lastMove.turnEnded = true;
    state.prompt = null;
  } else {
    state.turn = 1 - player;
    state.prompt = (row + column) % 4 === 0
      ? TOWER_PROMPTS[(state.pulls - 1) % TOWER_PROMPTS.length] : null;
  }
  return true;
}

function customizeWheel(state, move) {
  // Older tabs send a full list. New editors send only the labels they changed.
  let labels = move.labels;
  if (move.edits !== undefined) {
    if (!Array.isArray(move.edits) || !move.edits.length || move.edits.length > WHEEL_LABELS.length) return false;
    labels = [...state.labels];
    const seen = new Set();
    for (const edit of move.edits) {
      const index = edit?.index;
      if (!Number.isInteger(index) || index < 0 || index >= labels.length || seen.has(index)
          || edit.previous !== labels[index]) return false;
      seen.add(index);
      labels[index] = edit.label;
    }
  }
  if (!Array.isArray(labels) || labels.length !== WHEEL_LABELS.length ||
      labels.some(label => typeof label !== 'string' || label.length > 42 || /\p{Cc}/u.test(label))) {
    return false;
  }
  const cleaned = labels.map(label => label.trim().replace(/\s+/g, ' '));
  if (cleaned.some(label => !label.replace(/\p{Cf}/gu, '').trim())) return false;
  if (cleaned.every((label, index) => label === state.labels[index])) return false;
  state.labels = cleaned;
  state.picked = null;
  state.lastMove = { action: 'customize', prompt: false };
  return true;
}

export const gameRules = {
  'draw-guess': {
    freePlay: true,
    create(round, previous) {
      return { ...round, strokes: [], drawer: round.turn, word: chooseIndex(WORDS.length, previous?.word), guess: null };
    },
    move(state, player, move) {
      return move?.action === 'guess' ? takeGuess(state, player, move) : editSketch(state, player, move, state.drawer);
    },
    view(state, player) {
      return {
        ...sketchView(state),
        drawer: state.drawer,
        word: player === state.drawer || state.result === 'won' ? WORDS[state.word][0] : null,
        guess: state.guess,
      };
    },
  },
  'mirror-drawing': {
    freePlay: true,
    create(round, previous) {
      return { ...round, strokes: [], speaker: round.turn, reference: chooseIndex(REFERENCES.length, previous?.reference) };
    },
    move(state, player, move) {
      if (move?.action !== 'reveal') return editSketch(state, player, move, 1 - state.speaker);
      state.result = 'won';
      state.lastMove = { action: 'reveal', turnEnded: true };
      return true;
    },
    view(state, player) {
      return {
        ...sketchView(state),
        speaker: state.speaker,
        reference: player === state.speaker || state.result === 'won'
          ? REFERENCES[state.reference].map(shape => [...shape]) : null,
      };
    },
  },
  'tumble-tower': {
    create(round) {
      return { ...round, layers: Array.from({ length: TOWER_ROWS }, () => [true, true, true]), pulls: 0, prompt: null };
    },
    move: removeBlock,
    view(state) {
      return { layers: state.layers.map(row => [...row]), prompt: state.prompt };
    },
  },
  'prompt-wheel': {
    freePlay: true,
    create(round, previous) {
      return { ...round, labels: [...(previous?.labels ?? WHEEL_LABELS)], picked: null, spins: 0 };
    },
    move(state, _player, move) {
      if (move?.action === 'customize') return customizeWheel(state, move);
      if (move?.action !== 'spin') return false;
      state.picked = chooseIndex(state.labels.length);
      state.spins += 1;
      state.lastMove = { action: 'spin', turnEnded: true, prompt: false };
      return true;
    },
    view(state) {
      return { labels: [...state.labels], picked: state.picked, spins: state.spins };
    },
  },
};
