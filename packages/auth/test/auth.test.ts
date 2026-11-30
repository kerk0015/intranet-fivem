import { generateTOTP } from '@oslojs/otp';
import { describe, expect, it } from 'vitest';
import {
  BRIDGE_MAX_SKEW_SECONDS, DataCipher, computeLockout, generateRecoveryCodes, generateTotpSecret, generateToken, hashPassword, hashRecoveryCode,
  isLocked, needsRehash, sha256Hex, signBridge, verifyBridgeSignature, verifyPassword, verifyTotp,
} from '../src/index';

describe('contraseñas Argon2id', () => {
  it('hashea con argon2id y verifica', async () => {
    const h = await hashPassword('Clave-Segura-2026');
    expect(h.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(h, 'Clave-Segura-2026')).toBe(true);
    expect(await verifyPassword(h, 'otra')).toBe(false);
    expect(needsRehash(h)).toBe(false);
  });
  it('rechaza formatos inseguros heredados (texto plano y CryptoJS de `administradores`)', async () => {
    expect(await verifyPassword('asd123', 'asd123')).toBe(false);
    expect(await verifyPassword('U2FsdGVkX19tLAew3izU7P9K3WG+9GwOvvTD3EcRf18=', 'x')).toBe(false);
    expect(await verifyPassword(null, 'x')).toBe(false);
  });
});

describe('TOTP y códigos de recuperación', () => {
  it('verifica códigos válidos e inválidos', () => {
    const s = generateTotpSecret();
    expect(verifyTotp(s, generateTOTP(s, 30, 6))).toBe(true);
    expect(verifyTotp(s, '000000') && verifyTotp(s, '000001')).toBe(false);
    expect(verifyTotp(s, 'abc')).toBe(false);
  });
  it('los códigos de recuperación se almacenan solo como hash', () => {
    const { codes, hashes } = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(hashes).toContain(hashRecoveryCode(codes[0]!.toUpperCase()));
    expect(codes[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
  });
});

describe('cifrado de datos sensibles', () => {
  const c = new DataCipher(Buffer.alloc(32, 7).toString('base64'));
  it('cifra/descifra y detecta manipulación', () => {
    const e = c.encrypt('203.0.113.45');
    expect(e).not.toContain('203.0');
    expect(c.decrypt(e)).toBe('203.0.113.45');
    const parts = e.split('.');
    parts[3] = Buffer.from('xxxx').toString('base64url');
    expect(() => c.decrypt(parts.join('.'))).toThrow();
  });
  it('exige clave de 32 bytes', () => {
    expect(() => new DataCipher(Buffer.alloc(16).toString('base64'))).toThrow();
  });
  it('tokens de sesión con alta entropía', () => {
    const t = generateToken(32);
    expect(t).toMatch(/^[a-z2-7]{52}$/);
    expect(sha256Hex(t)).toHaveLength(64);
  });
});

describe('bloqueo por intentos fallidos', () => {
  const policy = { maxAttempts: 5, baseMinutes: 15, maxMinutes: 1440 };
  it('bloquea a partir del umbral con backoff acotado', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    expect(computeLockout(4, policy, now)).toBeNull();
    expect(computeLockout(5, policy, now)!.getTime() - now.getTime()).toBe(15 * 60_000);
    expect(computeLockout(6, policy, now)!.getTime() - now.getTime()).toBe(30 * 60_000);
    expect(computeLockout(50, policy, now)!.getTime() - now.getTime()).toBe(960 * 60_000);
    expect(isLocked(new Date(Date.now() + 1000))).toBe(true);
    expect(isLocked(null)).toBe(false);
  });
});

describe('firma del bridge (HMAC + timestamp + nonce)', () => {
  const secret = 'x'.repeat(40);
  const base = { nonce: 'abcdef0123456789-1', method: 'POST', path: '/api/bridge/heartbeat', bodySha256: sha256Hex('{}') };
  const now = 1_800_000_000;
  it('acepta firma válida', () => {
    const p = { ...base, timestamp: String(now) };
    expect(verifyBridgeSignature(secret, { ...p, signature: signBridge(secret, p) }, now)).toEqual({ ok: true });
  });
  it('rechaza firma alterada, ruta distinta, reloj desfasado y nonce inválido', () => {
    const p = { ...base, timestamp: String(now) };
    const sig = signBridge(secret, p);
    expect(verifyBridgeSignature(secret, { ...p, bodySha256: sha256Hex('{"a":1}'), signature: sig }, now)).toEqual({ ok: false, reason: 'signature' });
    expect(verifyBridgeSignature(secret, { ...p, path: '/api/bridge/players', signature: sig }, now)).toEqual({ ok: false, reason: 'signature' });
    expect(verifyBridgeSignature(secret, { ...p, signature: sig }, now + BRIDGE_MAX_SKEW_SECONDS + 1)).toEqual({ ok: false, reason: 'skew' });
    expect(verifyBridgeSignature(secret, { ...p, nonce: 'x', signature: sig }, now)).toEqual({ ok: false, reason: 'nonce_format' });
  });
  it('coincide con la implementación Lua del recurso (vector de prueba)', () => {
    expect(signBridge('clave-secreta-de-prueba-de-32-caracteres!', { timestamp: '1700000000', nonce: 'abcd1234abcd1234-1', method: 'POST', path: '/api/bridge/heartbeat', bodySha256: sha256Hex('{"players":1}') }))
      .toBe('0de2337c2186cecbad07dab129e4df1800aa366004fb19cb74bd02e2e10f7bdf');
  });
});
