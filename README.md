# Between Turns

A browser game room for two people. Use **Create a room** to share the invite first, or **Pick a game** to open the game picker. Either player can pick a game in the room or use **Change game** to start a different one. Seats are remembered when a player reloads their tab.

Once you pick a game, open **How to play** below its title to see the goal, what to do, and how the game ends. Each player can read the guide independently. Switching games closes the guide and loads the new instructions.

Use **Set up prompts** in the room lobby or **Conversation prompts** during a game. Either player can preview a built-in deck or enter up to 12 custom questions and choose when they appear. Save named custom decks in your browser to reuse them in other rooms. Applying a deck shares its questions with the current room. Answer out loud or skip a question.

Under **Custom prompts**, use **Export decks** to download saved deck names and questions as a JSON file. In another browser, use **Import decks** to add the file to that browser’s library. Import keeps the saved decks that are already there.

## Run locally

Use Node.js 22.13 or newer. Run `npm start` and open `http://localhost:3000`. Set `PORT` to override the port. Local rooms are stored in memory and clear when the server stops.

## Build for Codex Sites

Run `npm ci` and `npm run build`. The `dist/` directory contains the Worker, hosting manifest, and SQLite migrations. The hosted app uses a D1 binding named `DB` so both players see the same room. Rooms close after two hours of inactivity.
