import assert from 'node:assert/strict';
import test from 'node:test';
import { localDatabase } from '../local-db.mjs';
import { createHandler } from '../rooms.mjs';
import { scheduledCleanup } from '../room-limits.mjs';
import { createGame, gameView, playMove } from '../rules.mjs';

function service(t) {
  const { DB, database } = localDatabase();
  t.after(() => database.close());
  let now = 1800000000000;
  const worker = () => createHandler(new Map(), () => now);
  const handle = worker();
  async function request(path, body, { token, address = '192.0.2.1', handler = handle, legacy = false } = {}) {
    const headers = { 'CF-Connecting-IP': address, 'Content-Type': 'application/json' };
    if (token) headers['X-Room-Token'] = token;
    if (path && !legacy) {
      const [, id, action = 'view'] = path.split('/');
      headers['X-Room-Id'] = id;
      path = '/' + action;
    }
    const response = await handler(new Request('https://test.invalid/api/rooms' + path, {
      method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
    }), { DB });
    return { status: response.status, headers: response.headers, ...await response.json() };
  }
  return { DB, database, request, worker, advance(ms) { now += ms; } };
}

async function pair(t, game) {
  const site = service(t);
  const { request } = site;
  const host = await request('', { game });
  assert.equal(host.status, 201);
  const path = '/' + host.id;
  const guest = await request(path + '/join', {});
  assert.equal(guest.status, 200);
  const seats = [host.token, guest.token];
  const version = guest.room.version;
  const post = (player, action, data = {}, base = version) =>
    request(path + '/' + action, { token: seats[player], version: base, ...data });
  const move = (player, move, base) => post(player, 'move', { move }, base);
  const view = async (player = 0) => (await request(path, undefined, { token: seats[player] })).room;
  return { ...site, post, move, view, path, version, seats };
}

test('a reserved seat can return after a disconnect, with the same private vote, until room expiry', async t => {
  const { request, advance, path, seats, view, move, version } = await pair(t, 'would-you-rather');
  const join = body => request(path + '/join', body);
  const keys = ['a'.repeat(64), 'b'.repeat(64)];
  for (const player of [0, 1]) {
    const registered = await join({ token: seats[player], rejoinKey: keys[player] });
    assert.equal(registered.canRejoin, true);
    assert.equal(registered.room.version, version);
    assert.ok(!JSON.stringify(registered).includes(keys[player]));
  }
  const vote = await move(1, { action: 'vote', choice: 'b' });
  // The other player can still rejoin during the original two-hour window.
  for (let i = 0; i < 3; i++) {
    advance(30 * 60 * 1000);
    const host = await view(0);
    assert.deepEqual(host.online, [true, false]);
    assert.equal(host.state.ownVote, null);
    assert.equal(host.state.votes, null);
    assert.equal(host.state.otherReady, true);
    assert.ok(!JSON.stringify(host).includes(keys[1]));
  }
  assert.equal((await join({})).status, 409);
  assert.equal((await join({ rejoinKey: 'c'.repeat(64) })).status, 409);
  const returned = await join({ rejoinKey: keys[1] });
  assert.equal(returned.token, seats[1]);
  assert.equal(returned.room.player, 1);
  assert.equal(returned.room.version, vote.room.version);
  assert.equal(returned.room.state.ownVote, 'b');
  assert.deepEqual((await view()).online, [true, true]);
  advance(30 * 60 * 1000);
  assert.equal((await join({ rejoinKey: keys[1] })).status, 410);
});

test('only join can use a recovery key and it cannot replace an existing tab’s other seat', async t => {
  const { request, path, seats, version } = await pair(t, 'tic-tac-toe');
  const join = body => request(path + '/join', body);
  const rejoinKey = '9'.repeat(64);
  await join({ token: seats[0], rejoinKey });
  const legacy = await join({ token: seats[1], rejoinKey });
  assert.equal(legacy.room.player, 1);
  assert.equal(legacy.canRejoin, false);
  assert.equal((await join({ rejoinKey })).room.player, 0);
  assert.equal((await request(path, undefined, { token: rejoinKey })).status, 403);
  assert.equal((await request(path + '/move', { rejoinKey, version, move: { index: 0 } })).status, 403);
  const replacement = '8'.repeat(64);
  assert.equal((await join({ token: seats[0], rejoinKey: replacement })).canRejoin, true);
  assert.equal((await join({ rejoinKey })).status, 409);
  assert.equal((await join({ rejoinKey: replacement })).room.player, 0);
});

test('duplicate opens by one guest claim a single seat, even when the join requests overlap', async t => {
  const { request } = service(t);
  const host = await request('', {});
  const join = body => request('/' + host.id + '/join', body);
  assert.equal((await join({ rejoinKey: 'bad' })).status, 400);
  assert.equal((await join({ token: 'unrecognized' })).status, 403);
  const rejoinKey = '7'.repeat(64);
  const [first, second] = await Promise.all([join({ rejoinKey }), join({ rejoinKey })]);
  for (const response of [first, second]) {
    assert.equal(response.status, 200);
    assert.equal(response.room.player, 1);
    assert.equal(response.room.version, 1);
    assert.equal(response.canRejoin, true);
  }
  assert.equal(first.token, second.token);
  assert.notEqual(first.token, host.token);
});

test('simultaneous votes both count and no vote is exposed until both players answer', async t => {
  const { move, view, post, version } = await pair(t, 'would-you-rather');
  const vote = choice => ({ action: 'vote', choice });
  const responses = await Promise.all([move(0, vote('a')), move(1, vote('b'))]);
  assert.deepEqual(responses.map(r => r.status), [200, 200]);
  const first = responses.find(r => r.room.version === version + 1).room;
  assert.equal(first.state.votes, null);
  assert.deepEqual((await view()).state.votes, ['a', 'b']);
  assert.equal((await move(0, vote('pass'))).status, 409);
  const next = await move(0, { action: 'next' }, version + 2);
  assert.equal(next.room.state.number, 2);
  assert.equal((await move(1, vote('a'))).status, 409);
  assert.equal((await view(1)).state.ownVote, null);
  const single = await move(0, vote('pass'), next.room.version);
  const hidden = await view(1);
  assert.equal(hidden.state.otherReady, true);
  assert.equal(hidden.state.votes, null);
  assert.equal(hidden.state.ownVote, null);
  const reset = await post(1, 'reset', {}, single.room.version);
  assert.equal((await move(1, vote('b'), single.room.version)).status, 409);
  assert.equal(reset.room.state.ownVote, null);
});

for (const [game, field, edit, value] of [
  ['block-builder', 'cells', index => ({ index, color: 'forest' }), 'forest'],
  ['music-lab', 'notes', index => ({ index, enabled: true }), true],
]) {
  test(game + ' merges different cells, protects changed cells and refuses old rounds', async t => {
    const { move, view, post } = await pair(t, game);
    const edits = await Promise.all([move(0, edit(1)), move(1, edit(2))]);
    assert.deepEqual(edits.map(x => x.status), [200, 200]);
    assert.deepEqual((await view()).state[field].slice(1, 3), [value, value]);
    const erase = game === 'block-builder' ? { index: 1, color: null } : { index: 1, enabled: false };
    assert.equal((await move(1, erase)).status, 409);
    assert.equal((await post(1, 'reset')).status, 409);
    assert.equal((await post(1, 'switch', { game: 'tic-tac-toe' })).status, 409);
    const latest = await view();
    const reset = await post(0, 'reset', {}, latest.version);
    assert.ok(reset.room.round > latest.round);
    assert.equal((await move(1, edit(9), latest.version)).status, 409);
    assert.ok(!(await view()).state[field].some(Boolean));
    const switched = await post(0, 'switch', { game: 'tic-tac-toe' }, reset.room.version);
    assert.equal(switched.room.game, 'tic-tac-toe');
    assert.equal((await move(0, edit(3), reset.room.version)).status, 409);
  });
}

test('drawing and guessing can cross in either order without revealing the word', async t => {
  const { move, view, version } = await pair(t, 'draw-guess');
  const stroke = { action: 'stroke', points: [23, 50, 200, 400], ink: 'blue' };
  const wrong = { action: 'guess', text: 'a submarine' };
  assert.equal((await move(0, stroke)).status, 200);
  assert.equal((await move(1, wrong)).status, 200);
  assert.equal((await view(1)).state.word, null);
  assert.equal((await move(1, wrong, version + 2)).status, 200);
  assert.equal((await move(0, stroke, version + 2)).room.state.strokes.length, 2);
  assert.equal((await move(0, stroke, version + 2)).status, 409);
  const current = await view();
  const correct = await move(1, { action: 'guess', text: current.state.word }, current.version);
  assert.equal(correct.room.state.result, 'won');
  assert.equal((await move(0, stroke, current.version)).status, 409);
});

test('Draw & Guess accepts articles, punctuation and aliases without partial matches', () => {
  for (const [word, text, won] of [[2, 'A kite!', true], [0, 'an umbrella', true],
    [6, 'the bike', true], [8, 'deep breath', true], [15, 'cozy reading spot', true],
    [2, 'a kitesurfing lesson', false]]) {
    const state = { ...createGame('draw-guess'), word };
    assert.ok(playMove('draw-guess', state, 1, { action: 'guess', text }));
    assert.equal(gameView('draw-guess', state, 1).result === 'won', won, text);
  }
});

test('turn order, reserved seats and prompt conflicts survive simultaneous actions', async t => {
  const { move, post, request, path, view, seats, version } = await pair(t, 'tic-tac-toe');
  const save = { action: 'save', deck: 'check-in', frequency: 'turn' };
  assert.equal((await request(path + '/join', {})).status, 409);
  assert.equal((await request(path + '/join', { token: seats[1] })).room.player, 1);
  assert.equal((await move(1, { index: 1 })).status, 409);
  assert.equal((await post(0, 'prompt', save)).status, 200);
  const result = await move(0, { index: 0 });
  assert.ok(result.room.prompts.question);
  assert.equal((await post(1, 'prompt', { action: 'skip' }, version + 1)).status, 409);
  assert.equal((await post(1, 'prompt', { ...save, deck: 'off' })).status, 403);
  assert.equal((await move(1, { index: 1 })).status, 409);
  assert.equal((await post(1, 'prompt', { action: 'skip' }, result.room.version)).status, 200);
  assert.equal((await move(1, { index: 1 }, result.room.version)).status, 200);
  const off = await post(0, 'prompt', { ...save, deck: 'off' }, result.room.version);
  assert.equal(off.status, 200);
  assert.equal((await view(0)).prompts.deck, 'off');
  assert.deepEqual((await view(1)).prompts, { question: null });
});

test('independent wheel edits merge and the same label cannot silently be overwritten', async t => {
  const { move, post, view } = await pair(t, 'prompt-wheel');
  const initial = (await view()).state.labels;
  const change = (index, label) => ({ action: 'customize', edits: [{ index, previous: initial[index], label }] });
  const [a, b] = await Promise.all([move(0, change(0, 'Blue')), move(1, change(1, 'Red'))]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal((await move(1, change(0, 'Green'))).status, 409);
  const edited = await view();
  assert.equal((await move(1, change(0, 'Green'), edited.version)).status, 409);
  const switched = await post(0, 'switch', { game: 'block-builder' }, edited.version);
  const returned = await post(0, 'switch', { game: 'prompt-wheel' }, switched.room.version);
  assert.deepEqual(returned.room.state.labels, ['Blue', 'Red', ...initial.slice(2)]);
});

test('room creation limit is shared across workers and leaves joining and games available', async t => {
  const { request, worker, advance, database } = service(t);
  const other = worker();
  const results = await Promise.all(Array.from({ length: 13 }, (_, i) =>
    request('', { game: 'tic-tac-toe' }, { handler: i % 2 ? other : undefined })));
  assert.equal(results.filter(r => r.status === 201).length, 12);
  assert.equal(results.find(r => r.status === 429).headers.get('Retry-After'), '60');
  assert.equal(database.prepare('SELECT count(*) AS total FROM rooms').get().total, 12);
  const host = results.find(r => r.status === 201);
  const guest = await request('/' + host.id + '/join', {});
  const turn = await request('/' + host.id + '/move', { token: host.token, version: guest.room.version, move: { index: 0 } });
  assert.equal(turn.status, 200);
  assert.equal((await request('', {}, { address: '192.0.2.2' })).status, 201);
  advance(60_000);
  assert.equal((await request('', {})).status, 201);
  assert.equal(database.prepare('SELECT count(*) AS total FROM room_creation_limits').get().total, 1);
});

test('polling removes expired data in batches without waiting for another room creation', async t => {
  const { database, request, advance, path, seats } = await pair(t, 'block-builder');
  for (let i = 0; i < 105; i++) database.prepare('INSERT INTO rooms VALUES (?,0,0,?)').run('old' + i, '{}');
  const count = () => database.prepare('SELECT count(*) AS total FROM rooms').get().total;
  advance(60_000);
  assert.equal((await request(path, undefined, { token: seats[0] })).status, 200);
  assert.equal(count(), 6);
  advance(1000);
  assert.equal((await request(path, undefined, { token: seats[1] })).status, 200);
  assert.equal(count(), 1);
  advance(7200001);
  assert.equal((await request(path, undefined, { token: seats[0] })).status, 410);
  assert.equal(count(), 0);
});

test('rooms from before the update keep their seats and board while adopting edit tracking', async t => {
  const { database, move, view, path, version } = await pair(t, 'block-builder');
  const id = path.slice(1);
  const old = JSON.parse(database.prepare('SELECT payload FROM rooms WHERE id = ?').get(id).payload);
  delete old.revisions;
  delete old.round;
  old.state.cells[0] = 'mint';
  database.prepare('UPDATE rooms SET payload = ? WHERE id = ?').run(JSON.stringify(old), id);
  assert.equal((await move(0, { index: 1, color: 'peach' }, version - 1)).status, 409);
  assert.equal((await move(0, { index: 1, color: 'peach' })).status, 200);
  assert.equal((await move(1, { index: 2, color: 'sky' })).status, 200);
  const updated = await view(1);
  assert.equal(updated.player, 1);
  assert.deepEqual(updated.state.cells.slice(0, 3), ['mint', 'peach', 'sky']);
});

test('puzzle swaps can overlap in time only if they touch different tiles', async t => {
  const { move, view } = await pair(t, 'picture-puzzle');
  const { tiles } = (await view()).state;
  const misplaced = tiles.findIndex((tile, index) => tile !== index);
  const [a, b, c, d, e] = tiles.map((_, i) => i).filter(i => i !== misplaced);
  assert.equal((await move(0, { from: a, to: b })).status, 200);
  assert.equal((await move(1, { from: c, to: d })).status, 200);
  assert.equal((await move(1, { from: e, to: a })).status, 409);
  const updated = (await view()).state.tiles;
  assert.deepEqual([updated[a], updated[b], updated[c], updated[d]], [tiles[b], tiles[a], tiles[d], tiles[c]]);
});

for (const [game, key, second] of [['build-a-world', 'dragon', 'tree'], ['vision-board', 'art', 'heart']]) {
  test(game + ' allows simultaneous placements and disjoint edits, but protects a moved or replaced object', async t => {
    const { view, move } = await pair(t, game);
    const action = { action: 'add', key, x: 120, y: 240 };
    const both = await Promise.all([move(0, action), move(1, { ...action, key: second })]);
    assert.deepEqual(both.map(r => r.status), [200, 200]);
    const { state, version } = await view();
    assert.equal(state.pieces.length, 2);
    assert.deepEqual(state.pieces, (await view(1)).state.pieces);
    const change = { action: 'move', id: 0, x: 820, y: 810, size: 2 };
    const other = { ...change, id: 1, x: 520 };
    assert.equal((await move(1, change, version)).status, 200);
    assert.equal((await move(0, other, version)).status, 200);
    assert.equal((await move(0, { ...change, x: 14 }, version)).status, 409);
    const moved = await view(1);
    assert.deepEqual(moved.state.pieces.map(p => [p.x, p.size]), [[820, 2], [520, 2]]);
    const removed = await move(0, { action: 'remove', id: 0 }, moved.version);
    const added = await move(1, action, removed.room.version);
    assert.equal(added.room.state.pieces.at(-1).id, 0);
    assert.equal((await move(0, change, moved.version)).status, 409);
    assert.equal((await view()).state.pieces.at(-1).x, 120);
  });

  test(game + ' survives a rejoin and switching, and a reset only clears that board', async t => {
    const { request, path, seats, post, move, view, advance } = await pair(t, game);
    const rejoinKey = 'f'.repeat(64);
    await request(path + '/join', { token: seats[1], rejoinKey });
    const placed = await move(0, { action: 'add', key, x: 200, y: 690, size: 0 });
    advance(31_000);
    await request(path + '/join', { token: seats[0] });
    const joined = await request(path + '/join', { rejoinKey });
    assert.equal(joined.token, seats[1]);
    assert.deepEqual(joined.room.state, placed.room.state);
    const other = game === 'vision-board' ? 'build-a-world' : 'vision-board';
    const switched = await post(1, 'switch', { game: other }, joined.room.version);
    assert.equal(switched.room.id, joined.room.id);
    assert.equal(switched.room.scenes, undefined);
    const different = await move(1, { action: 'add', key: 'mountain', x: 0, y: 1000 }, switched.room.version);
    const back = await post(0, 'switch', { game }, different.room.version);
    assert.deepEqual(back.room.state, placed.room.state);
    assert.equal((await move(1, { action: 'remove', id: 0 }, placed.room.version)).status, 409);
    const reset = await post(0, 'reset', {}, back.room.version);
    assert.deepEqual(reset.room.state.pieces, []);
    const restored = await post(0, 'switch', { game: other }, reset.room.version);
    assert.deepEqual(restored.room.state, different.room.state);
    await post(0, 'switch', { game }, restored.room.version);
    assert.deepEqual((await view(1)).state.pieces, []);
  });
}

test('a story choice stays private on reconnect and simultaneous choices reveal only once', async t => {
  const { path, request, seats, move, view, version } = await pair(t, 'discover-your-strengths');
  const rejoinKey = '3'.repeat(64);
  await request(path + '/join', { token: seats[0], rejoinKey });
  const vote = { action: 'vote', choice: 'other' };
  await move(0, vote);
  const self = await request(path + '/join', { rejoinKey });
  assert.equal(self.room.state.ownVote, 'other');
  const waiting = await view(1);
  assert.equal(waiting.state.otherReady, true);
  for (const field of ['ownVote', 'lastMove', 'votes', 'skills', 'followUp']) assert.equal(waiting.state[field], null);
  assert.ok(!JSON.stringify(waiting.state).includes('"other"'));
  assert.equal((await move(1, { action: 'next' }, waiting.version)).status, 409);
  assert.equal((await move(0, vote, waiting.version)).status, 409);
  const revealed = await move(1, { action: 'vote', choice: 0 }, version);
  assert.deepEqual(revealed.room.state.votes, ['other', 0]);
  assert.deepEqual(revealed.room.state, (await view(1)).state);
  assert.ok(revealed.room.state.followUp);
  const next = await move(1, { action: 'next' }, revealed.room.version);
  assert.notEqual(self.room.state.scene, next.room.state.scene);
  assert.equal((await move(0, vote, revealed.room.version)).status, 409);
  const votes = await Promise.all([move(0, vote, next.room.version), move(1, { action: 'vote', choice: 'pass' }, next.room.version)]);
  assert.deepEqual(votes.map(r => r.status), [200, 200]);
  assert.deepEqual((await view()).state.votes, ['other', 'pass']);
});

test('Un keeps hands and draw order private on both devices and after reconnect', async t => {
  const { path, request, view, move, seats } = await pair(t, 'wildwood-cards');
  const host = await view(0);
  const guest = await view(1);
  for (const { state } of [host, guest]) {
    assert.deepEqual(Object.keys(state).sort(),
      ['canDraw', 'canPass', 'empty', 'hand', 'lastMove', 'otherCount', 'playable', 'result', 'suit', 'top', 'turn', 'winner']);
    assert.equal(state.otherCount, 7);
    assert.equal(state.hand.length, 7);
  }
  assert.equal(guest.state.playable.length, 0);
  assert.equal((await move(1, { action: 'draw' })).status, 409);
  assert.equal((await move(0, { action: 'play', card: guest.state.hand[0].id })).status, 409);
  const [card] = host.state.playable;
  const wild = host.state.hand.find(c => c.id === card)?.suit === null;
  const result = await move(0, card == null ? { action: 'draw' } : { action: 'play', card, suit: wild ? 'wave' : undefined });
  assert.equal(result.status, 200);
  const rejoinKey = '1'.repeat(64);
  await request(path + '/join', { token: seats[1], rejoinKey });
  const restored = await request(path + '/join', { rejoinKey });
  assert.deepEqual(restored.room.state, (await view(1)).state);
  assert.deepEqual(restored.room.state.top, result.room.state.top);
  assert.equal(restored.room.state.otherCount, result.room.state.hand.length);
  assert.ok(restored.room.state.hand.every(c => !result.room.state.hand.some(other => c.id === other.id)));
});

test('Un resolves a draw and skip once, even if the previous request is retried, and counts only played turns for prompts', async t => {
  const { database, path, view, post, move } = await pair(t, 'wildwood-cards');
  const id = path.slice(1);
  const room = JSON.parse(database.prepare('SELECT payload FROM rooms WHERE id = ?').get(id).payload);
  const deck = [...room.state.stock, ...room.state.pile, ...room.state.hands.flat()];
  const deal = (suit, rank) => deck.splice(deck.findIndex(c => c.suit === suit && c.rank === rank), 1)[0];
  const hand = [deal('sun', 'reverse'), deal('sun', '+2'), deal(null, '+4'), deal('leaf', 5)];
  const other = [deal(null, '+4'), deal('sun', '+2')];
  Object.assign(room.state, { suit: 'sun', pile: [deal('sun', 7)], hands: [hand, other], stock: deck });
  database.prepare('UPDATE rooms SET payload = ? WHERE id = ?').run(JSON.stringify(room), id);
  let { room: current } = await post(0, 'prompt', { action: 'save', deck: 'check-in', frequency: 'three-turns' });
  for (const [i, count] of [2, 4, 8].entries()) {
    const card = hand[i];
    const play = { action: 'play', card: card.id, suit: card.suit === null ? 'leaf' : undefined };
    const next = await move(0, play, current.version);
    assert.equal(next.status, 200);
    assert.equal(next.room.state.turn, 0);
    assert.equal(next.room.state.otherCount, count);
    assert.equal(Boolean(next.room.prompts.question), i === 2);
    assert.equal((await move(0, play, current.version)).status, 409);
    assert.equal((await move(1, { action: 'play', card: other[0].id, suit: 'sun' }, next.room.version)).status, 409);
    assert.equal((await view(1)).state.hand.length, count);
    assert.deepEqual((await view()).state, next.room.state);
    current = next.room;
  }
  const last = { action: 'play', card: hand[3].id };
  assert.equal((await move(0, last, current.version - 1)).status, 409);
  assert.equal((await move(0, last, current.version)).room.state.winner, 0);
});

const minute = 60_000;
const twoHours = 120 * minute;

test('joining, polling, reconnecting, a same-game switch and rejected moves never keep an idle room alive', async t => {
  const { request, database, advance } = service(t);
  const { token, id, room } = await request('', { game: 'tic-tac-toe' });
  const path = '/' + id;
  const read = () => request(path, undefined, { token });
  assert.equal(room.remainingMs, twoHours);
  const deadline = () => database.prepare('SELECT expires_at FROM rooms WHERE id = ?').get(id)?.expires_at;
  const original = deadline();
  advance(90 * minute);
  const guest = await request(path + '/join', { rejoinKey: '7'.repeat(64) });
  assert.equal(guest.room.remainingMs, 30 * minute);
  const version = guest.room.version;
  for (let i = 0; i < 29; i++) {
    advance(minute);
    assert.equal((await read()).room.remainingMs, (29 - i) * minute);
    await request(path + '/join', { rejoinKey: '7'.repeat(64) });
    assert.equal(deadline(), original);
  }
  const post = (action, body) => request(path + '/' + action, { version, token, ...body });
  assert.equal((await post('switch', { game: 'tic-tac-toe' })).status, 200);
  assert.equal((await post('prompt', { action: 'save', deck: 'off', frequency: 'turn' })).status, 200);
  assert.equal((await post('move', { move: { index: -1 } })).status, 409);
  assert.equal((await post('keep-open', { token: guest.token })).status, 403);
  assert.equal(deadline(), original);
  advance(minute);
  assert.equal((await post('keep-open')).status, 410);
  assert.equal(deadline(), undefined);
  assert.equal((await read()).status, 404);
});

test('real actions extend the idle window and host extensions stop at four hours', async t => {
  const { post, move, view, version, advance, request, path, seats } = await pair(t, 'tic-tac-toe');
  advance(60 * minute);
  await view(1);
  const first = await move(0, { index: 0 });
  assert.equal(first.room.remainingMs, twoHours);
  assert.equal(first.room.atLifetimeLimit, false);
  advance(59 * minute);
  const show = await post(0, 'prompt', { action: 'share', question: 'One small thing?' }, first.room.version);
  assert.equal(show.room.remainingMs, twoHours);
  advance(111 * minute);
  const extending = await post(0, 'keep-open', {}, show.room.version);
  assert.equal(extending.room.atLifetimeLimit, true);
  assert.equal(extending.room.remainingMs, 10 * minute);
  assert.equal(extending.room.round, first.room.round);
  assert.equal(extending.room.boardVersion, first.room.boardVersion);
  assert.deepEqual(extending.room.state.board, first.room.state.board);
  assert.equal(extending.room.prompts.question, 'One small thing?');
  advance(10 * minute - 1);
  assert.equal((await post(0, 'keep-open', {}, version)).room.remainingMs, 1);
  assert.equal((await move(1, { index: 1 }, extending.room.version)).room.remainingMs, 1);
  advance(1);
  assert.equal((await request(path + '/join', { token: seats[0] })).status, 410);
});

test('room closure removes active and parked games, prompts and both seats even when the guest is offline', async t => {
  const { post, request, database, move, advance, path, seats } = await pair(t, 'build-a-world');
  const keys = ['d'.repeat(64), 'e'.repeat(64)];
  for (const [i, token] of seats.entries()) await request(path + '/join', { token, rejoinKey: keys[i] });
  const placed = await move(0, { action: 'add', key: 'fox', x: 450, y: 400 });
  const draw = await post(0, 'switch', { game: 'draw-guess' }, placed.room.version);
  assert.ok(draw.room);
  await post(0, 'prompt', { action: 'share', question: 'Test marker?' }, draw.room.version);
  const raw = () => database.prepare('SELECT payload FROM rooms WHERE id = ?').get(path.slice(1))?.payload;
  assert.match(raw(), /Test marker/);
  assert.ok(JSON.parse(raw()).scenes['build-a-world'].pieces.length);
  assert.equal((await request(path + '/end', { rejoinKey: keys[0] })).status, 403);
  assert.equal((await post(1, 'end', { player: 0 })).status, 403);
  assert.equal((await request(path + '/end', {})).status, 403);
  advance(minute);
  const ended = await post(0, 'end');
  assert.equal(ended.ended, true);
  assert.equal(raw(), undefined);
  for (const [i, token] of seats.entries()) {
    assert.equal((await request(path, undefined, { token })).status, 404);
    assert.equal((await request(path + '/join', { rejoinKey: keys[i] })).status, 404);
    assert.equal((await post(i, 'move', { move: { index: 0 } })).status, 404);
  }
  assert.equal((await request(path + '/join', {})).status, 404);
  const next = await request('', {});
  assert.notEqual(next.id, path.slice(1));
  assert.equal(next.room.players, 1);
  assert.equal(next.room.state, null);
  assert.deepEqual(next.room.prompts, { deck: 'off', frequency: 'three-turns', question: null });
});

test('a move paused before its conditional write cannot revive a room ended by the host', async t => {
  const { DB, database, post, move } = await pair(t, 'block-builder');
  const prepare = DB.prepare;
  const paused = Promise.withResolvers();
  const resume = Promise.withResolvers();
  DB.prepare = sql => {
    const statement = prepare(sql);
    if (!sql.startsWith('UPDATE rooms')) return statement;
    return { bind: (...args) => ({ async run() {
      paused.resolve();
      await resume.promise;
      return statement.bind(...args).run();
    } }) };
  };
  const pending = move(1, { index: 1, color: 'mint' });
  await paused.promise;
  assert.equal((await post(0, 'end')).ended, true);
  resume.resolve();
  assert.equal((await pending).status, 404);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM rooms').get().n, 0);
});

test('the host shares one custom question, guests can only pass, and the room keeps no past questions', async t => {
  const { database, post, view, request, path, seats, version } = await pair(t, null);
  const raw = () => database.prepare('SELECT payload FROM rooms').get().payload;
  const question = 'Public sample?';
  const share = { action: 'share', question };
  const legacy = { action: 'save', deck: 'custom', frequency: 'turn', custom: ['Other sample?'] };
  for (const data of [legacy, { ...share, custom: legacy.custom }, { ...share, question: ['x'] },
    { ...share, question: 'two\nlines' }, { ...share, question: 'x'.repeat(161) }, { ...share, question: '  ' }]) {
    assert.equal((await post(0, 'prompt', data)).status, 400);
  }
  for (const data of [share, { action: 'draw' }, { action: 'save', deck: 'check-in', frequency: 'turn' }]) {
    assert.equal((await post(1, 'prompt', data)).status, 403);
  }
  const result = await post(0, 'prompt', share);
  assert.equal(result.status, 200);
  assert.deepEqual((await view(1)).prompts, { question });
  assert.deepEqual(JSON.parse(raw()).prompts, { deck: 'custom', question });
  assert.equal((await post(0, 'prompt', { action: 'draw' }, result.room.version)).status, 400);
  const changed = await post(0, 'switch', { game: 'tic-tac-toe' }, result.room.version);
  const joined = await request(path + '/join', { token: seats[1] });
  assert.deepEqual(joined.room.prompts, { question });
  assert.equal((await post(1, 'prompt', { action: 'skip' }, version)).status, 409);
  const replaced = await post(0, 'prompt', { action: 'share', question: 'Another sample?' }, changed.room.version);
  assert.ok(!raw().includes(question));
  const skipped = await post(1, 'prompt', { action: 'skip' }, replaced.room.version);
  assert.deepEqual(skipped.room.prompts, { question: null });
  assert.doesNotMatch(raw(), /sample\?/);
  assert.equal((await post(0, 'prompt', share, replaced.room.version)).status, 409);
  const off = await post(0, 'prompt', { action: 'save', deck: 'off', frequency: 'turn' }, skipped.room.version);
  assert.equal(off.status, 200);
  assert.equal(JSON.parse(raw()).prompts, null);
  assert.deepEqual((await view(1)).prompts, { question: null });
});

test('older rooms lose private lists even when off and gain a fixed cap without an idle extension', async t => {
  for (const deck of ['off', 'custom', 'check-in']) {
    const { database, path, advance, view, post, request } = await pair(t, 'word-guess');
    const record = () => database.prepare('SELECT payload, expires_at FROM rooms WHERE id = ?').get(path.slice(1));
    const old = JSON.parse(record().payload);
    const original = record().expires_at;
    delete old.hardExpiresAt;
    const question = deck === 'custom' ? 'Already shared?' : null;
    old.prompts = { deck, frequency: 'turn', turns: 0, custom: ['Legacy private marker', question], question };
    database.prepare('UPDATE rooms SET payload = ? WHERE id = ?').run(JSON.stringify(old), path.slice(1));
    advance(minute);
    const guest = await view(1);
    assert.deepEqual(guest.prompts, { question });
    const previous = (await request(path, undefined, { token: old.seats[1].token, legacy: true })).room;
    assert.deepEqual(previous.prompts.custom, []);
    assert.equal(previous.prompts.question, question);
    assert.doesNotMatch(JSON.stringify(previous), /Legacy private marker/);
    assert.equal(record().expires_at, original);
    assert.doesNotMatch(record().payload, /Legacy private marker/);
    assert.equal(JSON.parse(record().payload).hardExpiresAt, original + twoHours);
    advance(90 * minute);
    await post(0, 'keep-open');
    assert.equal(JSON.parse(record().payload).hardExpiresAt, original + twoHours);
    assert.ok(!JSON.stringify(await view(0)).includes('Legacy private marker'));
  }
});

test('internal cleanup drains multiple batches with no fetch requests and leaves live data untouched', async t => {
  const { DB, database } = service(t);
  const expired = Date.now() - 5;
  const live = Date.now() + twoHours;
  const insertRoom = database.prepare('INSERT INTO rooms VALUES (?,0,?,?)');
  const insertLimit = database.prepare('INSERT INTO room_creation_limits VALUES (?,?,1)');
  for (let n = 0; n < 235; n++) {
    insertRoom.run('expired' + n, expired, '{}');
    insertLimit.run('expired' + n, expired);
  }
  insertRoom.run('live', live, '{}');
  insertLimit.run('live', live);
  let attempts = 0;
  const batch = DB.batch;
  DB.batch = statements => {
    if (++attempts === 1) throw new Error('Synthetic sensitive database value');
    return batch(statements);
  };
  await assert.rejects(scheduledCleanup(null, { DB }), { message: 'Room cleanup failed.' });
  await scheduledCleanup(null, { DB });
  assert.equal(attempts, 4);
  assert.deepEqual(database.prepare('SELECT id FROM rooms').all().map(row => row.id), ['live']);
  assert.deepEqual(database.prepare('SELECT bucket FROM room_creation_limits').all().map(row => row.bucket), ['live']);
});

test('request paths, headers, generic errors and logs keep session details private even on database failure', async t => {
  const { DB, database, worker, request, advance } = service(t);
  const messages = [];
  for (const method of ['error', 'warn', 'log']) t.mock.method(console, method, (...args) => messages.push(args));
  const ip = '192.0.2.33';
  const marker = 'SYNTHETIC-TEXT-273';
  const { id, token } = await request('', {}, { address: ip });
  const handle = worker();
  const post = (action, body, origin = 'https://test.invalid') => handle(new Request('https://test.invalid/api/rooms/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Room-Id': id, Origin: origin },
    body: JSON.stringify({ version: 0, token, ...body }),
  }), { DB });
  const limits = database.prepare('SELECT * FROM room_creation_limits').all();
  assert.equal(limits.length, 1);
  assert.ok(!JSON.stringify(limits).includes(ip));
  assert.equal(limits[0].expires_at, 1800000000000 + minute);
  const payload = { action: 'share', question: marker };
  const result = await post('prompt', payload);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.equal(result.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(result.headers.get('Set-Cookie'), null);
  assert.equal((await post('end', {}, 'https://external.invalid')).status, 403);
  assert.equal((await post('prompt', { ...payload, version: 1, token: 'wrong' })).status, 403);
  const prepare = DB.prepare;
  DB.prepare = () => { throw new Error([marker, token, ip, id].join(' ')); };
  advance(minute);
  const failed = await post('prompt', payload);
  assert.equal(failed.status, 500);
  const reason = await failed.text();
  DB.prepare = prepare;
  advance(twoHours);
  assert.equal((await post('end', {})).status, 410);
  assert.ok(messages.length > 0);
  for (const value of [marker, token, ip, id]) assert.ok(!JSON.stringify([messages, reason]).includes(value));
  assert.deepEqual(messages, [['Room request failed.'], ['Room cleanup failed. Will retry on a later request.']]);
  assert.equal((await post('purge', {})).status, 404);
});

test('opening an invite without joining cannot read the board or reserve a seat', async t => {
  const { request, advance, database } = service(t);
  const { id } = await request('', { game: 'block-builder' });
  const path = '/' + id + '/join';
  advance(minute);
  const resume = await request(path, { resumeOnly: true, rejoinKey: '1'.repeat(64) });
  assert.equal(resume.needsJoin, true);
  assert.equal(resume.token, undefined);
  assert.equal(resume.room, undefined);
  const row = database.prepare('SELECT payload,revision FROM rooms').get();
  assert.equal(JSON.parse(row.payload).seats[1], null);
  assert.equal(row.revision, 0);
  const guest = await request(path, { rejoinKey: '2'.repeat(64) });
  assert.equal(guest.room.player, 1);
  assert.equal(guest.room.remainingMs, twoHours - minute);
});

test('idle checks resume cleanup promptly after a failed batch', async t => {
  const { DB, database, advance, view } = await pair(t, null);
  t.mock.method(console, 'error', () => {});
  database.prepare('INSERT INTO rooms VALUES (?,0,0,?)').run('expired', '{}');
  const batch = DB.batch;
  DB.batch = () => { throw new Error('test'); };
  advance(minute);
  assert.ok(await view());
  DB.batch = batch;
  advance(1000);
  assert.ok(await view());
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM rooms').get().n, 1);
});

test('a late heartbeat from a previous deployment cannot supersede the absolute deadline', async t => {
  const { database, path, view, advance, request, seats } = await pair(t, 'tile-match');
  const id = path.slice(1);
  const record = () => database.prepare('SELECT * FROM rooms WHERE id = ?').get(id);
  const cap = JSON.parse(record().payload).hardExpiresAt;
  const latePing = () => database.prepare('UPDATE rooms SET expires_at = ?, revision = revision + 1 WHERE id = ?')
    .run(cap + twoHours, id);
  latePing();
  advance(twoHours * 2 - minute);
  const host = await view();
  assert.equal(host.remainingMs, minute);
  assert.equal(host.atLifetimeLimit, true);
  assert.equal(record().expires_at, cap);
  latePing();
  advance(minute);
  assert.equal((await request(path, undefined, { token: seats[0] })).status, 410);
  assert.equal(record(), undefined);
});

test('automatically hiding mismatched tiles never counts as player activity', async t => {
  const { database, path, view, move, advance } = await pair(t, 'tile-match');
  const record = () => database.prepare('SELECT * FROM rooms WHERE id = ?').get(path.slice(1));
  const { tiles } = JSON.parse(record().payload).state;
  const other = tiles.findIndex(tile => tile !== tiles[0]);
  const first = await move(0, { index: 0 });
  const turn = await move(0, { index: other }, first.room.version);
  assert.ok(turn.room.state.mismatch);
  const expires = record().expires_at;
  advance(2000);
  assert.equal((await view()).state.mismatch, false);
  assert.equal(record().expires_at, expires);
});

test('Ultimate shares every open board, blocks stale moves, and prompts on small-board wins', async t => {
  const { post, view, move, version } = await pair(t, 'ultimate-tic-tac-toe');
  const on = await post(0, 'prompt', { action: 'save', deck: 'check-in', frequency: 'highlight' });
  let current = on.room.version;
  const steps = [[0, 4], [8, 1], [0, 0], [7, 4], [0, 8]];
  for (const [i, [board, index]] of steps.entries()) {
    assert.equal((await view()).prompts.question, null);
    const result = await move(i % 2, { board, index }, current);
    assert.equal(result.status, 200);
    current = result.room.version;
    assert.deepEqual((await view(1 - i % 2)).state, result.room.state);
  }
  const guest = await view(1);
  assert.ok(guest.prompts.question);
  assert.equal(guest.prompts.question, (await view()).prompts.question);
  assert.equal((await move(1, { board: 1, index: 0 }, version)).status, 409);
  assert.equal((await move(1, { board: 0, index: 1 }, current)).status, 409);
  assert.equal((await move(1, { board: 7, index: 4 }, current)).status, 409);
  assert.equal((await move(1, { board: 1, index: 1 }, current)).status, 200);
});
