const joinDialog = document.querySelector('#join-dialog');
const joinForm = document.querySelector('#join-form');
const joinInput = document.querySelector('#join-input');
const joinError = document.querySelector('#join-error');
const createButtons = [...document.querySelectorAll('[data-create]')];
const createError = document.querySelector('#landing-error');
const roomPath = /^\/room\/([a-f0-9]{24})\/?$/;

function showMessage(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

document.querySelectorAll('[data-open-join]').forEach((button) => {
  button.addEventListener('click', () => {
    showMessage(joinError, '');
    joinDialog.showModal();
    joinInput.focus();
  });
});
document.querySelectorAll('[data-close-join]').forEach((button) => {
  button.addEventListener('click', () => joinDialog.close());
});

joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    const input = joinInput.value.trim();
    const url = new URL(input, window.location.origin);
    if (url.origin !== window.location.origin || !roomPath.test(url.pathname)) throw new Error();
    window.location.assign(url.pathname);
  } catch {
    showMessage(joinError, 'Paste a room invite link from Side by Side.');
    joinInput.focus();
  }
});

createButtons.forEach((button) => {
  button.addEventListener('click', async () => {
    createError.textContent = '';
    createButtons.forEach((createButton) => { createButton.disabled = true; });
    button.setAttribute('aria-busy', 'true');

    try {
      const response = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(12000),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not create a room.');
      const { id, token } = result;
      sessionStorage.setItem('sbs-room:' + id, token);
      if (button.hasAttribute('data-pick')) sessionStorage.setItem('sbs-pick:' + id, '1');
      window.location.assign('/room/' + id);
    } catch {
      createError.textContent = 'Could not start a room. Please try again.';
      createButtons.forEach((createButton) => { createButton.disabled = false; });
      button.removeAttribute('aria-busy');
      button.focus();
    }
  });
});

window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  createButtons.forEach((button) => {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  });
});
