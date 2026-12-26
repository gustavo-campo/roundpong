---
name: game-design-2d
description: Design skills for RoundPong: Pong rules, free groups in the room (1v1, 2v2, 1v3 and more), free paddle movement in columns 5 px apart, random responder with ball colour, best-of-5 sets to 5 points, horizontal court and simple vector graphics.
---

# Game design: RoundPong

## When to use this skill
- When you define or change the Pong rules and the room groups.
- When you balance teams, speeds and win conditions.

## Knowledge you need
- **Pong rules**: two sides, ball bounces off the top and bottom walls, paddles bounce the ball, a point when the ball crosses a left or right edge.
- **Match format**: the match is best of 5 sets (first to win 3 sets wins the match). Each set is first to 5 points.
- **Free groups**: players in the room split into two groups as they want. The mode comes from that split: 1v1, 2v2, 1v3 or any other that fits the room. Room capacity is 4 players. See the `lobby-teams` skill.
- **One player, one paddle**: each player controls one paddle.
- **Paddles**: all paddles move freely over the full height of the court. Paddles on the same side sit in vertical columns, 5 px apart (one column per paddle, from the outer wall inward).
- **Responder and ball colour**: the ball takes the colour of one paddle on the side it is moving toward, and only that paddle can return the ball. Each time the ball crosses the centre line, it changes colour and picks a random paddle on the receiving side. The serve follows the same rule.
- **Universal ball**: when the ball crosses the centre line (and on each serve), it can randomly become universal instead of picking a responder. It turns gold and any paddle on the side it enters can return it. This happens about 1 time in 4 crossings, and only when the receiving side has more than one paddle (never in a 1v1).
- **Special balls (demon, ice and mirror)**: every few centre-line crossings (random interval, 2 to 6) the ball becomes a special ball instead of picking a responder. The type is random: demon, ice or mirror. No paddle may return them. If nobody touches them, they bounce off the back wall and return; on the next centre-line crossing the ball type is decided again. Bots move away from them.
- **Demon ball**: red, with spikes. The paddle that touches it gives the point to the other side.
- **Ice ball**: light blue, with spikes. The paddle that touches it freezes for a turn (three centre-line crossings of the ball). A frozen paddle cannot move.
- **Mirror ball**: purple, with two small arrows (up and down). The paddle that touches it gets reversed controls for a turn: three centre-line crossings, or until a point is lost, whichever comes first.
- **Effects and points**: touching the ice or mirror ball does not score. A lost point resets the freeze and the reversed controls on every paddle.
- **Speed zones**: the centre of the court is split into an invisible grid of 4 by 4 cells. The grid lies between the paddle columns, with a small margin, so zones never touch a paddle. At random intervals one random cell activates for a few seconds, with a blue or green shaded colour. Blue speeds the ball up by 20% when the ball enters the cell. Green slows the ball down by 20%. The zone fades after the ball enters it or when its time runs out. A point clears the active zone.

- **Touch controls**: on a touch screen, pressing and dragging on the court moves the paddle toward the finger. The client sends only the same up, down or idle input as the keyboard.
- **Horizontal court**: the court is wider than tall. The two sides are left and right. Paddles are vertical and move up and down. The ball moves left and right.
- **Simple physics**: ball speed, bounce angle from the hit point on the paddle, and a light acceleration over time with a cap. Paddles accelerate up to their top speed and brake when released. The paddle that must return a serve gets more acceleration and a higher top speed.
- **Simple vector graphics**: rectangles and circles on Canvas 2D, flat colours, no textures. One colour per player, the ball uses the responder's colour, and paddles that do not respond are dimmed.
- **Interface**: scoreboard (points and sets), groups, who controls each paddle and player controls.
- **Sound**: clear effects for hit, point, set and match win.

## Practical rules
- Rules must fit in one sentence and be the same on client and server.
- Define the official state the server needs: paddle and ball positions, velocities, points, sets, groups and set state.
- Start with 1v1. Add more players per side when the lobby works.
- Test each split with real players on different devices.

## Checklist
- [ ] Win and control rules do not depend on the number of players.
- [ ] Each paddle moves freely in the full court height and sits in its own column 5 px apart.
- [ ] Paddles accelerate, and the paddle that returns a serve gets a boost.
- [ ] Crossing the centre line changes the ball colour and picks a random responder.
- [ ] A centre-line crossing can make the ball universal (gold), and then any paddle on that side can return it.
- [ ] Special balls (demon red, ice light blue, mirror purple) appear at random intervals and bounce off the back wall. The demon ball loses the point for the paddle that touches it; the ice ball freezes that paddle for three crossings; the mirror ball reverses its controls for a turn or until a point is lost.
- [ ] Speed zones activate in random cells of the 4 by 4 grid: blue gives the ball 20% more speed, green takes 20% away.
- [ ] The paddle can be moved with the keyboard and with touch.
- [ ] The interface shows points, sets and who controls each paddle.
