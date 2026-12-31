import { GAME_IDS, createGame, gameView, hideMismatch, isFreePlay, playMove } from './rules.mjs';
import { configurePrompts, discardLegacyDeck, promptView, trackPromptTurn } from './prompts.mjs';
import { canApplyMove, moveTargets, recordBoardChange, revisions } from './room-sync.mjs';
import { createCleanup, creationDelay } from './room-limits.mjs';
import { libraries } from './scene-library.js';

const ROOM_IDLE_LIMIT = 2 * 60 * 60 * 1000;
const ROOM_LIFETIME = 4 * 60 * 60 * 1000;
const ONLINE_LIMIT = 30_000;
const PING_INTERVAL = 8_000;
const REVEAL_DURATION = 1_700;
const MAX_BODY_SIZE = 16 * 1024;

const HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

// Older links and tabs still work. New clients keep the invite out of paths.
const API_PATH = /^\/api\/rooms(?:\/([a-f0-9]{24}))?(?:\/(view|join|move|reset|switch|prompt|keep-open|end))?$/;
const ROOM_PAGE = /^\/room(?:\/[a-f0-9]{24})?\/?$/;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function randomHex(bytes) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function expiredRoom() {
  return new RequestError(410, 'This room has expired. Create a new room to play.');
}

function conflict() {
  return new RequestError(409, 'The room changed. Try again when the board updates.');
}

function onlinePlayers(room, now) {
  return room.seats.map((seat) => Boolean(seat && now - seat.seenAt < ONLINE_LIMIT));
}

function playerView(room, player, now, expiresAt) {
  return {
    id: room.id,
    game: room.game,
    player,
    players: room.seats.filter(Boolean).length,
    online: onlinePlayers(room, now),
    version: room.version,
    round: room.round ?? 0,
    boardVersion: revisions(room).board,
    state: room.game === null ? null : gameView(room.game, room.state, player),
    prompts: promptView(room.prompts, player === 0),
    remainingMs: expiresAt - now,
    atLifetimeLimit: expiresAt >= room.hardExpiresAt,
  };
}

async function readBody(request) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    throw new RequestError(415, 'Send the request as JSON.');
  }
  if (Number(request.headers.get('Content-Length')) > MAX_BODY_SIZE) {
    throw new RequestError(413, 'This request is too large.');
  }

  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, 'This request needs a body.');

  let bytes = 0;
  let text = '';
  const decoder = new TextDecoder();
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BODY_SIZE) {
      await reader.cancel();
      throw new RequestError(413, 'This request is too large.');
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const data = JSON.parse(text + decoder.decode());
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // Treat invalid JSON the same as an unexpected top-level value.
  }
  throw new RequestError(400, 'This request needs a valid JSON object.');
}

async function createRoom(db, game, now) {
  const token = randomHex(24);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const room = {
      id: randomHex(12),
      game,
      hardExpiresAt: now + ROOM_LIFETIME,
      seats: [{ token, seenAt: now }, null],
      version: 0,
      round: 0,
      firstTurn: 0,
      hideAt: null,
      state: game === null ? null : createGame(game),
    };

    const inserted = await db.prepare(
      'INSERT INTO rooms (id, revision, expires_at, payload) VALUES (?, 0, ?, ?) ON CONFLICT(id) DO NOTHING',
    ).bind(room.id, now + ROOM_IDLE_LIMIT, JSON.stringify(room)).run();

    if (inserted.meta.changes) {
      return { id: room.id, token, room: playerView(room, 0, now, now + ROOM_IDLE_LIMIT) };
    }
  }
  throw new RequestError(503, 'A room could not be created. Please try again.');
}

function startNextRound(room, game) {
  if (room.game === 'prompt-wheel') room.wheelLabels = room.state.labels;
  // A deliberate reset clears the active scene. Switching games only puts
  // it away, so neither player can accidentally discard a shared creation.
  const switching = game !== room.game;
  if (switching && Object.hasOwn(libraries, room.game)) {
    room.scenes ??= {};
    room.scenes[room.game] = room.state;
  }
  const saved = switching && Object.hasOwn(libraries, game) ? room.scenes?.[game] : null;
  if (room.scenes) delete room.scenes[game];
  const previousState = game === room.game ? room.state
    : game === 'prompt-wheel' ? { labels: room.wheelLabels } : undefined;
  room.firstTurn = room.game === null ? 0 : 1 - room.firstTurn;
  room.game = game;
  room.state = saved || createGame(game, room.firstTurn, previousState);
  if (game === 'prompt-wheel') delete room.wheelLabels;
  room.hideAt = null;
  recordBoardChange(room);
  room.round = room.version;
}

function playRoomMove(room, player, move) {
  const { game, state } = room;
  const { turn, result, attempts, lastMove } = state;
  const matched = game === 'tile-match' ? state.matched.length : 0;
  if (!playMove(game, state, player, move)) return false;

  const latest = state.lastMove !== lastMove ? state.lastMove : null;
  const tileRound = game === 'tile-match' && attempts !== state.attempts;
  const highlighted = latest?.event === 'capture' || latest?.event === 'match'
    || (tileRound && state.matched.length > matched);
  const turnEnded = latest?.prompt !== false && (
    turn !== state.turn || result !== state.result || tileRound || latest?.turnEnded === true || (latest && isFreePlay(game))
  );
  trackPromptTurn(room.prompts, { turnEnded, highlighted });
  return true;
}

function useRoom(room, action, body, now, expiresAt) {
  const { token } = body;
  const changes = revisions(room);
  let player = room.seats.findIndex((seat) => seat && seat.token === token);
  let changed = discardLegacyDeck(room);
  let activity = false;

  // A tab's seat token takes precedence, including for rooms opened before
  // browser recovery was available. Recovery keys are only accepted on join.
  const rejoinKey = action === 'join' ? body.rejoinKey : undefined;
  if (rejoinKey != null && (typeof rejoinKey !== 'string' || !/^[0-9a-f]{64}$/.test(rejoinKey))) {
    throw new RequestError(400, 'This browser could not restore your seat.');
  }
  const remembered = rejoinKey ? room.seats.findIndex(seat => seat?.rejoinKey === rejoinKey) : -1;
  if (player < 0) player = remembered;

  if (action === 'join' && player < 0) {
    if (token) throw new RequestError(403, 'This seat is unavailable.');
    if (body.resumeOnly) return { changed: false, data: { needsJoin: true } };
    if (room.seats[1]) throw new RequestError(409, 'This room already has two players.');
    player = 1;
    room.seats[player] = { token: randomHex(24), seenAt: now };
    room.version += 1;
    changed = true;
  }

  if (player < 0) throw new RequestError(403, 'Open the invite link to join this room.');
  if (player !== 0 && (action === 'keep-open' || (action === 'prompt' && body.action !== 'skip'))) {
    throw new RequestError(403, 'Only the host can do that.');
  }
  if (action !== 'join' && action !== 'view' &&
      (!Number.isSafeInteger(body.version) || body.version < 0 || body.version > room.version)) throw conflict();

  if (action === 'keep-open' && expiresAt < room.hardExpiresAt) {
    room.version += 1;
    activity = true;
  }

  if (action === 'prompt') {
    const saving = body.action === 'save' || body.action === 'share';
    if (body.version < (body.action === 'save' ? changes.settings : changes.prompts)) {
      throw new RequestError(409, saving
        ? 'The prompt changed. Reopen settings to see the latest question.'
        : 'The prompt changed. Check the current question before trying again.');
    }
    const alreadyOff = !room.prompts && body.action === 'save' && body.deck === 'off';
    const error = configurePrompts(room, body);
    if (error) throw new RequestError(400, error);
    if (!alreadyOff) {
      changes.prompts = ++room.version;
      if (saving) changes.settings = room.version;
      activity = true;
    }
  }

  if (action === 'switch') {
    const { game, version } = body;
    if (!GAME_IDS.includes(game)) throw new RequestError(400, 'Choose a game from the game list.');
    if (version < changes.board) throw conflict();
    if (game !== room.game) {
      startNextRound(room, game);
      activity = true;
    }
  }

  if (room.hideAt !== null && room.hideAt <= now) {
    hideMismatch(room.state);
    room.hideAt = null;
    recordBoardChange(room);
    changed = true;
  }

  const seat = room.seats[player];
  // Bind only a newly claimed or authenticated seat. Never associate the same
  // browser with both players if two older tabs already hold different seats.
  if (rejoinKey && remembered < 0) {
    seat.rejoinKey = rejoinKey;
    changed = true;
  }
  if (now - seat.seenAt >= PING_INTERVAL) {
    seat.seenAt = now;
    changed = true;
  }

  if (action === 'move' || action === 'reset') {
    if (room.game === null) throw new RequestError(409, 'Choose a game before you play.');
    if (!onlinePlayers(room, now).every(Boolean)) {
      throw new RequestError(409, 'Wait until both players are connected.');
    }
    if (action === 'move') {
      const targets = moveTargets(room.game, body.move, player);
      if (!canApplyMove(room, body.version, targets)) throw conflict();
      const previousPrompt = room.prompts?.question;
      if (!playRoomMove(room, player, body.move)) {
        throw new RequestError(409, 'That move is not available. Try another move.');
      }
      recordBoardChange(room, targets);
      if (previousPrompt !== room.prompts?.question) changes.prompts = room.version;
      if (room.state.mismatch) room.hideAt = now + REVEAL_DURATION;
    } else {
      if (body.version < changes.board) throw conflict();
      startNextRound(room, room.game);
    }
    activity = true;
  }

  // Presence pings, recovery, joining and automatic tile reveals are storage
  // changes, but only a deliberate player action can extend the deadline.
  if (activity) expiresAt = Math.min(now + ROOM_IDLE_LIMIT, room.hardExpiresAt);
  const view = playerView(room, player, now, expiresAt);
  const data = { room: view };
  if (action === 'join') {
    data.token = seat.token;
    data.canRejoin = Boolean(rejoinKey && seat.rejoinKey === rejoinKey);
  }
  return { changed: changed || activity, data, expiresAt };
}

async function openRoom(db, id, action, body, clock) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const record = await db.prepare(
      'SELECT revision, expires_at, payload FROM rooms WHERE id = ?',
    ).bind(id).first();

    if (!record) throw new RequestError(404, 'This room is unavailable. Ask for a new invite link.');
    const now = clock();
    const room = JSON.parse(record.payload);
    // During a rollout an older worker may still have moved the idle
    // deadline. Always enforce the fixed limit independently on read.
    const deadline = Math.min(record.expires_at, room.hardExpiresAt ?? Infinity);
    if (deadline <= now) {
      // Another request may already have extended a still-live room.
      const expired = await db.prepare('DELETE FROM rooms WHERE id = ? AND revision = ?')
        .bind(id, record.revision).run();
      if (expired.meta.changes) throw expiredRoom();
      continue;
    }

    if (action === 'end') {
      if (!body.token || room.seats[0].token !== body.token) {
        throw new RequestError(403, 'Only the host can end this room.');
      }
      // The host seat never changes. Delete the whole row, including parked
      // boards. Concurrent writers only UPDATE, so none can recreate the room.
      await db.prepare('DELETE FROM rooms WHERE id = ?').bind(id).run();
      return { ended: true };
    }
    // Old rows have an idle deadline but no creation timestamp. Anchor their
    // one-time cap to the last recorded activity, never the next poll.
    const legacy = !room.hardExpiresAt || deadline !== record.expires_at;
    room.hardExpiresAt ??= record.expires_at - ROOM_IDLE_LIMIT + ROOM_LIFETIME;
    const { changed, data, expiresAt } = useRoom(room, action, body, now, deadline);
    if (data.needsJoin || (!changed && !legacy)) return data;

    const saved = await db.prepare(
      'UPDATE rooms SET revision = revision + 1, expires_at = ?, payload = ? WHERE id = ? AND revision = ?',
    ).bind(expiresAt, JSON.stringify(room), id, record.revision).run();

    if (saved.meta.changes) return data;
  }
  throw conflict();
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: HEADERS });
}

function roomResponse(result, legacy) {
  // A tab still running the previous bundle reads prompts.custom.length.
  // Supply its expected shape without sending any private questions.
  if (legacy && result.room) {
    result.room.prompts = { deck: 'off', frequency: 'three-turns', custom: [], ...result.room.prompts };
  }
  return json(result);
}

export function createHandler(assets, clock = Date.now) {
  const cleanup = createCleanup();
  return async function handleRequest(request, env, context) {
    const url = new URL(request.url);
    const { pathname } = url;
    const now = clock();

    try {
      if (pathname.startsWith('/api/')) {
        if (request.method === 'POST') {
          const origin = request.headers.get('Origin');
          if (origin && origin !== url.origin) {
            throw new RequestError(403, 'Open the game on its own site to play.');
          }
        }
        if (pathname === '/api/rooms' && request.method === 'POST') {
          const { game = null } = await readBody(request);
          if (game !== null && !GAME_IDS.includes(game)) throw new RequestError(400, 'Choose a game from the game list.');
          const delay = await creationDelay(env.DB, request, now);
          if (delay) {
            const response = json({ error: 'Too many rooms started at once. Try again in a minute.' }, 429);
            response.headers.set('Retry-After', String(delay));
            return response;
          }
          return json(await createRoom(env.DB, game, now), 201);
        }

        const match = API_PATH.exec(pathname);
        const id = match?.[1] ?? request.headers.get('X-Room-Id');
        if (match && id && /^[a-f0-9]{24}$/.test(id)) {
          const action = match[2] ?? 'view';
          if (action === 'view' && request.method === 'GET') {
            const token = request.headers.get('X-Room-Token');
            return roomResponse(await openRoom(env.DB, id, 'view', { token }, clock), match[1]);
          }
          if (action !== 'view' && request.method === 'POST') {
            return roomResponse(await openRoom(env.DB, id, action, await readBody(request), clock), match[1]);
          }
        }

        return json({ error: 'This action is unavailable.' }, 404);
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405, headers: HEADERS });
      }

      const path = pathname === '/' ? '/index.html' : ROOM_PAGE.test(pathname) ? '/room.html' : pathname;
      const asset = assets.get(path);
      if (!asset) return new Response('Page not found', { status: 404, headers: HEADERS });

      return new Response(request.method === 'HEAD' ? null : asset.body, {
        headers: {
          ...HEADERS,
          'Content-Type': asset.type,
          'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
        },
      });
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      console.error('Room request failed.');
      return json({ error: 'There was a problem connecting to the game. Please try again.' }, 500);
    } finally {
      if (env?.DB && (pathname === '/' || pathname.startsWith('/api/') || ROOM_PAGE.test(pathname))) {
        const sweep = cleanup(env.DB, now);
        if (context?.waitUntil) context.waitUntil(sweep);
        else await sweep;
      }
    }
  };
}
