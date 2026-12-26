# RoundPong roadmap

## Done (first version)

- Authoritative WebSocket server, 60 Hz simulation, 60 Hz state updates.
- Rooms by 4-character code, capacity 4, username only, host starts the match.
- Free groups, free paddle movement in columns 5 px apart, random responder with ball colour (1v1, 2v2, 1v3), best of 5 sets to 5 points.
- Ball serves automatically about 1 second after a point, toward the side that lost the point.
- Pending manual check: full match in two browser tabs, 2v2 / 1v3 columns, and the responder highlight.

## Next: Discord integration

Goal: rooms are created automatically and the player name comes from Discord.

No third-party service does this for us; the integration uses the Discord API directly.

### Option A (recommended): Discord Activity

An Activity is a web page that runs inside Discord in a sandboxed iframe. It can be
launched from a voice or text channel. It solves both goals.

**Automatic rooms**
- The Discord voice channel is the room. The Embedded App SDK gives the channel ID.
- The server keeps a map `channelId -> room` instead of the random 4-character code.
- Everyone who opens the game in that channel joins the same room. No code to type.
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
| `shared/protocol.ts` | Replace `createRoom` / `joinRoom` with `enterRoom` (Discord code + channel ID). The name never comes from the client. |
| `server/index.ts` | HTTP endpoint to exchange the code and read the name; `channelId -> room` map; host = first player. |
| `src/main.ts` | Remove the name and code menu; join the channel room on open. Add `@discord/embedded-app-sdk`. |
| Discord Developer Portal | Create the app, enable Activities, add URL mappings: `/` to the client host, `/ws` to the WebSocket server. |

**Requirements and limits**
- Client and server must be public with HTTPS. Activities are sandboxed: the WebSocket
  only reaches the server through the Discord proxy, using the `/ws` URL mapping.
- Keyboard only today. Mobile Discord players cannot play until touch controls are added.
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

## Later

- Publish the client on AWS Amplify Hosting and the server on a long-running host.
- Touch controls for mobile.
- Netcode: prediction, interpolation, reconciliation, reconnection.
