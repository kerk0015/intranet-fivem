import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { migrate } from '../../packages/database/src/migrator';
import { IT } from './env';

/** Recrea la base de pruebas: esquema (sin datos reales) + datos sintéticos + migraciones intranet_*. */
export default async function setup() {
  const root = path.resolve(import.meta.dirname, '../..');
  const admin = await mysql.createConnection({
    user: IT.adminUser, password: IT.adminPassword, multipleStatements: true,
    ...(existsSync(IT.adminSocket) ? { socketPath: IT.adminSocket } : { host: IT.host, port: IT.port }),
  });
  await admin.query(`DROP DATABASE IF EXISTS \`${IT.dbName}\`; CREATE DATABASE \`${IT.dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;`);
  await admin.query(`GRANT ALL ON \`${IT.dbName}\`.* TO '${IT.user}'@'localhost'`).catch(() => undefined);
  await admin.changeUser({ database: IT.dbName });
  await admin.query(await readFile(path.join(root, 'tests/fixtures/fivem-schema.sql'), 'utf8'));
  await admin.query(await readFile(path.join(root, 'tests/fixtures/fivem-sample.sql'), 'utf8'));
  await admin.end();
  await migrate({ host: IT.host, port: IT.port, user: IT.user, password: IT.password, database: IT.dbName }, path.join(root, 'migrations'), () => undefined);
}
