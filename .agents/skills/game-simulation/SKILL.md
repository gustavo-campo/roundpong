---
name: game-simulation
description: Skills for the shared RoundPong simulation: deterministic Pong physics on a horizontal court, fixed time step, shared types, free paddle movement in columns, random responder on centre-line crossings and best-of-5-sets scoring.
---

# Shared game simulation

## When to use this skill
- When you write the ball, paddle, bounce and score logic.
- When client and server must compute the same result.

## Knowledge you need
- **Deterministic simulation**: same inputs and same starting state always give the same result. Avoid randomness without a seed.
- **Fixed time step**: the simulation advances in equal steps (for example 60 per second), even if frames per second change.
- **Shared types**: one common module (TypeScript) with game state, inputs and update functions. Client and server import the same code.
- **Horizontal court**: the two sides are left and right. Paddles are vertical and move up and down. Ball bounces off the top and bottom walls. A point when the ball crosses the left or right edge.
- **Collisions**: box against box for paddles and ball. One hit per contact.
- **Bounce angle**: compute from where the ball hits the paddle. Add a light ball acceleration over time with a maximum speed cap.
- **Groups and paddles**: the state holds the two groups (left and right), the players in each group and one paddle per player. The split comes from the number of players per side, not from a fixed mode.
- **Paddle columns**: each paddle on a side sits in its own column, 5 px apart, from the outer wall inward. All paddles move freely over the full court height and stop at the top and bottom edges.
- **Responder**: the state stores the responder player id and the ball colour. Each time the ball crosses the centre line (and on each serve), a seeded pseudo-random choice picks one paddle on the receiving side. Only that paddle can bounce the ball; the ball takes its colour.
- **Universal ball**: `chooseResponder` also decides by seeded random chance (1 in `UNIVERSAL_ONE_IN` crossings, only when the receiving side has more than one paddle, so never in a 1v1) to make the ball universal: `responder` stays `null`, `ball.kind` is `'universal'` and the ball takes `UNIVERSAL_COLOR`. Any paddle on the side the ball enters can bounce it, and the bots on that side all chase it. The next crossing picks again.
- **Special balls (demon, ice and mirror)**: `specialIn` counts the centre-line crossings left until the next special ball (rolled between `SPECIAL_MIN_CROSSINGS` and `SPECIAL_MAX_CROSSINGS` with a seeded choice). On that crossing `makeSpecialBall` sets `responder = null` and picks `ball.kind` = `'demon'` (`DEMON_COLOR`), `'ice'` (`ICE_COLOR`) or `'mirror'` (`MIRROR_COLOR`). All bounce off the back walls without scoring. A paddle that overlaps the demon ball loses the point (the other side scores). A paddle that overlaps the ice ball gets `frozenCrossings = ICE_FREEZE_CROSSINGS` (3); a paddle that overlaps the mirror ball gets `invertedCrossings = MIRROR_TURN_CROSSINGS` (3). In both cases the ball keeps flying. While `frozenCrossings > 0` the paddle ignores input and brakes. While `invertedCrossings > 0` the input direction is negated (bots negate their own direction to compensate). Every centre-line crossing lowers both counters by one, and `scorePoint` resets both to 0 when a point is lost. When a special ball crosses the centre line again, `specialIn` is rolled again and `chooseResponder` decides the type. Bots on the ball's half move away from the special ball.
- **Input as intent**: each player sends up, down or idle. Paddles have a vertical velocity (`vy`): they accelerate toward the input direction and brake when idle, clamped to the court edges. While `servePending` is true, the serve receiver (the responder, or every paddle on that side for a universal serve) gets more acceleration (`PADDLE_SERVE_ACCEL_MULT`) and top speed (`PADDLE_SERVE_SPEED_MULT`). A paddle hit clears `servePending`.
- **Scoring**: the state keeps points in the current set and sets won by each side. Set ends at 5 points. Match ends when a side wins 3 sets (best of 5).
- **Speed zones**: `zone` (a `SpeedZone` with `col`, `row`, `kind` and `ticksLeft`) and `zoneIn` (ticks until the next zone) live in `GameState`. `ZONE_COLS` x `ZONE_ROWS` (4 by 4) split the centre of the court into invisible cells. `zoneBounds` gives the left and right x of the grid: it starts after the outermost left paddle and ends before the outermost right paddle, plus `ZONE_PADDLE_MARGIN` px (16) of free space, so a zone never touches a paddle column in any split. The client draws the shaded cell from the same `zoneBounds` helper. `activateZone` picks a random cell and kind (`'boost'` blue or `'slow'` green) with a seeded choice and a random life; it never picks the cell under the ball. `step` counts down `zoneIn`, then the zone life. The first tick the ball centre enters the active cell (`zoneContains`), `triggerZone` scales `ball.vx` and `ball.vy` by `ZONE_BOOST_MULT` (1.2) or `ZONE_SLOW_MULT` (0.8), clears the zone and rolls a new wait. A blue zone can push the ball past `BALL_MAX_SPEED`; the normal acceleration only applies below `BALL_MAX_SPEED`, so the boosted speed holds until a green zone or a new serve. `scorePoint` clears the zone and rolls a new wait. The zone travels in the shared state, so every client sees the same zone and the same ball speed. `cloneState` copies the zone.
- **Set flow**: between sets the server resets paddle and ball positions and serves the next set.
- **Seed and replay**: keep inputs with tick numbers to reproduce a match.

## Practical rules
- Compute paddle columns and heights with one formula for the number of paddles on a side. Do not write fixed cases per mode.
- Use a seeded choice for the responder so client and server get the same result.
- Do not use the system clock inside the simulation: pass time as a parameter.
- Clamp values (max speed, minimum bounce angle, max ball speed) to prevent loops.
- Write browser-free simulation tests: one bounce, one point, one set win, one match win, and sides with 1, 2 and 3 paddles.

## Checklist
- [ ] Client and server use the same simulation module.
- [ ] Each paddle moves freely inside the court and stays in its column.
- [ ] Only the responder can hit the ball, and the ball colour matches the responder.
- [ ] A crossing can make the ball universal: `responder` is null, any paddle on that side can hit it, and the choice is deterministic.
- [ ] Special balls appear at random intervals, bounce off the back walls, and change type on the next crossing. The demon ball loses the point for the paddle that hits it; the ice ball freezes that paddle; the mirror ball reverses its controls for a turn or until a point is lost.
- [ ] Speed zones activate in random cells of the 4 by 4 grid at random intervals; blue gives the ball 20% more speed, green gives 20% less; the zone is part of the shared state.
- [ ] Points, sets and match end follow best of 5 sets to 5 points.
- [ ] Any group split produces a valid state.
