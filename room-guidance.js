// Use the player's view so both people get a warning, even for a hidden vote.
export function restartWarning(game, state) {
  if (!state || state.result) return '';
  switch (game) {
    case 'build-a-world':
    case 'vision-board':
      return state.pieces.length ? 'This clears everything you’ve placed on this board for both of you.' : '';
    case 'discover-your-strengths':
      return state.number > 1 || state.ownVote !== null || state.otherReady
        ? 'You’ll both start over with a new story.' : '';
    case 'block-builder':
      return state.cells.some(Boolean) ? 'This clears the picture for both of you.' : '';
    case 'music-lab':
      return state.notes.some(Boolean) ? 'This clears the tune for both of you.' : '';
    case 'draw-guess':
    case 'mirror-drawing':
      if (state.strokes.length) return 'This clears your drawing and swaps your roles.';
      return state.guess ? 'This clears your guesses and swaps your roles.' : '';
    case 'would-you-rather':
      return state.number > 1 || state.ownVote !== null || state.otherReady
        ? 'You’ll both start over with a new set of questions.' : '';
    case 'prompt-wheel':
      return state.spins ? 'This clears the last spin for both of you. Your labels stay the same.' : '';
    default:
      return state.lastMove ? 'This clears the current round for both of you.' : '';
  }
}

// These games produce a capture or match in playRoomMove.
const highlights = new Set(['checkers', 'mancala', 'tile-match', 'go-fish', 'color-links', 'feelings-bingo', 'wildwood-cards', 'ultimate-tic-tac-toe']);

export function promptTiming(game, frequency) {
  let three = 'Every 3 turns';
  let each = 'Every turn';
  let help = '';
  let warning = '';
  if (['block-builder', 'music-lab', 'vision-board', 'build-a-world'].includes(game)) {
    three = 'Every 3 changes';
    each = 'Every change';
    help = 'Changes by either player count.';
  } else if (game === 'draw-guess' || game === 'mirror-drawing') {
    three = 'Every 3 rounds';
    each = 'After each round';
  }
  if (game === 'prompt-wheel') {
    warning = 'The wheel uses its own prompts. This timing applies when you switch games.';
  } else if (frequency === 'highlight') {
    if (!game) help = 'Only games with captures or matches will show questions automatically.';
    else if (game === 'ultimate-tic-tac-toe') help = 'A question appears when either player wins a small board.';
    else if (!highlights.has(game)) warning = 'This game has no captures or matches. Try “' + three + '” instead.';
  }
  return { three, each, help, warning };
}
