import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, gameView, GAME_IDS, playMove } from '../rules.mjs';
import { promptTiming, restartWarning } from '../room-guidance.js';

const stroke = { action: 'stroke', ink: 'blue', points: [10, 12, 50, 27] };

function firstMove(id, state) {
  switch (id) {
    case 'ultimate-tic-tac-toe': return { board: 4, index: 0 };
    case 'build-a-world': return { action: 'add', key: 'fox', x: 450, y: 400 };
    case 'vision-board': return { action: 'add', key: 'heart', x: 450, y: 400 };
    case 'discover-your-strengths': return { action: 'vote', choice: 'other' };
    case 'wildwood-cards': {
      const [card] = gameView(id, state, 0).playable;
      if (card === undefined) return { action: 'draw' };
      const wild = state.hands[0].find(c => c.id === card).rank === 'rainbow';
      return { action: 'play', card, suit: wild ? 'leaf' : undefined };
    }
    case 'checkers': return { from: 40, to: 33 };
    case 'dots-boxes': return { axis: 'horizontal', index: 0 };
    case 'meadow-trail': return { roll: true };
    case 'word-guess': return { letter: 'A' };
    case 'mystery-guest': return { action: 'clue' };
    case 'category-challenge': return { action: 'propose', text: state.letter + 'ird' };
    case 'picture-puzzle':
      // Leave a misplaced piece untouched so this move cannot solve the puzzle.
      return state.tiles[0] !== 0 ? { from: 1, to: 2 } : { from: 0, to: 1 };
    case 'block-builder': return { index: 0, color: 'forest' };
    case 'music-lab': return { index: 0, enabled: true };
    case 'go-fish': return { rank: state.hands[0][0] };
    case 'color-links':
      for (const card of state.hands[0]) {
        const trail = state.trails.findIndex(t => t.color === card.color || t.symbol === card.symbol);
        if (trail >= 0) return { action: 'link', card: card.id, trail };
      }
      return { action: 'draw' };
    case 'would-you-rather': return { action: 'vote', choice: 'pass' };
    case 'feelings-bingo': return { action: 'draw' };
    case 'tumble-tower': return { row: 2, column: 1 };
    case 'prompt-wheel': return { action: 'spin' };
    case 'mirror-drawing':
    case 'draw-guess': return stroke;
    default: return { index: 0 };
  }
}

test('both players get restart warnings only for unfinished progress in every game', () => {
  for (const id of GAME_IDS) {
    const state = createGame(id);
    const warnings = () => [0, 1].map(player => restartWarning(id, gameView(id, state, player)));
    assert.deepEqual(warnings(), ['', ''], id);
    assert.ok(playMove(id, state, id === 'mirror-drawing' ? 1 : 0, firstMove(id, state)), id);
    assert.ok(warnings().every(Boolean), id);
    for (const result of ['won', 'lost', 'draw']) {
      state.result = result;
      assert.deepEqual(warnings(), ['', ''], id);
    }
  }
});

test('erasing all work in a creative game removes the warning', () => {
  for (const [id, undo] of [
    ['draw-guess', { action: 'undo' }], ['mirror-drawing', { action: 'undo' }],
    ['block-builder', { index: 0, color: null }], ['music-lab', { index: 0, enabled: false }],
  ]) {
    const state = createGame(id);
    const player = id === 'mirror-drawing' ? 1 : 0;
    assert.ok(playMove(id, state, player, firstMove(id, state)), id);
    assert.ok(playMove(id, state, player, undo), id);
    assert.equal(restartWarning(id, gameView(id, state, 0)), '', id);
  }
});

test('passing leaves the other player a choice and skipping advances both', () => {
  const id = 'would-you-rather';
  const state = createGame(id);
  assert.ok(playMove(id, state, 0, { action: 'vote', choice: 'pass' }));
  assert.equal(gameView(id, state, 1).number, 1);
  assert.equal(gameView(id, state, 1).ownVote, null);
  assert.equal(gameView(id, state, 1).votes, null);
  assert.ok(playMove(id, state, 1, { action: 'skip' }));
  for (const player of [0, 1]) {
    const view = gameView(id, state, player);
    assert.equal(view.number, 2);
    assert.equal(view.ownVote, null);
  }
});

test('prompt timing reflects the events in the current game', () => {
  assert.equal(promptTiming(null, 'highlight').warning, '');
  const supported = GAME_IDS.filter(id => !promptTiming(id, 'highlight').warning);
  assert.deepEqual(supported.sort(), ['checkers', 'color-links', 'feelings-bingo', 'go-fish', 'mancala', 'tile-match', 'ultimate-tic-tac-toe', 'wildwood-cards']);
  assert.match(promptTiming('ultimate-tic-tac-toe', 'highlight').help, /wins a small board/);
  assert.match(promptTiming('tic-tac-toe', 'highlight').warning, /Every 3 turns/);
  assert.equal(promptTiming('block-builder', 'three-turns').three, 'Every 3 changes');
  assert.match(promptTiming('music-lab', 'highlight').warning, /Every 3 changes/);
  assert.equal(promptTiming('mirror-drawing', 'turn').each, 'After each round');
  assert.match(promptTiming('prompt-wheel', 'turn').warning, /switch games/);
});
