const CHECKER_WIDTH = 8;
const BOX_WIDTH = 3;
const BOX_LINES = BOX_WIDTH * (BOX_WIDTH + 1);
const PITS_PER_SIDE = 6;
const MANCALA_SIZE = 14;
const STORES = [6, 13];
const FINISH = 19;
const SHORTCUTS = { 3: 6, 10: 14 };

function validIndex(index, length) {
  return Number.isInteger(index) && index >= 0 && index < length;
}

function finishRound(state, scores) {
  if (scores[0] === scores[1]) {
    state.result = 'draw';
  } else {
    state.result = 'won';
    state.winner = scores[0] > scores[1] ? 0 : 1;
  }
}

function checkerIndex(row, column) {
  if (!validIndex(row, CHECKER_WIDTH) || !validIndex(column, CHECKER_WIDTH)) return -1;
  return row * CHECKER_WIDTH + column;
}

function checkerChoices(board, player, chain = null) {
  const jumps = [];
  const walks = [];

  for (let from = 0; from < board.length; from += 1) {
    const piece = board[from];
    if (piece === null || piece % 2 !== player || (chain !== null && from !== chain)) continue;

    const row = Math.floor(from / CHECKER_WIDTH);
    const column = from % CHECKER_WIDTH;
    const forward = player === 0 ? -1 : 1;
    const vertical = piece >= 2 ? [forward, -forward] : [forward];

    for (const dr of vertical) {
      for (const dc of [-1, 1]) {
        const adjacent = checkerIndex(row + dr, column + dc);
        if (adjacent === -1) continue;
        if (board[adjacent] === null) {
          if (chain === null) walks.push({ from, to: adjacent });
          continue;
        }
        const beyond = checkerIndex(row + dr * 2, column + dc * 2);
        if (beyond !== -1 && board[adjacent] % 2 !== player && board[beyond] === null) {
          jumps.push({ from, to: beyond, captured: adjacent });
        }
      }
    }
  }

  return jumps.length ? jumps : walks;
}

const checkers = {
  create(round) {
    const board = Array.from({ length: CHECKER_WIDTH ** 2 }, (_, index) => {
      const row = Math.floor(index / CHECKER_WIDTH);
      const column = index % CHECKER_WIDTH;
      if ((row + column) % 2 === 0) return null;
      if (row < 3) return 1;
      if (row >= 5) return 0;
      return null;
    });
    return { ...round, board, chain: null, quietMoves: 0 };
  },

  move(state, player, move) {
    const board = state.board;
    const choice = checkerChoices(board, player, state.chain).find(({ from, to }) => from === move?.from && to === move?.to);
    if (!choice) return false;

    const { from, to, captured } = choice;
    const piece = board[from];
    const promotionRow = player === 0 ? 0 : 7;
    const crowned = piece < 2 && Math.floor(to / CHECKER_WIDTH) === promotionRow;
    board[from] = null;
    board[to] = crowned ? piece + 2 : piece;
    if (captured !== undefined) board[captured] = null;
    state.lastMove = { from, to, player, crowned };
    if (captured !== undefined) state.lastMove.event = 'capture';

    if (captured !== undefined || crowned) state.quietMoves = 0;
    else state.quietMoves += 1;

    if (captured !== undefined && !crowned && checkerChoices(board, player, to).length) {
      state.chain = to;
      return true;
    }

    state.chain = null;
    state.lastMove.turnEnded = true;
    state.turn = 1 - player;
    if (!checkerChoices(board, state.turn).length) {
      state.result = 'won';
      state.winner = player;
    } else if (state.quietMoves >= 80) {
      state.result = 'draw';
    }
    return true;
  },

  view(state) {
    const choices = state.result ? [] : checkerChoices(state.board, state.turn, state.chain);
    return {
      board: [...state.board],
      chain: state.chain,
      legalMoves: choices.map(({ from, to }) => ({ from, to })),
      mustJump: choices.some(({ captured }) => captured !== undefined),
    };
  },
};

const dotsBoxes = {
  create(round) {
    return {
      ...round,
      horizontal: Array(BOX_LINES).fill(null),
      vertical: Array(BOX_LINES).fill(null),
      boxes: Array(BOX_WIDTH ** 2).fill(null),
      scores: [0, 0],
    };
  },

  move(state, player, move) {
    const { axis, index } = move ?? {};
    if (axis !== 'horizontal' && axis !== 'vertical') return false;
    if (!validIndex(index, BOX_LINES) || state[axis][index] !== null) return false;

    state[axis][index] = player;
    let claimed = 0;
    for (let row = 0; row < BOX_WIDTH; row += 1) {
      for (let column = 0; column < BOX_WIDTH; column += 1) {
        const box = row * BOX_WIDTH + column;
        const left = row * (BOX_WIDTH + 1) + column;
        if (state.boxes[box] === null && state.horizontal[box] !== null &&
            state.horizontal[box + BOX_WIDTH] !== null && state.vertical[left] !== null &&
            state.vertical[left + 1] !== null) {
          state.boxes[box] = player;
          claimed += 1;
        }
      }
    }

    state.scores[player] += claimed;
    state.lastMove = { axis, index, player, claimed, turnEnded: true };
    if (state.boxes.every((box) => box !== null)) finishRound(state, state.scores);
    else if (!claimed) state.turn = 1 - player;
    return true;
  },

  view(state) {
    return {
      horizontal: [...state.horizontal],
      vertical: [...state.vertical],
      boxes: [...state.boxes],
      scores: [...state.scores],
    };
  },
};

function startPit(player) {
  return player * (PITS_PER_SIDE + 1);
}

function ownPit(index, player) {
  return index >= startPit(player) && index < STORES[player];
}

function pitSeeds(board, player) {
  return board.slice(startPit(player), STORES[player]).reduce((sum, count) => sum + count, 0);
}

const mancala = {
  create(round) {
    const board = Array(MANCALA_SIZE).fill(4);
    for (const store of STORES) board[store] = 0;
    return { ...round, board };
  },

  move(state, player, move) {
    const index = move?.index;
    const board = state.board;
    if (!validIndex(index, MANCALA_SIZE) || !ownPit(index, player) || board[index] === 0) return false;

    const skipped = STORES[1 - player];
    const store = STORES[player];
    let seeds = board[index];
    let landed = index;
    board[index] = 0;
    while (seeds > 0) {
      landed = (landed + 1) % MANCALA_SIZE;
      if (landed === skipped) continue;
      board[landed] += 1;
      seeds -= 1;
    }

    let collected = 0;
    if (ownPit(landed, player) && board[landed] === 1) {
      const opposite = 12 - landed;
      if (board[opposite] > 0) {
        collected = board[opposite] + 1;
        board[store] += collected;
        board[landed] = 0;
        board[opposite] = 0;
      }
    }
    state.lastMove = { index, landed, player, collected, turnEnded: true };
    if (collected) state.lastMove.event = 'capture';

    const remaining = [pitSeeds(board, 0), pitSeeds(board, 1)];
    if (remaining.includes(0)) {
      for (const seat of [0, 1]) {
        board[STORES[seat]] += remaining[seat];
        board.fill(0, startPit(seat), STORES[seat]);
      }
      finishRound(state, STORES.map((position) => board[position]));
    } else if (landed !== store) {
      state.turn = 1 - player;
    }
    return true;
  },

  view(state) {
    return { board: [...state.board] };
  },
};

const meadowTrail = {
  create(round) {
    return { ...round, positions: [0, 0] };
  },

  move(state, player, move) {
    if (move?.roll !== true) return false;
    const roll = Math.floor(Math.random() * 6) + 1;
    const from = state.positions[player];
    const stepped = Math.min(from + roll, FINISH);
    const to = SHORTCUTS[stepped] ?? stepped;
    state.positions[player] = to;
    state.lastMove = { player, roll, from, to, shortcut: to !== stepped, turnEnded: true };
    if (to === FINISH) {
      state.result = 'won';
      state.winner = player;
    } else {
      state.turn = 1 - player;
    }
    return true;
  },

  view(state) {
    return { positions: [...state.positions], finish: FINISH, shortcuts: { ...SHORTCUTS } };
  },
};

export const gameRules = {
  checkers,
  'dots-boxes': dotsBoxes,
  mancala,
  'meadow-trail': meadowTrail,
};
