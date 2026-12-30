import { PROMPT_DECKS } from './prompt-decks.js';
import { normalizePromptQuestions, PROMPT_QUESTION_ERROR } from './prompt-questions.js';

const FREQUENCIES = ['three-turns', 'turn', 'highlight'];
export function promptView(prompt) {
  return {
    deck: prompt?.deck ?? 'off',
    frequency: prompt?.frequency ?? 'three-turns',
    custom: prompt?.custom ?? [],
    question: prompt?.question ?? null,
  };
}

function draw(prompt) {
  const questions = prompt.deck === 'custom' ? prompt.custom : PROMPT_DECKS[prompt.deck].questions;
  const avoidPrevious = questions.length > 1 && prompt.lastIndex !== null;
  const choices = questions.length - (avoidPrevious ? 1 : 0);
  let index = Math.floor(Math.random() * choices);
  if (avoidPrevious && index >= prompt.lastIndex) index += 1;

  prompt.lastIndex = index;
  prompt.question = questions[index];
  prompt.turns = 0;
}

export function configurePrompts(room, body) {
  if (body.action === 'save') {
    const { deck, frequency, custom } = body;
    if (typeof deck !== 'string' || (!Object.hasOwn(PROMPT_DECKS, deck) && deck !== 'off' && deck !== 'custom')) {
      return 'Choose a prompt deck.';
    }
    if (!FREQUENCIES.includes(frequency)) return 'Choose when prompts should appear.';
    const clean = normalizePromptQuestions(custom);
    if (!clean) return PROMPT_QUESTION_ERROR;
    if (deck === 'custom' && !clean.length) return 'Enter at least one custom prompt.';
    room.prompts = { deck, frequency, custom: clean, question: null, lastIndex: null, turns: 0 };
    return null;
  }

  const prompt = room.prompts;
  if (!prompt || prompt.deck === 'off') return 'Choose a prompt deck before showing a question.';

  if (body.action === 'draw') {
    draw(prompt);
  } else if (body.action === 'skip') {
    prompt.question = null;
    prompt.turns = 0;
  } else {
    return 'Choose a prompt action.';
  }
  return null;
}

export function trackPromptTurn(prompt, { turnEnded, highlighted }) {
  if (!prompt || prompt.deck === 'off' || prompt.question !== null) return;
  if (prompt.frequency === 'highlight') {
    if (highlighted) draw(prompt);
    return;
  }
  if (!turnEnded) return;

  prompt.turns += 1;
  if (prompt.frequency === 'turn' || prompt.turns >= 3) draw(prompt);
}
