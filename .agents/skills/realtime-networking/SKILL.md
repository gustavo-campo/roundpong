---
name: realtime-networking
description: Real-time networking skills for RoundPong: WebSockets, authoritative server and rooms joined by code where players form groups freely.
---

# Real-time networking (RoundPong)

## When to use this skill
- When players connect to the same match.
- When you choose the transport and the authority model.

## Knowledge you need
- **WebSockets**: the default. Open bidirectional channel during the whole match. Use `fetch` over HTTP only for things outside the game (for example room creation if you want it).
- **Authoritative server**: the server holds the real match state. Clients send intended paddle movement (up, down, idle). The server moves, bounces and scores. Never trust the client.
- **Send rate**: the server sends updates at a fixed rate (for example 20 to 60 per second).
- **Diffs only**: send only paddles and ball that changed since the last update.
- **Rooms and groups**: each match lives in an isolated room with a short code and a capacity of 4. Players split into two groups. The server assigns side and paddle from the group (skill `lobby-teams`).
- **Host start**: the match starts when the host says so.
- **Reconnection**: if a player drops, the server reserves their place for a short time so they can come back.
- **Match end**: the server announces the winner and the final score (sets and points).

## Practical rule
RoundPong is fast action, but its simulation is simple. Start with WebSockets and an authoritative server. Add the `netcode-sync` skill to smooth movement.

## Checklist
- [ ] The server is the only source of truth.
- [ ] Rooms have a code, capacity and free groups.
- [ ] Traffic is measured and rate limited.
