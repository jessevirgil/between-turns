import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, gameView, playMove } from '../rules.mjs';

const game = 'ultimate-tic-tac-toe';
const play = (state, board, index) => playMove(game, state, state.turn, { board, index });
const lines = [[0,1,2], [3,4,5], [6,7,8], [0,3,6], [1,4,7], [2,5,8], [0,4,8], [2,4,6]];

test('either starting player can choose every open board on every turn', () => {
  for (const player of [0, 1]) {
    const initial = createGame(game, player);
    for (let first = 0; first < 9; first++) {
      const state = structuredClone(initial);
      assert.ok(play(state, 7, first));
      for (let board = 0; board < 9; board++) {
        const next = structuredClone(state);
        const index = (first + 1) % 9;
        assert.ok(play(next, board, index));
        assert.equal(next.boards[board][index], 1 - player);
        assert.deepEqual(next.lastMove, { board, index });
        assert.ok(play(next, (board + 3) % 9, (first + 2) % 9));
      }
    }
  }
});

test('invalid coordinates, occupied cells and out-of-turn moves never change the position', () => {
  const state = createGame(game);
  assert.ok(play(state, 2, 0));
  const saved = structuredClone(state);
  for (const bad of [-1, 9, 1.5, '0', NaN, {}, null, undefined]) {
    assert.equal(play(state, bad, 1), false);
    assert.equal(play(state, 5, bad), false);
  }
  assert.equal(play(state, 2, 0), false);
  assert.equal(playMove(game, state, 0, { board: 4, index: 4 }), false);
  assert.deepEqual(state, saved);
  const view = gameView(game, state, 0);
  view.boards[2][0] = null;
  view.owners[3] = 1;
  assert.deepEqual(state, saved);
});

test('all eight lines win at either scale, with no early win and no replay on claimed boards', () => {
  for (const player of [0, 1]) {
    for (const [lineIndex, outer] of lines.entries()) {
      const state = createGame(game, player);
      const others = state.boards.map((_, i) => i).filter(i => !outer.includes(i));
      let turns = 0;
      for (const [n, board] of outer.entries()) {
        const inner = lines[(lineIndex + n) % lines.length];
        for (const index of inner) {
          assert.equal(state.result, null);
          assert.ok(play(state, board, index));
          if (++turns < 9) {
            if (state.owners[board] !== null) {
              assert.equal(state.owners[board], player);
              assert.equal(state.lastMove.event, 'match');
              assert.equal(play(state, board, state.boards[board].indexOf(null)), false);
            }
            assert.ok(play(state, others[turns % others.length], Math.floor(turns / others.length)));
          }
        }
      }
      assert.equal(state.result, 'won');
      assert.equal(state.winner, player);
      assert.deepEqual(state.winning, outer);
      assert.equal(play(state, others[0], 8), false);
      assert.deepEqual(gameView(game, state, 0), gameView(game, state, 1));
    }
  }
});

test('nine tied boards never create a winning line and the 81st move ends the game', () => {
  const state = createGame(game);
  for (let board = 0; board < 9; board++) {
    for (const index of [0, 1, 2, 4, 3, 5, 7, 6, 8]) {
      assert.equal(state.result, null);
      assert.ok(play(state, board, index));
    }
    assert.equal(state.owners[board], 'draw');
    assert.equal(state.lastMove.event, undefined);
  }
  assert.equal(state.result, 'draw');
  assert.equal(state.winner, null);
  assert.deepEqual(state.winning, []);
});

test('a line on the very last square wins before the draw check', () => {
  const state = createGame(game);
  state.owners = [0, 1, 'draw', 1, 0, 'draw', 'draw', 1, null];
  state.boards[8] = [0, 1, 0, 1, 0, 1, 1, 0, null];
  assert.ok(play(state, 8, 8));
  assert.equal(state.winner, 0);
  assert.deepEqual(state.lastLine, [0, 4, 8]);
  assert.deepEqual(state.winning, [0, 4, 8]);
});
