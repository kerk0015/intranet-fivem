/** Genera docs/openapi.json a partir de las rutas registradas (sin abrir puertos). */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { buildApp } from '../app.js';
import { MemoryKV } from '../lib/kv.js';

const app = await buildApp({ ...loadConfig(), OPENAPI_ENABLED: true, LOG_LEVEL: 'warn' }, { kv: new MemoryKV() });
await app.ready();
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../docs/openapi.json');
await writeFile(out, JSON.stringify(app.swagger(), null, 2));
console.log(`✔ OpenAPI escrito en ${out}`);
await app.close();
