/** Eventos Socket.IO emitidos por la API hacia la intranet. */
export interface ServerStatusPayload {
  online: boolean;
  players: number;
  maxPlayers: number;
  uptimeSeconds: number | null;
  lastHeartbeatAt: string | null;
  bridgeConnected: boolean;
  serverName: string | null;
}

export interface RealtimeEvents {
  'server:status': (p: ServerStatusPayload) => void;
  'players:update': (p: { count: number }) => void;
  'notification:new': (p: { id: number; type: string; title: string; body: string | null; link: string | null; createdAt: string }) => void;
  'action:update': (p: { id: string; status: string; error: string | null }) => void;
  'activity:new': (p: { module: string; action: string; actor: string | null; createdAt: string }) => void;
  'session:revoked': (p: { reason: string }) => void;
  'report:update': (p: { id: number; status: string; event: string }) => void;
  'operation:update': (p: { kind: string; identifier: string | null; status: string }) => void;
}
