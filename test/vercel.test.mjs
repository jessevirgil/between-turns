import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { neonOptions } from '../vercel/postgres.mjs';
import { testSiteHandler } from '../vercel/handler.mjs';
import { checkDeployment } from '../scripts/smoke-vercel.mjs';
import create from '../api/rooms.js';
import action from '../api/rooms/[action].js';

test('Neon connections require TLS, a provider hostname and a complete connection string', () => {
  const base = 'postgresql://tester:synthetic@ep-example-pooler.us-east-1.aws.neon.tech/test';
  const opts = neonOptions(base + '?sslmode=require&channel_binding=require&host=localhost');
  assert.equal(opts.host, 'ep-example-pooler.us-east-1.aws.neon.tech');
  assert.equal(opts.port, 5432);
  assert.equal(opts.database, 'test');
  assert.ok(opts.ssl.rejectUnauthorized && opts.enableChannelBinding);
  for (const invalid of [null, '', 'synthetic', base, base + '?sslmode=disable',
    base.replace('.neon.tech', '.neon.tech.example.org') + '?sslmode=require',
    base.replace(':synthetic', '') + '?sslmode=require',
    base.replace('/test', '') + '?sslmode=require']) {
    assert.throws(() => neonOptions(invalid), { message: 'Connect a separate Neon test database with TLS enabled.' });
  }
});

test('missing test storage fails closed without logging secrets or falling back to the live app', async () => {
  assert.equal(typeof create.fetch, 'function');
  assert.equal(create.fetch, action.fetch);
  const handler = testSiteHandler(() => { throw new Error('synthetic-secret'); });
  const response = await handler(new Request('https://test.invalid/api/rooms', { method: 'POST' }));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error: 'The test database is unavailable.' });
});

test('the deployment smoke check will never write to a site without the test marker', async () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url)));
  const headers = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value]));
  const visited = [];
  const send = request => {
    visited.push([request.method, new URL(request.url).pathname]);
    return new Response(readFileSync(new URL('../index.html', import.meta.url)), { headers });
  };
  await assert.rejects(checkDeployment('https://test.invalid', send), /Test site marker missing/);
  assert.deepEqual(visited, [['GET', '/']]);
});
