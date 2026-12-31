// This suite can only create a disposable database on a local Unix socket.
// No DATABASE_URL, existing application database, or remote host is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { vercelHandler } from '../vercel/handler.mjs';
import { migrate } from '../vercel/migrate.mjs';
import { postgresDatabase } from '../vercel/postgres.mjs';
import { scheduledCleanup } from '../room-limits.mjs';
import { siteTarget, schemaSql } from '../vercel/environment.mjs';
import { exerciseRoom, checkDeployment } from '../scripts/smoke-vercel.mjs';

const origin = 'https://test.invalid';
const options = { host: process.env.PGHOST, database: 'postgres' };
assert.ok(options.host?.startsWith('/'), 'Set PGHOST to the local PostgreSQL socket directory.');
const admin = new pg.Pool(options);
const name = 'bt_test_' + randomBytes(8).toString('hex');
const pool = new pg.Pool({ ...options, database: name });
let created = false;
const db = postgresDatabase(pool);
const api = clock => vercelHandler(() => db, clock);
const route = (action = '', data = {}, headers = {}) =>
  new Request(origin + '/api/rooms' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, ...headers },
    body: JSON.stringify(data),
  });
const { live, schema } = siteTarget();
const tables = schemaSql('between_turns.rooms, between_turns.room_creation_limits');

test.before(async () => {
  await admin.query('CREATE DATABASE ' + name);
  created = true;
  await pool.query('CREATE TABLE public.rooms (id text PRIMARY KEY)');
  await pool.query("INSERT INTO public.rooms VALUES ('untouched')");
  await Promise.all([migrate(pool), migrate(pool)]);
});
test.beforeEach(async () => { await pool.query('TRUNCATE ' + tables); });
test.after(async () => {
  await pool.end();
  try { if (created) await admin.query('DROP DATABASE ' + name); } finally { await admin.end(); }
});

test('the build check accepts only a restricted login with all four operations on both tables', async () => {
  const check = schemaSql(await readFile(new URL('../vercel/check-access.sql', import.meta.url), 'utf8'));
  const client = await pool.connect();
  const ready = async () => (await client.query(check)).rows[0].ready;
  try {
    await client.query('BEGIN');
    assert.equal(await ready(), false, 'owner credentials should fail');
    // This role and its grants exist only within the test transaction.
    await client.query('CREATE ROLE ' + name + ' NOLOGIN');
    await client.query('GRANT USAGE ON SCHEMA ' + schema + ' TO ' + name);
    await client.query('GRANT SELECT, INSERT, UPDATE ON ' + tables + ' TO ' + name);
    await client.query('SET LOCAL ROLE ' + name);
    assert.equal(await ready(), false, 'deletion is required to close rooms');
    await client.query('RESET ROLE');
    await client.query('GRANT DELETE ON ' + tables + ' TO ' + name);
    await client.query('SET LOCAL ROLE ' + name);
    assert.equal(await ready(), true);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});

test('built pages and two independent functions share only the new PostgreSQL rooms', async () => {
  const handlers = [api(), api()];
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url)));
  const headers = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value]));
  const send = async request => {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) return handlers[Number(pathname !== '/api/rooms')](request);
    const path = pathname === '/' ? '/index.html' : config.rewrites.find(r => r.source === pathname).destination;
    return new Response(await readFile(new URL('../public-vercel' + path, import.meta.url)), { headers });
  };
  if (live) {
    for (const path of ['/', '/room']) {
      const html = await (await send(new Request(origin + path))).text();
      assert.doesNotMatch(html, /data-test-site|Test site|Test · |Use made-up information/);
      assert.match(html, /Between Turns/);
    }
    await exerciseRoom(origin, send);
  } else {
    await checkDeployment(origin, send);
  }
  assert.equal((await pool.query(`SELECT * FROM ${schema}.rooms`)).rowCount, 0);
  assert.deepEqual((await pool.query('SELECT * FROM public.rooms')).rows, [{ id: 'untouched' }]);
});

test('TLS termination preserves same-origin POSTs without trusting a supplied host or downgrading HTTPS', async () => {
  const send = api();
  function create(url, origin, proto, forwardedHost) {
    return send(new Request(url + '/api/rooms', {
      method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json',
        Origin: origin, 'X-Forwarded-Proto': proto, 'X-Forwarded-Host': forwardedHost },
    }));
  }
  assert.equal((await create('http://test.invalid', origin, 'https', 'test.invalid')).status, 201);
  assert.equal((await create('http://test.invalid', 'https://other.invalid', 'https', 'other.invalid')).status, 403);
  assert.equal((await create(origin, 'http://test.invalid', 'http', 'test.invalid')).status, 403);
  assert.equal((await pool.query(`SELECT 1 FROM ${schema}.rooms`)).rowCount, 1);
});

test('concurrent guest joins and simultaneous moves cannot claim the same slot twice', async () => {
  const first = api();
  const second = api();
  const { id, token } = await (await first(route('', { game: 'tic-tac-toe' }))).json();
  const headers = { 'X-Room-Id': id };
  const join = () => route('/join', {}, headers);
  const joins = await Promise.all([first(join()), second(join())]);
  assert.deepEqual(joins.map(r => r.status).sort(), [200, 409]);
  const { room } = await joins.find(r => r.status === 200).json();
  const move = index => route('/move', { token, version: room.version, move: { index } }, headers);
  const attempts = await Promise.all([first(move(0)), second(move(1))]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  const saved = (await pool.query(`SELECT * FROM ${schema}.rooms`)).rows[0];
  assert.equal(saved.revision, 2);
});

test('network limit is atomic across functions, ignores spoofed CF headers and stores no raw address', async () => {
  const clock = () => 1_800_000_000_000;
  const handlers = [api(clock), api(clock)];
  const requests = Array.from({ length: 16 }, (_, i) => handlers[i % 2](route('', {}, {
    'X-Vercel-Forwarded-For': '192.0.2.1',
    'CF-Connecting-IP': '192.0.2.' + i, 'X-Forwarded-For': '192.0.2.' + i,
  })));
  const results = await Promise.all(requests);
  assert.equal(results.filter(r => r.status === 201).length, 12);
  assert.equal(results.filter(r => r.status === 429 && r.headers.get('Retry-After') === '60').length, 4);
  const limits = await pool.query(`SELECT * FROM ${schema}.room_creation_limits`);
  assert.equal(limits.rowCount, 1);
  assert.equal(limits.rows[0].creations, 12);
  assert.ok(!JSON.stringify(limits.rows).includes('192.0.2.'));
  assert.equal((await handlers[0](route('', {}, { 'X-Vercel-Forwarded-For': '192.0.2.2' }))).status, 201);
});

test('a room expires after two idle hours even with no sweep, and the four-hour cap wins', async () => {
  const hour = 3_600_000;
  let now = 1_800_000_000_000;
  const send = api(() => now);
  const create = async () => (await send(route())).json();
  const idle = await create();
  const active = await create();
  const act = (host, path = '/join', version = 0) =>
    send(route(path, { token: host.token, version }, { 'X-Room-Id': host.id }));
  now += 1.5 * hour;
  const kept = await (await act(active, '/keep-open')).json();
  now += hour;
  assert.ok([404, 410].includes((await act(idle)).status));
  const capped = await (await act(active, '/keep-open', kept.room.version)).json();
  assert.equal(capped.room.atLifetimeLimit, true);
  assert.equal(capped.room.remainingMs, 1.5 * hour);
  now += 1.5 * hour;
  assert.ok([404, 410].includes((await act(active)).status));
  assert.equal((await pool.query(`SELECT * FROM ${schema}.rooms`)).rowCount, 0);
});

test('cleanup rechecks the deadline after waiting for a concurrent extension', async () => {
  const writer = await pool.connect();
  const deadline = Date.now() + 7_200_000;
  await writer.query(`INSERT INTO ${schema}.rooms VALUES ('racing', 0, 0, '{}')`);
  await writer.query('BEGIN');
  let purge;
  try {
    await writer.query(`UPDATE ${schema}.rooms SET expires_at = $1 WHERE id = $2`, [deadline, 'racing']);
    purge = scheduledCleanup(null, { DB: db });
    // Wait until the cleanup really is blocked on this transaction.
    let waiting = false;
    for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
      const { rowCount } = await pool.query(
        'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [writer.processID]);
      waiting = rowCount > 0;
      if (!waiting) await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(waiting);
    await writer.query('COMMIT');
  } finally {
    writer.release(true);
    await purge;
  }
  const rows = await pool.query(`SELECT expires_at FROM ${schema}.rooms`);
  assert.equal(Number(rows.rows[0].expires_at), deadline);
});

test('a failed batch rolls back both tables and cleanup drains multiple batches', async () => {
  await pool.query(`INSERT INTO ${schema}.rooms SELECT n::text, 0, 0, '{}' FROM generate_series(1, 201) n`);
  await pool.query(`INSERT INTO ${schema}.room_creation_limits VALUES ('old', 0, 1)`);
  await assert.rejects(db.batch([
    db.prepare('DELETE FROM rooms WHERE expires_at <= ?').bind(1),
    db.prepare('DELETE FROM room_creation_limits WHERE missing_column = ?').bind(1),
  ]));
  assert.equal((await pool.query(`SELECT 1 FROM ${schema}.rooms`)).rowCount, 201);
  await scheduledCleanup(null, { DB: db });
  for (const table of tables.split(', ')) assert.equal((await pool.query('SELECT 1 FROM ' + table)).rowCount, 0);
});
