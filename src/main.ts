import './style.css';
import {
  BALL_MAX_SPEED,
  BALL_RADIUS,
  COURT_HEIGHT,
  COURT_WIDTH,
  MAX_ENERGY,
  PADDLE_SPEED,
  PADDLE_WIDTH,
  TICK_RATE,
  UNIVERSAL_COLOR,
  ZONE_BOOST_COLOR,
  ZONE_COLS,
  ZONE_ROWS,
  ZONE_SLOW_COLOR,
  clamp,
  DT,
  createGameState,
  paddleHeightForPaddle,
  paddleX,
  step,
  stepPaddle,
  botDirection,
  zoneBounds,
  type BallKind,
  type Direction,
  type GameState,
  type Inputs,
  type Phase,
  type Side,
  type ZoneKind,
} from '../shared/simulation';
import { MAX_BOTS, playerColor, type ClientMessage, type PlayerView, type RoomSummary, type RoomView, type ServerMessage } from '../shared/protocol';
import { createPostFx } from './postfx';
import { isSoundEnabled, playSound, setSoundEnabled } from './sound';

// Dev: the Vite client talks to the game server on port 3000.
// Production: the same server serves the client, so use the same origin (wss on https).
const WS_URL =
  (import.meta.env.VITE_WS_URL as string | undefined) ??
  (import.meta.env.DEV
    ? `ws://${location.hostname || '127.0.0.1'}:3000/ws`
    : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

/** Write text only when it changes, so per-tick HUD updates touch no DOM. */
function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

const menuEl = el<HTMLElement>('menu');
const lobbyEl = el<HTMLElement>('lobby');
const gameEl = el<HTMLElement>('game');

const nameInput = el<HTMLInputElement>('name');
nameInput.focus({ preventScroll: true });
const arcadeKeyboard = el<HTMLElement>('arcade-keyboard');
const codeInput = el<HTMLInputElement>('code');
const singleBtn = el<HTMLButtonElement>('single');
const multiBtn = el<HTMLButtonElement>('multi');
const singleSection = el<HTMLElement>('single-section');
const multiSection = el<HTMLElement>('multi-section');
const singleBotsInput = el<HTMLInputElement>('single-bots');
const botsMinusBtn = el<HTMLButtonElement>('bots-minus');
const botsPlusBtn = el<HTMLButtonElement>('bots-plus');
const singlePlayBtn = el<HTMLButtonElement>('single-play');
const createBtn = el<HTMLButtonElement>('create');
const joinBtn = el<HTMLButtonElement>('join');
const roomListEl = el<HTMLUListElement>('room-list');
const noRoomsEl = el<HTMLParagraphElement>('no-rooms');
const menuError = el<HTMLParagraphElement>('menu-error');

const roomCodeEl = el<HTMLElement>('room-code');
const leftList = el<HTMLUListElement>('left-list');
const rightList = el<HTMLUListElement>('right-list');
const readyBtn = el<HTMLButtonElement>('ready');
const startBtn = el<HTMLButtonElement>('start');
const botsRow = el<HTMLElement>('bots-row');
const botsInput = el<HTMLInputElement>('bots');
const botsBtn = el<HTMLButtonElement>('bots-btn');
const lobbyStatus = el<HTMLParagraphElement>('lobby-status');
const lobbyError = el<HTMLParagraphElement>('lobby-error');

const leftNamesEl = el<HTMLElement>('left-names');
const rightNamesEl = el<HTMLElement>('right-names');
const scoreEl = el<HTMLElement>('score');
const gameStatus = el<HTMLParagraphElement>('game-status');
const gameError = el<HTMLParagraphElement>('game-error');
const againBtn = el<HTMLButtonElement>('again');
const matchActionsEl = el<HTMLElement>('match-actions');
const rematchBtn = el<HTMLButtonElement>('rematch');
const matchLobbyBtn = el<HTMLButtonElement>('match-lobby');
const eliminationActionsEl = el<HTMLElement>('elimination-actions');
const keepWatchingBtn = el<HTMLButtonElement>('keep-watching');
const eliminationLobbyBtn = el<HTMLButtonElement>('elimination-lobby');
const settingsBtn = el<HTMLButtonElement>('settings-btn');
const settingsMenu = el<HTMLElement>('settings-menu');
const quitToMenuBtn = el<HTMLButtonElement>('quit-to-menu');
const soundToggleBtn = el<HTMLButtonElement>('sound-toggle');
const ballAnnounce = el<HTMLElement>('ball-announce');
const scorePopLeft = el<HTMLElement>('score-pop-left');
const scorePopRight = el<HTMLElement>('score-pop-right');
const resultAnnounce = el<HTMLElement>('result-announce');
const playerAnnounce = el<HTMLElement>('player-announce');
const canvas = el<HTMLCanvasElement>('court');
// Opaque court and lower composition latency.
const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true })!;
// WebGL post-processing overlay (preset from shader-demo.html). Null when WebGL
// is unavailable: the plain Canvas 2D court below is shown unchanged.
const postfxCanvas = el<HTMLCanvasElement>('postfx');
const postFx = createPostFx(postfxCanvas, canvas);
if (postFx) postfxCanvas.classList.remove('hidden');

let ws: WebSocket | null = null;
let playerId = '';
let room: RoomView | null = null;
let availableRooms: RoomSummary[] = [];
let state: GameState | null = null;
/** True while an intentional exit to the menu closes the socket (no error). */
let intentionalQuit = false;
/** Last points shown by the big score pops; null until the first score of a match. */
let lastScorePopPoints: { left: number; right: number } | null = null;
/** Last ball kind seen by the HUD, for flying transformation announcements. */
let lastBallKind: BallKind | null = null;
/** Signature of the top-bar names/energy dots, so HUD rebuilds only on change. */
let hudNamesSignature = '';
/** Energy by player id in the previous HUD snapshot, for gain/loss events. */
const prevEnergies = new Map<string, number>();
/** Phase seen by the previous result announcement; null until the first snapshot. */
let lastResultPhase: Phase | null = null;
/** True while the local player's own elimination GAME OVER is on screen. */
let personalGameOver = false;
/** True after an eliminated non-host leaves the match view to watch from the lobby. */
let spectatorLobby = false;

/** Previous snapshot data used to detect sound events (hits, zones, phases). */
interface PrevSoundState {
  vx: number;
  vy: number;
  x: number;
  y: number;
  phase: Phase;
  pointsTotal: number;
  zoneRect: { minX: number; minY: number; maxX: number; maxY: number; kind: ZoneKind } | null;
}
let prevSoundState: PrevSoundState | null = null;

// Single-player mode runs the simulation locally, without a server room.
let singleMode = false;
let singleHumanId = '';
let singlePlayers: PlayerView[] = [];
let singleInputs: Inputs = {};
let singleState: GameState | null = null;
let singleTickCount = 0;
let singleColorCounter = 0;
let singleBotCounter = 1;
let singleLoop: ReturnType<typeof setInterval> | null = null;
let screen: 'menu' | 'lobby' | 'game' = 'menu';

function showScreen(next: 'menu' | 'lobby' | 'game'): void {
  screen = next;
  menuEl.classList.toggle('hidden', next !== 'menu');
  lobbyEl.classList.toggle('hidden', next !== 'lobby');
  gameEl.classList.toggle('hidden', next !== 'game');
}

function connect(): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(WS_URL);
    socket.addEventListener(
      'open',
      () => {
        socket.send(JSON.stringify({ type: 'ping', t: performance.now() } satisfies ClientMessage));
        resolve(socket);
      },
      { once: true },
    );
    socket.addEventListener('error', () => reject(new Error('Cannot connect to the game server.')), {
      once: true,
    });
    socket.addEventListener('message', (event) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      handleServerMessage(msg);
    });
    socket.addEventListener('close', () => {
      if (singleMode) return;
      if (ws === socket) {
        ws = null;
        resetInput();
        room = null;
        state = null;
        resetSnapshots();
        showScreen('menu');
        menuError.textContent = intentionalQuit ? '' : 'Connection lost.';
        intentionalQuit = false;
      }
    });
  });
}

let connecting: Promise<WebSocket> | null = null;

async function ensureSocket(): Promise<WebSocket> {
  if (ws && ws.readyState === WebSocket.OPEN) return ws;
  // Share one connection attempt, so a double click cannot open two sockets.
  if (!connecting) {
    connecting = connect().finally(() => {
      connecting = null;
    });
  }
  ws = await connecting;
  return ws;
}

function send(message: ClientMessage): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function myPlayer(): PlayerView | undefined {
  return room?.players.find((p) => p.id === playerId);
}

function handleServerMessage(msg: ServerMessage): void {
  if (singleMode) return;
  switch (msg.type) {
    case 'rooms':
      availableRooms = msg.rooms;
      renderRoomList();
      return;

    case 'joined':
      playerId = msg.playerId;
      room = msg.room;
      cacheRoomLookup();
      state = null;
      resetSnapshots();
      menuError.textContent = '';
      lobbyError.textContent = '';
      renderLobby();
      showScreen('lobby');
      return;

    case 'room':
      room = msg.room;
      cacheRoomLookup();
      if (room.phase === 'lobby') {
        state = null;
        resetSnapshots();
        resetInput();
        lobbyError.textContent = '';
        gameError.textContent = '';
        renderLobby();
        showScreen('lobby');
      } else {
        updateHud();
      }
      return;

    case 'state':
      // A lower tick means a fresh match (rematch): drop the old match's HUD state.
      if (state && msg.state.tick < state.tick) resetSnapshots();
      state = msg.state;
      pushSnapshot(msg.state);
      reconcilePrediction(msg.state);
      if (screen !== 'game' && !spectatorLobby) showScreen('game');
      updateHud();
      // Re-check the touch direction as the paddle moves toward the finger.
      pushInput();
      return;

    case 'pong': {
      const sample = performance.now() - msg.t;
      if (sample >= 0 && sample < 5000) rttMs = rttMs === 0 ? sample : rttMs * 0.8 + sample * 0.2;
      return;
    }

    case 'error':
      if (screen === 'menu') menuError.textContent = msg.message;
      else if (screen === 'lobby') lobbyError.textContent = msg.message;
      else gameError.textContent = msg.message;
      return;
  }
}

function renderRoomList(): void {
  roomListEl.replaceChildren();
  noRoomsEl.classList.toggle('hidden', availableRooms.length > 0);
  for (const r of availableRooms) {
    const li = document.createElement('li');
    const info = document.createElement('span');
    info.textContent = `${r.code} - host ${r.hostName} (${r.playerCount} player${r.playerCount === 1 ? '' : 's'})`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Join';
    btn.addEventListener('click', () => {
      menuError.textContent = '';
      void withSocket(() => send({ type: 'joinRoom', code: r.code, name: nameInput.value }));
    });
    li.append(info, btn);
    roomListEl.append(li);
  }
}

function renderLobby(): void {
  if (!room) return;
  roomCodeEl.textContent = room.code;
  const roomCodeRow = roomCodeEl.parentElement;
  if (roomCodeRow) roomCodeRow.classList.toggle('hidden', singleMode);
  leftList.replaceChildren();
  rightList.replaceChildren();
  const me = myPlayer();
  const isHost = Boolean(me?.isHost);

  for (const player of room.players) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'player-name';
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = player.color;
    const label = document.createElement('span');
    label.textContent = player.name + (player.id === playerId ? ' (you)' : '');
    name.append(swatch, label);
    const tags = document.createElement('span');
    tags.className = 'tag';
    const parts: string[] = [];
    if (player.isHost) parts.push('host');
    if (player.isBot) parts.push('AI');
    else if (player.ready) parts.push('ready');
    tags.textContent = parts.join(' · ');
    const meta = document.createElement('span');
    meta.className = 'player-right';
    meta.append(tags);
    const canMove = isHost || player.id === playerId;
    if (canMove || (isHost && player.isBot)) {
      const controls = document.createElement('span');
      controls.className = 'player-controls';
      if (canMove) {
        const destination: Side = player.side === 'left' ? 'right' : 'left';
        const moveBtn = document.createElement('button');
        moveBtn.type = 'button';
        moveBtn.className = 'icon-btn move-btn';
        moveBtn.textContent = player.side === 'left' ? '>' : '<';
        moveBtn.setAttribute('aria-label', `Move ${player.name} to the ${destination} group`);
        moveBtn.title = `Move to the ${destination} group`;
        moveBtn.addEventListener('click', () => movePlayer(player.id, destination));
        controls.append(moveBtn);
      }
      if (isHost && player.isBot) {
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'icon-btn remove-btn';
        removeBtn.textContent = 'X';
        removeBtn.setAttribute('aria-label', `Remove ${player.name}`);
        removeBtn.title = `Remove ${player.name}`;
        removeBtn.addEventListener('click', () => removeBotPlayer(player.id));
        controls.append(removeBtn);
      }
      meta.append(controls);
    }
    li.append(name, meta);
    (player.side === 'left' ? leftList : rightList).append(li);
  }

  const left = room.players.filter((p) => p.side === 'left');
  const right = room.players.filter((p) => p.side === 'right');

  readyBtn.textContent = me?.ready ? 'Cancel ready' : 'Ready';
  readyBtn.disabled = !me;
  readyBtn.classList.toggle('hidden', isHost);
  startBtn.disabled = !(isHost && left.length > 0 && right.length > 0);

  botsRow.classList.toggle('hidden', !isHost);
  botsInput.max = String(MAX_BOTS);
  if (isHost && document.activeElement !== botsInput) {
    botsInput.value = String(room.players.filter((p) => p.isBot).length);
  }

  if (left.length === 0 || right.length === 0) {
    lobbyStatus.textContent = isHost
      ? 'Both groups need at least one player. Use the arrows to move a player, or add AI players.'
      : 'Both groups need at least one player. Waiting for the host.';
  } else if (isHost) {
    lobbyStatus.textContent =
      'You are the host. Use the arrows to move players between groups and X to remove an AI player, then press Start match.';
  } else {
    const host = room.players.find((p) => p.isHost);
    lobbyStatus.textContent = host
      ? `Waiting for ${host.name} to start the match. Use the arrow on your row to change group.`
      : 'Waiting for the host.';
  }
}

/** Briefly show the current points huge over each half when the score changes. */
function showScorePops(points: { left: number; right: number }, phase: Phase): void {
  if (lastScorePopPoints && lastScorePopPoints.left === points.left && lastScorePopPoints.right === points.right) {
    return;
  }
  // A fresh match or set starts at 0-0: never pop the zeros or stale numbers.
  if (points.left === 0 && points.right === 0) {
    lastScorePopPoints = { left: 0, right: 0 };
    scorePopLeft.className = 'score-pop left';
    scorePopLeft.textContent = '';
    scorePopRight.className = 'score-pop right';
    scorePopRight.textContent = '';
    return;
  }
  const prevPoints = lastScorePopPoints;
  lastScorePopPoints = { left: points.left, right: points.right };
  if (!prevPoints) return;
  if (phase === 'playing') {
    const scorer =
      points.left > prevPoints.left ? 'left' : points.right > prevPoints.right ? 'right' : null;
    if (scorer) playSound(scorer === myPlayer()?.side ? 'scoreGood' : 'scoreBad');
  }
  const pops: Array<[HTMLElement, number]> = [
    [scorePopLeft, points.left],
    [scorePopRight, points.right],
  ];
  for (const [node, value] of pops) {
    node.textContent = String(value);
    node.classList.remove('show');
    void node.offsetWidth; // restart the CSS animation
    node.classList.add('show');
  }
}

const BALL_ANNOUNCE_LABELS: Record<BallKind, string | null> = {
  normal: null,
  ice: 'ICE BALL!',
  demon: 'FIRE BALL!',
  mirror: 'MIRROR BALL!',
  universal: 'BONUS BALL!',
};

/** Fly in a big label when the ball transforms into a special/bonus kind. */
function showBallAnnounce(kind: BallKind): void {
  if (kind === lastBallKind) return;
  lastBallKind = kind;
  const label = BALL_ANNOUNCE_LABELS[kind];
  if (!label) return;
  ballAnnounce.textContent = label;
  ballAnnounce.className = `ball-announce ${kind}`;
  void ballAnnounce.offsetWidth; // restart the flight animation on re-add
  ballAnnounce.classList.add('show');
  const sound: Record<Exclude<BallKind, 'normal'>, Parameters<typeof playSound>[0]> = {
    ice: 'ice',
    demon: 'fire',
    mirror: 'mirror',
    universal: 'bonus',
  };
  playSound(sound[kind as Exclude<BallKind, 'normal'>]);
}

/** Show the big end-of-set/match notice for the local player's side. */
function showResultAnnounce(kind: 'win' | 'gameover', scope: 'set' | 'match'): void {
  resultAnnounce.textContent = kind === 'win' ? 'WIN' : 'GAME OVER';
  resultAnnounce.className = `result-announce ${kind} ${scope}`;
  void resultAnnounce.offsetWidth; // restart the entrance animation
  resultAnnounce.classList.add('show');
}

function updateResultAnnounce(s: GameState): void {
  if (lastResultPhase === null) {
    lastResultPhase = s.phase;
    return;
  }
  if (s.phase === lastResultPhase) return;
  const prevPhase = lastResultPhase;
  lastResultPhase = s.phase;
  if (prevPhase === 'matchOver' && s.phase === 'playing') {
    resultAnnounce.className = 'result-announce';
    resultAnnounce.textContent = '';
    return;
  }
  const mySide = myPlayer()?.side;
  if (!mySide) return;
  if (s.phase === 'matchOver') {
    personalGameOver = false;
    eliminationActionsEl.classList.add('hidden');
    showResultAnnounce(s.winner === mySide ? 'win' : 'gameover', 'match');
  } else if (s.phase === 'setOver' && s.setWinner === mySide) {
    personalGameOver = false;
    eliminationActionsEl.classList.add('hidden');
    showResultAnnounce('win', 'set');
  }
}

/** Show a smaller GAME OVER notice for one eliminated player. */
function showPlayerAnnounce(paddle: GameState['paddles'][number]): void {
  const player = room?.players.find((p) => p.id === paddle.playerId);
  playerAnnounce.textContent = `${player?.name ?? paddle.playerId} GAME OVER`;
  playerAnnounce.className = `player-announce ${paddle.side}`;
  playerAnnounce.style.color = paddle.color;
  void playerAnnounce.offsetWidth; // restart the animation
  playerAnnounce.classList.add('show');
}

/** Detect energy gains/losses between HUD snapshots (sounds, eliminations). */
function updateEnergyEvents(s: GameState): void {
  let lost = false;
  let gained = false;
  const eliminated: GameState['paddles'][number][] = [];
  const current = new Map<string, number>();
  for (const paddle of s.paddles) {
    current.set(paddle.playerId, paddle.energy);
    const prev = prevEnergies.get(paddle.playerId);
    if (prev === undefined) continue;
    if (paddle.energy < prev) {
      lost = true;
      if (prev > 0 && paddle.energy === 0) eliminated.push(paddle);
    } else if (paddle.energy > prev) {
      gained = true;
    }
  }
  prevEnergies.clear();
  for (const [id, energy] of current) prevEnergies.set(id, energy);

  if (lost) playSound('energyLose');
  if (gained) playSound('energyGain');
  // An elimination that ends the match is covered by the general notice.
  if (s.phase === 'matchOver') return;
  for (const paddle of eliminated) {
    if (paddle.playerId === playerId) {
      // Your own elimination gets the main GAME OVER, only on your screen.
      personalGameOver = true;
      showResultAnnounce('gameover', 'match');
      eliminationActionsEl.classList.remove('hidden');
    } else {
      showPlayerAnnounce(paddle);
    }
  }
}

/** Detect gameplay sound events by comparing consecutive HUD snapshots. */
function updateSoundEvents(s: GameState): void {
  const prev = prevSoundState;
  const pointsTotal = s.points.left + s.points.right + s.sets.left + s.sets.right;
  if (prev) {
    const mySide = myPlayer()?.side;
    const flipped = (a: number, b: number) => a !== 0 && b !== 0 && Math.sign(a) !== Math.sign(b);
    // Serve: ball leaves the centre after a pause.
    if (
      prev.vx === 0 && s.ball.vx !== 0 && s.servePending &&
      s.ball.x > COURT_WIDTH / 2 - 60 && s.ball.x < COURT_WIDTH / 2 + 60
    ) {
      playSound('serve');
    }
    // Paddle hit: horizontal direction reverses near a paddle column.
    if (
      flipped(prev.vx, s.ball.vx) &&
      (s.ball.kind === 'normal' || s.ball.kind === 'universal') &&
      (s.ball.x < 240 || s.ball.x > COURT_WIDTH - 240)
    ) {
      playSound('paddle');
    }
    // Wall bounce: vertical direction reverses near the top/bottom.
    if (flipped(prev.vy, s.ball.vy) && (s.ball.y < 48 || s.ball.y > COURT_HEIGHT - 48)) {
      playSound('wall');
    }
    // Zone consumed by the ball: it vanished while the ball is inside its cell
    // and no point was scored in the same step.
    if (prev.zoneRect && !s.zone && s.phase === 'playing' && pointsTotal === prev.pointsTotal) {
      const r = prev.zoneRect;
      const insideNow =
        s.ball.x >= r.minX - 24 && s.ball.x <= r.maxX + 24 &&
        s.ball.y >= r.minY - 24 && s.ball.y <= r.maxY + 24;
      const insideBefore =
        prev.x >= r.minX - 24 && prev.x <= r.maxX + 24 &&
        prev.y >= r.minY - 24 && prev.y <= r.maxY + 24;
      if (insideNow && !insideBefore) playSound(r.kind === 'boost' ? 'zoneBoost' : 'zoneSlow');
    }
    // Set / match results.
    if (prev.phase !== 'setOver' && s.phase === 'setOver') {
      playSound(s.setWinner === mySide ? 'setWin' : 'setLose');
    }
    if (prev.phase !== 'matchOver' && s.phase === 'matchOver') {
      playSound(s.winner === mySide ? 'matchWin' : 'matchLose');
    }
  }
  let zoneRect: PrevSoundState['zoneRect'] = null;
  if (s.zone) {
    const bounds = zoneBounds(s);
    const cellW = (bounds.right - bounds.left) / ZONE_COLS;
    const cellH = COURT_HEIGHT / ZONE_ROWS;
    const minX = bounds.left + s.zone.col * cellW;
    const minY = s.zone.row * cellH;
    zoneRect = { minX, minY, maxX: minX + cellW, maxY: minY + cellH, kind: s.zone.kind };
  }
  prevSoundState = {
    vx: s.ball.vx,
    vy: s.ball.vy,
    x: s.ball.x,
    y: s.ball.y,
    phase: s.phase,
    pointsTotal,
    zoneRect,
  };
}

/** Render each player's name in the top bar with three energy dots beside it. */
function renderHudNames(s: GameState | null): void {
  if (!room) return;
  const energyById = new Map<string, number>();
  for (const paddle of s?.paddles ?? []) energyById.set(paddle.playerId, paddle.energy);
  const signature = room.players
    .map((p) => `${p.id}:${p.side}:${p.name}:${p.color}:${energyById.get(p.id) ?? MAX_ENERGY}`)
    .join('|');
  if (signature === hudNamesSignature) return;
  hudNamesSignature = signature;

  leftNamesEl.replaceChildren();
  rightNamesEl.replaceChildren();
  const counts: Record<Side, number> = { left: 0, right: 0 };
  for (const player of room.players) {
    const container = player.side === 'left' ? leftNamesEl : rightNamesEl;
    if (counts[player.side] > 0) container.append(document.createTextNode(', '));
    counts[player.side]++;

    const entry = document.createElement('span');
    entry.className = 'hud-player';
    const name = document.createElement('span');
    name.textContent = player.name;
    const dots = document.createElement('span');
    dots.className = 'energy-dots';
    dots.setAttribute('aria-hidden', 'true');
    const energy = energyById.get(player.id) ?? MAX_ENERGY;
    for (let i = 0; i < MAX_ENERGY; i++) {
      const dot = document.createElement('span');
      dot.className = i < energy ? 'energy-dot on' : 'energy-dot';
      dot.style.background = player.color;
      dot.style.borderColor = player.color;
      dots.append(dot);
    }
    entry.append(name, dots);
    container.append(entry);
  }
}

function updateHud(): void {
  if (!room) return;
  const left = room.players.filter((p) => p.side === 'left').map((p) => p.name);
  const right = room.players.filter((p) => p.side === 'right').map((p) => p.name);
  renderHudNames(state);

  if (!state) return;
  const s = state;
  setText(
    scoreEl,
    `Sets ${s.sets.left} - ${s.sets.right} | Points ${s.points.left} - ${s.points.right}` +
      (!singleMode && rttMs > 0 ? ` | Ping ${Math.round(rttMs)} ms` : ''),
  );
  showScorePops(s.points, s.phase);
  showBallAnnounce(s.ball.kind);
  updateResultAnnounce(s);
  updateEnergyEvents(s);
  updateSoundEvents(s);

  const me = myPlayer();
  const isHost = Boolean(me?.isHost);
  // The host can end the match at any time, or go back to the lobby after it.
  againBtn.classList.toggle('hidden', !isHost);
  setText(againBtn, s.phase === 'matchOver' ? 'Back to lobby' : 'End match');
  matchActionsEl.classList.toggle('hidden', !(s.phase === 'matchOver' && isHost));
  if (s.phase === 'matchOver') {
    const winners = s.winner === 'left' ? left : right;
    setText(
      gameStatus,
      `${winners.join(', ') || s.winner} wins the match!` +
        (isHost ? ' Press Rematch to play again, or Back to lobby.' : ' Waiting for the host.'),
    );
  } else if (s.phase === 'setOver') {
    const winners = s.setWinner === 'left' ? left : right;
    setText(gameStatus, `${winners.join(', ') || s.setWinner} wins the set. Next set starts soon...`);
  } else {
    // Explanatory playing subtitles are disabled (ball/responder/effect help
    // text). Set and match results above still show in the floating pill.
    setText(gameStatus, '');
  }
}

// ---------- Prediction (own paddle) ----------
//
// The server decides everything, but waiting a full round trip to see your own
// paddle move feels slow. The client moves its own paddle at once with the same
// shared paddle physics, and nudges it toward the server paddle. The server
// state we receive now was built from inputs sent about one round trip ago, so
// we compare it with where the predicted paddle was one RTT ago.

/** A bigger error than this (px) means a teleport (new set, freeze): jump to the server. */
const PREDICT_SNAP_PX = 60;
/** Share of the error removed on each server update. */
const PREDICT_CORRECTION = 0.35;
const PREDICT_HISTORY_MS = 1500;

let predicted: { y: number; vy: number } | null = null;
const predictHistory: { time: number; y: number }[] = [];
let predictAccumulator = 0;
let predictLastTime = 0;
/** Smoothed round-trip time in ms, from ping/pong. 0 until measured. */
let rttMs = 0;

function resetPrediction(): void {
  predicted = null;
  predictHistory.length = 0;
  predictAccumulator = 0;
}

function reconcilePrediction(server: GameState): void {
  if (singleMode) return;
  const sp = server.paddles.find((p) => p.playerId === playerId);
  if (!sp) {
    resetPrediction();
    return;
  }
  if (!predicted || server.phase !== 'playing' || sp.frozenCrossings > 0) {
    predicted = { y: sp.y, vy: sp.vy };
    predictHistory.length = 0;
    return;
  }
  const target = performance.now() - rttMs;
  let reference: number | null = null;
  for (let i = predictHistory.length - 1; i >= 0; i--) {
    if (predictHistory[i].time <= target) {
      reference = predictHistory[i].y;
      break;
    }
  }
  if (reference === null) return;
  const error = sp.y - reference;
  if (Math.abs(error) > PREDICT_SNAP_PX) {
    predicted = { y: sp.y, vy: sp.vy };
    predictHistory.length = 0;
    return;
  }
  const fix = error * PREDICT_CORRECTION;
  const half = paddleHeightForPaddle(server, sp) / 2;
  predicted.y = clamp(predicted.y + fix, half, COURT_HEIGHT - half);
  // Shift the past too, so the same error is not corrected twice.
  for (const entry of predictHistory) entry.y += fix;
}

/** Advance the predicted paddle with fixed ticks, once per drawn frame. */
function updatePrediction(now: number): void {
  if (singleMode || screen !== 'game' || !state || state.phase !== 'playing') {
    predictLastTime = now;
    predictAccumulator = 0;
    return;
  }
  const mine = state.paddles.find((p) => p.playerId === playerId);
  if (!mine) return;
  if (!predicted) predicted = { y: mine.y, vy: mine.vy };
  predictAccumulator += Math.min((now - predictLastTime) / 1000, 0.1);
  predictLastTime = now;
  const dir = currentDir();
  while (predictAccumulator >= DT) {
    predictAccumulator -= DT;
    // Flags such as frozen, reversed and serve boost come from the latest server state.
    const paddle = { ...mine, y: predicted.y, vy: predicted.vy };
    stepPaddle(state, paddle, dir);
    predicted.y = paddle.y;
    predicted.vy = paddle.vy;
    predictHistory.push({ time: now, y: predicted.y });
  }
  while (predictHistory.length > 0 && now - predictHistory[0].time > PREDICT_HISTORY_MS) {
    predictHistory.shift();
  }
}

setInterval(() => {
  if (!singleMode) send({ type: 'ping', t: performance.now() });
}, 2000);

// ---------- Input ----------

const held = new Set<string>();
let lastSentDir: Direction = 0;
// Touch control: the court Y under the finger. Null when no finger is down.
let touchY: number | null = null;
let touchPointer: number | null = null;
/** The paddle ignores a finger that is this close to its center, so it does not shake. */
const TOUCH_DEADZONE = 16;

function currentDir(): Direction {
  const up = held.has('ArrowUp') || held.has('KeyW');
  const down = held.has('ArrowDown') || held.has('KeyS');
  if (up !== down) return up ? -1 : 1;
  if (touchY !== null) {
    const paddle = state?.paddles.find((p) => p.playerId === playerId);
    if (paddle) {
      const paddleY = predicted && !singleMode ? predicted.y : paddle.y;
      if (touchY < paddleY - TOUCH_DEADZONE) return -1;
      if (touchY > paddleY + TOUCH_DEADZONE) return 1;
    }
  }
  return 0;
}

function pushInput(): void {
  const dir = currentDir();
  if (dir !== lastSentDir) {
    lastSentDir = dir;
    if (singleMode) {
      singleInputs[singleHumanId] = dir;
    } else {
      send({ type: 'input', dir });
    }
  }
}

function resetInput(): void {
  held.clear();
  touchY = null;
  touchPointer = null;
  if (lastSentDir !== 0) {
    lastSentDir = 0;
    if (singleMode) {
      singleInputs[singleHumanId] = 0;
    } else {
      send({ type: 'input', dir: 0 });
    }
  }
}

window.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (screen !== 'game') return;
  if (event.code === 'ArrowUp' || event.code === 'ArrowDown' || event.code === 'KeyW' || event.code === 'KeyS') {
    event.preventDefault();
    held.add(event.code);
    pushInput();
  }
});

window.addEventListener('keyup', (event) => {
  if (held.delete(event.code)) pushInput();
});

window.addEventListener('blur', () => resetInput());

/** Touch Y in court pixels. */
function courtY(clientY: number): number {
  const rect = canvas.getBoundingClientRect();
  if (rect.height <= 0) return COURT_HEIGHT / 2;
  return clamp(((clientY - rect.top) * COURT_HEIGHT) / rect.height, 0, COURT_HEIGHT);
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.pointerType !== 'touch' || screen !== 'game') return;
  event.preventDefault();
  touchPointer = event.pointerId;
  touchY = courtY(event.clientY);
  canvas.setPointerCapture(event.pointerId);
  pushInput();
});

canvas.addEventListener('pointermove', (event) => {
  if (event.pointerId !== touchPointer) return;
  event.preventDefault();
  touchY = courtY(event.clientY);
  pushInput();
});

function endTouch(event: PointerEvent): void {
  if (event.pointerId !== touchPointer) return;
  touchPointer = null;
  touchY = null;
  pushInput();
}

canvas.addEventListener('pointerup', endTouch);
canvas.addEventListener('pointercancel', endTouch);

// ---------- Single player (local) ----------

function singleRoomView(): RoomView {
  return {
    code: '',
    players: singlePlayers,
    phase: singleState ? singleState.phase : 'lobby',
  };
}

/** Side with fewer local players, used as the default for a newly added bot. */
function singleSmallerSide(): Side {
  const left = singlePlayers.filter((p) => p.side === 'left').length;
  const right = singlePlayers.filter((p) => p.side === 'right').length;
  return right < left ? 'right' : 'left';
}

function singleMovePlayer(targetId: string, side: Side): void {
  if (singleState !== null) return;
  const index = singlePlayers.findIndex((p) => p.id === targetId);
  if (index < 0) return;
  const [target] = singlePlayers.splice(index, 1);
  if (target.side === side) {
    singlePlayers.splice(index, 0, target);
    return;
  }
  target.side = side;
  target.ready = false;
  singlePlayers.push(target);
  room = singleRoomView();
  renderLobby();
}

function singleRemoveBot(targetId: string): void {
  if (singleState !== null) return;
  const index = singlePlayers.findIndex((p) => p.id === targetId);
  if (index < 0 || !singlePlayers[index].isBot) return;
  singlePlayers.splice(index, 1);
  delete singleInputs[targetId];
  room = singleRoomView();
  renderLobby();
}

/** Move a player to a side: locally in single player, through the server otherwise. */
function movePlayer(targetId: string, side: Side): void {
  if (singleMode) singleMovePlayer(targetId, side);
  else send({ type: 'movePlayer', playerId: targetId, side });
}

/** Remove one AI player: locally in single player, through the server otherwise. */
function removeBotPlayer(targetId: string): void {
  if (singleMode) singleRemoveBot(targetId);
  else send({ type: 'removeBot', playerId: targetId });
}

function singleResetMatch(): void {
  singleState = null;
  singleInputs = {};
  singleTickCount = 0;
  for (const p of singlePlayers) p.ready = false;
}

function singleSetBots(count: number): void {
  if (singleState !== null) return;
  const wanted = clamp(Math.trunc(count), 0, MAX_BOTS);
  const bots = singlePlayers.filter((p) => p.isBot);
  if (wanted < bots.length) {
    let removed = 0;
    const toRemove = bots.length - wanted;
    for (let i = singlePlayers.length - 1; i >= 0 && removed < toRemove; i--) {
      if (singlePlayers[i].isBot) {
        singlePlayers.splice(i, 1);
        removed++;
      }
    }
  } else {
    for (let i = bots.length; i < wanted; i++) {
      let name = '';
      do {
        name = `Bot ${singleBotCounter++}`;
      } while (singlePlayers.some((p) => p.name.toLowerCase() === name.toLowerCase()));
      singlePlayers.push({
        id: `bot-${crypto.randomUUID()}`,
        name,
        side: singleSmallerSide(),
        color: playerColor(singleColorCounter++),
        ready: true,
        isHost: false,
        isBot: true,
      });
    }
  }
  room = singleRoomView();
  renderLobby();
}

function stopSingleLoop(): void {
  if (singleLoop) {
    clearInterval(singleLoop);
    singleLoop = null;
  }
}

function startSingleLoop(): void {
  if (singleLoop) return;
  let lastTime = performance.now();
  let accumulator = 0;
  singleLoop = setInterval(() => {
    if (!singleMode || !singleState) return;
    if (singleState.phase === 'matchOver') return;
    const now = performance.now();
    accumulator += (now - lastTime) / 1000;
    lastTime = now;
    if (accumulator > 0.25) accumulator = 0.25;
    let stepped = false;
    while (accumulator >= DT) {
      accumulator -= DT;
      if (!singleState || (singleState.phase as Phase) === 'matchOver') break;
      for (const p of singlePlayers) {
        if (p.isBot) singleInputs[p.id] = botDirection(singleState, p.id);
      }
      try {
        step(singleState, singleInputs);
        singleTickCount++;
        stepped = true;
      } catch (err) {
        console.error(err);
      }
    }
    if (stepped && singleState) {
      state = singleState;
      pushSnapshot(JSON.parse(JSON.stringify(singleState)) as GameState);
      updateHud();
      if ((singleState.phase as Phase) === 'matchOver') {
        stopSingleLoop();
      }
    }
  }, 1000 / TICK_RATE);
}

function singleStart(): void {
  if (singleState !== null) return;
  const left = singlePlayers.filter((p) => p.side === 'left').map((p) => p.id);
  const right = singlePlayers.filter((p) => p.side === 'right').map((p) => p.id);
  if (left.length === 0 || right.length === 0) {
    lobbyError.textContent = 'Both groups need at least one player.';
    return;
  }
  singleInputs = {};
  singleTickCount = 0;
  const colors: Record<string, string> = {};
  for (const p of singlePlayers) colors[p.id] = p.color;
  singleState = createGameState(left, right, colors);
  for (const p of singlePlayers) p.ready = false;
  room = singleRoomView();
  state = singleState;
  resetSnapshots();
  cacheRoomLookup();
  renderLobby();
  showScreen('game');
  updateHud();
  startSingleLoop();
}

function singleRematch(): void {
  if (!singleState || singleState.phase !== 'matchOver') return;
  stopSingleLoop();
  singleResetMatch();
  singleStart();
}

function singleBackToLobby(): void {
  if (!singleState) return;
  stopSingleLoop();
  singleResetMatch();
  room = singleRoomView();
  state = null;
  resetSnapshots();
  resetInput();
  renderLobby();
  showScreen('lobby');
}

// ---------- Drawing ----------

interface Snapshot {
  state: GameState;
  time: number;
}

interface FramePair {
  from: Snapshot;
  to: Snapshot;
  /** 0 draws `from`, 1 draws `to`. */
  t: number;
  /** True when the two snapshots cannot be blended (teleport, phase change). */
  snap: boolean;
}

// Short trail behind the ball. Points fade out with age, so the trail also
// disappears when the ball stops.
const TRAIL_LIFE_MS = 100;
const MAX_TRAIL_POINTS = 16;

interface TrailPoint {
  x: number;
  y: number;
  color: string;
  time: number;
}

const ballTrail: TrailPoint[] = [];

// Paddle trails: shorter and fainter than the ball trail.
const PADDLE_TRAIL_LIFE_MS = 80;
const MAX_PADDLE_TRAIL_POINTS = 10;
const PADDLE_TRAIL_ALPHA = 0.14;

interface PaddleTrailPoint {
  y: number;
  time: number;
}

const paddleTrails = new Map<string, PaddleTrailPoint[]>();

/** Same colour with an alpha value, for the trail gradient. */
function trailColor(color: string, alpha: number): string {
  if (color.startsWith('#')) {
    const hex = color.slice(1);
    const full = hex.length === 3 ? hex.replace(/./g, (ch) => ch + ch) : hex;
    const n = parseInt(full, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  return color.replace(/\)\s*$/, ` / ${alpha})`);
}

const snapshots: Snapshot[] = [];
/** Draw this many ms behind the newest state so two snapshots always bracket the frame. */
const INTERPOLATION_DELAY_MS = 75;
const MAX_SNAPSHOTS = 8;
const MS_PER_TICK = 1000 / TICK_RATE;
/** If the tick clock falls this far behind the local clock, move it forward once. */
const TICK_CLOCK_RESYNC_MS = 250;

/**
 * Local time minus simulation tick time. Snapshot times come from the tick
 * count, so snapshots sit exactly 1/60 s apart even when packets arrive in a
 * burst. Drawing then follows an even clock instead of the network jitter.
 */
let tickClockOffset: number | null = null;

/** Forget the buffered states (new room, new match, lost connection). */
function resetSnapshots(): void {
  snapshots.length = 0;
  lastScorePopPoints = null;
  scorePopLeft.className = 'score-pop left';
  scorePopLeft.textContent = '';
  scorePopRight.className = 'score-pop right';
  scorePopRight.textContent = '';
  setText(scoreEl, 'Sets 0 - 0 | Points 0 - 0');
  setText(gameStatus, '');
  lastBallKind = null;
  hudNamesSignature = '';
  prevEnergies.clear();
  lastResultPhase = null;
  personalGameOver = false;
  spectatorLobby = false;
  eliminationActionsEl.classList.add('hidden');
  resultAnnounce.className = 'result-announce';
  resultAnnounce.textContent = '';
  playerAnnounce.className = 'player-announce';
  playerAnnounce.textContent = '';
  prevSoundState = null;
  postFx?.resetTracking();
  resetPrediction();
  tickClockOffset = null;
  ballTrail.length = 0;
  paddleTrails.clear();
}

function pushSnapshot(next: GameState): void {
  const now = performance.now();
  const tickTime = next.tick * MS_PER_TICK;
  const last = snapshots[snapshots.length - 1];
  if (tickClockOffset === null || !last || next.tick < last.state.tick) {
    // First state of the stream, or the tick count restarted with a new match.
    tickClockOffset = now - tickTime;
  } else if (now - tickClockOffset - INTERPOLATION_DELAY_MS > tickTime + TICK_CLOCK_RESYNC_MS) {
    // The stream stalled for a while: catch up instead of drawing stale states.
    tickClockOffset = now - tickTime;
  }
  snapshots.push({ state: next, time: tickTime });
  while (snapshots.length > MAX_SNAPSHOTS) snapshots.shift();
}

function pickFrame(now: number): FramePair | null {
  if (snapshots.length === 0 || tickClockOffset === null) return null;
  const renderTime = now - tickClockOffset - INTERPOLATION_DELAY_MS;
  while (snapshots.length > 2 && snapshots[1].time <= renderTime) snapshots.shift();

  const from = snapshots[0];
  const to = snapshots[Math.min(1, snapshots.length - 1)];
  if (renderTime <= from.time || to === from) {
    return { from, to: from, t: 0, snap: true };
  }

  const span = to.time - from.time;
  const t = span > 0 ? Math.min(1, (renderTime - from.time) / span) : 1;
  return { from, to, t, snap: shouldSnap(from, to) };
}

/** Positions jump on new serves, points and set resets. Blend only continuous motion. */
function shouldSnap(from: Snapshot, to: Snapshot): boolean {
  if (from.state.phase !== to.state.phase) return true;
  if (from.state.paddles.length !== to.state.paddles.length) return true;

  // Use the simulation ticks, not the arrival times: states that arrive in a
  // burst are still one tick apart, so they must blend instead of snapping.
  const gap = Math.max(0, to.state.tick - from.state.tick) / TICK_RATE;
  const dx = to.state.ball.x - from.state.ball.x;
  const dy = to.state.ball.y - from.state.ball.y;
  const maxBall = BALL_MAX_SPEED * gap * 1.5 + 8;
  if (dx * dx + dy * dy > maxBall * maxBall) return true;

  const maxPaddle = PADDLE_SPEED * gap * 1.5 + 8;
  for (let i = 0; i < to.state.paddles.length; i++) {
    if (Math.abs(to.state.paddles[i].y - from.state.paddles[i].y) > maxPaddle) return true;
  }
  return false;
}

// Room lookup caches. They are rebuilt only when the room or the DPR changes,
// not on every frame.
const LABEL_FONT = '12px "Press Start 2P", monospace';
const LABEL_COLOR = '#cbd5e1';
const LABEL_PAD = 4;

interface LabelSprite {
  canvas: HTMLCanvasElement;
  /** Size in logical court pixels. */
  width: number;
  height: number;
  ascent: number;
}

const playerColors = new Map<string, string>();
const labelSprites = new Map<string, LabelSprite>();
const measureCtx = document.createElement('canvas').getContext('2d')!;

/** Render a name once to its own small canvas; each frame only copies the image. */
function makeLabelSprite(text: string): LabelSprite {
  measureCtx.font = LABEL_FONT;
  const metrics = measureCtx.measureText(text);
  const ascent = Math.ceil(metrics.actualBoundingBoxAscent || 12);
  const descent = Math.ceil(metrics.actualBoundingBoxDescent || 4);
  const width = Math.ceil(metrics.width) + LABEL_PAD * 2;
  const height = ascent + descent + LABEL_PAD * 2;

  const sprite = document.createElement('canvas');
  sprite.width = Math.max(1, Math.round(width * viewDpr));
  sprite.height = Math.max(1, Math.round(height * viewDpr));
  const c = sprite.getContext('2d')!;
  c.setTransform(viewDpr, 0, 0, viewDpr, 0, 0);
  c.font = LABEL_FONT;
  c.fillStyle = LABEL_COLOR;
  c.fillText(text, LABEL_PAD, LABEL_PAD + ascent);
  return { canvas: sprite, width, height, ascent };
}

function cacheRoomLookup(): void {
  playerColors.clear();
  labelSprites.clear();
  for (const player of room?.players ?? []) {
    playerColors.set(player.id, player.color);
    labelSprites.set(player.id, makeLabelSprite(player.name));
  }
}

// Static court, drawn once on an offscreen canvas at device resolution.
let viewDpr = 1;
const background = document.createElement('canvas');

function setupCanvas(): void {
  viewDpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(COURT_WIDTH * viewDpr);
  canvas.height = Math.round(COURT_HEIGHT * viewDpr);
  postFx?.resize(canvas.width, canvas.height);
  ctx.setTransform(viewDpr, 0, 0, viewDpr, 0, 0);

  background.width = canvas.width;
  background.height = canvas.height;
  const bg = background.getContext('2d')!;
  bg.setTransform(viewDpr, 0, 0, viewDpr, 0, 0);
  bg.fillStyle = '#0b1220';
  bg.fillRect(0, 0, COURT_WIDTH, COURT_HEIGHT);

  // Center dashed line.
  bg.save();
  bg.strokeStyle = 'rgba(148, 163, 184, 0.4)';
  bg.lineWidth = 3;
  bg.setLineDash([12, 16]);
  bg.beginPath();
  bg.moveTo(COURT_WIDTH / 2, 0);
  bg.lineTo(COURT_WIDTH / 2, COURT_HEIGHT);
  bg.stroke();
  bg.restore();
}

window.addEventListener('resize', () => {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (dpr !== viewDpr) {
    setupCanvas();
    cacheRoomLookup();
  }
});

function draw(now: number): void {
  requestAnimationFrame(draw);
  if (!state || screen !== 'game') return;

  const frame = pickFrame(now);
  if (!frame) return;
  updatePrediction(now);
  const { from, to, snap } = frame;
  const t = snap ? 1 : frame.t;
  const s = to.state;
  const prev = from.state;

  ctx.drawImage(background, 0, 0, COURT_WIDTH, COURT_HEIGHT);

  // Active speed zone: a shaded cell of the invisible ZONE_COLS x ZONE_ROWS
  // grid. The grid covers only the centre of the court, between the paddle
  // columns. Blue speeds the ball up by 40%, green slows it down by 40%.
  if (s.zone) {
    const { left, right } = zoneBounds(s);
    const cellW = (right - left) / ZONE_COLS;
    const cellH = COURT_HEIGHT / ZONE_ROWS;
    const zx = left + s.zone.col * cellW;
    const zy = s.zone.row * cellH;
    const zoneColor = s.zone.kind === 'boost' ? ZONE_BOOST_COLOR : ZONE_SLOW_COLOR;
    const pulse = 0.75 + 0.25 * Math.sin(now / 150);
    ctx.fillStyle = trailColor(zoneColor, 0.3 * pulse);
    ctx.fillRect(zx, zy, cellW, cellH);
  }

  // Paddles, each one in its player's colour and column. Paddles that do not
  // have to respond are dimmed; the responder gets a light outline.
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2;
  if (snap) paddleTrails.clear();
  for (let i = 0; i < s.paddles.length; i++) {
    const paddle = s.paddles[i];
    // An eliminated paddle is no longer drawn on the court.
    if (paddle.energy <= 0) {
      paddleTrails.delete(paddle.playerId);
      continue;
    }
    const before = prev.paddles[i];
    let y = before ? before.y + (paddle.y - before.y) * t : paddle.y;
    // Own paddle: drawn from the local prediction, so it reacts at once.
    if (predicted && !singleMode && paddle.playerId === playerId && s.phase === 'playing') {
      y = predicted.y;
    }
    const height = paddleHeightForPaddle(s, paddle);
    const x = paddleX(paddle.side, paddle.column);
    const active = s.responder === paddle.playerId;
    const color = playerColors.get(paddle.playerId) ?? paddle.color;

    // Subtle trail behind the paddle: one gradient strip from the oldest recent
    // position to the paddle. It never overlaps itself, so its alpha stays
    // steady and the trail cannot flicker.
    let trail = paddleTrails.get(paddle.playerId);
    if (!trail) {
      trail = [];
      paddleTrails.set(paddle.playerId, trail);
    }
    while (trail.length > 0 && now - trail[0].time > PADDLE_TRAIL_LIFE_MS) trail.shift();
    const oldest = trail[0];
    if (oldest && Math.abs(y - oldest.y) > 1) {
      const top = Math.min(oldest.y, y) - height / 2;
      const bottom = Math.max(oldest.y, y) + height / 2;
      const grad = ctx.createLinearGradient(0, oldest.y, 0, y);
      grad.addColorStop(0, trailColor(color, 0));
      grad.addColorStop(1, trailColor(color, PADDLE_TRAIL_ALPHA));
      ctx.globalAlpha = 1;
      ctx.fillStyle = grad;
      ctx.fillRect(x + 3, top, PADDLE_WIDTH - 6, bottom - top);
    }
    const lastTrail = trail[trail.length - 1];
    if (!lastTrail || Math.abs(lastTrail.y - y) > 0.3) {
      trail.push({ y, time: now });
      while (trail.length > MAX_PADDLE_TRAIL_POINTS) trail.shift();
    }

    const specialBall = s.ball.kind === 'demon' || s.ball.kind === 'ice' || s.ball.kind === 'mirror';
    const dimmed = specialBall || (s.responder !== null && !active);
    ctx.globalAlpha = dimmed ? 0.3 : 1;
    ctx.fillStyle = color;
    ctx.fillRect(x, y - height / 2, PADDLE_WIDTH, height);
    if (active) ctx.strokeRect(x - 1, y - height / 2 - 1, PADDLE_WIDTH + 2, height + 2);
    // A frozen paddle gets a light blue ice cover.
    if (paddle.frozenCrossings > 0) {
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = 'rgba(125, 211, 252, 0.45)';
      ctx.fillRect(x, y - height / 2, PADDLE_WIDTH, height);
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 1, y - height / 2 - 1, PADDLE_WIDTH + 2, height + 2);
      ctx.strokeStyle = '#f8fafc';
    }
    // A paddle with reversed controls gets a purple outline.
    if (paddle.invertedCrossings > 0) {
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 1, y - height / 2 - 1, PADDLE_WIDTH + 2, height + 2);
      ctx.strokeStyle = '#f8fafc';
    }

    // Name label: pre-rendered text, copied as an image each frame.
    const label = labelSprites.get(paddle.playerId);
    if (label) {
      const tx = paddle.side === 'left' ? x + PADDLE_WIDTH + 8 : x - 8;
      const ty = Math.min(COURT_HEIGHT - 8, Math.max(20, y - height / 2 - 8));
      const dx = paddle.side === 'left' ? tx - LABEL_PAD : tx - label.width + LABEL_PAD;
      ctx.drawImage(label.canvas, dx, ty - label.ascent - LABEL_PAD, label.width, label.height);
    }
  }
  ctx.globalAlpha = 1;

  // Ball, in the colour of the paddle that must respond.
  const bx = prev.ball.x + (s.ball.x - prev.ball.x) * t;
  const by = prev.ball.y + (s.ball.y - prev.ball.y) * t;

  // Trail: last positions of the ball, older points smaller and fainter.
  if (snap) ballTrail.length = 0;
  while (ballTrail.length > 0 && now - ballTrail[0].time > TRAIL_LIFE_MS) ballTrail.shift();
  for (const point of ballTrail) {
    const k = 1 - (now - point.time) / TRAIL_LIFE_MS;
    ctx.globalAlpha = 0.35 * k;
    ctx.fillStyle = point.color;
    ctx.beginPath();
    ctx.arc(point.x, point.y, BALL_RADIUS * (0.35 + 0.5 * k), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const lastPoint = ballTrail[ballTrail.length - 1];
  if (!lastPoint || Math.abs(lastPoint.x - bx) > 0.5 || Math.abs(lastPoint.y - by) > 0.5) {
    ballTrail.push({ x: bx, y: by, color: s.ball.color || '#f8fafc', time: now });
    while (ballTrail.length > MAX_TRAIL_POINTS) ballTrail.shift();
  }

  // Special balls (demon, ice, mirror): a pulsing halo in the ball colour,
  // then a turning ring of long spikes with a dark edge. The mirror ball has
  // spikes too, so all three stand out from the normal ball.
  const specialKind =
    s.ball.kind === 'demon' || s.ball.kind === 'ice' || s.ball.kind === 'mirror' ? s.ball.kind : null;
  if (specialKind) {
    const rgb = specialKind === 'demon' ? '239, 68, 68' : specialKind === 'ice' ? '125, 211, 252' : '192, 132, 252';
    const pulse = 0.5 + 0.5 * Math.sin(now / 160);
    const haloRadius = BALL_RADIUS + 14 + pulse * 8;
    const glow = ctx.createRadialGradient(bx, by, BALL_RADIUS * 0.4, bx, by, haloRadius);
    glow.addColorStop(0, `rgba(${rgb}, ${0.55 + pulse * 0.25})`);
    glow.addColorStop(0.6, `rgba(${rgb}, ${0.25 + pulse * 0.15})`);
    glow.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(bx, by, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    const spikeCount = 10;
    const spin = now / 180;
    const outer = BALL_RADIUS + 9 + pulse * 2;
    ctx.beginPath();
    for (let i = 0; i < spikeCount * 2; i++) {
      const radius = i % 2 === 0 ? outer : BALL_RADIUS - 1;
      const angle = spin + (i * Math.PI) / spikeCount;
      const sx = bx + Math.cos(angle) * radius;
      const sy = by + Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fillStyle = specialKind === 'demon' ? '#ef4444' : specialKind === 'ice' ? '#38bdf8' : '#c084fc';
    ctx.fill();
    ctx.strokeStyle = specialKind === 'demon' ? '#450a0a' : specialKind === 'ice' ? '#075985' : '#3b0764';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Universal ball (gold): a soft glow behind the ball.
  if (s.ball.kind === 'universal') {
    const glow = ctx.createRadialGradient(bx, by, BALL_RADIUS * 0.5, bx, by, BALL_RADIUS + 16);
    glow.addColorStop(0, 'rgba(250, 204, 21, 0.55)');
    glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(bx, by, BALL_RADIUS + 16, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = s.ball.color || '#f8fafc';
  ctx.beginPath();
  ctx.arc(bx, by, BALL_RADIUS, 0, Math.PI * 2);
  ctx.fill();

  if (s.ball.kind === 'universal') {
    // A broken ring that turns around the universal ball.
    const spin = now / 300;
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(bx, by, BALL_RADIUS + 7, spin, spin + Math.PI * 0.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx, by, BALL_RADIUS + 7, spin + Math.PI, spin + Math.PI * 1.3);
    ctx.stroke();
    ctx.lineCap = 'butt';
  } else if (s.ball.kind === 'demon') {
    ctx.strokeStyle = '#450a0a';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else if (s.ball.kind === 'ice') {
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else if (s.ball.kind === 'mirror') {
    // Mirror ball (purple): two small arrows inside the ball, one up and one down.
    ctx.strokeStyle = '#f5f3ff';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, by - 1);
    ctx.lineTo(bx, by - 7.5);
    ctx.moveTo(bx - 3, by - 4.5);
    ctx.lineTo(bx, by - 7.5);
    ctx.lineTo(bx + 3, by - 4.5);
    ctx.moveTo(bx, by + 1);
    ctx.lineTo(bx, by + 7.5);
    ctx.moveTo(bx - 3, by + 4.5);
    ctx.lineTo(bx, by + 7.5);
    ctx.lineTo(bx + 3, by + 4.5);
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#581c87';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, BALL_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Post-processing preset (dot grid, zone arrows, Start!, pixelate, CRT...).
  postFx?.frame(s, now);
}

setupCanvas();
// Re-render cached name labels once the display font arrives (falls back to
// monospace until then, and forever if the font cannot load).
if (document.fonts) {
  void document.fonts.load('12px "Press Start 2P"').then(() => cacheRoomLookup()).catch(() => undefined);
}
requestAnimationFrame(draw);

// ---------- UI events ----------

function closeSettingsMenu(): void {
  settingsMenu.classList.add('hidden');
  settingsBtn.setAttribute('aria-expanded', 'false');
}

settingsBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  playSound('click');
  const nowHidden = settingsMenu.classList.toggle('hidden');
  settingsBtn.setAttribute('aria-expanded', String(!nowHidden));
});
settingsMenu.addEventListener('click', (event) => event.stopPropagation());
document.addEventListener('click', closeSettingsMenu);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeSettingsMenu();
});

function refreshSoundToggle(): void {
  soundToggleBtn.textContent = `Sound: ${isSoundEnabled() ? 'On' : 'Off'}`;
}
soundToggleBtn.addEventListener('click', () => {
  setSoundEnabled(!isSoundEnabled());
  refreshSoundToggle();
  if (isSoundEnabled()) playSound('click');
});
refreshSoundToggle();

// Small click blip for buttons outside the settings menu (which stops
// propagation); the gear and sound toggle play their own.
document.addEventListener('click', (event) => {
  if (event.target instanceof Element && event.target.closest('button')) playSound('click');
});

/** Leave the room/match and return to the main menu (gear menu option). */
function exitToMenu(): void {
  closeSettingsMenu();
  if (singleMode) {
    stopSingleLoop();
    singleResetMatch();
    singlePlayers = [];
    singleMode = false;
    singleHumanId = '';
    playerId = '';
    room = null;
    state = null;
    resetSnapshots();
    resetInput();
    singleSection.classList.add('hidden');
    multiSection.classList.add('hidden');
    menuError.textContent = '';
    showScreen('menu');
    return;
  }
  intentionalQuit = true;
  send({ type: 'leaveRoom' });
  if (ws) {
    ws.close(); // the close handler returns to the menu without an error
  } else {
    room = null;
    state = null;
    resetSnapshots();
    resetInput();
    showScreen('menu');
  }
}

quitToMenuBtn.addEventListener('click', exitToMenu);

singleBtn.addEventListener('click', () => {
  singleMode = false;
  stopSingleLoop();
  multiSection.classList.add('hidden');
  singleSection.classList.toggle('hidden', false);
  menuError.textContent = '';
});

multiBtn.addEventListener('click', () => {
  singleMode = false;
  stopSingleLoop();
  singleSection.classList.add('hidden');
  multiSection.classList.toggle('hidden', false);
  menuError.textContent = '';
});

// 8-bit on-screen keyboard for the username: clickable keys that insert at
// the caret, and keys light up when the matching physical key is pressed.
const keyButtons = new Map<string, HTMLButtonElement>();

// The username is kept uppercase, whether typed, pasted or tapped.
nameInput.addEventListener('input', () => {
  const upper = nameInput.value.toUpperCase();
  if (upper === nameInput.value) return;
  const caret = nameInput.selectionStart;
  nameInput.value = upper;
  if (caret !== null) nameInput.setSelectionRange(caret, caret);
});

function insertIntoName(text: string): void {
  const start = nameInput.selectionStart ?? nameInput.value.length;
  const end = nameInput.selectionEnd ?? start;
  const next = (nameInput.value.slice(0, start) + text + nameInput.value.slice(end)).toUpperCase().slice(0, 20);
  nameInput.value = next;
  const caret = Math.min(start + text.length, next.length);
  nameInput.focus();
  nameInput.setSelectionRange(caret, caret);
  menuError.textContent = '';
}

function deleteFromName(): void {
  const start = nameInput.selectionStart ?? nameInput.value.length;
  const end = nameInput.selectionEnd ?? start;
  const from = start === end ? Math.max(0, start - 1) : start;
  nameInput.value = nameInput.value.slice(0, from) + nameInput.value.slice(end);
  nameInput.focus();
  nameInput.setSelectionRange(from, from);
  menuError.textContent = '';
}

function makeArcadeKey(label: string, dataKey: string, wide = false): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = wide ? 'key key-wide' : 'key';
  btn.textContent = label;
  btn.dataset.key = dataKey;
  btn.setAttribute('aria-label', dataKey === 'Space' ? 'Space' : dataKey === 'Backspace' ? 'Backspace' : label);
  btn.addEventListener('pointerdown', () => btn.classList.add('lit'));
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel'] as const) {
    btn.addEventListener(ev, () => btn.classList.remove('lit'));
  }
  btn.addEventListener('click', () => {
    if (dataKey === 'Backspace') deleteFromName();
    else insertIntoName(dataKey === 'Space' ? ' ' : label);
    btn.classList.add('lit');
    setTimeout(() => btn.classList.remove('lit'), 150);
  });
  keyButtons.set(dataKey, btn);
  return btn;
}

{
  const rows: Array<Array<[string, string, boolean]>> = [
    [...'1234567890'].map((c) => [c, c, false] as [string, string, boolean]),
    [...'QWERTYUIOPÑ'].map((c) => [c, c, false] as [string, string, boolean]),
    [...'ASDFGHJKL'].map((c) => [c, c, false] as [string, string, boolean]),
    [...'ZXCVBNM'].map((c) => [c, c, false] as [string, string, boolean]),
  ];
  for (const row of rows) {
    const rowEl = document.createElement('div');
    rowEl.className = 'keyboard-row';
    for (const [label, dataKey, wide] of row) rowEl.appendChild(makeArcadeKey(label, dataKey, wide));
    arcadeKeyboard.appendChild(rowEl);
  }
  const bottomRow = document.createElement('div');
  bottomRow.className = 'keyboard-row';
  bottomRow.appendChild(makeArcadeKey('DEL', 'Backspace', true));
  bottomRow.appendChild(makeArcadeKey('SPACE', 'Space', true));
  arcadeKeyboard.appendChild(bottomRow);
}

function physicalKeyId(key: string): string | null {
  if (key === ' ') return 'Space';
  if (key === 'Backspace') return 'Backspace';
  return key.length === 1 ? key.toUpperCase() : null;
}

window.addEventListener('keydown', (event) => {
  if (screen !== 'menu') return;
  const id = physicalKeyId(event.key);
  if (id) keyButtons.get(id)?.classList.add('lit');
});
window.addEventListener('keyup', (event) => {
  if (screen !== 'menu') return;
  const id = physicalKeyId(event.key);
  if (id) keyButtons.get(id)?.classList.remove('lit');
});
window.addEventListener('blur', () => {
  for (const btn of keyButtons.values()) btn.classList.remove('lit');
});

// Bots stepper (- / +) for the single-player count, clamped to the server max.
function setSingleBots(value: number): void {
  const n = Number.isFinite(value) ? Math.trunc(value) : 0;
  singleBotsInput.value = String(Math.min(MAX_BOTS, Math.max(0, n)));
}
botsMinusBtn.addEventListener('click', () => setSingleBots(Number(singleBotsInput.value) - 1));
botsPlusBtn.addEventListener('click', () => setSingleBots(Number(singleBotsInput.value) + 1));
singleBotsInput.addEventListener('change', () => setSingleBots(Number(singleBotsInput.value)));

singlePlayBtn.addEventListener('click', () => {
  const name = nameInput.value.trim();
  if (name.length < 1 || name.length > 20) {
    menuError.textContent = `Name must be 1 to 20 characters.`;
    return;
  }
  menuError.textContent = '';
  singleMode = true;
  singleHumanId = crypto.randomUUID();
  playerId = singleHumanId;
  singlePlayers = [
    {
      id: singleHumanId,
      name,
      side: 'left',
      color: playerColor(0),
      ready: false,
      isHost: true,
      isBot: false,
    },
  ];
  singleColorCounter = 1;
  singleBotCounter = 1;
  singleState = null;
  singleInputs = {};
  singleTickCount = 0;
  room = singleRoomView();
  state = null;
  resetSnapshots();
  const count = Number(singleBotsInput.value);
  if (Number.isFinite(count)) singleSetBots(count);
  // Try to start right away; fall back to the lobby if sides are not ready.
  const left = singlePlayers.filter((p) => p.side === 'left');
  const right = singlePlayers.filter((p) => p.side === 'right');
  if (left.length > 0 && right.length > 0) {
    singleStart();
  } else {
    lobbyError.textContent = 'Both groups need at least one player. Add AI players and press Start match.';
    renderLobby();
    showScreen('lobby');
  }
});

async function withSocket(action: (socket: WebSocket) => void): Promise<void> {
  try {
    const socket = await ensureSocket();
    action(socket);
  } catch (error) {
    menuError.textContent = error instanceof Error ? error.message : 'Connection error.';
  }
}

createBtn.addEventListener('click', () => {
  menuError.textContent = '';
  void withSocket(() => send({ type: 'createRoom', name: nameInput.value }));
});

joinBtn.addEventListener('click', () => {
  menuError.textContent = '';
  void withSocket(() => send({ type: 'joinRoom', code: codeInput.value, name: nameInput.value }));
});

codeInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') joinBtn.click();
});

nameInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') createBtn.click();
});

readyBtn.addEventListener('click', () => {
  const me = myPlayer();
  if (!me) return;
  send({ type: 'ready', ready: !me.ready });
});

startBtn.addEventListener('click', () => {
  if (singleMode) {
    singleStart();
  } else {
    send({ type: 'start' });
  }
});

function goBackToLobby(): void {
  closeSettingsMenu();
  if (singleMode) {
    singleBackToLobby();
  } else {
    send({ type: 'backToLobby' });
  }
}

againBtn.addEventListener('click', goBackToLobby);
matchLobbyBtn.addEventListener('click', goBackToLobby);

rematchBtn.addEventListener('click', () => {
  closeSettingsMenu();
  if (singleMode) {
    singleRematch();
  } else {
    send({ type: 'rematch' });
  }
});

keepWatchingBtn.addEventListener('click', () => {
  if (!personalGameOver) return;
  personalGameOver = false;
  eliminationActionsEl.classList.add('hidden');
  resultAnnounce.className = 'result-announce';
  resultAnnounce.textContent = '';
});

eliminationLobbyBtn.addEventListener('click', () => {
  if (!personalGameOver) return;
  personalGameOver = false;
  eliminationActionsEl.classList.add('hidden');
  resultAnnounce.className = 'result-announce';
  resultAnnounce.textContent = '';
  if (singleMode) {
    singleBackToLobby();
  } else if (myPlayer()?.isHost) {
    send({ type: 'backToLobby' });
  } else {
    // Stay in the room as a spectator (the eliminated paddle no longer plays)
    // and wait in the lobby while the match continues without us.
    spectatorLobby = true;
    resetInput();
    renderLobby();
    showScreen('lobby');
  }
});

botsBtn.addEventListener('click', () => {
  const count = Number(botsInput.value);
  if (!Number.isFinite(count)) return;
  if (singleMode) {
    singleSetBots(count);
  } else {
    send({ type: 'setBots', count });
  }
});

// Connect on load so the open-rooms list is populated without an action first.
void ensureSocket().catch((error) => {
  menuError.textContent = error instanceof Error ? error.message : 'Connection error.';
});

showScreen('menu');
