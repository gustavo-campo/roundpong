# RoundPong roadmap

## Done (first version)

- Authoritative WebSocket server, 60 Hz simulation, 30 Hz state updates.
- Rooms by 4-character code, no fixed player limit (host adds 0 to 8 bots), username only, host starts the match and can rematch at match end with the same sides. Local Single Player mode and an open-rooms browser in the menu.
- Free groups with manual lobby side changes (players move themselves; the host can move anyone and remove a specific bot; newcomers and new bots default to the smaller side), free paddle movement in columns 5 px apart, random responder with ball colour (1v1, 2v2, 1v3), universal and special balls (demon, ice, mirror), speed zones with FAST ZONE / SLOW ZONE words, best of 5 sets to 5 points. Each paddle also has 3 energy points for the whole match (top-bar dots, linear shrinking, loss on its own missed ball or a demon touch, universal-ball recovery for compatible living paddles, elimination at 0, and an immediate match win when a side has no living paddles left).
- Ball serves automatically about 1 second after a point, toward the side that lost the point.
- Fullscreen game layout (floating score bar with energy dots, score pops, WIN/GAME OVER result notices plus smaller per-player elimination notices (the eliminated player alone gets the main GAME OVER with Keep watching/Back to lobby choices), visible host Rematch/Back to lobby actions at match end, gear menu), Press Start 2P display type, WebGL post-processing preset, synthesized sound effects (including energy loss/recovery), and own-paddle prediction with interpolation. The menu username input starts focused, is kept in uppercase, and its on-screen keyboard includes Ñ with no surrounding box.
- Still to check manually in a few combinations: crowded paddle columns, narrow/portrait screens, and muted/offline font fallback.

## Next: Discord integration

Goal: rooms are created automatically and the player name comes from Discord.

No third-party service does this for us; the integration uses the Discord API directly.

### Option A (recommended): Discord Activity

An Activity is a web page that runs inside Discord in a sandboxed iframe. It can be
launched from a voice or text channel. It solves both goals.

**Automatic rooms**
- The Discord activity instance is the room. The Embedded App SDK gives the
  `instanceId`: it is the same for all players who open the activity together,
  and it changes when all players close it.
- The server keeps a map `instanceId -> room` instead of the random 4-character code.
- Everyone who opens the game in that instance joins the same room. No code to type.
- The first player in the room is the host. The 4-player limit stays.

**Discord username**
- The client asks for the `identify` permission through the Embedded App SDK.
- Discord returns a one-time code. The client sends it to our server.
- The server exchanges the code at `https://discord.com/api/oauth2/token` with the app
  secret, then calls `GET https://discord.com/api/users/@me`.
- The server gets the Discord `id` and the name (`username` or display name `global_name`).
- The name field and the duplicate-name check are removed. The `id` separates players
  with the same display name.

**Changes per file**

| File | Change |
| --- | --- |
| `shared/protocol.ts` | Add `enterRoom` (session token + Discord instance ID). Keep `createRoom` / `joinRoom` for browser mode. The name never comes from the client. |
| `server/index.ts` | One HTTP + WebSocket server: serve the built client, `POST /api/token` to exchange the code and read the name, WebSocket on `/ws`; `instanceId -> room` map; host = first player. |
| `src/main.ts` | Remove the name and code menu; join the channel room on open. Add `@discord/embedded-app-sdk`. |
| Discord Developer Portal | Create the app, enable Activities, add URL mappings: `/` to the client host, `/ws` to the WebSocket server. |

**Requirements and limits**
- Client and server must be public with HTTPS. One host is enough: the Node server
  serves the client and the WebSocket. Activities are sandboxed: the WebSocket only
  reaches the server through the Discord proxy, using the `/ws` URL mapping.
- The Discord access token stays on the server. The browser gets a short random
  session token that works once and expires in 5 minutes.
- Browser mode stays when the page is not inside Discord, so local tests and the
  website keep working.
- Touch controls already exist. Check the layout on the Discord mobile app.
- Register the app at https://discord.com/developers/applications.

### Option B: bot + normal website

- Keep the website as it is. A bot command `/pong` creates a room and posts the link.
- The name comes from "Login with Discord" (OAuth2 code flow, scope `identify`,
  same `/users/@me` call).
- Needs a bot connected to the server and an invite. The game opens in a browser tab.
- More parts than Option A and it stays outside Discord.

### Decision

Start with Option A. First step: register the app in the Developer Portal and host the
server with HTTPS.

Step-by-step plan with checkpoints: `docs/discord-activity-guide.md`.

### Free hosting options

Checked in December 2026. Prices and limits change often: read the host page before
you commit. For the Discord Activity, one host runs the client and the server
(Phase 1 of the guide), so the single-server options come first.

**Single server (client + WebSocket): best for Discord**

| Host | Free plan | Always on? | Card? | Notes |
| --- | --- | --- | --- | --- |
| Render (web service) | 750 hours a month, 512 MB | No: sleeps after 15 min without HTTP or WebSocket traffic, wakes in about 1 min | No | Easiest start. HTTPS and WSS included. WebSocket messages keep it awake. One service uses almost all 750 hours if pinged all month. |
| Northflank (Sandbox) | 2 services, about $20 of resources a month | Yes, no sleep | Yes | Best free plan that stays on. Runs the Node process as is. |
| Railway (Free) | $5 of usage a month | Sleeps after 5 to 10 min without outbound traffic | No | Simple deploy. Services stop when the $5 is used up. |
| Fly.io | $5 of usage a month | Yes | Yes | Small machine (256 MB) costs about $2.19 a month, so the credit covers it. |
| Oracle Cloud Always Free (ARM VM) | 2 OCPU, 12 GB RAM, 10 TB outbound a month | Yes | Yes, plus phone | Full control, no sleep. You run the OS and Caddy for HTTPS. Idle VMs can be reclaimed; ARM capacity is often full. |
| Cloudflare Workers + Durable Objects | 100,000 requests a day, 13,000 GB-s a day | Yes, with WebSocket hibernation | No | Good for lasting low traffic, but the server code must be rewritten for Workers (`ws` does not run there). Not for Phase 1. |

Not free for new accounts: Koyeb (needs the paid Pro plan), Hugging Face Docker
Spaces (need PRO), Heroku (no free plan).

**Static site only (browser version, separate from the server)**

| Host | Free plan | Notes |
| --- | --- | --- |
| Cloudflare Pages | Unlimited static traffic, 500 builds a month, 100 custom domains | Best free static host. No personal-use rule. |
| GitHub Pages | 100 GB a month (soft), 1 GB site | Public repos only. Not for commercial use. |
| Vercel (Hobby) | 100 GB a month | Personal, non-commercial use only. |
| Netlify (Free) | 300 credits a month (about 15 GB or 20 deploys) | Custom domain and HTTPS included. |
| AWS Amplify Hosting | 12 months of the AWS Free Tier (1,000 build minutes, 15 GB transfer a month) | Ends after 12 months. Good only if you already use AWS. |

**Domains and tunnels**
- Each free host gives a free HTTPS subdomain (`*.onrender.com`, `*.northflank.app`,
  `*.pages.dev`, `*.fly.dev`, and so on). The Discord Activity URL must be HTTPS, so
  a host subdomain is enough to start.
- A custom domain costs money (about $10 a year). Cloudflare sells them at cost.
- For local tests inside Discord, a free tunnel works: Cloudflare quick tunnel
  (`cloudflared tunnel --url http://127.0.0.1:3000`) gives a temporary HTTPS address.
  The address changes each time it starts.

**Suggested choice**
1. First test: Render free web service. No card, one host for client and server.
2. Always-on free server: Northflank Sandbox (needs a card).
3. Full control: Oracle Cloud Always Free ARM VM with Caddy.


### Status of the guide

- [ ] Phase 0: Discord app, `.env`, prerequisites
- [x] Phase 1: one Node server for HTTP, static client and WebSocket on `/ws`
- [ ] Phase 2: `POST /api/token` on the server (code exchange, `/users/@me`, session)
- [ ] Phase 3: Embedded App SDK on the client (browser mode kept)
- [ ] Phase 4: rooms by Discord activity instance, no name or code typed
- [ ] Phase 5: HTTPS host and URL mappings in the portal
- [ ] Phase 6: test inside Discord with two accounts
- [ ] Phase 7: publish (entry point command, session checks, mobile check)

## Later

- Publish the browser version (client on Cloudflare Pages or another static host, server on a single-server host).
- Touch controls: already done on the canvas; check the layout inside the Discord mobile app.
- Netcode: own-paddle prediction, interpolation and reconciliation are done; reconnection remains.
- Optional: move the server to Cloudflare Workers + Durable Objects if traffic stays low and always-on time matters.
