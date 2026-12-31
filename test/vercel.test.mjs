import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { neonOptions } from '../vercel/postgres.mjs';
import { vercelHandler } from '../vercel/handler.mjs';
import { checkDeployment } from '../scripts/smoke-vercel.mjs';
import create from '../api/rooms.js';
import action from '../api/rooms/[action].js';

test('only the pooled Neon TLS connection for the test database and app role is accepted', () => {
  const base = 'postgresql://between_turns_app:synthetic@ep-example-pooler.us-east-1.aws.neon.tech/between_turns_dev';
  const opts = neonOptions(base + '?sslmode=require&channel_binding=require&host=localhost', 'development');
  assert.equal(opts.host, 'ep-example-pooler.us-east-1.aws.neon.tech');
  assert.equal(opts.port, 5432);
  assert.equal(opts.database, 'between_turns_dev');
  assert.equal(opts.user, 'between_turns_app');
  assert.ok(opts.ssl.rejectUnauthorized && opts.enableChannelBinding);
  for (const invalid of [null, '', 'synthetic', base, base + '?sslmode=disable',
    base.replace('.neon.tech', '.neon.tech.example.org') + '?sslmode=require',
    base.replace(':synthetic', '') + '?sslmode=require',
    base.replace('between_turns_app', 'between_turns_owner') + '?sslmode=require',
    base.replace('-pooler', '') + '?sslmode=require',
    base.replace('between_turns_dev', 'other_db') + '?sslmode=require',
    base.replace('/between_turns_dev', '') + '?sslmode=require']) {
    assert.throws(() => neonOptions(invalid, 'development'), { message: 'Use the pooled Neon TLS URL for between_turns_app on between_turns_dev.' });
  }
});

test('missing storage fails closed without logging secrets', async () => {
  assert.equal(typeof create.fetch, 'function');
  assert.equal(create.fetch, action.fetch);
  const handler = vercelHandler(() => { throw new Error('synthetic-secret'); });
  const response = await handler(new Request('https://test.invalid/api/rooms', { method: 'POST' }));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error: 'Rooms are temporarily unavailable. Please try again.' });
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

test('each target accepts only its own database, including when the secret is misconfigured', async () => {
  const { siteTarget, schemaSql } = await import('../vercel/environment.mjs');
  const pool = 'postgresql://between_turns_app:synthetic@ep-example-pooler.us-east-1.aws.neon.tech/';
  const dev = pool + 'between_turns_dev?sslmode=require';
  const prod = pool + 'between_turns?sslmode=require';
  assert.equal(neonOptions(prod, 'production').database, 'between_turns');
  assert.equal(neonOptions(dev, 'development').database, 'between_turns_dev');
  assert.throws(() => neonOptions(prod, 'development'), /pooled Neon TLS/);
  assert.throws(() => neonOptions(dev, 'production'), /pooled Neon TLS/);
  assert.throws(() => siteTarget('invalid'));
  for (const file of ['schema.sql', 'check-access.sql']) {
    const sql = readFileSync(new URL('../vercel/' + file, import.meta.url), 'utf8');
    assert.match(schemaSql(sql, 'development'), /between_turns_dev\.rooms/);
    assert.doesNotMatch(schemaSql(sql, 'development'), /\bbetween_turns\b/);
    assert.match(schemaSql(sql, 'production'), /between_turns\.rooms/);
    assert.doesNotMatch(schemaSql(sql, 'production'), /between_turns_dev/);
  }
});
