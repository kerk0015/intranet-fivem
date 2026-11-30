import type { ServerStatusPayload } from '@intranet/shared';
import type { AppContext } from './context.js';

/** Estado en tiempo real informado por intranet_bridge (Redis). Nunca se mezcla con datos persistidos. */
export interface LivePlayer {
  serverId: number;
  identifier: string; // license normalizada (users.identifier)
  name: string;
  identifiers: { type: string; value: string }[];
  health: number | null;
  maxHealth: number | null;
  armor: number | null;
  isDead: boolean | null;
  job: string | null;
  jobGrade: number | null;
  job2: string | null;
  job2Grade: number | null;
  ping: number | null;
  group: string | null;
  staffOnDuty: boolean;
  connectedAt: string | null;
  updatedAt: string;
}

export interface LiveServer {
  serverName: string | null;
  players: number;
  maxPlayers: number;
  uptimeSeconds: number | null;
  resources: Record<string, string>;
  lastHeartbeatAt: string;
}

export const LIVE_SERVER_KEY = 'live:server';
export const LIVE_PLAYERS_KEY = 'live:players';

export async function getLiveServer(ctx: AppContext): Promise<LiveServer | null> {
  const raw = await ctx.kv.get(LIVE_SERVER_KEY);
  return raw ? (JSON.parse(raw) as LiveServer) : null;
}

export function isBridgeConnected(ctx: AppContext, s: LiveServer | null): boolean {
  if (!s) return false;
  return Date.now() - new Date(s.lastHeartbeatAt).getTime() < ctx.cfg.BRIDGE_HEARTBEAT_TIMEOUT_SECONDS * 1000;
}

export async function getServerStatus(ctx: AppContext): Promise<ServerStatusPayload> {
  const s = await getLiveServer(ctx);
  const connected = isBridgeConnected(ctx, s);
  return {
    online: connected,
    players: connected ? (s?.players ?? 0) : 0,
    maxPlayers: s?.maxPlayers ?? 0,
    uptimeSeconds: connected ? (s?.uptimeSeconds ?? null) : null,
    lastHeartbeatAt: s?.lastHeartbeatAt ?? null,
    bridgeConnected: connected,
    serverName: s?.serverName ?? null,
  };
}

/** Jugadores conectados según el bridge. Devuelve null si el bridge no está conectado (dato no disponible). */
export async function getLivePlayers(ctx: AppContext): Promise<LivePlayer[] | null> {
  const s = await getLiveServer(ctx);
  if (!isBridgeConnected(ctx, s)) return null;
  const all = await ctx.kv.hgetall(LIVE_PLAYERS_KEY);
  return Object.values(all).map((v) => JSON.parse(v) as LivePlayer).sort((a, b) => a.serverId - b.serverId);
}

export async function getLivePlayer(ctx: AppContext, identifier: string): Promise<LivePlayer | null> {
  const players = await getLivePlayers(ctx);
  return players?.find((p) => p.identifier === identifier) ?? null;
}
