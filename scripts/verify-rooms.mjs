// Exercise the shared room handler with migrated, in-memory storage only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHandler } from '../rooms.mjs';
import { scheduledCleanup } from '../room-limits.mjs';
import { ASSET_TYPES } from '../assets.mjs';
import { localDatabase } from '../local-db.mjs';
import { GAME_IDS } from '../rules.mjs';

const origin = 'https://test.invalid';
const env = localDatabase();
const assets = new Map(Array.from(ASSET_TYPES, ([path, type]) =>
  [path, { type, body: readFileSync(new URL('..' + path, import.meta.url)) }]));
const worker = { fetch: createHandler(assets), scheduled: scheduledCleanup };
const request = (path, init) => worker.fetch(new Request(origin + path, init), env);

for (const [path, type] of ASSET_TYPES) {
  const res = await request(path);
  assert.equal(res.status, 200, path);
  assert.equal(res.headers.get('Content-Type'), type, path);
  assert.equal(res.headers.get('Cache-Control'), 'no-store', path);
  assert.equal(res.headers.get('Referrer-Policy'), 'no-referrer', path);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), readFileSync(new URL('..' + path, import.meta.url)), path);
}

const host = await (await request('/api/rooms', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: '{}',
})).json();
assert.ok(host.token);
for (const path of ['/', '/room', '/room/' + host.id]) {
  const res = await request(path);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Permissions-Policy'), /camera=\(\), microphone=\(\)/);
  assert.match(res.headers.get('Content-Security-Policy'), /default-src 'self'/);
  const page = await res.text();
  assert.doesNotMatch(page, /(?:src|href)=["'](?:https?:)?\/\//i);
  assert.equal(page, readFileSync(new URL(path === '/' ? '../index.html' : '../room.html', import.meta.url), 'utf8'));
}

async function api(action, data, status = 200) {
  const headers = { 'X-Room-Id': host.id, Origin: origin };
  const init = { headers };
  if (action === 'view') headers['X-Room-Token'] = data.token;
  else {
    headers['Content-Type'] = 'application/json';
    init.method = 'POST';
    init.body = JSON.stringify(data);
  }
  const response = await request('/api/rooms/' + action, init);
  assert.equal(response.status, status, action);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  return response.json();
}

const key = 'a'.repeat(64);
const guest = await api('join', { rejoinKey: key });
assert.equal(guest.room.player, 1);
await api('end', { token: guest.token }, 403);
const question = 'Synthetic preview?';
const shared = await api('prompt', {
  action: 'share', question, token: host.token, version: guest.room.version,
});
let version = shared.room.version;
for (const game of GAME_IDS) {
  const changed = await api('switch', { version, game, token: host.token });
  version = changed.room.version;
  const { room } = await api('view', { token: guest.token });
  assert.equal(room.game, game);
  assert.equal(room.id, host.id);
  assert.deepEqual(room.prompts, { question });
  assert.ok(room.state);
  assert.ok(!JSON.stringify(room).includes(host.token));
}
const back = await api('join', { rejoinKey: key, resumeOnly: true });
assert.equal(back.token, guest.token);
await api('prompt', { action: 'skip', token: guest.token, version });
assert.ok(!env.database.prepare('SELECT payload FROM rooms').get().payload.includes(question));
assert.deepEqual(await api('end', { token: host.token }), { ended: true });
await api('join', { rejoinKey: key }, 404);
assert.equal(env.database.prepare('SELECT COUNT(*) AS n FROM rooms').get().n, 0);
env.database.prepare('INSERT INTO rooms VALUES (?,0,0,?)').run('expired', '{}');
await worker.scheduled({}, env);
assert.equal(env.database.prepare('SELECT COUNT(*) AS n FROM rooms').get().n, 0);
env.database.close();
console.log('Verified shared room handler with %d assets and %d games, rejoin, prompt visibility, closure and cleanup.',
  ASSET_TYPES.size, GAME_IDS.length);
