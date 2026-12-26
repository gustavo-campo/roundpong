---
name: web-game-client
description: Skills to build the RoundPong 2D browser client: group lobby, simple vector graphics (Canvas 2D), paddle columns and responder highlight, game loop and up/down input.
---

# Web 2D game client (RoundPong)

## When to use this skill
- When you draw the lobby, the court, the paddles and the ball in the browser.
- When you need the game loop or player input.

## Knowledge you need
- **TypeScript**: base language of the client. The project is written in English.
- **Vite**: dev server and build tool for the client.
- **Canvas 2D**: draw with simple lines and shapes (rectangles, circles, arcs). RoundPong uses simple vector graphics: no sprites and no texture maps.
- **Direct Canvas or a 2D engine**: Phaser or PixiJS if you want scenes and input ready-made; direct Canvas 2D is enough for Pong. Pick one and do not mix two.
- **Game loop**: update the logic with a fixed time step and draw every frame (`requestAnimationFrame`).
- **Input**: one player per screen, so Up and Down arrows (or W/S) move your paddle. Read key state, not single key events.
- **Paddle columns and responder**: draw each paddle at its column on its side. Dim paddles that do not have to respond, outline the responder, and draw the ball in the responder's colour.
- **Lobby**: two columns (left group and right group), a button to switch group, a ready button, the room code and a start button for the host (skills `lobby-teams`).
- **Sound**: Web Audio API for simple effects (paddle hit, point, match win).
- **Scaling**: fit the court to the window size without changing proportions or rules.

## Practical rules
- Keep drawing separate from game logic.
- The client draws the state sent by the server. It does not compute official points or physics.
- Use the same simulation code on client and server (skill `game-simulation`).
- Show points, sets, groups, which paddle you control and connection state.
- Measure frames per second; vectors are cheap.

## Checklist
- [ ] The court looks right on small and large screens.
- [ ] Paddle columns, the responder highlight and the ball colour match the server state.
- [ ] The lobby lets you change group, mark ready and (for the host) start the match.
- [ ] Up/Down controls your paddle in every split.
- [ ] The client does not decide the official game state.
