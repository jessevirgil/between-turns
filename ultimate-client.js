import { button, element, setText } from './activity-ui.js';

const places = ['top left', 'top middle', 'top right', 'middle left', 'center', 'middle right',
  'bottom left', 'bottom middle', 'bottom right'];
const pieces = ['X', 'O'];
const markClass = player => player === null ? 'mark' : player === 0 ? 'mark mark-x' : 'mark mark-o';
const directions = { ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowDown: [1, 0], ArrowLeft: [0, -1] };

function setup({ board, move }) {
  const grid = element('div', 'ultimate-board');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Nine small boards. Tab between boards. Use arrow keys to move between open squares.');
  const positions = Array.from({ length: 9 }, () => []);

  // Tab once per open board, with arrows following the physical 9-by-9 layout.
  function navigate(event, row, col) {
    if (!Object.hasOwn(directions, event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const [dr, dc] = directions[event.key];
    for (let r = row + dr, c = col + dc; positions[r]?.[c]; r += dr, c += dc) {
      const next = positions[r][c];
      if (!next.disabled) {
        next.focus();
        return;
      }
    }
  }

  const groups = places.map((place, which) => {
    const group = element('div', 'ultimate-mini');
    group.setAttribute('role', 'group');
    group.dataset.board = which;
    const badge = element('span', 'ultimate-claim');
    badge.setAttribute('aria-hidden', 'true');
    const symbol = element('span');
    badge.append(symbol);
    const cells = places.map((_, index) => {
      const control = button('ultimate-cell', '', () => move({ board: which, index }));
      const mark = element('span', 'mark');
      mark.setAttribute('aria-hidden', 'true');
      control.dataset.index = index;
      control.append(mark);
      const row = Math.floor(which / 3) * 3 + Math.floor(index / 3);
      const col = (which % 3) * 3 + index % 3;
      positions[row][col] = control;
      control.addEventListener('keydown', event => navigate(event, row, col));
      control.addEventListener('focus', () => {
        for (const cell of cells) cell.control.tabIndex = cell.control === control ? 0 : -1;
      });
      group.append(control);
      return { control, mark };
    });
    group.append(badge);
    grid.append(group);
    return { group, badge, symbol, cells };
  });
  board.append(grid);

  let revision, enabled, message;
  return (state, canMove, room) => {
    if (revision === room.boardVersion && enabled === canMove) return message;
    revision = room.boardVersion;
    enabled = canMove;
    const last = state.lastMove;
    grid.dataset.turn = state.turn;
    groups.forEach(({ group, badge, symbol, cells }, which) => {
      const owner = state.owners[which];
      const tied = owner === 'draw';
      const closed = owner !== null;
      const latest = last?.board === which;
      const winning = state.winning.includes(which);
      const outcome = tied ? 'tied' : closed ? 'won by ' + pieces[owner] : 'open';
      const name = places[which] + ' board';
      group.setAttribute('aria-label', name + ', ' + outcome + (winning ? ', winning board' : ''));
      group.dataset.owner = owner ?? '';
      group.dataset.winning = winning;
      // Keep the deciding squares visible until the next move.
      badge.hidden = !closed || latest;
      symbol.className = closed && !tied ? markClass(owner) : '';
      setText(symbol, tied ? 'Tie' : '');
      let tabStop = false;
      cells.forEach(({ control, mark }, index) => {
        const value = state.boards[which][index];
        const recent = latest && last.index === index;
        const line = latest && state.lastLine.includes(index);
        control.disabled = !canMove || closed || value !== null;
        control.tabIndex = !control.disabled && !tabStop ? 0 : -1;
        if (!control.disabled) tabStop = true;
        control.dataset.lastMove = recent;
        control.dataset.line = line;
        control.dataset.mark = value ?? '';
        control.setAttribute('aria-label', name + ', ' + places[index] + ' square, ' + (pieces[value] ?? 'empty')
          + (line ? ', winning square' : '') + (recent ? ', last move' : ''));
        mark.className = markClass(value);
      });
    });
    if (!last) {
      message = '';
      return message;
    }
    const piece = pieces[state.boards[last.board][last.index]];
    const claimed = state.owners[last.board];
    const square = 'the ' + places[last.index] + ' square';
    const smallBoard = 'the ' + places[last.board] + ' board';
    message = state.lastLine.length
      ? piece + ' won ' + smallBoard + ' by playing ' + square + '.'
      : piece + ' in ' + square + ' of ' + smallBoard + (claimed === 'draw' ? '. That board is tied.' : '.');
    return message;
  };
}

export const ultimate = {
  title: 'Ultimate Tic-Tac-Toe',
  kind: 'Take turns · Nine boards',
  rules: 'Get three in a row to claim a small board. Win three boards in a row to win the game.',
  glyphs: ['×', '○'],
  pieces,
  hint(state) {
    const board = state.lastMove?.board;
    const owner = state.owners[board];
    if (owner == null) return 'Pick an empty square on any open board.';
    const result = owner === 'draw' ? 'That board is tied.' : pieces[owner] + ' won the ' + places[board] + ' board.';
    return result + ' Pick any open board.';
  },
  setup,
};
