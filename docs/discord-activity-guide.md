# RoundPong on Discord: step-by-step guide (Discord Activity)

Goal: players open RoundPong inside a Discord voice or text channel. The room is
created automatically from the Discord activity instance, and the player name
comes from Discord. The player does not type a name or a room code.

This guide follows Option A from `roadmap.md`. Each phase ends with a checkpoint
you can test before moving on. Do the phases in order. Do not start the next
phase until the checkpoint of the current one passes.

## How it works (one picture)

```
Discord client
  └─ iframe: https://<client id>.discordsays.com/     (our client build)
       ├─ fetch  /api/token   → Discord proxy → our server: exchange code, get user
       ├─ fetch  /api/ws-info?  (optional)       → our server
       └─ WebSocket wss://<client id>.discordsays.com/ws → Discord proxy → our server
```

- Discord runs the game page in a sandboxed iframe. Every network request goes
  through the Discord proxy. A request to a path that is not in the URL mappings
  fails with `blocked:csp`.
- The proxy supports WebSockets. It does not support WebRTC (RoundPong does not
  use WebRTC).
- The server keeps its `ws` WebSocket server and gains an HTTP side: static
  client files, `POST /api/token` and the WebSocket upgrade on `/ws`. One process,
  one public HTTPS host, simpler URL mappings.
- The Discord endpoint `https://discord.com/api/` is allowed by the proxy without
  a mapping, but the token exchange still runs on our server to keep the client
  secret out of the browser.

## What changes in the project

| File | Change |
| --- | --- |
| `shared/protocol.ts` | Add `enterRoom` (session token + Discord instance ID). Remove `createRoom` / `joinRoom` by name later. |
| `server/index.ts` | HTTP server + static files + `/api/token` + WebSocket on `/ws`; session map; rooms keyed by Discord instance ID; host = first human player. |
| `src/main.ts` | Discord SDK detection, `authorize`, token fetch, send `enterRoom`; keep browser mode for local testing. |
| `package.json` | Add `@discord/embedded-app-sdk`; no new server dependencies needed (`node:http` is built in). |
| Discord Developer Portal | Create the app, enable Activities, URL mappings, OAuth2 redirect. |
| `.env` (not committed) | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` (server) and `VITE_DISCORD_CLIENT_ID` (client build). |

## Phase 0: Prerequisites (about 15 minutes)

1. Install Discord on desktop, or use the web app.
2. Turn on Developer Mode: **User Settings → Advanced → Developer Mode**.
3. Create a private Discord server for tests, and join a voice channel in it.
4. Create the Discord app:
   - Open https://discord.com/developers/applications and click **New Application**.
   - Name it `RoundPong` and accept the terms.
   - On **General Information**, copy the **Application ID**. This is the Client ID.
   - On **OAuth2**, copy the **Client Secret**. Treat it like a password.
   - On **OAuth2 → Redirects**, add `https://127.0.0.1` and save.
   - On **Installation**, enable **Guild Install** and **User Install**.
   - On **Activities → Settings**, turn on **Enable Activities**. Keep the
     desktop, web and mobile platforms that you want to support.
5. Create a local `.env` file in the project root (already in `.gitignore`):

   ```sh
   DISCORD_CLIENT_ID=your_application_id
   DISCORD_CLIENT_SECRET=your_client_secret
   VITE_DISCORD_CLIENT_ID=your_application_id
   ```

6. Commit the current state before the changes. A backup tag already exists:
   `backup-2026-12-26-zonas`.

**Checkpoint 0:** you have the Application ID, the Client Secret and the `.env`
filled. Nothing secret is in git (`git status` shows no `.env`).

## Phase 1: One server for HTTP and WebSockets

Today the server only speaks WebSocket on port 3000, and Vite serves the client.
In Discord there is one proxy target, so the Node server must do both.

1. In `server/index.ts`, create an `http.Server`:
   - `GET /health` returns `200 ok` (for hosting checks).
   - `GET /*` serves the built client from `dist/` (with `text/html` for `/`,
     `text/css`, `application/javascript`, and a 404 for unknown files).
   - `POST /api/token` is added in Phase 2.
   - Attach `new WebSocketServer({ server, path: '/ws' })` to the HTTP server.
     Keep the same port from `ROUNDPONG_PORT` (add `PORT` as an alias, because
     most hosts set `PORT`).
2. Keep a single `upgrade` path for `/ws`. Reject other paths.
3. In the client (`src/main.ts`), build the WebSocket URL in this order:
   - `VITE_WS_URL` if it is set (local dev and tests);
   - if the page is inside Discord (`location.hostname` ends with
     `.discordsays.com`), use `wss://${location.host}/ws`;
   - otherwise use the current behaviour: `ws://<hostname>:3000`.
4. In `src/main.ts`, use `fetch('/api/token', ...)` (relative path). Relative
   paths work in the browser through the Vite dev proxy and in Discord through
   the URL mapping.
5. In `vite.config.ts`, add a dev proxy for `/api` to `http://127.0.0.1:3000`
   so local browser tests keep working.
6. For local development inside Discord later, Vite serves the client on 5173
   and the Node server on 3000. Two tunnels or one tunnel that forwards `/api`
   and `/ws` to 3000 and `/` to 5173 are both fine. For production, the Node
   server on one host serves everything.

**Checkpoint 1:** `npm run build` passes, `npm run server:start` serves
`http://127.0.0.1:3000/` with the game page, `/health` answers, and the game
still works in a browser tab on `http://127.0.0.1:5173` with two tabs (create
room, join by code, play).

## Phase 2: Discord login on the server

1. Add `POST /api/token` in `server/index.ts`:
   - Read `{ code }` from the JSON body. Reject a missing or long body (limit
     about 4 KB).
   - Call `POST https://discord.com/api/oauth2/token` with
     `Content-Type: application/x-www-form-urlencoded` and the fields
     `client_id`, `client_secret`, `grant_type=authorization_code`, `code`.
   - If Discord returns an error, answer `401` and log the status only (never
     log the secret or the code).
   - With the `access_token`, call `GET https://discord.com/api/users/@me` with
     `Authorization: Bearer <access_token>`.
   - Build the display name: `global_name ?? username`, cut to 20 characters.
   - Do not send the Discord `access_token` to the browser. Create a random
     session token (`randomUUID()`), store
     `sessions.set(token, { userId, name, expiresAt })` with a 5 minute life,
     delete it on first use or when it expires, and return `{ token }`.
   - Add a small per-IP limit on `/api/token` (for example 10 requests per
     minute) so the endpoint cannot be abused.
2. Add a session cleanup timer (or clean on each request/connection) so the map
   does not grow.
3. Add `GET /api/me` later only if the browser needs the name. The WebSocket
   room view already carries player names.

**Checkpoint 2:** with the server running, `curl -X POST
http://127.0.0.1:3000/api/token -H "Content-Type: application/json" -d
'{"code":"bad"}'` answers `401`. A real code is tested in Phase 5 inside
Discord.

## Phase 3: Embedded App SDK on the client

1. Install the SDK: `npm install @discord/embedded-app-sdk`.
2. Add a small module `src/discord.ts` with
   `connectDiscord(): Promise<{ token: string; name: string; instanceId: string } | null>`:
   - Return `null` when `VITE_DISCORD_CLIENT_ID` is not set (plain browser mode).
   - Create `new DiscordSDK(clientId)` and wait for `ready()` with a timeout of
     about 3 seconds. If it does not answer, return `null` (the page is open in a
     normal browser, not in Discord).
   - Call `commands.authorize({ client_id, response_type: 'code', state: '',
     prompt: 'none', scope: ['identify'] })` and take `code`.
   - `POST /api/token` with `{ code }` and take the session `token`.
   - Return `instanceId` from `discordSdk.instanceId`, and the name from the
     server. `authorize` alone does not give the user; the server names the
     player.
3. In `src/main.ts`:
   - On start, call `connectDiscord()`.
   - In Discord mode: hide the name input and the room code input; show the
     player's Discord name as read-only text; connect the WebSocket and send
     `enterRoom` with `{ token, instanceId }`.
   - In browser mode: keep the current menu, name field and room codes
     unchanged. This keeps local test and the website working.
4. Show clear messages for the failure cases: login cancelled, token rejected,
   room full, connection lost.

**Checkpoint 3:** in a normal browser tab (`http://127.0.0.1:5173`) the place is
the same as before; no SDK error appears in the console. Inside Discord it is
checked in Phase 5.

## Phase 4: Rooms by Discord activity instance

1. In `shared/protocol.ts`, add:
   - `ClientMessage`: `{ type: 'enterRoom'; token: string; instanceId: string }`.
   - `ServerMessage`: keep `joined` and `room`.
   - Keep `createRoom` / `joinRoom` while the browser mode still exists. Remove
     them only if you also remove the browser lobby.
2. In `server/index.ts`:
   - On `enterRoom`: check the session token (exists, not expired), delete it,
     and reject the message with an error if it is bad.
   - Sanitize `instanceId` (letters, digits, dashes, length 1 to 100).
   - Keep `roomsByInstance: Map<string, Room>`. Find the room for the instance
     or create it. Reuse the existing `Room` struct, `code` stays only for the
     browser mode and logs.
   - Capacity stays 4 human players. If the room is full, send an error and
     close the socket without closing the room.
   - Host is the first human player in the room. If the host leaves, the next
     human becomes host (same rule as today).
   - The player ID is the Discord user ID, not a random UUID, so a player who
     reconnects quickly keeps the same place in the split. Store `userId` on
     `Player` and use `userId` for lookups.
   - Two players with the same display name are fine: `id` separates them.
4. Cleanup: when the last human leaves a room, delete it from `rooms` and
   `roomsByInstance`.
5. Keep the room code path for browser mode. Do not block on it.

**Checkpoint 4:** `npm run typecheck` and `npm run test:sim` pass. In browser
mode the old menu still works (no regression).

## Phase 5: Host with HTTPS and connect Discord

The Activity URL must be public and HTTPS. One host is enough: the Node server
serves the built client and the WebSocket.

1. Deploy the Node server to a host that keeps a process running. Free options
   and their limits are listed in `roadmap.md` (section "Free hosting options").
   Short list: Render free web service (no card, sleeps when idle), Northflank
   Sandbox (always on, card needed), Oracle Cloud Always Free VM with Caddy.
   Build the client first with the Discord client ID in the environment, or build
   inside the host: `npm run build`.
2. Set these environment variables on the host:
   - `DISCORD_CLIENT_ID`
   - `DISCORD_CLIENT_SECRET`
   - `PORT` (set by most hosts; the server reads `PORT` or `ROUNDPONG_PORT`)
   - `VITE_DISCORD_CLIENT_ID` at build time
3. Note the public host, for example `roundpong.example.com`.
4. In the Developer Portal, open **Activities → URL Mappings** and add, in this
   order (the root `/` mapping goes last):

   | Prefix | Target |
   | --- | --- |
   | `/api` | `roundpong.example.com` |
   | `/ws` | `roundpong.example.com` |
   | `/` | `roundpong.example.com` |

   Targets have no `https://` and no `wss://`.
5. Check that the app opens:
   - In Discord, join the test voice channel, open the App Launcher and pick
     RoundPong. If it is not in the list, search for the name.
   - For a quick local test before deploying: run the client and the server
     locally, open one tunnel to the server for `/api` and `/ws`, and map `/` to
     a tunnel of the client. The URL mapping target is the tunnel host.

**Checkpoint 5:** the game loads inside Discord, the Discord name appears as
read-only text, and the lobby appears without typing a name or code.

## Phase 6: Test inside Discord

Do these checks with two accounts (one on the desktop app, one on the phone or
the web app):

1. Both join the same voice channel and open RoundPong. Both see the same room
   and the same players, with no room code.
2. Names: the Discord display name appears for each player. Two players with
   the same name are allowed.
3. Host: the first player in the room is the host and has the **Start match**
   button. If the host leaves, the next player becomes host.
4. A full room: a fifth player gets a clear "room full" message.
5. Play a short match: movement, special balls, speed zones and scoring work
   with low latency. Watch the console for `blocked:csp` errors; any blocked
   path means a missing URL mapping.
6. Leave the activity in one client. The room keeps the other players; a
   disconnect during a match returns the room to the lobby (current rule).
7. Close the activity for every player, then open it again: a new instance and
   a new empty room appear.
8. Speed through the Discord proxy: the server sends 60 state updates per
   second. If the game feels slow inside Discord, send states at 30 per second
   inside Discord mode and measure again. Do not change it without a
   measurement.

**Checkpoint 6:** all checks pass. Take a screenshot of two players in the same
room inside Discord.

## Phase 7: Publish (after the tests pass)

1. Add an **Entry Point command** in the portal so the Activity can be launched
   from the App Launcher and the server list. Test it before publishing.
2. Optional but recommended: verify sessions on the server. Either turn on
   **Proxy authentication** in Activities settings and check the
   `X-Signature-Ed25519` headers, or call
   `GET https://discord.com/api/applications/<app id>/activity-instances/<instance id>`
   with the bot token to confirm the player is in a real instance. Until then,
   the server trusts the client's `instanceId` for room placement only; the
   player name comes from the server's OAuth2 call.
3. Publish the app in the Developer Portal. Wait for Discord's review if it is
   required for the scopes in use (`identify` only is the smallest set).
4. Test mobile: the canvas has touch controls (press and drag on the court).
   Check the layout in portrait and landscape inside the Discord mobile app.
5. Later ideas, not part of this guide: reconnection after a dropped
   connection, changing the room when the voice channel changes
   (`channelId` changes), and a text-channel entry point that posts an invite.

## Risks and limits

- **Proxy latency**: every WebSocket message goes through the Discord proxy.
  Pong needs low latency. Measure inside Discord before tuning.
- **CSP**: only mapped paths work. Any library that calls an external host
  needs a mapping or `patchUrlMappings`.
- **No WebRTC**: not used, no impact.
- **Mobile screen size**: the iframe can be small. The court already scales to
  the canvas; check the lobby fits.
- **Trust**: the `instanceId` and `channelId` come from the client. Use them to
  pick a room, never to grant rights. Names and user IDs come from the server's
  Discord API call.
- **Secrets**: `DISCORD_CLIENT_SECRET` stays on the server and in host
  environment variables. Never put it in client code or commits.

## Quick reference

- Developer Portal: https://discord.com/developers/applications
- Create an app: https://discord.com/developers/applications?new_application=true
- SDK: `npm install @discord/embedded-app-sdk`
- Token exchange: `POST https://discord.com/api/oauth2/token`
- Current user: `GET https://discord.com/api/users/@me`
- Proxy origin inside Discord: `https://<client id>.discordsays.com`
