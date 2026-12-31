const MINUTE = 60_000;
const WARNING = 10 * MINUTE;

// Server snapshots contain a duration, so different time zones or clock
// offsets cannot change a room's lifetime. Keep counting if polling stops.
export function createRoomClock({ warn, elapsed }) {
  let timer;
  let snapshot;
  let started;
  let wallStart;

  function tick() {
    clearTimeout(timer);
    if (!snapshot) return;
    // Some browsers pause their monotonic clock during device sleep.
    const spent = Math.max(performance.now() - started, Date.now() - wallStart);
    const left = snapshot.remainingMs - spent;
    if (left <= 0) {
      snapshot = null;
      elapsed();
      return;
    }
    const minutes = Math.ceil(left / MINUTE);
    warn(left <= WARNING ? minutes : 0, snapshot.atLifetimeLimit);
    const next = left > WARNING ? left - WARNING : left - (minutes - 1) * MINUTE;
    timer = setTimeout(tick, Math.max(1, Math.ceil(next)));
  }

  return {
    update({ remainingMs, atLifetimeLimit }) {
      snapshot = { remainingMs, atLifetimeLimit };
      started = performance.now();
      wallStart = Date.now();
      tick();
    },
    tick,
    clear() {
      clearTimeout(timer);
      snapshot = null;
    },
  };
}
