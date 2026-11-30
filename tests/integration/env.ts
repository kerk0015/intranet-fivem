/** Configuración de la base de pruebas de integración (NUNCA apuntar a producción). */
export const IT = {
  dbName: process.env['IT_DB_NAME'] ?? 'mdp_it',
  host: process.env['IT_DB_HOST'] ?? '127.0.0.1',
  port: Number(process.env['IT_DB_PORT'] ?? 3306),
  user: process.env['IT_DB_USER'] ?? 'intranet',
  password: process.env['IT_DB_PASSWORD'] ?? 'testpass',
  adminUser: process.env['IT_DB_ADMIN_USER'] ?? 'root',
  adminPassword: process.env['IT_DB_ADMIN_PASSWORD'] ?? '',
  adminSocket: process.env['IT_DB_ADMIN_SOCKET'] ?? '/run/mysqld/mysqld.sock',
};
if (/^(mdp|prod|production)$/i.test(IT.dbName)) throw new Error('IT_DB_NAME no puede ser una base de producción');
