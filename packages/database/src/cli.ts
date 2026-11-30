import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, migrationStatus } from './migrator.js';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../migrations');
const env = (k: string, d?: string) => {
  const v = process.env[k] ?? d;
  if (v === undefined) throw new Error(`Variable de entorno requerida: ${k}`);
  return v;
};
// Las migraciones usan un usuario con permisos DDL sobre las tablas intranet_* (INTRANET_MIGRATION_DB_*),
// distinto del usuario de la aplicación.
const cfg = {
  host: env('INTRANET_DB_HOST', '127.0.0.1'),
  port: Number(env('INTRANET_DB_PORT', '3306')),
  user: env('INTRANET_MIGRATION_DB_USER', process.env['INTRANET_DB_USER']),
  password: env('INTRANET_MIGRATION_DB_PASSWORD', process.env['INTRANET_DB_PASSWORD'] ?? ''),
  database: env('INTRANET_DB_NAME'),
};

const cmd = process.argv[2] ?? 'status';
if (cmd === 'up') {
  const applied = await migrate(cfg, dir);
  console.log(applied.length ? `✔ ${applied.length} migraciones aplicadas.` : '✔ Esquema al día.');
} else {
  for (const m of await migrationStatus(cfg, dir)) console.log(`${m.applied ? '✔' : '·'} ${m.name}`);
}
