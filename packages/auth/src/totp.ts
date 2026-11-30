import { randomBytes } from 'node:crypto';
import { createTOTPKeyURI, verifyTOTPWithGracePeriod } from '@oslojs/otp';
import { encodeBase32UpperCaseNoPadding } from '@oslojs/encoding';
import { generateToken, sha256Hex } from './crypto.js';

const PERIOD = 30;
const DIGITS = 6;

export function generateTotpSecret(): Uint8Array {
  return new Uint8Array(randomBytes(20));
}

export function totpUri(issuer: string, account: string, secret: Uint8Array): string {
  return createTOTPKeyURI(issuer, account, secret, PERIOD, DIGITS);
}

export function totpSecretToBase32(secret: Uint8Array): string {
  return encodeBase32UpperCaseNoPadding(secret);
}

/** Verifica un código TOTP con ±30 s de tolerancia. */
export function verifyTotp(secret: Uint8Array, code: string): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  return verifyTOTPWithGracePeriod(secret, PERIOD, DIGITS, code, PERIOD);
}

/** Genera códigos de recuperación de un solo uso; se almacenan solo sus hashes. */
export function generateRecoveryCodes(count = 8): { codes: string[]; hashes: string[] } {
  const codes = Array.from({ length: count }, () => generateToken(10).slice(0, 10).replace(/(.{5})/, '$1-'));
  return { codes, hashes: codes.map((c) => sha256Hex(c.replace('-', ''))) };
}

export function hashRecoveryCode(code: string): string {
  return sha256Hex(code.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
}
