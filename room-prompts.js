export function setupPrompts(send) {
  const get = (id) => document.getElementById(id);
  const opener = get('open-prompts');
  const dialog = get('prompt-settings');
  const form = get('prompt-form');
  const deck = get('prompt-deck');
  const frequency = get('prompt-frequency');
  const customField = get('custom-prompt-field');
  const custom = get('custom-prompts');
  const draw = get('prompt-draw');
  const save = get('save-prompts');
  const cancel = get('close-prompts');
  const settingsError = get('prompt-settings-error');
  const cardError = get('prompt-card-error');
  const card = get('prompt-card');
  const question = get('prompt-question');
  const next = get('prompt-next');
  const skip = get('prompt-skip');
  let preferences;
  let usable = false;
  let pending = false;

  function clearError(element) {
    element.textContent = '';
    element.hidden = true;
  }

  function renderSettings() {
    const active = deck.value !== 'off';
    const editable = usable && !pending;
    frequency.disabled = !editable || !active;
    customField.hidden = deck.value !== 'custom';
    custom.disabled = !editable;
    deck.disabled = !editable;
    save.disabled = !editable;
    cancel.disabled = pending;
    draw.hidden = !preferences || preferences.deck === 'off' || deck.value !== preferences.deck;
    draw.disabled = !editable;
  }

  function render(prompt, canUse) {
    preferences = prompt;
    usable = canUse;
    opener.disabled = !usable;
    const active = Boolean(prompt && prompt.deck !== 'off');
    opener.dataset.enabled = String(active);
    opener.setAttribute('aria-label', active ? 'Prompts, on' : 'Prompts, off');
    const text = prompt?.question ?? '';
    if (question.textContent !== text) {
      clearError(cardError);
      question.textContent = text;
    }
    card.hidden = !text;
    next.disabled = !usable;
    skip.disabled = !usable;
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
    if (saved) dialog.close();
  }

  opener.addEventListener('click', () => {
    deck.value = preferences?.deck ?? 'off';
    frequency.value = preferences?.frequency ?? 'three-turns';
    custom.value = preferences?.custom?.join('\n') ?? '';
    clearError(settingsError);
    renderSettings();
    dialog.showModal();
    deck.focus();
  });

  form.addEventListener('change', () => {
    clearError(settingsError);
    renderSettings();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const questions = custom.value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    submitSettings({ action: 'save', deck: deck.value, frequency: frequency.value, custom: questions });
  });

  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => {
    if (pending) event.preventDefault();
  });
  dialog.addEventListener('close', () => opener.focus({ preventScroll: true }));
  draw.addEventListener('click', () => submitSettings({ action: 'draw' }));
  next.addEventListener('click', () => send({ action: 'draw' }));
  skip.addEventListener('click', async () => {
    if (await send({ action: 'skip' })) opener.focus({ preventScroll: true });
  });

  return {
    render,
    close() { dialog.close(); },
    errorTarget() { return dialog.open ? settingsError : cardError; },
  };
}
