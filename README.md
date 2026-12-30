# Side by Side

A browser game room for two people. Use **Pick a game** to open the game picker, or **Create a room** to share the invite first. Either player can pick a game in the room or use **Change game** to start a different one. Seats are remembered when a player reloads their tab.

The optional **Prompts** menu applies across games. Either player can pick a built-in deck or enter up to 12 custom questions, choose when they appear, and skip a question. Custom questions are shared in the room. Answers are spoken by the players.

## Run locally

Use Node.js 22.13 or newer. Run `npm start` and open `http://localhost:3000`. Set `PORT` to override the port. Local rooms are stored in memory and clear when the server stops.

## Build for Codex Sites

Run `npm ci` and `npm run build`. The `dist/` directory contains the Worker, hosting manifest, and SQLite migrations. The hosted app uses a D1 binding named `DB` so both players see the same room. Rooms close after two hours of inactivity.
