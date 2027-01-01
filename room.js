import { gameClients as wordGames } from "./extra-word-client.js";
import { gameClients as boardGames } from "./extra-board-client.js";
import { gameClients as creativeGames } from "./extra-creative-client.js";
import { gameClients as classicGames } from "./extra-classic-client.js";
import { gameClients as conversationGames } from "./extra-conversation-client.js";
import { gameClients as sessionGames } from "./extra-session-client.js";
import { gameClients as scenes } from "./scene-client.js";
import { strengths } from "./strengths-client.js";
import { un } from "./wildwood-client.js";
import { ultimate } from "./ultimate-client.js";
import { setupPrompts } from "./room-prompts.js";
import { gameGuides } from "./game-guides.js";
import { restartWarning } from "./room-guidance.js";
import { createEditQueue } from "./room-edits.js";
import { rejoinKey } from "./room-seat.js";
import { createRoomClock } from "./room-clock.js";

const games = {
  "tic-tac-toe": {
    title: "Tic-Tac-Toe",
    kind: "Take turns · Three in a row",
    rules: "Place an X or an O. Get three in a row to win.",
    glyphs: ["×", "○"],
    pieces: ["X", "O"],
    controls: "Pick an empty square.",
    setup: setupTicTacToe,
  },
  "four-in-a-row": {
    title: "Four in a Row",
    kind: "Take turns · Drop a piece",
    rules: "Take turns dropping pieces. Line up four in any direction.",
    glyphs: ["○", "◇"],
    pieces: ["Gold circle", "Red diamond"],
    controls: "Choose a column to drop your piece.",
    setup: setupFourInARow,
  },
  "word-guess": {
    title: "Word Guess",
    kind: "Play together · Find the word",
    rules: "Use the clue and take turns guessing letters. You get six misses together.",
    glyphs: ["1", "2"],
    controls: "Pick a letter to guess.",
    setup: setupWordGuess,
  },
  "tile-match": {
    title: "Tile Match",
    kind: "Play together · Find the pairs",
    rules: "Flip two tiles to find a pair. A match earns another turn.",
    glyphs: ["1", "2"],
    controls: "Pick two tiles to look for a match.",
    setup: setupTileMatch,
  },
  ...wordGames,
  ...boardGames,
  ...creativeGames,
  ...classicGames,
  ...conversationGames,
  ...sessionGames,
  ...scenes,
  "discover-your-strengths": strengths,
  "wildwood-cards": un,
  "ultimate-tic-tac-toe": ultimate,
};

const symbols = {
  sun: "☀︎",
  moon: "☾",
  star: "★",
  heart: "♥",
  leaf: "☘︎",
  flower: "✿",
  cloud: "☁︎",
  diamond: "◆",
};

const get = (id) => document.getElementById(id);
const notice = get("notice");
const roomElement = get("room");
const board = get("game-board");
const howToPlay = get("how-to-play");
const resetButton = get("new-round");
const restartDialog = get("restart-dialog");
const endButton = get("end-room");
const endDialog = get("end-dialog");
const confirmEnd = get("confirm-end");
const extendButton = get("keep-room-open");
const guestWelcome = get("guest-welcome");
const joinButton = get("join-room");
const invitePanel = get("invite-panel");
const changeGameButton = get("change-game");
const chooseGameButton = get("choose-game");
const choosePanel = get("choose-panel");
const gamePanel = get("game-panel");
const boardSize = get("board-size");
const roomLayout = get("room-layout");
const gamePicker = get("game-picker");
const pickerForm = get("game-picker-form");
const cancelSwitchButton = get("close-game-picker");
const switchGameButton = get("switch-game");
const pickerError = get("picker-error");
const gameSearch = get("game-search");
const gameSearchEmpty = get("game-search-empty");
const copyButton = get("copy-link");
const copyLabel = get("copy-label");
const copyFeedback = get("copy-feedback");
const inviteLink = get("invite-link");
const latestIndicator = get("latest-indicator");
const lastMoveStatus = get("last-move-status");
const prompts = setupPrompts((payload) => sendAction("prompt", payload));
const edits = createEditQueue({
  send: payload => sendAction("move", payload),
  render: renderRoom,
  report: showActionError,
});
const roomId = /^\/room\/?$/.test(location.pathname) ? /^#([a-f0-9]{24})$/.exec(location.hash)?.[1]
  : /^\/room\/([a-f0-9]{24})\/?$/.exec(location.pathname)?.[1];
const invitePath = "/room#" + roomId;
const clock = createRoomClock({ warn: showExpiryWarning, elapsed: verifyExpiry });
const storageKey = "sbs-room:" + roomId;
let room;
let token;
let canRejoin = false;
let refreshBoard;
let connected = false;
let sending = false;
let stopped = false;
let pollTimer;
let polling = false;
let copyTimer;
let pickerOpener;
let joining = false;
let roomScroll = 0;

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

// Resize only this tab. Keep the live board mounted so turns, drafts and
// keyboard selections survive the change, even during a pending move.
function setEnlarged(enlarged) {
  if (enlarged === document.body.classList.contains("board-enlarged")) return;
  if (enlarged) roomScroll = document.documentElement.scrollTop;
  document.body.classList.toggle("board-enlarged", enlarged);
  boardSize.setAttribute("aria-expanded", String(enlarged));
  setText(get("board-size-label"), enlarged ? "Restore" : "Enlarge");
  boardSize.title = enlarged ? "Restore the room view (Esc)" : "Enlarge the game in this window";
  if (enlarged) {
    get("game-bar").prepend(get("game-title"));
    boardSize.before(resetButton);
    gamePanel.append(get("play-privacy"));
    boardSize.setAttribute("aria-keyshortcuts", "Escape");
  } else {
    get("game-kind").after(get("game-title"));
    get("open-prompts").after(resetButton);
    get("game-rules").after(get("play-privacy"));
    boardSize.removeAttribute("aria-keyshortcuts");
  }
  board.scrollTop = 0;
  document.documentElement.scrollTop = enlarged ? 0 : roomScroll;
}

boardSize.addEventListener("click", () => {
  if (!room?.game || stopped) return;
  setEnlarged(!document.body.classList.contains("board-enlarged"));
  boardSize.focus();
});

function showGameGuide(gameId) {
  const guide = gameGuides[gameId];
  howToPlay.open = false;
  howToPlay.hidden = !guide;
  if (!guide) return;
  setText(get("guide-goal"), guide.goal);
  setText(get("guide-turn-label"), games[gameId].freePlay ? "Play together" : "Your turn");
  get("guide-steps").replaceChildren(...guide.steps.map((step) => fragmentElement("li", "", step)));
  setText(get("guide-end"), guide.end);
}

function setControl(button, enabled) {
  button.setAttribute("aria-disabled", String(!enabled));
  button.tabIndex = enabled ? 0 : -1;
}

function actionControl(className) {
  const control = document.createElement("button");
  control.type = "button";
  control.className = "board-button " + className;
  return control;
}

function fragmentElement(tag, className, text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function setupTicTacToe() {
  const container = fragmentElement("div", "tic-board");
  const cells = Array.from({ length: 9 }, (_, index) => {
    const control = actionControl("tic-cell");
    const mark = fragmentElement("span", "mark");
    mark.setAttribute("aria-hidden", "true");
    control.append(mark);
    control.addEventListener("click", () => {
      if (control.getAttribute("aria-disabled") === "false") sendAction("move", { move: { index } });
    });
    container.append(control);
    return { control, mark };
  });
  board.append(container);
  return (state, canMove) => {
    const lastIndex = state.lastMove?.index;
    cells.forEach(({ control, mark }, index) => {
      const value = state.board[index];
      const winning = state.winning.includes(index);
      const latest = index === lastIndex;
      control.dataset.mark = value ?? "";
      control.dataset.winning = winning;
      control.dataset.lastMove = latest;
      const row = Math.floor(index / 3) + 1;
      const col = index % 3 + 1;
      const piece = value === null ? "empty" : games["tic-tac-toe"].pieces[value];
      control.setAttribute("aria-label", "Row " + row + ", column " + col + ", " + piece
        + (winning ? ", winning square" : "") + (latest ? ", last move" : ""));
      mark.className = value === null ? "mark" : "mark mark-" + (value === 0 ? "x" : "o");
      setControl(control, canMove && value === null);
    });
    if (lastIndex !== undefined) {
      const piece = games["tic-tac-toe"].pieces[state.board[lastIndex]];
      return "Last move: " + piece + " at row " + (Math.floor(lastIndex / 3) + 1) + ", column " + (lastIndex % 3 + 1) + ".";
    }
    return "";
  };
}

function setupFourInARow() {
  const container = fragmentElement("div", "drop-board");
  const columns = Array.from({ length: 7 }, (_, index) => {
    const control = actionControl("drop-column");
    const label = fragmentElement("span", "column-label", String(index + 1));
    label.setAttribute("aria-hidden", "true");
    control.append(label);
    const slots = Array.from({ length: 6 }, () => {
      const slot = fragmentElement("span", "drop-slot");
      slot.setAttribute("aria-hidden", "true");
      control.append(slot);
      return slot;
    });
    control.addEventListener("click", () => {
      if (control.getAttribute("aria-disabled") === "false") sendAction("move", { move: { index } });
    });
    container.append(control);
    return { control, slots };
  });
  board.append(container);
  return (state, canMove) => {
    const lastIndex = state.lastMove?.index;
    columns.forEach(({ control, slots }, col) => {
      const stack = [];
      slots.forEach((slot, row) => {
        const index = row * 7 + col;
        const value = state.board[index];
        slot.dataset.mark = value ?? "";
        slot.dataset.winning = state.winning.includes(index);
        slot.dataset.lastMove = index === lastIndex;
        if (value !== null) stack.unshift(games["four-in-a-row"].pieces[value].toLowerCase());
      });
      const contents = stack.length ? ", bottom to top: " + stack.join(", ") : ", empty";
      const latest = lastIndex !== undefined && lastIndex % 7 === col
        ? ", last move in row " + (6 - Math.floor(lastIndex / 7)) + " from the bottom" : "";
      control.setAttribute("aria-label", "Column " + (col + 1) + contents + latest);
      setControl(control, canMove && state.board[col] === null);
    });
    if (lastIndex !== undefined) {
      const piece = games["four-in-a-row"].pieces[state.board[lastIndex]].toLowerCase();
      return "Last move: " + piece + " in column " + (lastIndex % 7 + 1) + ".";
    }
    return "";
  };
}

function setupWordGuess() {
  const container = fragmentElement("div", "word-board");
  const clue = fragmentElement("p", "word-clue");
  const clueLabel = fragmentElement("strong", "", "Clue ");
  const clueText = fragmentElement("span", "");
  clue.append(clueLabel, clueText);
  const letters = fragmentElement("p", "word-letters");
  letters.setAttribute("aria-hidden", "true");
  const spokenWord = fragmentElement("p", "sr-only");
  const misses = fragmentElement("p", "word-misses");
  const keyboard = fragmentElement("div", "word-keyboard");
  const keys = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (letter) => {
    const control = actionControl("word-key");
    control.textContent = letter;
    control.addEventListener("click", () => {
      if (control.getAttribute("aria-disabled") === "false") sendAction("move", { move: { letter } });
    });
    keyboard.append(control);
    return control;
  });
  container.append(clue, spokenWord, letters, misses, keyboard);
  board.append(container);

  return (state, canMove) => {
    const lastLetter = state.lastMove?.letter;
    setText(clueText, state.clue);
    const displayed = state.letters.map((letter, index) => letter ?? state.answer?.[index] ?? "");
    const wordDescription = displayed.map((letter) => letter || "blank").join(", ");
    setText(spokenWord, "Word: " + wordDescription);
    while (letters.children.length > displayed.length) letters.lastElementChild.remove();
    displayed.forEach((letter, index) => {
      const cell = letters.children[index] || letters.appendChild(fragmentElement("span", "word-letter"));
      cell.dataset.answer = state.letters[index] === null && Boolean(state.answer);
      cell.dataset.space = letter === " " || letter === "-";
      setText(cell, letter);
    });
    setText(misses, state.misses + " of " + state.maxMisses + " misses");
    keys.forEach((control) => {
      const letter = control.textContent;
      const guessed = state.guessed.includes(letter);
      const hit = state.letters.includes(letter);
      const latest = letter === lastLetter;
      control.dataset.guessed = guessed;
      control.dataset.hit = hit;
      control.dataset.lastMove = latest;
      control.setAttribute("aria-label", letter + (guessed ? (hit ? ", correct guess" : ", missed guess") : "")
        + (latest ? ", last guess" : ""));
      setControl(control, canMove && !guessed);
    });
    return lastLetter ? "Last guess: " + lastLetter + (state.letters.includes(lastLetter) ? ", correct." : ", missed.") : "";
  };
}

function setupTileMatch() {
  const container = fragmentElement("div", "tile-board");
  const tiles = Array.from({ length: 16 }, (_, index) => {
    const control = actionControl("memory-tile");
    const symbol = fragmentElement("span", "");
    symbol.setAttribute("aria-hidden", "true");
    control.append(symbol);
    control.addEventListener("click", () => {
      if (control.getAttribute("aria-disabled") === "false") sendAction("move", { move: { index } });
    });
    container.append(control);
    return { control, symbol };
  });
  board.append(container);
  return (state, canMove) => {
    const lastIndex = state.lastMove?.index;
    tiles.forEach(({ control, symbol }, index) => {
      const value = state.tiles[index];
      const matched = state.matched.includes(index);
      const visible = matched || state.revealed.includes(index);
      const latest = index === lastIndex;
      const position = "Tile " + (index + 1) + ", ";
      control.dataset.visible = visible;
      control.dataset.matched = matched;
      control.dataset.tile = value ?? "";
      control.dataset.lastMove = latest;
      control.setAttribute("aria-label", position + (visible ? value + (matched ? ", matched" : "") : "face down")
        + (latest ? ", last move" : ""));
      setText(symbol, visible ? (symbols[value] || "") : "·");
      setControl(control, canMove && !visible && !state.mismatch);
    });
    return lastIndex === undefined ? "" : "Last move: tile " + (lastIndex + 1) + ".";
  };
}

function showExpiryWarning(minutes, atLimit) {
  const banner = get("expiry-warning");
  banner.hidden = !minutes;
  extendButton.hidden = !minutes || atLimit || room?.player !== 0;
  if (!minutes) {
    showActionError("", get("expiry-error"));
    setText(get("expiry-detail"), "");
    return;
  }
  const time = minutes === 1 ? "less than a minute" : minutes + " minutes";
  const detail = atLimit ? "That’s the 4-hour limit. Start a new room to play longer."
    : room?.player === 0 ? "Make a move or keep the room open to continue."
    : "Make a move or ask the host to keep the room open.";
  setText(get("expiry-detail"), "This room closes in " + time + ". " + detail);
}

function forgetSeat() {
  try {
    sessionStorage.removeItem(storageKey);
    sessionStorage.removeItem("sbs-pick:" + roomId);
  } catch {}
  try {
    if (history.state?.roomId === roomId) history.replaceState(null, "");
  } catch {}
}

const titlePrefix = document.documentElement.hasAttribute("data-test-site") ? "Test · " : "";

function clearRoom() {
  stopped = true;
  setEnlarged(false);
  clock.clear();
  clearTimeout(pollTimer);
  clearTimeout(copyTimer);
  edits.clear();
  refreshBoard?.dispose?.();
  refreshBoard = undefined;
  room = token = undefined;
  connected = false;
  gamePicker.close();
  restartDialog.close();
  endDialog.close();
  prompts.dispose();
  board.replaceChildren();
  delete board.dataset.game;
  pickerForm.reset();
  gameSearch.value = inviteLink.value = "";
  for (const id of ["last-move-status", "status-title", "status-detail", "game-change-status",
    "restart-detail", "game-title", "game-kind", "game-rules", "action-error"]) setText(get(id), "");
  changeGameButton.hidden = endButton.hidden = true;
  roomElement.hidden = true;
  guestWelcome.hidden = true;
  document.title = titlePrefix + "Game room · Between Turns";
}

function showNotice(title, detail, retry = false) {
  clearRoom();
  setText(get("notice-title"), title);
  setText(get("notice-detail"), detail);
  get("retry").hidden = !retry;
  get("notice-home").hidden = false;
  notice.hidden = false;
  get("notice-title").focus();
}

function closedNotice() {
  forgetSeat();
  try { history.replaceState(null, "", "/room#closed"); } catch {}
  showNotice("This room is closed", "This link no longer works. To play again, start a new room or ask for a new invite.");
}

async function verifyExpiry() {
  if (!room || stopped) return;
  // The other player could have extended the room while we were offline.
  // Clear the board immediately, then verify before declaring it closed.
  const check = request();
  showNotice("Checking the room", "The room timer ran out. Checking whether you can still play…");
  try {
    await check;
    window.location.reload();
  } catch (error) {
    if (roomClosed(error)) return;
    forgetSeat();
    showNotice("Room time is up", "We couldn’t check if the room is still open. Reconnect and try again.", true);
  }
}

async function request(path = "", data) {
  const headers = { Accept: "application/json", "X-Room-Id": roomId };
  const options = { headers, cache: "no-store", signal: AbortSignal.timeout(8000) };
  if (data) {
    headers["Content-Type"] = "application/json";
    options.method = "POST";
    options.body = JSON.stringify(data);
  } else if (token) {
    headers["X-Room-Token"] = token;
  }
  const response = await fetch("/api/rooms" + (path || "/view"), options);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "Something interrupted the connection.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function roomClosed(error, joining = false) {
  if (error.status === 404 || error.status === 410) {
    closedNotice();
    return true;
  }
  if ([401, 403].includes(error.status)) {
    forgetSeat();
    showNotice("Your seat is unavailable", "Open the invite in the same browser on the device you used to join. If that doesn’t work, ask for a new room.");
    return true;
  }
  if (joining && error.status === 409) {
    showNotice("This room is full", "Already joined? Open the link in the same browser on the same device. If you cleared your site data, ask for a new room.");
    return true;
  }
  return false;
}

function receiveRoom(incoming, requestedFrom = room) {
  if (stopped || !incoming) return;
  if (room && (incoming.version < room.version || (incoming.version === room.version && requestedFrom !== room))) return;
  const initial = !room;
  const previousGame = room?.game;
  const newRound = room?.round !== incoming.round;
  if (newRound) edits.clear();
  if (restartDialog.open) {
    if (newRound || incoming.state?.result) restartDialog.close();
    else if (room.boardVersion !== incoming.boardVersion) {
      get("restart-update").hidden = false;
      setText(get("confirm-restart"), games[incoming.game]?.scene ? "Clear board anyway" : "Start over anyway");
      setText(get("restart-detail"), restartWarning(incoming.game, incoming.state) || "Start over for both players?");
    }
  }
  room = incoming;
  connected = true;
  clock.update(incoming);

  const changedGame = previousGame !== room.game;
  const focusNeedsRestoring = (changedGame || newRound) &&
    (board.contains(document.activeElement) || choosePanel.contains(document.activeElement));
  if (changedGame) {
    setEnlarged(false);
    const game = games[room.game];
    document.title = titlePrefix + (game?.title ?? "Game room") + " · Between Turns";
    setText(get("game-title"), game?.title ?? "Your game room");
    setText(get("game-kind"), game?.kind ?? "");
    setText(get("game-rules"), game?.rules ?? "");
    get("play-privacy").hidden = !["draw-guess", "mirror-drawing", "category-challenge", "prompt-wheel"].includes(room.game);
    showGameGuide(room.game);
    gamePanel.hidden = !game;
    resetButton.hidden = !game;
    setText(resetButton, game?.scene ? "Clear board" : "New round");
    changeGameButton.hidden = !game;
    choosePanel.hidden = Boolean(game);
    roomLayout.dataset.lobby = !game;
    if (!initial && game) {
      showActionError();
      setText(get("game-change-status"), "Now playing " + game.title + ".");
    }
  }
  if (changedGame || newRound) {
    refreshBoard?.dispose?.();
    board.replaceChildren();
    board.scrollTop = 0;
    board.dataset.game = room.game ?? "";
    refreshBoard = games[room.game]?.setup({ board, move: submitMove });
  }
  if (initial) {
    inviteLink.value = location.origin + invitePath;
    const privacy = get("room-privacy");
    privacy.open = false;
    get("room-footer").append(privacy);
    endButton.hidden = room.player !== 0;
    guestWelcome.hidden = true;
    get("seat-warning").hidden = canRejoin;
    notice.hidden = true;
    roomElement.hidden = false;
  }
  renderRoom(changedGame ? previousGame : undefined);
  if (focusNeedsRestoring) get("game-title").focus({ preventScroll: true });
}

function bothReady() {
  return connected && room.players === 2 && room.online.every(Boolean);
}

function submitMove(move, version = room?.version) {
  if (!room || stopped) return false;
  if (move.action === "stroke" || room.game === "block-builder" || room.game === "music-lab") {
    if (bothReady() && !stopped && (!sending || edits.count)) edits.add(room, move);
    return;
  }
  return sendAction("move", { move, version });
}

function copyButtonText() {
  return room.players === 2 ? "Copy room link" : "Copy invite link";
}

function renderInvitation() {
  // A seat stays reserved during reconnects. Promote game choice only once.
  if (room.players === 2 && invitePanel.classList.contains("lobby-primary")) {
    invitePanel.classList.replace("lobby-primary", "lobby-secondary");
    choosePanel.classList.replace("lobby-secondary", "lobby-primary");
    copyButton.classList.replace("primary-button", "quiet-button");
    chooseGameButton.classList.replace("quiet-button", "primary-button");
    if (!room.game) {
      const focused = document.activeElement;
      choosePanel.prepend(invitePanel.querySelector(".invite-motif"));
      roomLayout.insertBefore(choosePanel, invitePanel.parentElement);
      if (focused === chooseGameButton) focused.focus({ preventScroll: true });
    }
    setText(get("invite-title"), "Room link");
    setText(get("invite-detail"), canRejoin
      ? "This link works for every game. To rejoin, use the same browser and device."
      : "You can switch games without sending a new invite.");
    if (!copyTimer) setText(copyLabel, copyButtonText());
  }
  get("call-note").hidden = Boolean(room.game && room.players === 2);
  if (room.game) return;
  let title = "Start playing";
  let help = "Choose a game now or wait for the other player to join.";
  if (!connected) {
    title = "Reconnecting…";
    help = "You can pick a game when you’re back online.";
  } else if (bothReady()) {
    title = "You’re both here";
    help = "Either of you can pick the first game.";
  } else if (room.players === 2) {
    title = "Waiting for your partner";
    help = "You can pick a game while they reconnect.";
  }
  setText(get("choose-title"), title);
  setText(get("choose-help"), help);
}

function playerTurnStatus(game, state) {
  if (!connected) return ["Reconnecting…", "The board will catch up when the connection returns.", "pause", "·"];
  if (state.result === "finished") return ["All done", "Choose New round to play another story.", "finished", "✦"];
  if (state.result === "draw") return ["It’s a draw", "Start a new round whenever you’re ready.", "finished", "✦"];
  if (state.result === "lost") {
    const copy = game.failure ?? ["Round complete", "The word was " + state.answer + "."];
    return [...copy, "finished", "✦"];
  }
  if (state.result === "won") {
    if (room.game === "tile-match") return ["Every pair matched!", "You cleared the board together.", "finished", "✦"];
    if (room.game === "word-guess") return ["You found the word!", "You got it together.", "finished", "✦"];
    if (game.cooperative) {
      return [...(game.success ?? ["You finished together!", "Start a new round whenever you’re ready."]), "finished", "✦"];
    }
    const title = state.winner === room.player ? "You won this round!" : "The other player won this round";
    return [title, "Start a new round whenever you’re ready.", "finished", game.glyphs?.[state.winner] ?? "✦", state.winner];
  }
  if (room.players < 2) {
    const hint = document.body.classList.contains("board-enlarged")
      ? "Choose Restore to copy the invite link." : "Send the invite link to start playing.";
    return ["Waiting for the other player", hint, "pause", "·"];
  }
  if (!bothReady()) return ["Waiting for the other player", "The game can continue when they reconnect.", "pause", "·"];
  if (state.mismatch) return ["Two different tiles", "Take a moment to remember where they are.", "pause", "·"];
  if (game.freePlay) return ["Play together", game.hint?.(state) ?? game.controls, "together", "✦"];
  const currentPlayer = state.turn;
  const myTurn = currentPlayer === room.player;
  let detail = game.hint?.(state) ?? game.controls;
  if (room.game === "tile-match" && state.revealed.length === 1) detail = "Pick one more tile.";
  if (!myTurn) detail = "The other player is choosing a move.";
  return [myTurn ? "Your turn" : "Their turn", detail, myTurn ? "active" : "waiting", game.glyphs?.[currentPlayer] ?? String(currentPlayer + 1), currentPlayer];
}

function renderRoom(previousGame) {
  if (!room || stopped) return;
  renderInvitation();
  const game = games[room.game];
  const state = room.state;
  if (game) {
    const focused = board.contains(document.activeElement) ? document.activeElement : null;
    const [title, detail, tone, icon, player] = playerTurnStatus(game, state);
    get("game-status").dataset.tone = tone;
    get("turn-icon").dataset.player = player ?? "";
    setText(get("turn-icon"), icon);
    setText(get("status-title"), title);
    setText(get("status-detail"), bothReady() && edits.count > 1 && !state.result ? "Saving your changes…" : detail);
    resetButton.disabled = !bothReady() || sending || (game.scene && !state.pieces.length);
    if (restartDialog.open) {
      get("confirm-restart").disabled = !bothReady() || sending;
      get("keep-playing").disabled = sending;
      get("restart-wait").hidden = bothReady();
    }
    const canMove = bothReady() && !state.result && (game.freePlay || state.turn === room.player)
      && (!sending || edits.count > 0);
    const lastMove = refreshBoard(edits.preview(state), canMove, room, edits.count > 0) || "";
    latestIndicator.hidden = !lastMove;
    setText(lastMoveStatus, lastMove);
    if (focused && !sending) restoreBoardFocus(focused);
  }

  for (let index = 0; index < 2; index++) {
    const online = connected && room.online[index];
    const status = online ? "Connected" : (index >= room.players ? "Seat open" : "Reconnecting");
    const name = "Player " + (index + 1) + (index === room.player ? " (you)" : "");
    const piece = get("player-piece-" + index);
    piece.hidden = !game?.pieces;
    setText(piece, game?.pieces ? "Piece: " + game.pieces[index] : "");
    setText(get("player-name-" + index), name);
    const connection = get("player-connection-" + index);
    connection.dataset.online = online;
    setText(connection, status);
  }

  changeGameButton.disabled = !connected || sending;
  chooseGameButton.disabled = !connected || sending;
  endButton.disabled = confirmEnd.disabled = get("cancel-end").disabled = sending;
  extendButton.disabled = !connected || sending;
  prompts.render(room.prompts, connected && !sending, room.game, room.version, room.player === 0);
  if (gamePicker.open) renderPicker(previousGame);
}

async function poll() {
  if (stopped || polling) return;
  polling = true;
  const requestedFrom = room;
  try {
    const result = await request();
    receiveRoom(result.room, requestedFrom);
  } catch (error) {
    if (room !== requestedFrom || stopped || roomClosed(error)) return;
    connected = false;
    renderRoom();
  } finally {
    polling = false;
    if (!stopped) pollTimer = setTimeout(poll, document.hidden ? 1600 : 750);
  }
}

document.addEventListener("visibilitychange", () => {
  if (!room || document.hidden || stopped) return;
  clock.tick();
  clearTimeout(pollTimer);
  void poll();
});

// A back/forward cache snapshot must never redisplay a board from an ended
// room. A restored document rechecks its seat before rendering anything.
window.addEventListener("pagehide", () => {
  if (canRejoin) forgetSeat();
  clearRoom();
});
window.addEventListener("pageshow", event => {
  if (event.persisted) location.reload();
});
window.addEventListener("hashchange", () => {
  if (canRejoin) forgetSeat();
  clearRoom();
  location.reload();
});

function showActionError(detail = "", error = get("action-error")) {
  setText(error, detail);
  error.hidden = !detail;
}

function restoreBoardFocus(previous) {
  const available = el => el.isConnected && !el.disabled && !el.closest("[hidden]") &&
    el.getAttribute("aria-disabled") !== "true";
  // Preserve any focus the player deliberately moved while the request was pending.
  if (document.activeElement !== document.body && document.activeElement !== previous) return;
  if (document.activeElement === previous && available(previous)) return;
  const next = available(previous) ? previous :
    [...board.querySelectorAll("button, input")].find(el => available(el) && el.tabIndex >= 0);
  (next ?? get("game-status")).focus({ preventScroll: true });
}

async function sendAction(action, payload = {}) {
  const switching = action === "switch";
  const prompting = action === "prompt";
  const managing = action === "end" || action === "keep-open";
  if (!room || stopped || sending || (managing && room.player !== 0)) return false;
  if (action !== "end" && !(switching || prompting || managing ? connected : room.game && bothReady())) return false;
  const requestedFrom = room;
  const focused = board.contains(document.activeElement) ? document.activeElement : null;
  const errorTarget = switching ? pickerError : prompting ? prompts.errorTarget()
    : managing ? get(action === "end" ? "end-error" : "expiry-error")
    : action === "reset" && restartDialog.open ? get("restart-error") : undefined;
  let switched = false;
  sending = true;
  showActionError("", errorTarget);
  renderRoom();
  try {
    const data = { version: requestedFrom.version, ...payload, token };
    const result = await request("/" + action, data);
    if (stopped) return false;
    if (action === "end" && result.ended) {
      closedNotice();
      return true;
    }
    receiveRoom(result.room, requestedFrom);
    switched = switching;
    return result.room;
  } catch (error) {
    if (!stopped && !roomClosed(error) && (action !== "move" || requestedFrom.round === room.round)) {
      const detail = error.status === 409 && payload.move?.action === "customize"
        ? "A label changed. Check the wheel and review your edits before saving again." : error.message;
      showActionError(managing ? "Couldn’t confirm the change. Check your connection and try again." : detail, errorTarget);
    }
    return false;
  } finally {
    sending = false;
    renderRoom();
    if (focused && !stopped && action === "move" && requestedFrom.round === room.round) restoreBoardFocus(focused);
    if (switched) {
      gamePicker.close();
    }
  }
}

const gameOptions = Object.entries(games).sort(([, a], [, b]) => a.title.localeCompare(b.title, "en")).map(([id, game]) => {
  const option = fragmentElement("label", "game-option");
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "game";
  input.value = id;
  const current = fragmentElement("span", "game-current", "Current");
  current.id = "current-" + id;
  current.hidden = true;
  current.setAttribute("aria-hidden", "true");
  option.append(input, fragmentElement("span", "", game.title), current);
  get("game-options").append(option);
  const searchText = [game.title, game.kind, game.keywords].join(" ").toLowerCase().replaceAll("-", " ");
  return { option, input, current, searchText };
});

function filterGames() {
  const query = gameSearch.value.trim().toLowerCase().replaceAll("-", " ");
  let visible = 0;
  for (const { option, input, searchText } of gameOptions) {
    option.hidden = !searchText.includes(query);
    if (option.hidden && input.checked) input.checked = false;
    if (!option.hidden) visible += 1;
  }
  gameSearchEmpty.hidden = Boolean(visible);
}

function renderPicker(previousGame) {
  const selection = pickerForm.elements.game;
  const currentGame = room.game ?? "";
  if (previousGame !== undefined && selection.value === (previousGame ?? "")) selection.value = currentGame;
  for (const { input, current } of gameOptions) {
    current.hidden = input.value !== room.game;
    if (current.hidden) input.removeAttribute("aria-describedby");
    else input.setAttribute("aria-describedby", current.id);
  }
  switchGameButton.disabled = !connected || sending || !selection.value || selection.value === currentGame;
  cancelSwitchButton.disabled = sending;
  setText(get("game-picker-title"), currentGame ? "Change game" : "Pick a game");
  const switchingHelp = games[currentGame]?.scene
    ? "Your board stays in this room. Switch back to keep working on it with the same link."
    : "Switching games clears this round for both of you. Your room link stays the same.";
  setText(get("game-picker-help"), currentGame ? switchingHelp : "The game you choose opens in this room for both players.");
  const buttonLabel = currentGame ? "Switch game" : "Start game";
  const pendingLabel = currentGame ? "Switching…" : "Starting…";
  setText(switchGameButton, sending ? pendingLabel : buttonLabel);
}

function welcomeGuest() {
  setText(get("notice-title"), "Join the room");
  setText(get("notice-detail"), "You don’t need a name or account.");
  guestWelcome.hidden = false;
  get("notice-title").focus();
}

async function join(confirmed = false) {
  if (joining || stopped) return;
  if (location.hash === "#closed" && !roomId) return closedNotice();
  if (!roomId) {
    showNotice("That link looks incomplete", "Open the full invite link or create a new room.");
    return;
  }
  joining = true;
  joinButton.disabled = true;
  try {
    let entry;
    try { if (history.state?.roomId === roomId) entry = history.state; } catch {}
    let savedToken = entry?.token;
    try { savedToken ??= sessionStorage.getItem(storageKey); } catch {}
    const credentials = savedToken ? { token: savedToken } : {};
    const key = await rejoinKey(roomId, Boolean(savedToken || confirmed));
    if (stopped) return;
    if (!savedToken && !confirmed) {
      if (!key) return welcomeGuest();
      credentials.resumeOnly = true;
    }
    if (key) credentials.rejoinKey = key;
    const result = await request("/join", credentials);
    if (stopped) return;
    if (result.needsJoin) return welcomeGuest();
    token = result.token;
    canRejoin = result.canRejoin;
    try {
      sessionStorage.setItem(storageKey, token);
      history.replaceState(null, "", invitePath);
    } catch {
      try { history.replaceState({ roomId, token }, "", invitePath); } catch {}
    }
    receiveRoom(result.room);
    let shouldOpen = entry?.pick;
    try {
      const pickerKey = "sbs-pick:" + roomId;
      shouldOpen ||= sessionStorage.getItem(pickerKey);
      sessionStorage.removeItem(pickerKey);
    } catch {}
    if (shouldOpen && !room.game) openPicker(chooseGameButton);
    else if (confirmed) get("game-title").focus({ preventScroll: true });
    pollTimer = setTimeout(poll, 750);
  } catch (error) {
    if (!stopped && !roomClosed(error, true)) {
      showNotice("Couldn’t open the room", "Check your connection and try again.", true);
    }
  } finally {
    joining = false;
    joinButton.disabled = false;
  }
}

joinButton.addEventListener("click", () => join(true));
endButton.addEventListener("click", () => {
  if (room?.player !== 0 || stopped) return;
  showActionError("", get("end-error"));
  endDialog.showModal();
  get("cancel-end").focus();
});
get("cancel-end").addEventListener("click", () => endDialog.close());
endDialog.addEventListener("cancel", event => { if (sending) event.preventDefault(); });
endDialog.addEventListener("close", () => { if (!stopped) endButton.focus({ preventScroll: true }); });
confirmEnd.addEventListener("click", async () => {
  if (!endDialog.open) return;
  setText(confirmEnd, "Ending…");
  await sendAction("end");
  setText(confirmEnd, "End room");
});
extendButton.addEventListener("click", async () => {
  if (extendButton.hidden) return;
  setText(get("room-time-status"), "");
  if (await sendAction("keep-open")) {
    setText(get("room-time-status"), "Room kept open. The 4-hour limit still applies.");
    if (extendButton.hidden) get("game-title").focus({ preventScroll: true });
  }
});

resetButton.addEventListener("click", () => {
  const warning = restartWarning(room.game, room.state);
  if (!warning) return sendAction("reset");
  const scene = games[room.game].scene;
  setText(get("restart-title"), scene ? "Clear the board?" : "Start a new round?");
  setText(get("restart-detail"), warning);
  get("restart-update").hidden = true;
  get("restart-wait").hidden = true;
  showActionError("", get("restart-error"));
  get("confirm-restart").disabled = false;
  get("keep-playing").disabled = false;
  setText(get("confirm-restart"), scene ? "Clear board" : "Start new round");
  restartDialog.showModal();
});
get("keep-playing").addEventListener("click", () => restartDialog.close());
restartDialog.addEventListener("cancel", event => {
  if (sending) event.preventDefault();
});
get("confirm-restart").addEventListener("click", async () => {
  if (!restartDialog.open) return;
  await sendAction("reset");
  if (document.activeElement === document.body && !stopped) {
    (restartDialog.open ? get("keep-playing") : resetButton).focus({ preventScroll: true });
  }
});
get("retry").addEventListener("click", () => window.location.reload());

function openPicker(opener) {
  pickerOpener = opener;
  gameSearch.value = "";
  filterGames();
  for (const { input } of gameOptions) input.checked = input.value === room.game;
  showActionError("", pickerError);
  renderPicker();
  gamePicker.showModal();
  (pickerForm.querySelector("input:checked") ?? gameOptions[0].input).focus();
}

chooseGameButton.addEventListener("click", () => openPicker(chooseGameButton));
changeGameButton.addEventListener("click", () => openPicker(changeGameButton));

cancelSwitchButton.addEventListener("click", () => gamePicker.close());
gamePicker.addEventListener("close", () => {
  if (stopped) return;
  const focusTarget = pickerOpener?.closest("[hidden]") || pickerOpener?.disabled ? get("game-title") : pickerOpener;
  focusTarget?.focus({ preventScroll: true });
});
gamePicker.addEventListener("cancel", (event) => {
  if (sending) event.preventDefault();
});
pickerForm.addEventListener("change", () => {
  showActionError("", pickerError);
  renderPicker();
});
gameSearch.addEventListener("input", () => {
  filterGames();
  renderPicker();
});
gameSearch.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !sending) {
    event.preventDefault();
    gamePicker.close();
  }
});
pickerForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (event.submitter !== switchGameButton) return;
  if (!switchGameButton.disabled) sendAction("switch", { game: pickerForm.elements.game.value });
});

copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(inviteLink.value);
    if (stopped) return;
    get("share-fallback").hidden = true;
    setText(copyLabel, "Link copied");
    setText(copyFeedback, "Room link copied.");
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copyTimer = undefined;
      setText(copyLabel, copyButtonText());
      setText(copyFeedback, "");
    }, 2400);
  } catch {
    if (stopped) return;
    get("share-fallback").hidden = false;
    inviteLink.focus();
    inviteLink.select();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey
    || document.querySelector("dialog[open]")) return;
  // Let in-game choices (a Wild color, a drawing or a selected picture) handle Escape first.
  if (event.key === "Escape" && document.body.classList.contains("board-enlarged")) {
    event.preventDefault();
    setEnlarged(false);
    boardSize.focus();
    return;
  }
  const typing = event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]");
  if (typing || room?.game !== "word-guess" || !/^[a-z]$/i.test(event.key)) return;
  const key = Array.from(board.querySelectorAll(".word-key")).find((button) => button.textContent === event.key.toUpperCase());
  if (key?.getAttribute("aria-disabled") === "false") {
    key.click();
    event.preventDefault();
  }
});

join();
