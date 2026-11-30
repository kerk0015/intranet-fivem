import 'fastify';
import type { PermissionKey } from '@intranet/shared';
import type { AppContext } from './lib/context.js';
import type { Principal } from './lib/principal.js';
import type { SessionRow } from './lib/session.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Ruta accesible sin sesión. */
    public?: boolean;
    /** Todos estos permisos son requeridos. */
    permission?: PermissionKey | PermissionKey[];
    /** Basta con uno de estos permisos. */
    anyPermission?: PermissionKey[];
    /** Accesible con sesión restringida (2FA pendiente, cambio de contraseña obligatorio). */
    allowRestricted?: boolean;
    /** Ruta del bridge de FiveM (autenticación por firma HMAC, sin cookies). */
    bridge?: boolean;
  }
  interface FastifyRequest {
    principal: Principal | null;
    session: SessionRow | null;
    sessionRestriction: 'mfa_pending' | 'password_change' | 'mfa_setup' | null;
    correlationId: string;
  }
  interface FastifyInstance {
    ctx: AppContext;
  }
}
