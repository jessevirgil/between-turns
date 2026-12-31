# Testing on Vercel and Neon

Use this branch for a personal, non-commercial test with made-up content. Use a separate Vercel Hobby project named `between-turns-dev` and the existing Neon Free project of the same name. The live ChatGPT Site has its own build, database, saved browser data and invites. Leave the Site and its GitHub `main` branch as they are.

## First deployment

Use Node.js 24 and a current Vercel CLI. Sign in with `vercel login` on a trusted computer. Check `vercel teams list --json` and the Vercel dashboard. **Confirm the selected team's plan is Hobby.** Personal profile billing can differ from the team plan. Stop if only Pro, a trial or a paid option is available. Never change an existing team's billing to run this test.

1. Check out the separate branch in a fresh directory. Use an explicit team slug throughout.

   ```sh
   git clone --single-branch --branch vercel-neon-dev https://github.com/jessevirgil/between-turns.git between-turns-dev
   cd between-turns-dev
   npm ci
   npm run verify
   npm run build:vercel
   TEAM='replace-with-your-hobby-team-slug'
   vercel project create between-turns-dev --scope "$TEAM"
   vercel link --project between-turns-dev --scope "$TEAM" --yes
   vercel project inspect --scope "$TEAM"
   ```

   If the name is taken, check ownership before proceeding. Link only the new, empty test project. Leave Git auto-deployment disconnected and use the manual deployment below. This keeps a push to `main` from becoming a Vercel release.

2. In Neon, open the existing `between-turns-dev` project in AWS US East (N. Virginia). Choose **Connect**, branch `development`, database `between_turns_dev` and role `between_turns_app`. Enable connection pooling. This database is already initialized. Skip Marketplace provisioning.

   In the Vercel test project, add the pooled TLS connection string as a sensitive, server-only `DATABASE_URL` in **Settings → Environment Variables**. Select Production for this project only. Vercel calls this target Production because it owns the stable test URL. It is separate from the ChatGPT Site. Keep the database owner's credentials out of Vercel. Never paste the connection string into source code, chat or a shell command.

3. Check the linked team and project once more. Deploy only from this branch and verify the assigned URL.

   ```sh
   git branch --show-current
   vercel project inspect --scope "$TEAM"
   vercel deploy --prod --scope "$TEAM" --project between-turns-dev
   npm run smoke:vercel -- https://YOUR-TEST-ALIAS.vercel.app
   ```

   Use the exact stable `.vercel.app` address shown for the test project. Leave the live domain and DNS untouched. Avoid changing the test hostname during a session because browser recovery is tied to the origin. A public test alias can be visited by anyone with the address. The banner and `noindex` discourage confusion and indexing but don't restrict access.

## Two-player check

The smoke command checks both pages for the test marker before creating a room. It exercises joining, two-player play, all 26 game switches, a shared synthetic prompt, rejoining and host deletion. It does not print invitations, tokens or prompt text.

- Open the test address in two separate browser profiles. Both the homepage and room should say **Test site**.
- Create a room in the first profile. Copy its invite and open it in the second. Confirm the guest chooses **Join room**. Play a turn, switch games and confirm the link stays the same.
- Close the guest tab and reopen the same invite in that profile. Confirm the guest returns to their seat.
- Use two invented questions in the host editor. Share one. Only that question should appear for the guest. End the room as host and verify the old link no longer works.
- To check isolation without sharing real invitations, use an invented ID such as `/room#0123456789abcdef01234567`. A link with the live site's hostname should be refused by **Join a room** on the test site. The live form should likewise reject the test hostname. Do not paste a genuine room ID between environments.

## Test data

- The build copies only files from `assets.mjs` into `public-dev/`. Two Node.js functions under `api/` share the existing game engine. No Site database binding, connection string or migration file goes in the public directory.
- The hosted build runs the read-only `vercel/check-access.sql` check. The app role needs schema usage and SELECT, INSERT, UPDATE and DELETE on both tables. The check rejects schema creation privileges. A missing or invalid Neon URL fails the hosted build. Without a configured database the API returns HTTP 503.
- The initial schema in `vercel/schema.sql` is already applied. For future changes, test the versioned SQL on an isolated branch and apply it separately as the owner through a direct connection. The app never needs migration privileges.
- Use only made-up examples. Keep real clients, exported decks, session details and clinical information out of this environment. The free test setup has no verified clinical privacy or backup guarantees. Provider logs and recovery windows need separate review.
- Invites carry the room ID after `#`. The test build accepts only its own hostname. Each browser profile keeps its own recovery secret and deck library. Use fresh decks and rooms for testing.
- Host closure deletes the room row. Expired links lose access after two idle hours or four hours total. API traffic triggers cleanup. Without traffic, expired rows can remain until the next request. This project has no scheduled job and no claim of immediate removal from backups.
- Keep the stable test URL on its own project. To pause testing, end open rooms and pause that test project only. The ChatGPT Site has no dependency on it.

## Local checks

`npm run verify` tests the original app, builds the Site bundle locally and exercises it with synthetic players. It publishes nothing.

`npm run build:vercel` prepares the test pages. Outside a Vercel deployment this step needs no database credentials. To run the PostgreSQL integration tests, use a disposable local PostgreSQL server with a Unix socket and a local administrator role. Set `PGHOST` to the socket directory, and set `PGPORT` and `PGUSER` if needed. Run `npm run test:postgres` after building the test pages. The suite checks permissions with a temporary role inside a rolled-back transaction, creates a uniquely named database and drops it at the end. It rejects remote hosts and ignores `DATABASE_URL`.

The live Site uses a different path described in [the main README](README.md#build-for-codex-sites). Running `npm start` still uses in-memory SQLite.
