import { PROMPT_DECKS } from './prompt-decks.js';
import { normalizePromptQuestions } from './prompt-questions.js';

const FREQUENCIES = ['three-turns', 'turn', 'highlight'];

export function promptView(prompt, host) {
  const question = prompt?.question ?? null;
  if (!host) return { question };
  return {
    deck: prompt?.deck ?? 'off',
    frequency: prompt?.frequency ?? 'three-turns',
    question,
  };
}

// Earlier clients submitted the full custom list, even with prompts off.
// Preserve only a currently visible question. Never infer permission to draw
// another one, and remove the old list on the next authenticated read.
export function discardLegacyDeck(room) {
  const prompt = room.prompts;
  if (!prompt || !Object.hasOwn(prompt, 'custom')) return false;
  delete prompt.custom;
  if (prompt.deck === 'custom') {
    room.prompts = prompt.question ? { deck: 'custom', question: prompt.question } : null;
  } else if (prompt.deck === 'off') {
    room.prompts = null;
  }
  return true;
}

function draw(prompt) {
  const questions = PROMPT_DECKS[prompt.deck].questions;
  const avoidPrevious = questions.length > 1 && prompt.lastIndex !== null;
  const choices = questions.length - (avoidPrevious ? 1 : 0);
  let index = Math.floor(Math.random() * choices);
  if (avoidPrevious && index >= prompt.lastIndex) index += 1;

  prompt.lastIndex = index;
  prompt.question = questions[index];
  prompt.turns = 0;
}

export function configurePrompts(room, body) {
  if (body.custom !== undefined && (!Array.isArray(body.custom) || body.custom.length)) {
    return 'Refresh this page to share just one question at a time.';
  }
  if (body.action === 'share') {
    const questions = normalizePromptQuestions([body.question]);
    if (!questions?.length) return 'Choose one question of up to 160 characters.';
    room.prompts = { deck: 'custom', question: questions[0] };
    return null;
  }
  if (body.action === 'save') {
    const { deck, frequency } = body;
    if (typeof deck !== 'string' || (!Object.hasOwn(PROMPT_DECKS, deck) && deck !== 'off')) {
      return 'Choose a prompt deck.';
    }
    if (!FREQUENCIES.includes(frequency)) return 'Choose when prompts should appear.';
    room.prompts = deck === 'off' ? null : { deck, frequency, question: null, lastIndex: null, turns: 0 };
    return null;
  }

  const prompt = room.prompts;
  if (!prompt || prompt.deck === 'off') return 'Choose a prompt deck before showing a question.';
  if (body.action === 'draw' && prompt.deck !== 'custom') {
    draw(prompt);
  } else if (body.action === 'skip' && prompt.question) {
    prompt.question = null;
    if (prompt.deck !== 'custom') prompt.turns = 0;
  } else {
    return 'Choose a prompt action.';
  }
  return null;
}

export function trackPromptTurn(prompt, { turnEnded, highlighted }) {
  if (!prompt || prompt.deck === 'off' || prompt.deck === 'custom' || prompt.question !== null) return;
  if (prompt.frequency === 'highlight') {
    if (highlighted) draw(prompt);
    return;
  }
  if (!turnEnded) return;

  prompt.turns += 1;
  if (prompt.frequency === 'turn' || prompt.turns >= 3) draw(prompt);
}
