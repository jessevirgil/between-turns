import { element, button, picture, setText } from './activity-ui.js';
import { libraries, sceneLabels, sceneLimit, sceneSizes } from './scene-library.js';

const clamp = value => Math.max(0, Math.min(1000, Math.round(value)));
const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

// Suggest an open spot, especially for someone adding pictures with Enter.
function openSpot(pieces) {
  for (const y of [500, 810, 190]) {
    for (const x of [500, 310, 690, 120, 880]) {
      if (!pieces.some(p => Math.abs(p.x - x) < 180 && Math.abs(p.y - y) < 280)) return { x, y };
    }
  }
  return { x: 500, y: 500 };
}

function position(node, { x, y, size }) {
  node.style.setProperty('--px', x / 10 + '%');
  node.style.setProperty('--py', y / 10 + '%');
  node.dataset.size = size;
}

function setup({ board, move }) {
  const game = board.dataset.game;
  const world = game === 'build-a-world';
  const groups = libraries[game];
  const labels = sceneLabels(game);
  const editor = element('div', 'scene-editor');
  const canvas = element('div', 'scene-canvas');
  const surface = button('scene-surface');
  const empty = element('span', 'scene-empty', world ? 'Start your world here' : 'Start your board here');
  const preview = element('span', 'scene-piece scene-preview');
  preview.setAttribute('aria-hidden', 'true');
  surface.append(empty);
  canvas.append(surface, preview);
  const tray = element('div', 'scene-tray');
  const tabs = element('div', 'scene-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Picture groups');
  const tools = element('div', 'scene-tools');
  const help = element('p', 'scene-help');
  help.setAttribute('role', 'status');
  const palette = element('div', 'scene-palette');
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Pictures');
  const placed = new Map();
  const inTray = new Map();
  let group = Object.keys(groups)[0];
  let enabled = false;
  let version;
  let pieces = [];
  let draft = null;
  let drag = null;
  let suppressClick = false;

  function chooseGroup(name) {
    group = name;
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.textContent === name));
    for (const [key, control] of inTray) control.hidden = !Object.hasOwn(groups[group], key);
  }

  function updateTools() {
    tabs.hidden = Boolean(draft);
    tools.hidden = !draft;
    preview.hidden = !draft || !draft.show;
    empty.hidden = Boolean(draft || pieces.length);
    for (const [id, node] of placed) node.setAttribute('aria-pressed', String(draft?.id === id));
    for (const [key, node] of inTray) {
      node.disabled = !enabled || pieces.length >= sceneLimit;
      node.setAttribute('aria-pressed', String(draft?.id == null && draft?.key === key));
    }
    surface.disabled = !enabled || !draft;
    const full = pieces.length >= sceneLimit;
    const idle = full ? 'Your board is full. Pick a picture to move or remove it.' : '';
    const message = draft ? labels[draft.key] + ' · Tap a spot or use the arrow keys' : idle;
    setText(help, message);
    help.hidden = !message;
    if (!draft) return;
    const name = labels[draft.key];
    const editing = draft.id !== undefined;
    setText(place, editing ? 'Done' : 'Place');
    remove.hidden = !editing;
    sizes.forEach((control, i) => control.setAttribute('aria-pressed', String(draft.size === i)));
    surface.setAttribute('aria-label', 'Place ' + name + ' at ' + Math.round(draft.x / 10) + '% across, '
      + Math.round(draft.y / 10) + '% down. Use arrow keys to move, Enter to place, Escape to cancel.');
    position(preview, draft);
  }

  function start(piece, keyboard = false) {
    if (!enabled || (piece.id === undefined && pieces.length >= sceneLimit)) return;
    const adding = piece.id === undefined;
    const spot = adding ? openSpot(pieces) : {};
    draft = { size: 1, ...spot, ...piece, original: piece, version, show: adding || keyboard };
    preview.replaceChildren(picture(draft.key));
    updateTools();
    if (keyboard) surface.focus({ preventScroll: true });
  }

  function cancel(focus = false) {
    const target = placed.get(draft?.id) ?? inTray.get(draft?.key);
    drag = draft = null;
    updateTools();
    if (focus && !target?.hidden) target?.focus({ preventScroll: true });
  }

  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return false;
    const across = (event.clientX - bounds.left) / bounds.width;
    const down = (event.clientY - bounds.top) / bounds.height;
    if (across < 0 || across > 1 || down < 0 || down > 1) return false;
    draft.x = clamp(across * 1000);
    draft.y = clamp(down * 1000);
    return true;
  }

  async function commit(deleting = false) {
    if (!enabled || !draft) return;
    const { key, x, y, size, id, version: base } = draft;
    const keyboard = editor.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
    cancel();
    const action = deleting ? 'remove' : id == null ? 'add' : 'move';
    const payload = deleting ? { action, id } : { action, key, id, x, y, size };
    const saved = await move(payload, base);
    if (!keyboard || !editor.isConnected || !saved || !enabled) return;
    if (document.activeElement !== document.body && !editor.contains(document.activeElement)
        && document.activeElement.id !== 'game-status') return;
    const target = deleting ? tabs.querySelector('[aria-pressed="true"]') : placed.get(saved.state.lastMove.id);
    (target ?? inTray.get(key))?.focus({ preventScroll: true });
  }

  // Pointer capture keeps a drag on its original button even outside the tray.
  // A tap takes the simpler two-step path, with no dragging required.
  function draggable(control, getPiece) {
    control.addEventListener('pointerdown', event => {
      if (!enabled || event.button !== 0 || event.isPrimary === false || drag) return;
      const piece = getPiece();
      if (!piece) return;
      drag = { x: event.clientX, y: event.clientY, id: event.pointerId, piece, version, started: false };
      control.setPointerCapture?.(event.pointerId);
    });
    control.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId || !enabled) return;
      if (!drag.started) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
        drag.started = true;
        start(drag.piece);
        if (!draft) return;
        draft.version = drag.version;
      }
      if (!draft) return;
      draft.show = point(event);
      preview.hidden = !draft.show;
      position(preview, draft);
    });
    control.addEventListener('pointerup', event => {
      if (!drag || drag.id !== event.pointerId) return;
      const moved = drag.started;
      drag = null;
      if (!moved) return;
      suppressClick = true;
      if (draft && point(event)) void commit();
      else cancel();
    });
    const abort = () => { if (drag?.started) cancel(); else drag = null; };
    control.addEventListener('pointercancel', abort);
    control.addEventListener('lostpointercapture', abort);
    control.addEventListener('click', event => {
      const piece = getPiece();
      if (!enabled || !piece) return;
      if (piece.id !== undefined && draft && draft.id !== piece.id && event.detail && point(event)) {
        void commit();
      } else if (draft && draft.id === piece.id && draft.key === piece.key) {
        cancel();
      } else start(piece, !event.detail);
    });
  }
  editor.addEventListener('pointerdown', () => { suppressClick = false; }, true);
  editor.addEventListener('click', event => {
    if (suppressClick && event.detail) {
      suppressClick = false;
      event.stopPropagation();
    }
  }, true);
  surface.addEventListener('click', event => {
    if (!draft) return;
    if (event.detail && !point(event)) return;
    void commit();
  });
  editor.addEventListener('keydown', event => {
    if (!enabled || event.altKey || event.ctrlKey || event.metaKey) return;
    const piece = pieces.find(p => placed.get(p.id) === event.target);
    if (event.key === 'Escape' && draft) {
      event.preventDefault();
      cancel(true);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && (piece || draft?.id !== undefined)) {
      event.preventDefault();
      if (piece) start(piece);
      void commit(true);
    } else if (Object.hasOwn(arrows, event.key) && (piece || draft)) {
      event.preventDefault();
      if (piece) start(piece, true);
      const [dx, dy] = arrows[event.key];
      const step = event.shiftKey ? 10 : 50;
      draft.x = clamp(draft.x + dx * step);
      draft.y = clamp(draft.y + dy * step);
      draft.show = true;
      updateTools();
      surface.focus({ preventScroll: true });
    }
  });

  for (const name of Object.keys(groups)) {
    tabs.append(button('scene-tab', name, () => chooseGroup(name)));
  }
  for (const [key, label] of Object.entries(labels)) {
    const item = button('scene-item');
    item.dataset.picture = key;
    item.append(picture(key), element('span', '', label));
    draggable(item, () => ({ key }));
    inTray.set(key, item);
    palette.append(item);
  }
  chooseGroup(group);
  const sizeGroup = element('div', 'scene-sizes');
  sizeGroup.setAttribute('role', 'group');
  sizeGroup.setAttribute('aria-label', 'Picture size');
  const sizes = sceneSizes.map((label, i) => {
    const control = button('scene-size', label[0], () => {
      draft.size = i;
      draft.show = true;
      updateTools();
    });
    control.setAttribute('aria-label', label);
    control.title = label;
    sizeGroup.append(control);
    return control;
  });
  const place = button('action-button primary-button', 'Place', () => commit());
  const remove = button('action-button quiet-button scene-remove', 'Remove', () => commit(true));
  const stop = button('action-button quiet-button', 'Cancel', () => cancel(true));
  tools.append(sizeGroup, remove, stop, place);
  tray.append(tabs, tools, palette);
  canvas.append(help);
  editor.append(canvas, tray);
  board.append(editor);

  return (state, canMove, room) => {
    enabled = canMove;
    pieces = state.pieces;
    version = room.version;
    const { lastMove } = state;
    const active = draft?.original ?? drag?.piece;
    if (active && (!enabled || (active.id === undefined ? pieces.length >= sceneLimit :
      !pieces.some(p => p.id === active.id && p.x === active.x && p.y === active.y
        && p.key === active.key && p.size === active.size)))) cancel();
    for (const [id, node] of placed) {
      if (!pieces.some(p => p.id === id)) {
        placed.delete(id);
        node.remove();
      }
    }
    pieces.forEach((piece, layer) => {
      const { id, key, size, x, y } = piece;
      let item = placed.get(id);
      if (!item) {
        item = button('scene-piece');
        item.dataset.piece = id;
        draggable(item, () => pieces.find(p => p.id === id));
        placed.set(id, item);
        canvas.append(item);
      }
      if (item.dataset.picture !== key) {
        item.dataset.picture = key;
        item.replaceChildren(picture(key));
      }
      position(item, piece);
      item.style.zIndex = layer + 1;
      item.dataset.latest = id === lastMove?.id;
      item.disabled = !enabled;
      item.setAttribute('aria-label', labels[key] + ', ' + sceneSizes[size] + ', '
        + Math.round(x / 10) + '% across, ' + Math.round(y / 10) + '% down. Select to move or remove.');
    });
    updateTools();
    if (!lastMove || lastMove.action === 'remove') return '';
    return 'Player ' + (lastMove.player + 1) + (lastMove.action === 'add' ? ' added ' : ' moved ') + labels[lastMove.key] + '.';
  };
}

const shared = { freePlay: true, cooperative: true, scene: true, setup,
  controls: 'Pick a picture, then tap a spot. Tap a picture on the board to change it.' };

export const gameClients = {
  'build-a-world': {
    ...shared, title: 'Build a World', kind: 'Create together · Make a scene',
    rules: 'Build an imaginary place. Tell a story or just play.',
  },
  'vision-board': {
    ...shared, title: 'Vision Board', kind: 'Create together · Picture your hopes',
    rules: 'Collect pictures of things you love or want to try.',
  },
};
