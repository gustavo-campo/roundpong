---
name: multiplayer-testing
description: Skills to test and debug RoundPong: several clients, free groups, paddle columns and responder, best-of-5-sets scoring, simulated latency, simulation tests and metrics.
---

# Multiplayer testing and debugging (RoundPong)

## When to use this skill
- When you need to reproduce sync, group or scoring bugs.
- Before publishing a version of the game.

## Knowledge you need
- **Several clients at once**: open two or more tabs or devices in the same room using its code. Test 1v1, 2v2 and 1v3 with the real number of players (max 4).
- **Free groups**: test switching group before start, leaving the room, joining a full room (5th player), host start, and the lobby when the host leaves.
- **Paddle columns and responder**: in 1v3 and 2v2 check that paddles move over the full court height, stay 5 px apart, only the responder can hit, and the ball changes colour at the centre line.
- **Scoring**: verify a set ends at 5 points and the match ends when a side wins 3 sets.
- **Simulated latency**: delay packets (50, 100 and 300 ms) to see how the game behaves.
- **Packet loss**: simulate lost packets and check reconnection and place reservation.
- **Simulation tests**: without a browser, test a bounce, a point, a set win, a match win and sides with 1, 2 and 3 paddles.
- **Server logs**: record connections, rejected inputs and group changes, and errors.
- **Metrics**: frames per second, round-trip latency, players per room.
- **Match replay**: keep inputs and seed to reproduce a bug.

## Practical rules
- Always test with at least two real players on different devices.
- A bug that does not reproduce with simulated latency is usually an event-order bug.
- Verify that points, sets, groups, paddle columns, responder and ball colour on the client match the server.

## Checklist
- [ ] Every valid split works with real players.
- [ ] Each paddle moves freely and only the responder hits in 1v3 and 2v2.
- [ ] Scoring follows best of 5 sets to 5 points.
- [ ] Reconnection and place reservation work.
- [ ] Simulation tests pass without a browser.
