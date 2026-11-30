import mysql, { type Pool, type PoolOptions, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';

export interface DbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  connectionLimit?: number;
  ssl?: boolean;
}

/**
 * Pools separados:
 *  - fivemRead:  usuario SQL de SOLO LECTURA sobre la base de FiveM (`mdp`).
 *  - fivemWrite: usuario con escritura acotada a tablas concretas (opcional; deshabilitado por defecto).
 *  - intranet:   usuario con permisos sobre las tablas `intranet_*`.
 */
export function createPool(cfg: DbConfig): Pool {
  const opts: PoolOptions = {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    connectionLimit: cfg.connectionLimit ?? 10,
    waitForConnections: true,
    queueLimit: 200,
    timezone: 'Z', // todas las fechas en UTC
    dateStrings: false,
    supportBigNumbers: true,
    bigNumberStrings: true, // nunca perder precisión en snowflakes/steam64
    charset: 'utf8mb4_unicode_ci',
    enableKeepAlive: true,
    multipleStatements: false, // nunca en pools de aplicación
    connectTimeout: 10_000,
    ...(cfg.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
  };
  const pool = mysql.createPool(opts);
  pool.on('connection', (conn) => {
    conn.query("SET time_zone = '+00:00'");
  });
  return pool;
}

export type Row = RowDataPacket & Record<string, unknown>;
export type Params = (string | number | bigint | boolean | Date | null | Buffer)[];

/** Ejecuta una consulta parametrizada (prepared statement) y devuelve las filas. */
export async function query<T = Record<string, unknown>>(pool: Pool, sql: string, params: Params = []): Promise<T[]> {
  const [rows] = await pool.execute<Row[]>(sql, params);
  return rows as unknown as T[];
}

/**
 * Variante con `query` (no prepared) solo para cláusulas IN con listas dinámicas expandidas por mysql2
 * (los valores se escapan siempre; jamás se concatena entrada del usuario).
 */
export async function queryList<T = Record<string, unknown>>(pool: Pool, sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await pool.query<Row[]>(sql, params);
  return rows as unknown as T[];
}

export async function queryOne<T = Record<string, unknown>>(pool: Pool, sql: string, params: Params = []): Promise<T | null> {
  const rows = await query<T>(pool, sql, params);
  return rows[0] ?? null;
}

export async function execute(pool: Pool, sql: string, params: Params = []): Promise<ResultSetHeader> {
  const [res] = await pool.execute<ResultSetHeader>(sql, params);
  return res;
}

export async function transaction<T>(pool: Pool, fn: (conn: mysql.PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback().catch(() => undefined);
    throw e;
  } finally {
    conn.release();
  }
}

/** Escapa comodines de LIKE para búsquedas con entrada del usuario. */
export function likeEscape(input: string): string {
  return input.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Valida un nombre de columna de ordenamiento contra una lista blanca. */
export function safeSort<T extends string>(sort: string | undefined, allowed: Record<string, T>, fallback: T): T {
  if (sort && Object.prototype.hasOwnProperty.call(allowed, sort)) return allowed[sort]!;
  return fallback;
}
