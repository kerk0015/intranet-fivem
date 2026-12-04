/**
 * Cálculo de tiempo de juego a partir de sesiones reales de conexión (intranet_fivem_sessions).
 *  - Cada sesión se recorta al período consultado.
 *  - Sesiones solapadas del mismo identificador (duplicados, reconexiones sin desconexión) se fusionan: nunca se cuenta dos veces.
 *  - Sesiones abiertas: si el jugador sigue conectado (dato en vivo) cuentan hasta ahora; si no, no tienen fin conocido
 *    (caída del servidor o del bridge) y se excluyen del total, informándose aparte.
 */
export interface SessionRow { identifier: string; connected_at: Date; disconnected_at: Date | null; disconnect_reason: string | null }
export interface PlaytimeSummary {
  identifier: string; seconds: number; sessions: number; unclosed: number; unexpected: number; lastSeen: Date | null; online: boolean;
}

const UNEXPECTED = /timed out|timeout|crash|server shutting down|connection lost|game crashed|exiting/i;

export function computePlaytime(rows: SessionRow[], from: Date, to: Date, online: Set<string>, now = new Date()): Map<string, PlaytimeSummary> {
  const byId = new Map<string, SessionRow[]>();
  for (const r of rows) {
    const list = byId.get(r.identifier) ?? [];
    list.push(r);
    byId.set(r.identifier, list);
  }
  const out = new Map<string, PlaytimeSummary>();
  for (const [identifier, list] of byId) {
    const isOnline = online.has(identifier);
    const intervals: [number, number][] = [];
    let unclosed = 0; let unexpected = 0; let lastSeen: Date | null = null;
    list.sort((a, b) => +a.connected_at - +b.connected_at);
    list.forEach((s, i) => {
      let end: number | null = s.disconnected_at ? +s.disconnected_at : null;
      if (end === null) {
        const isLatest = i === list.length - 1;
        if (isLatest && isOnline) end = +now;
        else { unclosed++; return; }
      }
      if (s.disconnect_reason && UNEXPECTED.test(s.disconnect_reason)) unexpected++;
      const a = Math.max(+s.connected_at, +from); const b = Math.min(end, +to, +now);
      if (b > a) intervals.push([a, b]);
      const seen = new Date(end);
      if (!lastSeen || seen > lastSeen) lastSeen = seen;
    });
    intervals.sort((x, y) => x[0] - y[0]);
    let total = 0; let cur: [number, number] | null = null;
    for (const iv of intervals) {
      if (!cur || iv[0] > cur[1]) { if (cur) total += cur[1] - cur[0]; cur = [iv[0], iv[1]]; } else cur[1] = Math.max(cur[1], iv[1]);
    }
    if (cur) total += cur[1] - cur[0];
    out.set(identifier, { identifier, seconds: Math.round(total / 1000), sessions: list.length, unclosed, unexpected, lastSeen, online: isOnline });
  }
  return out;
}
