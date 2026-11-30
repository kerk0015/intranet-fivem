import { hmacHex, safeEqualHex } from './crypto.js';

/**
 * Firma de mensajes del recurso intranet_bridge.
 * Cadena firmada: `${timestamp}.${nonce}.${method}.${path}.${sha256(body)}` con HMAC-SHA256.
 * Cabeceras: X-Bridge-Id, X-Bridge-Timestamp (segundos epoch), X-Bridge-Nonce, X-Bridge-Signature.
 */
export const BRIDGE_MAX_SKEW_SECONDS = 60;

export function bridgeSigningString(p: { timestamp: string; nonce: string; method: string; path: string; bodySha256: string }): string {
  return `${p.timestamp}.${p.nonce}.${p.method.toUpperCase()}.${p.path}.${p.bodySha256}`;
}

export function signBridge(secret: string, p: Parameters<typeof bridgeSigningString>[0]): string {
  return hmacHex(secret, bridgeSigningString(p));
}

export type BridgeVerifyResult = { ok: true } | { ok: false; reason: 'skew' | 'nonce_format' | 'signature' };

export function verifyBridgeSignature(
  secret: string,
  p: Parameters<typeof bridgeSigningString>[0] & { signature: string },
  nowSeconds = Math.floor(Date.now() / 1000),
): BridgeVerifyResult {
  const ts = Number(p.timestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSeconds - ts) > BRIDGE_MAX_SKEW_SECONDS) return { ok: false, reason: 'skew' };
  if (!/^[A-Za-z0-9-]{16,64}$/.test(p.nonce)) return { ok: false, reason: 'nonce_format' };
  const expected = signBridge(secret, p);
  return safeEqualHex(expected, p.signature.toLowerCase()) ? { ok: true } : { ok: false, reason: 'signature' };
}
