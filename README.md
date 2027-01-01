# Between Turns

[Play Between Turns](https://betweenturns.vercel.app/) on Vercel. The [test site](https://between-turns-dev.vercel.app/) has its own Neon database. Use made-up examples there. See [deployment notes](VERCEL.md).

The old ChatGPT Site no longer runs games. Create a new room and send a fresh invite. To move saved decks, open the [old deck page](https://between-turns.hometownrival.chatgpt.site/decks) in the original browser and choose **Export all decks**. In a new room choose **Set up prompts**, **Custom prompts**, **Saved decks**, then **Import decks**. Keep the exported file private.

A browser game room for two people. No account or download is needed. For voice or video, keep your usual call open.

Use **Create a room** to share the invite first, or **Pick a game** to open the game picker. **Join a room** accepts an invite on its own or in a longer message. A new guest sees a short privacy note and chooses **Join room** without entering any personal details. Either player can **Change game** without sending a new link.

## Closing a room

The person who created the room can choose **End room** from the lobby or any game. Confirming deletes the room record and disables its link for both players, even if the guest disconnected. Start a fresh room for each visit.

The room closes after two hours without a game or prompt action. Both players get a ten-minute warning. The host can choose **Keep room open**. Every new room has a four-hour maximum. Checking for updates and reconnecting never extend these limits.

Keep names and private details out of games and questions. See [Room data and retention](PRIVACY.md) for what the app handles, how cleanup works, and what needs verification with the hosting provider.

## Rejoining a room

Closed a tab? Open the original invite in the same browser profile on the same device. Either player can return to their own seat while the room is open. The current game, turn and prompts carry on. Opening the invite twice in one profile returns to the same seat. To play both sides on one device, use separate browser profiles.

Anyone with the link and access to that browser profile can return as you. Keep the tab open if the browser can’t save site data. Clearing site data or closing the last private window can prevent recovery. If you lose access to a reserved seat, create a new room. A link alone never takes over an occupied seat.

The browser stores a random secret in local storage. It uses Web Crypto to derive a separate recovery key for each room. Only that room’s key is sent when joining. The server keeps it with the seat until room expiry. The browser secret stays on the device and the invite contains only the room ID. The tab still keeps its own seat token in session storage or, if blocked, its history entry.

## Playing together

Once you pick a game, open **How to play** below its title to see the goal, what to do, and how the game ends. Each player can read the guide independently. Switching games closes the guide and loads the new instructions.

Choose **Enlarge** beside the turn indicator to fill your browser window with the game. Your partner’s view stays the same. You’ll still see shared prompts and room time warnings. Choose **Restore** or press **Escape** to return to the room. Switching games also restores the room view.

**New round** asks before clearing unfinished progress. Choose **Keep playing** to leave the board as it is. Finished rounds restart in one click.

Both players can vote at once and edit different parts of a shared board. Drawing strokes, blocks and note changes appear while they save. Starting another round discards any pending edits from the old one. **Prompt Wheel** keeps its labels when you switch games in the same room.

## Shared activities

- **Build a World** lets both players arrange characters, animals, buildings and scenery. **Vision Board** offers pictures of interests, places, strengths and things to try. Both activities are open-ended. You can play quietly or talk as you go.
- Pick a picture, then tap the board, or drag it into place. Select a placed picture to move, resize or remove it. With a keyboard, use Enter to select, the arrow keys to move, and Enter to place. Hold Shift for smaller steps. Escape cancels and Delete removes a selected picture.
- Each board holds up to 32 pictures and stays in its room when you switch games or rejoin. **Clear board** asks for confirmation and clears just that board for both players. When the room expires, both boards expire with it. No photo uploads or names are needed.
- In **Discover Your Strengths**, each player picks a way to help a story character, suggests **Something else** aloud or passes. Choices stay hidden until both players respond. Either player can finish at any time. There’s no score or profile.
- **Ultimate Tic-Tac-Toe** has nine small boards. Play on any open board every turn. Three marks in a line claim a board. Three claimed boards in a line win the game. Tied boards count for neither player. Use Tab to move between boards and the arrow keys to find an open square.
- In **Un**, each player starts with seven private cards. Match the color, number or action. Skip and Reverse both give you another turn. Either Wild can be played on any color and lets you choose the next color. With Draw Two (+2) or Wild Draw Four (+4), your partner automatically draws that many cards and loses a turn. If you can’t match, draw one. If it fits, play it now or pass. Both players see “Un!” when either has one card left. Playing your last card immediately ends the round.

## Conversation prompts

The host can use **Set up prompts** in the lobby or **Conversation prompts** during a game. Either player can answer out loud, listen, keep playing or choose **Hide for both**. The app has no field for a spoken answer.

- Choose a built-in deck and timing, then **Apply to room** to show questions automatically.
- For **Custom prompts**, type up to 12 questions or load a saved deck. Select one question, preview it and choose **Show to both**. Custom prompts are manual. Only the selected question is sent. The other questions stay in this tab.
- **Save deck** keeps a copy in this browser for future rooms. Other people using this browser profile can access saved decks. Unsaved drafts disappear on reload or when you leave.
- **Export all decks** downloads a JSON file with all saved deck names and questions. **Import decks** adds them to another browser while keeping its existing library.

In **Would You Rather**, **I’ll pass** lets your partner answer. **Skip for both** moves both players to the next question or finishes the round on the last one.

## Run locally

Use Node.js 24. Run `npm ci`, then `npm start` and open `http://localhost:3000`. Set `PORT` to override the port. Local rooms use in-memory SQLite and clear when the server stops. The [PostgreSQL integration suite](VERCEL.md#local-checks) runs separately.

Run `npm test` to check the games and guides, two-player room requests, and the interface in simulated browser tabs. The server and tests apply migrations from `drizzle/meta/_journal.json` in order.

## Hosting and retention

GitHub `main` holds the production source. Run `npm run verify` for local checks. The Vercel build serves the game. `npm run build:retired` builds only the migration page for the old address.

Expired links lose access immediately. API traffic triggers cleanup in batches of 100. Without traffic, expired rows can remain until another request. The local server also runs cleanup every minute.

Room creation is limited to 12 starts per network address per clock minute. Joining and playing are unaffected. The counter uses a per-minute hash of the address supplied by the edge, or the local socket address in development. Requests without an address share one counter. The app stores no raw address in the counter table. A blocked creation returns HTTP 429 with a `Retry-After` header.
