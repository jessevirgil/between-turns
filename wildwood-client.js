import { element, button, picture, setText } from './activity-ui.js';

const suits = { sun: 'Yellow sun', leaf: 'Green leaf', wave: 'Blue wave', bloom: 'Pink flower' };
const ranks = { hop: 'Hop', grow: '+1', rainbow: 'Rainbow' };
const label = card => [suits[card.suit], ranks[card.rank] ?? card.rank].filter(Boolean).join(' ');
const count = n => n + (n === 1 ? ' card' : ' cards');

function decorate(node, card) {
  node.dataset.suit = card.suit || 'wild';
  node.dataset.rank = card.rank;
  node.setAttribute('aria-label', label(card));
  if (card.rank === 'rainbow') {
    node.replaceChildren(picture('rainbow'), element('span', 'wood-rainbow', 'Rainbow'));
  } else {
    node.replaceChildren(picture('mark-' + card.suit),
      element('span', 'wood-rank', ranks[card.rank] ?? String(card.rank)), picture('mark-' + card.suit));
  }
  node.title = card.rank === 'hop' ? 'Hop • Play again' : card.rank === 'grow' ? '+1 • Your partner draws one'
    : card.rank === 'rainbow' ? 'Rainbow • Choose a color' : label(card);
}

function lastPlay(state, player) {
  const last = state.lastMove;
  if (!last) return '';
  const mine = last.player === player;
  const who = mine ? 'You' : 'Your partner';
  if (last.kind === 'pass') return who + ' passed.';
  if (last.kind === 'draw') return who + ' drew a card.';
  if (!state.result) {
    if (state.top.rank === 'rainbow') return who + ' picked ' + suits[state.suit].toLowerCase() + '.';
    if (state.top.rank === 'grow') return (mine ? 'Your partner' : 'You') + ' drew an extra card.';
    if (state.top.rank === 'hop') return who + ' played Hop and ' + (mine ? 'go' : 'goes') + ' again.';
  }
  return who + ' played ' + label(state.top) + '.';
}

function setup({ board, move }) {
  const table = element('div', 'wood-table');
  const other = element('div', 'wood-opponent');
  const backs = element('span', 'wood-backs');
  backs.setAttribute('aria-hidden', 'true');
  const theirHand = element('span');
  other.append(backs, theirHand);
  const center = element('div', 'wood-center');
  const draw = button('wood-draw', '', () => move({ action: 'draw' }));
  const stack = element('span', 'wood-card wood-back');
  stack.append(picture('tree'));
  const drawText = element('span', 'wood-draw-label');
  draw.append(stack, drawText);
  const top = element('div', 'wood-card wood-top');
  top.setAttribute('role', 'img');
  const guide = element('div', 'wood-guide');
  const match = element('strong', 'wood-match');
  const matchText = element('span');
  const last = element('p', 'wood-last');
  const effect = element('p', 'wood-effect');
  guide.append(match, last);
  center.append(draw, top, guide);
  const handTitle = element('h3', 'wood-hand-title');
  const hand = element('div', 'wood-hand');
  hand.setAttribute('role', 'group');
  hand.setAttribute('aria-label', 'Your hand');
  const colors = element('div', 'wood-colors');
  colors.setAttribute('role', 'group');
  colors.setAttribute('aria-label', 'Choose the next color');
  colors.hidden = true;
  const choices = element('div', 'wood-color-options');
  colors.append(element('h3', '', 'Pick the next color'), choices);
  let rainbow = null;
  const cards = new Map();
  const choose = suit => {
    if (rainbow === null) return;
    const card = rainbow;
    rainbow = null;
    move({ action: 'play', card, suit });
  };
  for (const [suit, name] of Object.entries(suits)) {
    const control = button('wood-color', name, () => choose(suit));
    control.dataset.suit = suit;
    control.prepend(picture('mark-' + suit));
    choices.append(control);
  }
  function showColors(visible) {
    colors.hidden = !visible;
    hand.hidden = handTitle.hidden = visible;
    if (visible) choices.firstElementChild.focus({ preventScroll: true });
  }
  function cancel() {
    const origin = cards.get(rainbow);
    rainbow = null;
    showColors(false);
    origin?.focus({ preventScroll: true });
  }
  colors.append(button('action-button quiet-button', 'Cancel', cancel));
  colors.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
    }
  });
  table.append(other, center, colors, handTitle, hand, effect);
  board.append(table);

  function makeCard(card) {
    const control = button('wood-card', '', () => {
      if (card.rank === 'rainbow') {
        rainbow = card.id;
        showColors(true);
      } else move({ action: 'play', card: card.id });
    });
    decorate(control, card);
    return control;
  }

  return (state, canMove, room) => {
    const { top: face, otherCount, suit, playable, canDraw, empty, result } = state;
    if (rainbow !== null && (!canMove || !playable.includes(rainbow))) {
      rainbow = null;
      showColors(false);
    }
    if (backs.childElementCount !== Math.min(otherCount, 6)) {
      backs.replaceChildren(...Array.from({ length: Math.min(otherCount, 6) }, () => element('i')));
    }
    setText(theirHand, 'Your partner · ' + count(otherCount));
    if (top.dataset.card !== String(face.id)) {
      decorate(top, face);
      top.dataset.card = face.id;
      top.setAttribute('aria-label', 'Top card, ' + label(face));
    }
    if (match.dataset.suit !== suit) {
      match.dataset.suit = suit;
      match.replaceChildren(picture('mark-' + suit), matchText);
    }
    const alternative = face.rank === 'rainbow' ? '' : ' or ' + (ranks[face.rank] ?? face.rank);
    setText(matchText, result ? 'Round over' : suits[suit] + alternative);
    const message = lastPlay(state, room.player);
    setText(last, message || 'Play a match or a Rainbow.');
    setText(drawText, empty ? 'Pass' : 'Draw one');
    draw.disabled = !canMove || !canDraw;
    draw.dataset.latest = state.lastMove?.kind === 'draw';
    top.dataset.latest = state.lastMove?.kind === 'play';
    setText(handTitle, 'Your hand · ' + count(state.hand.length));
    for (const [id, node] of cards) {
      if (!state.hand.some(c => c.id === id)) {
        node.remove();
        cards.delete(id);
      }
    }
    for (const card of state.hand) {
      if (!cards.has(card.id)) {
        const node = makeCard(card);
        cards.set(card.id, node);
        hand.append(node);
      }
      cards.get(card.id).disabled = !canMove || !playable.includes(card.id);
    }
    hand.dataset.turn = canMove && !canDraw;
    const tips = [];
    if (!result && state.hand.some(c => c.rank === 'hop')) tips.push('Hop lets you play again.');
    if (!result && state.hand.some(c => c.rank === 'grow')) tips.push('+1 gives your partner a card.');
    if (!result && state.hand.some(c => c.rank === 'rainbow')) tips.push('Rainbow lets you pick a color.');
    effect.hidden = !tips.length || rainbow !== null;
    setText(effect, tips.join(' '));
    return message;
  };
}

export const wildwood = {
  title: 'Wildwood Cards',
  kind: 'Take turns · Match cards',
  rules: 'Match a color, number or action. Play all your cards to win.',
  hint(state) {
    if (state.canDraw) return state.empty ? 'No cards left to draw. Choose Pass.' : 'No match this time. Draw one card to end your turn.';
    return 'Play an outlined card from your hand.';
  },
  setup,
};
