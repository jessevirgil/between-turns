import { gameRules as wordGames } from './extra-word-rules.mjs';
import { gameRules as boardGames } from './extra-board-rules.mjs';
import { gameRules as creativeGames } from './extra-creative-rules.mjs';
import { gameRules as classicGames } from './extra-classic-rules.mjs';
import { gameRules as conversationGames } from './extra-conversation-rules.mjs';
import { gameRules as sessionGames } from './extra-session-rules.mjs';
import { gameRules as scenes } from './scene-rules.mjs';
import { strengths } from './strengths-rules.mjs';
import { un } from './wildwood-rules.mjs';

const additionalGames = {
  'ultimate-tic-tac-toe': { create: createUltimate, move: playUltimate, view: ultimateView },
  ...wordGames, ...boardGames, ...creativeGames, ...classicGames, ...conversationGames, ...sessionGames,
  ...scenes, 'discover-your-strengths': strengths, 'wildwood-cards': un,
};
export const GAME_IDS = Object.freeze([
  'tic-tac-toe', 'four-in-a-row', 'word-guess', 'tile-match', ...Object.keys(additionalGames),
]);

const TIC_TAC_TOE = { rows: 3, columns: 3, target: 3, gravity: false };
const FOUR_IN_A_ROW = { rows: 6, columns: 7, target: 4, gravity: true };
const DIRECTIONS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const SYMBOLS = ['sun', 'moon', 'star', 'heart', 'leaf', 'flower', 'cloud', 'diamond'];
const MAX_MISSES = 6;

const WORDS = [
  ['ACORN', 'A small nut that can grow into an oak tree.'],
  ['ANCHOR', 'It holds a boat in one place.'],
  ['BAMBOO', 'A tall grass that pandas like to eat.'],
  ['BUBBLE', 'A floating ball made with soap and air.'],
  ['BUTTON', 'A small fastener on a coat or shirt.'],
  ['CACTUS', 'A desert plant that often has spines.'],
  ['CANDLE', 'Light its wick to make a small flame.'],
  ['CHERRY', 'A small red fruit with a pit inside.'],
  ['COMET', 'An icy traveler that can leave a bright tail in the sky.'],
  ['COOKIE', 'A baked treat that might have chocolate chips.'],
  ['DOLPHIN', 'A sea mammal known for jumping out of the water.'],
  ['FEATHER', 'A light covering that helps a bird fly.'],
  ['GLOBE', 'A round model of the Earth.'],
  ['GUITAR', 'A string instrument you can strum.'],
  ['HONEY', 'A sweet food made by bees.'],
  ['ISLAND', 'Land with water all the way around it.'],
  ['KITE', 'It flies in the wind at the end of a string.'],
  ['LEMON', 'A yellow fruit with a sour taste.'],
  ['MAPLE', 'A tree whose sap can be made into syrup.'],
  ['MUFFIN', 'A small baked snack that might have blueberries.'],
  ['OTTER', 'A playful swimmer that can float on its back.'],
  ['PEBBLE', 'A small, smooth stone.'],
  ['PLANET', 'A large world that travels around a star.'],
  ['POPCORN', 'A snack made by heating kernels until they burst.'],
  ['PUZZLE', 'You fit pieces together to finish the picture.'],
  ['RAINBOW', 'An arc of colors you might see after rain.'],
  ['SEASHELL', 'A hard covering you might find washed up on a beach.'],
  ['TURTLE', 'An animal with a shell on its back.'],
  ['WAFFLE', 'A breakfast food with square dents for syrup.'],
];

function shuffledTiles() {
  const tiles = [...SYMBOLS, ...SYMBOLS];
  for (let index = tiles.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [tiles[index], tiles[swap]] = [tiles[swap], tiles[index]];
  }
  return tiles;
}

export function createGame(id, startingPlayer = 0, previousState) {
  const round = { turn: startingPlayer, result: null, winner: null, lastMove: null };
  if (Object.hasOwn(additionalGames, id)) return additionalGames[id].create(round, previousState);
  switch (id) {
    case 'tic-tac-toe':
    case 'four-in-a-row': {
      const { rows, columns } = id === 'tic-tac-toe' ? TIC_TAC_TOE : FOUR_IN_A_ROW;
      return { ...round, board: Array(rows * columns).fill(null), winning: [] };
    }
    case 'word-guess': {
      const words = WORDS.filter(([answer]) => answer !== previousState?.answer);
      const [answer, clue] = words[Math.floor(Math.random() * words.length)];
      return { ...round, answer, clue, guessed: [], misses: 0 };
    }
    case 'tile-match':
      return { ...round, tiles: shuffledTiles(), matched: [], revealed: [], mismatch: false, attempts: 0 };
    default:
      throw new RangeError('Unknown game');
  }
}

function connectedCells(board, index, rowStep, columnStep, { rows, columns }) {
  const player = board[index];
  const connected = [];
  let row = Math.floor(index / columns) + rowStep;
  let column = index % columns + columnStep;
  while (row >= 0 && row < rows && column >= 0 && column < columns) {
    const next = row * columns + column;
    if (board[next] !== player) break;
    connected.push(next);
    row += rowStep;
    column += columnStep;
  }
  return connected;
}

function winningLine(board, index, rules) {
  for (const [rowStep, columnStep] of DIRECTIONS) {
    const before = connectedCells(board, index, -rowStep, -columnStep, rules);
    const after = connectedCells(board, index, rowStep, columnStep, rules);
    if (before.length + 1 + after.length >= rules.target) {
      return [...before.reverse(), index, ...after];
    }
  }
  return [];
}

function playBoard(state, player, index, rules) {
  const { board } = state;
  const { columns, gravity } = rules;
  const limit = gravity ? columns : board.length;
  if (!Number.isInteger(index) || index < 0 || index >= limit || board[index] !== null) {
    return false;
  }

  if (gravity) {
    while (board[index + columns] === null) index += columns;
  }
  board[index] = player;
  state.lastMove = { index };
  state.winning = winningLine(board, index, rules);
  if (state.winning.length) {
    state.result = 'won';
    state.winner = player;
  } else if (board.every((cell) => cell !== null)) {
    state.result = 'draw';
  } else {
    state.turn = 1 - player;
  }
  return true;
}

function createUltimate(round) {
  return {
    ...round, boards: Array.from({ length: 9 }, () => Array(9).fill(null)),
    owners: Array(9).fill(null), winning: [], lastLine: [],
  };
}

function playUltimate(state, player, { board, index }) {
  // Any open board is fair game on every turn, regardless of the previous square.
  if (!Number.isInteger(board) || state.owners[board] !== null ||
      !Number.isInteger(index) || state.boards[board][index] !== null) return false;
  const cells = state.boards[board];
  cells[index] = player;
  state.lastMove = { board, index };
  state.lastLine = winningLine(cells, index, TIC_TAC_TOE);
  if (state.lastLine.length) {
    state.owners[board] = player;
    state.lastMove.event = 'match';
    state.winning = winningLine(state.owners, board, TIC_TAC_TOE);
  } else if (!cells.includes(null)) {
    state.owners[board] = 'draw';
  }
  if (state.winning.length) {
    state.result = 'won';
    state.winner = player;
  } else if (!state.owners.includes(null)) {
    state.result = 'draw';
  } else {
    state.turn = 1 - player;
  }
  return true;
}

function ultimateView(state) {
  return {
    boards: state.boards.map(cells => [...cells]), owners: [...state.owners],
    winning: [...state.winning], lastLine: [...state.lastLine],
  };
}

function playWord(state, player, guess) {
  if (typeof guess !== 'string' || !/^[a-z]$/i.test(guess)) return false;
  const letter = guess.toUpperCase();
  if (state.guessed.includes(letter)) return false;

  state.guessed.push(letter);
  state.lastMove = { letter };
  if (!state.answer.includes(letter)) state.misses += 1;
  if ([...state.answer].every((character) => state.guessed.includes(character))) {
    state.result = 'won';
  } else if (state.misses >= MAX_MISSES) {
    state.result = 'lost';
  } else {
    state.turn = 1 - player;
  }
  return true;
}

function playTile(state, player, index) {
  if (state.mismatch || !Number.isInteger(index) || index < 0 || index >= state.tiles.length ||
      state.matched.includes(index) || state.revealed.includes(index)) {
    return false;
  }

  state.revealed.push(index);
  state.lastMove = { index };
  if (state.revealed.length === 1) return true;

  state.attempts += 1;
  const [first, second] = state.revealed;
  if (state.tiles[first] === state.tiles[second]) {
    state.matched.push(first, second);
    state.revealed = [];
    if (state.matched.length === state.tiles.length) state.result = 'won';
  } else {
    state.mismatch = true;
    state.turn = 1 - player;
  }
  return true;
}

export function hideMismatch(state) {
  if (!state.mismatch) return false;
  state.mismatch = false;
  state.revealed = [];
  return true;
}

export function isFreePlay(id) {
  return Object.hasOwn(additionalGames, id) && additionalGames[id].freePlay === true;
}

export function playMove(id, state, player, move) {
  const game = Object.hasOwn(additionalGames, id) ? additionalGames[id] : null;
  if (state.result !== null || (!game?.freePlay && state.turn !== player) || !move) return false;
  if (game) return game.move(state, player, move);

  switch (id) {
    case 'tic-tac-toe':
      return playBoard(state, player, move.index, TIC_TAC_TOE);
    case 'four-in-a-row':
      return playBoard(state, player, move.index, FOUR_IN_A_ROW);
    case 'word-guess':
      return playWord(state, player, move.letter);
    case 'tile-match':
      return playTile(state, player, move.index);
    default:
      return false;
  }
}

export function gameView(id, state, player) {
  const { turn, result, winner, lastMove } = state;
  const round = { turn, result, winner, lastMove: lastMove ? { ...lastMove } : null };
  if (Object.hasOwn(additionalGames, id)) {
    return { ...additionalGames[id].view(state, player), ...round };
  }
  switch (id) {
    case 'tic-tac-toe':
    case 'four-in-a-row':
      return { ...round, board: [...state.board], winning: [...state.winning] };
    case 'word-guess':
      return {
        ...round,
        letters: [...state.answer].map((letter) => state.guessed.includes(letter) ? letter : null),
        clue: state.clue,
        guessed: [...state.guessed],
        misses: state.misses,
        maxMisses: MAX_MISSES,
        answer: result ? state.answer : null,
      };
    case 'tile-match':
      return {
        ...round,
        tiles: state.tiles.map((tile, index) =>
          state.revealed.includes(index) || state.matched.includes(index) ? tile : null),
        matched: [...state.matched],
        revealed: [...state.revealed],
        mismatch: state.mismatch,
        attempts: state.attempts,
      };
    default:
      throw new RangeError('Unknown game');
  }
}
