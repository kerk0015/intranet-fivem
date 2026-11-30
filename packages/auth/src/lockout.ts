/** Política de bloqueo temporal por intentos fallidos (backoff exponencial acotado). */
export interface LockoutPolicy {
  maxAttempts: number;
  baseMinutes: number;
  maxMinutes: number;
}

export function computeLockout(failedAttempts: number, policy: LockoutPolicy, now = new Date()): Date | null {
  if (failedAttempts < policy.maxAttempts) return null;
  const exponent = Math.min(failedAttempts - policy.maxAttempts, 6);
  const minutes = Math.min(policy.baseMinutes * 2 ** exponent, policy.maxMinutes);
  return new Date(now.getTime() + minutes * 60_000);
}

export function isLocked(lockedUntil: Date | null | undefined, now = new Date()): boolean {
  return Boolean(lockedUntil && lockedUntil.getTime() > now.getTime());
}
