import { randomUUID } from 'node:crypto';
import { safeEqualString } from '@intranet/auth';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { AppError, forbidden, unauthorized } from '../lib/errors.js';
import { loadPrincipal } from '../lib/principal.js';
import { validateSession } from '../lib/session.js';
import { getNumberSetting } from '../lib/settings.js';

export const CSRF_COOKIE = 'intranet_csrf';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Seguridad por defecto: TODA ruta requiere sesión válida salvo `config.public` o `config.bridge`.
 * Los permisos declarados en `config.permission` se verifican aquí, en el backend.
 */
export default fp(async function security(app: FastifyInstance) {
  const { ctx } = app;
  app.decorateRequest('principal', null);
  app.decorateRequest('session', null);
  app.decorateRequest('sessionRestriction', null);
  app.decorateRequest('correlationId', '');

  app.addHook('onRequest', async (req, reply) => {
    const incoming = req.headers['x-correlation-id'];
    req.correlationId = typeof incoming === 'string' && /^[0-9a-f-]{36}$/i.test(incoming) ? incoming : randomUUID();
    reply.header('x-correlation-id', req.correlationId);
  });

  // preValidation: la autenticación y los permisos se comprueban ANTES de validar el cuerpo,
  // así un usuario sin permisos nunca obtiene información del esquema de la ruta.
  app.addHook('preValidation', async (req, reply) => {
    const config = req.routeOptions.config;
    if (config.bridge) return; // validado por el plugin del bridge
    if (!SAFE_METHODS.has(req.method)) checkCsrf(req, ctx.cfg.PUBLIC_URL);

    const token = req.cookies[ctx.cfg.SESSION_COOKIE_NAME];
    if (token) {
      const session = await validateSession(ctx, token);
      if (session) {
        const principal = await loadPrincipal(ctx, session.user_id);
        if (principal && principal.active) {
          req.session = session;
          req.principal = principal;
          req.sessionRestriction = await computeRestriction(req);
        } else if (!config.public) {
          clearSessionCookie(reply, ctx.cfg.SESSION_COOKIE_NAME, ctx.cfg.COOKIE_SECURE);
          throw unauthorized(principal?.inactiveReason ?? 'Tu acceso fue revocado.', 'ACCESS_REVOKED');
        }
      }
    }
    if (config.public) return;
    if (!req.principal || !req.session) throw unauthorized();
    if (req.sessionRestriction && !config.allowRestricted) {
      throw new AppError(403, `SESSION_${req.sessionRestriction.toUpperCase()}`, restrictionMessage(req.sessionRestriction));
    }
    const required = config.permission ? (Array.isArray(config.permission) ? config.permission : [config.permission]) : [];
    for (const p of required) if (!req.principal.permissions.includes(p)) throw forbidden();
    if (config.anyPermission?.length && !config.anyPermission.some((p) => req.principal!.permissions.includes(p))) throw forbidden();
  });

  async function computeRestriction(req: FastifyRequest): Promise<FastifyRequest['sessionRestriction']> {
    const p = req.principal!;
    if (p.totpEnabled && req.session!.mfa_verified !== 1) return 'mfa_pending';
    if (p.mustChangePassword && req.session!.method === 'password') return 'password_change';
    const minGrade = await getNumberSetting(ctx, 'security.require_mfa_min_grade', 80);
    if (!p.totpEnabled && minGrade > 0 && p.grade >= minGrade) return 'mfa_setup';
    return null;
  }

  app.setErrorHandler((err, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR', message: 'Los datos enviados no son válidos.',
        details: err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
        correlationId: req.correlationId,
      });
    }
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: err.code, message: err.message, details: err.details, correlationId: req.correlationId });
    }
    const e = err as { statusCode?: number; code?: string; message?: string; errno?: number; sqlMessage?: string };
    // Tabla de FiveM ausente (p. ej. el recurso que la creaba fue retirado): fuente no disponible, no error interno.
    if (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146) {
      const table = /Table '[^.]+\.([^']+)'/.exec(e.sqlMessage ?? e.message ?? '')?.[1] ?? 'desconocida';
      req.log.warn({ table, correlationId: req.correlationId }, 'Tabla de origen inexistente');
      return reply.status(503).send({
        error: 'SOURCE_UNAVAILABLE', message: `La tabla de origen «${table}» no existe en la base de datos de FiveM: este apartado no tiene fuente de datos.`,
        details: { table }, correlationId: req.correlationId,
      });
    }
    if (e.statusCode === 429) {
      return reply.status(429).send({ error: 'RATE_LIMITED', message: 'Demasiadas solicitudes. Intenta nuevamente en unos instantes.', correlationId: req.correlationId });
    }
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: e.code ?? 'REQUEST_ERROR', message: e.message ?? 'Solicitud inválida', correlationId: req.correlationId });
    }
    req.log.error({ err, correlationId: req.correlationId }, 'Error no controlado');
    return reply.status(500).send({ error: 'INTERNAL_ERROR', message: 'Error interno del servidor.', correlationId: req.correlationId });
  });
}, { name: 'security' });

function restrictionMessage(r: NonNullable<FastifyRequest['sessionRestriction']>): string {
  switch (r) {
    case 'mfa_pending': return 'Debes completar la verificación en dos pasos.';
    case 'password_change': return 'Debes cambiar tu contraseña inicial antes de continuar.';
    case 'mfa_setup': return 'Tu rango requiere activar la autenticación en dos pasos.';
  }
}

/** CSRF: double-submit cookie + verificación de Origin. */
export function checkCsrf(req: FastifyRequest, publicUrl: string): void {
  const origin = req.headers.origin ?? (req.headers.referer ? new URL(req.headers.referer).origin : undefined);
  const expected = new URL(publicUrl).origin;
  if (!origin || origin !== expected) throw forbidden('Origen de la solicitud no permitido.', 'CSRF_ORIGIN');
  const header = req.headers['x-csrf-token'];
  const cookie = req.cookies[CSRF_COOKIE];
  if (typeof header !== 'string' || !cookie || !safeEqualString(header, cookie)) {
    throw forbidden('Token CSRF inválido. Recarga la página.', 'CSRF_TOKEN');
  }
}

export function setSessionCookie(reply: FastifyReply, name: string, token: string, expires: Date, secure: boolean): void {
  reply.setCookie(name, token, { httpOnly: true, secure, sameSite: 'lax', path: '/', expires });
}

export function clearSessionCookie(reply: FastifyReply, name: string, secure: boolean): void {
  reply.clearCookie(name, { httpOnly: true, secure, sameSite: 'lax', path: '/' });
}
