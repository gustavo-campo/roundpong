import { randomInt, randomUUID } from 'node:crypto';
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
  type RoomView,
  type ServerMessage,
} from '../shared/protocol';

const PORT = Number(process.env.ROUNDPONG_PORT ?? 3000);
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

function sideIds(room: Room, side: Side): string[] {
  return [...room.players.values()]
    .filter((p) => p.side === side)
    .map((p) => p.id);
}

/** Split the room between both sides automatically, in join order. */
function rebalance(room: Room): void {
  if (room.state !== null) return;
  let index = 0;
  for (const player of room.players.values()) {
    const side: Side = index % 2 === 0 ? 'left' : 'right';
    if (player.side !== side) {
      player.side = side;
      player.ready = false;
    }
    index++;
  }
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
    return;
  }

  if (room.hostId === player.id) {
    room.hostId = humans[0].id;
  }

  if (room.state !== null) {
    // A player left during a match: abort the match and return to the lobby.
    resetMatch(room);
  }
  rebalance(room);
  broadcastRoom(room);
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
        side: 'left',
        color: playerColor(room.colorCounter++),
        ready: true,
        isBot: true,
        ws: null,
      });
    }
  }
  rebalance(room);
  broadcastRoom(room);
}

function joinRoom(ws: WebSocket, room: Room, name: string): void {
  const player: Player = {
    id: randomUUID(),
    name,
    side: 'left',
    color: playerColor(room.colorCounter++),
    ready: false,
    isBot: false,
    ws,
  };
  if (!room.hostId) room.hostId = player.id;
  room.players.set(player.id, player);
  membership.set(ws, { room, player });
  rebalance(room);
  send(ws, {
    type: 'joined',
    playerId: player.id,
    code: room.code,
    room: roomView(room),
  });
  broadcastRoom(room);
}

function handleMessage(ws: WebSocket, msg: ClientMessage): void {
  switch (msg.type) {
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
      const left = sideIds(room, 'left');
      const right = sideIds(room, 'right');
      if (left.length === 0 || right.length === 0) {
        sendError(ws, 'Both groups need at least one player.');
        return;
      }
      room.inputs = {};
      room.tickCount = 0;
      const colors: Record<string, string> = {};
      for (const p of room.players.values()) colors[p.id] = p.color;
      room.state = createGameState(left, right, colors);
      for (const p of room.players.values()) p.ready = false;
      broadcastRoom(room);
      broadcast(room, { type: 'state', state: room.state });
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

const wss = new WebSocketServer({ port: PORT });

wss.on('connection', (ws) => {
  ws.on('message', (data) => {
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
    handleMessage(ws, msg);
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
      step(room.state, room.inputs);
      room.tickCount++;
      // Send every tick (60 updates per second). The client interpolates between snapshots.
      broadcast(room, { type: 'state', state: room.state });
    }
  }
}, 1000 / TICK_RATE);

console.log(`RoundPong server listening on ws://127.0.0.1:${PORT}`);
