import assert from 'node:assert/strict';
import {
  BALL_ACCEL,
  BALL_MAX_SPEED,
  BALL_RADIUS,
  COURT_HEIGHT,
  COURT_WIDTH,
  DEMON_COLOR,
  ICE_COLOR,
  ICE_FREEZE_CROSSINGS,
  MIRROR_COLOR,
  MIRROR_TURN_CROSSINGS,
  SPECIAL_MAX_CROSSINGS,
  SPECIAL_MIN_CROSSINGS,
  PADDLE_GAP,
  PADDLE_SERVE_SPEED_MULT,
  PADDLE_SPEED,
  PADDLE_WIDTH,
  SET_POINTS,
  SET_PAUSE_TICKS,
  SETS_TO_WIN,
  TICK_RATE,
  DT,
  MAX_ENERGY,
  UNIVERSAL_COLOR,
  ZONE_BOOST_MULT,
  ZONE_COLS,
  ZONE_MAX_LIFE_TICKS,
  ZONE_MAX_WAIT_TICKS,
  ZONE_MIN_LIFE_TICKS,
  ZONE_MIN_WAIT_TICKS,
  ZONE_ROWS,
  ZONE_SLOW_MULT,
  cloneState,
  createGameState,
  paddleHeightForPaddle,
  paddleHeightForSide,
  paddleX,
  step,
  zoneBounds,
  zoneContains,
  type GameState,
} from '../shared/simulation';

// 1. Free movement over the full court and paddle columns 5 px apart.
{
  const state = createGameState(['a'], ['b', 'c', 'd']);
  const h = paddleHeightForSide(state, 'right');

  const top = state.paddles.find((p) => p.playerId === 'b')!;
  for (let i = 0; i < TICK_RATE * 3; i++) step(state, { b: -1 });
  assert.equal(top.y, h / 2, 'paddle reaches the top of the court');

  const bottom = state.paddles.find((p) => p.playerId === 'd')!;
  for (let i = 0; i < TICK_RATE * 3; i++) step(state, { d: 1 });
  assert.equal(bottom.y, COURT_HEIGHT - h / 2, 'paddle reaches the bottom of the court');

  const rights = state.paddles.filter((p) => p.side === 'right');
  for (let i = 1; i < rights.length; i++) {
    const outerX = paddleX(rights[i - 1].side, rights[i - 1].column);
    const innerX = paddleX(rights[i].side, rights[i].column);
    assert.equal(outerX - innerX, PADDLE_WIDTH + PADDLE_GAP);
  }
  console.log('ok: free movement and paddle columns');
}

// 2. Ball bounces off the left paddle when that paddle is the responder.
{
  const state = createGameState(['a'], ['b']);
  const paddle = state.paddles.find((p) => p.side === 'left')!;
  const h = paddleHeightForSide(state, 'left');
  state.responder = paddle.playerId;
  state.ball.x = 60;
  state.ball.y = paddle.y;
  state.ball.vx = -430;
  state.ball.vy = 0;
  let hit = false;
  for (let i = 0; i < 30; i++) {
    step(state, {});
    if (state.ball.vx > 0) {
      hit = true;
      break;
    }
  }
  assert.ok(hit, 'ball should bounce off the left paddle');
  assert.ok(state.ball.vx > 430, 'ball should speed up');
  assert.ok(Math.abs(state.ball.y - paddle.y) <= h / 2 + BALL_RADIUS + 1);
  console.log('ok: paddle bounce');
}

// 3. Crossing the centre line changes the ball colour and picks a random
// responder, or turns the ball universal (gold, any paddle can return it).
{
  const colors: Record<string, string> = {
    a: '#111111',
    b: '#222222',
    c: '#333333',
    d: '#444444',
  };
  const checkBall = (s: GameState, side: 'left' | 'right') => {
    if (s.responder === null) {
      assert.equal(s.ball.color, UNIVERSAL_COLOR, 'universal ball is gold');
      return;
    }
    const paddle = s.paddles.find((p) => p.playerId === s.responder)!;
    assert.ok(paddle && paddle.side === side, 'responder is on the receiving side');
    assert.equal(s.ball.color, colors[s.responder], 'ball takes the responder colour');
  };

  // Serve: a paddle on the receiving side or the universal ball.
  checkBall(createGameState(['a'], ['b', 'c', 'd'], colors), 'right');

  // Ball moves from the right half to the left half: only 'a' is on the left.
  const leftCross = createGameState(['a'], ['b', 'c', 'd'], colors);
  leftCross.responder = 'b';
  leftCross.ball.x = COURT_WIDTH / 2 + 1;
  leftCross.ball.y = 300;
  leftCross.ball.vx = -200;
  leftCross.ball.vy = 0;
  step(leftCross, {});
  checkBall(leftCross, 'left');

  // Crossing to the right varies between paddles and the universal ball.
  const outcomes = new Set<string>();
  for (let t = 0; t < 40; t++) {
    const s = createGameState(['a'], ['b', 'c', 'd'], colors);
    s.tick = t * 37;
    s.responder = 'a';
    s.ball.x = COURT_WIDTH / 2 - 1;
    s.ball.y = 300;
    s.ball.vx = 200;
    s.ball.vy = 0;
    step(s, {});
    checkBall(s, 'right');
    outcomes.add(s.responder ?? 'universal');
  }
  assert.ok(outcomes.size > 1, 'responder choice is random');
  assert.ok(outcomes.has('universal'), 'the ball can become universal');
  assert.ok(outcomes.has('b') || outcomes.has('c') || outcomes.has('d'));

  // In a 1v1 there is no universal ball: crossing always picks the only paddle.
  for (let t = 0; t < 60; t++) {
    const s = createGameState(['a'], ['b'], colors);
    s.tick = t * 37;
    s.responder = 'b';
    s.ball.kind = 'normal';
    s.ball.x = COURT_WIDTH / 2 + 1;
    s.ball.y = 300;
    s.ball.vx = -200;
    s.ball.vy = 0;
    step(s, {});
    assert.equal(s.ball.kind, 'normal', 'no universal ball in a 1v1');
    assert.equal(s.responder, 'a');
    assert.equal(s.ball.color, colors.a);
  }
  console.log('ok: centre line picks a random responder, ball colour or universal ball');
}

// 4. Only the responder paddle can hit the ball.
{
  // A non-responder on the right lets the ball pass, so the left side scores.
  const passed = createGameState(['a'], ['b', 'c']);
  passed.responder = 'a';
  passed.ball.x = 1000;
  passed.ball.y = COURT_HEIGHT / 2;
  passed.ball.vx = 400;
  passed.ball.vy = 0;
  for (let i = 0; i < 120 && passed.points.left === 0 && passed.points.right === 0; i++) {
    step(passed, {});
  }
  assert.equal(passed.points.left, 1, 'non-responder paddles cannot hit');

  // The outer responder ignores the inner paddle and hits the ball itself.
  const hit = createGameState(['a'], ['b', 'c']);
  hit.responder = 'b';
  hit.ball.x = 1120;
  hit.ball.y = COURT_HEIGHT / 2;
  hit.ball.vx = 400;
  hit.ball.vy = 0;
  for (let i = 0; i < 20 && hit.ball.vx > 0; i++) step(hit, {});
  assert.ok(hit.ball.vx < 0, 'the responder paddle hits the ball');
  console.log('ok: only the responder hits');

  // Universal ball (gold, no responder): any paddle on that side can return it.
  const universal = createGameState(['a'], ['b', 'c']);
  universal.responder = null;
  universal.ball.kind = 'universal';
  universal.ball.color = UNIVERSAL_COLOR;
  const inner = universal.paddles.find((p) => p.playerId === 'c')!;
  universal.ball.x = paddleX('right', inner.column) - BALL_RADIUS - 2;
  universal.ball.y = inner.y;
  universal.ball.vx = 400;
  universal.ball.vy = 0;
  step(universal, {});
  assert.ok(universal.ball.vx < 0, 'any paddle returns the universal ball');
  console.log('ok: any paddle returns the universal ball');
}

// 5. Point, set and match scoring: best of 5 sets, 5 points per set.
{
  const state = createGameState(['a'], ['b']);
  const runUntilPoint = (s: GameState) => {
    for (let i = 0; i < 10 && s.ball.vx !== 0; i++) step(s, {});
    assert.equal(s.ball.vx, 0, 'ball should stop after a point');
  };
  const scoreForLeft = (s: GameState) => {
    // Isolate set scoring from energy elimination: refill before each point.
    for (const p of s.paddles) p.energy = MAX_ENERGY;
    s.ball.x = COURT_WIDTH - BALL_RADIUS - 10;
    s.ball.y = COURT_HEIGHT / 2;
    s.ball.vx = 400;
    s.ball.vy = 0;
    s.pauseTicks = 0;
    runUntilPoint(s);
  };

  // First set: left wins 5 points.
  for (let i = 0; i < SET_POINTS - 1; i++) {
    scoreForLeft(state);
    assert.equal(state.phase, 'playing');
  }
  scoreForLeft(state);
  assert.equal(state.points.left, SET_POINTS);
  assert.equal(state.sets.left, 1);
  assert.equal(state.phase, 'setOver');
  assert.equal(state.serveDir, 1, 'serve toward the side that lost the point');

  // Pause ends and the next set starts.
  for (let i = 0; i < SET_PAUSE_TICKS; i++) step(state, {});
  assert.equal(state.phase, 'playing');
  assert.equal(state.points.left, 0);
  assert.equal(state.points.right, 0);

  // Right wins two sets.
  const scoreForRight = (s: GameState) => {
    // Isolate set scoring from energy elimination: refill before each point.
    for (const p of s.paddles) p.energy = MAX_ENERGY;
    s.ball.x = BALL_RADIUS + 10;
    s.ball.y = COURT_HEIGHT / 2;
    s.ball.vx = -400;
    s.ball.vy = 0;
    s.pauseTicks = 0;
    runUntilPoint(s);
  };
  for (let set = 0; set < 2; set++) {
    for (let i = 0; i < SET_POINTS; i++) scoreForRight(state);
    for (let i = 0; i < SET_PAUSE_TICKS; i++) step(state, {});
  }
  assert.equal(state.sets.right, 2);
  assert.equal(state.phase, 'playing');

  // One more set for the right: match over at 3 sets.
  for (let i = 0; i < SET_POINTS; i++) scoreForRight(state);
  assert.equal(state.sets.right, SETS_TO_WIN);
  assert.equal(state.phase, 'matchOver');
  assert.equal(state.winner, 'right');
  console.log('ok: scoring and match end');
}

// 6. Determinism: same inputs give the same final state.
{
  const run = () => {
    const state = createGameState(['a'], ['b']);
    for (let i = 0; i < 2000; i++) {
      step(state, { a: i % 120 < 60 ? 1 : -1, b: i % 90 < 45 ? -1 : 1 });
    }
    return state;
  };
  const s1 = run();
  const s2 = run();
  assert.deepEqual(s1, s2);
  console.log('ok: deterministic');
}

// 7. Paddles accelerate, and the paddle that must return a serve accelerates more.
{
  const state = createGameState(['a'], ['b']);
  state.responder = 'b';
  state.servePending = true;
  state.ball.vx = 430;
  state.ball.vy = 0;
  step(state, { a: 1, b: 1 });
  const a = state.paddles.find((p) => p.playerId === 'a')!;
  const b = state.paddles.find((p) => p.playerId === 'b')!;
  assert.ok(a.vy > 0 && a.vy < PADDLE_SPEED, 'paddles accelerate up to their top speed');
  assert.ok(b.vy > a.vy, 'the serve receiver accelerates more');

  for (let i = 0; i < 10; i++) step(state, { a: 1, b: 1 });
  assert.equal(a.vy, PADDLE_SPEED);
  assert.ok(Math.abs(b.vy - PADDLE_SPEED * PADDLE_SERVE_SPEED_MULT) < 1e-6);
  console.log('ok: paddle acceleration and serve boost');
}

// 8. Demon ball: a special ball can be the demon ball. It must not be
// returned, bounces off the back wall and changes type on the next crossing.
{
  const spawns = new Set<string>();
  let state: GameState | null = null;
  for (let t = 0; t < 60; t++) {
    const s = createGameState(['a'], ['b']);
    s.tick = t * 37;
    s.specialIn = 1;
    s.responder = 'a';
    s.ball.kind = 'normal';
    s.ball.x = COURT_WIDTH / 2 - 1;
    s.ball.y = 300;
    s.ball.vx = 300;
    s.ball.vy = 0;
    step(s, {});
    assert.equal(s.responder, null, 'a special ball has no responder');
    const kind: string = s.ball.kind;
    if (kind === 'demon') {
      assert.equal(s.ball.color, DEMON_COLOR, 'the demon ball is red');
      state = s;
    } else if (kind === 'ice') {
      assert.equal(s.ball.color, ICE_COLOR, 'the ice ball is light blue');
    } else {
      assert.equal(kind, 'mirror', 'a special ball is demon, ice or mirror');
      assert.equal(s.ball.color, MIRROR_COLOR, 'the mirror ball is purple');
    }
    spawns.add(kind);
  }
  assert.ok(
    spawns.has('demon') && spawns.has('ice') && spawns.has('mirror'),
    'the special ball type is random',
  );
  assert.ok(state, 'a crossing can spawn the demon ball');

  // Back wall bounce: the ball returns and nobody scores.
  const bounced = createGameState(['a'], ['b']);
  bounced.responder = null;
  bounced.ball.kind = 'demon';
  bounced.ball.color = DEMON_COLOR;
  bounced.ball.x = COURT_WIDTH - BALL_RADIUS - 1;
  bounced.ball.y = 100;
  bounced.ball.vx = 500;
  bounced.ball.vy = 0;
  step(bounced, {});
  assert.ok(bounced.ball.vx < 0, 'the demon ball bounces off the back wall');
  assert.equal(bounced.points.left, 0);
  assert.equal(bounced.points.right, 0);

  // Touching the demon ball gives the point to the other side.
  const touched = createGameState(['a'], ['b']);
  const right = touched.paddles.find((p) => p.side === 'right')!;
  touched.responder = null;
  touched.ball.kind = 'demon';
  touched.ball.color = DEMON_COLOR;
  touched.ball.x = paddleX('right', right.column) - BALL_RADIUS - 1;
  touched.ball.y = right.y;
  touched.ball.vx = 400;
  touched.ball.vy = 0;
  step(touched, {});
  assert.equal(touched.points.left, 1, 'returning the demon ball loses the point');
  assert.equal(touched.points.right, 0);

  // Coming back across the centre line picks the ball type again.
  const back = createGameState(['a'], ['b']);
  back.responder = null;
  back.ball.kind = 'demon';
  back.ball.color = DEMON_COLOR;
  back.ball.x = COURT_WIDTH / 2 + 1;
  back.ball.y = 300;
  back.ball.vx = -300;
  back.ball.vy = 0;
  step(back, {});
  assert.notEqual(back.ball.kind, 'demon', 'the returning demon ball changes type');
  assert.ok(back.specialIn >= SPECIAL_MIN_CROSSINGS && back.specialIn <= SPECIAL_MAX_CROSSINGS);
  console.log('ok: demon ball');
}

// 9. Ice ball: behaves like the demon ball, bounces off the back wall, and
// freezes the paddle that touches it for three centre-line crossings.
{
  const state = createGameState(['a'], ['b']);
  const right = state.paddles.find((p) => p.side === 'right')!;
  state.responder = null;
  state.specialIn = 5;
  state.ball.kind = 'ice';
  state.ball.color = ICE_COLOR;
  state.ball.x = paddleX('right', right.column) - BALL_RADIUS - 1;
  state.ball.y = right.y;
  state.ball.vx = 400;
  state.ball.vy = 0;
  step(state, {});
  assert.equal(right.frozenCrossings, ICE_FREEZE_CROSSINGS, 'ice ball freezes the paddle');
  assert.equal(state.points.left, 0, 'touching the ice ball does not score');
  assert.equal(state.points.right, 0);
  assert.ok(state.ball.vx > 0, 'the ice ball is not returned');

  // A frozen paddle ignores input.
  const yBefore = right.y;
  for (let i = 0; i < 10; i++) step(state, { b: 1 });
  assert.equal(right.y, yBefore, 'a frozen paddle cannot move');
  assert.equal(right.vy, 0);

  // Three centre-line crossings thaw the paddle.
  for (let i = 0; i < ICE_FREEZE_CROSSINGS; i++) {
    state.ball.kind = 'normal';
    state.ball.x = COURT_WIDTH / 2 - 1;
    state.ball.y = 100;
    state.ball.vx = 300;
    state.ball.vy = 0;
    state.responder = 'b';
    step(state, {});
  }
  assert.equal(right.frozenCrossings, 0, 'three crossings thaw the paddle');
  for (let i = 0; i < 10; i++) step(state, { b: 1 });
  assert.ok(right.y > yBefore, 'the thawed paddle moves again');

  // Losing a point resets the freeze on every paddle.
  const lost = createGameState(['a'], ['b']);
  for (const p of lost.paddles) p.frozenCrossings = ICE_FREEZE_CROSSINGS;
  lost.ball.kind = 'normal';
  lost.ball.x = COURT_WIDTH - BALL_RADIUS - 1;
  lost.ball.y = 100;
  lost.ball.vx = 400;
  lost.ball.vy = 0;
  lost.pauseTicks = 0;
  for (let i = 0; i < 10 && lost.points.left === 0; i++) step(lost, {});
  assert.equal(lost.points.left, 1, 'the ball went out');
  for (const p of lost.paddles) {
    assert.equal(p.frozenCrossings, 0, 'a lost point thaws every paddle');
  }

  // Back wall bounce: the ice ball returns and nobody scores.
  const bounced = createGameState(['a'], ['b']);
  bounced.responder = null;
  bounced.ball.kind = 'ice';
  bounced.ball.color = ICE_COLOR;
  bounced.ball.x = COURT_WIDTH - BALL_RADIUS - 1;
  bounced.ball.y = 100;
  bounced.ball.vx = 500;
  bounced.ball.vy = 0;
  step(bounced, {});
  assert.ok(bounced.ball.vx < 0, 'the ice ball bounces off the back wall');
  assert.equal(bounced.points.left, 0);
  assert.equal(bounced.points.right, 0);
  console.log('ok: ice ball');
}

// 10. Mirror ball: behaves like the other special balls and reverses the
// controls of the paddle that touches it for one turn (3 crossings) or until a
// point is lost, whichever comes first.
{
  const state = createGameState(['a'], ['b']);
  const right = state.paddles.find((p) => p.side === 'right')!;
  state.responder = null;
  state.specialIn = 5;
  state.ball.kind = 'mirror';
  state.ball.color = MIRROR_COLOR;
  state.ball.x = paddleX('right', right.column) - BALL_RADIUS - 1;
  state.ball.y = right.y;
  state.ball.vx = 400;
  state.ball.vy = 0;
  state.pauseTicks = 0;
  step(state, {});
  assert.equal(right.invertedCrossings, MIRROR_TURN_CROSSINGS, 'mirror ball reverses controls');
  assert.equal(state.points.left, 0, 'touching the mirror ball does not score');
  assert.equal(state.points.right, 0);
  assert.ok(state.ball.vx > 0, 'the mirror ball is not returned');
  assert.equal(right.vy, 0, 'the paddle is not frozen');

  // Reversed controls: input up moves the paddle down.
  const yBefore = right.y;
  for (let i = 0; i < 10; i++) step(state, { b: -1 });
  assert.ok(right.y > yBefore, 'reversed controls move the paddle the other way');

  // Three centre-line crossings end the effect.
  for (let i = 0; i < MIRROR_TURN_CROSSINGS; i++) {
    state.ball.kind = 'normal';
    state.ball.x = COURT_WIDTH / 2 - 1;
    state.ball.y = 100;
    state.ball.vx = 300;
    state.ball.vy = 0;
    state.responder = 'b';
    step(state, {});
  }
  assert.equal(right.invertedCrossings, 0, 'three crossings restore normal controls');
  const yMid = right.y;
  for (let i = 0; i < 10; i++) step(state, { b: -1 });
  assert.ok(right.y < yMid, 'controls work normally again');

  // Losing a point also ends the effect.
  const lost = createGameState(['a'], ['b']);
  lost.paddles[1].invertedCrossings = MIRROR_TURN_CROSSINGS;
  lost.ball.x = COURT_WIDTH - BALL_RADIUS - 1;
  lost.ball.y = 100;
  lost.ball.vx = 400;
  lost.ball.vy = 0;
  lost.pauseTicks = 0;
  for (let i = 0; i < 10 && lost.points.left === 0; i++) step(lost, { b: -1 });
  assert.equal(lost.points.left, 1, 'the ball went out');
  for (const p of lost.paddles) {
    assert.equal(p.invertedCrossings, 0, 'a lost point restores normal controls');
  }
  console.log('ok: mirror ball');
}

// 11. Speed zones: the court is split into a 4x4 grid. One random cell
// activates at random intervals. Blue speeds the ball up by 20%, green slows
// it down by 20%, and the zone lives in the shared state.
{
  const cellH = COURT_HEIGHT / ZONE_ROWS;
  // Centre of cell col, row, from the current grid bounds.
  const cellCenter = (s: GameState, col: number, row: number) => {
    const { left, right } = zoneBounds(s);
    const cellW = (right - left) / ZONE_COLS;
    return { x: left + (col + 0.5) * cellW, y: (row + 0.5) * cellH };
  };

  // The grid stays between the paddle columns, clear of every paddle.
  const oneVone = createGameState(['a'], ['b']);
  const oneBounds = zoneBounds(oneVone);
  assert.ok(oneBounds.left > paddleX('left', 0) + PADDLE_WIDTH, 'grid starts after the left paddles');
  assert.ok(oneBounds.right < paddleX('right', 0), 'grid ends before the right paddles');

  const crowded = createGameState(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9'], ['q']);
  const crowdedBounds = zoneBounds(crowded);
  assert.ok(
    crowdedBounds.left > paddleX('left', 8) + PADDLE_WIDTH,
    'grid starts after the innermost left paddle even with nine paddles',
  );
  assert.ok(crowdedBounds.right < paddleX('right', 0), 'grid ends before the right paddles');
  assert.ok(crowdedBounds.right - crowdedBounds.left > 400, 'the grid keeps enough room for the ball');

  // Blue zone: the ball gains 20% speed, then the zone fades.
  const boost = createGameState(['a'], ['b']);
  const boostPos = cellCenter(boost, 2, 1);
  boost.ball.x = boostPos.x - 10;
  boost.ball.y = boostPos.y;
  boost.ball.vx = 300;
  boost.ball.vy = 0;
  boost.responder = 'b';
  boost.zone = { col: 2, row: 1, kind: 'boost', ticksLeft: 100 };
  step(boost, {});
  const boostSpeed = Math.hypot(boost.ball.vx, boost.ball.vy);
  const expectedBoost = (300 + BALL_ACCEL * DT) * ZONE_BOOST_MULT;
  assert.ok(Math.abs(boostSpeed - expectedBoost) < 0.01, 'blue zone speeds the ball up by 20%');
  assert.equal(boost.zone, null, 'the zone fades after it touches the ball');
  assert.ok(boost.zoneIn >= ZONE_MIN_WAIT_TICKS && boost.zoneIn <= ZONE_MAX_WAIT_TICKS);

  // Green zone: the ball loses 20% speed.
  const slow = createGameState(['a'], ['b']);
  const slowPos = cellCenter(slow, 1, 2);
  slow.ball.x = slowPos.x + 10;
  slow.ball.y = slowPos.y;
  slow.ball.vx = -300;
  slow.ball.vy = 0;
  slow.responder = 'b';
  slow.zone = { col: 1, row: 2, kind: 'slow', ticksLeft: 100 };
  step(slow, {});
  const slowSpeed = Math.hypot(slow.ball.vx, slow.ball.vy);
  const expectedSlow = (300 + BALL_ACCEL * DT) * ZONE_SLOW_MULT;
  assert.ok(Math.abs(slowSpeed - expectedSlow) < 0.01, 'green zone slows the ball down by 20%');

  // A ball outside the shaded cell does not change speed, and the zone stays.
  const outside = createGameState(['a'], ['b']);
  const outsidePos = cellCenter(outside, 3, 3);
  outside.ball.x = outsidePos.x - 10;
  outside.ball.y = outsidePos.y;
  outside.ball.vx = 300;
  outside.ball.vy = 0;
  outside.responder = 'b';
  outside.zone = { col: 0, row: 0, kind: 'boost', ticksLeft: 100 };
  step(outside, {});
  const outsideSpeed = Math.hypot(outside.ball.vx, outside.ball.vy);
  assert.ok(Math.abs(outsideSpeed - (300 + BALL_ACCEL * DT)) < 0.01, 'the zone needs the ball inside');
  assert.ok(outside.zone !== null, 'the zone stays active until the ball arrives');

  // A ball in the paddle strip never triggers a zone.
  const strip = createGameState(['a'], ['b']);
  strip.ball.x = oneBounds.left - 6;
  strip.ball.y = cellH * 0.5;
  strip.ball.vx = 100;
  strip.ball.vy = 0;
  strip.responder = 'b';
  strip.zone = { col: 0, row: 0, kind: 'boost', ticksLeft: 100 };
  step(strip, {});
  assert.ok(strip.zone !== null, 'the zone does not activate in the paddle strip');

  // A zone activates after the wait, inside the grid and not under the ball.
  const timed = createGameState(['a'], ['b']);
  const timedPos = cellCenter(timed, 1, 0);
  timed.ball.x = timedPos.x;
  timed.ball.y = timedPos.y;
  timed.ball.vx = 0;
  timed.ball.vy = 0;
  timed.zoneIn = 1;
  step(timed, {});
  const active = timed.zone;
  assert.ok(active, 'a zone appears after the random wait');
  assert.ok(active.col >= 0 && active.col < ZONE_COLS, 'zone column is inside the grid');
  assert.ok(active.row >= 0 && active.row < ZONE_ROWS, 'zone row is inside the grid');
  assert.ok(active.kind === 'boost' || active.kind === 'slow', 'zone kind is blue or green');
  assert.ok(
    active.ticksLeft >= ZONE_MIN_LIFE_TICKS && active.ticksLeft <= ZONE_MAX_LIFE_TICKS,
    'zone life is in the random range',
  );
  assert.ok(!zoneContains(timed, active, timed.ball.x, timed.ball.y), 'the zone never starts under the ball');

  // A zone fades when its time runs out.
  const expire = createGameState(['a'], ['b']);
  const expirePos = cellCenter(expire, 0, 0);
  expire.ball.x = expirePos.x;
  expire.ball.y = expirePos.y;
  expire.ball.vx = 0;
  expire.ball.vy = 0;
  expire.zone = { col: 3, row: 3, kind: 'boost', ticksLeft: 1 };
  step(expire, {});
  assert.equal(expire.zone, null, 'a zone fades after its time');
  assert.ok(expire.zoneIn >= ZONE_MIN_WAIT_TICKS && expire.zoneIn <= ZONE_MAX_WAIT_TICKS);

  // A blue zone can push the ball past the normal top speed, and the ball
  // keeps that speed on the next ticks.
  const fast = createGameState(['a'], ['b']);
  const fastPos = cellCenter(fast, 2, 1);
  fast.ball.x = fastPos.x - 10;
  fast.ball.y = fastPos.y;
  fast.ball.vx = BALL_MAX_SPEED;
  fast.ball.vy = 0;
  fast.responder = 'b';
  fast.zone = { col: 2, row: 1, kind: 'boost', ticksLeft: 100 };
  step(fast, {});
  assert.ok(fast.ball.vx > BALL_MAX_SPEED, 'blue zone pushes the ball over the top speed');
  const fastSpeed = fast.ball.vx;
  step(fast, {});
  assert.ok(fast.ball.vx >= fastSpeed - 1e-9, 'the boosted ball does not brake back to the top speed');

  // A lost point clears the active zone.
  const scored = createGameState(['a'], ['b']);
  scored.ball.kind = 'normal';
  scored.ball.x = COURT_WIDTH - BALL_RADIUS - 1;
  scored.ball.y = 100;
  scored.ball.vx = 400;
  scored.ball.vy = 0;
  scored.pauseTicks = 0;
  scored.zone = { col: 0, row: 0, kind: 'boost', ticksLeft: 100 };
  for (let i = 0; i < 10 && scored.points.left === 0; i++) step(scored, {});
  assert.equal(scored.points.left, 1, 'the ball went out');
  assert.equal(scored.zone, null, 'a point clears the active zone');
  assert.ok(scored.zoneIn >= ZONE_MIN_WAIT_TICKS && scored.zoneIn <= ZONE_MAX_WAIT_TICKS);

  // Snapshots keep their own copy of the zone.
  const source = createGameState(['a'], ['b']);
  source.zone = { col: 1, row: 2, kind: 'slow', ticksLeft: 50 };
  const copy = cloneState(source);
  assert.deepEqual(copy.zone, source.zone);
  assert.notEqual(copy.zone, source.zone, 'snapshots keep their own copy of the zone');
  console.log('ok: speed zones');
}

// 12. Energy: three points per paddle, lost on a missed own ball or a demon
// touch, restored by the universal ball, never reset between sets, and a side
// with no living paddle loses the match.
{
  const byId = (s: GameState, id: string) => s.paddles.find((p) => p.playerId === id)!;

  // Starts full, shrinks linearly, and snapshots keep their own energy.
  {
    const state = createGameState(['a', 'b'], ['c']);
    for (const p of state.paddles) assert.equal(p.energy, MAX_ENERGY, 'paddles start with full energy');
    const copy = cloneState(state);
    assert.equal(byId(copy, 'a').energy, MAX_ENERGY);
    assert.notEqual(byId(copy, 'a'), byId(state, 'a'), 'snapshots keep their own paddle state');

    const base = paddleHeightForSide(state, 'left');
    const a = byId(state, 'a');
    a.energy = 2;
    assert.ok(Math.abs(paddleHeightForPaddle(state, a) - (base * 2) / 3) < 0.01, 'two energy is two thirds height');
    a.energy = 1;
    assert.ok(Math.abs(paddleHeightForPaddle(state, a) - base / 3) < 0.01, 'one energy is one third height');

    // A shrunk paddle can move closer to the edge with its centre.
    a.y = COURT_HEIGHT / 2;
    a.vy = 0;
    state.pauseTicks = 10000;
    for (let i = 0; i < 180; i++) step(state, { a: 1 });
    assert.equal(a.y, COURT_HEIGHT - paddleHeightForPaddle(state, a) / 2, 'shrunk paddle reaches its own edge');
  }

  // Missing your own normal ball costs only the responder one energy.
  {
    const state = createGameState(['a', 'b'], ['c', 'd']);
    const c = byId(state, 'c');
    const d = byId(state, 'd');
    c.y = 80;
    d.y = COURT_HEIGHT / 2;
    state.responder = 'c';
    state.ball.kind = 'normal';
    state.ball.color = c.color;
    state.ball.x = paddleX('right', d.column) - BALL_RADIUS - 2;
    state.ball.y = COURT_HEIGHT / 2;
    state.ball.vx = 400;
    state.ball.vy = 0;
    state.pauseTicks = 0;
    for (let i = 0; i < 40 && state.points.left === 0; i++) step(state, {});
    assert.equal(state.points.left, 1, 'the missed ball scores for the left');
    assert.equal(c.energy, 2, 'the responder loses one energy');
    assert.equal(d.energy, 3, 'the aligned non-responder loses nothing');
    assert.equal(byId(state, 'a').energy, 3);
    assert.equal(byId(state, 'b').energy, 3);
  }

  // Missing a universal ball costs nobody energy.
  {
    const state = createGameState(['a'], ['b']);
    state.responder = null;
    state.ball.kind = 'universal';
    state.ball.color = UNIVERSAL_COLOR;
    state.ball.x = paddleX('right', 0) + PADDLE_WIDTH + BALL_RADIUS + 2;
    state.ball.y = COURT_HEIGHT / 2;
    state.ball.vx = 400;
    state.ball.vy = 0;
    state.pauseTicks = 0;
    for (let i = 0; i < 20 && state.points.left === 0; i++) step(state, {});
    assert.equal(state.points.left, 1, 'the missed universal ball scores');
    for (const p of state.paddles) assert.equal(p.energy, 3, 'a universal miss costs no energy');
  }

  // Touching the demon ball costs that paddle one energy and the point.
  {
    const state = createGameState(['a'], ['b', 'c']);
    const c = byId(state, 'c');
    c.energy = 2;
    state.responder = null;
    state.ball.kind = 'demon';
    state.ball.color = DEMON_COLOR;
    state.ball.x = paddleX('right', c.column) - BALL_RADIUS - 1;
    state.ball.y = c.y;
    state.ball.vx = 400;
    state.ball.vy = 0;
    state.pauseTicks = 0;
    step(state, {});
    assert.equal(c.energy, 1, 'the demon touch loses one energy');
    assert.equal(state.points.left, 1, 'the demon touch still gives the point away');
    assert.equal(byId(state, 'b').energy, 3);
    assert.equal(byId(state, 'a').energy, 3);
    assert.equal(state.phase, 'playing', 'the match continues while the side has living paddles');
  }

  const hitUniversal = (s: GameState, hitterId: string) => {
    const hitter = byId(s, hitterId);
    s.responder = null;
    s.ball.kind = 'universal';
    s.ball.color = UNIVERSAL_COLOR;
    s.ball.x = paddleX(hitter.side, hitter.column) - BALL_RADIUS - 1;
    s.ball.y = hitter.y;
    s.ball.vx = 400;
    s.ball.vy = 0;
    s.pauseTicks = 0;
    step(s, {});
    assert.ok(s.ball.vx < 0, 'the universal ball is returned');
  };

  // One compatible paddle: only it recovers, capped at full energy.
  {
    const state = createGameState(['a'], ['b', 'c']);
    byId(state, 'b').energy = 2;
    byId(state, 'c').y = 100;
    hitUniversal(state, 'b');
    assert.equal(byId(state, 'b').energy, 3, 'the returning paddle recovers one');
    assert.equal(byId(state, 'c').energy, 3, 'the paddle away from the ball is unchanged');
    hitUniversal(state, 'b');
    assert.equal(byId(state, 'b').energy, 3, 'energy never exceeds the maximum');
  }

  // Two compatible paddles: both recover, even when the hitter is already full.
  {
    const state = createGameState(['a'], ['b', 'c']);
    byId(state, 'b').energy = 2;
    byId(state, 'c').energy = 1;
    hitUniversal(state, 'b');
    assert.equal(byId(state, 'b').energy, 3, 'the hitter recovers');
    assert.equal(byId(state, 'c').energy, 2, 'the compatible teammate also recovers');
  }
  {
    const state = createGameState(['a'], ['b', 'c']);
    byId(state, 'c').energy = 1;
    hitUniversal(state, 'b');
    assert.equal(byId(state, 'b').energy, 3, 'a full hitter stays full');
    assert.equal(byId(state, 'c').energy, 2, 'the compatible teammate still recovers');
  }

  // Eliminated paddles are never chosen and never touch the ball again.
  {
    const state = createGameState(['a'], ['b', 'c']);
    byId(state, 'c').energy = 0;
    state.responder = 'a';
    state.ball.kind = 'normal';
    state.ball.x = COURT_WIDTH / 2 - 1;
    state.ball.y = 300;
    state.ball.vx = 200;
    state.ball.vy = 0;
    step(state, {});
    assert.equal(state.responder, 'b', 'only living paddles can be responder');
    assert.equal(state.ball.kind, 'normal', 'one living paddle never gets a universal ball');
  }
  {
    const state = createGameState(['a'], ['b']);
    const b = byId(state, 'b');
    b.energy = 0;
    state.responder = 'b';
    state.ball.kind = 'normal';
    state.ball.x = paddleX('right', b.column) - BALL_RADIUS - 1;
    state.ball.y = b.y;
    state.ball.vx = 400;
    state.ball.vy = 0;
    state.pauseTicks = 0;
    for (let i = 0; i < 30 && state.points.left === 0; i++) step(state, {});
    assert.equal(state.points.left, 1, 'the eliminated paddle cannot return the ball');
    assert.equal(b.energy, 0, 'energy never drops below zero');
    assert.equal(state.phase, 'matchOver', 'a 1v1 paddle at zero loses the match');
    assert.equal(state.winner, 'left');
  }

  // Energy survives the end of a set.
  {
    const state = createGameState(['a', 'b'], ['c', 'd']);
    const d = byId(state, 'd');
    byId(state, 'a').energy = 1;
    byId(state, 'c').energy = 2;
    state.points.left = SET_POINTS - 1;
    d.y = 80;
    state.responder = 'd';
    state.ball.kind = 'normal';
    state.ball.x = paddleX('right', d.column) - BALL_RADIUS - 2;
    state.ball.y = COURT_HEIGHT / 2;
    state.ball.vx = 400;
    state.ball.vy = 0;
    state.pauseTicks = 0;
    for (let i = 0; i < 40 && state.points.left < SET_POINTS; i++) step(state, {});
    assert.equal(state.sets.left, 1);
    assert.equal(state.phase, 'setOver');
    for (let i = 0; i < SET_PAUSE_TICKS; i++) step(state, {});
    assert.equal(state.phase, 'playing', 'the next set starts');
    assert.equal(state.points.left, 0);
    assert.equal(byId(state, 'a').energy, 1, 'energy is not reset between sets');
    assert.equal(byId(state, 'c').energy, 2, 'energy is not reset between sets');
    assert.equal(d.energy, 2, 'the set-winning miss still costs energy');
  }

  // Losing the last living paddle on a side loses the whole match.
  {
    const state = createGameState(['a', 'b'], ['c', 'd']);
    const c = byId(state, 'c');
    const d = byId(state, 'd');
    c.energy = 1;
    d.energy = 1;
    const missRight = (responderId: string) => {
      const responder = byId(state, responderId);
      const other = byId(state, responderId === 'c' ? 'd' : 'c');
      responder.y = 80;
      other.y = COURT_HEIGHT / 2;
      state.responder = responderId;
      state.ball.kind = 'normal';
      state.ball.color = responder.color;
      state.ball.x = paddleX('right', d.column) - BALL_RADIUS - 2;
      state.ball.y = COURT_HEIGHT / 2;
      state.ball.vx = 400;
      state.ball.vy = 0;
      state.pauseTicks = 0;
    };

    missRight('c');
    for (let i = 0; i < 40 && state.points.left < 1; i++) step(state, {});
    assert.equal(c.energy, 0, 'the first paddle is eliminated');
    assert.equal(state.phase, 'playing', 'the side still has a living paddle');

    missRight('d');
    for (let i = 0; i < 40 && state.points.left < 2; i++) step(state, {});
    assert.equal(d.energy, 0, 'the second paddle is eliminated');
    assert.equal(state.phase, 'matchOver', 'no living paddle loses the match');
    assert.equal(state.winner, 'left');
    assert.equal(state.sets.left, 0, 'elimination ends the match before the set score matters');
    assert.equal(state.points.left, 2, 'the point that caused the last elimination counts');
  }

  // A demon touch can also cause the final elimination.
  {
    const state = createGameState(['a'], ['b']);
    const b = byId(state, 'b');
    b.energy = 1;
    state.responder = null;
    state.ball.kind = 'demon';
    state.ball.color = DEMON_COLOR;
    state.ball.x = paddleX('right', b.column) - BALL_RADIUS - 1;
    state.ball.y = b.y;
    state.ball.vx = 400;
    state.ball.vy = 0;
    state.pauseTicks = 0;
    step(state, {});
    assert.equal(b.energy, 0);
    assert.equal(state.points.left, 1);
    assert.equal(state.phase, 'matchOver', 'the demon elimination ends the match');
    assert.equal(state.winner, 'left');
  }

  console.log('ok: energy, elimination and collective bonus');
}

console.log('all simulation checks passed');
