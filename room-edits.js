// Keep drawing and grid input responsive while sending one edit at a time.
// Each edit remembers the board the player saw. Never replay it in a new round.
export function createEditQueue({ send, render, report }) {
  let pending = [];

  async function drain(queue) {
    let missed = 0;
    while (queue.length && pending === queue) {
      const { move, version } = queue[0];
      const saved = await send({ move, version });
      if (pending !== queue) return;
      queue.shift();
      if (!saved) {
        missed++;
        if (move.action === 'stroke') {
          // A missing line changes the ordering and undo history for later lines.
          missed += queue.length;
          queue.length = 0;
        }
      } else {
        // Only our own earlier edits to this target can advance its baseline.
        // A poll may already have seen a newer, conflicting edit by our partner.
        for (const next of queue) {
          if (next.move.index === move.index) next.version = Math.max(next.version, saved.version);
        }
      }
    }
    render();
    if (missed) report(missed === 1 ? 'One change didn’t save. Please try it again.'
      : missed + ' changes didn’t save. Check the board and try again.');
  }

  return {
    get count() { return pending.length; },
    clear() { pending = []; },
    add(room, move) {
      if (pending.length >= 100) {
        report('Still saving your changes. Wait a moment and try again.');
        return;
      }
      const slot = move.action === 'stroke'
        ? Math.max(room.state.strokes.length, (pending.at(-1)?.slot ?? -1) + 1) : undefined;
      pending.push({ move, version: room.version, slot });
      if (pending.length === 1) void drain(pending);
      else render();
    },
    preview(state) {
      if (!pending.length || state.result) return state;
      if (state.strokes) {
        const strokes = [...state.strokes];
        for (const { slot, move } of pending) {
          // A poll can contain a saved stroke before its POST returns.
          if (slot === strokes.length) strokes.push(move);
        }
        return { ...state, strokes };
      }
      const field = state.cells ? 'cells' : 'notes';
      const values = [...state[field]];
      for (const { move } of pending) values[move.index] = state.cells ? move.color : move.enabled;
      return { ...state, [field]: values };
    },
  };
}
