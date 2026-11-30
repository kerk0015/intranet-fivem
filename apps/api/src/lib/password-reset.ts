import { generateToken, sha256Hex } from '@intranet/auth';
import { execute } from '@intranet/database';
import type { AppContext } from './context.js';

/** Emite un enlace de recuperación de un solo uso (1 h). Solo se muestra una vez al administrador. */
export async function issuePasswordReset(ctx: AppContext, userId: number, createdBy: number): Promise<string> {
  const token = generateToken(32);
  await execute(ctx.db.intranet, 'UPDATE intranet_password_resets SET used_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND used_at IS NULL', [userId]);
  await execute(
    ctx.db.intranet,
    'INSERT INTO intranet_password_resets (user_id, token_hash, created_by, expires_at) VALUES (?,?,?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 1 HOUR))',
    [userId, sha256Hex(token), createdBy],
  );
  return `${ctx.cfg.PUBLIC_URL}/recuperar?token=${token}`;
}
