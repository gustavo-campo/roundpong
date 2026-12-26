---
name: multiplayer-security
description: Security skills for RoundPong: validate inputs and group changes on the server, court limits, username checks, rate limiting and basic anti-cheat.
---

# Multiplayer security (RoundPong)

## When to use this skill
- Before publishing any competitive match.
- When you add usernames, room codes or a global scoreboard.

## Knowledge you need
- **Validate on the server**: check every input (up, down, idle) against the rules. The server moves the paddle. Reject input from a player who has no paddle assigned.
- **Court limits**: a paddle never leaves the court. The server moves the paddle from the received intent and clamps it to the court height. The client cannot pick the responder or the ball colour.
- **Validate group changes**: check before applying: match not started, target group has room, player belongs to the room. A player cannot move another player.
- **Do not trust the client**: the client sends intent only. The server computes bounces, points, sets and winner.
- **Identity**: username only in the first version. Do not treat the username as identity; use the connection and a random player id. Sanitize and limit the username length. Avoid duplicate names in a room.
- **Room codes**: long enough to be hard to guess. Do not use sequential codes.
- **Rate limit**: max messages per second per player. Cut or kick abusers.
- **Hidden data**: do not send clients data they should not see, such as other players' inputs.
- **Bans**: a kicked player cannot rejoin the same room.
- **Sessions**: validate connections and close inactive sessions.

## Practical rules
- An authoritative server is the best anti-cheat barrier.
- Log rejected inputs and group changes to spot patterns.
- Test with a modified client that sends impossible input, changes group after start, or tries to leave the court.

## Checklist
- [ ] No input or group change is accepted without validation.
- [ ] A paddle cannot leave the court or hit when it is not the responder.
- [ ] There is a rate limit per connection.
- [ ] A player cannot move another player's paddle or group.
- [ ] Room codes are hard to guess and usernames are sanitized.
