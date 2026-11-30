import { defineConfig, devices } from '@playwright/test';

/**
 * E2E: levanta la API (tsx) contra la base mdp_e2e y la web (next start, requiere build previo).
 * Los rewrites de Next se fijan al compilar: la web debe compilarse con API_INTERNAL_URL apuntando a la API de E2E (por defecto :4000).
 * Ejecutar con: pnpm test:e2e (prepara la base antes de lanzar Playwright).
 */
const e2eEnv = {
  NODE_ENV: 'test', API_PORT: '4000', PUBLIC_URL: 'http://localhost:3100', COOKIE_SECURE: 'false', LOG_LEVEL: 'warn',
  FIVEM_DB_NAME: 'mdp_e2e', FIVEM_DB_READ_USER: process.env['IT_DB_USER'] ?? 'intranet', FIVEM_DB_READ_PASSWORD: process.env['IT_DB_PASSWORD'] ?? 'testpass',
  INTRANET_DB_NAME: 'mdp_e2e', INTRANET_DB_USER: process.env['IT_DB_USER'] ?? 'intranet', INTRANET_DB_PASSWORD: process.env['IT_DB_PASSWORD'] ?? 'testpass',
  REDIS_REQUIRED: 'false', REDIS_URL: 'redis://127.0.0.1:1', DATA_ENCRYPTION_KEY: Buffer.alloc(32, 5).toString('base64'),
  IP_HASH_SECRET: 'e'.repeat(40), BRIDGE_SECRET: 'f'.repeat(48),
};

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:3100', trace: 'off', locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /responsive\.spec\.ts/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /responsive\.spec\.ts/ },
  ],
  webServer: [
    { command: 'pnpm --filter @intranet/api exec tsx src/index.ts', url: 'http://127.0.0.1:4000/api/health', env: e2eEnv, reuseExistingServer: false, timeout: 60_000 },
    { command: 'pnpm --filter @intranet/web exec next start --port 3100', url: 'http://localhost:3100/login', env: { API_INTERNAL_URL: 'http://127.0.0.1:4000' }, reuseExistingServer: false, timeout: 60_000 },
  ],
});
