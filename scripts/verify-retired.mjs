import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import worker from '../dist/server/index.js';
import { importPromptDecks } from '../prompt-deck-transfer.js';

const old = 'https://between-turns.hometownrival.chatgpt.site';
const live = 'https://betweenturns.vercel.app/';
const key = 'sbs-custom-prompt-decks:v1';
const fetchOld = (path, method = 'GET') => worker.fetch(new Request(old + path, { method }));
const code = await (await fetchOld('/move.js')).text();

for (const path of ['/api/rooms', '/api/rooms/view', '/api/rooms/join', '/api/rooms/end']) {
  for (const method of ['GET', 'POST']) {
    const response = await fetchOld(path, method);
    assert.equal(response.status, 410);
    assert.equal(response.headers.get('location'), null);
    assert.match((await response.json()).error, /moved/);
  }
}
for (const path of ['/landing.js', '/room.js', '/server.mjs', '/.openai/hosting.json', '/.env']) {
  assert.equal((await fetchOld(path)).status, 404);
}
assert.equal((await fetchOld('/', 'POST')).status, 405);
assert.equal((await fetchOld('/room', 'HEAD')).body, null);
for (const path of ['/wordmark.css', '/move.css', '/move.js', '/dm-sans.woff2', '/fraunces.woff2', '/favicon.svg']) {
  assert.equal((await fetchOld(path)).status, 200);
}

async function page(path, decks, blocked = false) {
  const response = await fetchOld(path);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('content-security-policy'), /connect-src 'none'/);
  const { window } = new JSDOM(await response.text(), { url: old + path });
  const doc = window.document;
  const values = { redirect: null };
  assert.equal(doc.querySelector('#destination').href, live);
  assert.equal(doc.querySelectorAll('a').length, 1);
  const storage = {
    getItem(name) {
      assert.equal(name, key);
      if (blocked) throw new Error('Storage disabled');
      return decks ?? null;
    },
  };
  const location = { pathname: window.location.pathname, replace: url => { values.redirect = url; } };
  const links = { createObjectURL(blob) { values.blob = blob; return 'blob:local'; } };
  window.HTMLAnchorElement.prototype.click = function () { values.file = this.download; };
  const run = new Function('document', 'localStorage', 'location', 'URL', 'setTimeout', code);
  run(doc, storage, location, links, () => {});
  if (!doc.getElementById('decks').hidden) doc.getElementById('export').click();
  values.message = doc.getElementById('message').textContent;
  values.status = doc.getElementById('status').textContent;
  assert.doesNotMatch(doc.body.textContent, /Synthetic private draft|0123456789abcdef01234567/);
  window.close();
  return values;
}

for (const path of ['/', '/index.html', '/?campaign=abc#0123456789abcdef01234567']) {
  assert.equal((await page(path)).redirect, live);
}
assert.equal((await page('/', '[]')).redirect, live);
for (const path of ['/room#0123456789abcdef01234567', '/room/0123456789abcdef01234567', '/room.html']) {
  const result = await page(path);
  assert.equal(result.redirect, null);
  assert.match(result.message, /new link/);
}
assert.match((await page('/decks')).status, /No decks found/);
assert.match((await page('/', null, true)).status, /couldn’t check/);
assert.match((await page('/', 'invalid')).status, /couldn’t export/);
const saved = [{ id: 'local', name: 'My prompts', questions: ['Synthetic private draft'] }];
for (const path of ['/', '/decks', '/room#0123456789abcdef01234567']) {
  const result = await page(path, JSON.stringify(saved));
  assert.equal(result.redirect, null);
  assert.equal(result.file, 'between-turns-prompt-decks.json');
  const file = await result.blob.text();
  assert.doesNotMatch(file, /"id"|0123456789abcdef01234567/);
  const imported = importPromptDecks(file, [], () => 'new');
  assert.deepEqual(imported.decks, [{ ...saved[0], id: 'new' }]);
}
console.log('Verified the retired Site, closed APIs, clean redirect, old invites and local export/import.');
