import { randomInt, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  DT,
  TICK_RATE,
  botDirection,
  clamp,
  createGameState,
  step,
  type Direction,
  type GameState,
  type Side,
} from '../shared/simulation';
import {
  MAX_BOTS,
  playerColor,
  type ClientMessage,
  type PlayerView,
  type RoomSummary,
  type RoomView,
  type ServerMessage,
} from '../shared/protocol';

// Hosts such as Render set PORT. ROUNDPONG_PORT stays as a local override.
const rawPort = process.env.ROUNDPONG_PORT || process.env.PORT;
const parsedPort = Number(rawPort);
const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
/** Simulation ticks per state message. 2 = 30 updates per second. Keep the client INTERPOLATION_DELAY_MS above this spacing. */
const STATE_SEND_EVERY = 2;
const MAX_PAYLOAD_BYTES = 4096;
const HEARTBEAT_MS = 25_000;
const DIST_DIR = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
};
const MAX_NAME_LENGTH = 20;
const MAX_MESSAGES_PER_SECOND = 40;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;

interface Player {
  id: string;
  name: string;
  side: Side;
  color: string;
  ready: boolean;
  isBot: boolean;
  /** Null for AI players. */
  ws: WebSocket | null;
}

interface Room {
  code: string;
  hostId: string;
  players: Map<string, Player>;
  inputs: Record<string, Direction>;
  state: GameState | null;
  tickCount: number;
  colorCounter: number;
  botCounter: number;
}

const rooms = new Map<string, Room>();
const membership = new Map<WebSocket, { room: Room; player: Player }>();
const rateWindows = new WeakMap<WebSocket, { start: number; count: number }>();

function makeCode(): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += CODE_CHARS[randomInt(CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  throw new Error('Could not create a room code');
}

function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (name.length < 1 || name.length > MAX_NAME_LENGTH) return null;
  return name;
}

function send(ws: WebSocket, message: ServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function sendError(ws: WebSocket, message: string): void {
  send(ws, { type: 'error', message });
}

function roomPhase(room: Room): RoomView['phase'] {
  return room.state ? room.state.phase : 'lobby';
}

function roomView(room: Room): RoomView {
  const players: PlayerView[] = [];
  for (const player of room.players.values()) {
    players.push({
      id: player.id,
      name: player.name,
      side: player.side,
      color: player.color,
      ready: player.ready,
      isHost: player.id === room.hostId,
      isBot: player.isBot,
    });
  }
  return {
    code: room.code,
    players,
    phase: roomPhase(room),
  };
}

function broadcast(room: Room, message: ServerMessage): void {
  const raw = JSON.stringify(message);
  for (const player of room.players.values()) {
    if (player.ws && player.ws.readyState === player.ws.OPEN) {
      player.ws.send(raw);
    }
  }
}

function broadcastRoom(room: Room): void {
  broadcast(room, { type: 'room', room: roomView(room) });
}

function roomSummary(room: Room): RoomSummary {
  const host = room.players.get(room.hostId);
  return {
    code: room.code,
    playerCount: room.players.size,
    hostName: host ? host.name : '',
  };
}

function openRooms(): RoomSummary[] {
  const out: RoomSummary[] = [];
  for (const room of rooms.values()) {
    if (room.state === null) out.push(roomSummary(room));
  }
  return out;
}

function broadcastRoomList(): void {
  const message: ServerMessage = { type: 'rooms', rooms: openRooms() };
  const raw = JSON.stringify(message);
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) client.send(raw);
  }
}

function sideIds(room: Room, side: Side): string[] {
  return [...room.players.values()]
    .filter((p) => p.side === side)
    .map((p) => p.id);
}

/** Side with fewer players, used only as the default for a newly joined player or bot. */
function smallerSide(room: Room): Side {
  let left = 0;
  let right = 0;
  for (const player of room.players.values()) {
    if (player.side === 'left') left++;
    else right++;
  }
  return right < left ? 'right' : 'left';
}

/** Move a player to a side, appending them at the end of that side's order. */
function movePlayer(room: Room, playerId: string, side: Side): boolean {
  const target = room.players.get(playerId);
  if (!target || target.side === side) return false;
  target.side = side;
  target.ready = false;
  room.players.delete(playerId);
  room.players.set(playerId, target);
  return true;
}

/** Remove one AI player from the room. */
function removeBot(room: Room, playerId: string): boolean {
  const bot = room.players.get(playerId);
  if (!bot || !bot.isBot) return false;
  room.players.delete(playerId);
  delete room.inputs[playerId];
  return true;
}

/** Start a fresh match with the room's current players and sides. Caller validates permissions and phase. */
function startMatch(room: Room): boolean {
  const left = sideIds(room, 'left');
  const right = sideIds(room, 'right');
  if (left.length === 0 || right.length === 0) return false;
  room.inputs = {};
  room.tickCount = 0;
  const colors: Record<string, string> = {};
  for (const p of room.players.values()) colors[p.id] = p.color;
  room.state = createGameState(left, right, colors);
  for (const p of room.players.values()) p.ready = false;
  broadcastRoom(room);
  broadcastRoomList();
  broadcast(room, { type: 'state', state: room.state });
  return true;
}

function resetMatch(room: Room): void {
  room.state = null;
  room.inputs = {};
  room.tickCount = 0;
  for (const player of room.players.values()) {
    player.ready = false;
  }
}

function removePlayer(ws: WebSocket): void {
  const entry = membership.get(ws);
  if (!entry) return;
  const { room, player } = entry;
  membership.delete(ws);
  room.players.delete(player.id);
  delete room.inputs[player.id];

  // Bots stay while a human is in the room; they leave with the last human.
  const humans = [...room.players.values()].filter((p) => !p.isBot);
  if (humans.length === 0) {
    rooms.delete(room.code);
    broadcastRoomList();
    return;
  }

  if (room.hostId === player.id) {
    room.hostId = humans[0].id;
  }

  if (room.state !== null) {
    // A player left during a match: abort the match and return to the lobby.
    resetMatch(room);
  }
  broadcastRoom(room);
  broadcastRoomList();
}

function nameTaken(room: Room, name: string): boolean {
  const lower = name.toLowerCase();
  for (const p of room.players.values()) {
    if (p.name.toLowerCase() === lower) return true;
  }
  return false;
}

/** Replace the room bots with the requested count. Host only, lobby only. */
function setBots(room: Room, count: number): void {
  if (room.state !== null) return;
  const wanted = clamp(Math.trunc(count), 0, MAX_BOTS);
  const bots = [...room.players.values()].filter((p) => p.isBot);
  if (wanted < bots.length) {
    for (const bot of bots.slice(wanted)) {
      room.players.delete(bot.id);
      delete room.inputs[bot.id];
    }
  } else {
    for (let i = bots.length; i < wanted; i++) {
      let name = '';
      do {
        name = `Bot ${room.botCounter++}`;
      } while (nameTaken(room, name));
      const id = `bot-${randomUUID()}`;
      room.players.set(id, {
        id,
        name,
        side: smallerSide(room),
        color: playerColor(room.colorCounter++),
        ready: true,
        isBot: true,
        ws: null,
      });
    }
  }
  broadcastRoom(room);
  broadcastRoomList();
}

function joinRoom(ws: WebSocket, room: Room, name: string): void {
  const player: Player = {
    id: randomUUID(),
    name,
    side: smallerSide(room),
    color: playerColor(room.colorCounter++),
    ready: false,
    isBot: false,
    ws,
  };
  if (!room.hostId) room.hostId = player.id;
  room.players.set(player.id, player);
  membership.set(ws, { room, player });
  send(ws, {
    type: 'joined',
    playerId: player.id,
    code: room.code,
    room: roomView(room),
  });
  broadcastRoom(room);
  broadcastRoomList();
}

function handleMessage(ws: WebSocket, msg: ClientMessage): void {
  switch (msg.type) {
    case 'ping': {
      // Echo the client timestamp so it can measure the round-trip time.
      if (typeof msg.t === 'number' && Number.isFinite(msg.t)) send(ws, { type: 'pong', t: msg.t });
      return;
    }
    case 'createRoom': {
      const name = sanitizeName(msg.name);
      if (!name) {
        sendError(ws, `Name must be 1 to ${MAX_NAME_LENGTH} characters.`);
        return;
      }
      removePlayer(ws);
      const code = makeCode();
      const room: Room = {
        code,
        hostId: '',
        players: new Map(),
        inputs: {},
        state: null,
        tickCount: 0,
        colorCounter: 0,
        botCounter: 1,
      };
      rooms.set(code, room);
      joinRoom(ws, room, name);
      return;
    }

    case 'joinRoom': {
      const name = sanitizeName(msg.name);
      if (!name) {
        sendError(ws, `Name must be 1 to ${MAX_NAME_LENGTH} characters.`);
        return;
      }
      const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
      const room = rooms.get(code);
      if (!room) {
        sendError(ws, 'Room not found.');
        return;
      }
      if (room.state !== null) {
        sendError(ws, 'Match in progress. Try again later.');
        return;
      }
      if (nameTaken(room, name)) {
        sendError(ws, 'Name already in use in this room.');
        return;
      }
      removePlayer(ws);
      joinRoom(ws, room, name);
      return;
    }

    case 'ready': {
      const entry = membership.get(ws);
      if (!entry) return;
      const { room, player } = entry;
      if (room.state !== null) return;
      player.ready = Boolean(msg.ready);
      broadcastRoom(room);
      return;
    }

    case 'movePlayer': {
      const entry = membership.get(ws);
      if (!entry) return;
      const { room, player } = entry;
      if (room.state !== null) {
        sendError(ws, 'Players can only move before the match starts.');
        return;
      }
      if (msg.side !== 'left' && msg.side !== 'right') return;
      if (typeof msg.playerId !== 'string' || !room.players.has(msg.playerId)) return;
      if (player.id !== room.hostId && msg.playerId !== player.id) {
        sendError(ws, 'Only the host can move other players.');
        return;
      }
      if (movePlayer(room, msg.playerId, msg.side)) broadcastRoom(room);
      return;
    }

    case 'removeBot': {
      const entry = membership.get(ws);
      if (!entry) return;
      const { room, player } = entry;
      if (player.id !== room.hostId) {
        sendError(ws, 'Only the host can remove AI players.');
        return;
      }
      if (room.state !== null) {
        sendError(ws, 'Cannot remove AI players during a match.');
        return;
      }
      if (typeof msg.playerId !== 'string') return;
      if (removeBot(room, msg.playerId)) {
        broadcastRoom(room);
        broadcastRoomList();
      }
      return;
    }

    case 'start': {
      const entry = membership.get(ws);
      if (!entry) return;
      const { room, player } = entry;
      if (player.id !== room.hostId) {
        sendError(ws, 'Only the host can start the match.');
        return;
      }
      if (room.state !== null) {
        sendError(ws, 'The match already started.');
        return;
      }
      if (!startMatch(room)) {
        sendError(ws, 'Both groups need at least one player.');
      }
      return;
    }

    case 'rematch': {
      const entry = membership.get(ws);
      if (!entry) return;
      const { room, player } = entry;
      if (player.id !== room.hostId) {
        sendError(ws, 'Only the host can rematch.');
        return;
      }
      if (!room.state || room.state.phase !== 'matchOver') {
        sendError(ws, 'Rematch is only available after a match ends.');
        return;
      }
      if (!startMatch(room)) {
        sendError(ws, 'Both groups need at least one player.');
      }
      return;
    }

    case 'setBots': {
      const entry = membership.get(ws);
      if (!entry) return;
      const { room, player } = entry;
      if (player.id !== room.hostId) {
        sendError(ws, 'Only the host can add AI players.');
        return;
      }
      if (room.state !== null) {
        sendError(ws, 'Cannot change AI players during a match.');
        return;
      }
      if (typeof msg.count !== 'number' || !Number.isFinite(msg.count)) return;
      setBots(room, msg.count);
      return;
    }

    case 'backToLobby': {
      const entry = membership.get(ws);
      if (!entry) return;
      const { room, player } = entry;
      if (player.id !== room.hostId) return;
      // The host can end a running match or leave a finished one.
      if (!room.state) return;
      resetMatch(room);
      broadcastRoom(room);
      broadcastRoomList();
      return;
    }

    case 'leaveRoom': {
      // Voluntary exit to the menu: same cleanup as a disconnect.
      removePlayer(ws);
      return;
    }

    case 'input': {
      const entry = membership.get(ws);
      if (!entry) return;
      const { room, player } = entry;
      if (!room.state || room.state.phase !== 'playing') return;
      if (msg.dir !== -1 && msg.dir !== 0 && msg.dir !== 1) return;
      room.inputs[player.id] = msg.dir;
      return;
    }
  }
}

/** Serve the built client from dist/ and a health check. Blocks path traversal. */
const httpServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  const rel = pathname === '/' ? 'index.html' : normalize(pathname).replace(/^([/\\])+/, '');
  const file = resolve(join(DIST_DIR, rel));
  if (!file.startsWith(DIST_DIR + sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    return;
  }
  const immutable = file.includes(`${sep}assets${sep}`);
  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(file).pipe(res);
});

const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: MAX_PAYLOAD_BYTES });

const alive = new WeakSet<WebSocket>();

// Heartbeat: keeps idle connections open behind proxies and drops dead ones.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) {
      ws.terminate();
      continue;
    }
    alive.delete(ws);
    ws.ping();
  }
}, HEARTBEAT_MS);

wss.on('connection', (ws, req) => {
  // Send small packets at once instead of waiting to batch them (Nagle).
  req.socket.setNoDelay(true);
  alive.add(ws);
  send(ws, { type: 'rooms', rooms: openRooms() });
  ws.on('pong', () => alive.add(ws));
  ws.on('message', (data) => {
    alive.add(ws);
    // Rate limit per connection.
    const now = Date.now();
    const window = rateWindows.get(ws);
    if (!window || now - window.start >= 1000) {
      rateWindows.set(ws, { start: now, count: 1 });
    } else {
      window.count++;
      if (window.count > MAX_MESSAGES_PER_SECOND) {
        ws.close(1008, 'Rate limit exceeded');
        return;
      }
    }

    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(data)) as ClientMessage;
    } catch {
      sendError(ws, 'Invalid message.');
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      sendError(ws, 'Invalid message.');
      return;
    }
    try {
      handleMessage(ws, msg);
    } catch (err) {
      console.error('Error handling message', err);
      sendError(ws, 'Server error.');
    }
  });

  ws.on('close', () => {
    removePlayer(ws);
  });

  ws.on('error', () => {
    // The close handler removes the player.
  });
});

// Fixed-step game loop for all rooms, 60 ticks per second.
let lastTime = performance.now();
let accumulator = 0;

setInterval(() => {
  const now = performance.now();
  accumulator += (now - lastTime) / 1000;
  lastTime = now;
  if (accumulator > 0.25) accumulator = 0.25; // avoid a spiral after a pause

  while (accumulator >= DT) {
    accumulator -= DT;
    for (const room of rooms.values()) {
      // A finished match has no moving state; it is sent only on the tick where it ends.
      if (!room.state || room.state.phase === 'matchOver') continue;
      for (const player of room.players.values()) {
        if (player.isBot) {
          room.inputs[player.id] = botDirection(room.state, player.id);
        }
      }
      try {
        step(room.state, room.inputs);
        room.tickCount++;
        // Send every STATE_SEND_EVERY ticks. The client interpolates between snapshots.
        // Always send outside normal play, so set and match ends are never skipped.
        if (room.state.tick % STATE_SEND_EVERY === 0 || room.state.phase !== 'playing') {
          broadcast(room, { type: 'state', state: room.state });
        }
      } catch (err) {
        console.error(`Error in room ${room.code}`, err);
        resetMatch(room);
        broadcastRoom(room);
      }
    }
  }
}, 1000 / TICK_RATE);

httpServer.listen(PORT, () => {
  console.log(`RoundPong server listening on port ${PORT} (HTTP + WebSocket on /ws)`);
});

process.on('uncaughtException', (err) => console.error('Uncaught exception', err));
process.on('unhandledRejection', (err) => console.error('Unhandled rejection', err));
process.on('SIGTERM', () => {
  for (const ws of wss.clients) ws.close(1001, 'Server restarting');
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
});
