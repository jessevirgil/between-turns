const joinDialog = document.querySelector('#join-dialog');
const joinForm = document.querySelector('#join-form');
const joinInput = document.querySelector('#join-input');
const joinError = document.querySelector('#join-error');
const createButtons = [...document.querySelectorAll('[data-create]')];
const createError = document.querySelector('#landing-error');
const legacyPath = /^\/room\/([a-f0-9]{24})\/?$/;
const isTestSite = document.documentElement.hasAttribute('data-test-site');
const catalogTools = document.querySelector('#catalog-tools');
const catalogSearch = document.querySelector('#catalog-search');
const catalogStyle = catalogTools.elements.namedItem('play-style');
const catalogSummary = document.querySelector('#catalog-summary');
const catalogReset = document.querySelector('#catalog-reset');
const gameGrid = document.querySelector('#game-grid');

function searchText(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const catalog = Array.from(gameGrid.querySelectorAll('.game-card'), (card) => {
  const title = card.querySelector('h3').textContent;
  const description = card.querySelector('.card-content p').textContent;
  const style = card.querySelector('.game-mode').classList.contains('coop') ? 'cooperative' : 'competitive';
  return { card, style, title: searchText(title), query: searchText([title, description, card.dataset.keywords].join(' ')) };
});

function updateCatalog() {
  const query = searchText(catalogSearch.value);
  const terms = query ? query.split(' ') : [];
  const exact = catalog.find(game => game.title === query);
  const style = catalogStyle.value;

  let count = 0;
  for (const game of catalog) {
    const matches = (style === 'all' || style === game.style) &&
      (exact ? game === exact : terms.every(term => game.query.includes(term)));
    game.card.hidden = !matches;
    if (matches) count += 1;
  }

  const summary = count === 0 ? 'No matching games.' : count + (count === 1 ? ' game' : ' games');
  if (catalogSummary.textContent !== summary) catalogSummary.textContent = summary;
  catalogReset.hidden = !catalogSearch.value && style === 'all';
}

catalogTools.addEventListener('submit', (event) => event.preventDefault());
catalogTools.addEventListener('input', updateCatalog);
catalogReset.addEventListener('click', () => {
  catalogTools.reset();
  updateCatalog();
  catalogSearch.focus({ preventScroll: true });
});
updateCatalog();
catalogTools.hidden = false;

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

function invitePath(value) {
  const origins = [new URL(window.location.origin)];
  const input = value.trim();
  const paths = new Set();
  // Single-line fields strip line breaks, so a pasted "Join:\nhttps://…" may
  // arrive without any space between the label and the link.
  for (const part of input.split(/\s+|:(?=https?:\/\/)/i)) {
    const text = part.replace(/^[<("'“‘\[]+|[>)"'”’\].,;!]+$/g, '');
    let url;
    try {
      if (part === input && /^\/?room[\/#]/.test(text)) {
        url = new URL(text, window.location.origin);
      } else if (/^(?:https?:)?\/\//i.test(text)) {
        url = new URL(text, window.location.origin);
      } else {
        const host = text.split('/')[0].toLowerCase();
        const origin = origins.find(site => site.host === host);
        if (!origin) continue;
        url = new URL(origin.protocol + '//' + text);
      }
    } catch { continue; }
    if (!url.username && !url.password && origins.some(site => site.origin === url.origin)) {
      const id = /^\/room\/?$/.test(url.pathname) ? /^#([a-f0-9]{24})$/.exec(url.hash)?.[1]
        : legacyPath.exec(url.pathname)?.[1];
      if (id) paths.add('/room#' + id);
    }
  }
  return paths.size === 1 ? paths.values().next().value : null;
}

joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const path = invitePath(joinInput.value);
  if (path) {
    joinInput.value = '';
    window.location.assign(path);
  }
  else {
    showMessage(joinError, isTestSite
      ? 'Paste an invite from this test site. Open live invites directly.'
      : 'Paste a link from this site. If it’s an old invite, ask the host for a new link.');
    joinInput.focus();
  }
});

function canKeepSeat() {
  try {
    sessionStorage.setItem('sbs-test', '1');
    sessionStorage.removeItem('sbs-test');
    return true;
  } catch {
    try {
      history.replaceState(history.state, '');
      return true;
    } catch { return false; }
  }
}

function enterRoom(id, token, pick) {
  const path = '/room#' + id;
  try {
    sessionStorage.setItem('sbs-room:' + id, token);
    if (pick) sessionStorage.setItem('sbs-pick:' + id, '1');
  } catch {
    // If storage is blocked, carry the seat on this tab's history entry.
    // The invite URL must never contain a seat token.
    history.pushState({ roomId: id, token, pick }, '', path);
    window.location.reload();
    return;
  }
  window.location.assign(path);
}

createButtons.forEach((button) => {
  button.addEventListener('click', async () => {
    createError.textContent = '';
    if (!canKeepSeat()) {
      createError.textContent = 'Allow site data in this browser or try a different browser to start a room.';
      return;
    }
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
      if (response.status === 503 && isTestSite) {
        createError.textContent = 'Test rooms are temporarily unavailable. Please try again later.';
        throw new Error('Test rooms unavailable');
      }
      if (response.status === 429) {
        createError.textContent = 'Too many rooms started at once. Try again in a minute.';
        throw new Error('Room limit');
      }
      if (!response.ok) throw new Error('Could not create a room.');
      enterRoom(result.id, result.token, button.hasAttribute('data-pick'));
    } catch {
      if (!createError.textContent) createError.textContent = 'Could not start a room. Please try again.';
      createButtons.forEach((createButton) => { createButton.disabled = false; });
      button.removeAttribute('aria-busy');
      button.focus();
    }
  });
});

window.addEventListener('pageshow', (event) => {
  updateCatalog();
  if (!event.persisted) return;
  createButtons.forEach((button) => {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  });
});
