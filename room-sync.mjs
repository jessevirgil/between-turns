// A room version orders snapshots for polling. A separate record of what changed
// lets us accept independent actions after the other player has moved.
export function revisions(room) {
  // Existing rooms have no history. Treat their current state as the baseline.
  return room.revisions ??= {
    board: room.version, barrier: room.version, targets: {},
    settings: room.version, prompts: room.version,
  };
}

// Only disjoint edits within the same round may be combined. A move without
// targets (e.g. next question, reveal, or a turn-based move) requires a fresh board.
export function moveTargets(game, move, player) {
  switch (game) {
    case 'would-you-rather':
    case 'discover-your-strengths':
      return move?.action === 'vote' ? ['vote' + player] : [];
    case 'build-a-world':
    case 'vision-board':
      if (move?.action === 'add') return ['place' + player];
      return Number.isInteger(move?.id) ? ['piece' + move.id] : [];
    case 'block-builder':
    case 'music-lab':
      return Number.isInteger(move?.index) ? ['cell' + move.index] : [];
    case 'picture-puzzle':
      return Number.isInteger(move?.from) && Number.isInteger(move?.to)
        ? ['tile' + move.from, 'tile' + move.to] : [];
    case 'draw-guess':
      return move?.action === 'guess' ? ['guess'] : ['sketch'];
    case 'feelings-bingo':
      if (move?.action === 'draw') return ['draw'];
      return Number.isInteger(move?.index) ? ['mark' + move.index] : [];
    case 'mystery-guest':
      return move?.action === 'clue' ? ['clue'] : ['guess'];
    case 'prompt-wheel':
      if (move?.action !== 'customize' || !Array.isArray(move.edits) || move.edits.length > 6 ||
          !move.edits.every(edit => Number.isInteger(edit?.index))) return [];
      return move.edits.map(edit => 'label' + edit.index);
    default:
      return [];
  }
}

export function canApplyMove(room, version, targets) {
  const { board, barrier, targets: changed } = revisions(room);
  if (version >= board) return true;
  return targets.length > 0 && version >= barrier &&
    targets.every(key => (changed[key] ?? 0) <= version);
}

export function recordBoardChange(room, targets = []) {
  const changes = revisions(room);
  changes.board = ++room.version;
  if (targets.length) {
    for (const key of targets) changes.targets[key] = room.version;
  } else {
    changes.barrier = room.version;
    changes.targets = {};
  }
}
