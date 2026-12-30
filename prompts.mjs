const DECKS = {
  'check-in': [
    'If today had a weather forecast, what would it be?',
    'What’s one small thing that went well today?',
    'What would make the next part of your day a little easier?',
    'How much energy do you have right now?',
    'What are you looking forward to this week?',
    'What did you notice about yourself while we were playing?',
  ],
  feelings: [
    'What color would you give your mood right now?',
    'What’s a feeling you can have while waiting for your turn?',
    'How can you tell when you’re beginning to feel frustrated?',
    'What’s something that can make you feel both excited and nervous?',
    'What does feeling proud look like for you?',
    'What’s a kind thing someone could say when you’re disappointed?',
  ],
  'coping-skills': [
    'What helps you take a pause when you need one?',
    'What’s one thing you can do when a plan changes?',
    'If a friend felt stuck, what small next step could you suggest?',
    'Is there a sound or place that helps you feel more settled?',
    'What could you say to yourself after a tricky turn?',
    'When does asking for help make things easier?',
  ],
  'getting-to-know-you': [
    'What could you talk about for a whole afternoon?',
    'What’s a small invention you wish existed?',
    'What would your ideal afternoon look like?',
    'Which animal would make a funny teammate?',
    'What’s a game or activity you’d like to try?',
    'What’s something that usually makes you laugh?',
  ],
};

const FREQUENCIES = ['three-turns', 'turn', 'highlight'];
const MAX_CUSTOM = 12;
const MAX_TEXT = 160;

export function promptView(prompt) {
  return {
    deck: prompt?.deck ?? 'off',
    frequency: prompt?.frequency ?? 'three-turns',
    custom: prompt?.custom ?? [],
    question: prompt?.question ?? null,
  };
}

function draw(prompt) {
  const questions = prompt.deck === 'custom' ? prompt.custom : DECKS[prompt.deck];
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
    if (typeof deck !== 'string' || (!Object.hasOwn(DECKS, deck) && deck !== 'off' && deck !== 'custom')) {
      return 'Choose a prompt deck.';
    }
    if (!FREQUENCIES.includes(frequency)) return 'Choose when prompts should appear.';
    if (!Array.isArray(custom) || custom.length > MAX_CUSTOM || custom.some((question) =>
      typeof question !== 'string' || question.length > MAX_TEXT || /[\r\n\x00-\x1f\x7f]/.test(question))) {
      return 'Enter up to 12 prompts, each 160 characters or fewer.';
    }

    const clean = [...new Set(custom.map((question) => question.trim()).filter(Boolean))];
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
