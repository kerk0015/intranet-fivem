/**
 * Crea la PRIMERA cuenta CEO de la intranet (o una adicional con --additional).
 *
 *   pnpm create-ceo -- --username direccion --display "Dirección General" [--discord 123...] [--bm-admin-id 1]
 *
 * - Genera una contraseña temporal aleatoria que se muestra UNA sola vez (cambio obligatorio al ingresar).
 * - Sin --bm-admin-id: cuenta interna con base_grade = 100.
 * - Con --bm-admin-id: el grado proviene de bm_admin_users y DEBE ser 100 (este script no modifica tablas de FiveM).
 * - Queda registrado en la auditoría con actor "CLI".
 */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { DataCipher, hashPassword } from '@intranet/auth';
import { createPool, execute, query, queryOne } from '@intranet/database';
import { canonicalGrade, isDiscordSnowflake, usernameSchema } from '@intranet/shared';
import { loadConfig } from '../config.js';
import { writeAudit } from '../lib/audit.js';
import type { AppContext } from '../lib/context.js';
import { GeoIp } from '../lib/geoip.js';
import { MemoryKV } from '../lib/kv.js';
import { NullRealtime } from '../lib/realtime.js';

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    username: { type: 'string' }, display: { type: 'string' }, discord: { type: 'string' },
    'bm-admin-id': { type: 'string' }, additional: { type: 'boolean', default: false },
  },
});

function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

const cfg = loadConfig();
const username = usernameSchema.safeParse(values.username ?? '');
if (!username.success) fail('--username inválido (3-32 caracteres: letras, números, . _ -)');
const display = (values.display ?? username.data).trim().slice(0, 64);
if (values.discord && !isDiscordSnowflake(values.discord)) fail('--discord no es un ID de Discord válido');

const intranet = createPool({ host: cfg.INTRANET_DB_HOST, port: cfg.INTRANET_DB_PORT, user: cfg.INTRANET_DB_USER, password: cfg.INTRANET_DB_PASSWORD, database: cfg.INTRANET_DB_NAME });
const fivem = createPool({ host: cfg.FIVEM_DB_HOST, port: cfg.FIVEM_DB_PORT, user: cfg.FIVEM_DB_READ_USER, password: cfg.FIVEM_DB_READ_PASSWORD, database: cfg.FIVEM_DB_NAME });

try {
  const existing = await query<{ id: number }>(intranet, "SELECT id FROM intranet_users WHERE base_grade >= 100 AND status = 'active' AND bm_admin_user_id IS NULL");
  if (existing.length && !values.additional) fail('Ya existe una cuenta CEO activa. Usa --additional para crear otra (quedará auditado).');
  if (await queryOne(intranet, 'SELECT id FROM intranet_users WHERE username = ?', [username.data])) fail('El nombre de usuario ya existe.');

  let bmId: number | null = null;
  if (values['bm-admin-id']) {
    bmId = Number(values['bm-admin-id']);
    const bm = await queryOne<{ grade: number; active: number }>(fivem, 'SELECT grade, active FROM bm_admin_users WHERE id = ?', [bmId]);
    if (!bm) fail(`bm_admin_users.id = ${bmId} no existe.`);
    if (bm.active !== 1 || canonicalGrade(bm.grade) !== 100) {
      fail(`bm_admin_users.id = ${bmId} tiene grade=${bm.grade} (canónico ${canonicalGrade(bm.grade)}), activo=${bm.active}. Para CEO se requiere grade 100 activo. Este script no modifica tablas de FiveM: crea la cuenta sin --bm-admin-id o ajusta el grado con autorización.`);
    }
  }

  const tempPassword = `${randomBytes(9).toString('base64url')}-${randomBytes(3).toString('hex').toUpperCase()}9a`;
  const res = await execute(intranet,
    `INSERT INTO intranet_users (username, display_name, password_hash, must_change_password, base_grade, bm_admin_user_id, discord_id, joined_at)
     VALUES (?,?,?,1,?,?,?, UTC_DATE())`,
    [username.data, display, await hashPassword(tempPassword), bmId ? 0 : 100, bmId, values.discord ?? null]);
  const userId = res.insertId;
  if (values.discord) await execute(intranet, "INSERT INTO intranet_identity_links (user_id, type, value, verified_method) VALUES (?, 'discord', ?, 'admin_manual')", [userId, values.discord]);
  const dir = await queryOne<{ id: number }>(intranet, "SELECT id FROM intranet_departments WHERE `key` = 'direccion'");
  if (dir) await execute(intranet, "INSERT IGNORE INTO intranet_department_members (department_id, user_id, role, position_title) VALUES (?, ?, 'lead', 'CEO')", [dir.id, userId]);
  await execute(intranet, "INSERT INTO intranet_staff_history (user_id, action, to_grade, reason, actor_id) VALUES (?, 'onboard', 100, 'Creación de cuenta CEO mediante CLI', ?)", [userId, userId]);

  const ctx = { cfg, db: { intranet, fivem, fivemWrite: null }, kv: new MemoryKV(), cipher: new DataCipher(cfg.DATA_ENCRYPTION_KEY), geo: await GeoIp.open(), log: console as never, realtime: new NullRealtime(), startedAt: new Date() } as unknown as AppContext;
  await writeAudit(ctx, { actorUserId: null, actorLabel: 'CLI', action: 'user.create_ceo', module: 'users', entityType: 'user', entityId: userId, reason: values.additional ? 'CEO adicional' : 'Primera cuenta CEO', after: { username: username.data, bmAdminUserId: bmId } });

  console.log('\n✔ Cuenta CEO creada');
  console.log(`  Usuario:               ${username.data}`);
  console.log(`  Contraseña temporal:   ${tempPassword}`);
  console.log('  Esta contraseña se muestra UNA sola vez. Deberás cambiarla y activar 2FA en el primer ingreso.\n');
} finally {
  await intranet.end();
  await fivem.end();
}
