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

test('Un validates special cards, turn ownership and legal matches before making any changes', () => {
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

test('Un recycles the discard pile while preserving the Wild color, then handles consecutive passes', () => {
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

test('Un deals seven private cards each and starts with a number from an original four-color deck', () => {
  const state = createGame(wood, 1);
  assert.deepEqual(state.hands.map(hand => hand.length), [7, 7]);
  assert.equal(typeof state.pile[0].rank, 'number');
  const deck = [...state.stock, ...state.hands.flat(), ...state.pile];
  assert.equal(new Set(deck.map(c => c.id)).size, deck.length);
  for (const suit of ['sun', 'bloom', 'wave', 'leaf']) {
    const ranks = new Set(deck.filter(c => c.suit === suit).map(c => c.rank));
    assert.deepEqual(ranks, new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 'hop', 'reverse', '+2']));
    assert.equal(deck.filter(c => c.suit === suit && c.rank === 'reverse').length, 2);
  }
  for (const rank of ['rainbow', '+4']) assert.equal(deck.filter(c => c.suit === null && c.rank === rank).length, 4);
  assert.equal(gameView(wood, state, 0).canDraw, false);
});

test('Un lets only the drawing player play an immediate match or pass, even after a reload', () => {
  const start = {
    ...createGame(wood), suit: 'sun', pile: [card(0, 'sun', 0)],
    hands: [[card(1, 'wave', 7)], [card(2, 'leaf', 8)]],
    stock: [card(3, 'bloom', 9), card(4, 'leaf', 0)],
  };
  assert.ok(playMove(wood, start, 0, { action: 'draw' }));
  const state = JSON.parse(JSON.stringify(start));
  assert.equal(state.turn, 0);
  const other = gameView(wood, state, 1);
  assert.deepEqual(other.lastMove, { kind: 'draw', player: 0 });
  assert.equal(other.canPass, false);
  assert.deepEqual(other.playable, []);
  const mine = gameView(wood, state, 0);
  assert.deepEqual(mine.playable, [4]);
  assert.equal(mine.canDraw, false);
  assert.equal(mine.canPass, true);
  assert.equal(playMove(wood, state, 1, { action: 'pass' }), false);
  assert.equal(playMove(wood, state, 0, { action: 'draw' }), false);
  assert.equal(playMove(wood, state, 0, { action: 'play', card: 1 }), false);
  assert.deepEqual(state, start);
  assert.ok(playMove(wood, state, 0, { action: 'pass' }));
  assert.equal(state.turn, 1);
  assert.equal(state.hands[0].length, 2);
  assert.equal(playMove(wood, state, 1, { action: 'pass' }), false);
  assert.ok(playMove(wood, state, 1, { action: 'draw' }));
  assert.equal(state.turn, 0);
  assert.equal(gameView(wood, state, 0).canPass, false);
  assert.ok(playMove(wood, start, 0, { action: 'play', card: 4 }));
  assert.equal(start.turn, 1);
  assert.equal(start.suit, 'leaf');
  assert.equal(start.hands[0].length, 1);
});

test('Un skips the recipient after +2, even across a refill, and only the sender can play again', () => {
  const state = {
    ...createGame(wood), suit: 'wave', stock: [card(8, 'leaf', 9)], pile: [card(0, 'wave', 'hop')],
    hands: [[card(1, 'sun', 'hop'), card(2, 'sun', '+2'), card(3, 'bloom', 4), card(5, 'bloom', '+2')], [card(4, 'leaf', '+2')]],
  };
  assert.ok(playMove(wood, state, 0, { action: 'play', card: 1 }));
  assert.equal(state.turn, 0);
  assert.equal(state.lastMove.turnEnded, true);
  assert.ok(playMove(wood, state, 0, { action: 'play', card: 2 }));
  assert.equal(state.turn, 0);
  assert.equal(state.hands[1].length, 3);
  assert.equal(state.lastMove.drawCount, 2);
  assert.deepEqual(state.pile, [card(2, 'sun', '+2')]);
  assert.equal(playMove(wood, state, 1, { action: 'play', card: 4 }), false);
  assert.ok(playMove(wood, state, 0, { action: 'play', card: 5 }));
  assert.equal(state.hands[1].length, 5);
  assert.equal(state.turn, 0);
  assert.equal(state.suit, 'bloom');
});

test('Un Reverse matches by color or action and returns play to the same player', () => {
  const state = {
    ...createGame(wood, 1), suit: 'wave', pile: [card(0, 'wave', 2)],
    hands: [[card(1, 'sun', 3)], [card(2, 'wave', 'reverse'), card(3, 'leaf', 'reverse'), card(4, 'leaf', 1), card(5, 'sun', 7)]],
  };
  assert.deepEqual(gameView(wood, state, 1).playable, [2]);
  assert.equal(playMove(wood, state, 1, { action: 'play', card: 2, suit: 'sun' }), false);
  for (const id of [2, 3]) {
    assert.ok(playMove(wood, state, 1, { action: 'play', card: id }));
    assert.equal(state.turn, 1);
    assert.equal(state.lastMove.turnEnded, true);
    assert.deepEqual(state.hands[0], [card(1, 'sun', 3)]);
  }
  assert.equal(state.suit, 'leaf');
  assert.ok(playMove(wood, state, 1, { action: 'play', card: 4 }));
  assert.equal(state.turn, 0);
});

test('Un Wild Draw Four requires a color, draws privately across a reshuffle and skips exactly one turn', () => {
  const state = {
    ...createGame(wood), suit: 'leaf', stock: [card(6, 'sun', 7)],
    pile: [card(0, 'sun', 4), card(1, 'wave', 3), card(2, 'leaf', 3)],
    hands: [[card(3, null, '+4'), card(4, 'leaf', 6), card(5, 'sun', 8)], [card(7, 'sun', 1)]],
  };
  const original = structuredClone(state);
  for (const suit of [undefined, null, '', 'purple', ['sun']]) {
    assert.equal(playMove(wood, state, 0, { action: 'play', card: 3, suit }), false);
    assert.deepEqual(state, original);
  }
  assert.ok(playMove(wood, state, 0, { action: 'play', card: 3, suit: 'sun' }));
  assert.deepEqual(state.pile, [card(3, null, '+4')]);
  assert.equal(state.suit, 'sun');
  assert.equal(state.turn, 0);
  assert.equal(state.hands[1].length, 5);
  const mine = gameView(wood, state, 0);
  assert.deepEqual(mine.playable, [5]);
  assert.equal(mine.otherCount, 5);
  assert.deepEqual(mine.lastMove, { kind: 'play', player: 0, event: 'match', turnEnded: true, drawCount: 4 });
  const other = gameView(wood, state, 1);
  assert.deepEqual(other.playable, []);
  assert.ok(!other.canPass && !other.canDraw);
  assert.equal(playMove(wood, state, 1, { action: 'play', card: 7 }), false);
  assert.ok(playMove(wood, state, 0, { action: 'play', card: 5 }));
  assert.equal(state.turn, 1);
  assert.ok(gameView(wood, state, 1).playable.includes(7));
});

test('Un can play a newly drawn +4, exhaust the stock and still pass play correctly', () => {
  const state = {
    ...createGame(wood), suit: 'sun', stock: [card(1, null, '+4')], pile: [card(0, 'sun', 9)],
    hands: [[card(2, 'leaf', 4)], [card(3, 'bloom', 5)]],
  };
  assert.ok(playMove(wood, state, 0, { action: 'draw' }));
  assert.ok(gameView(wood, state, 0).canPass);
  assert.ok(playMove(wood, state, 0, { action: 'play', card: 1, suit: 'bloom' }));
  assert.equal(state.lastMove.drawCount, 1);
  assert.equal(state.turn, 0);
  assert.ok(!gameView(wood, state, 0).canPass);
  assert.ok(gameView(wood, state, 0).empty);
  assert.ok(playMove(wood, state, 0, { action: 'draw' }));
  assert.equal(state.turn, 1);
  assert.equal(state.result, null);
});

test('Un ends immediately on a final Reverse or Wild Draw Four', () => {
  for (const last of [card(1, 'leaf', 'reverse'), card(1, null, '+4')]) {
    const state = {
      ...createGame(wood), suit: 'leaf', pile: [card(0, 'leaf', 4)],
      hands: [[last], [card(2, 'wave', 1)]],
    };
    const play = { action: 'play', card: 1, suit: last.suit === null ? 'wave' : undefined };
    assert.ok(playMove(wood, state, 0, play));
    assert.equal(state.winner, 0);
    assert.equal(state.hands[1].length, 1);
    assert.equal(playMove(wood, state, 1, { action: 'play', card: 2 }), false);
  }
});

test('Un still accepts a +1 left in an older saved hand and ends on the last card', () => {
  const state = {
    ...createGame(wood), suit: 'leaf', pile: [card(0, 'leaf', 4)], stock: [card(4, 'bloom', 6)],
    hands: [[card(1, 'leaf', 'grow'), card(2, 'leaf', '+2')], [card(3, 'wave', 1)]],
  };
  assert.ok(playMove(wood, state, 0, { action: 'play', card: 1 }));
  assert.equal(state.hands[1].length, 2);
  assert.ok(playMove(wood, state, 1, { action: 'draw' }));
  assert.ok(playMove(wood, state, 1, { action: 'pass' }));
  assert.ok(playMove(wood, state, 0, { action: 'play', card: 2 }));
  assert.equal(state.winner, 0);
  assert.equal(state.hands[1].length, 3);
});
