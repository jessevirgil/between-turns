const MAX_QUESTIONS = 12;
const MAX_QUESTION_LENGTH = 160;

export const PROMPT_QUESTION_ERROR = 'Enter up to 12 prompts, each 160 characters or fewer.';

export function normalizePromptQuestions(questions) {
  if (!Array.isArray(questions) || questions.length > MAX_QUESTIONS || questions.some((question) =>
    typeof question !== 'string' || question.length > MAX_QUESTION_LENGTH || /[\x00-\x1f\x7f]/.test(question))) {
    return null;
  }
  return [...new Set(questions.map((question) => question.trim()).filter(Boolean))];
}

export function parsePromptQuestions(text) {
  return normalizePromptQuestions(text.split(/\r?\n/).map((question) => question.trim()).filter(Boolean));
}
