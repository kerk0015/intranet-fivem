/**
 * Prepara la base E2E (mdp_e2e) con esquema + datos sintéticos + migraciones y crea dos cuentas de prueba.
 * Las credenciales se escriben en tests/e2e/.auth.json (ignorado por Git).
 */
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { encodeBase32UpperCaseNoPadding } from '@oslojs/encoding';
import { DataCipher, hashPassword } from '../../packages/auth/src/index';

process.env['IT_DB_NAME'] = process.env['E2E_DB_NAME'] ?? 'mdp_e2e';
const { IT } = await import('../integration/env');
const { default: setup } = await import('../integration/global-setup');
await setup();

const cipher = new DataCipher(process.env['E2E_DATA_ENCRYPTION_KEY'] ?? Buffer.alloc(32, 5).toString('base64'));
const conn = await mysql.createConnection({ host: IT.host, port: IT.port, user: IT.user, password: IT.password, database: IT.dbName });
const secret = randomBytes(20);
const users = {
  moderator: { username: 'e2e.moderador', password: `E2e-${randomBytes(6).toString('hex')}A1`, grade: 30 },
  ceo: { username: 'e2e.ceo', password: `E2e-${randomBytes(6).toString('hex')}A1`, grade: 100, totp: encodeBase32UpperCaseNoPadding(secret) },
};
for (const [k, u] of Object.entries(users)) {
  await conn.execute(
    'INSERT INTO intranet_users (username, display_name, password_hash, must_change_password, base_grade, totp_enabled, totp_secret_enc) VALUES (?,?,?,0,?,?,?)',
    [u.username, k === 'ceo' ? 'CEO de pruebas' : 'Moderador de pruebas', await hashPassword(u.password), u.grade, k === 'ceo' ? 1 : 0, k === 'ceo' ? cipher.encrypt(secret.toString('base64')) : null],
  );
}
await conn.end();
await writeFile(path.join(import.meta.dirname, '.auth.json'), JSON.stringify(users, null, 2));
console.log(`✔ Base ${IT.dbName} preparada para E2E`);
