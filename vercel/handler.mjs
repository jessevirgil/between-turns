import { isIP } from 'node:net';
import { attachDatabasePool } from '@vercel/functions';
import { createHandler } from '../rooms.mjs';
import { neonPool, postgresDatabase } from './postgres.mjs';

let database;
function getDatabase() {
  if (!database) {
    const pool = neonPool(process.env.DATABASE_URL);
    attachDatabasePool(pool);
    database = postgresDatabase(pool);
  }
  return database;
}

export function vercelHandler(getDB = getDatabase, clock = Date.now) {
  const handle = createHandler(new Map(), clock);
  return async function fetch(request) {
    const url = new URL(request.url);
    const headers = new Headers(request.headers);
    // Vercel can terminate TLS before forwarding over HTTP. Reconstruct
    // only the scheme, keeping the request host for the exact Origin check.
    if (url.protocol === 'http:' && headers.get('x-forwarded-proto') === 'https') url.protocol = 'https:';
    // Only trust the address set by Vercel. Never pass a caller-provided
    // Cloudflare header or forwarding chain to the room creation limiter.
    const ip = headers.get('x-vercel-forwarded-for') || headers.get('x-forwarded-for');
    headers.set('cf-connecting-ip', ip && isIP(ip) ? ip : 'unavailable');
    let DB;
    try {
      DB = getDB();
    } catch {
      return Response.json({ error: 'Rooms are temporarily unavailable. Please try again.' }, {
        status: 503, headers: { 'Cache-Control': 'no-store' },
      });
    }
    return handle(new Request(url, {
      method: request.method, headers, body: request.body, duplex: 'half', signal: request.signal,
    }), { DB });
  };
}
