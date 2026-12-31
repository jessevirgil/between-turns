import { exportPromptDecks } from '../prompt-deck-transfer.js';

const libraryKey = 'sbs-custom-prompt-decks:v1';
const get = id => document.getElementById(id);
const home = ['/', '/index.html'].includes(location.pathname);
if (location.pathname.startsWith('/room')) {
  get('message').textContent = 'This invite is for the old site. Ask your partner for a new link, or start a new room and send them an invite.';
}

// Never forward a room fragment, query, recovery secret or deck to Vercel.
// People with decks stay here until they choose to leave.
try {
  const raw = localStorage.getItem(libraryKey);
  if (raw !== null && raw.trim() !== '[]') {
    get('decks').hidden = false;
  } else if (home) {
    location.replace(get('destination').href);
  } else if (location.pathname.startsWith('/decks')) {
    get('status').textContent = 'No decks found here. Open this page in the browser and on the device where you saved them.';
  }
} catch {
  get('status').textContent = 'We couldn’t check for decks. If you saved any here, allow site storage in the browser you used and reload this page.';
}

get('export').addEventListener('click', () => {
  try {
    const decks = JSON.parse(localStorage.getItem(libraryKey));
    const blob = new Blob([exportPromptDecks(decks)], { type: 'application/json' });
    const file = URL.createObjectURL(blob);
    const download = document.createElement('a');
    download.href = file;
    download.download = 'between-turns-prompt-decks.json';
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(file), 60000);
    get('status').textContent = 'Check your downloads for between-turns-prompt-decks.json.';
  } catch {
    get('status').textContent = 'We couldn’t export these decks. Your saved data is unchanged. Try again in the browser where you saved them.';
  }
});
