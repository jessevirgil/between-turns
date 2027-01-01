// Use only with the separately deployed test project. Never record invites,
// seat credentials or response bodies in verification output.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { GAME_IDS } from '../rules.mjs';

export async function exerciseRoom(origin, send = fetch) {
  let host;
  async function api(action, data, status = 200) {
    const headers = new Headers({ Origin: origin });
    const init = { method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(15_000) };
    if (host) headers.set('X-Room-Id', host.id);
    if (action === 'view') {
      init.method = 'GET';
      headers.set('X-Room-Token', data.token);
    } else {
      headers.set('Content-Type', 'application/json');
      init.body = JSON.stringify(data);
    }
    const path = '/api/rooms' + (action ? '/' + action : '');
    const response = await send(new Request(origin + path, init));
    assert.equal(response.status, status, action || 'create');
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    return response.json();
  }

  host = await api('', {}, 201);
  let closed = false;
  try {
    assert.ok(host.token && host.room.game === null);
    const recovery = randomBytes(32).toString('hex');
    const welcome = await api('join', { resumeOnly: true, rejoinKey: recovery });
    assert.deepEqual(welcome, { needsJoin: true });
    const guest = await api('join', { rejoinKey: recovery });
    assert.equal(guest.room.player, 1);
    await api('end', { token: guest.token }, 403);
    const switched = await api('switch', {
      game: 'tic-tac-toe', token: host.token, version: guest.room.version,
    });
    const move = await api('move', {
      move: { index: 4 }, token: host.token, version: switched.room.version,
    });
    const other = await api('view', { token: guest.token });
    assert.deepEqual(other.room.state, move.room.state);
    const question = 'Which animal would you draw?';
    const shared = await api('prompt', {
      action: 'share', question, token: host.token, version: move.room.version,
    });
    let version = shared.room.version;
    for (const game of GAME_IDS) {
      const { room: changed } = await api('switch', { version, game, token: host.token });
      version = changed.version;
      const { room } = await api('view', { token: guest.token });
      assert.equal(room.game, game);
      assert.ok(room.id === host.id && room.state);
      assert.deepEqual(room.prompts, { question });
      assert.ok(!JSON.stringify(room).includes(host.token));
      if (game === 'ultimate-tic-tac-toe') {
        const tokens = [host.token, guest.token];
        // The second player can choose any board, even after a corner move.
        for (const [turn, board, index] of [[room.state.turn, 4, 0], [1 - room.state.turn, 8, 4]]) {
          const moved = await api('move', { version, token: tokens[turn], move: { board, index } });
          version = moved.room.version;
          const seen = await api('view', { token: tokens[1 - turn] });
          assert.equal(seen.room.state.boards[board][index], turn);
          assert.deepEqual(seen.room.state.lastMove, { board, index });
        }
      }
      if (game === 'wildwood-cards') {
        const hands = [changed.state, room.state];
        const turn = room.state.turn;
        const active = hands[turn];
        assert.ok(hands.every(state => state.hand.length === 7 && state.otherCount === 7));
        assert.ok(active.hand.every(c => !hands[1 - turn].hand.some(other => other.id === c.id)));
        const card = active.hand.find(c => active.playable.includes(c.id));
        const move = card ? { action: 'play', card: card.id, suit: card.suit === null ? 'leaf' : undefined }
          : { action: 'draw' };
        const played = await api('move', { version, token: turn ? guest.token : host.token, move });
        version = played.room.version;
        const seen = await api('view', { token: turn ? host.token : guest.token });
        assert.equal(seen.room.state.otherCount, card ? 6 : 8);
        assert.deepEqual(seen.room.state.top, played.room.state.top);
        if (card) {
          const extra = card.rank === '+4' ? 4 : card.rank === '+2' ? 2 : 0;
          const again = extra > 0 || card.rank === 'hop' || card.rank === 'reverse';
          assert.equal(seen.room.state.hand.length, 7 + extra);
          assert.equal(seen.room.state.turn, again ? turn : 1 - turn);
          assert.equal(seen.room.state.suit, card.suit ?? 'leaf');
        }
      }
    }
    const back = await api('join', { rejoinKey: recovery, resumeOnly: true });
    assert.ok(back.token === guest.token && back.room.player === 1);
    await api('prompt', { action: 'skip', token: guest.token, version });
    const hidden = await api('view', { token: guest.token });
    assert.deepEqual(hidden.room.prompts, { question: null });
    assert.deepEqual(await api('end', { token: host.token }), { ended: true });
    closed = true;
    await api('join', { rejoinKey: recovery }, 404);
  } finally {
    if (!closed) await api('end', { token: host.token }).catch(() => {});
  }
}

export async function checkDeployment(origin, send = fetch) {
  // Confirm the test banner and privacy headers before making any writes.
  for (const path of ['/', '/room']) {
    const page = await send(new Request(origin + path, { redirect: 'error', signal: AbortSignal.timeout(15_000) }));
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
    assert.match(page.headers.get('x-robots-tag') ?? '', /noindex/);
    assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
    const html = await page.text();
    assert.ok(html.includes('<html data-test-site ') && html.includes('Use made-up information only.'),
      'Test site marker missing. No room was created.');
  }
  await exerciseRoom(origin, send);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const url = new URL(process.argv[2]);
    assert.ok(url.protocol === 'https:' && url.hostname.endsWith('.vercel.app') && url.pathname === '/'
      && !url.port && !url.username && !url.password && !url.hash && !url.search);
    await checkDeployment(url.origin);
    console.log('Verified two seats, moves, %d games, custom prompt, rejoin and closure.', GAME_IDS.length);
  } catch (error) {
    console.error('Test deployment check failed. Verify the Vercel project URL, access and Neon configuration.');
    if (error.code === 'ERR_ASSERTION' && typeof error.actual === 'number') {
      console.error('Unexpected response status:', error.actual);
    }
    process.exitCode = 1;
  }
}
