import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setImmediate as settle } from 'node:timers/promises';
import { buildSync } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createHandler } from '../rooms.mjs';
import { localDatabase } from '../local-db.mjs';
import { GAME_IDS, isFreePlay } from '../rules.mjs';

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

async function createRoom(t, game, prepare) {
  const { DB, database } = localDatabase();
  t.after(() => database.close());
  let now = Date.now();
  const handler = createHandler(new Map(), () => now);
  const fetch = (path, init) => handler(new Request(new URL(path, origin), init), { DB });
  const response = await fetch('/api/rooms', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game }),
  });
  const { id, token } = await response.json();
  const saved = () => JSON.parse(database.prepare('SELECT payload FROM rooms WHERE id = ?').get(id)?.payload ?? null);
  if (prepare) {
    const room = saved();
    prepare(room.state);
    database.prepare('UPDATE rooms SET payload = ? WHERE id = ?').run(JSON.stringify(room), id);
  }
  return { id, token, fetch, saved, advance(ms) { now += ms; } };
}

// Share only persistent site data between visits. Each open gets a fresh tab
// with empty session storage and history, just like following the invite again.
async function visit(t, { id, fetch }, { seat, storage = {}, blocked = false, legacy = false, preview = false, trace } = {}) {
  const tab = page(t, (legacy ? '/room/' : '/room#') + id, read('room.html'));
  const w = tab.window;
  w.TextEncoder = TextEncoder;
  Object.defineProperty(w.crypto, 'subtle', { value: crypto.subtle });
  if (blocked) {
    Object.defineProperty(w, 'localStorage', { get() { throw new Error('Blocked'); } });
  } else {
    for (const [name, value] of Object.entries(storage)) w.localStorage.setItem(name, value);
  }
  const joined = Promise.withResolvers();
  const welcome = tab.find('#guest-welcome');
  const observer = new w.MutationObserver(() => {
    if (welcome.hidden) return;
    observer.disconnect();
    if (preview) joined.resolve(null);
    else tab.find('#join-room').click();
  });
  observer.observe(welcome, { attributes: true, attributeFilter: ['hidden'] });
  w.fetch = async (path, init) => {
    const response = await fetch(path, init);
    if (trace) trace.push({ path, body: init.body, response: await response.clone().json() });
    if (path.endsWith('/join')) {
      const body = JSON.parse(init.body);
      if (!body.resumeOnly || !(await response.clone().json()).needsJoin) joined.resolve(body);
    }
    return response;
  };
  if (seat) w.sessionStorage.setItem('sbs-room:' + id, seat);
  w.eval(bundle);
  tab.credentials = await joined.promise;
  observer.disconnect();
  await settle();
  tab.close = () => {
    const data = { ...w.localStorage };
    w.close();
    return data;
  };
  return tab;
}

async function session(t, game, prepare) {
  const site = await createRoom(t, game, prepare);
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
    assert.equal(tab.find('#invite-link').value, origin + '/room#' + id);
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

test('only the host can publish and only the chosen question leaves the tab, including on guest rejoin', async t => {
  const site = await createRoom(t, null);
  const trace = [];
  const a = await visit(t, site, { seat: site.token, trace });
  const b = await visit(t, site, { trace });
  assert.equal(b.find('#open-lobby-prompts').hidden, true);
  b.find('#open-lobby-prompts').click();
  assert.equal(b.find('#prompt-settings').open, false);
  a.find('#open-lobby-prompts').click();
  a.set('#prompt-deck', 'custom');
  a.set('#custom-prompts', 'Private test phrase?\nAn easy win?');
  a.find('#save-prompts').click();
  assert.equal(a.find('#prompt-settings').open, true);
  assert.match(a.find('#prompt-settings-error').textContent, /Choose one/);
  a.set('#custom-choice', 'An easy win?');
  assert.equal(a.find('#custom-preview').textContent, 'An easy win?');
  a.set('#custom-prompts', 'Private test phrase?\nAn easy win?\nAnother?');
  assert.equal(a.find('#custom-choice').value, '');
  a.set('#custom-choice', 'An easy win?');
  a.find('#save-prompts').click();
  await settle();
  await b.refresh();
  assert.equal(b.find('#prompt-question').textContent, 'An easy win?');
  assert.equal(b.find('#prompt-next').hidden, true);
  assert.equal(a.find('#custom-prompts').value, '');
  assert.deepEqual(site.saved().prompts, { deck: 'custom', question: 'An easy win?' });
  const back = await visit(t, site, { storage: b.close(), trace });
  assert.equal(back.find('#prompt-question').textContent, 'An easy win?');
  back.find('#prompt-skip').click();
  await settle();
  await a.refresh();
  assert.equal(a.find('#prompt-card').hidden, true);
  assert.doesNotMatch(JSON.stringify(site.saved()), /An easy win/);
  a.find('#open-lobby-prompts').click();
  assert.match(a.find('#custom-prompts').value, /Private test phrase/);
  a.set('#prompt-deck', 'off');
  a.find('#save-prompts').click();
  await settle();
  await back.refresh();
  assert.equal(site.saved().prompts, null);
  assert.ok(trace.every(entry => !entry.path.includes(site.id)));
  assert.doesNotMatch(JSON.stringify(trace), /Private test phrase|Another\?/);
  assert.doesNotMatch(JSON.stringify(a.window.localStorage), /Private test phrase/);
  assert.doesNotMatch(back.doc.body.innerHTML, /Private test phrase|An easy win/);
});

test('a stale prompt editor cannot overwrite the host’s settings in another tab after polling', async t => {
  const site = await session(t, null);
  const { a, saved } = site;
  const b = await visit(t, site, { seat: site.token });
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
  assert.match(b.find('#prompt-settings-error').textContent, /prompt changed/);
});

test('a built-in prompt can still appear automatically and be dismissed by the guest', async t => {
  const { a, b, saved } = await session(t, 'tic-tac-toe');
  a.find('#open-prompts').click();
  a.set('#prompt-deck', 'check-in');
  a.set('#prompt-frequency', 'turn');
  a.find('#save-prompts').click();
  await settle();
  assert.equal(a.find('#prompt-card').hidden, true);
  b.find('#board-size').click();
  a.all('.tic-cell')[2].click();
  await settle();
  await b.refresh();
  assert.ok(saved().prompts.question);
  assert.equal(b.find('#prompt-question').textContent, saved().prompts.question);
  assert.equal(b.find('#prompt-next').hidden, true);
  assert.equal(b.find('#prompt-skip').disabled, false);
  b.find('#prompt-skip').click();
  await settle();
  await a.refresh();
  assert.equal(a.find('#prompt-card').hidden, true);
  assert.equal(saved().prompts.question, null);
  assert.equal(saved().prompts.deck, 'check-in');
  assert.equal(b.doc.activeElement, b.find('#game-status'));
  assert.equal(b.find('#board-size-label').textContent, 'Restore');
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

function home(t, html = read('index.html')) {
  const tab = page(t, '/', html);
  const location = { origin, assign(path) { location.path = path; }, reload() { location.reloaded = true; } };
  const { window } = tab;
  window.Function('window', read('landing.js'))({ location, addEventListener: () => {} });
  return { ...tab, location };
}

test('the test site accepts only its own invites, even when a legacy Site URL is pasted', t => {
  const html = read('index.html').replace('<html ', '<html data-test-site ');
  const { window, location, set, find } = home(t, html);
  const invite = '/room#0123456789abcdef01234567';
  for (const host of ['between-turns.hometownrival.chatgpt.site', 'side-by-side-games.hometownrival.chatgpt.site',
    'different.vercel.app', 'test.invalid']) {
    set('#join-input', 'https://' + host + invite);
    find('#join-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    assert.equal(location.path, host === 'test.invalid' ? invite : undefined);
  }
});

test('pasted invitations accept normal messages and omitted schemes, but reject other hosts and ambiguous rooms', t => {
  const { set, find, window, location } = home(t);
  const path = '/room/0123456789abcdef01234567';
  const invite = '/room#0123456789abcdef01234567';
  function join(text) {
    location.path = null;
    set('#join-input', text);
    find('#join-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    return location.path;
  }
  for (const text of [path, origin + path, invite, origin + invite, 'Join ' + origin + invite + '.',
    'test.invalid' + path, 'Join me! ' + origin + path + '.',
    '(test.invalid' + path + ')', 'Join:\n' + origin + path]) {
    assert.equal(join(text), invite, text);
    assert.equal(find('#join-input').value, '');
  }
  for (const text of ['https://side-by-side-games.hometownrival.chatgpt.site' + path + '?abc=123',
    'https://between-turns.hometownrival.chatgpt.site' + invite,
    'https://between-turns-dev.vercel.app' + invite, 'https://example.com' + path, 'test.invalid.example.com' + path, 'https://example.com' + invite,
    origin + invite + '?x', origin + invite + ' ' + origin + path.replace('1', '3'),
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
  const path = '/room#' + complete.id;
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

async function switchActivity(tab, game) {
  tab.find(tab.find('#game-panel').hidden ? '#choose-game' : '#change-game').click();
  tab.find('#game-options input[value="' + game + '"]').click();
  tab.find('#switch-game').click();
  await settle();
  assert.equal(tab.find('#game-picker').open, false);
  assert.equal(tab.find('#game-board').dataset.game, game);
}

function press(tab, element, key) {
  element.dispatchEvent(new tab.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function pointEvent(tab, node, type, clientX, clientY) {
  const event = new tab.window.MouseEvent(type, { clientX, clientY, detail: 1, bubbles: true, cancelable: true });
  Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' } });
  node.dispatchEvent(event);
}

test('each game can fill one player’s window without replacing the board, changing the room or resizing the other view', async t => {
  const { a, b, saved } = await session(t, null);
  assert.equal(a.find('#game-panel').hidden, true);
  const size = b.find('#board-size');
  assert.equal(size.getAttribute('aria-controls'), 'game-board');
  const invite = b.find('#invite-link').value;
  for (const game of GAME_IDS) {
    await switchActivity(a, game);
    await b.refresh();
    const root = b.find('#game-board').firstElementChild;
    const snapshot = saved();
    assert.ok(root, game);
    assert.equal(b.find('#game-board').dataset.game, game);
    assert.equal(size.getAttribute('aria-expanded'), 'false');
    assert.equal(b.find('#board-size-label').textContent, 'Enlarge');
    size.click();
    assert.equal(size.getAttribute('aria-expanded'), 'true');
    assert.equal(b.find('#board-size-label').textContent, 'Restore');
    assert.equal(b.find('#game-bar #game-title').textContent, a.find('#game-title').textContent);
    assert.equal(b.find('#game-bar #new-round'), b.find('#new-round'));
    assert.equal(a.find('#board-size').getAttribute('aria-expanded'), 'false');
    for (const [seat, tab] of [a, b].entries()) {
      const expected = isFreePlay(game) ? 'together' : snapshot.state.turn === seat ? 'active' : 'waiting';
      assert.equal(tab.find('#game-status').dataset.tone, expected, game);
    }
    assert.equal(b.find('#game-board').firstElementChild, root);
    assert.equal(b.find('#invite-link').value, invite);
    assert.deepEqual(saved(), snapshot);
  }
  size.click();
  assert.equal(b.find('.room-heading #game-title'), b.find('#game-title'));
  assert.equal(b.find('.room-actions #new-round'), b.find('#new-round'));
  assert.equal(b.doc.activeElement, size);
});

test('the enlarged turn cue follows the local seat and clears during pauses and at the end of a round', async t => {
  const { a, b, advance } = await session(t, 'tic-tac-toe');
  const status = tab => [tab.find('#game-status').dataset.tone, tab.find('#status-title').textContent];
  for (const tab of [a, b]) tab.find('#board-size').click();
  assert.deepEqual(status(a), ['active', 'Your turn']);
  assert.deepEqual(status(b), ['waiting', 'Their turn']);
  advance(31_000);
  await a.refresh();
  assert.equal(status(a)[0], 'pause');
  await b.refresh();
  await a.refresh();
  for (const [index, current, next] of [[0, a, b], [3, b, a], [1, a, b], [4, b, a], [2, a, b]]) {
    assert.deepEqual(status(current), ['active', 'Your turn']);
    assert.deepEqual(status(next), ['waiting', 'Their turn']);
    current.all('.tic-cell')[index].click();
    await settle();
    await next.refresh();
  }
  for (const tab of [a, b]) assert.equal(status(tab)[0], 'finished');
});

test('resizing preserves a guess and Escape exits only after in-game dialogs close', async t => {
  const { a, b } = await session(t, 'draw-guess');
  const field = b.find('.session-guess-form input');
  field.value = 'a lighthouse';
  const size = b.find('#board-size');
  size.click();
  assert.equal(b.find('#game-panel #play-privacy').hidden, false);
  stroke(a, 2);
  await settle();
  await b.refresh();
  assert.equal(b.find('.session-guess-form input'), field);
  assert.equal(field.value, 'a lighthouse');
  b.find('#new-round').click();
  assert.equal(b.find('#restart-dialog').open, true);
  press(b, b.find('#keep-playing'), 'Escape');
  assert.equal(size.getAttribute('aria-expanded'), 'true');
  b.find('#keep-playing').click();
  press(b, field, 'Escape');
  assert.equal(size.getAttribute('aria-expanded'), 'false');
  assert.equal(b.find('.room-heading #play-privacy').hidden, false);
  assert.equal(field.value, 'a lighthouse');
  assert.equal(b.doc.activeElement, size);
});

test('a new round stays enlarged and keeps the turn controls on the same invite', async t => {
  const { a, b, saved } = await session(t, 'tic-tac-toe');
  const invite = a.find('#invite-link').value;
  a.find('#board-size').click();
  a.all('.tic-cell')[0].click();
  await settle();
  await b.refresh();
  assert.equal(b.all('.tic-cell')[0].dataset.mark, '0');
  const previous = saved().round;
  a.find('#game-bar #new-round').click();
  a.find('#confirm-restart').click();
  await settle();
  await b.refresh();
  assert.notEqual(saved().round, previous);
  assert.equal(a.find('#board-size').getAttribute('aria-expanded'), 'true');
  assert.equal(b.find('#board-size').getAttribute('aria-expanded'), 'false');
  assert.equal(a.find('#invite-link').value, invite);
  assert.equal(b.find('#status-title').textContent, 'Your turn');
});

test('both lists offer all activities in order, with filters and a working guide on each switch', async t => {
  const landing = home(t);
  const { a, b } = await session(t, 'vision-board');
  const names = landing.all('.game-card h3').map(el => el.textContent);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en')));
  assert.deepEqual(a.all('#game-options label > span:first-of-type').map(el => el.textContent), names);
  const input = landing.find('#catalog-search');
  assert.ok(names.includes('Tic-Tac-Toe') && names.includes('Color Links'));
  assert.ok(!names.includes('Wildwood Cards'));
  for (const term of ['wildwood', 'Un', 'uno', 'ultimate tic tac toe']) {
    input.value = term;
    input.dispatchEvent(new landing.window.Event('input', { bubbles: true }));
    const title = term.startsWith('ultimate') ? 'Ultimate Tic-Tac-Toe' : 'Un';
    assert.deepEqual(landing.all('.game-card:not([hidden]) h3').map(node => node.textContent), [title]);
    const search = a.find('#game-search');
    search.value = term;
    search.dispatchEvent(new a.window.Event('input', { bubbles: true }));
    assert.deepEqual(a.all('.game-option:not([hidden]) > span:first-of-type').map(node => node.textContent), [title]);
  }
  landing.find('[value="cooperative"]').click();
  assert.equal(landing.find('#catalog-summary').textContent, 'No matching games.');
  input.value = 'vision board';
  input.dispatchEvent(new landing.window.Event('input', { bubbles: true }));
  assert.equal(landing.find('#catalog-summary').textContent, '1 game');
  const invite = a.find('#invite-link').value;
  for (const game of ['build-a-world', 'wildwood-cards', 'ultimate-tic-tac-toe', 'discover-your-strengths', 'vision-board']) {
    a.find('#how-to-play').open = true;
    await switchActivity(a, game);
    await b.refresh();
    for (const tab of [a, b]) {
      assert.equal(tab.find('#invite-link').value, invite);
      assert.equal(tab.find('#game-board').dataset.game, game);
      assert.equal(tab.find('#how-to-play').hidden, false);
      assert.equal(tab.find('#how-to-play').open, false);
      assert.ok(tab.all('#guide-steps li').length > 1);
    }
  }
});

for (const [game, key] of [['build-a-world', 'robot'], ['vision-board', 'book']]) {
  test(game + ' supports tap, keyboard, dragging, rejoin and a shared clear confirmation', async t => {
    const site = await session(t, game);
    const { a, b, saved } = site;
    const stage = a.find('.scene-canvas');
    const surface = a.find('.scene-surface');
    stage.getBoundingClientRect = () => ({ left: 10, top: 80, width: 300, height: 200 });
    const item = a.find('.scene-item[data-picture="' + key + '"]');
    assert.equal(item.hidden, false);
    assert.equal(a.find('#new-round').disabled, true);
    pointEvent(a, item, 'click', 10, 352);
    pointEvent(a, surface, 'click', 70, 130);
    await settle();
    assert.deepEqual(saved().state.pieces, [{ id: 0, key, x: 200, y: 250, size: 1 }]);
    await b.refresh();
    const piece = b.find('button.scene-piece');
    piece.focus();
    press(b, piece, 'ArrowRight');
    assert.equal(b.doc.activeElement, b.find('.scene-surface'));
    press(b, b.doc.activeElement, 'ArrowDown');
    b.find('[aria-label="Large"]').click();
    b.find('.scene-surface').click();
    await settle();
    assert.deepEqual(saved().state.pieces, [{ id: 0, key, x: 250, y: 300, size: 2 }]);
    await a.refresh();
    const original = a.find('button.scene-piece');
    assert.equal(original.dataset.latest, 'true');
    assert.equal(original.dataset.size, '2');
    pointEvent(a, original, 'pointerdown', 85, 140);
    pointEvent(a, original, 'pointermove', 125, 150);
    await a.refresh();
    pointEvent(a, original, 'pointerup', 220, 200);
    pointEvent(a, original, 'click', 220, 200);
    await settle();
    assert.deepEqual(saved().state.pieces, [{ id: 0, key, x: 700, y: 600, size: 2 }]);
    assert.equal(a.find('.scene-tools').hidden, true);
    pointEvent(a, item, 'pointerdown', 90, 300);
    pointEvent(a, item, 'pointermove', 97, 210);
    pointEvent(a, item, 'pointerup', 97, 210);
    await settle();
    assert.equal(saved().state.pieces.length, 2);
    const rejoined = await visit(t, site, { storage: b.close() });
    assert.equal(rejoined.all('button.scene-piece').length, 2);
    const last = rejoined.all('button.scene-piece').at(-1);
    press(rejoined, last, 'Delete');
    await settle();
    assert.equal(saved().state.pieces.length, 1);
    await a.refresh();
    const oldInvite = a.find('#invite-link').value;
    await switchActivity(a, 'tic-tac-toe');
    await switchActivity(a, game);
    assert.equal(a.find('#invite-link').value, oldInvite);
    assert.equal(a.find('button.scene-piece').dataset.picture, key);
    a.find('#new-round').click();
    assert.equal(a.find('#restart-dialog').open, true);
    a.find('#keep-playing').click();
    assert.equal(saved().state.pieces.length, 1);
    a.find('#new-round').click();
    a.find('#confirm-restart').click();
    await settle();
    await rejoined.refresh();
    assert.equal(a.find('#restart-dialog').open, false);
    assert.equal(rejoined.all('button.scene-piece').length, 0);
    const add = rejoined.find('.scene-item[data-picture="' + key + '"]');
    add.focus();
    add.click();
    press(rejoined, rejoined.doc.activeElement, 'ArrowLeft');
    press(rejoined, rejoined.doc.activeElement, 'Escape');
    assert.equal(rejoined.doc.activeElement, add);
    assert.equal(saved().state.pieces.length, 0);
    add.click();
    rejoined.find('.scene-surface').click();
    await settle();
    await a.refresh();
    a.find('button.scene-piece').click();
    a.find('.scene-remove').click();
    await settle();
    assert.equal(saved().state.pieces.length, 0);
  });
}

test('story choices, a pass, the optional follow-up and an early finish work on both screens', async t => {
  const site = await session(t, 'discover-your-strengths');
  const { a, b, saved } = site;
  a.find('[data-choice="other"]').click();
  await settle();
  await b.refresh();
  assert.equal(b.find('.story-reveal').hidden, true);
  assert.equal(b.find('.story-talk').hidden, true);
  const host = await visit(t, site, { storage: a.close() });
  assert.equal(host.find('[data-choice="other"]').getAttribute('aria-pressed'), 'true');
  b.find('[data-choice="pass"]').click();
  await settle();
  await host.refresh();
  for (const tab of [b, host]) {
    assert.equal(tab.find('.story-reveal').hidden, false);
    assert.equal(tab.find('.story-talk').hidden, false);
    assert.equal(tab.find('.story-talk').open, false);
    assert.ok(tab.find('.story-talk p').textContent.endsWith('?'));
    assert.equal(tab.find('.story-result p').textContent, 'Something else');
    assert.equal(tab.all('.story-result p')[1].textContent, 'Pass');
  }
  host.find('.story-talk').open = true;
  assert.equal(b.find('.story-talk').open, false);
  const first = host.find('.story-text').textContent;
  host.find('.story-actions .primary-button').click();
  await settle();
  await b.refresh();
  assert.notEqual(first, b.find('.story-text').textContent);
  assert.equal(host.find('.story-talk').open, false);
  host.find('[data-choice="0"]').click();
  await settle();
  await b.refresh();
  b.find('.story-actions .quiet-button').click();
  await settle();
  await host.refresh();
  assert.equal(saved().state.result, 'finished');
  assert.deepEqual(saved().state.votes, [null, null]);
  assert.equal(host.find('.story-reveal').hidden, true);
  b.find('#new-round').click();
  await settle();
  await host.refresh();
  assert.equal(host.find('[data-choice="0"]').disabled, false);
  assert.equal(saved().state.result, null);
});

test('Un lets players cancel or choose a Wild, play special cards, call Un and finish', async t => {
  const site = await session(t, 'wildwood-cards', state => {
    const deck = [...state.stock, ...state.hands.flat(), ...state.pile];
    const deal = (suit, rank) => deck.splice(deck.findIndex(c => c.suit === suit && c.rank === rank), 1)[0];
    state.suit = 'wave';
    state.pile = [deal('wave', 2)];
    state.hands = [
      [deal(null, 'rainbow'), deal('leaf', 5)],
      [deal('leaf', 'hop'), deal('leaf', '+2'), deal('leaf', 5)],
    ];
    const extra = [deal('wave', 3), deal('wave', 4)];
    state.stock = [...deck, ...extra];
  });
  const { a, b, saved } = site;
  const rainbow = a.find('.wood-hand [data-rank="rainbow"]');
  assert.equal(a.find('.wood-hand [data-rank="5"]').disabled, true);
  assert.equal(b.find('.wood-hand button:not(:disabled)'), null);
  rainbow.click();
  assert.equal(a.find('.wood-colors').hidden, false);
  assert.equal(b.find('.wood-colors').hidden, true);
  await a.refresh();
  press(a, a.doc.activeElement, 'Escape');
  assert.equal(a.doc.activeElement, rainbow);
  assert.equal(saved().state.hands[0].length, 2);
  rainbow.click();
  a.find('.wood-color[data-suit="leaf"]').click();
  await settle();
  await b.refresh();
  assert.equal(b.find('.wood-top').dataset.rank, 'rainbow');
  assert.equal(b.find('.wood-match').dataset.suit, 'leaf');
  assert.equal(a.find('.wood-hand-title .wood-call').hidden, false);
  assert.equal(b.find('.wood-opponent .wood-call').hidden, false);
  assert.match(b.find('#last-move-status').textContent, /Un! Your partner has one card/);
  b.find('.wood-hand [data-rank="hop"]').click();
  await settle();
  assert.equal(b.find('#status-title').textContent, 'Your turn');
  b.find('.wood-hand [data-rank="+2"]').click();
  await settle();
  const host = await visit(t, site, { storage: a.close() });
  assert.equal(host.all('.wood-hand button').length, 3);
  assert.equal(host.find('.wood-hand-title .wood-call').hidden, true);
  assert.equal(host.find('.wood-opponent .wood-call').hidden, false);
  assert.match(host.find('.wood-last').textContent, /drew two cards and lost a turn/);
  assert.equal(host.find('.wood-top').dataset.latest, 'true');
  assert.equal(host.find('#status-title').textContent, 'Their turn');
  assert.equal(host.find('.wood-hand button:enabled'), null);
  assert.equal(host.find('.wood-draw').disabled, true);
  assert.equal(b.find('#status-title').textContent, 'Your turn');
  assert.match(b.find('.wood-last').textContent, /drew two cards\. Play again/);
  b.find('.wood-hand [data-rank="5"]').click();
  await settle();
  await host.refresh();
  assert.equal(saved().state.winner, 1);
  assert.equal(b.find('#status-title').textContent, 'You won this round!');
  assert.equal(host.find('#status-title').textContent, 'The other player won this round');
});

test('Un lets you reverse twice, cancel or play a Wild Draw Four, and lead with your chosen color', async t => {
  const site = await session(t, 'wildwood-cards', state => {
    const deck = [...state.stock, ...state.hands.flat(), ...state.pile];
    const deal = (suit, rank) => deck.splice(deck.findIndex(c => c.suit === suit && c.rank === rank), 1)[0];
    state.suit = 'wave';
    state.pile = [deal('wave', 2)];
    state.hands = [
      [deal('wave', 'reverse'), deal('leaf', 'reverse'), deal(null, '+4'), deal('sun', 5), deal('leaf', 3)],
      [deal(null, '+4'), deal('sun', 8)],
    ];
    state.stock = deck;
  });
  const { a, b, saved } = site;
  const reverse = a.find('.wood-hand [data-rank="reverse"][data-suit="wave"]');
  assert.equal(reverse.getAttribute('aria-label'), 'Blue wave Reverse');
  reverse.click();
  await settle();
  await b.refresh();
  assert.equal(b.find('.wood-top').dataset.rank, 'reverse');
  assert.match(b.find('.wood-last').textContent, /played Reverse and goes again/);
  assert.equal(a.find('#status-title').textContent, 'Your turn');
  a.find('.wood-hand [data-rank="reverse"]').click();
  await settle();
  const before = saved();
  assert.equal(before.state.suit, 'leaf');
  const wild = a.find('.wood-hand [data-rank="+4"]');
  assert.equal(wild.getAttribute('aria-label'), 'Wild Draw Four');
  a.find('#board-size').click();
  wild.click();
  await a.refresh();
  assert.equal(a.find('.wood-colors').hidden, false);
  assert.match(a.find('.wood-colors h3').textContent, /Wild Draw Four/);
  assert.equal(b.find('.wood-colors').hidden, true);
  press(a, a.doc.activeElement, 'Escape');
  assert.equal(a.doc.activeElement, wild);
  assert.equal(a.find('#board-size').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(saved().state, before.state);
  wild.click();
  a.find('.wood-color[data-suit="sun"]').click();
  await settle();
  const guest = await visit(t, site, { storage: b.close() });
  assert.equal(guest.find('.wood-top').getAttribute('aria-label'), 'Top card, Wild Draw Four');
  assert.equal(guest.find('.wood-match').textContent, 'Yellow sun');
  assert.equal(guest.all('.wood-hand button').length, 6);
  assert.equal(guest.find('.wood-hand button:enabled'), null);
  assert.equal(guest.find('.wood-draw').disabled, true);
  assert.match(guest.find('#last-move-status').textContent, /picked yellow sun\. You drew four cards and lost a turn/);
  assert.match(a.find('.wood-last').textContent, /Your partner drew four cards\. Play again/);
  assert.equal(a.find('#game-status').dataset.tone, 'active');
  assert.equal(guest.find('#game-status').dataset.tone, 'waiting');
  assert.equal(a.find('.wood-hand [data-suit="leaf"]').disabled, true);
  a.find('.wood-hand [data-suit="sun"]').click();
  await settle();
  await guest.refresh();
  assert.equal(guest.find('#status-title').textContent, 'Your turn');
  assert.equal(a.find('#game-status').dataset.tone, 'waiting');
  assert.equal(guest.find('#game-status').dataset.tone, 'active');
  assert.equal(guest.find('.wood-hand [data-rank="+4"]').disabled, false);
  assert.equal(saved().state.turn, 1);
});

test('a first-time guest sees the privacy note before taking a seat and an old invite remains usable', async t => {
  const site = await createRoom(t, 'tic-tac-toe');
  const trace = [];
  const guest = await visit(t, site, { preview: true, trace, legacy: true });
  assert.equal(trace.length, 0);
  assert.deepEqual({ ...guest.window.localStorage }, {});
  assert.equal(site.saved().seats[1], null);
  assert.equal(guest.find('#room').hidden, true);
  assert.match(guest.find('#guest-welcome').textContent, /private details/);
  assert.match(guest.find('#guest-welcome').textContent, /4 hours/);
  assert.match(guest.find('#room-privacy').textContent, /cleanup/);
  assert.match(guest.find('#notice-detail').textContent, /name or account/);
  const joined = Promise.withResolvers();
  const fetch = guest.window.fetch;
  guest.window.fetch = async (...args) => {
    const result = await fetch(...args);
    joined.resolve();
    return result;
  };
  guest.find('#join-room').click();
  guest.find('#join-room').click();
  await joined.promise;
  await settle();
  assert.equal(trace.length, 1);
  assert.equal(trace[0].path, '/api/rooms/join');
  assert.equal(guest.window.location.pathname, '/room');
  assert.equal(guest.window.location.hash, '#' + site.id);
  assert.equal(guest.find('#room').hidden, false);
  assert.equal(guest.find('#room-privacy').parentElement.id, 'room-footer');
  assert.equal(guest.find('#end-room').hidden, true);
  assert.equal(guest.find('#open-prompts').hidden, true);
  const storage = guest.close();
  const resumed = await visit(t, site, { storage, preview: true });
  assert.equal(resumed.credentials.resumeOnly, true);
  assert.equal(resumed.find('#room').hidden, false);
  const another = await createRoom(t, 'tile-match');
  const second = await visit(t, another, { storage, preview: true });
  assert.equal(second.find('#guest-welcome').hidden, false);
  assert.equal(another.saved().seats[1], null);
});

test('only the host can end a lobby and cancel always keeps the same invitation', async t => {
  const site = await session(t, null);
  const { a, b } = site;
  assert.equal(a.find('#end-room').hidden, false);
  assert.equal(b.find('#end-room').hidden, true);
  b.find('#end-room').click();
  assert.equal(b.find('#end-dialog').open, false);
  const before = site.saved();
  const invite = a.find('#invite-link').value;
  a.find('#end-room').click();
  assert.equal(a.find('#end-dialog').open, true);
  assert.equal(a.doc.activeElement, a.find('#cancel-end'));
  a.find('#cancel-end').click();
  assert.equal(a.doc.activeElement, a.find('#end-room'));
  assert.equal(a.find('#invite-link').value, invite);
  assert.deepEqual(site.saved(), before);
  site.advance(40_000);
  await a.refresh();
  assert.equal(a.find('#player-connection-1').textContent, 'Reconnecting');
  a.find('#end-room').click();
  a.find('#confirm-end').click();
  await settle();
  assert.equal(site.saved(), null);
  await b.refresh();
  for (const tab of [a, b]) {
    assert.equal(tab.find('#room').hidden, true);
    assert.equal(tab.find('#notice-title').textContent, 'This room is closed');
    assert.equal(tab.doc.activeElement, tab.find('#notice-title'));
    assert.equal(tab.find('#invite-link').value, '');
    assert.equal(tab.window.location.hash, '#closed');
    assert.equal(tab.window.history.state, null);
    assert.equal(tab.window.sessionStorage.length, 0);
    assert.ok(!JSON.stringify(tab.window.localStorage).includes(site.id));
  }
  const rejoin = await visit(t, site, { storage: b.close() });
  assert.equal(rejoin.find('#notice-title').textContent, 'This room is closed');
});

test('ending play clears both boards, open dialogs and shared questions but keeps deliberately saved decks only on the host', async t => {
  const site = await createRoom(t, 'draw-guess');
  const trace = [];
  const a = await visit(t, site, { seat: site.token, trace });
  const b = await visit(t, site, { trace });
  await a.refresh();
  assert.equal(a.find('#play-privacy').hidden, false);
  stroke(a, 1);
  await settle();
  a.find('#open-prompts').click();
  a.set('#prompt-deck', 'custom');
  a.set('#custom-prompts', 'Private marker?\nShared marker?');
  a.find('.prompt-deck-library').open = true;
  a.set('#prompt-deck-name', 'My saved deck');
  a.find('#save-prompt-deck').click();
  a.set('#custom-choice', 'Shared marker?');
  a.find('#save-prompts').click();
  await settle();
  await b.refresh();
  assert.equal(b.find('#prompt-question').textContent, 'Shared marker?');
  assert.equal(b.find('#prompt-next').hidden, true);
  assert.equal(site.saved().state.strokes.length, 1);
  const before = site.saved();
  a.find('#end-room').click();
  a.find('#cancel-end').click();
  assert.deepEqual(site.saved(), before);
  await switchActivity(a, 'tic-tac-toe');
  await b.refresh();
  assert.equal(b.find('#prompt-question').textContent, 'Shared marker?');
  assert.equal(b.find('#play-privacy').hidden, true);
  assert.doesNotMatch(JSON.stringify(trace), /Private marker|My saved deck/);
  const savedDecks = a.window.localStorage.getItem('sbs-custom-prompt-decks:v1');
  assert.match(savedDecks, /My saved deck/);
  assert.equal(b.window.localStorage.getItem('sbs-custom-prompt-decks:v1'), null);
  b.find('#change-game').click();
  a.find('#end-room').click();
  a.find('#confirm-end').click();
  await settle();
  await b.refresh();
  assert.equal(site.saved(), null);
  for (const tab of [a, b]) {
    assert.equal(tab.find('#game-board').childElementCount, 0);
    assert.equal(tab.find('#prompt-question').textContent, '');
    assert.equal(tab.find('#custom-prompts').value, '');
    assert.equal(tab.find('#game-search').value, '');
    assert.equal(tab.find('dialog[open]'), null);
    assert.equal(tab.window.sessionStorage.length, 0);
    assert.doesNotMatch(tab.doc.body.innerHTML, /Shared marker|Private marker|My saved deck/);
  }
  assert.equal(a.window.localStorage.getItem('sbs-custom-prompt-decks:v1'), savedDecks);
  const next = await createRoom(t, null);
  const host = await visit(t, next, { seat: next.token, storage: a.close() });
  assert.equal(host.find('#prompt-card').hidden, true);
  host.find('#open-lobby-prompts').click();
  host.set('#prompt-deck', 'custom');
  assert.equal(host.find('#custom-prompts').value, '');
  const picker = host.find('#saved-prompt-deck');
  host.set('#saved-prompt-deck', picker.options[1].value);
  host.find('#load-prompt-deck').click();
  assert.match(host.find('#custom-prompts').value, /Private marker/);
  assert.equal(next.saved().prompts, undefined);
});

test('both players see the idle warning with different clocks, and only the host can extend before the cap', async t => {
  const site = await session(t, 'tic-tac-toe');
  const { a, b, advance } = site;
  b.find('#board-size').click();
  const minute = 60_000;
  a.window.Date.now = () => Date.now() + 8 * 60 * minute;
  b.window.Date.now = () => Date.now() - 3 * 60 * minute;
  const refresh = () => Promise.all([a.refresh(), b.refresh()]);
  advance(109 * minute);
  await refresh();
  assert.equal(a.find('#expiry-warning').hidden, true);
  advance(minute);
  await refresh();
  for (const tab of [a, b]) {
    assert.equal(tab.find('#expiry-warning').hidden, false);
    assert.match(tab.find('#expiry-detail').textContent, /10 minutes/);
    assert.equal(tab.find('#expiry-detail').getAttribute('role'), 'status');
  }
  assert.equal(a.find('#keep-room-open').hidden, false);
  assert.equal(b.find('#keep-room-open').hidden, true);
  a.find('#keep-room-open').click();
  await settle();
  await refresh();
  assert.equal(a.find('#expiry-warning').hidden, true);
  assert.equal(b.find('#expiry-warning').hidden, true);
  assert.match(a.find('#room-time-status').textContent, /kept open/);
  advance(110 * minute);
  await refresh();
  a.find('#keep-room-open').click();
  await settle();
  advance(10 * minute);
  await refresh();
  for (const tab of [a, b]) {
    assert.equal(tab.find('#keep-room-open').hidden, true);
    assert.match(tab.find('#expiry-detail').textContent, /4-hour limit/);
  }
  a.find('#open-prompts').click();
  a.set('#prompt-deck', 'custom');
  a.set('#custom-prompts', 'Never sent?');
  advance(10 * minute);
  await refresh();
  assert.equal(site.saved(), null);
  for (const tab of [a, b]) {
    assert.equal(tab.find('#notice-title').textContent, 'This room is closed');
    assert.equal(tab.find('#game-board').childElementCount, 0);
    assert.equal(tab.doc.body.classList.contains('board-enlarged'), false);
    assert.equal(tab.find('#custom-prompts').value, '');
    assert.equal(tab.find('dialog[open]'), null);
    assert.equal(tab.window.sessionStorage.length, 0);
  }
});

test('an offline tab wakes past its deadline without exposing a stale board, private draft or seat', async t => {
  const site = await session(t, 'tic-tac-toe');
  const { a } = site;
  a.find('#open-prompts').click();
  a.set('#prompt-deck', 'custom');
  a.set('#custom-prompts', 'Private example?');
  a.window.fetch = async () => { throw new Error('offline'); };
  Object.defineProperty(a.doc, 'hidden', { value: false });
  a.window.Date.now = () => Date.now() + 121 * 60_000;
  a.doc.dispatchEvent(new a.window.Event('visibilitychange'));
  await settle();
  assert.equal(a.find('#room').hidden, true);
  assert.equal(a.find('#game-board').childElementCount, 0);
  assert.equal(a.find('#custom-prompts').value, '');
  assert.equal(a.window.sessionStorage.length, 0);
  assert.equal(a.find('#retry').hidden, false);
  assert.match(a.find('#notice-detail').textContent, /couldn’t check/);
});

test('pagehide removes the screen and temporary credentials from a recoverable tab', async t => {
  const { a, id } = await session(t, 'block-builder');
  assert.ok(a.window.sessionStorage.getItem('sbs-room:' + id));
  a.window.dispatchEvent(new a.window.PageTransitionEvent('pagehide', { persisted: true }));
  assert.equal(a.find('#room').hidden, true);
  assert.equal(a.find('#game-board').childElementCount, 0);
  assert.equal(a.window.sessionStorage.length, 0);
  assert.equal(a.find('#invite-link').value, '');
});

test('a failed end request leaves the board intact and lets the host try again', async t => {
  const { a, saved } = await session(t, 'word-guess');
  const fetch = a.window.fetch;
  a.window.fetch = async (path, init) => {
    if (path.endsWith('/end')) throw new Error('bad connection');
    return fetch(path, init);
  };
  a.find('#end-room').click();
  a.find('#confirm-end').click();
  await settle();
  assert.ok(saved());
  assert.equal(a.find('#end-dialog').open, true);
  assert.match(a.find('#end-error').textContent, /try again/);
  assert.equal(a.find('#confirm-end').disabled, false);
  a.window.fetch = fetch;
  a.find('#confirm-end').click();
  await settle();
  assert.equal(saved(), null);
});

test('Ultimate lets both players choose any open board, with keyboard access, rejoining and a clean reset', async t => {
  const site = await session(t, 'ultimate-tic-tac-toe');
  const { a, b, saved } = site;
  const cell = (tab, board, index) => tab.find('[data-board="' + board + '"] .ultimate-cell[data-index="' + index + '"]');
  const available = tab => tab.all('.ultimate-cell:not(:disabled)').length;
  assert.equal(available(a), 81);
  assert.equal(available(b), 0);
  assert.equal(a.all('.ultimate-cell[tabindex="0"]').length, 9);
  assert.match(a.find('#status-detail').textContent, /any open board/);
  assert.match(a.find('#guide-steps').textContent, /any open board/);
  cell(a, 0, 2).focus();
  press(a, a.doc.activeElement, 'ArrowRight');
  assert.equal(a.doc.activeElement, cell(a, 1, 0));
  press(a, a.doc.activeElement, 'ArrowDown');
  assert.equal(a.doc.activeElement, cell(a, 1, 3));
  const turn = async (from, to, board, index) => {
    assert.equal(cell(from, board, index).disabled, false);
    cell(from, board, index).click();
    await settle();
    await to.refresh();
    for (const tab of [from, to]) {
      assert.equal(tab.all('.ultimate-cell[data-last-move="true"]').length, 1);
      assert.equal(cell(tab, board, index).dataset.lastMove, 'true');
    }
  };
  await turn(a, b, 0, 0);
  assert.equal(available(b), 80);
  assert.equal(b.all('.ultimate-cell[tabindex="0"]').length, 9);
  await turn(b, a, 8, 1);
  await turn(a, b, 0, 4);
  await turn(b, a, 4, 4);
  await turn(a, b, 0, 8);
  assert.equal(available(b), 70);
  assert.equal(b.all('[data-board="0"] .ultimate-cell:disabled').length, 9);
  assert.equal(b.all('.ultimate-cell[data-line="true"]').length, 3);
  assert.match(b.find('#last-move-status').textContent, /X won the top left board/);
  assert.match(b.find('#status-detail').textContent, /X won the top left board. Pick any open board/);
  const guest = await visit(t, site, { storage: b.close() });
  assert.equal(available(guest), 70);
  assert.equal(cell(guest, 0, 2).disabled, true);
  await turn(guest, a, 4, 7);
  assert.ok(a.find('[data-board="0"] .ultimate-claim:not([hidden]) .mark-x'));
  assert.equal(saved().state.owners[0], 0);
  a.find('#new-round').click();
  assert.equal(a.find('#restart-dialog').open, true);
  a.find('#confirm-restart').click();
  await settle();
  await guest.refresh();
  assert.equal(available(guest), 81);
  assert.equal(available(a), 0);
  assert.equal(a.find('#latest-indicator').hidden, true);
  assert.equal(guest.find('.ultimate-claim:not([hidden])'), null);
});

test('Un keeps a playable draw private and restores the choice to play or pass after rejoining', async t => {
  const site = await session(t, 'wildwood-cards', state => {
    state.suit = 'wave';
    state.pile = [{ id: 1, suit: 'wave', rank: 0 }];
    state.stock = [{ id: 2, suit: null, rank: 'rainbow' }];
    state.hands = [[{ id: 3, suit: 'leaf', rank: 1 }], [{ id: 4, suit: 'sun', rank: 2 }]];
  });
  const { a, b, saved } = site;
  assert.equal(a.find('#game-title').textContent, 'Un');
  assert.equal(a.find('.wood-top').getAttribute('aria-label'), 'Top card, Blue wave 0');
  assert.equal(a.find('.wood-draw').disabled, false);
  a.find('.wood-draw').click();
  await settle();
  await b.refresh();
  assert.equal(b.find('.wood-pass').hidden, true);
  assert.equal(b.find('.wood-hand [data-rank="rainbow"]'), null);
  assert.equal(b.find('.wood-opponent .wood-call').hidden, true);
  const host = await visit(t, site, { storage: a.close() });
  assert.equal(host.find('.wood-pass').hidden, false);
  assert.equal(host.find('.wood-draw').disabled, true);
  assert.match(host.find('#status-detail').textContent, /new card fits/);
  const wild = host.find('.wood-hand [data-rank="rainbow"]');
  wild.click();
  await host.refresh();
  assert.equal(host.find('.wood-hand').hidden, false);
  assert.equal(host.find('.wood-hand').inert, true);
  press(host, host.doc.activeElement, 'Escape');
  assert.equal(host.doc.activeElement, wild);
  assert.equal(host.find('.wood-hand').inert, false);
  host.find('.wood-pass').click();
  await settle();
  await b.refresh();
  assert.equal(saved().state.turn, 1);
  assert.equal(host.find('.wood-pass').hidden, true);
  assert.equal(host.all('.wood-hand button').length, 2);
  assert.equal(b.find('#status-title').textContent, 'Your turn');
});
