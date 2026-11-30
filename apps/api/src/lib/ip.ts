import { hmacHex } from '@intranet/auth';
import { maskIp } from '@intranet/shared';
import type { FastifyRequest } from 'fastify';
import type { AppContext } from './context.js';

export interface IpInfo {
  masked: string;
  hash: string | null;
  enc: string | null;
  country: string | null;
}

export function clientIp(req: FastifyRequest): string {
  return (req.ip ?? '').replace(/^::ffff:/, '');
}

/** Prepara una IP para persistir: enmascarada (listados), HMAC (correlación) y cifrada (seguridad). */
export function ipInfo(ctx: AppContext, ip: string | null): IpInfo {
  if (!ip) return { masked: '—', hash: null, enc: null, country: null };
  return {
    masked: maskIp(ip),
    hash: hmacHex(ctx.cfg.IP_HASH_SECRET, ip),
    enc: ctx.cipher.encrypt(ip),
    country: ctx.geo.country(ip),
  };
}

export function userAgent(req: FastifyRequest): string | null {
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' ? ua.slice(0, 255) : null;
}
