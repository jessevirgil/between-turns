import { normalizePromptQuestions } from './prompt-questions.js';

export const MAX_DECK_NAME = 64;
export const MAX_DECK_FILE_BYTES = 16 * 1024 * 1024;

const FORMAT = 'between-turns-prompt-decks';
const LEGACY_FORMAT = 'side-by-side-prompt-decks';
const VERSION = 1;
const SUFFIX = / \((?:[2-9]|[1-9]\d+)\)$/u;

function hasFields(value, fields) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field));
}

function portableDeck(deck, position) {
  const name = typeof deck?.name === 'string' ? deck.name.trim() : '';
  if (!name || name.length > MAX_DECK_NAME) {
    throw new Error('Deck ' + position + ' needs a name of 1 to ' + MAX_DECK_NAME + ' characters.');
  }
  const questions = normalizePromptQuestions(deck.questions);
  if (!questions?.length) {
    throw new Error('Deck ' + position + ' needs 1 to 12 valid questions, each up to 160 characters.');
  }
  return { name, questions };
}

function checkSize(text) {
  if (text.length > MAX_DECK_FILE_BYTES || new TextEncoder().encode(text).length > MAX_DECK_FILE_BYTES) {
    throw new Error('Deck files must be 16 MB or smaller.');
  }
}

export function exportPromptDecks(decks) {
  if (!Array.isArray(decks) || !decks.length) throw new Error('There are no saved decks to export.');
  const exported = Array.from(decks, (deck, index) => portableDeck(deck, index + 1));
  const text = JSON.stringify({ format: FORMAT, version: VERSION, decks: exported }, null, 2) + '\n';
  checkSize(text);
  return text;
}

function readFile(text) {
  if (typeof text !== 'string') throw new Error('Choose a saved deck file.');
  checkSize(text);

  let file;
  try {
    file = JSON.parse(text.replace(/^\uFEFF/u, ''));
  } catch {
    throw new Error('This deck file isn’t valid JSON.');
  }

  if (!hasFields(file, ['format', 'version', 'decks']) || file.version !== VERSION
      || (file.format !== FORMAT && file.format !== LEGACY_FORMAT)) {
    throw new Error('This isn’t a supported Between Turns deck file.');
  }
  if (!Array.isArray(file.decks)) throw new Error('This deck file has an invalid deck list.');
  if (!file.decks.length) throw new Error('This file contains no decks.');
  return file.decks.map((deck, index) => {
    if (!hasFields(deck, ['name', 'questions'])) throw new Error('Deck ' + (index + 1) + ' contains invalid fields.');
    return portableDeck(deck, index + 1);
  });
}

function shortenedStem(name, suffixLength) {
  const limit = MAX_DECK_NAME - suffixLength;
  if (name.length <= limit) return name;
  return name.slice(0, limit).replace(/[\uD800-\uDBFF]$/u, '').trimEnd();
}

function suffixKey(stem, length) {
  return JSON.stringify([stem.toLowerCase(), length]);
}

export function importPromptDecks(text, currentDecks, createId) {
  const incoming = readFile(text);
  const requestedNames = new Set(incoming.map(({ name }) => name.toLowerCase()));
  const decks = [...currentDecks];
  const ids = new Set(decks.map(({ id }) => id));
  const knownNames = new Map();
  const knownSuffixes = new Map();
  const suffixLengths = new Set();
  const nextSuffix = new Map();
  let added = 0;
  let renamed = 0;
  let skipped = 0;

  function remember(deck, contents) {
    const name = deck.name.toLowerCase();
    knownNames.set(name, contents);
    const suffix = SUFFIX.exec(deck.name)?.[0];
    if (suffix && !requestedNames.has(name)) {
      const length = suffix.length;
      const key = suffixKey(deck.name.slice(0, -length), length);
      if (!knownSuffixes.has(key)) knownSuffixes.set(key, new Set());
      knownSuffixes.get(key).add(contents);
      suffixLengths.add(length);
    }
  }

  function alreadyImported(name, contents) {
    const existing = knownNames.get(name.toLowerCase());
    if (existing === undefined) return false;
    if (existing === contents) return true;
    // A previous import can still be present after someone deletes an earlier suffix.
    for (const length of suffixLengths) {
      const key = suffixKey(shortenedStem(name, length), length);
      if (knownSuffixes.get(key)?.has(contents)) return true;
    }
    return false;
  }

  function availableName(name) {
    if (!knownNames.has(name.toLowerCase())) return name;

    let number = 2;
    for (;;) {
      const suffix = ' (' + number + ')';
      const stem = shortenedStem(name, suffix.length);
      const key = suffixKey(stem, suffix.length);
      // A group of suffixes with the same width can share its first unchecked number.
      const firstUnchecked = nextSuffix.get(key) ?? number;
      if (firstUnchecked > number) {
        number = firstUnchecked;
        continue;
      }
      const candidate = stem + suffix;
      number += 1;
      nextSuffix.set(key, number);
      const keyName = candidate.toLowerCase();
      if (!knownNames.has(keyName) && !requestedNames.has(keyName)) return candidate;
    }
  }

  for (const deck of decks) remember(deck, JSON.stringify(deck.questions));
  for (const deck of incoming) {
    const contents = JSON.stringify(deck.questions);
    if (alreadyImported(deck.name, contents)) {
      skipped += 1;
      continue;
    }

    const name = availableName(deck.name);
    const id = createId();
    if (typeof id !== 'string' || !id || ids.has(id)) throw new Error('Could not give the imported deck a new ID. Try importing again.');
    const imported = { id, name, questions: deck.questions };
    ids.add(id);
    remember(imported, contents);
    decks.push(imported);
    added += 1;
    if (name !== deck.name) renamed += 1;
  }
  return { decks, added, renamed, skipped };
}
