const FLEET_WIDTH = 5;
const FLEET_SIZE = FLEET_WIDTH ** 2;
const FLEET_LENGTHS = [2, 2, 1];
const PUZZLE_SIZE = 9;

function validIndex(index, length) {
  return Number.isInteger(index) && index >= 0 && index < length;
}

function placeFleet() {
  const occupied = new Set();
  for (const length of FLEET_LENGTHS) {
    const placements = [];
    for (let row = 0; row < FLEET_WIDTH; row += 1) {
      for (let col = 0; col < FLEET_WIDTH; col += 1) {
        const start = row * FLEET_WIDTH + col;
        if (col + length <= FLEET_WIDTH) placements.push(Array.from({ length }, (_, offset) => start + offset));
        if (length > 1 && row + length <= FLEET_WIDTH) {
          placements.push(Array.from({ length }, (_, offset) => start + offset * FLEET_WIDTH));
        }
      }
    }
    const available = placements.filter((placement) => placement.every((index) => !occupied.has(index)));
    const placement = available[Math.floor(Math.random() * available.length)];
    placement.forEach((index) => occupied.add(index));
  }
  return [...occupied];
}

const fleetSearch = {
  create(round) {
    return {
      ...round,
      fleets: [placeFleet(), placeFleet()],
      searches: [Array(FLEET_SIZE).fill(null), Array(FLEET_SIZE).fill(null)],
    };
  },

  move(state, player, move) {
    const index = move?.index;
    const target = state.searches[player];
    if (!validIndex(index, FLEET_SIZE) || target[index] !== null) return false;

    const otherFleet = state.fleets[1 - player];
    target[index] = otherFleet.includes(index) ? 'found' : 'empty';
    state.lastMove = { player, index };

    if (otherFleet.every((position) => target[position] === 'found')) {
      state.result = 'won';
      state.winner = player;
    } else {
      state.turn = 1 - player;
    }
    return true;
  },

  view(state, player) {
    const found = state.searches.map((chart) => chart.filter((space) => space === 'found').length);
    if (player !== 0 && player !== 1) return { found };

    const otherSearches = state.searches[1 - player];
    const ownChart = otherSearches.map((search, index) => search
      ?? (state.fleets[player].includes(index) ? 'fleet' : null));

    return {
      ownChart,
      targetChart: [...state.searches[player]],
      found,
    };
  },
};

function shuffledPicture() {
  const tiles = Array.from({ length: PUZZLE_SIZE }, (_, index) => index);
  for (let index = tiles.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [tiles[index], tiles[swap]] = [tiles[swap], tiles[index]];
  }
  if (tiles.every((tile, index) => tile === index)) [tiles[0], tiles[1]] = [tiles[1], tiles[0]];
  return tiles;
}

const picturePuzzle = {
  freePlay: true,

  create(round) {
    return { ...round, tiles: shuffledPicture() };
  },

  move(state, player, move) {
    const from = move?.from;
    const to = move?.to;
    if (!validIndex(from, PUZZLE_SIZE) || !validIndex(to, PUZZLE_SIZE) || from === to) return false;

    [state.tiles[from], state.tiles[to]] = [state.tiles[to], state.tiles[from]];
    state.lastMove = { from, to };
    if (state.tiles.every((tile, index) => tile === index)) state.result = 'won';
    return true;
  },

  view(state) {
    return { tiles: [...state.tiles] };
  },
};

export const gameRules = {
  'fleet-search': fleetSearch,
  'picture-puzzle': picturePuzzle,
};
