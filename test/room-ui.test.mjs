import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setImmediate as settle } from 'node:timers/promises';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createHandler } from '../rooms.mjs';
import { localDatabase } from '../local-db.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const origin = 'https://test.invalid';
const bundle = buildSync({
  entryPoints: [fileURLToPath(new URL('../room.js', import.meta.url))],
  platform: 'browser', bundle: true, write: false,
}).outputFiles[0].text;

function page(t, path, html) {
  const errors = [];
  const console = new VirtualConsole();
  console.on('jsdomError', error => errors.push(error.message));
  const { window } = new JSDOM(html, { url: origin + path, runScripts: 'outside-only', virtualConsole: console });
  const doc = window.document;
  window.AbortSignal = AbortSignal;
  const dialog = window.HTMLDialogElement.prototype;
  dialog.showModal = function () { this.open = true; };
  dialog.close = function () {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new window.Event('close'));
  };
  // The tests check input and ordering. No rasterization or real timers are needed.
  const canvas = window.HTMLCanvasElement.prototype;
  canvas.getContext = () => new Proxy({}, { get: (obj, name) => obj[name] ?? (() => {}) });
  canvas.setPointerCapture = () => {};
  canvas.getBoundingClientRect = () => ({ top: 0, left: 0, width: 400, height: 300 });
  let poll;
  const timeout = window.setTimeout.bind(window);
  window.setTimeout = (callback, ms, ...args) => {
    if (callback.name === 'poll') { poll = callback; return -1; }
    return timeout(callback, ms, ...args);
  };
  t.after(() => {
    window.close();
    assert.deepEqual(errors, []);
  });
  const find = selector => doc.querySelector(selector);
  const all = selector => [...doc.querySelectorAll(selector)];
  function set(selector, value) {
    const input = find(selector);
    input.value = value;
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  }
  return { window, doc, find, all, set, refresh: async () => { await poll(); await settle(); } };
}

async function createRoom(t, game) {
  const { DB, database } = localDatabase();
  t.after(() => database.close());
  const handler = createHandler(new Map());
  const fetch = (path, init) => handler(new Request(new URL(path, origin), init), { DB });
  const response = await fetch('/api/rooms', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game }),
  });
  const { id, token } = await response.json();
  const saved = () => JSON.parse(database.prepare('SELECT payload FROM rooms WHERE id = ?').get(id).payload);
  return { id, token, fetch, saved };
}

// Share only persistent site data between visits. Each open gets a fresh tab
// with empty session storage and history, just like following the invite again.
async function visit(t, { id, fetch }, { seat, storage = {}, blocked = false } = {}) {
  const tab = page(t, '/room/' + id, read('room.html'));
  const w = tab.window;
  w.TextEncoder = TextEncoder;
  Object.defineProperty(w.crypto, 'subtle', { value: crypto.subtle });
  if (blocked) {
    Object.defineProperty(w, 'localStorage', { get() { throw new Error('Blocked'); } });
  } else {
    for (const [name, value] of Object.entries(storage)) w.localStorage.setItem(name, value);
  }
  const joined = Promise.withResolvers();
  w.fetch = async (path, init) => {
    const response = await fetch(path, init);
    if (path.endsWith('/join')) joined.resolve(JSON.parse(init.body));
    return response;
  };
  if (seat) w.sessionStorage.setItem('sbs-room:' + id, seat);
  w.eval(bundle);
  tab.credentials = await joined.promise;
  await settle();
  tab.close = () => {
    const data = { ...w.localStorage };
    w.close();
    return data;
  };
  return tab;
}

async function session(t, game) {
  const site = await createRoom(t, game);
  const a = await visit(t, site, { seat: site.token });
  const b = await visit(t, site);
  for (const tab of [a, b]) assert.equal(tab.find('#room').hidden, false);
  await a.refresh();
  return { a, b, ...site };
}

test('both players can close their tabs, reopen the original invite and continue the same turn', async t => {
  const site = await session(t, 'tic-tac-toe');
  const { a, b, id, saved } = site;
  a.all('.tic-cell')[4].click();
  await settle();
  await b.refresh();
  const before = saved();
  assert.equal(before.state.turn, 1);
  const profiles = [a.close(), b.close()];
  const [host, guest] = await Promise.all(profiles.map(storage => visit(t, site, { storage })));
  for (const [player, tab] of [host, guest].entries()) {
    assert.equal(tab.credentials.token, undefined);
    assert.match(tab.find('#player-name-' + player).textContent, /you/);
    assert.equal(tab.window.sessionStorage.getItem('sbs-room:' + id), before.seats[player].token);
    assert.equal(tab.find('#invite-link').value, origin + '/room/' + id);
    assert.equal(tab.find('#seat-warning').hidden, true);
    assert.match(tab.find('#invite-detail').textContent, /rejoin/);
    assert.equal(tab.all('.tic-cell')[4].dataset.mark, '0');
  }
  assert.equal(saved().version, before.version);
  assert.equal(guest.find('#status-title').textContent, 'Your turn');
  guest.all('.tic-cell')[0].click();
  await settle();
  await host.refresh();
  assert.equal(host.all('.tic-cell')[0].dataset.mark, '1');
  assert.equal(host.find('#status-title').textContent, 'Your turn');

  const stranger = await visit(t, site);
  assert.equal(stranger.find('#room').hidden, true);
  assert.equal(stranger.find('#notice-title').textContent, 'This room is full');
  assert.match(stranger.find('#notice-detail').textContent, /same browser on the same device/);
});

test('reopening as host leaves the second seat free and never stores a room list or shares a browser identifier', async t => {
  const first = await createRoom(t, null);
  const host = await visit(t, first, { seat: first.token });
  const storage = host.close();
  assert.equal(Object.keys(storage).length, 1);
  const serialized = JSON.stringify(storage);
  for (const value of [first.id, first.token, host.credentials.rejoinKey]) {
    assert.ok(value && !serialized.includes(value));
  }
  const reopened = await visit(t, first, { storage });
  assert.equal(reopened.credentials.rejoinKey, host.credentials.rejoinKey);
  assert.match(reopened.find('#player-name-0').textContent, /you/);
  assert.equal(reopened.find('#player-connection-1').textContent, 'Seat open');
  assert.equal(first.saved().seats[1], null);

  const second = await createRoom(t, null);
  const other = await visit(t, second, { storage });
  assert.notEqual(other.credentials.rejoinKey, host.credentials.rejoinKey);
  assert.deepEqual(other.close(), storage);
  const guest = await visit(t, first);
  assert.match(guest.find('#player-name-1').textContent, /you/);
});

test('blocked persistent storage still allows play and explains the tab limitation', async t => {
  const site = await createRoom(t, null);
  const host = await visit(t, site, { seat: site.token, blocked: true });
  assert.equal(host.credentials.rejoinKey, undefined);
  assert.equal(host.find('#seat-warning').hidden, false);
  assert.equal(host.window.sessionStorage.getItem('sbs-room:' + site.id), site.token);
  const guest = await visit(t, site);
  await host.refresh();
  assert.equal(host.find('#choose-game').disabled, false);
  assert.doesNotMatch(host.find('#invite-detail').textContent, /rejoin/);
  assert.equal(guest.find('#seat-warning').hidden, true);
});

function stroke(tab, n) {
  const canvas = tab.find('canvas[aria-label="Shared drawing"]');
  const w = tab.window;
  for (const [type, x] of [['pointerdown', 20], ['pointerup', 120]]) {
    const event = new w.MouseEvent(type, { clientX: x, clientY: 3 * n, button: 0, cancelable: true });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    canvas.dispatchEvent(event);
  }
}

function holdFirstMove(tab) {
  const fetch = tab.window.fetch;
  const { promise, resolve } = Promise.withResolvers();
  let paused = true;
  tab.window.fetch = async (path, init) => {
    if (paused && path.endsWith('/move')) {
      paused = false;
      await promise;
    }
    return fetch(path, init);
  };
  return async () => { resolve(); await settle(); };
}

for (const game of ['draw-guess', 'mirror-drawing']) {
  test(game + ' queues all five strokes in order even if the first save is delayed', async t => {
    const { a, b, saved } = await session(t, game);
    const artist = game === 'draw-guess' ? a : b;
    const resume = holdFirstMove(artist);
    for (let i = 1; i <= 5; i++) stroke(artist, i);
    assert.equal(saved().state.strokes.length, 0);
    assert.equal(artist.find('.session-undo').disabled, true);
    await resume();
    assert.deepEqual(saved().state.strokes.map(s => s.points[1]), [10, 20, 30, 40, 50]);
    assert.equal(artist.find('.session-undo').disabled, false);
    assert.equal(artist.find('#action-error').hidden, true);
  });
}

test('guesses survive a failed request, and a successful response leaves newer text alone', async t => {
  const { b, fetch } = await session(t, 'draw-guess');
  const input = b.find('.session-guess-form input');
  const send = b.find('.session-guess-form button');
  b.window.fetch = async () => Response.json({ error: 'Try again.' }, { status: 409 });
  input.value = 'a mountain';
  send.click();
  await settle();
  assert.equal(input.value, 'a mountain');
  b.window.fetch = fetch;
  const resume = holdFirstMove(b);
  send.click();
  input.value = 'a castle';
  await resume();
  assert.equal(input.value, 'a castle');
  send.click();
  await settle();
  assert.equal(input.value, '');
});

test('rapid grid edits stay visible, including an erase of a queued block', async t => {
  const { a, b, saved } = await session(t, 'block-builder');
  const resume = holdFirstMove(a);
  const cells = a.all('.builder-block');
  cells[0].click();
  cells[1].click();
  a.find('.builder-swatch[data-color="erase"]').click();
  cells[0].click();
  assert.equal(cells[0].dataset.color, '');
  assert.equal(cells[1].dataset.color, 'forest');
  b.all('.builder-block')[2].click();
  await settle();
  await resume();
  assert.deepEqual(saved().state.cells.slice(0, 3), [null, 'forest', 'forest']);
});

test('a partner starting over discards the previous round’s pending local edits', async t => {
  const { a, b, saved } = await session(t, 'block-builder');
  const resume = holdFirstMove(a);
  for (const cell of a.all('.builder-block').slice(0, 4)) cell.click();
  b.find('#new-round').click();
  await settle();
  await a.refresh();
  await resume();
  assert.ok(saved().state.cells.every(cell => !cell));
  assert.ok(a.all('.builder-block').every(cell => !cell.dataset.color));
});

test('an updated restart warning stays open until the player decides', async t => {
  const { a, b, saved } = await session(t, 'block-builder');
  a.find('.builder-block').click();
  await settle();
  await b.refresh();
  b.find('#new-round').click();
  a.all('.builder-block')[2].click();
  await settle();
  await b.refresh();
  assert.ok(b.find('#restart-dialog').open);
  assert.equal(b.find('#restart-update').hidden, false);
  b.find('#keep-playing').click();
  assert.equal(saved().state.cells[2], 'forest');
  b.find('#new-round').click();
  b.find('#confirm-restart').click();
  await settle();
  assert.equal(b.find('#restart-dialog').open, false);
  assert.ok(saved().state.cells.every(cell => !cell));
});

test('turning off prompts keeps the shared list readable without reactivating a deck', async t => {
  const { a, b, saved } = await session(t, null);
  a.find('#open-lobby-prompts').click();
  a.set('#prompt-deck', 'custom');
  a.set('#custom-prompts', 'Favorite day?\nAn easy win?');
  a.find('#save-prompts').click();
  await settle();
  a.find('#open-lobby-prompts').click();
  a.set('#prompt-deck', 'off');
  a.find('#save-prompts').click();
  await settle();
  await b.refresh();
  b.find('#open-lobby-prompts').click();
  assert.equal(b.find('#prompt-deck').value, 'off');
  assert.equal(b.find('#shared-prompts').hidden, false);
  assert.deepEqual(b.all('#shared-questions li').map(el => el.textContent), ['Favorite day?', 'An easy win?']);
  b.find('#save-prompts').click();
  await settle();
  assert.equal(saved().prompts.deck, 'off');
  assert.equal(saved().prompts.question, null);
});

test('a stale prompt editor cannot overwrite the other player’s settings after polling', async t => {
  const { a, b, saved } = await session(t, null);
  for (const tab of [a, b]) tab.find('#open-lobby-prompts').click();
  b.set('#prompt-deck', 'feelings');
  a.set('#prompt-deck', 'check-in');
  a.find('#save-prompts').click();
  await settle();
  await b.refresh();
  b.find('#save-prompts').click();
  await settle();
  assert.equal(saved().prompts.deck, 'check-in');
  assert.equal(b.find('#prompt-settings').open, true);
  assert.match(b.find('#prompt-settings-error').textContent, /partner changed/);
});

test('two open wheel editors preserve independent edits and flag conflicting drafts', async t => {
  const { a, b, saved } = await session(t, 'prompt-wheel');
  const fields = tab => tab.all('.session-wheel-form input');
  const open = async tab => {
    tab.find('details.session-wheel-settings').open = true;
    await new Promise(resolve => tab.window.setTimeout(resolve, 0));
  };
  const save = async tab => { tab.find('.session-wheel-form button').click(); await settle(); };
  await open(a);
  await open(b);
  fields(a)[0].value = 'A question';
  fields(b)[1].value = 'A song';
  await save(b);
  await a.refresh();
  assert.equal(fields(a)[0].value, 'A question');
  assert.equal(fields(a)[1].value, 'A song');
  await save(a);
  assert.deepEqual(saved().state.labels.slice(0, 2), ['A question', 'A song']);
  await b.refresh();
  await open(a);
  await open(b);
  fields(a)[0].value = 'Blue';
  fields(b)[0].value = 'Red';
  await save(a);
  await b.refresh();
  await save(b);
  assert.equal(saved().state.labels[0], 'Blue');
  assert.equal(b.find('.session-wheel-notice').hidden, false);
  assert.match(b.find('.session-wheel-notice').textContent, /Blue/);
  assert.equal(fields(b)[0].value, 'Red');
});

test('keyboard focus returns after Bingo draws without stealing it from another control', async t => {
  const { a } = await session(t, 'feelings-bingo');
  const draw = a.find('.cv-bingo-call button');
  const drawWithDelay = () => {
    const resume = holdFirstMove(a);
    draw.focus();
    draw.click();
    assert.equal(draw.disabled, true);
    draw.blur(); // Model a browser that drops focus when disabling a button.
    return resume;
  };
  await drawWithDelay()();
  assert.equal(a.doc.activeElement, draw);
  const resume = drawWithDelay();
  a.find('#copy-link').focus();
  await resume();
  assert.equal(a.doc.activeElement, a.find('#copy-link'));
});

function home(t) {
  const tab = page(t, '/', read('index.html'));
  const location = { origin, assign(path) { location.path = path; }, reload() { location.reloaded = true; } };
  const { window } = tab;
  window.Function('window', read('landing.js'))({ location, addEventListener: () => {} });
  return { ...tab, location };
}

test('pasted invitations accept normal messages and omitted schemes, but reject other hosts and ambiguous rooms', t => {
  const { set, find, window, location } = home(t);
  const path = '/room/0123456789abcdef01234567';
  function join(text) {
    location.path = null;
    set('#join-input', text);
    find('#join-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    return location.path;
  }
  for (const text of [path, origin + path, 'test.invalid' + path, 'Join me! ' + origin + path + '.',
    '(test.invalid' + path + ')', 'Join:\n' + origin + path,
    'https://side-by-side-games.hometownrival.chatgpt.site' + path + '?abc=123']) {
    assert.equal(join(text), path, text);
  }
  for (const text of ['https://example.com' + path, 'test.invalid.example.com' + path,
    'https://user@test.invalid' + path, 'test.invalid/room/x', origin + path + ' ' + origin + path.replace('0', '3')]) {
    assert.equal(join(text), null, text);
  }
});

test('when session storage is blocked the seat stays in the tab and never enters the invite URL', async t => {
  const { window, find, location } = home(t);
  const { DB, database } = localDatabase();
  t.after(() => database.close());
  const handler = createHandler(new Map());
  const fetch = (path, init) => handler(new Request(new URL(path, origin), init), { DB });
  const blockStorage = w => Object.defineProperty(w, 'sessionStorage', {
    get() { throw new Error('Storage disabled'); }, configurable: true,
  });
  blockStorage(window);
  const created = Promise.withResolvers();
  window.fetch = async (path, init) => {
    const res = await fetch(path, init);
    created.resolve(await res.clone().json());
    return res;
  };
  find('[data-pick]').click();
  const complete = await created.promise;
  await settle();
  assert.ok(location.reloaded);
  const path = '/room/' + complete.id;
  assert.equal(window.location.href, origin + path);
  const room = page(t, path, read('room.html'));
  blockStorage(room.window);
  room.window.history.replaceState(window.history.state, '');
  room.window.fetch = fetch;
  room.window.eval(bundle);
  await settle();
  assert.equal(room.find('#invite-link').value, origin + path);
  assert.equal(room.find('#game-picker').open, true);
  assert.equal(room.window.history.state.token, complete.token);
  assert.equal(room.window.history.state.pick, undefined);
  assert.match(room.find('#player-name-0').textContent, /you/);
  assert.equal(room.find('#player-connection-1').textContent, 'Seat open');
});

test('blocked storage and history produce guidance before sending a creation request', async t => {
  const { window, find } = home(t);
  let sends = 0;
  window.fetch = () => { sends++; };
  Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('Blocked'); } });
  window.history.replaceState = () => { throw new Error('Blocked'); };
  find('[data-create]').click();
  await settle();
  assert.equal(sends, 0);
  assert.match(find('#landing-error').textContent, /site data/);
});

test('a creation limit explains when to try again and does not lock players out of joining', async t => {
  const { window, find, all } = home(t);
  window.fetch = async () => Response.json({ error: 'Room limit' }, { status: 429 });
  find('[data-create]').click();
  await settle();
  assert.match(find('#landing-error').textContent, /try again in a minute/i);
  assert.ok(all('[data-create]').every(button => !button.disabled));
  find('[data-open-join]').click();
  assert.equal(find('#join-dialog').open, true);
});

test('keyboard focus follows the voting controls when a partner reveals the answers', async t => {
  const { a, b } = await session(t, 'would-you-rather');
  a.find('.cv-preference').focus();
  a.find('.cv-preference').click();
  await settle();
  assert.notEqual(a.doc.activeElement, a.doc.body);
  b.find('.cv-preference').click();
  await settle();
  await a.refresh();
  assert.equal(a.doc.activeElement.textContent, 'Next question');
});
