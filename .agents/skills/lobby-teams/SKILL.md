---
name: lobby-teams
description: Skills for the RoundPong waiting room: room joined by code, username only, two free groups of up to 4 players, host start and best-of-5-sets match.
---

# Lobby and free groups

## When to use this skill
- When you build the room lobby.
- When a player joins, switches group, leaves or marks ready.

## Knowledge you need
- **Room by code**: a player creates a room and gets a short code. Other players join with that code.
- **Username only**: no accounts in the first version. A player types a username when joining.
- **Capacity**: a room holds up to 4 players.
- **Host**: the player who created the room is the host. The host presses start to begin the match.
- **Two groups**: players split into the left group and the right group as they want. The mode comes from group sizes: 1v1, 2v2, 1v3, etc. There is no fixed mode to pick.
- **Free group switch**: before the match starts, a player can move to the other group if there is room. The server moves the player and tells the room.
- **One player, one paddle**: each player in a group controls one paddle. The server orders paddles by player count per side.
- **Start condition**: both groups have at least one player. The host starts the match. If a player leaves, the ready state resets.
- **Room cleanup**: the server removes disconnected players and recomputes the groups.
- **Sync**: the lobby state (players, groups, host) goes to everyone in the room.

## Practical rules
- Groups are room data, not a fixed server setting.
- Validate every group change on the server: room capacity and match not started.
- In the client, show two columns (left and right) with the switch group button, the room code and the start button only for the host.
- Allow any valid split: 1v1, 2v2, 1v3, 3v3 (up to 4 players), without special code per mode.

## Checklist
- [ ] Players can switch groups before the match starts.
- [ ] Groups recompute when someone leaves.
- [ ] Only the host can start, and only with both groups having players.
