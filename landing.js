const joinDialog = document.querySelector('#join-dialog');
const joinForm = document.querySelector('#join-form');
const joinInput = document.querySelector('#join-input');
const joinError = document.querySelector('#join-error');
const createButtons = [...document.querySelectorAll('[data-create]')];
const createError = document.querySelector('#landing-error');
const roomPath = /^\/room\/([a-f0-9]{24})\/?$/;
const previousOrigin = 'https://side-by-side-games.hometownrival.chatgpt.site';
const catalogTools = document.querySelector('#catalog-tools');
const catalogSearch = document.querySelector('#catalog-search');
const catalogStyle = document.querySelector('#catalog-style');
const catalogSort = document.querySelector('#catalog-sort');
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
  return { card, title, style, query: searchText(title + ' ' + description) };
});
const compareNames = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const nameOrder = [...catalog].sort((a, b) => compareNames.compare(a.title, b.title));
const sortOrders = { default: catalog, 'name-asc': nameOrder, 'name-desc': [...nameOrder].reverse() };
let activeSort = 'default';

function updateCatalog() {
  const query = searchText(catalogSearch.value);
  const terms = query ? query.split(' ') : [];
  const style = catalogStyle.value;
  const sort = catalogSort.value;

  if (sort !== activeSort) {
    gameGrid.append(...sortOrders[sort].map(({ card }) => card));
    activeSort = sort;
  }

  let count = 0;
  for (const game of catalog) {
    const matches = (style === 'all' || style === game.style) && terms.every((term) => game.query.includes(term));
    game.card.hidden = !matches;
    if (matches) count += 1;
  }

  const summary = count === 0 ? 'No matching games.' : count + (count === 1 ? ' game' : ' games');
  if (catalogSummary.textContent !== summary) catalogSummary.textContent = summary;
  catalogReset.hidden = !catalogSearch.value && style === 'all' && sort === 'default';
}

catalogTools.addEventListener('submit', (event) => event.preventDefault());
catalogSearch.addEventListener('input', updateCatalog);
catalogStyle.addEventListener('change', updateCatalog);
catalogSort.addEventListener('change', updateCatalog);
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

joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    const input = joinInput.value.trim();
    const url = new URL(input, window.location.origin);
    const knownOrigin = url.origin === window.location.origin || url.origin === previousOrigin;
    if (!knownOrigin || !roomPath.test(url.pathname)) throw new Error();
    window.location.assign(url.pathname);
  } catch {
    showMessage(joinError, 'Paste a room invite link from Between Turns.');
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
  updateCatalog();
  if (!event.persisted) return;
  createButtons.forEach((button) => {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  });
});
