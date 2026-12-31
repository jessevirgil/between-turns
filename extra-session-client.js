const INKS = [
  ['forest', 'Forest', '#284338'], ['blue', 'Blue', '#4a78a0'], ['red', 'Coral', '#b45849'],
  ['green', 'Leaf', '#6f9954'], ['gold', 'Gold', '#b48229'],
];
const INK_COLORS = new Map(INKS.map(([id, , color]) => [id, color]));
const SKETCH_WIDTH = 768;
const SKETCH_HEIGHT = 576;
const STROKE_LIMIT = 64;
const POINT_LIMIT = 56;

function element(tag, css = '', text = '') {
  const node = document.createElement(tag);
  node.className = css;
  node.textContent = text;
  return node;
}

function button(css, text) {
  const node = element('button', css, text);
  node.type = 'button';
  return node;
}

function updateText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function canvas(css, label) {
  const node = element('canvas', css);
  node.width = SKETCH_WIDTH;
  node.height = SKETCH_HEIGHT;
  node.setAttribute('aria-label', label);
  return node;
}

function plotStroke(context, { ink, points }) {
  const x = value => value * SKETCH_WIDTH / 1000;
  const y = value => value * SKETCH_HEIGHT / 1000;
  context.lineWidth = 8;
  context.strokeStyle = INK_COLORS.get(ink);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(x(points[0]), y(points[1]));
  if (points.length === 2) context.lineTo(x(points[0]) + 0.25, y(points[1]));
  for (let index = 2; index < points.length; index += 2) {
    context.lineTo(x(points[index]), y(points[index + 1]));
  }
  context.stroke();
}

function packPoints(points) {
  const count = points.length / 2;
  if (count <= POINT_LIMIT) return points;
  return Array.from({ length: POINT_LIMIT }, (_, index) => {
    const point = Math.round(index * (count - 1) / (POINT_LIMIT - 1)) * 2;
    return [points[point], points[point + 1]];
  }).flat();
}

function createSketch(move) {
  const wrap = element('div', 'session-sketch');
  const tools = element('div', 'session-sketch-tools');
  const palette = element('div', 'session-inks');
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Drawing colors');
  const undo = button('action-button quiet-button session-undo', 'Undo stroke');
  tools.append(palette, undo);
  const surface = canvas('session-canvas', 'Shared drawing');
  surface.setAttribute('aria-description', 'Use the arrow keys to move. Press Enter to start or finish a line, or Space to place a dot.');
  const full = element('p', 'session-help', 'The drawing is full. Undo a stroke or start a new round.');
  full.hidden = true;
  wrap.append(tools, surface, full);
  const context = surface.getContext('2d');
  let strokes = [];
  let active;
  let pointer = null;
  let cursor = [500, 500];
  let keyboard = false;
  let selected = INKS[0][0];
  let editable = false;

  const colors = INKS.map(([ink, label, color]) => {
    const swatch = button('session-ink', '');
    swatch.title = label;
    swatch.setAttribute('aria-label', label);
    swatch.style.setProperty('--swatch', color);
    swatch.addEventListener('click', () => {
      selected = ink;
      renderPalette();
    });
    palette.append(swatch);
    return { ink, swatch };
  });

  function renderPalette() {
    for (const { ink, swatch } of colors) swatch.setAttribute('aria-pressed', String(ink === selected));
  }

  function redraw() {
    context.clearRect(0, 0, SKETCH_WIDTH, SKETCH_HEIGHT);
    for (const stroke of strokes) plotStroke(context, stroke);
    if (active) plotStroke(context, active);
    if (editable && document.activeElement === surface && pointer === null) {
      const [x, y] = [cursor[0] * SKETCH_WIDTH / 1000, cursor[1] * SKETCH_HEIGHT / 1000];
      context.beginPath();
      context.lineWidth = 3;
      context.strokeStyle = '#637b70';
      context.arc(x, y, 9, 0, Math.PI * 2);
      context.stroke();
    }
  }

  function ready() {
    return editable && strokes.length < STROKE_LIMIT;
  }

  function record(x, y) {
    const points = active.points;
    const n = points.length;
    if (n && Math.hypot(x - points[n - 2], y - points[n - 1]) < 5) return;
    if (n >= 448) points.splice(n - 2, 2, x, y);
    else points.push(x, y);
  }

  function sendStroke() {
    const stroke = { ink: active.ink, points: packPoints(active.points) };
    active = undefined;
    keyboard = false;
    if (!ready()) {
      redraw();
      return;
    }
    move({ action: 'stroke', ...stroke });
  }

  function pointAt(event) {
    const bounds = surface.getBoundingClientRect();
    const clamp = ratio => Math.max(0, Math.min(1000, Math.round(1000 * ratio)));
    return [clamp((event.clientX - bounds.left) / bounds.width), clamp((event.clientY - bounds.top) / bounds.height)];
  }

  surface.addEventListener('pointerdown', event => {
    if (!ready() || event.button !== 0 || pointer !== null) return;
    event.preventDefault();
    surface.focus({ preventScroll: true });
    surface.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    keyboard = false;
    active = { ink: selected, points: pointAt(event) };
    redraw();
  });

  surface.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer || !active) return;
    record(...pointAt(event));
    redraw();
  });

  surface.addEventListener('pointerup', event => {
    if (event.pointerId !== pointer || !active) return;
    pointer = null;
    record(...pointAt(event));
    sendStroke();
  });

  function cancelPointer(event) {
    if (event.pointerId !== pointer) return;
    pointer = null;
    active = undefined;
    redraw();
  }

  surface.addEventListener('pointercancel', cancelPointer);
  surface.addEventListener('lostpointercapture', cancelPointer);
  surface.addEventListener('focus', redraw);
  surface.addEventListener('blur', () => {
    if (keyboard) {
      keyboard = false;
      active = undefined;
    }
    redraw();
  });

  surface.addEventListener('keydown', event => {
    if (!editable || pointer !== null) return;
    const offsets = { ArrowUp: [0, -28], ArrowDown: [0, 28], ArrowLeft: [-28, 0], ArrowRight: [28, 0] };
    const offset = offsets[event.key];
    if (offset) {
      event.preventDefault();
      cursor = cursor.map((value, index) => Math.max(0, Math.min(1000, value + offset[index])));
      if (keyboard && active) record(...cursor);
    } else if (event.key === 'Enter' && ready() && !event.repeat) {
      event.preventDefault();
      if (keyboard) sendStroke();
      else {
        keyboard = true;
        active = { ink: selected, points: [...cursor] };
      }
    } else if (event.key === ' ' && ready() && !event.repeat && !keyboard) {
      event.preventDefault();
      active = { ink: selected, points: [...cursor] };
      sendStroke();
    } else if (event.key === 'Escape' && keyboard) {
      event.preventDefault();
      keyboard = false;
      active = undefined;
    }
    redraw();
  });

  undo.addEventListener('click', () => {
    if (editable && !undo.disabled && strokes.length) move({ action: 'undo' });
  });

  renderPalette();

  return {
    wrap,
    update(incoming, showTools, canDraw, saving) {
      strokes = incoming;
      editable = canDraw;
      tools.hidden = !showTools;
      surface.dataset.editable = editable;
      surface.tabIndex = editable ? 0 : -1;
      undo.disabled = !editable || saving || strokes.length === 0;
      full.hidden = !showTools || strokes.length < STROKE_LIMIT;
      if (!showTools) {
        active = undefined;
        keyboard = false;
        pointer = null;
      }
      redraw();
    },
  };
}

function setupDraw({ board, move }) {
  const pane = element('div', 'session-pane');
  const callout = element('div', 'session-role');
  const title = element('h3', 'session-role-title');
  const description = element('p', 'session-help');
  const secret = element('strong', 'session-secret');
  callout.append(title, description, secret);
  const sketch = createSketch(move);
  const form = element('form', 'session-guess-form');
  const field = element('label', 'session-field', 'Your guess');
  const guess = element('input');
  guess.type = 'text';
  guess.maxLength = 64;
  guess.autocomplete = 'off';
  guess.spellcheck = false;
  guess.required = true;
  field.append(guess);
  const send = element('button', 'action-button primary-button', 'Guess');
  send.type = 'submit';
  form.append(field, send);
  const latestGuess = element('p', 'session-help session-latest-guess');
  pane.append(callout, sketch.wrap, form, latestGuess);
  board.append(pane);
  let canGuess = false;

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const text = guess.value.trim();
    if (!canGuess || !text) return;
    const accepted = await move({ action: 'guess', text });
    if (accepted && guess.value.trim() === text) guess.value = '';
    if (!form.hidden && (document.activeElement === send || document.activeElement === document.body)) guess.focus();
  });

  return (state, canMove, room, saving) => {
    const draws = room.player === state.drawer;
    const finished = state.result === 'won';
    updateText(title, finished ? 'The word' : draws ? 'You’re drawing' : 'You’re guessing');
    updateText(description, finished ? '' : draws
      ? 'Only you can see this word. Draw it without using letters.' : 'Watch the sketch and guess whenever you’re ready.');
    secret.hidden = !state.word;
    updateText(secret, state.word ?? '');
    sketch.update(state.strokes, draws && !finished, draws && canMove, saving);
    form.hidden = draws || finished;
    canGuess = !draws && canMove;
    send.disabled = !canGuess;
    latestGuess.hidden = !state.guess;
    updateText(latestGuess, state.guess ? 'Last guess: ' + state.guess : '');
    if (state.lastMove?.action === 'guess') return 'Last move: made a guess.';
    if (state.lastMove?.action === 'stroke') return 'Last move: drew a stroke.';
    return state.lastMove?.action === 'undo' ? 'Last move: undid a stroke.' : '';
  };
}

function plotReference(context, shapes) {
  context.clearRect(0, 0, SKETCH_WIDTH, SKETCH_HEIGHT);
  for (const [type, ink, x, y, a, b, c, d] of shapes) {
    context.save();
    context.scale(SKETCH_WIDTH / 1000, SKETCH_HEIGHT / 1000);
    context.fillStyle = INK_COLORS.get(ink);
    context.beginPath();
    if (type === 'rect') context.rect(x, y, a, b);
    else if (type === 'circle') context.ellipse(x, y, a * SKETCH_HEIGHT / SKETCH_WIDTH, a, 0, 0, 2 * Math.PI);
    else {
      context.moveTo(x, y);
      context.lineTo(a, b);
      context.lineTo(c, d);
      context.closePath();
    }
    context.fill();
    context.restore();
  }
}

function setupMirror({ board, move }) {
  const pane = element('div', 'session-pane session-mirror');
  const callout = element('div', 'session-role');
  const title = element('h3', 'session-role-title');
  const description = element('p', 'session-help');
  callout.append(title, description);
  const pair = element('div', 'session-mirror-pair');
  const example = element('figure', 'session-reference');
  const caption = element('figcaption', 'session-mirror-caption', 'Original');
  const illustration = canvas('session-canvas', 'Original geometric drawing');
  example.append(caption, illustration);
  const sketch = createSketch(move);
  const drawing = element('div', 'session-mirror-drawing');
  drawing.append(element('p', 'session-mirror-caption', 'Shared drawing'), sketch.wrap);
  pair.append(example, drawing);
  const reveal = button('action-button primary-button', 'Reveal original');
  reveal.addEventListener('click', () => move({ action: 'reveal' }));
  pane.append(callout, pair, reveal);
  board.append(pane);
  let lastReference = '';
  const context = illustration.getContext('2d');

  return (state, canMove, room, saving) => {
    const speaks = room.player === state.speaker;
    const revealed = state.result === 'won';
    updateText(title, revealed ? 'Compare the two drawings' : speaks ? 'You’re describing' : 'You’re drawing');
    updateText(description, revealed ? 'Take a moment to notice what you each interpreted.' : speaks
      ? 'Describe the original aloud. Only you can see it until someone reveals it.'
      : 'Use the spoken directions to make your own version.');
    example.hidden = !state.reference;
    pair.dataset.referenced = Boolean(state.reference);
    if (state.reference) {
      const referenceKey = JSON.stringify(state.reference);
      if (referenceKey !== lastReference) plotReference(context, state.reference);
      lastReference = referenceKey;
    } else if (lastReference) {
      context.clearRect(0, 0, SKETCH_WIDTH, SKETCH_HEIGHT);
      lastReference = '';
    }
    sketch.update(state.strokes, !speaks && !revealed, !speaks && canMove, saving);
    reveal.hidden = revealed;
    reveal.disabled = !canMove || saving;
    if (revealed) return 'Last move: revealed the original.';
    if (state.lastMove?.action === 'stroke') return 'Last move: drew a stroke.';
    return state.lastMove?.action === 'undo' ? 'Last move: undid a stroke.' : '';
  };
}

function setupTower({ board, move }) {
  const pane = element('div', 'session-tower-pane');
  const platform = element('div', 'session-tower');
  platform.setAttribute('role', 'group');
  platform.setAttribute('aria-label', 'Tower blocks');
  const tip = element('p', 'session-help', 'The top two layers stay in place. Blocks marked ✦ can bring up an optional prompt.');
  const prompt = element('p', 'session-tower-prompt');
  const blocks = [];
  let enabled = false;
  let current;
  for (let row = 0; row < 10; row += 1) {
    const layer = element('div', 'session-tower-layer');
    layer.dataset.axis = row % 2;
    const slots = [];
    for (let column = 0; column < 3; column += 1) {
      const invitesPrompt = row >= 2 && (row + column) % 4 === 0;
      const block = button('board-button session-tower-block', invitesPrompt ? '✦' : '');
      block.addEventListener('click', () => {
        if (enabled && row >= 2 && current.layers[row][column]) move({ row, column });
      });
      layer.append(block);
      slots.push({ block, invitesPrompt });
    }
    platform.append(layer);
    blocks.push(slots);
  }
  pane.append(platform, tip, prompt);
  board.append(pane);

  return (state, canMove) => {
    enabled = canMove;
    current = state;
    platform.dataset.tumbled = state.result === 'lost';
    for (const [row, slots] of blocks.entries()) {
      slots.forEach(({ block, invitesPrompt }, column) => {
        const occupied = state.layers[row][column];
        const latest = state.lastMove?.row === row && state.lastMove.column === column;
        block.dataset.occupied = occupied;
        block.dataset.lastMove = latest;
        const available = enabled && row >= 2 && occupied;
        block.setAttribute('aria-disabled', String(!available));
        block.tabIndex = available ? 0 : -1;
        block.setAttribute('aria-label', 'Layer ' + (10 - row) + ', ' + ['left', 'middle', 'right'][column] +
          (occupied ? ', block' : ', empty') + (row < 2 ? ', protected' : '') + (invitesPrompt && occupied ? ', optional prompt' : '') +
          (latest ? ', last move' : ''));
      });
    }
    prompt.hidden = !state.prompt;
    updateText(prompt, state.prompt ? 'Optional prompt: ' + state.prompt : '');
    const last = state.lastMove;
    return last ? 'Last move: pulled a block from layer ' + (10 - last.row) + '.' +
      (state.prompt ? ' Optional prompt: ' + state.prompt : '') : '';
  };
}

function setupWheel({ board, move }) {
  const pane = element('div', 'session-wheel-pane');
  const visual = element('div', 'session-wheel-visual');
  visual.setAttribute('aria-hidden', 'true');
  const dial = element('div', 'session-wheel-dial');
  const pointer = element('span', 'session-wheel-pointer');
  const hub = element('span', 'session-wheel-hub');
  visual.append(dial, hub, pointer);

  const actions = element('div', 'session-wheel-actions');
  const spin = button('action-button primary-button', 'Spin wheel');
  const result = element('p', 'session-wheel-result');
  actions.append(spin, result);
  const labels = element('ol', 'session-wheel-labels');
  const settings = element('details', 'session-wheel-settings');
  const summary = element('summary', '', 'Edit labels');
  const form = element('form', 'session-wheel-form');
  const save = element('button', 'action-button quiet-button', 'Save labels');
  const notice = element('p', 'session-help session-wheel-notice');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  save.type = 'submit';
  settings.append(summary, form);
  pane.append(visual, actions, labels, settings);
  board.append(pane);

  let state;
  let enabled = false;
  let rotation = 0;
  let spins = 0;
  let original = [];
  const items = [];
  const inputs = [];
  for (let index = 0; index < 6; index += 1) {
    const badge = element('span', 'session-wheel-number', String(index + 1));
    const angle = index * Math.PI / 3;
    badge.style.left = (50 + 34 * Math.sin(angle)) + '%';
    badge.style.top = (50 - 34 * Math.cos(angle)) + '%';
    dial.append(badge);
    const item = element('li', 'session-wheel-label');
    labels.append(item);
    items.push(item);

    const field = element('label', 'session-field', 'Label ' + (index + 1));
    const input = element('input');
    input.type = 'text';
    input.required = true;
    input.maxLength = 42;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.addEventListener('input', () => input.setCustomValidity(''));
    field.append(input);
    form.append(field);
    inputs.push(input);
  }
  form.append(notice, save);

  settings.addEventListener('toggle', () => {
    if (!settings.open || !state) return;
    notice.hidden = true;
    original = [...state.labels];
    inputs.forEach((input, index) => {
      input.value = state.labels[index];
      input.setCustomValidity('');
    });
  });

  spin.addEventListener('click', () => {
    if (enabled) move({ action: 'spin' });
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!enabled) return;
    const nextLabels = inputs.map(input => input.value.trim().replace(/\s+/g, ' '));
    const invalid = nextLabels.findIndex(label => /\p{Cc}/u.test(label) || !label.replace(/\p{Cf}/gu, '').trim());
    if (invalid >= 0) {
      inputs[invalid].setCustomValidity('Enter a label using visible text.');
      inputs[invalid].reportValidity();
      return;
    }
    const edits = [];
    for (const [index, label] of nextLabels.entries()) {
      if (label === original[index] || label === state.labels[index]) continue;
      if (original[index] !== state.labels[index]) {
        notice.textContent = 'Your partner changed label ' + (index + 1) + ' to “' + state.labels[index]
          + '”. Save again to use your text, or close the editor to keep theirs.';
        notice.hidden = false;
        original[index] = state.labels[index];
        inputs[index].focus();
        return;
      }
      edits.push({ index, previous: original[index], label });
    }
    const saved = !edits.length || await move({ action: 'customize', edits });
    if (saved && settings.open) {
      settings.open = false;
      summary.focus({ preventScroll: true });
    }
  });

  return (incoming, canMove) => {
    state = incoming;
    enabled = canMove;
    spin.disabled = !canMove;
    save.disabled = !canMove;
    state.labels.forEach((label, index) => {
      updateText(items[index], label);
      items[index].dataset.picked = index === state.picked;
    });
    if (state.spins !== spins) {
      spins = state.spins;
      if (state.picked === null) {
        rotation = 0;
        dial.style.setProperty('--wheel-angle', '0deg');
      } else {
        const target = (360 - state.picked * 60) % 360;
        rotation += 720 + (target - rotation % 360 + 360) % 360;
        dial.style.setProperty('--wheel-angle', rotation + 'deg');
      }
    }
    inputs.forEach((input, index) => {
      input.readOnly = !canMove;
      if (!settings.open || input.value === original[index]) {
        original[index] = state.labels[index];
        input.value = state.labels[index];
      }
    });
    updateText(result, state.picked === null ? 'Share if you want. Passing is always okay.' : state.labels[state.picked]);
    return state.picked === null ? '' : 'Spin ' + state.spins + ': ' + state.labels[state.picked] + '.';
  };
}

export const gameClients = {
  'draw-guess': {
    title: 'Draw & Guess',
    kind: 'Play together · Draw and guess',
    rules: 'One person draws a secret word while the other guesses. There’s no timer.',
    controls: 'Draw the word or type a guess.',
    success: ['You guessed it!', 'Start a new round to trade roles.'],
    freePlay: true,
    cooperative: true,
    setup: setupDraw,
  },
  'mirror-drawing': {
    title: 'Mirror Drawing',
    kind: 'Play together · Describe and draw',
    rules: 'One person describes a picture aloud. The other draws it from the directions.',
    controls: 'Talk through the drawing, then reveal the original to compare.',
    success: ['Original revealed', 'Start a new round to trade roles.'],
    freePlay: true,
    cooperative: true,
    setup: setupMirror,
  },
  'tumble-tower': {
    title: 'Tumble Tower',
    kind: 'Take turns · Balance the tower',
    rules: 'Pull a block without leaving the tower off balance. Some blocks have an optional prompt.',
    controls: 'Choose a block below the top two layers.',
    failure: ['The tower tumbled', 'Start a new round whenever you’re ready.'],
    cooperative: true,
    setup: setupTower,
  },
  'prompt-wheel': {
    title: 'Prompt Wheel',
    kind: 'Play together · Pick a prompt',
    rules: 'Spin for a shared conversation prompt, or edit the wheel with your own ideas.',
    controls: 'Either player can spin or edit the labels.',
    freePlay: true,
    cooperative: true,
    setup: setupWheel,
  },
};
