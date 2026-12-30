function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(className, label = '') {
  const node = element('button', className, label);
  node.type = 'button';
  return node;
}

function setControl(node, enabled) {
  node.setAttribute('aria-disabled', String(!enabled));
  node.tabIndex = enabled ? 0 : -1;
}

function position(index, width) {
  return 'row ' + (Math.floor(index / width) + 1) + ', column ' + (index % width + 1);
}

function seatLabel(player) {
  return 'Player ' + (player + 1);
}

function setupCheckers({ board, move }) {
  const width = 8;
  const panel = element('div', 'classic-checkers');
  const grid = element('div', 'checker-grid');
  const note = element('p', 'classic-note');
  note.setAttribute('role', 'status');
  note.hidden = true;
  let latestState;
  let active = false;
  let selected = null;

  function drawSelection() {
    const choices = active ? latestState.legalMoves : [];
    cells.forEach(({ cell }, index) => {
      const origin = choices.some(({ from }) => from === index);
      const destination = choices.some(({ from, to }) => from === selected && to === index);
      cell.dataset.selected = index === selected;
      cell.dataset.destination = destination;
      if (origin) cell.setAttribute('aria-pressed', String(index === selected));
      else cell.removeAttribute('aria-pressed');
      const summary = cell.dataset.summary;
      cell.setAttribute('aria-label', summary + (destination ? ', available destination' : ''));
      setControl(cell, origin || destination);
    });
  }

  const cells = Array.from({ length: width ** 2 }, (_, index) => {
    const cell = button('board-button checker-cell');
    const piece = element('span', 'checker-piece');
    piece.setAttribute('aria-hidden', 'true');
    cell.dataset.dark = (Math.floor(index / width) + index % width) % 2 === 1;
    cell.append(piece);
    cell.addEventListener('click', () => {
      if (!active) return;
      const choices = latestState.legalMoves;
      if (choices.some(({ from, to }) => from === selected && to === index)) {
        const from = selected;
        selected = null;
        drawSelection();
        move({ from, to: index });
      } else if (choices.some(({ from }) => from === index)) {
        selected = selected === index && latestState.chain === null ? null : index;
        drawSelection();
      }
    });
    grid.append(cell);
    return { cell, piece };
  });

  panel.append(note, grid);
  board.append(panel);

  return (state, canMove) => {
    latestState = state;
    active = canMove;
    if (!canMove || !state.legalMoves.some(({ from }) => from === selected)) selected = null;
    if (canMove && state.chain !== null) selected = state.chain;

    cells.forEach(({ cell, piece }, index) => {
      const value = state.board[index];
      const occupied = value !== null;
      const latest = state.lastMove?.to === index;
      cell.dataset.lastMove = latest;
      piece.hidden = !occupied;
      piece.dataset.player = occupied ? value % 2 : '';
      piece.textContent = occupied && value >= 2 ? 'K' : '';
      const description = occupied ? seatLabel(value % 2) + (value >= 2 ? ' king' : ' checker') : 'empty';
      cell.dataset.summary = position(index, width) + ', ' + description + (latest ? ', last move' : '');
    });
    drawSelection();

    const message = !canMove ? '' : state.chain !== null ? 'Keep jumping with the selected checker.'
      : state.mustJump ? 'A jump is available. Take a jump.' : '';
    if (note.textContent !== message) note.textContent = message;
    note.hidden = !message;

    const last = state.lastMove;
    return last ? seatLabel(last.player) + ' moved to ' + position(last.to, width)
      + (last.crowned ? ' and crowned a king.' : '.') : '';
  };
}

function setupDots({ board, move }) {
  const width = 3;
  const panel = element('div', 'classic-dots');
  const score = element('div', 'classic-score');
  const points = [0, 1].map((player) => {
    const label = element('div', 'classic-score-item', seatLabel(player));
    label.dataset.player = player;
    const value = element('strong', 'classic-score-value', '0');
    label.append(value);
    score.append(label);
    return value;
  });

  const grid = element('div', 'dots-grid');
  const edges = [];
  const boxes = [];
  for (let row = 0; row <= width * 2; row += 1) {
    for (let column = 0; column <= width * 2; column += 1) {
      if (row % 2 === 0 && column % 2 === 0) {
        const dot = element('span', 'dots-pin');
        dot.setAttribute('aria-hidden', 'true');
        grid.append(dot);
      } else if (row % 2 === 1 && column % 2 === 1) {
        const box = element('span', 'dots-box');
        box.setAttribute('role', 'img');
        grid.append(box);
        boxes.push(box);
      } else {
        const axis = row % 2 === 0 ? 'horizontal' : 'vertical';
        const index = Math.floor(row / 2) * (axis === 'horizontal' ? width : width + 1) + Math.floor(column / 2);
        const edge = button('board-button dots-edge');
        edge.dataset.axis = axis;
        edge.addEventListener('click', () => {
          if (edge.getAttribute('aria-disabled') === 'false') move({ axis, index });
        });
        grid.append(edge);
        edges.push({ edge, index, axis });
      }
    }
  }
  panel.append(score, grid);
  board.append(panel);

  return (state, canMove) => {
    points.forEach((value, player) => { value.textContent = state.scores[player]; });
    boxes.forEach((box, index) => {
      const owner = state.boxes[index];
      box.dataset.player = owner ?? '';
      box.textContent = owner === null ? '' : String(owner + 1);
      box.setAttribute('aria-label', 'Box at ' + position(index, width) + ', ' + (owner === null ? 'open' : seatLabel(owner)));
    });

    const last = state.lastMove;
    edges.forEach(({ edge, index, axis }) => {
      const owner = state[axis][index];
      const latest = axis === last?.axis && index === last.index;
      edge.dataset.player = owner ?? '';
      edge.dataset.lastMove = latest;
      const edgeWidth = axis === 'horizontal' ? width : width + 1;
      const description = owner === null ? 'open' : 'drawn by ' + seatLabel(owner);
      edge.setAttribute('aria-label', axis + ' line at ' + position(index, edgeWidth) + ', ' + description + (latest ? ', last move' : ''));
      setControl(edge, canMove && owner === null);
    });
    if (!last) return '';
    const line = last.axis + ' line at ' + position(last.index, last.axis === 'horizontal' ? width : width + 1);
    return seatLabel(last.player) + ' drew a ' + line
      + (last.claimed ? ' and closed ' + last.claimed + (last.claimed === 1 ? ' box.' : ' boxes.') : '.');
  };
}

function setupMancala({ board, move }) {
  const panel = element('div', 'classic-mancala');
  const stores = element('div', 'mancala-stores');
  const storeNodes = [1, 0].map((player) => {
    const store = element('div', 'mancala-store');
    store.dataset.player = player;
    const title = element('span', 'mancala-store-label', seatLabel(player) + ' store');
    const total = element('strong', 'mancala-store-total', '0');
    store.append(title, total);
    stores.append(store);
    return { store, total, player };
  });

  const grid = element('div', 'mancala-board');
  const pits = [];
  for (const player of [1, 0]) {
    const group = element('div', 'mancala-side');
    const row = element('div', 'mancala-pits');
    group.dataset.player = player;
    group.append(element('h3', 'mancala-side-label', seatLabel(player) + ' pits'), row);
    grid.append(group);
    const numbers = player === 0 ? [0, 1, 2, 3, 4, 5] : [12, 11, 10, 9, 8, 7];
    numbers.forEach((index, column) => {
      const name = 'Pit ' + (column + 1);
      const pit = button('board-button mancala-pit');
      const total = element('strong', 'mancala-pit-total');
      const caption = element('span', 'mancala-pit-label', String(column + 1));
      pit.append(total, caption);
      row.append(pit);
      pit.addEventListener('click', () => {
        if (pit.getAttribute('aria-disabled') === 'false') move({ index });
      });
      pits.push({ pit, total, index, player, name });
    });
  }
  const guide = element('details', 'mancala-guide');
  guide.append(
    element('summary', '', 'How sowing works'),
    element('p', '', 'Seeds go one by one through the next pits and your store. Skip the other player’s store.'),
    element('p', '', 'If your last seed lands in an empty pit on your side, collect it and the seeds opposite it when there are any.'),
    element('p', '', 'When one side is empty, the other player collects the seeds left in their own pits.'),
  );
  panel.append(stores, grid, guide);
  board.append(panel);

  return (state, canMove, room) => {
    const last = state.lastMove;
    storeNodes.forEach(({ store, total, player }) => {
      const index = player === 0 ? 6 : 13;
      total.textContent = state.board[index];
      store.dataset.lastMove = last?.landed === index;
    });
    pits.forEach(({ pit, total, index, player, name }) => {
      const count = state.board[index];
      const landed = last?.landed === index;
      total.textContent = count;
      pit.dataset.lastMove = landed;
      pit.dataset.empty = count === 0;
      pit.setAttribute('aria-label', seatLabel(player) + ', ' + name.toLowerCase() + ', ' + count
        + (count === 1 ? ' seed' : ' seeds') + (landed ? ', last seed landed here' : ''));
      setControl(pit, canMove && room.player === player && count > 0);
    });
    if (!last) return '';
    const origin = last.player === 0 ? last.index + 1 : 13 - last.index;
    return seatLabel(last.player) + ' sowed seeds from pit ' + origin
      + (last.collected ? ' and collected ' + last.collected + ' seeds.' : '.');
  };
}

function setupMeadow({ board, move }) {
  const width = 5;
  const length = 20;
  const panel = element('div', 'classic-meadow');
  const grid = element('div', 'meadow-grid');
  const rollbar = element('div', 'meadow-rollbar');
  const roll = button('action-button primary-button meadow-roll', 'Roll the die');
  const face = element('span', 'meadow-roll-value', '–');
  face.setAttribute('aria-hidden', 'true');
  rollbar.append(face, roll);
  roll.addEventListener('click', () => {
    if (roll.getAttribute('aria-disabled') === 'false') move({ roll: true });
  });

  const tiles = Array(length);
  for (let displayIndex = 0; displayIndex < length; displayIndex += 1) {
    const row = Math.floor(displayIndex / width);
    const column = displayIndex % width;
    const index = row * width + (row % 2 === 0 ? column : width - 1 - column);
    const tile = element('div', 'meadow-space');
    tile.setAttribute('role', 'img');
    const step = element('span', 'meadow-step');
    const tokens = element('span', 'meadow-tokens');
    const pieces = [0, 1].map((player) => {
      const piece = element('span', 'meadow-token');
      piece.dataset.player = player;
      piece.hidden = true;
      tokens.append(piece);
      return piece;
    });
    tile.append(step, tokens);
    grid.append(tile);
    tiles[index] = { tile, step, pieces };
  }

  const hint = element('p', 'classic-note', 'Land on a marked shortcut to take the faster trail.');
  panel.append(grid, rollbar, hint);
  board.append(panel);

  return (state, canMove) => {
    tiles.forEach(({ tile, step, pieces }, index) => {
      const shortcut = state.shortcuts[index];
      const end = index === state.finish;
      const name = index === 0 ? 'Start' : end ? 'Finish' : 'Step ' + index;
      step.textContent = index === 0 || end ? name : shortcut ? index + ' to ' + shortcut : String(index);
      const present = [];
      pieces.forEach((piece, player) => {
        const here = state.positions[player] === index;
        piece.hidden = !here;
        if (here) present.push(seatLabel(player));
      });
      tile.dataset.shortcut = shortcut !== undefined;
      tile.dataset.end = end || index === 0;
      tile.dataset.lastMove = state.lastMove?.to === index;
      tile.setAttribute('aria-label', name + (shortcut ? ', shortcut to step ' + shortcut : '')
        + (present.length ? ', ' + present.join(' and ') : '') + (state.lastMove?.to === index ? ', last move' : ''));
    });
    const latest = state.lastMove;
    face.textContent = latest ? String(latest.roll) : '–';
    setControl(roll, canMove);
    return latest ? seatLabel(latest.player) + ' rolled ' + latest.roll
      + (latest.to === state.finish ? ' and reached the finish.' : ' and reached step ' + latest.to + (latest.shortcut ? ' by a shortcut.' : '.')) : '';
  };
}

export const gameClients = {
  checkers: {
    title: 'Checkers',
    kind: 'Take turns · Move and jump',
    rules: 'Move diagonally, take jumps, and reach the far side to crown a king.',
    controls: 'Choose a checker, then an open square.',
    pieces: ['Green checker', 'Gold checker'],
    setup: setupCheckers,
  },
  'dots-boxes': {
    title: 'Dots and Boxes',
    kind: 'Take turns · Close the boxes',
    rules: 'Draw a line between two dots. Close a box to claim it and draw again.',
    controls: 'Choose an open line between two dots.',
    setup: setupDots,
  },
  mancala: {
    title: 'Mancala',
    kind: 'Take turns · Sow and collect',
    rules: 'Sow seeds around the board. Land in your store to play again. Collect the most seeds to win.',
    controls: 'Choose a pit on your side to sow its seeds.',
    setup: setupMancala,
  },
  'meadow-trail': {
    title: 'Meadow Trail',
    kind: 'Take turns · Roll and wander',
    rules: 'Roll the die and follow the meadow path. The first player to reach the finish wins.',
    controls: 'Roll the die to move your piece.',
    pieces: ['Green circle', 'Gold square'],
    setup: setupMeadow,
  },
};
