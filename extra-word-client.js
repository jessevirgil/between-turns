function element(tag, name, value = '') {
  const node = document.createElement(tag);
  node.className = name;
  node.textContent = value;
  return node;
}

function text(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function action(label, style = 'quiet', type = 'button') {
  const button = element('button', 'action-button ' + style + '-button', label);
  button.type = type;
  return button;
}

function guestCard(guest) {
  const label = element('label', 'mystery-card');
  label.dataset.guest = guest.id;
  const input = element('input', 'mystery-choice');
  input.type = 'radio';
  input.name = 'mystery-guest';
  input.value = guest.id;
  input.setAttribute('aria-labelledby', 'mystery-name-' + guest.id);
  input.setAttribute('aria-describedby', 'mystery-details-' + guest.id + ' mystery-tag-' + guest.id);
  const portrait = element('span', 'mystery-portrait');
  portrait.setAttribute('aria-hidden', 'true');
  portrait.dataset.look = guest.look.split(' ')[0].toLowerCase();
  const head = element('i', 'mystery-face');
  portrait.append(head);
  const name = element('span', 'mystery-name', guest.name);
  name.id = 'mystery-name-' + guest.id;
  const details = element('span', 'mystery-details', [guest.place, guest.item, guest.look].join(' · '));
  details.id = 'mystery-details-' + guest.id;
  const tag = element('span', 'mystery-tag');
  tag.id = 'mystery-tag-' + guest.id;
  const bio = element('span', 'mystery-bio');
  bio.append(name, details, tag);
  label.append(portrait, bio, input);
  return { label, input, tag, name: guest.name };
}

function setupMystery({ board, move }) {
  const container = element('div', 'extra-word-board mystery-board');
  const clues = element('section', 'mystery-clue-panel');
  const cluesHeading = element('h3', 'extra-word-heading', 'Clues');
  const clueList = element('ul', 'mystery-clues');
  const more = action('Reveal another clue');
  const clueRow = element('div', 'mystery-clue-row');
  clueRow.append(cluesHeading, more);
  clues.append(clueRow, clueList);

  const form = element('form', 'mystery-form');
  const field = element('fieldset', 'mystery-roster');
  const legend = element('legend', 'extra-word-heading', 'Guests');
  const grid = element('div', 'mystery-grid');
  field.append(legend, grid);
  const footer = element('div', 'mystery-footer');
  const guesses = element('p', 'mystery-guesses');
  guesses.setAttribute('role', 'status');
  const submit = action('Make guess', 'primary', 'submit');
  footer.append(guesses, submit);
  form.append(field, footer);
  container.append(clues, form);
  board.append(container);

  let cards;
  let enabled = false;
  function selectedGuest() {
    return form.elements.namedItem('mystery-guest')?.value || '';
  }

  more.addEventListener('click', () => move({ action: 'clue' }));
  form.addEventListener('change', () => {
    submit.disabled = !enabled || !selectedGuest();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const guest = selectedGuest();
    if (enabled && guest) move({ action: 'guess', guest });
  });

  return (state, canMove) => {
    enabled = canMove;
    if (!cards) {
      cards = new Map(state.guests.map((guest) => [guest.id, guestCard(guest)]));
      grid.append(...Array.from(cards.values(), ({ label }) => label));
    }
    while (clueList.children.length > state.clues.length) clueList.lastElementChild.remove();
    state.clues.forEach((value, index) => {
      const item = clueList.children[index] || clueList.appendChild(element('li', 'mystery-clue'));
      text(item, value);
    });
    more.disabled = !canMove || !state.hasClue;
    more.hidden = !state.hasClue || Boolean(state.result);
    for (const [id, { input, label, tag }] of cards) {
      const ruledOut = state.guesses.includes(id) && state.answer !== id;
      input.disabled = !canMove || ruledOut;
      if (ruledOut || state.result) input.checked = false;
      label.dataset.ruledOut = ruledOut;
      label.dataset.answer = state.answer === id;
      label.dataset.latest = state.lastMove?.guest === id;
      text(tag, state.answer === id ? 'Mystery guest' : ruledOut ? 'Ruled out' : '');
    }
    submit.disabled = !canMove || !selectedGuest();
    footer.hidden = Boolean(state.result);
    text(guesses, state.remaining === 1 ? '1 guess left' : state.remaining + ' guesses left');

    if (state.lastMove?.action === 'clue') return 'Last move: a new clue was revealed.';
    if (state.lastMove?.action === 'guess') return 'Last move: guessed ' + cards.get(state.lastMove.guest).name + '.';
    return '';
  };
}

const VALID_ANSWER = /^\p{L}[\p{L}\p{M}\p{N} .,'’&-]*$/u;

function setupCategories({ board, move }) {
  const container = element('div', 'extra-word-board category-board');
  const letterPanel = element('div', 'category-letter-panel');
  const letterTile = element('span', 'category-letter');
  const letterBody = element('div', 'category-letter-body');
  const letterTitle = element('h3', 'extra-word-heading');
  const count = element('p', 'category-count');
  count.setAttribute('role', 'status');
  letterBody.append(letterTitle, count);
  letterPanel.append(letterTile, letterBody);
  letterTile.setAttribute('aria-hidden', 'true');

  const prompts = element('ul', 'category-prompts');
  const promptCards = Array.from({ length: 4 }, () => {
    const card = element('li', 'category-card');
    const label = element('span', 'category-label');
    const answer = element('span', 'category-answer');
    card.append(label, answer);
    prompts.append(card);
    return { card, label, answer };
  });

  const form = element('form', 'category-form');
  const activePrompt = element('h3', 'extra-word-heading');
  const fieldLabel = element('label', 'category-input-label', 'Your suggestion');
  fieldLabel.htmlFor = 'category-suggestion';
  const field = element('input', 'category-input');
  field.id = 'category-suggestion';
  field.required = true;
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.setAttribute('aria-describedby', 'category-help');
  const help = element('p', 'category-help');
  help.id = 'category-help';
  const propose = action('Suggest answer', 'primary', 'submit');
  const inputRow = element('div', 'category-input-row');
  inputRow.append(field, propose);
  form.append(activePrompt, fieldLabel, inputRow, help);

  const review = element('section', 'category-review');
  review.hidden = true;
  const suggestionLabel = element('h3', 'extra-word-heading');
  const suggestion = element('p', 'category-suggestion');
  const instruction = element('p', 'category-help');
  instruction.setAttribute('role', 'status');
  const choices = element('div', 'category-choices');
  const accept = action('Use this answer', 'primary');
  const retry = action('Try another');
  const withdraw = action('Withdraw suggestion');
  choices.append(accept, retry, withdraw);
  review.append(suggestionLabel, suggestion, instruction, choices);
  container.append(letterPanel, prompts, form, review);
  board.append(container);

  let activeLetter;
  let previousCount;
  field.addEventListener('input', () => field.setCustomValidity(''));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const answer = field.value.trim().replace(/\s+/g, ' ').normalize('NFC');
    if (!VALID_ANSWER.test(answer) || answer.normalize('NFD')[0].toUpperCase() !== activeLetter) {
      field.setCustomValidity('Enter an answer that starts with ' + activeLetter + '. Use letters and simple punctuation.');
      field.reportValidity();
      return;
    }
    move({ action: 'propose', text: answer });
  });
  accept.addEventListener('click', () => move({ action: 'accept' }));
  retry.addEventListener('click', () => move({ action: 'retry' }));
  withdraw.addEventListener('click', () => move({ action: 'withdraw' }));

  return (state, canMove, room) => {
    const complete = state.answers.length;
    const finished = Boolean(state.result);
    const own = state.pending?.player === room.player;
    if (activeLetter !== state.letter || previousCount !== complete || own) {
      if (field.value) field.value = '';
      field.setCustomValidity('');
    }
    activeLetter = state.letter;
    previousCount = complete;
    text(letterTile, state.letter);
    text(letterTitle, 'Answers start with ' + state.letter);
    text(count, complete + ' of ' + state.prompts.length + ' prompts complete');
    promptCards.forEach(({ card, label, answer }, index) => {
      const active = index === complete && !finished;
      card.dataset.active = active;
      card.dataset.complete = index < complete;
      if (active) card.setAttribute('aria-current', 'step');
      else card.removeAttribute('aria-current');
      text(label, state.prompts[index]);
      text(answer, state.answers[index] ?? (active ? 'In play' : ''));
    });

    form.hidden = finished || Boolean(state.pending);
    review.hidden = finished || !state.pending;
    text(activePrompt, finished ? '' : state.prompts[complete]);
    text(help, 'Start with ' + state.letter + '. The other player will check that it fits.');
    field.maxLength = state.maxLength;
    field.disabled = !canMove;
    propose.disabled = !canMove;
    accept.hidden = own;
    retry.hidden = own;
    withdraw.hidden = !own;
    accept.disabled = !canMove;
    retry.disabled = !canMove;
    withdraw.disabled = !canMove;
    if (state.pending) {
      text(suggestionLabel, state.prompts[complete]);
      text(suggestion, state.pending.text);
      text(instruction, own ? 'Waiting for the other player to check your suggestion.' : 'Does this answer fit the prompt?');
    }

    const latest = state.lastMove;
    if (latest) {
      const prompt = state.prompts[latest.index].toLowerCase();
      if (latest.action === 'propose') return 'Last move: suggested an answer for ' + prompt + '.';
      if (latest.action === 'accept') return 'Last move: accepted an answer for ' + prompt + '.';
      if (latest.action === 'retry') return 'Last move: asked for another suggestion.';
      if (latest.action === 'withdraw') return 'Last move: withdrew a suggestion.';
    }
    return '';
  };
}

export const gameClients = {
  'mystery-guest': {
    title: 'Mystery Guest',
    kind: 'Play together · Follow the clues',
    rules: 'Read the clues together and pick the guest who fits. You have three guesses.',
    controls: 'Discuss the clues, reveal another, or make a guess.',
    glyphs: ['1', '2'],
    freePlay: true,
    cooperative: true,
    success: ['You found the mystery guest!', 'Start a new round for a different case.'],
    failure: ['Case closed', 'The mystery guest is marked below. Try a new case whenever you’re ready.'],
    setup: setupMystery,
  },
  'category-challenge': {
    title: 'Category Challenge',
    kind: 'Play together · Think of answers',
    rules: 'Find one answer for each prompt. Every answer starts with the same letter, and both players agree that it fits.',
    controls: 'Take your time and think of an answer together.',
    glyphs: ['1', '2'],
    freePlay: true,
    cooperative: true,
    success: ['You filled every category!', 'Start a new round for another letter.'],
    setup: setupCategories,
  },
};
