const joinDialog = document.querySelector('#join-dialog');
const joinForm = document.querySelector('#join-form');
const joinInput = document.querySelector('#join-input');
const joinError = document.querySelector('#join-error');
const landingError = document.querySelector('#landing-error');
const gameButtons = [...document.querySelectorAll('[data-create]')];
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
    showMessage(joinError, 'Paste a game invite link from Side by Side.');
    joinInput.focus();
  }
});

gameButtons.forEach((button) => {
  button.addEventListener('click', async () => {
    showMessage(landingError, '');
    gameButtons.forEach((gameButton) => { gameButton.disabled = true; });
    button.setAttribute('aria-busy', 'true');

    try {
      const response = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game: button.dataset.create }),
        signal: AbortSignal.timeout(12000),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not create a room.');
      const { id, token } = result;
      sessionStorage.setItem('sbs-room:' + id, token);
      window.location.assign('/room/' + id);
    } catch {
      showMessage(landingError, 'Could not start a room. Please try again.');
      landingError.scrollIntoView({ block: 'nearest' });
      gameButtons.forEach((gameButton) => { gameButton.disabled = false; });
      button.removeAttribute('aria-busy');
      button.focus();
    }
  });
});

window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  gameButtons.forEach((button) => {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  });
});
