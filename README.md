# Side by Side

A browser game room for two people. Create a room, copy the invite, and open the link in another browser or device to take the second seat. Either player can choose the first game or use **Change game** to start a different game in the same room. You can also pick a game directly from the home page to start a room with that game. Seats are remembered when a player reloads their tab.

## Run locally

Use Node.js 22.13 or newer. Run `npm start` and open `http://localhost:3000`. Set `PORT` to override the port. Local rooms are stored in memory and clear when the server stops.

## Build for Codex Sites

Run `npm ci` and `npm run build`. The `dist/` directory contains the Worker, hosting manifest, and SQLite migrations. The hosted app uses a D1 binding named `DB` so both players see the same room. Rooms close after two hours of inactivity.
