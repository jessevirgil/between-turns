import { normalizePromptQuestions, parsePromptQuestions, PROMPT_QUESTION_ERROR } from './prompt-questions.js';
import { MAX_DECK_FILE_BYTES, MAX_DECK_NAME, exportPromptDecks, importPromptDecks } from './prompt-deck-transfer.js';
import { PROMPT_DECKS } from './prompt-decks.js';
import { promptTiming } from './room-guidance.js';

const get = (id) => document.getElementById(id);
const DECKS_STORAGE_KEY = 'sbs-custom-prompt-decks:v1';
const PROMPT_TIMING = {
  'three-turns': 'A question appears every three turns.',
  turn: 'A question appears after every turn.',
  highlight: 'A question appears after a capture or match in games that have them.',
};
const DECK_EXPORT_FILENAME = 'between-turns-prompt-decks.json';

function createDeckId() {
  return globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function deckCount(count) {
  return count + (count === 1 ? ' deck' : ' decks');
}

function setupDeckLibrary(custom) {
  const picker = get('saved-prompt-deck');
  const pickerField = get('saved-prompt-deck-picker');
  const title = get('prompt-deck-name');
  const load = get('load-prompt-deck');
  const save = get('save-prompt-deck');
  const remove = get('delete-prompt-deck');
  const saveAsNew = get('new-prompt-deck');
  const confirmation = get('confirm-prompt-deck-delete');
  const confirmQuestion = get('confirm-prompt-deck-question');
  const keep = get('keep-prompt-deck');
  const confirmDelete = get('confirm-delete-prompt-deck');
  const storageNote = get('prompt-decks-storage');
  const status = get('prompt-decks-status');
  const exportButton = get('export-prompt-decks');
  const importButton = get('import-prompt-decks');
  const importFile = get('prompt-deck-import-file');
  let decks = [];
  let editingId = '';
  let deletingId = '';
  let durable = true;
  let pending = false;
  let importing = false;

  function report(message = '', error = false) {
    status.dataset.error = String(error);
    status.textContent = message;
  }

  function readDecks() {
    if (!durable) return;
    try {
      const raw = localStorage.getItem(DECKS_STORAGE_KEY);
      const stored = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(stored)) throw new Error('Invalid saved deck library');
      const ids = new Set();
      const names = new Set();
      const validated = stored.map((deck) => {
        const id = typeof deck?.id === 'string' ? deck.id : '';
        const name = typeof deck?.name === 'string' ? deck.name.trim() : '';
        const questions = normalizePromptQuestions(deck?.questions);
        const key = name.toLowerCase();
        if (!id || ids.has(id) || !name || name.length > MAX_DECK_NAME || names.has(key) || !questions?.length) {
          throw new Error('Invalid saved deck');
        }
        ids.add(id);
        names.add(key);
        return { id, name, questions };
      });
      decks = validated;
    } catch {
      durable = false;
    }
  }

  function writeDecks(next) {
    if (durable) {
      try {
        localStorage.setItem(DECKS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        durable = false;
      }
    }
    decks = next;
  }

  function render(isPending = pending) {
    pending = isPending;
    const busy = pending || importing;
    const available = Boolean(picker.value);
    pickerField.hidden = !decks.length;
    picker.disabled = busy;
    title.disabled = busy;
    load.disabled = busy || !available;
    remove.disabled = busy || !available || Boolean(deletingId);
    save.disabled = busy;
    saveAsNew.disabled = busy;
    saveAsNew.hidden = !editingId;
    const label = editingId ? 'Update deck' : 'Save deck';
    if (save.textContent !== label) save.textContent = label;
    confirmation.hidden = !deletingId;
    keep.disabled = busy;
    confirmDelete.disabled = busy;
    exportButton.disabled = busy || !decks.length;
    importButton.disabled = busy;
    const importLabel = importing ? 'Reading file…' : 'Import decks';
    if (importButton.textContent !== importLabel) importButton.textContent = importLabel;
    const deleteLabel = durable ? 'Delete from this browser' : 'Remove from this page';
    if (confirmDelete.textContent !== deleteLabel) confirmDelete.textContent = deleteLabel;
    const note = durable ? 'Save a copy in this browser to use again.' : 'Browser storage is unavailable. Decks saved here are temporary for this page.';
    if (storageNote.textContent !== note) storageNote.textContent = note;
  }

  function refreshPicker(selected = picker.value) {
    const placeholder = new Option('Choose a saved deck', '');
    const options = [...decks].sort((left, right) => left.name.localeCompare(right.name));
    picker.replaceChildren(placeholder, ...options.map(({ name, id }) => new Option(name, id)));
    picker.value = decks.some(({ id }) => id === selected) ? selected : '';
    if (!decks.some(({ id }) => id === editingId)) editingId = '';
    if (!decks.some(({ id }) => id === deletingId)) deletingId = '';
    render();
  }

  function open() {
    title.value = '';
    editingId = '';
    deletingId = '';
    readDecks();
    refreshPicker('');
    report();
  }

  function saveDeck() {
    if (pending || importing) return;
    const name = title.value.trim();
    if (!name || name.length > MAX_DECK_NAME) {
      report('Enter a deck name of up to 64 characters.', true);
      title.focus();
      return;
    }
    const questions = parsePromptQuestions(custom.value);
    if (!questions?.length) {
      report(questions ? 'Enter at least one custom prompt.' : PROMPT_QUESTION_ERROR, true);
      custom.focus();
      return;
    }

    readDecks();
    if (editingId && !decks.some(({ id }) => id === editingId)) {
      refreshPicker();
      report('This deck was removed in another tab. Save a new deck to keep these questions.', true);
      return;
    }
    const duplicate = decks.some((deck) => deck.id !== editingId && deck.name.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      refreshPicker();
      report('That name is already saved. Choose a different name or load the existing deck to update it.', true);
      title.focus();
      return;
    }

    const updating = Boolean(editingId);
    const id = editingId || createDeckId();
    const saved = { id, name, questions };
    writeDecks(updating ? decks.map((deck) => deck.id === id ? saved : deck) : [...decks, saved]);
    editingId = id;
    title.value = name;
    deletingId = '';
    refreshPicker(id);
    report('“' + name + '” ' + (updating ? 'updated' : 'saved') + (durable ? ' in this browser.' : ' for this page only.'));
  }

  exportButton.addEventListener('click', () => {
    if (pending || importing) return;
    readDecks();
    refreshPicker();
    if (!decks.length) {
      report('Save or import at least one deck to export.', true);
      return;
    }

    let url;
    let link;
    try {
      const content = exportPromptDecks(decks);
      url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
      link = document.createElement('a');
      link.href = url;
      link.download = DECK_EXPORT_FILENAME;
      link.hidden = true;
      exportButton.after(link);
      link.click();
      report('Exported ' + deckCount(decks.length) + '.');
    } catch {
      report('Could not download the saved decks. Try exporting again.', true);
    } finally {
      link?.remove();
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });

  importButton.addEventListener('click', () => importFile.click());
  importFile.addEventListener('change', async () => {
    const file = importFile.files[0];
    importFile.value = '';
    if (!file || pending || importing) return;
    if (file.size > MAX_DECK_FILE_BYTES) {
      const maxMegabytes = MAX_DECK_FILE_BYTES / (1024 * 1024);
      report('Choose a JSON file up to ' + maxMegabytes + ' MB.', true);
      return;
    }

    const restoreFocus = document.activeElement === importButton;
    importing = true;
    report('Reading deck file…');
    render();
    try {
      let text;
      try {
        text = await file.text();
      } catch {
        report('Could not read the deck file. Try choosing it again.', true);
        return;
      }

      readDecks();
      const result = importPromptDecks(text, decks, createDeckId);
      if (result.added) writeDecks(result.decks);
      const message = [result.added
        ? 'Imported ' + deckCount(result.added) + (durable ? '.' : ' for this page only.')
        : 'No new decks imported.'];
      if (result.renamed) message.push('Renamed ' + deckCount(result.renamed) + ' to keep decks with the same name.');
      if (result.skipped) message.push('Skipped ' + result.skipped + (result.skipped === 1 ? ' duplicate.' : ' duplicates.'));
      report(message.join(' '));
    } catch (error) {
      report(error instanceof Error ? error.message : 'Could not import the saved decks.', true);
    } finally {
      importing = false;
      refreshPicker();
      if (restoreFocus && document.activeElement === document.body && importButton.closest('dialog')?.open && !importButton.disabled) {
        importButton.focus({ preventScroll: true });
      }
    }
  });

  picker.addEventListener('change', () => {
    deletingId = '';
    report();
    render();
  });
  save.addEventListener('click', saveDeck);
  title.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    saveDeck();
  });
  load.addEventListener('click', () => {
    const id = picker.value;
    readDecks();
    const selected = decks.find((deck) => deck.id === id);
    if (!selected) {
      refreshPicker();
      report('That deck is no longer available. Your questions are still in the editor.', true);
      return;
    }
    custom.value = selected.questions.join('\n');
    custom.dispatchEvent(new Event('input'));
    editingId = selected.id;
    title.value = selected.name;
    deletingId = '';
    refreshPicker(id);
    report('“' + selected.name + '” loaded into the editor.');
  });
  saveAsNew.addEventListener('click', () => {
    editingId = '';
    deletingId = '';
    title.value = '';
    refreshPicker('');
    report('Enter a new name to save these questions as another deck.');
    title.focus();
  });

  remove.addEventListener('click', () => {
    const selected = decks.find(({ id }) => id === picker.value);
    if (!selected) return;
    deletingId = selected.id;
    confirmQuestion.textContent = 'Delete “' + selected.name + '” from ' + (durable ? 'this browser?' : 'this page?');
    report();
    render();
    keep.focus();
  });
  keep.addEventListener('click', () => {
    deletingId = '';
    render();
    remove.focus();
  });
  confirmDelete.addEventListener('click', () => {
    readDecks();
    const selected = decks.find(({ id }) => id === deletingId);
    if (selected) writeDecks(decks.filter(({ id }) => id !== deletingId));
    deletingId = '';
    refreshPicker('');
    report(selected ? '“' + selected.name + '” ' + (durable ? 'deleted.' : 'removed from this page only.') : 'That deck is no longer available.');
    (decks.length ? picker : title).focus();
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== DECKS_STORAGE_KEY && event.key !== null) return;
    if (!durable) return;
    readDecks();
    refreshPicker();
  });

  return { open, render };
}

export function setupPrompts(send) {
  const opener = get('open-prompts');
  const lobbyPanel = get('lobby-prompt-panel');
  const lobbyOpener = get('open-lobby-prompts');
  const lobbyDraw = get('show-lobby-prompt');
  const lobbyHelp = get('lobby-prompt-help');
  const lobbyError = get('lobby-prompt-error');
  const lobbyIntro = lobbyHelp.textContent;
  const dialog = get('prompt-settings');
  const form = get('prompt-form');
  const deck = get('prompt-deck');
  const frequency = get('prompt-frequency');
  const frequencyHelp = get('prompt-frequency-help');
  const timingNotice = get('timing-notice');
  const changeTiming = get('change-timing');
  const shareNote = get('prompt-share-note');
  const customField = get('custom-prompt-field');
  const custom = get('custom-prompts');
  const shared = get('shared-prompts');
  const sharedList = get('shared-questions');
  const example = get('prompt-example');
  const exampleText = get('prompt-example-text');
  const draw = get('prompt-draw');
  const save = get('save-prompts');
  const cancel = get('close-prompts');
  const settingsError = get('prompt-settings-error');
  const cardError = get('prompt-card-error');
  const card = get('prompt-card');
  const question = get('prompt-question');
  const next = get('prompt-next');
  const skip = get('prompt-skip');
  const library = setupDeckLibrary(custom);
  let preferences;
  let usable = false;
  let pending = false;
  let inLobby = false;
  let currentGame;
  let version;
  let openedAt;
  let launchControl;
  let focusQuestionOnClose = false;

  function clearError(element) {
    element.textContent = '';
    element.hidden = true;
  }

  function renderSettings() {
    const active = deck.value !== 'off';
    const editable = !pending;
    const customDraft = deck.value === 'custom' ? parsePromptQuestions(custom.value) : null;
    const sample = customDraft?.[0] ?? PROMPT_DECKS[deck.value]?.questions?.[0] ?? '';
    example.hidden = !sample;
    setText(exampleText, sample);

    const timing = promptTiming(currentGame, frequency.value);
    setText(frequency.querySelector('[value="three-turns"]'), timing.three);
    setText(frequency.querySelector('[value="turn"]'), timing.each);
    setText(frequencyHelp, timing.warning || timing.help);
    frequencyHelp.hidden = !active || !frequencyHelp.textContent;
    if (!frequencyHelp.hidden) frequency.setAttribute('aria-describedby', frequencyHelp.id);
    else frequency.removeAttribute('aria-describedby');
    frequency.disabled = !editable || !active;
    customField.hidden = deck.value !== 'custom';
    shared.hidden = !customField.hidden || !preferences?.custom.length;
    let sharing = 'Both players will see each question when it appears.';
    if (deck.value === 'custom') {
      sharing = 'Applying this deck lets both players read every question in settings.';
    } else if (!active) {
      sharing = preferences?.deck === 'off' ? 'Prompts are off.' : 'New prompts will stop for both players.';
      if (preferences?.custom.length) sharing += ' Both players can still read the shared list.';
    } else if (preferences?.custom.length) {
      sharing = 'Both players can still read the custom questions shared in this room.';
    }
    shareNote.dataset.shared = String(deck.value === 'custom' || Boolean(preferences?.custom.length));
    setText(shareNote, sharing);
    custom.disabled = !editable;
    deck.disabled = !editable;
    save.disabled = !usable || !editable;
    cancel.disabled = pending;
    const roomHasDraft = preferences?.deck === deck.value && preferences.frequency === frequency.value
      && (deck.value !== 'custom' || JSON.stringify(preferences.custom) === JSON.stringify(customDraft));
    draw.hidden = !active || !roomHasDraft;
    draw.disabled = !usable || !editable;
    library.render(pending);
  }

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function focusSettingsControl() {
    const preferred = inLobby ? lobbyOpener : opener;
    const target = launchControl && !launchControl.closest('[hidden]') && !launchControl.disabled
      ? launchControl : preferred;
    if (!target.closest('[hidden]')) target.focus({ preventScroll: true });
  }

  function render(prompt, canUse, game, roomVersion) {
    version = roomVersion;
    if (JSON.stringify(preferences?.custom) !== JSON.stringify(prompt?.custom)) {
      sharedList.replaceChildren(...(prompt?.custom ?? []).map(text => {
        const item = document.createElement('li');
        item.textContent = text;
        return item;
      }));
    }
    preferences = prompt;
    usable = canUse;
    currentGame = game;
    inLobby = game === null;
    opener.hidden = inLobby;
    lobbyPanel.hidden = !inLobby;
    opener.disabled = !usable;
    lobbyOpener.disabled = !usable;
    const active = Boolean(prompt && prompt.deck !== 'off');
    opener.dataset.enabled = String(active);
    setText(opener, active ? 'Conversation prompts · On' : 'Conversation prompts · Off');
    const warning = active ? promptTiming(game, prompt.frequency).warning : '';
    timingNotice.hidden = !warning;
    setText(get('timing-notice-text'), warning);
    changeTiming.disabled = !usable;
    setText(changeTiming, game === 'prompt-wheel' ? 'Prompt settings' : 'Change timing');
    const text = prompt?.question ?? '';
    if (question.textContent !== text) {
      clearError(cardError);
      clearError(lobbyError);
      question.textContent = text;
    }
    card.hidden = !text;
    next.disabled = !usable;
    skip.disabled = !usable;
    lobbyDraw.hidden = !active || Boolean(text);
    lobbyDraw.disabled = !usable;
    setText(lobbyOpener, active ? 'Change prompt settings' : 'Set up prompts');
    const deckTitle = PROMPT_DECKS[prompt?.deck]?.title ?? 'Custom prompts';
    setText(lobbyHelp, active ? deckTitle + ' is on. ' + (PROMPT_TIMING[prompt.frequency] ?? '') : lobbyIntro);
    if (dialog.open) renderSettings();
  }

  async function submitSettings(data) {
    if (!usable || pending) return;
    pending = true;
    clearError(settingsError);
    renderSettings();
    const saved = await send(data);
    pending = false;
    renderSettings();
    if (saved) {
      focusQuestionOnClose = data.action === 'draw';
      dialog.close();
    }
  }

  function openSettings(event) {
    launchControl = event.currentTarget;
    focusQuestionOnClose = false;
    openedAt = version;
    deck.value = preferences?.deck ?? 'off';
    frequency.value = preferences?.frequency ?? 'three-turns';
    custom.value = preferences?.custom?.join('\n') ?? '';
    library.open();
    clearError(settingsError);
    clearError(lobbyError);
    renderSettings();
    dialog.showModal();
    if (launchControl === changeTiming && !frequency.disabled) frequency.focus();
    else deck.focus();
  }

  opener.addEventListener('click', openSettings);
  lobbyOpener.addEventListener('click', openSettings);
  changeTiming.addEventListener('click', openSettings);
  lobbyDraw.addEventListener('click', async () => {
    clearError(lobbyError);
    if (await send({ action: 'draw' })) question.focus();
  });

  form.addEventListener('change', () => {
    clearError(settingsError);
    renderSettings();
  });
  custom.addEventListener('input', renderSettings);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const questions = deck.value === 'custom' ? parsePromptQuestions(custom.value) : preferences?.custom ?? [];
    if (!questions || (deck.value === 'custom' && !questions.length)) {
      settingsError.textContent = questions ? 'Enter at least one custom prompt.' : PROMPT_QUESTION_ERROR;
      settingsError.hidden = false;
      custom.focus();
      return;
    }
    submitSettings({ action: 'save', deck: deck.value, frequency: frequency.value, custom: questions, version: openedAt });
  });

  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => {
    if (pending) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    if (focusQuestionOnClose && !card.hidden) question.focus();
    else focusSettingsControl();
    launchControl = undefined;
    focusQuestionOnClose = false;
  });
  draw.addEventListener('click', () => submitSettings({ action: 'draw' }));
  next.addEventListener('click', () => send({ action: 'draw' }));
  skip.addEventListener('click', async () => {
    if (await send({ action: 'skip' })) focusSettingsControl();
  });

  return {
    render,
    close() { dialog.close(); },
    errorTarget() {
      if (dialog.open) return settingsError;
      return inLobby && card.hidden ? lobbyError : cardError;
    },
  };
}
