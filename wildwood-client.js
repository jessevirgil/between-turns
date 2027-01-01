import { element, button, picture, setText } from './activity-ui.js';

const suits = { sun: 'Yellow sun', leaf: 'Green leaf', wave: 'Blue wave', bloom: 'Red flower' };
const actions = {
  hop: ['Skip', 'Play again'],
  reverse: ['Reverse', 'With two players, you play again'],
  grow: ['+1', 'Your partner draws one'],
  '+2': ['Draw Two', 'Your partner draws two and loses a turn'],
  rainbow: ['Wild', 'Choose a color'],
  '+4': ['Wild Draw Four', 'Choose a color. Your partner draws four and loses a turn'],
};
const rankName = rank => actions[rank]?.[0] ?? String(rank);
const label = card => [suits[card.suit], rankName(card.rank)].filter(Boolean).join(' ');
const count = n => n + (n === 1 ? ' card' : ' cards');

function decorate(node, card) {
  node.dataset.suit = card.suit || 'wild';
  node.dataset.rank = card.rank;
  node.setAttribute('aria-label', label(card));
  node.title = actions[card.rank]?.join(' • ') ?? label(card);
  if (card.suit === null) {
    const name = element('span', 'wood-rainbow', 'Wild');
    if (card.rank === '+4') name.append(element('span', 'wood-plus-four', '+4'));
    node.replaceChildren(picture('rainbow'), name);
  } else {
    const rank = element('span', 'wood-rank', card.rank === '+2' ? '+2' : rankName(card.rank));
    if (card.rank === 'reverse') rank.prepend(picture('turn-back'));
    node.replaceChildren(picture('mark-' + card.suit), rank, picture('mark-' + card.suit));
  }
}

function lastPlay(state, player) {
  const last = state.lastMove;
  if (!last) return '';
  const mine = last.player === player;
  const who = mine ? 'You' : 'Your partner';
  if (last.kind === 'pass') return who + ' passed.';
  if (last.kind === 'draw') return who + ' drew a card.';
  if (state.result) return who + ' played ' + label(state.top) + '.';
  const picked = state.top.suit === null ? who + ' picked ' + suits[state.suit].toLowerCase() + '. ' : '';
  if (last.drawCount) {
    const amount = ['no', 'one', 'two', 'three', 'four'][last.drawCount];
    const drawn = (mine ? 'Your partner' : 'You') + ' drew ' + amount + (last.drawCount === 1 ? ' card' : ' cards');
    if (state.turn !== last.player) return drawn + '.';
    return picked + drawn + (mine ? '. Play again.' : ' and lost a turn.');
  }
  if (picked) return picked.trim();
  if (state.top.rank === 'hop' || state.top.rank === 'reverse') {
    return who + ' played ' + rankName(state.top.rank) + ' and ' + (mine ? 'go' : 'goes') + ' again.';
  }
  return who + ' played ' + label(state.top) + '.';
}

function setup({ board, move }) {
  const table = element('div', 'wood-table');
  const other = element('div', 'wood-opponent');
  const backs = element('span', 'wood-backs');
  backs.setAttribute('aria-hidden', 'true');
  const theirHand = element('span');
  const theirCall = element('strong', 'wood-call', 'Un!');
  other.append(backs, theirHand, theirCall);
  const center = element('div', 'wood-center');
  const draw = button('wood-draw', '', () => move({ action: 'draw' }));
  const stack = element('span', 'wood-card wood-back');
  stack.setAttribute('aria-hidden', 'true');
  stack.append(element('span', '', 'Un'));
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
  const handCount = element('span');
  const myCall = element('strong', 'wood-call', 'Un!');
  const pass = button('action-button quiet-button wood-pass', 'Pass', () => move({ action: 'pass' }));
  handTitle.append(handCount, myCall, pass);
  const hand = element('div', 'wood-hand');
  hand.setAttribute('role', 'group');
  hand.setAttribute('aria-label', 'Your hand');
  const colors = element('div', 'wood-colors');
  colors.setAttribute('role', 'group');
  colors.setAttribute('aria-label', 'Choose the next color');
  colors.hidden = true;
  const choices = element('div', 'wood-color-options');
  const colorTitle = element('h3', '', 'Pick the next color');
  colors.append(colorTitle, choices);
  let pendingWild = null;
  const cards = new Map();
  const choose = suit => {
    if (!pendingWild) return;
    const card = pendingWild.id;
    pendingWild = null;
    showColors(false);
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
    // Leave your remaining colors in view while choosing the next one.
    center.hidden = visible;
    hand.inert = visible;
    effect.hidden = visible || !effect.textContent;
    // The card may have been selected far down a long hand.
    if (visible) choices.firstElementChild.focus();
  }
  function cancel() {
    const origin = cards.get(pendingWild?.id);
    pendingWild = null;
    showColors(false);
    origin?.focus();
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
      if (card.suit === null) {
        pendingWild = card;
        setText(colorTitle, card.rank === '+4' ? 'Wild Draw Four · Pick a color' : 'Pick the next color');
        showColors(true);
      } else move({ action: 'play', card: card.id });
    });
    decorate(control, card);
    return control;
  }

  return (state, canMove, room) => {
    const { top: face, otherCount, suit, playable, canDraw, empty, result } = state;
    if (pendingWild && (!canMove || !playable.includes(pendingWild.id))) {
      pendingWild = null;
      showColors(false);
    }
    const shown = Math.min(otherCount, 10);
    if (backs.childElementCount !== shown) {
      backs.replaceChildren(...Array.from({ length: shown }, () => element('i')));
    }
    setText(theirHand, 'Your partner · ' + count(otherCount));
    theirCall.hidden = otherCount !== 1 || Boolean(result);
    myCall.hidden = state.hand.length !== 1 || Boolean(result);
    pass.hidden = !state.canPass || !canMove;
    if (top.dataset.card !== String(face.id)) {
      decorate(top, face);
      top.dataset.card = face.id;
      top.setAttribute('aria-label', 'Top card, ' + label(face));
    }
    if (match.dataset.suit !== suit) {
      match.dataset.suit = suit;
      match.replaceChildren(picture('mark-' + suit), matchText);
    }
    const alternative = face.suit === null ? '' : ' or ' + rankName(face.rank);
    setText(matchText, result ? 'Round over' : suits[suit] + alternative);
    const message = lastPlay(state, room.player);
    setText(last, message || 'Match this card or play a Wild.');
    setText(drawText, empty ? 'Pass' : 'Draw one');
    draw.disabled = !canMove || !canDraw;
    draw.dataset.latest = state.lastMove?.kind === 'draw';
    top.dataset.latest = state.lastMove?.kind === 'play';
    setText(handCount, 'Your hand · ' + count(state.hand.length));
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
    const ranks = new Set(state.hand.map(card => card.rank));
    const tips = [];
    if (ranks.has('hop') || ranks.has('reverse')) tips.push('Skip and Reverse let you play again.');
    if (ranks.has('grow')) tips.push('+1 gives your partner a card.');
    if (ranks.has('rainbow') || ranks.has('+4')) tips.push('Wild cards let you pick a color.');
    if (ranks.has('+2') || ranks.has('+4')) tips.push('+2 and +4 make your partner draw and miss a turn.');
    effect.hidden = Boolean(result || !tips.length || pendingWild);
    setText(effect, tips.join(' '));
    const mine = state.lastMove?.player === room.player;
    if (state.lastMove?.kind === 'play' && !result && (mine ? state.hand.length : otherCount) === 1) {
      return message + ' Un! ' + (mine ? 'You have' : 'Your partner has') + ' one card left.';
    }
    return message;
  };
}

export const un = {
  title: 'Un',
  keywords: 'uno wildwood cards',
  kind: 'Take turns · Match cards',
  rules: 'Match the color, number or action. Say “Un!” when you have one card left. Play your last card to win.',
  hint(state) {
    if (state.canPass) return 'Your new card fits! Play it now or choose Pass.';
    if (state.canDraw) return state.empty ? 'No cards left to draw. Choose Pass.' : 'No match this time. Draw one card.';
    if (state.hand.some(card => card.suit === null)) return 'Match the top card or play a Wild.';
    return 'Play an outlined card from your hand.';
  },
  setup,
};
