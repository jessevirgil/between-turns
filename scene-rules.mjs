import { libraries, sceneLabels, sceneLimit, sceneSizes } from './scene-library.js';

function sceneRules(game) {
  const labels = sceneLabels(game);
  return {
    freePlay: true,
    create: round => ({ ...round, pieces: [] }),
    view: state => ({ pieces: state.pieces.map(piece => ({ ...piece })) }),
    move(state, player, { action, key, id, x, y, size = 1 }) {
      const { pieces } = state;
      if (action === 'remove') {
        const index = pieces.findIndex(piece => piece.id === id);
        if (index < 0) return false;
        const [removed] = pieces.splice(index, 1);
        state.lastMove = { action, player, key: removed.key };
        return true;
      }
      // Coordinates inside the available space, independent of screen size.
      if (![x, y].every(value => Number.isInteger(value) && value >= 0 && value <= 1000)
          || !Number.isInteger(size) || size < 0 || size >= sceneSizes.length) return false;
      if (action === 'add') {
        if (typeof key !== 'string' || !Object.hasOwn(labels, key) || pieces.length >= sceneLimit) return false;
        // Reuse empty slots to keep the room's edit history bounded. Removal
        // records a revision for this slot, so stale moves cannot take it over.
        const used = new Set(pieces.map(piece => piece.id));
        id = 0;
        while (used.has(id)) id++;
      } else if (action === 'move') {
        const index = pieces.findIndex(piece => piece.id === id);
        if (index < 0) return false;
        key = pieces[index].key;
        pieces.splice(index, 1);
      } else {
        return false;
      }
      // The piece just placed comes to the front of the scene.
      pieces.push({ id, key, x, y, size });
      state.lastMove = { action, player, key, id };
      return true;
    },
  };
}

export const gameRules = Object.fromEntries(Object.keys(libraries).map(id => [id, sceneRules(id)]));
