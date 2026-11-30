import type { Server as HttpServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import { Server } from 'socket.io';
import type { AppContext, Realtime } from './context.js';
import { loadPrincipal } from './principal.js';
import { validateSession } from './session.js';

/** Implementación nula usada antes de que el servidor HTTP esté listo (y en tests). */
export class NullRealtime implements Realtime {
  toUser() {}
  toPermission() {}
  broadcast() {}
  disconnectUser() {}
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/**
 * Socket.IO con control de acceso: cada conexión se autentica con la cookie de sesión,
 * se une a `user:<id>` y a `perm:<permiso>` por cada permiso efectivo. Nunca se emite a todos
 * los clientes información que requiera permisos.
 */
export function attachRealtime(ctx: AppContext, http: HttpServer): { realtime: Realtime; io: Server } {
  const io = new Server(http, {
    path: '/socket.io',
    serveClient: false,
    cors: { origin: new URL(ctx.cfg.PUBLIC_URL).origin, credentials: true },
    transports: ['websocket', 'polling'],
  });
  if (ctx.kv.kind === 'redis' && ctx.kv.redis) {
    const pub = ctx.kv.redis.duplicate({ enableOfflineQueue: true, lazyConnect: false });
    const sub = ctx.kv.redis.duplicate({ enableOfflineQueue: true, lazyConnect: false });
    io.adapter(createAdapter(pub, sub));
  }

  io.use(async (socket, next) => {
    try {
      const origin = socket.handshake.headers.origin;
      if (origin && origin !== new URL(ctx.cfg.PUBLIC_URL).origin) return next(new Error('origin'));
      const token = parseCookies(socket.handshake.headers.cookie)[ctx.cfg.SESSION_COOKIE_NAME];
      if (!token) return next(new Error('unauthorized'));
      const session = await validateSession(ctx, token);
      if (!session) return next(new Error('unauthorized'));
      const principal = await loadPrincipal(ctx, session.user_id);
      if (!principal?.active) return next(new Error('unauthorized'));
      if (principal.totpEnabled && session.mfa_verified !== 1) return next(new Error('mfa'));
      socket.data['userId'] = principal.userId;
      socket.data['sessionId'] = session.id;
      await socket.join(`user:${principal.userId}`);
      for (const p of principal.permissions) await socket.join(`perm:${p}`);
      next();
    } catch (e) {
      next(e as Error);
    }
  });

  const realtime: Realtime = {
    toUser: (userId, event, payload) => { io.to(`user:${userId}`).emit(event, payload); },
    toPermission: (perm, event, payload) => { io.to(`perm:${perm}`).emit(event, payload); },
    broadcast: (event, payload) => { io.emit(event, payload); },
    disconnectUser: (userId, reason) => {
      io.to(`user:${userId}`).emit('session:revoked', { reason });
      io.in(`user:${userId}`).disconnectSockets(true);
    },
  };
  return { realtime, io };
}
