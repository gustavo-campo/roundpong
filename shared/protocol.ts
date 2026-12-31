import type { Direction, GameState, Side } from './simulation';

export interface PlayerView {
  id: string;
  name: string;
  side: Side;
  color: string;
  ready: boolean;
  isHost: boolean;
  isBot: boolean;
}

/** Maximum number of AI players the host can add to a room. */
export const MAX_BOTS = 8;

export type RoomPhase = 'lobby' | 'playing' | 'setOver' | 'matchOver';

export interface RoomSummary {
  code: string;
  playerCount: number;
  hostName: string;
}

export interface RoomView {
  code: string;
  players: PlayerView[];
  phase: RoomPhase;
}

export type ClientMessage =
  | { type: 'createRoom'; name: string }
  | { type: 'joinRoom'; code: string; name: string }
  | { type: 'ready'; ready: boolean }
  | { type: 'movePlayer'; playerId: string; side: Side }
  | { type: 'removeBot'; playerId: string }
  | { type: 'start' }
  | { type: 'rematch' }
  | { type: 'setBots'; count: number }
  | { type: 'backToLobby' }
  | { type: 'leaveRoom' }
  | { type: 'input'; dir: Direction }
  | { type: 'ping'; t: number };

export type ServerMessage =
  | { type: 'rooms'; rooms: RoomSummary[] }
  | { type: 'joined'; playerId: string; code: string; room: RoomView }
  | { type: 'room'; room: RoomView }
  | { type: 'state'; state: GameState }
  | { type: 'error'; message: string }
  | { type: 'pong'; t: number };

/**
 * Colour for a paddle. Each player gets a new index, and the hue turns by the
 * golden angle so that colours stay distinct as the room grows.
 */
export function playerColor(colorIndex: number): string {
  const hue = Math.round((colorIndex * 137.508) % 360);
  return `hsl(${hue} 85% 62%)`;
}
