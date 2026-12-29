const FLEET_WIDTH = 5;
const FLEET_SPACES = 5;
const PUZZLE_WIDTH = 3;

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function boardButton(className) {
  const button = element('button', 'board-button ' + className);
  button.type = 'button';
  return button;
}

function setBoardControl(button, enabled) {
  button.setAttribute('aria-disabled', String(!enabled));
  button.tabIndex = enabled ? 0 : -1;
}

function coordinate(index) {
  return String.fromCharCode(65 + Math.floor(index / FLEET_WIDTH)) + (index % FLEET_WIDTH + 1);
}

function chart(title, interactive, search) {
  const panel = element('section', 'fleet-chart');
  const heading = element('div', 'fleet-chart-heading');
  const count = element('p', 'fleet-chart-count');
  heading.append(element('h3', 'fleet-chart-title', title), count);

  const grid = element('div', 'fleet-grid');
  const cells = Array.from({ length: FLEET_WIDTH ** 2 }, (_, index) => {
    const cell = interactive ? boardButton('fleet-cell') : element('span', 'fleet-cell');
    const name = element('span', 'fleet-coordinate', coordinate(index));
    const symbol = element('span', 'fleet-symbol');
    name.setAttribute('aria-hidden', 'true');
    symbol.setAttribute('aria-hidden', 'true');
    cell.append(name, symbol);

    if (interactive) {
      cell.addEventListener('click', () => {
        if (cell.getAttribute('aria-disabled') === 'false') search({ index });
      });
    } else {
      cell.setAttribute('role', 'img');
    }
    grid.append(cell);
    return { cell, symbol };
  });
  panel.append(heading, grid);
  return { panel, cells, count };
}

function drawFleetChart(chart, spaces, found, latest, canMove, mine) {
  chart.count.textContent = found + ' of ' + FLEET_SPACES + ' found';
  chart.cells.forEach(({ cell, symbol }, index) => {
    const space = spaces[index];
    let description;
    switch (space) {
      case 'fleet':
        description = 'your fleet';
        symbol.textContent = '━';
        break;
      case 'found':
        description = mine ? 'your fleet, found' : 'fleet found';
        symbol.textContent = '✦';
        break;
      case 'empty':
        description = 'searched, empty';
        symbol.textContent = '○';
        break;
      default:
        description = mine ? 'open water' : 'unsearched';
        symbol.textContent = mine ? '·' : '';
    }

    cell.dataset.space = space ?? '';
    cell.dataset.lastMove = index === latest;
    cell.setAttribute('aria-label', coordinate(index) + ', ' + description + (index === latest ? ', last search' : ''));
    if (!mine) setBoardControl(cell, canMove && space === null);
  });
}

function setupFleet({ board, move }) {
  const content = element('div', 'fleet-boards');
  const target = chart('Their chart', true, move);
  const own = chart('Your chart', false);
  content.append(target.panel, own.panel);
  board.append(content);

  return (state, canMove, room) => {
    const { player } = room;
    const lastSearch = state.lastMove;
    const mySearch = lastSearch?.player === player;
    drawFleetChart(target, state.targetChart, state.found[player], mySearch ? lastSearch.index : null, canMove, false);
    drawFleetChart(own, state.ownChart, state.found[1 - player], mySearch ? null : lastSearch?.index, false, true);

    if (!lastSearch) return '';
    const result = mySearch ? state.targetChart[lastSearch.index] : state.ownChart[lastSearch.index];
    return (mySearch ? 'You searched ' : 'The other player searched ') + coordinate(lastSearch.index)
      + (result === 'found' ? ' and found the fleet.' : '. The space was empty.');
  };
}

function picturePosition(index) {
  return 'row ' + (Math.floor(index / PUZZLE_WIDTH) + 1) + ', column ' + (index % PUZZLE_WIDTH + 1);
}

function setupPicture({ board, move }) {
  const content = element('div', 'picture-puzzle');
  const grid = element('div', 'picture-grid');
  const feedback = element('p', 'sr-only');
  feedback.setAttribute('role', 'status');

  let selected;
  let pieces;
  let canSwap = false;

  function showSelection() {
    tiles.forEach((tile, index) => tile.setAttribute('aria-pressed', String(index === selected?.index)));
    const detail = selected
      ? 'Selected the piece at ' + picturePosition(selected.index) + '. Choose another piece to swap.'
      : '';
    if (feedback.textContent !== detail) feedback.textContent = detail;
  }

  const tiles = Array.from({ length: PUZZLE_WIDTH ** 2 }, (_, index) => {
    const tile = boardButton('picture-piece');
    tile.addEventListener('click', () => {
      if (!canSwap) return;
      if (!selected) {
        selected = { index, piece: pieces[index] };
        showSelection();
        return;
      }

      const from = selected.index;
      selected = undefined;
      showSelection();
      if (from !== index) move({ from, to: index });
    });
    grid.append(tile);
    return tile;
  });

  const reference = element('figure', 'picture-reference');
  const image = element('img', 'picture-reference-image');
  image.src = '/puzzle-river.webp';
  image.alt = 'Sun over a mountain river, with a footbridge and a red canoe.';
  image.width = 660;
  image.height = 660;
  reference.append(image, element('figcaption', 'picture-reference-caption', 'Finished picture'));
  content.append(grid, reference, feedback);
  board.append(content);

  return (state, canMove) => {
    pieces = state.tiles;
    canSwap = canMove;
    if (selected && (pieces[selected.index] !== selected.piece || state.result)) selected = undefined;
    showSelection();

    tiles.forEach((tile, index) => {
      const piece = pieces[index];
      const last = state.lastMove;
      const moved = index === last?.from || index === last?.to;
      tile.dataset.piece = piece;
      tile.dataset.lastMove = moved;
      tile.setAttribute('aria-label', 'At ' + picturePosition(index) + '. Belongs at ' + picturePosition(piece) + '.'
        + (moved ? ' Swapped in the last move.' : ''));
      setBoardControl(tile, canMove);
    });

    const last = state.lastMove;
    return last ? 'Swapped the pieces at ' + picturePosition(last.from) + ' and ' + picturePosition(last.to) + '.' : '';
  };
}

export const gameClients = {
  'fleet-search': {
    title: 'Fleet Search',
    kind: 'Take turns · Search the charts',
    rules: 'Search each other’s charts. Find all five fleet spaces on the other chart first.',
    controls: 'Choose an unsearched space on their chart.',
    setup: setupFleet,
  },
  'picture-puzzle': {
    title: 'Picture Puzzle',
    kind: 'Play together · Rebuild the picture',
    rules: 'Choose two pieces to swap them. Work together to finish the picture.',
    controls: 'Choose a piece, then choose another to swap them.',
    freePlay: true,
    cooperative: true,
    success: ['You finished the picture!', 'You put every piece in place together.'],
    setup: setupPicture,
  },
};
