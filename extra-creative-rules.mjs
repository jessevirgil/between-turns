const BLOCK_SIDE = 10;
const BLOCK_COLORS = ['forest', 'peach', 'honey', 'sky', 'plum', 'mint'];
const MUSIC_STEPS = 8;
const MUSIC_PITCHES = 6;

function validIndex(index, length) {
  return Number.isInteger(index) && index >= 0 && index < length;
}

export const gameRules = {
  'block-builder': {
    freePlay: true,
    create(round) {
      return { ...round, cells: Array(BLOCK_SIDE ** 2).fill(null) };
    },
    move(state, _player, move) {
      const { index, color } = move ?? {};
      if (!validIndex(index, state.cells.length)) return false;
      if (color !== null && !BLOCK_COLORS.includes(color)) return false;
      if (state.cells[index] === color) return false;
      state.cells[index] = color;
      state.lastMove = { index };
      return true;
    },
    view(state) {
      return { cells: [...state.cells] };
    },
  },
  'music-lab': {
    freePlay: true,
    create(round) {
      return { ...round, notes: Array(MUSIC_PITCHES * MUSIC_STEPS).fill(false) };
    },
    move(state, _player, move) {
      const { index, enabled } = move ?? {};
      if (!validIndex(index, state.notes.length) || typeof enabled !== 'boolean') return false;
      if (state.notes[index] === enabled) return false;
      state.notes[index] = enabled;
      state.lastMove = { index };
      return true;
    },
    view(state) {
      return { notes: [...state.notes] };
    },
  },
};
