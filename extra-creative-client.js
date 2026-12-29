const BLOCK_SIDE = 10;
const BRUSHES = [
  ['forest', 'Forest'],
  ['peach', 'Peach'],
  ['honey', 'Honey'],
  ['sky', 'Sky'],
  ['plum', 'Plum'],
  ['mint', 'Mint'],
  [null, 'Eraser'],
];
const BRUSH_NAMES = new Map(BRUSHES);

const STEPS = 8;
const PITCHES = [['C5', 72], ['A4', 69], ['G4', 67], ['E4', 64], ['D4', 62], ['C4', 60]];
const STEP_MS = 60_000 / 108 / 2;

function element(tag, className = '', text = '') {
  const result = document.createElement(tag);
  result.className = className;
  result.textContent = text;
  return result;
}

function button(className, text = '') {
  const result = element('button', className, text);
  result.type = 'button';
  return result;
}

function attribute(element, name, value) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function makeEditGrid({ name, rowCount, columnCount, cellClass, rowLabels, activate }) {
  const grid = element('div', 'creative-grid');
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', name);
  grid.setAttribute('aria-description', 'Use the arrow keys to move and Enter or Space to edit a cell.');
  const cells = [];
  let focusedCell = 0;

  for (let row = 0; row < rowCount; row += 1) {
    const group = element('div', 'creative-row');
    group.setAttribute('role', 'row');
    if (rowLabels) {
      const label = element('span', 'lab-pitch', rowLabels[row]);
      label.setAttribute('role', 'rowheader');
      group.append(label);
    }

    for (let column = 0; column < columnCount; column += 1) {
      const index = row * columnCount + column;
      const cell = element('div', 'creative-slot');
      cell.setAttribute('role', 'gridcell');
      const control = button('board-button ' + cellClass);
      control.tabIndex = index === focusedCell ? 0 : -1;
      cells.push(control);
      control.addEventListener('click', () => activate(index));
      control.addEventListener('focus', () => {
        cells[focusedCell].tabIndex = -1;
        focusedCell = index;
        control.tabIndex = 0;
      });
      control.addEventListener('keydown', (event) => {
        let destination = index;
        switch (event.key) {
          case 'ArrowUp':
            if (row > 0) destination -= columnCount;
            break;
          case 'ArrowDown':
            if (row < rowCount - 1) destination += columnCount;
            break;
          case 'ArrowLeft':
            if (column > 0) destination -= 1;
            break;
          case 'ArrowRight':
            if (column < columnCount - 1) destination += 1;
            break;
          case 'Home':
            destination = event.ctrlKey ? 0 : index - column;
            break;
          case 'End':
            destination = event.ctrlKey ? cells.length - 1 : index + columnCount - column - 1;
            break;
          default:
            return;
        }
        event.preventDefault();
        cells[destination].focus();
      });
      cell.append(control);
      group.append(cell);
    }
    grid.append(group);
  }

  return { grid, cells };
}

function setupBuilder({ board, move }) {
  const builder = element('div', 'creative-builder');
  const tools = element('div', 'builder-tools');
  const palette = element('div', 'builder-palette');
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Block brushes');
  const selectedBrush = element('span', 'builder-brush-name');
  tools.append(palette, selectedBrush);
  builder.append(tools);
  let brush = BRUSHES[0][0];
  let state;
  let canEdit = false;

  const brushes = BRUSHES.map(([color, label]) => {
    const swatch = button('builder-swatch', color === null ? '×' : '');
    swatch.dataset.color = color ?? 'erase';
    swatch.setAttribute('aria-label', label);
    swatch.title = label;
    swatch.addEventListener('click', () => {
      brush = color;
      renderPalette();
    });
    palette.append(swatch);
    return { swatch, color };
  });

  function renderPalette() {
    for (const { swatch, color } of brushes) {
      attribute(swatch, 'aria-pressed', String(color === brush));
    }
    selectedBrush.textContent = BRUSH_NAMES.get(brush);
  }

  const { grid, cells } = makeEditGrid({
    name: 'Shared block canvas',
    rowCount: BLOCK_SIDE,
    columnCount: BLOCK_SIDE,
    cellClass: 'builder-block',
    activate(index) {
      if (canEdit && state.cells[index] !== brush) move({ index, color: brush });
    },
  });

  builder.append(grid);
  board.append(builder);
  renderPalette();

  return (incoming, canMove) => {
    state = incoming;
    canEdit = canMove;
    const latest = state.lastMove?.index;
    for (const [index, square] of cells.entries()) {
      const row = Math.floor(index / BLOCK_SIDE) + 1;
      const column = index % BLOCK_SIDE + 1;
      const color = state.cells[index];
      const label = color === null ? 'empty' : BRUSH_NAMES.get(color);
      const isLatest = latest === index;
      square.dataset.color = color ?? '';
      square.dataset.lastMove = isLatest;
      attribute(square, 'aria-label', 'Row ' + row + ', column ' + column + ', ' + label + (isLatest ? ', last move' : ''));
      attribute(square, 'aria-disabled', String(!canEdit));
    }
    if (latest === undefined) return '';
    const color = state.cells[latest];
    const location = 'row ' + (Math.floor(latest / BLOCK_SIDE) + 1) + ', column ' + (latest % BLOCK_SIDE + 1);
    return color === null ? 'Last move: erased the block at ' + location + '.'
      : 'Last move: placed a ' + BRUSH_NAMES.get(color).toLowerCase() + ' block at ' + location + '.';
  };
}

function playPitch(audio, midi) {
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const start = audio.currentTime + 0.012;
  const voice = audio.createOscillator();
  const envelope = audio.createGain();
  voice.type = 'sine';
  voice.frequency.value = frequency;
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(0.067, start + 0.018);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
  voice.connect(envelope);
  envelope.connect(audio.destination);
  voice.onended = () => {
    voice.disconnect();
    envelope.disconnect();
  };
  voice.start(start);
  voice.stop(start + 0.23);
}

function setupMusic({ board, move }) {
  const lab = element('div', 'creative-lab');
  const transport = element('div', 'lab-transport');
  const play = button('action-button primary-button lab-play', 'Play');
  const hint = element('p', 'lab-hint', 'Add a note to play.');
  const error = element('p', 'lab-error');
  error.setAttribute('role', 'status');
  transport.append(play, hint);
  lab.append(transport, error);

  const instrument = element('div', 'lab-instrument');
  const beats = element('div', 'lab-beats');
  beats.setAttribute('aria-hidden', 'true');
  beats.append(element('span'));
  const beatsLabels = Array.from({ length: STEPS }, (_, index) => {
    const label = element('span', 'lab-beat', String(index + 1));
    beats.append(label);
    return label;
  });
  instrument.append(beats);

  let canEdit = false;
  let state;
  let context;
  let timer;
  let activeStep = -1;

  const { grid, cells } = makeEditGrid({
    name: 'Shared note sequencer',
    rowCount: PITCHES.length,
    columnCount: STEPS,
    cellClass: 'lab-note',
    rowLabels: PITCHES.map(([pitch]) => pitch),
    activate(index) {
      if (canEdit) move({ index, enabled: !state.notes[index] });
    },
  });
  instrument.append(grid);
  lab.append(instrument);
  board.append(lab);

  function markStep(step, playing) {
    if (step < 0) return;
    beatsLabels[step].dataset.playing = playing;
    for (let row = 0; row < PITCHES.length; row += 1) {
      cells[row * STEPS + step].dataset.playing = playing;
    }
  }

  function renderTransport() {
    const hasNotes = Boolean(state?.notes.some(Boolean));
    play.disabled = !hasNotes;
    const buttonText = context ? 'Stop' : 'Play';
    const detail = hasNotes ? 'Audio plays on this device.' : 'Add a note to play.';
    if (play.textContent !== buttonText) play.textContent = buttonText;
    if (hint.textContent !== detail) hint.textContent = detail;
    attribute(play, 'aria-label', context ? 'Stop playback' : 'Play loop');
  }

  function stop() {
    const audio = context;
    context = undefined;
    clearInterval(timer);
    timer = undefined;
    markStep(activeStep, false);
    activeStep = -1;
    if (audio && audio.state !== 'closed') void audio.close().catch(() => {});
    renderTransport();
  }

  async function start() {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) {
      error.textContent = 'This browser cannot play the pattern.';
      return;
    }

    let audio;
    try {
      error.textContent = '';
      audio = new Audio();
      context = audio;
      renderTransport();
      await audio.resume();
      if (audio !== context) return;
      if (document.hidden) {
        stop();
        return;
      }

      const step = () => {
        markStep(activeStep, false);
        activeStep = (activeStep + 1) % STEPS;
        markStep(activeStep, true);
        PITCHES.forEach(([, midi], row) => {
          if (state.notes[row * STEPS + activeStep]) playPitch(audio, midi);
        });
      };
      step();
      timer = setInterval(step, STEP_MS);
    } catch {
      if (audio !== context) return;
      stop();
      error.textContent = 'The pattern could not play. Try Play again.';
    }
  }

  function stopWhenHidden() {
    if (document.hidden) stop();
  }

  play.addEventListener('click', () => {
    if (context) stop();
    else if (state?.notes.some(Boolean) && !document.hidden) void start();
  });
  document.addEventListener('visibilitychange', stopWhenHidden);
  window.addEventListener('pagehide', stop);

  const render = (incoming, canMove) => {
    state = incoming;
    canEdit = canMove;
    const latest = state.lastMove?.index;
    for (const [index, note] of cells.entries()) {
      const pitch = PITCHES[Math.floor(index / STEPS)][0];
      const step = index % STEPS + 1;
      const on = state.notes[index];
      const isLatest = latest === index;
      note.dataset.on = on;
      note.dataset.lastMove = isLatest;
      attribute(note, 'aria-pressed', String(on));
      attribute(note, 'aria-disabled', String(!canEdit));
      attribute(note, 'aria-label', pitch + ', step ' + step + (isLatest ? ', last move' : ''));
    }
    if (context && !state.notes.some(Boolean)) stop();
    else renderTransport();
    if (latest === undefined) return '';
    const pitch = PITCHES[Math.floor(latest / STEPS)][0];
    const step = latest % STEPS + 1;
    return 'Last move: ' + (state.notes[latest] ? 'added ' : 'removed ') + pitch + ' at step ' + step + '.';
  };

  render.dispose = () => {
    document.removeEventListener('visibilitychange', stopWhenHidden);
    window.removeEventListener('pagehide', stop);
    stop();
  };

  renderTransport();
  return render;
}

export const gameClients = {
  'block-builder': {
    title: 'Block Builder',
    kind: 'Play together · Make a mosaic',
    rules: 'Pick a color, then place and erase blocks on a shared canvas.',
    controls: 'Both players can edit the canvas.',
    freePlay: true,
    cooperative: true,
    setup: setupBuilder,
  },
  'music-lab': {
    title: 'Music Lab',
    kind: 'Play together · Make a loop',
    rules: 'Add and remove notes on the shared grid. Press Play to hear the pattern.',
    controls: 'Both players can edit the pattern.',
    freePlay: true,
    cooperative: true,
    setup: setupMusic,
  },
};
