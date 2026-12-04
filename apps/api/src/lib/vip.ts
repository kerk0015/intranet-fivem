import { createHmac, hkdfSync, randomInt } from 'node:crypto';
import { VIP_CODE_ALPHABET } from '@intranet/shared';
import type { AppContext } from './context.js';

/**
 * Los códigos VIP nunca se guardan en claro: solo HMAC-SHA256 con una clave del servidor.
 * Clave: CODE_HASH_SECRET si existe; si no, derivada (HKDF) de DATA_ENCRYPTION_KEY con un contexto propio,
 * de modo que nunca se reutiliza la misma clave para dos fines.
 */
const keyCache = new WeakMap<object, Buffer>();
function hashKey(ctx: AppContext): Buffer {
  const cached = keyCache.get(ctx.cfg);
  if (cached) return cached;
  const key = ctx.cfg.CODE_HASH_SECRET
    ? Buffer.from(ctx.cfg.CODE_HASH_SECRET, 'utf8')
    : Buffer.from(hkdfSync('sha256', Buffer.from(ctx.cfg.DATA_ENCRYPTION_KEY, 'base64'), Buffer.alloc(0), 'intranet:vip-codes:v1', 32));
  keyCache.set(ctx.cfg, key);
  return key;
}

/** Normaliza lo que escribe el jugador: mayúsculas, sin espacios ni guiones. */
export function normalizeVipCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashVipCode(ctx: AppContext, code: string): string {
  return createHmac('sha256', hashKey(ctx)).update(normalizeVipCode(code)).digest('hex');
}

/** MR-XXXX-XXXX-XXXX: 12 caracteres de un alfabeto de 32 → 60 bits de entropía (CSPRNG). */
export function generateVipCode(): string {
  let raw = '';
  for (let i = 0; i < 12; i++) raw += VIP_CODE_ALPHABET[randomInt(VIP_CODE_ALPHABET.length)];
  return `MR-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

export const vipCodeHint = (code: string) => normalizeVipCode(code).slice(-4);
