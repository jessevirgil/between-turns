# Room data and retention

For the separate development environment, see [Vercel and Neon test data](VERCEL.md#test-data). The hosting details below apply to the live ChatGPT Site.

Engineering notes for the current prototype, reviewed December 31, 2026. These describe application behavior. Hosting retention, backup policies and clinical suitability still require separate review. Use synthetic examples for testing.

The public prototype runs on ChatGPT Sites. Sites reports Cloudflare as the underlying hosting provider. The application uses the hosted D1 database binding for rooms and creation counters, serves its own fonts and scripts, and has no external monitoring SDK. No independent DNS service or backup policy is configured in this repository.

## What the app handles

| Data | Where it goes | When it clears |
| --- | --- | --- |
| Room invitation | New links carry a random room ID after `/room#`. Browsers omit the fragment from the navigation request. The app sends the ID in the `X-Room-Id` header on same-origin game requests. Older `/room/<id>` links and API paths remain compatible and can appear in access logs. | End or expiry revokes access. On confirmed closure the current tab replaces the invite with `/room#closed`. Previously copied links, messages, screenshots and browser history can outlive a room. |
| Two seats | The database keeps a random seat token, last-seen time and an optional room-specific recovery key per seat. Each person receives their own token on join. The host is the original seat. The link alone cannot take over a claimed seat. | The room row includes both seats. Closing the room revokes both. |
| Browser recovery | A random browser secret in local storage derives a different recovery key for each room. The secret stays on the device. A tab keeps a seat token in session storage or its history state when session storage is blocked. | A recoverable tab discards its temporary token on page exit. A tab that learns the room has closed removes its token and clears the game, dialogs, invitation and unsaved drafts. The browser secret remains until site data is cleared. It contains no list of visits. |
| Shared play | A single database row holds the current game, turn, positions, hidden hands or choices, recent move, timestamps and revision counters needed for live play. Some games require typed suggestions, guesses, drawings or labels. Individual views limit hidden information, including another player’s vote or hand. | Restart replaces the current round. Switching games drops that round except for Build a World and Vision Board layouts and Prompt Wheel labels. Those stay in the same room for reuse. End or expiry covers all of them. |
| Conversation prompts | Built-in deck timing and the visible question sync through the room. The host explicitly selects a single custom question. The guest receives just the current question, can hide it for both, and cannot configure prompts. No conversation answer field, call audio or video is collected by the app. | Hiding, replacing or switching off a prompt removes the displayed text from current room state. A successful authenticated read or update removes an older version’s full deck from that room. Earlier deliveries or external copies cannot be recalled. |
| Personal deck library | Only opening the host’s editor loads saved decks. Unshared drafts stay in the host tab. Saving and importing use this browser profile’s local storage. Export creates a file chosen by the user. | A saved deck lasts until deleted or site data is cleared. Anyone using that browser profile can access saved decks. Downloads are controlled separately by the user. |
| Creation throttling | A one-minute counter stores a hash of the edge-supplied address and minute boundary, the count and expiry. The application database has no raw IP field. Treat hashes as potentially identifiable. The host still processes connection metadata. | Each counter stops applying at the next minute boundary. Physical removal follows the cleanup process below. |

There is no account directory, visit log, profile, patient name field, recording, session replay, advertising or billing integration in the current app. A person can still put sensitive information into a drawing, a game entry or a custom question. The app asks both players to leave names and private details out.

## How rooms close

- **End room** requires the host token. Confirming deletes the entire active row. A concurrent update cannot insert a replacement row. Connected tabs clear their screens when they receive the closure. A disconnected device cannot receive a remote wipe. On local timeout it clears the board and checks whether the room is still available.
- **Idle timeout** starts at creation and runs for two hours from the latest accepted play, new round, actual game change, prompt action or host extension. Joining, returning, failed moves, automatic tile changes and presence checks do not extend it. The last ten minutes display a warning. The four-hour cap is fixed at creation. For a pre-update room with no creation time, the app uses the last recorded activity inferred from the existing idle deadline as the starting point for its cap.
- **Expiry and storage cleanup** are separate. Requests for an expired room reject access and delete that row. Other visits trigger opportunistic cleanup, typically at most once per minute per Worker instance. Each batch deletes up to 100 expired rooms and 100 expired counters. Backlog or failure allows another attempt after one second of incoming traffic.
- **Zero-traffic cleanup** runs every minute in the local server. The deployed Worker exposes an internal `scheduled` handler with up to ten bounded batches per invocation. It reports a generic error on failure and a warning at the batch limit. There is no public purge route. The current Sites setup has no verified recurring trigger. With no requests, stale rows can remain. Do not promise a maximum deletion delay.
- **Logs** use fixed messages for application errors and cleanup failures. Responses disable caching and referring URLs. All app assets are local. The app requests no camera or microphone access. Provider logs, network metadata, database recovery copies and browser history are outside the app’s deletion path.

## Checks before wider use

| Area | Evidence still needed |
| --- | --- |
| ChatGPT Sites, edge and DNS | Confirm which parties receive IP addresses, routes, headers, bodies and error details. Document subprocessors, access controls, regions, retention and deletion settings. Ensure old paths and room headers are redacted. |
| Hosted D1 database and recovery copies | Obtain the backup and point-in-time recovery windows, support access controls and deletion behavior. Check that restoring a backup cannot reopen closed rooms. Verify expired records are purged before allowing traffic after a restore. |
| Unattended cleanup and monitoring | Confirm a supported private trigger with retries. In an isolated environment create synthetic expired and active rows in both tables. Stop page traffic, run the trigger, check only aggregate counts, verify failure reporting and recovery, and measure the actual delay under backlog. Repeat on the intended host before promising a deadline. |
| Legal and operational review | Ask a qualified adviser to assess launch locations, intended ages, HIPAA applicability, vendor agreements including BAAs where required, COPPA and parental consent, state laws, retention, support access and incident procedures. Review drawings, free text, recovery identifiers and hosting logs explicitly. |
| Future accounts and payment providers | Review each vendor before integration. Keep therapist identity and billing records separate from room state. Keep patient identifiers, room IDs, game content and session times out of those systems. |

## How to verify a release

Run `npm run verify` for the in-memory database, independent simulated tabs, and the built Worker with a synthetic room. Before broader use, repeat the checks in separate real browser profiles on desktop and a phone.

1. Start a room, open the invitation in the other profile and confirm no seat is claimed until the guest joins. Verify that reopening the original link in each browser returns to the right seat.
2. Enter two unique test phrases as custom prompts. Show one, switch games, rejoin and hide the prompt. Inspect requests, responses and the guest page. The unchosen phrase must stay on the host’s device. Check that built-in automatic prompts still work.
3. Cancel **End room**, then confirm it with the guest offline. Try the old link, an old seat token and a delayed move. The old room must stay inaccessible. Reconnect the guest and verify the board clears. Check that only intentionally saved decks carry over into a fresh room.
4. Verify ten-minute warnings, the host extension, both timeout limits and error handling. Check logs with synthetic markers only. Keep provider-level checks separate from application test results.
