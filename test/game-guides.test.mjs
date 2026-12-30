import assert from 'node:assert/strict';
import test from 'node:test';
import { ASSET_TYPES } from '../assets.mjs';
import { gameGuides } from '../game-guides.js';
import { GAME_IDS } from '../rules.mjs';

test('every playable game has a complete guide available to the room', () => {
  assert.ok(ASSET_TYPES.has('/game-guides.js'));
  assert.deepEqual(Object.keys(gameGuides).sort(), [...GAME_IDS].sort());

  for (const id of GAME_IDS) {
    const { goal, steps, end } = gameGuides[id];
    assert.match(goal, /\S/, id + ' needs a goal');
    assert.ok(Array.isArray(steps) && steps.length, id + ' needs steps');
    for (const step of steps) assert.match(step, /\S/, id + ' has an empty step');
    assert.match(end, /\S/, id + ' needs an ending');
  }
});
