# Deploying Between Turns

The two projects use the same Vercel Pro workspace and separate Neon Free projects in AWS US East (N. Virginia). Both stable addresses use Vercel's Production target. A deployment to one project does not update the other. Neither project automatically deploys Git pushes.

| Purpose | Vercel and Neon project | Address | Neon branch | Database and schema |
| --- | --- | --- | --- | --- |
| Live | `between-turns` | [betweenturns.vercel.app](https://betweenturns.vercel.app/) | `production` | `between_turns` |
| Testing | `between-turns-dev` | [between-turns-dev.vercel.app](https://between-turns-dev.vercel.app/) | `development` | `between_turns_dev` |

## Configuration

- Production has `BETWEEN_TURNS_ENV=production`. Development defaults to `development`. These select the page treatment and the exact database and schema the app accepts. The test banner and noindex headers do not restrict access. Use invented examples for testing.
- Each project has a different sensitive, server-only `DATABASE_URL` scoped to its Production target. Use the pooled TLS connection from Neon **Connect** for the role `between_turns_app` in the matching project. No database owner credential belongs in Vercel. Never paste a connection string into source, chat or a command line.
- The database owner applied the initial schema separately. `vercel/schema.sql` targets production. `schemaSql` in `vercel/environment.mjs` selects the development names for local tests. Use an isolated environment for future migrations. The hosted build reads `vercel/check-access.sql` using the app login. It checks schema usage and SELECT, INSERT, UPDATE and DELETE on both tables, and rejects database or application schema creation privileges.
- Vercel serves only the files listed in `assets.mjs` from `public-vercel/` plus two Node.js functions under `api/`. No Sites binding, migrations or private environment files belong in the public output.
- Vercel Pro usage shares the team's allowances and can incur overages. Neon Free has usage limits. Keep project usage and the separate privacy review in mind before expanding access.

## Releasing changes

Use Node.js 24 and the Vercel CLI. Check the Git revision, team and project before each release. A separate working directory per project helps prevent deploying to the wrong address. Use the development project for the first deployment and verification. Promote tested source to `main` for the live release.

```sh
git status --short --branch
git rev-parse HEAD
npm ci
npm run verify
BETWEEN_TURNS_ENV=production npm run build
vercel teams list
TEAM='replace-with-the-existing-pro-team-slug'
PROJECT='between-turns-dev'
vercel link --scope "$TEAM" --project "$PROJECT" --yes
vercel project inspect "$PROJECT" --scope "$TEAM"
vercel deploy --prod --scope "$TEAM" --project "$PROJECT"
npm run smoke:vercel -- https://between-turns-dev.vercel.app
```

The smoke command checks for the test banner on both pages before it can create a synthetic room. It exercises two players, moves, switching through every game, a single shared question, rejoining and closure. It never prints invites or player tokens. Use the live project's own working directory, `PROJECT='between-turns'` and the same link, inspect and deploy commands to release the reviewed commit. Preserve the production-scoped environment variables. To roll back a faulty release, restore a known good deployment of the **same** Vercel project. Do not switch the database to the other project.

## Verification

- Verify the production home page has no test banner, the room page is reachable, and the API responds. Check the Vercel deployment's logs for errors without logging private room contents.
- With two independent browser profiles, create a fresh room and follow the invite. The guest must choose **Join room** before taking a seat. Confirm moves sync, changing games keeps the invite, and closing a tab and reopening the invite restores that player's seat.
- With made-up questions, share just one. Only that question should reach the other player. End the room as host and confirm the old link stops working. The app has no clinical privacy certification. See [privacy notes](PRIVACY.md).
- The old ChatGPT address serves only the [move page](retired/). A homepage visit without saved decks continues to Vercel. Old invitations explain how to get a new link. The [deck recovery page](https://between-turns.hometownrival.chatgpt.site/decks) runs in the original browser and downloads a file locally. Old API requests return 410. A release on Vercel does not publish this separate page.

## Local checks

`npm run verify` tests the game engine, simulated browser tabs, assets, local room lifecycle, Vercel build and the separate retirement Worker. It publishes nothing. `npm start` uses in-memory SQLite.

The PostgreSQL integration suite uses a disposable database on a local Unix socket. Set `PGHOST` to the socket directory and set `PGPORT` and `PGUSER` as needed. Run `npm run build && npm run test:postgres` with `BETWEEN_TURNS_ENV` exported for each target. The suite checks permissions inside a rolled-back transaction, creates a uniquely named database, tests both handlers and removes the database. It rejects remote hosts and ignores `DATABASE_URL`.
