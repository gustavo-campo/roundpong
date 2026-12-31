// Shared, deterministic RoundPong simulation.
// Used by both the server (authoritative) and the client (rendering / future prediction).

export type Side = 'left' | 'right';
export type Direction = -1 | 0 | 1;
export type Phase = 'playing' | 'setOver' | 'matchOver';
/** Normal (responder), universal (any paddle on that side), demon, ice or mirror (special balls: nobody may hit them). */
export type BallKind = 'normal' | 'universal' | 'demon' | 'ice' | 'mirror';
/** Blue zone ('boost') speeds the ball up; green zone ('slow') slows it down. */
export type ZoneKind = 'boost' | 'slow';

export interface SpeedZone {
  /** Grid column, 0 at the left edge. */
  col: number;
  /** Grid row, 0 at the top edge. */
  row: number;
  kind: ZoneKind;
  /** Ticks left before the zone fades without touching the ball (safety cap). */
  ticksLeft: number;
  /**
   * World direction (+1 right, -1 left) the zone's arrows flow, fixed when the
   * zone appears: with the incoming ball's travel for boost, against it for slow.
   */
  arrowDir?: 1 | -1;
  /** Centre-line crossings left before this appearance ends (2 turns by default). */
  crossingsLeft?: number;
}

export const COURT_WIDTH = 1200;
export const COURT_HEIGHT = 675;
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

export const PADDLE_WIDTH = 14;
/** Horizontal space between paddle columns on the same side. */
export const PADDLE_GAP = 5;
export const PADDLE_X_OFFSET = 36;
export const PADDLE_SPEED = 520;
/** Paddle acceleration in px/s^2. Paddles ramp up to their top speed. */
export const PADDLE_ACCEL = 24000;
/** The paddle that must return a serve gets more speed and acceleration. */
export const PADDLE_SERVE_SPEED_MULT = 1.3;
export const PADDLE_SERVE_ACCEL_MULT = 1.6;
export const PADDLE_MIN_HEIGHT = 60;
export const PADDLE_MAX_HEIGHT = 130;
/** Energy (lives) each paddle starts a match with. It is never restored between sets. */
export const MAX_ENERGY = 3;

export const BALL_RADIUS = 11;
export const BALL_START_SPEED = 430;
export const BALL_ACCEL = 22;
export const BALL_MAX_SPEED = 880;
export const MAX_BOUNCE_ANGLE = Math.PI / 3;
export const BALL_DEFAULT_COLOR = '#f8fafc';

/** Colour of the universal ball. Any paddle can return it. */
export const UNIVERSAL_COLOR = '#facc15';
/** On a centre-line crossing, 1 in UNIVERSAL_ONE_IN turns the ball universal. */
export const UNIVERSAL_ONE_IN = 4;
/** Colour of the demon ball. No paddle may return it. */
export const DEMON_COLOR = '#ef4444';
/** Colour of the ice ball. It behaves like the demon ball, but freezes the paddle it touches. */
export const ICE_COLOR = '#7dd3fc';
/** Centre-line crossings a paddle stays frozen after it touches the ice ball. */
export const ICE_FREEZE_CROSSINGS = 3;
/** Colour of the mirror ball. It behaves like the demon ball, but reverses the controls of the paddle it touches. */
export const MIRROR_COLOR = '#c084fc';
/** Centre-line crossings the reversed controls last after touching the mirror ball. */
export const MIRROR_TURN_CROSSINGS = 3;
/** Crossings until the next special ball (demon, ice or mirror): random interval between these values. */
export const SPECIAL_MIN_CROSSINGS = 2;
export const SPECIAL_MAX_CROSSINGS = 6;

/** Speed zone grid: the court is split into ZONE_COLS x ZONE_ROWS invisible cells. */
export const ZONE_COLS = 4;
export const ZONE_ROWS = 4;
/** Speed change when the ball enters an active blue zone: it gains 40% speed. */
export const ZONE_BOOST_MULT = 1.4;
/** Speed change when the ball enters an active green zone: it loses 40% speed. */
export const ZONE_SLOW_MULT = 0.6;
/** Ticks between one zone and the next: random interval between these values. */
export const ZONE_MIN_WAIT_TICKS = 120;
export const ZONE_MAX_WAIT_TICKS = 420;
/** Centre-line crossings (turns) each zone appearance lasts before it fades. */
export const ZONE_CROSSINGS = 2;
/**
 * Safety cap in ticks for an active zone. Two crossings normally end an
 * appearance long before this; the range is deliberately generous.
 */
export const ZONE_MIN_LIFE_TICKS = 600;
export const ZONE_MAX_LIFE_TICKS = 720;
/** Colour of the blue speed zone (ball speeds up) and the green speed zone (ball slows down). */
export const ZONE_BOOST_COLOR = '#3b82f6';
export const ZONE_SLOW_COLOR = '#22c55e';
/** Free space in px between the outermost paddle on each side and the speed zone grid. */
export const ZONE_PADDLE_MARGIN = 16;

export const SET_POINTS = 5;
export const SETS_TO_WIN = 3;
export const SET_PAUSE_TICKS = 90;
export const POINT_PAUSE_TICKS = 60;

export interface PaddleState {
  playerId: string;
  side: Side;
  /** Column on its side: 0 is nearest the outer wall, higher columns sit inward. */
  column: number;
  /** Center y of the paddle. It can move over the full court height. */
  y: number;
  /** Vertical velocity in px/s. Paddles accelerate and brake. */
  vy: number;
  /** Colour of the paddle. The ball takes this colour when the paddle must respond. */
  color: string;
  /** Remaining energy, from MAX_ENERGY down to 0. A paddle at 0 is eliminated for the match. */
  energy: number;
  /** Centre-line crossings left before a frozen paddle can move again. 0 means free. */
  frozenCrossings: number;
  /** Centre-line crossings left with reversed controls. 0 means normal controls. */
  invertedCrossings: number;
}

export interface GameState {
  tick: number;
  phase: Phase;
  ball: { x: number; y: number; vx: number; vy: number; color: string; kind: BallKind };
  paddles: PaddleState[];
  points: { left: number; right: number };
  sets: { left: number; right: number };
  setWinner: Side | null;
  winner: Side | null;
  pauseTicks: number;
  /** +1 serves toward the right (right player can hit), -1 toward the left. */
  serveDir: 1 | -1;
  /** True after a serve until the receiver returns the ball. The receiver then gets a movement boost. */
  servePending: boolean;
  /** Player id of the only paddle that can return the ball. Null when the ball is universal or demon. */
  responder: string | null;
  /** Centre-line crossings left until the next special ball (demon, ice or mirror) appears. */
  specialIn: number;
  /** Shaded speed zone of the grid, or null when no zone is active. */
  zone: SpeedZone | null;
  /** Ticks left until the next speed zone activates. */
  zoneIn: number;
}

export type Inputs = Record<string, Direction>;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** X of a paddle column. Columns on a side are PADDLE_GAP pixels apart. */
export function paddleX(side: Side, column: number): number {
  const inset = column * (PADDLE_WIDTH + PADDLE_GAP);
  return side === 'left'
    ? PADDLE_X_OFFSET + inset
    : COURT_WIDTH - PADDLE_X_OFFSET - PADDLE_WIDTH - inset;
}

/** Number of paddles on one side (at least 1). */
export function paddleCount(state: GameState, side: Side): number {
  return state.paddles.filter((p) => p.side === side).length || 1;
}

/** Paddle height for a given number of paddles on a side. One formula for any split. */
export function paddleHeightForCount(count: number): number {
  const safeCount = Math.max(1, count);
  return clamp((COURT_HEIGHT / safeCount) * 0.55, PADDLE_MIN_HEIGHT, PADDLE_MAX_HEIGHT);
}

export function paddleHeightForSide(state: GameState, side: Side): number {
  return paddleHeightForCount(paddleCount(state, side));
}

/** Height of one paddle: its side's base height scaled linearly by its remaining energy. */
export function paddleHeightForPaddle(state: GameState, paddle: PaddleState): number {
  return paddleHeightForSide(state, paddle.side) * (clamp(paddle.energy, 0, MAX_ENERGY) / MAX_ENERGY);
}

/** True when the ball vertically overlaps a paddle of the given height. */
function ballOverlapsPaddleY(ballY: number, paddle: PaddleState, paddleHeight: number): boolean {
  return (
    ballY + BALL_RADIUS >= paddle.y - paddleHeight / 2 &&
    ballY - BALL_RADIUS <= paddle.y + paddleHeight / 2
  );
}

export function buildPaddles(
  leftIds: string[],
  rightIds: string[],
  colors: Record<string, string> = {},
): PaddleState[] {
  const paddles: PaddleState[] = [];
  const sides: Array<[Side, string[]]> = [
    ['left', leftIds],
    ['right', rightIds],
  ];
  for (const [side, ids] of sides) {
    ids.forEach((playerId, column) => {
      paddles.push({
        playerId,
        side,
        column,
        y: COURT_HEIGHT / 2,
        vy: 0,
        color: colors[playerId] ?? (side === 'left' ? '#38bdf8' : '#fb7185'),
        energy: MAX_ENERGY,
        frozenCrossings: 0,
        invertedCrossings: 0,
      });
    });
  }
  return paddles;
}

export function createGameState(
  leftIds: string[],
  rightIds: string[],
  colors: Record<string, string> = {},
): GameState {
  const state: GameState = {
    tick: 0,
    phase: 'playing',
    ball: { x: COURT_WIDTH / 2, y: COURT_HEIGHT / 2, vx: 0, vy: 0, color: BALL_DEFAULT_COLOR, kind: 'normal' },
    paddles: buildPaddles(leftIds, rightIds, colors),
    points: { left: 0, right: 0 },
    sets: { left: 0, right: 0 },
    setWinner: null,
    winner: null,
    pauseTicks: 0,
    serveDir: 1,
    servePending: false,
    responder: null,
    specialIn: SPECIAL_MIN_CROSSINGS + pickIndex(0x5eed, SPECIAL_MAX_CROSSINGS - SPECIAL_MIN_CROSSINGS + 1),
    zone: null,
    zoneIn: 0,
  };
  state.zoneIn = rollZoneWait(state);
  serveBall(state);
  return state;
}

/** Small deterministic mix so the responder choice is random but repeatable. */
function pickIndex(seed: number, length: number): number {
  let x = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) % length;
}

/** Crossings until the next special ball: random interval from the game state. */
function rollSpecialDelay(state: GameState): number {
  const seed =
    state.tick * 7919 +
    state.points.left * 131 +
    state.points.right * 173 +
    state.sets.left * 197 +
    state.sets.right * 211;
  return SPECIAL_MIN_CROSSINGS + pickIndex(seed + 313, SPECIAL_MAX_CROSSINGS - SPECIAL_MIN_CROSSINGS + 1);
}

/** Ticks until the next speed zone activates: random interval from the game state. */
function rollZoneWait(state: GameState): number {
  const seed =
    state.tick * 7919 +
    state.points.left * 131 +
    state.points.right * 173 +
    state.sets.left * 197 +
    state.sets.right * 211;
  return ZONE_MIN_WAIT_TICKS + pickIndex(seed + 421, ZONE_MAX_WAIT_TICKS - ZONE_MIN_WAIT_TICKS + 1);
}

/**
 * Horizontal bounds of the speed zone grid. The grid covers only the centre of
 * the court, between the outermost paddle on the left and on the right, plus
 * ZONE_PADDLE_MARGIN px of free space. Zones never touch a paddle column.
 */
export function zoneBounds(state: GameState): { left: number; right: number } {
  let left = PADDLE_X_OFFSET + PADDLE_WIDTH;
  let right = COURT_WIDTH - PADDLE_X_OFFSET - PADDLE_WIDTH;
  for (const paddle of state.paddles) {
    const x = paddleX(paddle.side, paddle.column);
    if (paddle.side === 'left') left = Math.max(left, x + PADDLE_WIDTH);
    else right = Math.min(right, x);
  }
  return { left: left + ZONE_PADDLE_MARGIN, right: right - ZONE_PADDLE_MARGIN };
}

/** True when the point x, y is inside the grid cell of the zone. */
export function zoneContains(
  state: GameState,
  zone: { col: number; row: number },
  x: number,
  y: number,
): boolean {
  const { left, right } = zoneBounds(state);
  const cellW = (right - left) / ZONE_COLS;
  const cellH = COURT_HEIGHT / ZONE_ROWS;
  return (
    x >= left + zone.col * cellW &&
    x < left + (zone.col + 1) * cellW &&
    y >= zone.row * cellH &&
    y < (zone.row + 1) * cellH
  );
}

/**
 * Activate one random cell of the grid as a speed zone. Blue speeds the ball
 * up when it enters the cell, green slows it down. The cell that holds the
 * ball right now is never picked, so the zone does not fade at once.
 */
function activateZone(state: GameState): void {
  const seed =
    state.tick * 7919 +
    state.points.left * 131 +
    state.points.right * 173 +
    state.sets.left * 197 +
    state.sets.right * 211;
  const { left, right } = zoneBounds(state);
  const cellW = (right - left) / ZONE_COLS;
  const cellH = COURT_HEIGHT / ZONE_ROWS;
  const ballCol = clamp(Math.floor((state.ball.x - left) / cellW), 0, ZONE_COLS - 1);
  const ballRow = clamp(Math.floor(state.ball.y / cellH), 0, ZONE_ROWS - 1);
  const total = ZONE_COLS * ZONE_ROWS;
  let cell = pickIndex(seed + 613, total);
  if (Math.floor(cell / ZONE_COLS) === ballRow && cell % ZONE_COLS === ballCol) {
    cell = (cell + 1) % total;
  }
  const kind: ZoneKind = pickIndex(seed + 811, 2) === 0 ? 'boost' : 'slow';
  const life =
    ZONE_MIN_LIFE_TICKS + pickIndex(seed + 919, ZONE_MAX_LIFE_TICKS - ZONE_MIN_LIFE_TICKS + 1);
  // Fix the arrow direction now, from the incoming ball's travel, for the whole
  // appearance: boost flows with it, slow flows against it.
  const incomingDir: 1 | -1 = state.ball.vx > 0 ? 1 : state.ball.vx < 0 ? -1 : state.serveDir;
  const arrowDir: 1 | -1 = kind === 'boost' ? incomingDir : incomingDir === 1 ? -1 : 1;
  state.zone = {
    col: cell % ZONE_COLS,
    row: Math.floor(cell / ZONE_COLS),
    kind,
    ticksLeft: life,
    arrowDir,
    crossingsLeft: ZONE_CROSSINGS,
  };
  state.zoneIn = 0;
}

/** Change the ball speed by the zone effect, then fade the zone. */
function triggerZone(state: GameState): void {
  const zone = state.zone;
  if (!zone) return;
  const ball = state.ball;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > 0) {
    const factor = zone.kind === 'boost' ? ZONE_BOOST_MULT : ZONE_SLOW_MULT;
    // A blue zone can push the ball past its normal top speed. The ball keeps
    // that speed until a green zone or a new serve brings it down again.
    const next = Math.min(speed * factor, BALL_MAX_SPEED * ZONE_BOOST_MULT);
    const scale = next / speed;
    ball.vx *= scale;
    ball.vy *= scale;
  }
  state.zone = null;
  state.zoneIn = rollZoneWait(state);
}

/**
 * Pick the paddle that must return the ball on the receiving side. With a
 * random chance the ball becomes universal instead: no responder, gold colour,
 * and any paddle on the side it enters can return it.
 */
function chooseResponder(state: GameState, side: Side): void {
  const candidates = state.paddles.filter((p) => p.side === side && p.energy > 0);
  if (candidates.length === 0) {
    state.responder = null;
    state.ball.kind = 'normal';
    state.ball.color = BALL_DEFAULT_COLOR;
    return;
  }
  const seed =
    state.tick * 7919 +
    (side === 'left' ? 17 : 53) +
    state.points.left * 131 +
    state.points.right * 173 +
    state.sets.left * 197 +
    state.sets.right * 211;
  // The universal ball only makes sense when the receiving side has more than
  // one living paddle: with one it would behave like a normal ball.
  if (candidates.length > 1 && pickIndex(seed + 997, UNIVERSAL_ONE_IN) === 0) {
    state.responder = null;
    state.ball.kind = 'universal';
    state.ball.color = UNIVERSAL_COLOR;
    return;
  }
  const chosen = candidates[pickIndex(seed, candidates.length)];
  state.responder = chosen.playerId;
  state.ball.kind = 'normal';
  state.ball.color = chosen.color;
}

/**
 * Turn the ball into a special ball: the demon (red), the ice ball (light
 * blue) or the mirror ball (purple). None has a responder and none may be hit.
 */
function makeSpecialBall(state: GameState): void {
  state.responder = null;
  const seed =
    state.tick * 7919 +
    state.points.left * 131 +
    state.points.right * 173 +
    state.sets.left * 197 +
    state.sets.right * 211;
  const pick = pickIndex(seed + 577, 3);
  if (pick === 0) {
    state.ball.kind = 'demon';
    state.ball.color = DEMON_COLOR;
  } else if (pick === 1) {
    state.ball.kind = 'ice';
    state.ball.color = ICE_COLOR;
  } else {
    state.ball.kind = 'mirror';
    state.ball.color = MIRROR_COLOR;
  }
}

function serveBall(state: GameState): void {
  state.ball.x = COURT_WIDTH / 2;
  state.ball.y = COURT_HEIGHT / 2;
  state.ball.vx = state.serveDir * BALL_START_SPEED;
  state.ball.vy = 0;
  state.servePending = true;
  chooseResponder(state, state.serveDir === 1 ? 'right' : 'left');
}

/** True when this paddle is one that must return the current serve. */
function isServeReceiver(state: GameState, paddle: PaddleState): boolean {
  if (!state.servePending) return false;
  const receiving: Side = state.ball.vx > 0 ? 'right' : 'left';
  if (paddle.side !== receiving) return false;
  // A universal serve can be returned by any paddle on that side.
  return state.ball.kind === 'universal' || state.responder === paddle.playerId;
}

function resetPaddles(state: GameState): void {
  for (const paddle of state.paddles) {
    paddle.y = COURT_HEIGHT / 2;
    paddle.vy = 0;
  }
}

/** Remove one energy point, without going below zero. */
function loseEnergy(paddle: PaddleState): void {
  paddle.energy = clamp(paddle.energy - 1, 0, MAX_ENERGY);
}

/** True while at least one paddle on the side still has energy. */
function sideHasAlivePaddle(state: GameState, side: Side): boolean {
  return state.paddles.some((p) => p.side === side && p.energy > 0);
}

/** End the match because every paddle on one side has run out of energy. */
function finishMatchByElimination(state: GameState, wipedSide: Side): void {
  state.phase = 'matchOver';
  state.winner = wipedSide === 'left' ? 'right' : 'left';
}

function scorePoint(state: GameState, side: Side): void {
  state.points[side]++;
  const loser: Side = side === 'left' ? 'right' : 'left';
  // Serve toward the side that lost the point.
  state.serveDir = loser === 'left' ? -1 : 1;

  if (state.points[side] >= SET_POINTS) {
    state.sets[side]++;
    state.setWinner = side;
    state.pauseTicks = SET_PAUSE_TICKS;
    if (state.sets[side] >= SETS_TO_WIN) {
      state.phase = 'matchOver';
      state.winner = side;
    } else {
      state.phase = 'setOver';
    }
  } else {
    // Brief pause between points, then serve toward the side that lost.
    state.pauseTicks = POINT_PAUSE_TICKS;
  }
  state.ball.x = COURT_WIDTH / 2;
  state.ball.y = COURT_HEIGHT / 2;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.color = BALL_DEFAULT_COLOR;
  state.ball.kind = 'normal';
  state.responder = null;
  state.servePending = false;
  // A lost point resets the freeze and the reversed controls on every paddle.
  for (const paddle of state.paddles) {
    paddle.frozenCrossings = 0;
    paddle.invertedCrossings = 0;
  }
  // A point also clears the active speed zone and picks a new wait.
  state.zone = null;
  state.zoneIn = rollZoneWait(state);
}

function startNextSet(state: GameState): void {
  state.points.left = 0;
  state.points.right = 0;
  state.setWinner = null;
  state.phase = 'playing';
  serveBall(state);
  resetPaddles(state);
}

/**
 * Move one paddle by one tick for a given input direction. Used by `step` and
 * by the client to predict its own paddle. Mutates the paddle.
 */
export function stepPaddle(state: GameState, paddle: PaddleState, input: number): void {
  const paddleHeight = paddleHeightForPaddle(state, paddle);
  // A frozen paddle ignores input and brakes to a stop. A paddle with
  // reversed controls from the mirror ball moves opposite to its input.
  const frozen = paddle.frozenCrossings > 0;
  let dir: number = frozen ? 0 : input;
  if (!frozen && paddle.invertedCrossings > 0) dir = -dir;
  const boost = !frozen && isServeReceiver(state, paddle);
  const maxSpeed = PADDLE_SPEED * (boost ? PADDLE_SERVE_SPEED_MULT : 1);
  const accel = PADDLE_ACCEL * (boost ? PADDLE_SERVE_ACCEL_MULT : 1);
  const target = dir * maxSpeed;
  if (paddle.vy < target) paddle.vy = Math.min(target, paddle.vy + accel * DT);
  else if (paddle.vy > target) paddle.vy = Math.max(target, paddle.vy - accel * DT);

  const minY = paddleHeight / 2;
  const maxY = COURT_HEIGHT - paddleHeight / 2;
  paddle.y = clamp(paddle.y + paddle.vy * DT, minY, maxY);
  if ((paddle.y <= minY && paddle.vy < 0) || (paddle.y >= maxY && paddle.vy > 0)) {
    paddle.vy = 0;
  }
}

/** Advance the simulation by one fixed tick. Mutates the state. */
export function step(state: GameState, inputs: Inputs): void {
  state.tick++;

  if (state.phase === 'matchOver') return;

  if (state.phase === 'setOver') {
    state.pauseTicks--;
    if (state.pauseTicks <= 0) startNextSet(state);
    return;
  }

  // 1. Paddles: free movement over the full court height, with acceleration.
  // The paddle that must return a serve gets more acceleration and speed.
  for (const paddle of state.paddles) {
    stepPaddle(state, paddle, inputs[paddle.playerId] ?? 0);
  }

  // Pause between points: keep the ball stopped, then serve.
  if (state.pauseTicks > 0) {
    state.pauseTicks--;
    if (state.pauseTicks <= 0) serveBall(state);
    return;
  }

  // 2. Speed zone timers: count down the wait for the next zone, or the life
  // of the active one. The timers stop during pauses (the early returns).
  if (state.zone) {
    state.zone.ticksLeft--;
    if (state.zone.ticksLeft <= 0) {
      state.zone = null;
      state.zoneIn = rollZoneWait(state);
    }
  } else if (state.zoneIn > 0) {
    state.zoneIn--;
    if (state.zoneIn <= 0) activateZone(state);
  }

  // 3. Ball: light acceleration with a speed cap, then move. A ball already
  // above the top speed (from a blue zone) keeps its speed.
  const ball = state.ball;
  const prevX = ball.x;
  let speed = Math.hypot(ball.vx, ball.vy);
  if (speed > 0 && speed < BALL_MAX_SPEED) {
    const nextSpeed = Math.min(speed + BALL_ACCEL * DT, BALL_MAX_SPEED);
    const scale = nextSpeed / speed;
    ball.vx *= scale;
    ball.vy *= scale;
    speed = nextSpeed;
  }
  ball.x += ball.vx * DT;
  ball.y += ball.vy * DT;

  // 4. Walls (top and bottom).
  if (ball.y - BALL_RADIUS < 0) {
    ball.y = BALL_RADIUS;
    ball.vy = Math.abs(ball.vy);
  }
  if (ball.y + BALL_RADIUS > COURT_HEIGHT) {
    ball.y = COURT_HEIGHT - BALL_RADIUS;
    ball.vy = -Math.abs(ball.vy);
  }

  // 5. Special balls (demon, ice, mirror): the back walls bounce them back
  // into the court.
  if (ball.kind === 'demon' || ball.kind === 'ice' || ball.kind === 'mirror') {
    if (ball.x - BALL_RADIUS < 0) {
      ball.x = BALL_RADIUS;
      ball.vx = Math.abs(ball.vx);
    } else if (ball.x + BALL_RADIUS > COURT_WIDTH) {
      ball.x = COURT_WIDTH - BALL_RADIUS;
      ball.vx = -Math.abs(ball.vx);
    }
  }

  // Speed zone: the first time the ball centre enters the shaded cell, the
  // ball gains or loses 40% speed and the zone fades.
  if (state.zone && zoneContains(state, state.zone, ball.x, ball.y)) {
    triggerZone(state);
    speed = Math.hypot(ball.vx, ball.vy);
  }

  // 6. Centre line: the ball changes colour and picks a random responder, or
  // becomes universal. Every few crossings a special ball (demon, ice or
  // mirror) appears instead. When a special ball comes back across the line,
  // the ball type is decided again. Every crossing also lowers the freeze and
  // the reversed controls on every paddle by one step, and counts down the
  // active speed zone: each appearance lasts ZONE_CROSSINGS crossings.
  const midX = COURT_WIDTH / 2;
  if ((prevX < midX && ball.x >= midX) || (prevX > midX && ball.x <= midX)) {
    if (state.zone && state.zone.crossingsLeft !== undefined) {
      state.zone.crossingsLeft--;
      if (state.zone.crossingsLeft <= 0) {
        state.zone = null;
        state.zoneIn = rollZoneWait(state);
      }
    }
    const receiving: Side = ball.vx > 0 ? 'right' : 'left';
    const special = ball.kind === 'demon' || ball.kind === 'ice' || ball.kind === 'mirror';
    for (const paddle of state.paddles) {
      if (paddle.frozenCrossings > 0) paddle.frozenCrossings--;
      if (paddle.invertedCrossings > 0) paddle.invertedCrossings--;
    }
    if (special) {
      state.specialIn = rollSpecialDelay(state);
      chooseResponder(state, receiving);
    } else if (state.specialIn <= 1) {
      makeSpecialBall(state);
    } else {
      state.specialIn--;
      chooseResponder(state, receiving);
    }
  }

  // 7. Paddles. A demon ball must not be returned: the paddle that touches it
  // loses one energy point and gives the point to the other side. The ice and
  // mirror balls also must not be returned: touching the ice ball freezes the
  // paddle, touching the mirror ball reverses its controls, and the ball keeps
  // flying. Otherwise only the chosen responder can hit the ball, and a
  // universal ball can be hit by any paddle on its side; returning it restores
  // one energy point to every living paddle on that side at a compatible height.
  for (const paddle of state.paddles) {
    // A paddle with no energy is eliminated and cannot touch the ball.
    if (paddle.energy <= 0) continue;
    const demon = ball.kind === 'demon';
    const ice = ball.kind === 'ice';
    const mirror = ball.kind === 'mirror';
    if (!demon && !ice && !mirror && state.responder !== null && paddle.playerId !== state.responder) continue;
    if (paddle.side === 'left' && ball.vx >= 0) continue;
    if (paddle.side === 'right' && ball.vx <= 0) continue;

    const px = paddleX(paddle.side, paddle.column);
    const paddleHeight = paddleHeightForPaddle(state, paddle);

    const overlapsX =
      ball.x + BALL_RADIUS >= px && ball.x - BALL_RADIUS <= px + PADDLE_WIDTH;
    const overlapsY = ballOverlapsPaddleY(ball.y, paddle, paddleHeight);
    if (!overlapsX || !overlapsY) continue;

    if (demon) {
      const wipedSide = paddle.side;
      loseEnergy(paddle);
      scorePoint(state, wipedSide === 'left' ? 'right' : 'left');
      if (!sideHasAlivePaddle(state, wipedSide)) finishMatchByElimination(state, wipedSide);
      return;
    }
    if (ice) {
      paddle.frozenCrossings = ICE_FREEZE_CROSSINGS;
      continue;
    }
    if (mirror) {
      paddle.invertedCrossings = MIRROR_TURN_CROSSINGS;
      continue;
    }

    if (ball.kind === 'universal') {
      // Every living paddle on this side at a compatible height shares the
      // energy bonus, so the innermost column cannot monopolise it. With a
      // single compatible paddle this is just the paddle returning the ball.
      for (const candidate of state.paddles) {
        if (candidate.side !== paddle.side || candidate.energy <= 0) continue;
        const candidateHeight = paddleHeightForPaddle(state, candidate);
        if (!ballOverlapsPaddleY(ball.y, candidate, candidateHeight)) continue;
        candidate.energy = clamp(candidate.energy + 1, 0, MAX_ENERGY);
      }
    }

    const offset = clamp((ball.y - paddle.y) / (paddleHeight / 2), -1, 1);
    const angle = offset * MAX_BOUNCE_ANGLE;
    const dirX = paddle.side === 'left' ? 1 : -1;
    ball.vx = dirX * Math.cos(angle) * speed;
    ball.vy = Math.sin(angle) * speed;
    ball.x =
      paddle.side === 'left' ? px + PADDLE_WIDTH + BALL_RADIUS : px - BALL_RADIUS;
    state.servePending = false;
    break;
  }

  // 8. Scoring: ball crosses the left or right edge. A normal ball that gets
  // past its responder costs that paddle one energy point; the responder must
  // be read now, before scorePoint clears it.
  if (ball.x + BALL_RADIUS < 0 || ball.x - BALL_RADIUS > COURT_WIDTH) {
    const concedingSide: Side = ball.x + BALL_RADIUS < 0 ? 'left' : 'right';
    const scoringSide: Side = concedingSide === 'left' ? 'right' : 'left';
    if (ball.kind === 'normal' && state.responder !== null) {
      const responder = state.paddles.find((p) => p.playerId === state.responder);
      if (responder) loseEnergy(responder);
    }
    scorePoint(state, scoringSide);
    if (!sideHasAlivePaddle(state, concedingSide)) finishMatchByElimination(state, concedingSide);
  }
}

/** Small stable hash so each bot has its own wobble. */
function hashText(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) % 100003;
  }
  return hash;
}

/**
 * Rudimentary AI for a bot paddle. The chosen responder chases the ball: it
 * predicts where the ball will arrive (with wall bounces) and moves toward
 * that point, with a small wobble so it is not perfect. For a universal ball,
 * every bot on the receiving side chases it. Other bots return to the centre
 * of the court.
 */
export function botDirection(state: GameState, playerId: string): Direction {
  if (state.phase !== 'playing' || state.pauseTicks > 0) return 0;
  const paddle = state.paddles.find((p) => p.playerId === playerId);
  if (!paddle || paddle.energy <= 0) return 0;

  const paddleHeight = paddleHeightForPaddle(state, paddle);
  let target = COURT_HEIGHT / 2;

  const ball = state.ball;
  const approaching = paddle.side === 'left' ? ball.vx < 0 : ball.vx > 0;
  if (ball.kind === 'demon' || ball.kind === 'ice' || ball.kind === 'mirror') {
    // Dodge the special ball: move away from it, to the nearest end of the court.
    const ballHalf: Side = ball.x < COURT_WIDTH / 2 ? 'left' : 'right';
    if (paddle.side === ballHalf) {
      target = paddle.y <= ball.y ? paddleHeight / 2 : COURT_HEIGHT - paddleHeight / 2;
    }
  } else if (approaching && ball.vx !== 0 && (ball.kind === 'universal' || state.responder === playerId)) {
    // A universal ball is chased by every bot on that side.
    const hitX = paddleX(paddle.side, paddle.column) + PADDLE_WIDTH / 2;
    const time = (hitX - ball.x) / ball.vx;
    if (time > 0) {
      const rawY = ball.y + ball.vy * time;
      // Mirror the path between the top and bottom walls.
      const minY = BALL_RADIUS;
      const span = COURT_HEIGHT - 2 * BALL_RADIUS;
      let folded = (rawY - minY) % (2 * span);
      if (folded < 0) folded += 2 * span;
      if (folded > span) folded = 2 * span - folded;
      target = minY + folded;
    }
    // Aim error: a slow wobble of about one paddle height, so the bot misses sometimes.
    const seed = hashText(playerId) % 628;
    target += Math.sin(state.tick * 0.03 + seed) * paddleHeight * 0.7;
  }

  target = clamp(target, paddleHeight / 2, COURT_HEIGHT - paddleHeight / 2);
  const diff = target - paddle.y;
  // Wide enough that the paddle brakes before it overshoots its target, and
  // wide enough that a small drift of the target does not make it twitch.
  if (Math.abs(diff) < 24) return 0;
  const dir: Direction = diff < 0 ? -1 : 1;
  // Reversed controls from the mirror ball: send the opposite input so the
  // bot still moves toward its target.
  return paddle.invertedCrossings > 0 ? (dir === 1 ? -1 : 1) : dir;
}

/** Deep copy of the state, used for snapshots. */
export function cloneState(state: GameState): GameState {
  return {
    ...state,
    ball: { ...state.ball },
    points: { ...state.points },
    sets: { ...state.sets },
    paddles: state.paddles.map((p) => ({ ...p })),
    zone: state.zone ? { ...state.zone } : null,
  };
}
