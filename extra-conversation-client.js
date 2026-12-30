function element(tag, name = '', value = '') {
  const node = document.createElement(tag);
  node.className = name;
  node.textContent = value;
  return node;
}

function text(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function button(label, className = 'action-button quiet-button') {
  const node = element('button', className, label);
  node.type = 'button';
  return node;
}

function mount(board, name) {
  const container = element('div', 'cv-board ' + name);
  board.append(container);
  return container;
}

function interactiveList(list) {
  let previous;
  let controls;
  return (items, keyFor, make) => {
    const key = items.map(keyFor).join('|');
    if (previous !== key) {
      controls = items.map(make);
      list.replaceChildren(...controls.map(({ control }) => control));
      previous = key;
    }
    return controls;
  };
}

function plural(number, noun) {
  return number + ' ' + noun + (number === 1 ? '' : 's');
}

function playerName(player, room) {
  return player === room.player ? 'You' : 'The other player';
}

const LINK_COLORS = {
  fern: ['Fern', 'What could help someone feel calm?'],
  sky: ['Sky', 'What might make someone feel curious?'],
  honey: ['Honey', 'What could make a small moment feel joyful?'],
  plum: ['Plum', 'What can help when a situation feels uncertain?'],
};
const LINK_SYMBOLS = {
  spark: ['Spark', '✦'], petal: ['Petal', '✿'], wave: ['Wave', '≈'],
  kite: ['Kite', '◇'], orbit: ['Orbit', '◎'],
};

function linkName(card) {
  return LINK_COLORS[card.color][0] + ' ' + LINK_SYMBOLS[card.symbol][0];
}

function linkMatch(card, target) {
  return card && (card.color === target.color || card.symbol === target.symbol);
}

function linkFace(control, card, prefix) {
  const mark = element('span', 'cv-link-symbol');
  const name = element('span', 'cv-link-name');
  mark.setAttribute('aria-hidden', 'true');
  name.setAttribute('aria-hidden', 'true');
  control.append(mark, name);
  function update(next) {
    control.dataset.color = next.color;
    text(mark, LINK_SYMBOLS[next.symbol][1]);
    text(name, LINK_COLORS[next.color][0] + ' · ' + LINK_SYMBOLS[next.symbol][0]);
    control.setAttribute('aria-label', prefix + linkName(next));
  }
  if (card) update(card);
  return update;
}

function setupLinks({ board, move }) {
  const panel = mount(board, 'cv-links');
  const trailArea = element('div', 'cv-game-section');
  const trailTitle = element('h3', 'cv-heading', 'Match either trail');
  const trails = element('div', 'cv-link-trails');
  const handArea = element('div', 'cv-game-section');
  const handTitle = element('h3', 'cv-heading', 'Your cards');
  const hand = element('div', 'cv-card-row');
  const footer = element('div', 'cv-toolbar');
  const info = element('p', 'cv-note');
  const draw = button('Draw a card', 'action-button primary-button');
  const cue = element('p', 'cv-cue');
  const renderHand = interactiveList(hand);
  let state;
  let canMove;
  let selected = null;

  const trailControls = [0, 1].map((index) => {
    const control = button('', 'cv-link-card cv-trail');
    const update = linkFace(control, null, 'Trail ' + (index + 1) + ', ');
    control.addEventListener('click', () => {
      if (selected) move({ action: 'link', card: selected, trail: index });
    });
    trails.append(control);
    return { control, update };
  });

  function renderControls() {
    const card = state.hand.find(({ id }) => id === selected);
    if (!card || !canMove) selected = null;
    for (const [index, { control, update }] of trailControls.entries()) {
      update(state.trails[index]);
      control.disabled = !canMove || !linkMatch(card, state.trails[index]);
      control.dataset.latest = state.lastMove?.kind === 'link' && state.lastMove.trail === index;
    }
    const controls = renderHand(state.hand, ({ id }) => id, (item) => {
      const control = button('', 'cv-link-card');
      linkFace(control, item, 'Select ');
      control.addEventListener('click', () => {
        selected = selected === item.id ? null : item.id;
        renderControls();
      });
      return { control, item };
    });
    for (const { control, item } of controls) {
      const matches = state.trails.some((trail) => linkMatch(item, trail));
      control.disabled = !canMove || !matches;
      control.setAttribute('aria-pressed', String(selected === item.id));
    }
    draw.disabled = !canMove || !state.canDraw;
    text(draw, state.stockCount ? 'Draw a card' : 'Pass');
  }

  draw.addEventListener('click', () => move({ action: 'draw' }));
  trailArea.append(trailTitle, trails);
  handArea.append(handTitle, hand);
  footer.append(info, draw);
  panel.append(trailArea, handArea, footer, cue);

  return (incoming, enabled, room) => {
    state = incoming;
    canMove = enabled;
    renderControls();
    text(info, 'Other hand: ' + plural(state.handSizes[1 - room.player], 'card') + ' · Draw pile: ' + state.stockCount);
    const latest = state.lastMove;
    const card = latest?.kind === 'link' ? state.trails[latest.trail] : null;
    cue.hidden = !card || !latest.colorChanged;
    if (!cue.hidden) text(cue, 'Optional reflection: ' + LINK_COLORS[card.color][1]);
    if (!latest) return '';
    const who = playerName(latest.player, room);
    return 'Last move: ' + who + (card ? ' linked ' + linkName(card) + ' to trail ' + (latest.trail + 1)
      : latest.kind === 'draw' ? ' drew a card' : ' passed') + '.';
  };
}

const RANK_NAMES = { A: 'Ace' };

function rankName(rank) {
  return RANK_NAMES[rank] ?? rank;
}

function setupFish({ board, move }) {
  const panel = mount(board, 'cv-fish');
  const scoreboard = element('div', 'cv-fish-score');
  const scores = [0, 1].map(() => {
    const group = element('div', 'cv-score-item');
    const label = element('span', 'cv-score-label');
    const value = element('strong', 'cv-score-value');
    const ranks = element('span', 'cv-score-ranks');
    group.append(label, value, ranks);
    scoreboard.append(group);
    return { label, value, ranks };
  });
  const heading = element('h3', 'cv-heading', 'Ask for a rank in your hand');
  const hand = element('div', 'cv-card-row cv-fish-hand');
  const renderHand = interactiveList(hand);
  const info = element('p', 'cv-note');
  const cue = element('p', 'cv-cue', 'Optional reflection: What’s something worth trying again when the first try doesn’t work?');
  panel.append(scoreboard, heading, hand, info, cue);

  return (state, canMove, room) => {
    for (const [index, group] of scores.entries()) {
      const player = index === 0 ? room.player : 1 - room.player;
      text(group.label, index === 0 ? 'Your pairs' : 'Other player’s pairs');
      text(group.value, String(state.pairs[player].length));
      text(group.ranks, state.pairs[player].map(rankName).join(', '));
    }
    const controls = renderHand(state.hand, (rank) => rank, (rank) => {
      const control = button('', 'cv-fish-card');
      control.setAttribute('aria-label', 'Ask for ' + rankName(rank));
      const pip = element('span', 'cv-fish-rank', rank);
      const art = element('span', 'cv-fish-art');
      pip.setAttribute('aria-hidden', 'true');
      art.setAttribute('aria-hidden', 'true');
      control.append(pip, art);
      control.addEventListener('click', () => move({ rank }));
      return { control, rank };
    });
    for (const { control } of controls) control.disabled = !canMove;
    text(info, 'Other hand: ' + plural(state.handSizes[1 - room.player], 'card') + ' · Pond: ' + state.stockCount);
    const latest = state.lastMove;
    cue.hidden = latest?.kind !== 'miss';
    if (!latest) return '';
    return 'Last move: ' + playerName(latest.player, room) + ' asked for ' + rankName(latest.rank)
      + (latest.kind === 'hit' ? ' and made a pair.' : ' and went fishing.');
  };
}

function setupChoices({ board, move }) {
  const panel = mount(board, 'cv-preferences');
  const progress = element('p', 'cv-note');
  const options = element('div', 'cv-preference-options');
  const question = element('h3', 'cv-heading', 'Would you rather…');
  const optionControls = ['a', 'b'].map((choice) => {
    const control = button('', 'cv-preference');
    control.addEventListener('click', () => move({ action: 'vote', choice }));
    options.append(control);
    return { control, choice };
  });
  const details = element('div', 'cv-choice-details');
  const status = element('p', 'cv-note');
  status.setAttribute('role', 'status');
  const compare = element('ul', 'cv-compare');
  const votes = [element('li'), element('li')];
  compare.append(...votes);
  details.append(status, compare);
  const footer = element('div', 'cv-toolbar');
  const pass = button('Pass');
  const skip = button('Skip question');
  const next = button('Next question', 'action-button primary-button');
  pass.addEventListener('click', () => move({ action: 'vote', choice: 'pass' }));
  skip.addEventListener('click', () => move({ action: 'skip' }));
  next.addEventListener('click', () => move({ action: 'next' }));
  footer.append(pass, skip, next);
  panel.append(progress, question, options, details, footer);

  return (state, canMove, room) => {
    const revealed = Boolean(state.votes);
    const voted = state.ownVote !== null;
    const finished = Boolean(state.result);
    text(progress, 'Question ' + state.number + ' of ' + state.total);
    for (const [index, { control, choice }] of optionControls.entries()) {
      text(control, state.options[index]);
      control.disabled = !canMove || voted;
      control.setAttribute('aria-pressed', String(state.ownVote === choice));
    }
    compare.hidden = !revealed;
    status.hidden = finished || revealed;
    if (!status.hidden) {
      text(status, voted ? 'Your choice is in. Waiting for the other player.'
        : state.otherReady ? 'The other player has chosen. Pick an option or pass.'
          : 'Your choice stays private until you’ve both chosen or passed.');
    }
    if (revealed) {
      const summaries = [state.votes[room.player], state.votes[1 - room.player]];
      summaries.forEach((vote, index) => {
        const name = index === 0 ? 'You' : 'The other player';
        text(votes[index], vote === 'pass' ? name + ' passed.'
          : name + ' chose “' + state.options[vote === 'a' ? 0 : 1] + '”.');
      });
    }
    pass.hidden = voted || finished;
    pass.disabled = !canMove;
    skip.hidden = revealed || finished;
    skip.disabled = !canMove;
    next.hidden = !revealed || finished;
    next.disabled = !canMove;
    text(next, state.number === state.total ? 'Finish round' : 'Next question');
    footer.hidden = finished;
    if (state.lastMove?.kind === 'reveal') return 'Both players’ choices are revealed.';
    if (state.lastMove?.kind === 'skip') return 'The previous question was skipped.';
    return '';
  };
}

function setupBingo({ board, move }) {
  const panel = mount(board, 'cv-bingo');
  const top = element('div', 'cv-bingo-call');
  const call = element('h3', 'cv-heading');
  const draw = button('Draw a feeling', 'action-button primary-button');
  const history = element('p', 'cv-note');
  const cue = element('p', 'cv-cue');
  const grid = element('div', 'cv-feelings-grid');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Shared bingo board');
  const cells = Array.from({ length: 9 }, (_, index) => {
    const control = button('', 'cv-feeling');
    control.addEventListener('click', () => move({ action: 'mark', index }));
    grid.append(control);
    return control;
  });
  draw.addEventListener('click', () => move({ action: 'draw' }));
  top.append(call, draw);
  panel.append(top, grid, history, cue);

  return (state, canMove) => {
    const feeling = state.drawn.at(-1);
    text(call, feeling ?? 'Draw your first feeling');
    draw.disabled = !canMove || !state.remaining;
    text(draw, state.remaining ? 'Draw a feeling' : 'All feelings drawn');
    text(history, state.drawn.length ? 'Drawn: ' + state.drawn.join(', ') : 'Drawn feelings will appear here.');
    cue.hidden = !feeling || Boolean(state.result);
    if (!cue.hidden) text(cue, 'Optional reflection: When might a character in a story feel ' + feeling.toLowerCase() + '?');
    cells.forEach((cell, index) => {
      const label = state.board[index];
      const marked = state.marked.includes(index);
      const drawn = state.drawn.includes(label);
      const latest = state.lastMove?.index === index;
      text(cell, label);
      cell.disabled = !canMove || marked || !drawn;
      cell.dataset.drawn = drawn;
      cell.dataset.winning = state.winning.includes(index);
      cell.dataset.latest = latest;
      cell.setAttribute('aria-pressed', String(marked));
      cell.setAttribute('aria-label', label + (marked ? ', marked' : drawn ? ', available to mark' : ', waiting to be drawn'));
    });
    const latest = state.lastMove;
    if (!latest) return '';
    return latest.kind === 'draw' ? 'Drawn feeling: ' + latest.feeling + '.' : 'Marked ' + state.board[latest.index] + '.';
  };
}

export const gameClients = {
  'color-links': {
    title: 'Color Links',
    kind: 'Take turns · Match cards',
    rules: 'Link a card to either trail by matching its color or symbol. If no card fits, draw and pass. Empty your hand to win. If the pile runs out and neither player can go, the smaller hand wins.',
    controls: 'Pick a card that matches either trail, then choose the trail.',
    glyphs: ['1', '2'],
    setup: setupLinks,
  },
  'go-fish': {
    title: 'Go Fish',
    kind: 'Take turns · Collect pairs',
    rules: 'Ask for a rank you’re holding. If the other player has it, collect the pair and go again. Otherwise draw from the pond. If you draw the rank you asked for, go again. The most pairs wins.',
    controls: 'Pick a rank in your hand to ask the other player.',
    glyphs: ['1', '2'],
    setup: setupFish,
  },
  'would-you-rather': {
    title: 'Would You Rather',
    kind: 'Play together · Compare choices',
    rules: 'Pick an option or pass. Both answers stay private until you’ve each had a turn to choose. Either player can skip a question.',
    controls: 'Read the two options and choose, pass, or skip.',
    glyphs: ['1', '2'],
    freePlay: true,
    cooperative: true,
    success: ['Round complete', 'Start a new round whenever you’d like more questions.'],
    setup: setupChoices,
  },
  'feelings-bingo': {
    title: 'Feelings Bingo',
    kind: 'Play together · Draw and mark',
    rules: 'Draw a feeling, then mark it if it’s on the shared board. Make a row, column, or diagonal of three.',
    controls: 'Either player can draw a feeling or mark a feeling that’s been drawn.',
    glyphs: ['1', '2'],
    freePlay: true,
    cooperative: true,
    success: ['Bingo!', 'You made a line together.'],
    setup: setupBingo,
  },
};
