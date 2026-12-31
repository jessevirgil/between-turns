const MINUTE = 60_000;
const MAX_CREATIONS = 12;
const CLEANUP_BATCH = 100;

export async function creationDelay(db, request, now) {
  // The Worker edge supplies this header. The local server replaces it with
  // the socket address. Do not trust client-supplied forwarding chains.
  const address = request.headers.get('CF-Connecting-IP') || 'unavailable';
  const expires = now - now % MINUTE + MINUTE;
  const seed = new TextEncoder().encode(expires + ':' + address);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', seed));
  const bucket = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');

  // One conditional write keeps the limit atomic across Worker instances.
  const result = await db.prepare(
    'INSERT INTO room_creation_limits AS limits (bucket, expires_at, creations) VALUES (?, ?, 1) ' +
    'ON CONFLICT(bucket) DO UPDATE SET creations = limits.creations + 1 WHERE limits.creations < ?',
  ).bind(bucket, expires, MAX_CREATIONS).run();
  return result.meta.changes ? 0 : Math.ceil((expires - now) / 1000);
}

// Keep the deadline on the outer DELETE too. PostgreSQL rechecks it if
// another writer extends a room while the deletion waits for the row.
async function purgeBatch(db, now) {
  const results = await db.batch([
    db.prepare('DELETE FROM rooms WHERE expires_at <= ? AND id IN ' +
      '(SELECT id FROM rooms WHERE expires_at <= ? ORDER BY expires_at LIMIT ?)')
      .bind(now, now, CLEANUP_BATCH),
    db.prepare('DELETE FROM room_creation_limits WHERE bucket IN ' +
      '(SELECT bucket FROM room_creation_limits WHERE expires_at <= ? ORDER BY expires_at LIMIT ?)')
      .bind(now, CLEANUP_BATCH),
  ]);
  return results.some(result => result.meta.changes === CLEANUP_BATCH);
}

// Internal maintenance entry point. A Worker needs a platform trigger for
// this to run without traffic. There is deliberately no public purge URL.
export async function scheduledCleanup(_event, { DB }) {
  const now = Date.now();
  try {
    for (let batch = 0; batch < 10; batch++) {
      if (!(await purgeBatch(DB, now))) return;
    }
    console.warn('Room cleanup reached its batch limit.');
  } catch {
    // Report a failed run for retry without exposing database error details.
    throw new Error('Room cleanup failed.');
  }
}

export function createCleanup() {
  let nextSweep = 0;
  return async (db, now) => {
    if (now < nextSweep) return;
    nextSweep = now + MINUTE;
    try {
      // Drain a backlog in bounded batches as traffic continues.
      if (await purgeBatch(db, now)) nextSweep = now + 1000;
    } catch {
      nextSweep = now + 1000;
      // Rooms are still inaccessible immediately at expiry. A failed cleanup
      // must not invalidate an otherwise successful move or room creation.
      console.error('Room cleanup failed. Will retry on a later request.');
    }
  };
}
