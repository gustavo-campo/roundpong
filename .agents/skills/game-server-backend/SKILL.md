---
name: game-server-backend
description: Server and backend skills for RoundPong: Node.js with ws, room codes, shared types, lobby with free groups, best-of-3-sets match and hosting needs.
---

# Server and backend (RoundPong)

## When to use this skill
- When you run the Pong simulation on the server.
- When you choose the room framework and how to store data.

## Knowledge you need
- **Node.js 22 + `ws`**: a small WebSocket server with one process that stays alive. Each room holds state in memory. Colyseus, Socket.IO, Nakama or Photon are valid alternatives; for Pong, plain `ws` is enough and runs on any host.
- **Single language**: TypeScript on client and server, with shared types (skill `game-simulation`).
- **Messages**: clear, versioned format for each message (create room, join by code, switch group, ready, start, input, state, set end, match end).
- **Room and groups**: the server creates a room with a short code and capacity 4. It keeps two groups (left and right), moves players between them, assigns one paddle per player and tracks the host (skill `lobby-teams`).
- **Start control**: only the host starts the match, and only when both groups have players.
- **Persistence**: a database only for history and global scoreboard (later). Do not use it in the game loop.
- **Hosting**: the server needs an always-on process with WebSockets. Static hosting like AWS Amplify Hosting is not enough. See skill `deployment-hosting`.
- **Logs and metrics**: active rooms, players, latency and errors.

## Practical rule
One authoritative server per room, state in memory, updates sent at a fixed rate. That is the base of RoundPong.

## Checklist
- [ ] The server starts and accepts connections.
- [ ] Messages use shared types.
- [ ] Rooms have codes, free groups and a strict capacity of 4.
- [ ] Only the host starts the match.
