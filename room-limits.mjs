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
    'INSERT INTO room_creation_limits (bucket, expires_at, creations) VALUES (?, ?, 1) ' +
    'ON CONFLICT(bucket) DO UPDATE SET creations = creations + 1 WHERE creations < ?',
  ).bind(bucket, expires, MAX_CREATIONS).run();
  return result.meta.changes ? 0 : Math.ceil((expires - now) / 1000);
}

export function createCleanup() {
  let nextSweep = 0;
  return async (db, now) => {
    if (now < nextSweep) return;
    nextSweep = now + MINUTE;
    try {
      const results = await db.batch([
        db.prepare('DELETE FROM rooms WHERE id IN (SELECT id FROM rooms WHERE expires_at <= ? LIMIT ?)')
          .bind(now, CLEANUP_BATCH),
        db.prepare('DELETE FROM room_creation_limits WHERE bucket IN ' +
          '(SELECT bucket FROM room_creation_limits WHERE expires_at <= ? LIMIT ?)')
          .bind(now, CLEANUP_BATCH),
      ]);
      // Drain a backlog in bounded batches as traffic continues.
      if (results.some(result => result.meta.changes === CLEANUP_BATCH)) nextSweep = now + 1000;
    } catch {
      // Rooms are still inaccessible immediately at expiry. A failed cleanup
      // must not invalidate an otherwise successful move or room creation.
      console.error('Room cleanup failed. Will retry on a later request.');
    }
  };
}
