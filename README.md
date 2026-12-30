# Between Turns

A browser game room for two people. No account or download is needed. For voice or video, keep your usual call open.

Use **Create a room** to share the invite first, or **Pick a game** to open the game picker. Once both players join, the lobby puts game choice first. Either player can use **Change game** without sending a new link. Your original tab keeps your seat when you reload it.

Once you pick a game, open **How to play** below its title to see the goal, what to do, and how the game ends. Each player can read the guide independently. Switching games closes the guide and loads the new instructions.

**New round** asks before clearing unfinished progress. Choose **Keep playing** to leave the board as it is. Finished rounds restart in one click.

## Conversation prompts

Use **Set up prompts** in the lobby or **Conversation prompts** during a game. Choose a built-in deck or enter up to 12 questions, then pick when to show them. You can answer, listen, or keep playing. **Hide for both** dismisses the question on both screens.

- **Save deck** keeps a copy in this browser for future rooms.
- **Apply to room** lets both players read every question in the custom deck. Turning prompts off stops new questions. The shared list remains visible in the room’s settings.
- **Export all decks** downloads a JSON file with all saved deck names and questions. **Import decks** adds them to another browser while keeping its existing library.

In **Would You Rather**, **I’ll pass** lets your partner answer. **Skip for both** moves both players to the next question or finishes the round on the last one.

## Run locally

Use Node.js 22.13 or newer. Run `npm start` and open `http://localhost:3000`. Set `PORT` to override the port. Local rooms are stored in memory and clear when the server stops. Run `node --test` to check the guides, restart warnings, and prompt behavior.

## Build for Codex Sites

Run `npm ci` and `npm run build`. The `dist/` directory contains the Worker, hosting manifest, and SQLite migrations. The hosted app uses a D1 binding named `DB` so both players see the same room. Rooms close after two hours of inactivity.
