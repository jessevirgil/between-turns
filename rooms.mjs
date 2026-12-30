import { GAME_IDS, createGame, gameView, hideMismatch, isFreePlay, playMove } from './rules.mjs';
import { configurePrompts, promptView, trackPromptTurn } from './prompts.mjs';

const ROOM_IDLE_LIMIT = 2 * 60 * 60 * 1000;
const ONLINE_LIMIT = 30_000;
const PING_INTERVAL = 8_000;
const REVEAL_DURATION = 1_700;
const MAX_BODY_SIZE = 16 * 1024;

const HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

const API_PATH = /^\/api\/rooms\/([a-f0-9]{24})(?:\/(join|move|reset|switch|prompt))?$/;
const ROOM_PAGE = /^\/room\/[a-f0-9]{24}\/?$/;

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

function playerView(room, player, now) {
  return {
    id: room.id,
    game: room.game,
    player,
    players: room.seats.filter(Boolean).length,
    online: onlinePlayers(room, now),
    version: room.version,
    state: room.game === null ? null : gameView(room.game, room.state, player),
    prompts: promptView(room.prompts),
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
  if (game !== null && !GAME_IDS.includes(game)) throw new RequestError(400, 'Choose a game from the game list.');

  const token = randomHex(24);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const room = {
      id: randomHex(12),
      game,
      seats: [{ token, seenAt: now }, null],
      version: 0,
      firstTurn: 0,
      hideAt: null,
      state: game === null ? null : createGame(game),
    };

    const inserted = await db.prepare(
      'INSERT OR IGNORE INTO rooms (id, revision, expires_at, payload) VALUES (?, 0, ?, ?)',
    ).bind(room.id, now + ROOM_IDLE_LIMIT, JSON.stringify(room)).run();

    if (inserted.meta.changes) {
      // Bound cleanup work per new room so expired games do not accumulate.
      await db.prepare(
        'DELETE FROM rooms WHERE id IN (SELECT id FROM rooms WHERE expires_at <= ? LIMIT 30)',
      ).bind(now).run();
      return { id: room.id, token, room: playerView(room, 0, now) };
    }
  }
  throw new RequestError(503, 'A room could not be created. Please try again.');
}

function startNextRound(room, game) {
  const previousState = game === room.game ? room.state : undefined;
  room.firstTurn = room.game === null ? 0 : 1 - room.firstTurn;
  room.game = game;
  room.state = createGame(game, room.firstTurn, previousState);
  room.hideAt = null;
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

function useRoom(room, action, body, now) {
  const { token } = body;
  let player = room.seats.findIndex((seat) => seat && seat.token === token);
  let changed = false;

  if (action === 'join' && player < 0) {
    if (room.seats[1]) throw new RequestError(409, 'This room already has two players.');
    player = 1;
    room.seats[player] = { token: randomHex(24), seenAt: now };
    room.version += 1;
    changed = true;
  }

  if (player < 0) throw new RequestError(403, 'Open the invite link to join this room.');

  if (action === 'prompt') {
    if (body.version !== room.version) throw conflict();
    const error = configurePrompts(room, body);
    if (error) throw new RequestError(400, error);
    room.version += 1;
    changed = true;
  }

  if (action === 'switch') {
    const { game, version } = body;
    if (!GAME_IDS.includes(game)) throw new RequestError(400, 'Choose a game from the game list.');
    if (version !== room.version) throw conflict();
    if (game !== room.game) {
      startNextRound(room, game);
      room.version += 1;
      changed = true;
    }
  }

  if (room.hideAt !== null && room.hideAt <= now) {
    hideMismatch(room.state);
    room.hideAt = null;
    room.version += 1;
    changed = true;
  }

  const seat = room.seats[player];
  if (now - seat.seenAt >= PING_INTERVAL) {
    seat.seenAt = now;
    changed = true;
  }

  if (action === 'move' || action === 'reset') {
    if (room.game === null) throw new RequestError(409, 'Choose a game before you play.');
    if (!onlinePlayers(room, now).every(Boolean)) {
      throw new RequestError(409, 'Wait until both players are connected.');
    }
    if (body.version !== room.version) throw conflict();

    if (action === 'move') {
      if (!playRoomMove(room, player, body.move)) {
        throw new RequestError(409, 'That move is not available. Try another move.');
      }
      if (room.state.mismatch) room.hideAt = now + REVEAL_DURATION;
    } else {
      startNextRound(room, room.game);
    }
    room.version += 1;
    changed = true;
  }

  const view = playerView(room, player, now);
  return { changed, data: action === 'join' ? { token: seat.token, room: view } : { room: view } };
}

async function openRoom(db, id, action, body, now) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const record = await db.prepare(
      'SELECT revision, expires_at, payload FROM rooms WHERE id = ?',
    ).bind(id).first();

    if (!record) throw new RequestError(404, 'This room is unavailable. Ask for a new invite link.');
    if (record.expires_at <= now) throw expiredRoom();

    const room = JSON.parse(record.payload);
    const { changed, data } = useRoom(room, action, body, now);
    if (!changed) return data;

    const saved = await db.prepare(
      'UPDATE rooms SET revision = revision + 1, expires_at = ?, payload = ? WHERE id = ? AND revision = ?',
    ).bind(now + ROOM_IDLE_LIMIT, JSON.stringify(room), id, record.revision).run();

    if (saved.meta.changes) return data;
  }
  throw conflict();
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: HEADERS });
}

export function createHandler(assets) {
  return async function handleRequest(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    try {
      if (pathname.startsWith('/api/')) {
        if (request.method === 'POST') {
          const origin = request.headers.get('Origin');
          if (origin && origin !== url.origin) {
            throw new RequestError(403, 'Open the game on its own site to play.');
          }
        }
        const now = Date.now();
        if (pathname === '/api/rooms' && request.method === 'POST') {
          const { game = null } = await readBody(request);
          return json(await createRoom(env.DB, game, now), 201);
        }

        const match = API_PATH.exec(pathname);
        if (match && !match[2] && request.method === 'GET') {
          const token = request.headers.get('X-Room-Token');
          return json(await openRoom(env.DB, match[1], 'view', { token }, now));
        }
        if (match?.[2] && request.method === 'POST') {
          return json(await openRoom(env.DB, match[1], match[2], await readBody(request), now));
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
      console.error('Room request failed', error.message);
      return json({ error: 'There was a problem connecting to the game. Please try again.' }, 500);
    }
  };
}
