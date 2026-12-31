# RoundPong

A 2D multiplayer web game based on Pong. Players join a room and split into two groups as they want.

## Project definition

- **Game type**: 2D multiplayer web game.
- **Mechanic**: Pong, with two sides (left and right) on a horizontal court.
- **Players per room**: no fixed limit. The host can add 0 to 8 AI players (bots) in the lobby.
- **AI players**: a rudimentary bot controls its paddle. A bot that must respond predicts where the ball will arrive, including wall bounces, and moves toward that point with a small aim error so it can miss. Other bots stay near the centre. New bots join the side with fewer players; in the lobby the host can move any bot to the other side or remove a specific bot with its row's X button, and can also set the total bot count. Bots stay in the room until the last human leaves.
- **Groups**: a player or bot that joins is placed on the side with fewer players. In the lobby, each player can move themselves and the host can move anyone (the moved player goes to the end of the new side and loses ready state); leaving or removing a bot does not reshuffle the remaining players. The mode comes from the group sizes: 1v1, 2v2, 1v3, or any split that fits the room.
- **Paddles**: each player controls one paddle in their own colour. Each paddle moves freely over the full height of the court and accelerates up to its top speed. Paddles on the same side sit in vertical columns, 5 px apart. The paddle that must return a serve gets a little more acceleration and top speed.
- **Energy (lives)**: each paddle starts the match with 3 energy points, shown as three dots beside its name in the top bar. Energy is not restored between sets. Losing one shrinks that paddle linearly (100% → 67% → 33%). A paddle loses energy when its own normal ball gets past it or when it touches the demon ball. Returning the universal ball restores 1 energy to every living paddle on the receiving side whose height is compatible with the impact (up to 3). At 0 energy the paddle is eliminated until the next match: it cannot collide, be chosen as responder or receive bonus energy. If every paddle on a side reaches 0, that side loses the match immediately (the point that caused the last elimination still counts), regardless of the set score. The eliminated player alone gets the main GAME OVER with Keep watching / Back to lobby choices; a non-host who picks Back to lobby waits in the lobby as a spectator while the match continues, while the host and single player return to the lobby by ending the match.
- **Ball colour and responder**: each time the ball crosses the centre line it changes colour and picks a random paddle on the receiving side. Only that paddle can return the ball, and the ball takes that paddle's colour. The same rule applies to the serve.
- **Universal ball**: when the ball crosses the centre line (and on each serve), it can randomly become universal instead of picking a responder. It turns gold and any paddle on the side it enters can return it. This happens about 1 time in 4 crossings, and only when the receiving side has more than one living paddle: in a 1v1 there is no universal ball. Returning it can restore energy (see Energy above).
- **Special balls (demon, ice and mirror)**: every few centre-line crossings (at a random interval of 2 to 6 crossings) the ball becomes a special ball instead of picking a responder. The type is random: demon, ice or mirror. No paddle may return them. If nobody touches them, they bounce off the back wall and come back. When they cross the centre line again, the ball type is decided again. Bots move away from them.
- **Demon ball**: red, with spikes. The paddle that touches it gives the point to the other side and loses 1 energy.
- **Ice ball**: light blue, with spikes. The paddle that touches it freezes for a turn: three ball crossings of the centre line. A frozen paddle cannot move and ignores input.
- **Mirror ball**: purple, with two small arrows (one up, one down). The paddle that touches it gets reversed controls for a turn: three ball crossings of the centre line, or until a point is lost, whichever comes first.
- **Effects and points**: touching the ice or mirror ball does not score and does not cost energy. A lost point resets the freeze and the reversed controls on every paddle, but it does not restore energy. The mirror ball arranges no special effect for bots: a bot with reversed controls sends the opposite input, so it still moves where it wants.
- **Speed zones**: the centre of the court is split into an invisible grid of 4 by 4 cells. The grid starts and ends between the paddle columns, so a zone never touches a paddle. At random intervals one random cell activates, shaded with no border and filled with the words **FAST ZONE** (blue) or **SLOW ZONE** (green) stretched over the whole cell. Entering a blue cell speeds the ball up by 40%; entering a green cell slows it down by 40%. The arrow/word flow direction is fixed when the zone appears: with the incoming ball's travel for boost, against it for slow. Each appearance lasts two centre-line crossings; the zone also fades after the ball enters it, when its safety time cap runs out, or when a point is scored. The zone and the ball speed are part of the shared server state, so every player sees the same zone and the same speed.
- **Match format**: best of 5 sets. Each set is first to 5 points. A side wins the match at 3 sets, or immediately when the opposing side has no living paddles left.
- **Start**: the host (the first player in the room) starts the match. When a match ends, the host gets visible Rematch and Back to lobby actions: Rematch immediately starts a fresh match with the same players, bots and sides (energy restored), while the other players wait for the host.
- **Join**: by room code. Players type a username only (the input starts focused and the name is kept in uppercase); there are no accounts yet.
- **Controls**: one player per screen. Up and Down arrows (or W/S) move your paddle. On a touch screen, press and drag on the court to move the paddle toward your finger.
- **Graphics**: simple vector graphics on Canvas 2D (rectangles, circles, lines), flat colours, one colour per player, with a WebGL post-processing pass on top (see below). Paddles that do not have to respond are dimmed, the responder paddle has an outline, and the ball uses the responder's colour. Each paddle is drawn at its energy-scaled height; eliminated paddles are not drawn. Display type is Press Start 2P (loaded from Google Fonts, monospace fallback); long help text stays in a readable system sans.
- **Language**: all code, interface text and documentation are in English.

## Stack

- **Client**: TypeScript + Vite + Canvas 2D with a WebGL post-processing pass (`src/main.ts`, `src/postfx.ts`), synthesized WebAudio sound effects (`src/sound.ts`).
- **Server**: Node.js + `ws`, authoritative server (`server/`). The server owns the game state.
- **Shared simulation**: TypeScript module used by client and server (`shared/simulation.ts`).
- **Protocol**: message types shared by client and server (`shared/protocol.ts`).
- **Hosting**: one Node server serves the built client from `dist/` and the WebSocket on `/ws` (see `render.yaml` for the Render deployment). See `.agents/skills/deployment-hosting/SKILL.md`.

## How to run

Requirements: Node.js 20 or newer (tested on Node 24) and npm.

```sh
# 1. Install dependencies
npm install

# 2. Start server and client together
npm run dev
```

Or start them in two terminals:

```sh
npm run server   # WebSocket server on ws://127.0.0.1:3000/ws (watches files)
npm run client   # Vite dev server on http://127.0.0.1:5173
```

Open the URL that Vite prints (by default `http://127.0.0.1:5173`; if that port is busy, Vite uses the next free one).

To play with two players on one computer, open the page in two browser tabs. One player creates a room, copies the room code, the other joins with the code. Newcomers are placed on the side with fewer players. In the lobby each player can use the arrow on their row to change side, and the host can move anyone with the arrows or remove a specific AI player with X. The host presses **Start match**.

To test alone, the host sets the number of **AI players** (0 to 8) in the lobby and presses **Set AI players**, then **Start match**. For example, 1 bot gives a 1v1 and 2 bots give a 1v2. In the lobby the host can also move and remove individual bots before starting.

To play from another device on the same network, the client needs the server address. Set `VITE_WS_URL` before starting the client:

```sh
VITE_WS_URL=ws://<server-ip>:3000/ws npm run client
```

### Other commands

```sh
npm run build      # Typecheck and build the client into dist/
npm run preview    # Serve the built client locally
npm run typecheck  # TypeScript check only
npm run test:sim   # Browser-free checks of the shared simulation
```

### Environment variables

| Variable | Where | Default | Purpose |
| --- | --- | --- | --- |
| `ROUNDPONG_PORT` | Server | `3000` | WebSocket server port. |
| `VITE_WS_URL` | Client | Dev: `ws://<hostname>:3000/ws`; production: same-origin `/ws` | WebSocket server URL. Use `wss://` when published. |

## What the first version does

- Server-authoritative simulation at 60 ticks per second, state sent 30 times per second.
- Rooms by 4-character code, no player limit, username only, host start.
- New players and bots default to the side with fewer players; in the lobby anyone can move themselves and the host can move anyone else (appended at the end of the new side), with no reshuffle when someone leaves. Each player has a different paddle colour.
- AI players added by the host in the lobby (0 to 8), with a simple ball-prediction bot; the host can move bots between sides and remove a specific bot from its lobby row. A local Single Player mode runs the same simulation in the browser without a server room, and the menu also lists open rooms.
- Free paddle movement in columns 5 px apart for any split (1v1, 2v2, 1v3, and more). Paddles accelerate up to their top speed, and the paddle that returns a serve gets a movement boost.
- Ball colour change and random responder each time the ball crosses the centre line. A crossing can also make the ball universal (gold); then any paddle on the receiving side can return it. At random intervals a special ball appears: the demon ball (red, with spikes), the ice ball (light blue, with spikes) or the mirror ball (purple, with two arrows). Nobody may return them and they bounce off the back wall. Touching the demon ball loses the point for that paddle; touching the ice ball freezes that paddle for three centre-line crossings; touching the mirror ball reverses that paddle's controls for three centre-line crossings or until a point is lost.
- Speed zones with FAST ZONE / SLOW ZONE words (no border): direction fixed at spawn, two centre-line crossings per appearance, and a 40% speed change when the ball enters the zone.
- Paddle energy/lives: 3 per paddle for the whole match, shown as dots in the top bar, with linear shrinking on loss (own missed ball or demon touch), universal-ball recovery for every living paddle at a compatible height, elimination at 0, and an immediate match win for the side whose opponents have no living paddles left.
- When the ball transforms, a flying label announces it: ICE BALL!, FIRE BALL! (demon), MIRROR BALL! and BONUS BALL! (universal), rising from the bottom centre to the top at 20% opacity.
- Best of 5 sets, 5 points per set, 1.5 second pause between sets, plus the energy-elimination match win described above.
- At match end the host gets visible **Rematch** and **Back to lobby** actions on the court: Rematch starts a fresh match with the same players, bots and sides, and Back to lobby resets the room to its lobby state.
- If a player disconnects during a match, the match stops and the room returns to the lobby.
- The client interpolates between server updates and predicts the local paddle (reconciled against the server, with a ping/RTT readout), so motion is smooth at any refresh rate.
- The canvas renders at device resolution (up to 2x). The court background and the name labels are cached. The ball and the paddles have short trails.
- A WebGL post-processing preset (intensity 0.20) runs over the Canvas 2D court: twinkling dot-grid background (30%, background pixels only), chromatic aberration, barrel distortion, CRT scanlines/vignette, a stepped pixelate burst when a point is lost, and a solid-white "START!" at match start. Without WebGL, the plain Canvas 2D court is shown.
- The game screen is fullscreen with no page scroll: the floating top bar shows each name with its three energy dots and the score, huge score numbers pop over each half when the score changes (pops and the counter are always cleared back to 0-0 when a match or set starts), and a gear button (top right) opens a menu with End match/Back to lobby (host), a Sound on/off toggle and Exit to menu. Explanatory playing subtitles are disabled; set/match results still appear in the floating pill. On top of that, a won set shows a medium WIN notice for the winning side, a finished match shows a large persistent WIN or GAME OVER for the local side plus visible Rematch/Back to lobby actions for the host, and a player who runs out of energy (while the match continues) gets a smaller, fainter name + GAME OVER notice on their side for everyone else, while that player alone gets the main GAME OVER with Keep watching (stay spectating) and Back to lobby choices.
- Synthesized 8-bit sound effects (WebAudio, no assets): UI clicks, paddle/wall hits, serves, score up/down by side, zone consumption, ball transformations, energy loss and recovery, and set/match jingles. Sound can be toggled in the gear menu and the choice persists.
- The main menu title, username box, mode buttons and bot stepper are centred. The username input starts focused and is kept in uppercase; an 8-bit on-screen keyboard (including Ñ, with no surrounding box) sits under it, works by click and lights up with the physical keyboard.
- No reconnection yet.

## Project structure

```
index.html              Client entry page
src/main.ts             Client logic: WebSocket, lobby, input, Canvas drawing, HUD events
src/postfx.ts           WebGL post-processing preset over the Canvas 2D court
src/sound.ts            Synthesized WebAudio sound effects
src/style.css           Client styles
server/index.ts         Authoritative WebSocket server: rooms, groups, game loop
shared/simulation.ts    Deterministic Pong simulation shared by both sides
shared/protocol.ts      Client/server message types
scripts/sim-check.ts    Simulation checks (movement, bounce, responder, special balls, scoring, energy/elimination, determinism)
shader-demo.html        Standalone shader-effects playground (not part of the game)
typography-demo.html    Font specimen page used to choose Press Start 2P
.agents/skills/         Agent skills for the project
```

## Skills

Agent skills live in `.agents/skills/<name>/SKILL.md`. Each skill lists what to know, practical rules and a checklist.

| Skill | Purpose |
| --- | --- |
| `game-design-2d` | Pong rules, free groups, paddle columns and responder, best-of-5-sets format. |
| `game-simulation` | Shared deterministic simulation: physics, scoring, paddle columns and responder. |
| `lobby-teams` | Room by code, username only, two free groups, host start. |
| `realtime-networking` | WebSockets, authoritative server, rooms and groups. |
| `netcode-sync` | Prediction, interpolation and reconciliation under latency. |
| `game-server-backend` | Node.js + `ws`, messages, room control, persistence. |
| `web-game-client` | Canvas 2D, game loop, input, paddle columns drawing, lobby UI. |
| `multiplayer-security` | Server validation, court limits, rate limiting, room codes. |
| `multiplayer-testing` | Several clients, paddle columns and responder, scoring, simulated latency, metrics. |
| `deployment-hosting` | Free hosting: Amplify Hosting, EC2, Cloudflare, Render, WSS. |
