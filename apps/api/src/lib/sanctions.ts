import { queryList } from '@intranet/database';
import { steam64ToSteamHex } from '@intranet/shared';
import type { AppContext } from './context.js';
import { fivemTables } from './schema.js';

/** Normaliza columnas de texto a una colación común (las tablas de origen mezclan utf8mb3/utf8mb4). */
const c = (col: string) => `CONVERT(${col} USING utf8mb4) COLLATE utf8mb4_unicode_ci`;
const NOW = 'UTC_TIMESTAMP()';

/**
 * Vista unificada de sanciones SIN perder el origen. Cada fila conserva `source` y `source_id`.
 * Columnas sensibles (bans.ip, bans.tokens) nunca se seleccionan.
 */
const SANCTION_PARTS: { table: string; sql: string }[] = [
  { table: 'bm_bans', sql: `SELECT 'bm_bans' AS source, ${c('b.ban_id')} AS source_id, 'ban' AS type, NULL AS target_identifier, ${c('b.target_name')} AS target_name,
       ${c('b.staff_name')} AS staff_name, ${c('b.staff_identifier')} AS staff_identifier, ${c('b.reason')} AS reason, b.created_at,
       b.expires_at, (b.expires_at IS NULL) AS permanent, ${c('b.duration_label')} AS duration_label,
       CASE WHEN b.active = 1 AND (b.expires_at IS NULL OR b.expires_at > ${NOW}) THEN 'active' WHEN b.closed_at IS NOT NULL THEN 'revoked' ELSE 'expired' END AS status,
       ${c('b.closed_by')} AS revoked_by, b.closed_at AS revoked_at
  FROM bm_bans b` },
  { table: 'fivem_bans', sql: `SELECT 'fivem_bans', ${c('CAST(f.id AS CHAR)')}, 'ban', ${c('f.identifier')}, ${c('f.player_name')}, ${c('f.admin_name')}, ${c('f.admin_discord_id')}, ${c('f.reason')}, f.created_at,
       f.expires_at, (f.expires_at IS NULL AND f.duration_hours IS NULL), ${c("IF(f.duration_hours IS NULL, 'Permanente', CONCAT(f.duration_hours, ' h'))")},
       CASE WHEN f.active = 1 AND (f.expires_at IS NULL OR f.expires_at > ${NOW}) THEN 'active' WHEN f.removed_at IS NOT NULL THEN 'revoked' ELSE 'expired' END,
       ${c('f.removed_by')}, f.removed_at
  FROM fivem_bans f` },
  { table: 'bans', sql: `SELECT 'bans', ${c('CAST(x.id AS CHAR)')}, 'ban', ${c('x.identifier')}, NULL, ${c('x.admin')}, NULL, ${c('x.reason')}, x.\`timestamp\`,
       IF(x.expiration > 0, FROM_UNIXTIME(IF(x.expiration > 100000000000, x.expiration DIV 1000, x.expiration)), NULL), (x.expiration <= 0), NULL,
       IF(x.expiration <= 0 OR FROM_UNIXTIME(IF(x.expiration > 100000000000, x.expiration DIV 1000, x.expiration)) > ${NOW}, 'active', 'expired'), NULL, NULL
  FROM bans x` },
  { table: 'sanctions', sql: `SELECT 'sanctions', ${c('CAST(s.id AS CHAR)')}, ${c('s.sanction_type')}, NULL, ${c('s.username')}, ${c('s.staff_username')}, ${c('s.staff_id')}, ${c('s.reason')}, s.created_at,
       s.expires_at, (s.expires_at IS NULL AND s.duration IS NULL), NULL,
       CASE WHEN s.active = 1 AND (s.expires_at IS NULL OR s.expires_at > ${NOW}) THEN 'active' WHEN s.removed_at IS NOT NULL THEN 'revoked' ELSE 'expired' END,
       ${c('s.removed_by')}, s.removed_at
  FROM sanctions s` },
  { table: 'communityservice', sql: `SELECT 'communityservice', ${c('cs.identifier')}, 'community_service', ${c('cs.identifier')}, NULL, ${c('cs.staff_name')}, NULL, ${c('cs.reason')}, NULL,
       NULL, 0, ${c("CONCAT(cs.actions_remaining, ' acciones restantes')")}, IF(cs.actions_remaining > 0, 'active', 'expired'), NULL, NULL
  FROM communityservice cs` },
  { table: 'ck_logs', sql: `SELECT 'ck_logs', ${c('CAST(k.id AS CHAR)')}, 'ck', ${c('k.target_identifier')}, ${c('k.target_name')}, ${c('k.staff_name')}, ${c('k.staff_identifier')}, ${c('k.reason')}, k.\`timestamp\`,
       NULL, 1, NULL, 'applied', NULL, NULL
  FROM ck_logs k` },
];

/** Fila vacía con la misma forma, para cuando no existe ninguna tabla de origen. */
const EMPTY_SANCTIONS = `SELECT NULL AS source, NULL AS source_id, NULL AS type, NULL AS target_identifier, NULL AS target_name, NULL AS staff_name,
  NULL AS staff_identifier, NULL AS reason, NULL AS created_at, NULL AS expires_at, NULL AS permanent, NULL AS duration_label, NULL AS status,
  NULL AS revoked_by, NULL AS revoked_at FROM DUAL WHERE 1 = 0`;

/** Construye la vista unificada solo con las tablas de origen que existen en este servidor. */
export async function unifiedSanctionsSql(ctx: AppContext): Promise<string> {
  const tables = await fivemTables(ctx);
  const parts = SANCTION_PARTS.filter((p) => tables.has(p.table) && (p.table !== 'bm_bans' || tables.has('bm_ban_identifiers')));
  // La primera rama (vacía) fija los nombres de columna; las demás se agregan con UNION ALL.
  return [EMPTY_SANCTIONS, ...parts.map((p) => p.sql)].join('\nUNION ALL\n');
}

export interface PlayerRefs { license: string; steam64: string | null; discord: string | null }

/** Candidatos de identificador en los distintos formatos usados por cada recurso. */
export function identifierCandidates(p: PlayerRefs): string[] {
  const out = [p.license, `license:${p.license}`, `license2:${p.license}`, `char1:${p.license}`];
  if (p.steam64) {
    out.push(p.steam64);
    const hex = steam64ToSteamHex(p.steam64);
    if (hex) out.push(hex, `steam:${hex}`);
  }
  if (p.discord) out.push(p.discord, `discord:${p.discord}`);
  return out;
}

export async function listSanctionsForPlayer(ctx: AppContext, p: PlayerRefs): Promise<Record<string, unknown>[]> {
  const cands = identifierCandidates(p);
  const bmIds = !(await fivemTables(ctx)).has('bm_ban_identifiers') ? [] : await queryList<{ ban_id: string }>(ctx.db.fivem, 'SELECT DISTINCT ban_id FROM bm_ban_identifiers WHERE identifier IN (?)', [cands]);
  const discordCands = p.discord ? [p.discord] : ['__none__'];
  const tables = await fivemTables(ctx);
  const sanctionsFilter = tables.has('sanctions')
    ? "OR (u.source = 'sanctions' AND u.source_id IN (SELECT CAST(id AS CHAR) FROM sanctions WHERE user_id IN (?)))" : '';
  return queryList(ctx.db.fivem,
    `SELECT * FROM (${await unifiedSanctionsSql(ctx)}) u
      WHERE (u.source = 'bm_bans' AND u.source_id IN (?))
         OR (u.source IN ('fivem_bans','bans','communityservice','ck_logs') AND u.target_identifier IN (?))
         ${sanctionsFilter}
      ORDER BY u.created_at DESC LIMIT 200`,
    [bmIds.length ? bmIds.map((b) => b.ban_id) : ['__none__'], cands, ...(tables.has('sanctions') ? [discordCands] : [])]);
}
