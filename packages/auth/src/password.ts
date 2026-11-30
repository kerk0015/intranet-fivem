import { hash, verify } from '@node-rs/argon2';

/**
 * Argon2id (parámetros OWASP 2024: m=19 MiB, t=2, p=1 como mínimo; se usan valores superiores).
 * Las contraseñas de la tabla legacy `administradores` NO se reutilizan: el dump contiene
 * contraseñas en texto plano y cifrado reversible (CryptoJS AES), formatos inseguros.
 */
const OPTIONS = {
  algorithm: 2, // Argon2id
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 1,
  outputLen: 32,
} as const;

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain.normalize('NFKC'), OPTIONS);
}

export async function verifyPassword(stored: string | null | undefined, plain: string): Promise<boolean> {
  if (!stored || !stored.startsWith('$argon2id$')) return false; // cualquier otro formato se rechaza
  try {
    return await verify(stored, plain.normalize('NFKC'));
  } catch {
    return false;
  }
}

/** Hash ficticio para igualar tiempos cuando el usuario no existe (evita enumeración por tiempo). */
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(plain: string): Promise<void> {
  dummyHash ??= hashPassword('dummy-password-for-timing-equalization');
  await verifyPassword(await dummyHash, plain);
}

export function needsRehash(stored: string): boolean {
  const m = /\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(stored);
  if (!m) return true;
  return Number(m[1]) < OPTIONS.memoryCost || Number(m[2]) < OPTIONS.timeCost;
}
