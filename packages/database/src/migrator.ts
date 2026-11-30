import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { ALL_PERMISSIONS, CANONICAL_GRADES, DEFAULT_ROLE_PERMISSIONS, GRADE_LABELS, GRADE_ROLE_KEYS, PERMISSIONS, SENSITIVE_PERMISSIONS } from '@intranet/shared';
import type { DbConfig } from './pool.js';

export interface MigrationFile {
  version: string;
  name: string;
  sql: string;
  checksum: string;
}

export async function loadMigrations(dir: string): Promise<MigrationFile[]> {
  const files = (await readdir(dir)).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();
  return Promise.all(
    files.map(async (f) => {
      const sql = await readFile(path.join(dir, f), 'utf8');
      return { version: f.slice(0, 4), name: f, sql, checksum: createHash('sha256').update(sql).digest('hex') };
    }),
  );
}

async function connect(cfg: DbConfig) {
  const conn = await mysql.createConnection({
    host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, database: cfg.database,
    multipleStatements: true, timezone: 'Z', charset: 'utf8mb4_unicode_ci',
  });
  // Todas las fechas se almacenan en UTC: CURRENT_TIMESTAMP se evalúa en la zona de la sesión.
  await conn.query("SET time_zone = '+00:00'");
  return conn;
}

/**
 * Aplica migraciones pendientes. Cada migración es idempotente (CREATE TABLE IF NOT EXISTS) y
 * se registra en `intranet_schema_migrations` con su checksum; si un archivo aplicado cambia,
 * el proceso se detiene (las migraciones aplicadas son inmutables).
 */
export async function migrate(cfg: DbConfig, dir: string, log: (m: string) => void = console.log): Promise<string[]> {
  const conn = await connect(cfg);
  const applied: string[] = [];
  try {
    await conn.query(`CREATE TABLE IF NOT EXISTS intranet_schema_migrations (
      version CHAR(4) NOT NULL PRIMARY KEY, name VARCHAR(120) NOT NULL, checksum CHAR(64) NOT NULL,
      applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    const [rows] = await conn.query<mysql.RowDataPacket[]>('SELECT version, checksum FROM intranet_schema_migrations');
    const done = new Map(rows.map((r) => [String(r['version']), String(r['checksum'])]));
    for (const m of await loadMigrations(dir)) {
      const prev = done.get(m.version);
      if (prev) {
        if (prev !== m.checksum) throw new Error(`La migración ${m.name} fue modificada tras aplicarse (checksum distinto).`);
        continue;
      }
      log(`→ Aplicando ${m.name}`);
      await conn.query(m.sql);
      await conn.execute('INSERT INTO intranet_schema_migrations (version, name, checksum) VALUES (?,?,?)', [m.version, m.name, m.checksum]);
      applied.push(m.name);
    }
    await seedCatalog(conn, log);
  } finally {
    await conn.end();
  }
  return applied;
}

/** Sincroniza el catálogo de permisos y crea los roles de sistema (sin pisar personalizaciones). */
async function seedCatalog(conn: mysql.Connection, log: (m: string) => void): Promise<void> {
  for (const key of ALL_PERMISSIONS) {
    await conn.execute(
      `INSERT INTO intranet_permissions (\`key\`, module, description, is_sensitive) VALUES (?,?,?,?)
       ON DUPLICATE KEY UPDATE module=VALUES(module), description=VALUES(description), is_sensitive=VALUES(is_sensitive)`,
      [key, key.split('.')[0]!, PERMISSIONS[key], SENSITIVE_PERMISSIONS.includes(key) ? 1 : 0],
    );
  }
  for (const grade of CANONICAL_GRADES) {
    const [res] = await conn.execute<mysql.ResultSetHeader>(
      'INSERT IGNORE INTO intranet_roles (`key`, name, grade, is_system, description) VALUES (?,?,?,1,?)',
      [GRADE_ROLE_KEYS[grade], GRADE_LABELS[grade], grade, `Rol de sistema asociado a bm_admin_users.grade = ${grade}`],
    );
    if (res.affectedRows === 1) {
      const roleId = res.insertId;
      for (const p of DEFAULT_ROLE_PERMISSIONS[grade]) {
        await conn.execute('INSERT IGNORE INTO intranet_role_permissions (role_id, permission_key) VALUES (?,?)', [roleId, p]);
      }
      log(`  · Rol de sistema creado: ${GRADE_LABELS[grade]} (${DEFAULT_ROLE_PERMISSIONS[grade].length} permisos)`);
    }
  }
  // El CEO siempre conserva todos los permisos (incluidos los nuevos del catálogo).
  await conn.query(
    `INSERT IGNORE INTO intranet_role_permissions (role_id, permission_key)
     SELECT r.id, p.\`key\` FROM intranet_roles r CROSS JOIN intranet_permissions p WHERE r.grade = 100`,
  );
}

export async function migrationStatus(cfg: DbConfig, dir: string): Promise<{ name: string; applied: boolean }[]> {
  const conn = await connect(cfg);
  try {
    const [exists] = await conn.query<mysql.RowDataPacket[]>("SHOW TABLES LIKE 'intranet_schema_migrations'");
    const done = new Set<string>();
    if (exists.length) {
      const [rows] = await conn.query<mysql.RowDataPacket[]>('SELECT version FROM intranet_schema_migrations');
      rows.forEach((r) => done.add(String(r['version'])));
    }
    return (await loadMigrations(dir)).map((m) => ({ name: m.name, applied: done.has(m.version) }));
  } finally {
    await conn.end();
  }
}
