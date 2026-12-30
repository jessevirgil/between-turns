import assert from 'node:assert/strict';
import test from 'node:test';
import { localDatabase } from '../local-db.mjs';
import { createHandler } from '../rooms.mjs';
import { createGame, gameView, playMove } from '../rules.mjs';

function service(t) {
  const { DB, database } = localDatabase();
  t.after(() => database.close());
  let now = 1800000000000;
  const worker = () => createHandler(new Map(), () => now);
  const handle = worker();
  async function request(path, body, { token, address = '192.0.2.1', handler = handle } = {}) {
    const headers = { 'CF-Connecting-IP': address, 'Content-Type': 'application/json' };
    if (token) headers['X-Room-Token'] = token;
    const response = await handler(new Request('https://test.invalid/api/rooms' + path, {
      method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
    }), { DB });
    return { status: response.status, headers: response.headers, ...await response.json() };
  }
  return { database, request, worker, advance(ms) { now += ms; } };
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
  // Only the host remains, keeping the room open for more than two hours.
  for (let i = 0; i < 3; i++) {
    advance(60 * 60 * 1000);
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
  advance(2 * 60 * 60 * 1000);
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
  const save = { action: 'save', deck: 'custom', frequency: 'turn', custom: ['How are you?'] };
  assert.equal((await request(path + '/join', {})).status, 409);
  assert.equal((await request(path + '/join', { token: seats[1] })).room.player, 1);
  assert.equal((await move(1, { index: 1 })).status, 409);
  assert.equal((await post(0, 'prompt', save)).status, 200);
  const result = await move(0, { index: 0 });
  assert.equal(result.room.prompts.question, save.custom[0]);
  assert.equal((await post(1, 'prompt', { action: 'skip' }, version + 1)).status, 409);
  assert.equal((await post(1, 'prompt', { ...save, deck: 'off' })).status, 409);
  assert.equal((await move(1, { index: 1 })).status, 409);
  assert.equal((await post(1, 'prompt', { action: 'skip' }, result.room.version)).status, 200);
  assert.equal((await move(1, { index: 1 }, result.room.version)).status, 200);
  const off = await post(0, 'prompt', { ...save, deck: 'off' }, result.room.version);
  assert.equal(off.status, 200);
  assert.equal((await view(1)).prompts.deck, 'off');
  assert.deepEqual((await view(1)).prompts.custom, save.custom);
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
