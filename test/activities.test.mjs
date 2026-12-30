import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createGame, gameView, playMove } from '../rules.mjs';
import { libraries, sceneLabels, sceneLimit } from '../scene-library.js';
import { restartWarning } from '../room-guidance.js';

const art = readFileSync(new URL('../scene-art.svg', import.meta.url), 'utf8');
const symbols = new Set([...art.matchAll(/<symbol id="([^"]+)"/g)].map(m => m[1]));

for (const game of Object.keys(libraries)) {
  test(game + ' only accepts its own illustrations, valid sizes and bounded positions', () => {
    const state = createGame(game);
    const labels = sceneLabels(game);
    const add = { action: 'add', key: 'tent', x: 500, y: 0 };
    const invalid = [
      { key: '__proto__' }, { key: 'toString' }, { key: ['tent'] }, { key: 'unlisted' },
      { key: game === 'build-a-world' ? 'heart' : 'robot' }, { x: -1 }, { x: 1001 },
      { x: '9' }, { y: NaN }, { y: 2.5 }, { x: null }, { size: 3 }, { size: '1' },
      { action: 'remove', id: 0 }, { action: 'move', id: 0 }, { action: 'clear' },
    ];
    for (const bad of invalid) assert.equal(playMove(game, state, 0, { ...add, ...bad }), false);
    assert.deepEqual(state.pieces, []);
    let i = 0;
    for (const key of Object.keys(labels)) {
      assert.ok(symbols.has(key), key);
      assert.ok(playMove(game, state, i++ % 2, { ...add, key }));
    }
    while (state.pieces.length < sceneLimit) assert.ok(playMove(game, state, 1, add));
    assert.equal(playMove(game, state, 0, add), false);
    assert.ok(playMove(game, state, 0, { action: 'move', id: 0, x: 0, y: 1000, size: 2 }));
    assert.equal(state.pieces.at(-1).id, 0);
    for (const { id } of state.pieces.slice()) assert.ok(playMove(game, state, 1, { action: 'remove', id }));
    assert.equal(restartWarning(game, gameView(game, state, 0)), '');
  });
}

test('stories cover the five strengths without repeats, scoring or a profile', () => {
  const game = 'discover-your-strengths';
  const state = createGame(game);
  const all = new Set();
  const skills = new Set();
  const vote = choice => ({ action: 'vote', choice });
  for (const bad of [-1, 3, '0', true, [], {}, null, 'anything']) {
    assert.equal(playMove(game, state, 1, vote(bad)), false);
  }
  for (let i = 0; i < 12; i++) {
    const before = gameView(game, state, 1);
    assert.equal(before.options.length, 3);
    assert.ok(symbols.has(before.art));
    assert.equal(before.followUp, null);
    assert.ok(!all.has(before.scene));
    all.add(before.scene);
    assert.ok(playMove(game, state, 1, vote('pass')));
    assert.ok(playMove(game, state, 0, vote(i % 3)));
    const revealed = gameView(game, state, 1);
    assert.ok(revealed.followUp);
    assert.equal(revealed.winner, null);
    assert.equal(revealed.scores, undefined);
    revealed.skills.forEach(s => skills.add(s));
    assert.ok(playMove(game, state, 0, { action: 'next' }));
    assert.notEqual(gameView(game, state, 1).scene, before.scene);
  }
  assert.deepEqual([...skills].sort(), ['Creativity', 'Curiosity', 'Patience', 'Persistence', 'Teamwork']);
  assert.ok(playMove(game, state, 0, vote('pass')));
  assert.ok(playMove(game, state, 1, vote('pass')));
  assert.equal(gameView(game, state, 0).followUp, null);
  assert.ok(playMove(game, state, 1, { action: 'finish' }));
  assert.equal(state.winner, null);
  assert.ok(!playMove(game, state, 0, { action: 'next' }));
});

const wood = 'wildwood-cards';
function card(id, suit, rank) { return { id, suit, rank }; }

test('Wildwood validates special cards, turn ownership and legal matches before making any changes', () => {
  const state = {
    ...createGame(wood), suit: 'wave', pile: [card(0, 'wave', 4)],
    hands: [[card(1, null, 'rainbow'), card(2, 'sun', 4), card(3, 'leaf', 3)], [card(4, 'wave', 'hop')]],
  };
  const original = structuredClone(state);
  for (const bad of [
    { action: 'draw' }, { action: 'pass' }, { action: 'play', card: 1 },
    { action: 'play', card: 1, suit: 'unknown' }, { action: 'play', card: 2, suit: 'wave' },
    { action: 'play', card: 3 }, { action: 'play', card: 4 }, { action: 'play', card: '1' },
  ]) {
    assert.equal(playMove(wood, state, 0, bad), false);
    assert.deepEqual(state, original);
  }
  assert.equal(playMove(wood, state, 1, { action: 'play', card: 4 }), false);
  assert.ok(playMove(wood, state, 0, { action: 'play', card: 1, suit: 'wave' }));
  assert.ok(playMove(wood, state, 1, { action: 'play', card: 4 }));
  assert.equal(state.winner, 1);
  assert.equal(state.result, 'won');
  assert.equal(playMove(wood, state, 0, { action: 'play', card: 2 }), false);
});

test('Wildwood recycles the discard pile while preserving the Rainbow color, then handles consecutive passes', () => {
  const state = {
    ...createGame(wood), suit: 'bloom', stock: [], pile: [card(0, 'sun', 5), card(1, null, 'rainbow')],
    hands: [[card(2, 'wave', 3)], [card(3, 'leaf', 5)]],
  };
  assert.ok(gameView(wood, state, 0).canDraw);
  assert.ok(playMove(wood, state, 0, { action: 'draw' }));
  assert.equal(state.hands[0].at(-1).id, 0);
  assert.equal(state.pile.length, 1);
  assert.equal(state.suit, 'bloom');
  assert.equal(state.pile[0].rank, 'rainbow');
  assert.ok(gameView(wood, state, 1).empty);
  assert.ok(playMove(wood, state, 1, { action: 'draw' }));
  assert.equal(state.result, null);
  assert.ok(playMove(wood, state, 0, { action: 'draw' }));
  assert.equal(state.result, 'draw');
});
